package fikv.ariseth.services;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

import org.springframework.http.HttpStatusCode;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Component;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientResponseException;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

@Component
public class DropboxApiClient {

	private static final String USER_SCOPES = "account_info.read files.metadata.read files.content.read files.content.write";

	private final RestClient rest;
	private final ObjectMapper mapper;

	public DropboxApiClient(ObjectMapper mapper) {
		this.mapper = mapper;
		this.rest = RestClient.create();
	}

	public String buildAuthorizeUrl(DropboxAppCreds creds, String state) {
		return "https://www.dropbox.com/oauth2/authorize"
				+ "?client_id=" + enc(creds.appKey())
				+ "&response_type=code"
				+ "&token_access_type=offline"
				// request only user scopes; without this Dropbox asks for every scope
				// enabled in the App Console, and any team_* scope forces a work account
				+ "&scope=" + enc(USER_SCOPES)
				+ "&redirect_uri=" + enc(creds.redirectUri())
				+ "&state=" + enc(state);
	}

	public TokenResult exchangeCode(DropboxAppCreds creds, String code) {
		MultiValueMap<String, String> form = new LinkedMultiValueMap<>();
		form.add("code", code);
		form.add("grant_type", "authorization_code");
		form.add("client_id", creds.appKey());
		form.add("client_secret", creds.appSecret());
		form.add("redirect_uri", creds.redirectUri());
		return postToken(form);
	}

	public TokenResult refresh(DropboxAppCreds creds, String refreshToken) {
		MultiValueMap<String, String> form = new LinkedMultiValueMap<>();
		form.add("grant_type", "refresh_token");
		form.add("refresh_token", refreshToken);
		form.add("client_id", creds.appKey());
		form.add("client_secret", creds.appSecret());
		return postToken(form);
	}

	public String getAccountId(String accessToken) {
		JsonNode node = postJson("https://api.dropboxapi.com/2/users/get_current_account", accessToken, null);
		return text(node, "account_id");
	}

	public ListFolderResult listFolder(String accessToken, String path) {
		String body = """
				{"path":%s,"recursive":true,"include_deleted":false,"include_media_info":false}
				""".formatted(jsonString(path == null || path.isBlank() ? "" : path));
		JsonNode node = postJson("https://api.dropboxapi.com/2/files/list_folder", accessToken, body);
		return parseList(node);
	}

	public ListFolderResult listFolderContinue(String accessToken, String cursor) {
		String body = "{\"cursor\":" + jsonString(cursor) + "}";
		JsonNode node = postJson("https://api.dropboxapi.com/2/files/list_folder/continue", accessToken, body);
		return parseList(node);
	}

	public byte[] download(String accessToken, String path) {
		try {
			String arg = headerSafe("{\"path\":" + jsonString(path) + "}");
			return rest.post()
					.uri("https://content.dropboxapi.com/2/files/download")
					.header("Authorization", "Bearer " + accessToken)
					.header("Dropbox-API-Arg", arg)
					.retrieve()
					.body(byte[].class);
		} catch (RestClientResponseException ex) {
			throw new IllegalStateException("Dropbox download failed: " + ex.getResponseBodyAsString(), ex);
		}
	}

	/**
	 * Uploads a whole file (max 150 MB, notes are tiny). mode update(rev) + strict_conflict fails
	 * with {@link ConflictException} when the file changed since rev; mode add + autorename picks a
	 * free name like "Note (1).md".
	 */
	public UploadResult upload(String accessToken, String path, byte[] bytes, WriteMode mode) {
		String arg = headerSafe(buildUploadArg(path, mode));
		try {
			JsonNode node = rest.post()
					.uri("https://content.dropboxapi.com/2/files/upload")
					.header("Authorization", "Bearer " + accessToken)
					.header("Dropbox-API-Arg", arg)
					.contentType(MediaType.APPLICATION_OCTET_STREAM)
					.body(bytes == null ? new byte[0] : bytes)
					.retrieve()
					.body(JsonNode.class);
			if (node == null) {
				throw new IllegalStateException("Empty Dropbox upload response");
			}
			String stored = text(node, "path_display");
			return new UploadResult(
					stored != null ? stored : path,
					text(node, "rev"),
					text(node, "server_modified")
			);
		} catch (RestClientResponseException ex) {
			throw translateWriteError(ex);
		}
	}

	/** download plus the file's current rev (from the Dropbox-API-Result header) */
	public DownloadResult downloadWithRev(String accessToken, String path) {
		try {
			String arg = headerSafe("{\"path\":" + jsonString(path) + "}");
			ResponseEntity<byte[]> res = rest.post()
					.uri("https://content.dropboxapi.com/2/files/download")
					.header("Authorization", "Bearer " + accessToken)
					.header("Dropbox-API-Arg", arg)
					.retrieve()
					.toEntity(byte[].class);
			String rev = null;
			String meta = res.getHeaders().getFirst("Dropbox-API-Result");
			if (meta != null) {
				try {
					rev = text(mapper.readTree(meta), "rev");
				} catch (Exception ignored) {
					// rev stays null; the caller can still show the body
				}
			}
			return new DownloadResult(res.getBody() == null ? new byte[0] : res.getBody(), rev);
		} catch (RestClientResponseException ex) {
			throw new IllegalStateException("Dropbox download failed: " + ex.getResponseBodyAsString(), ex);
		}
	}

	/** JSON for the upload Dropbox-API-Arg header (before ASCII escaping) */
	String buildUploadArg(String path, WriteMode mode) {
		String modeJson = mode.isUpdate()
				? "{\".tag\":\"update\",\"update\":" + jsonString(mode.rev()) + "}"
				: "\"add\"";
		return "{\"path\":" + jsonString(path)
				+ ",\"mode\":" + modeJson
				+ ",\"autorename\":" + !mode.isUpdate()
				+ ",\"strict_conflict\":true"
				+ ",\"mute\":false}";
	}

	RuntimeException translateWriteError(RestClientResponseException ex) {
		String body = ex.getResponseBodyAsString();
		String summary = "";
		try {
			String s = text(mapper.readTree(body), "error_summary");
			summary = s == null ? "" : s;
		} catch (Exception ignored) {
			// not JSON (plain-text 400s), keep the raw body in the message
		}
		HttpStatusCode status = ex.getStatusCode();
		if (status.value() == 409 && summary.startsWith("path/conflict")) {
			return new ConflictException(summary);
		}
		if (summary.contains("missing_scope") || body.contains("missing_scope") || status.value() == 403) {
			return new MissingScopeException(summary.isEmpty() ? body : summary);
		}
		return new IllegalStateException("Dropbox upload failed: " + (summary.isEmpty() ? body : summary), ex);
	}

	private TokenResult postToken(MultiValueMap<String, String> form) {
		try {
			JsonNode node = rest.post()
					.uri("https://api.dropboxapi.com/oauth2/token")
					.contentType(MediaType.APPLICATION_FORM_URLENCODED)
					.body(form)
					.retrieve()
					.body(JsonNode.class);
			if (node == null) {
				throw new IllegalStateException("Empty token response");
			}
			String access = text(node, "access_token");
			String refresh = text(node, "refresh_token");
			long expiresIn = node.path("expires_in").asLong(14400);
			return new TokenResult(access, refresh, expiresIn, text(node, "scope"));
		} catch (RestClientResponseException ex) {
			throw new IllegalStateException("Dropbox token exchange failed: " + ex.getResponseBodyAsString(), ex);
		}
	}

	private JsonNode postJson(String url, String accessToken, String jsonBody) {
		try {
			var spec = rest.post()
					.uri(url)
					.header("Authorization", "Bearer " + accessToken)
					.contentType(MediaType.APPLICATION_JSON);
			JsonNode node = (jsonBody == null ? spec.body("{}") : spec.body(jsonBody))
					.retrieve()
					.body(JsonNode.class);
			if (node == null) {
				throw new IllegalStateException("Empty Dropbox response from " + url);
			}
			return node;
		} catch (RestClientResponseException ex) {
			throw new IllegalStateException("Dropbox API failed: " + ex.getResponseBodyAsString(), ex);
		}
	}

	private ListFolderResult parseList(JsonNode node) {
		List<FileEntry> entries = new ArrayList<>();
		for (JsonNode e : node.path("entries")) {
			String tag = text(e, ".tag");
			if (!"file".equals(tag)) {
				continue;
			}
			String path = text(e, "path_display");
			if (path == null) {
				path = text(e, "path_lower");
			}
			entries.add(new FileEntry(
					path,
					text(e, "rev"),
					text(e, "server_modified"),
					e.path("size").asLong(0)
			));
		}
		return new ListFolderResult(
				entries,
				text(node, "cursor"),
				node.path("has_more").asBoolean(false)
		);
	}

	private static String text(JsonNode node, String field) {
		JsonNode v = node.get(field);
		if (v == null || v.isNull()) {
			return null;
		}
		String s = v.asText();
		return s == null || s.isBlank() ? null : s;
	}

	private String jsonString(String value) {
		try {
			return mapper.writeValueAsString(value);
		} catch (Exception e) {
			return "\"" + value.replace("\"", "\\\"") + "\"";
		}
	}

	// Dropbox-API-Arg is an HTTP header: it must be ASCII, so escape everything else as \\uXXXX
	// (e.g. Polish letters in note names like "Czego się nauczyłem.md")
	static String headerSafe(String json) {
		StringBuilder sb = new StringBuilder(json.length());
		for (char c : json.toCharArray()) {
			if (c < 0x20 || c > 0x7e) {
				sb.append(String.format("\\u%04x", (int) c));
			} else {
				sb.append(c);
			}
		}
		return sb.toString();
	}

	private static String enc(String value) {
		return URLEncoder.encode(value, StandardCharsets.UTF_8);
	}

	/** scope = space-separated scopes granted (may be null, e.g. on refresh) */
	public record TokenResult(String accessToken, String refreshToken, long expiresInSeconds, String scope) {}

	public record UploadResult(String path, String rev, String serverModified) {}

	public record DownloadResult(byte[] bytes, String rev) {}

	/** Dropbox upload WriteMode: add (new file, rev null) or update(rev) (overwrite only that revision) */
	public record WriteMode(String rev) {
		public static WriteMode add() {
			return new WriteMode(null);
		}

		public static WriteMode update(String rev) {
			if (rev == null || rev.isBlank()) {
				throw new IllegalArgumentException("rev is required for update mode");
			}
			return new WriteMode(rev);
		}

		public boolean isUpdate() {
			return rev != null;
		}
	}

	/** the file changed in Dropbox since the given rev (or the name is taken) */
	public static class ConflictException extends RuntimeException {
		public ConflictException(String message) {
			super(message);
		}
	}

	/** the token lacks files.content.write (connection made before write-back existed) */
	public static class MissingScopeException extends RuntimeException {
		public MissingScopeException(String message) {
			super(message);
		}
	}

	public record FileEntry(String path, String rev, String serverModified, long size) {}

	public record ListFolderResult(List<FileEntry> entries, String cursor, boolean hasMore) {}
}
