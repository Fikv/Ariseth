package fikv.ariseth.services;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientResponseException;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

@Component
public class DropboxApiClient {

	private static final String USER_SCOPES = "account_info.read files.metadata.read files.content.read";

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
			return new TokenResult(access, refresh, expiresIn);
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
	private static String headerSafe(String json) {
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

	public record TokenResult(String accessToken, String refreshToken, long expiresInSeconds) {}

	public record FileEntry(String path, String rev, String serverModified, long size) {}

	public record ListFolderResult(List<FileEntry> entries, String cursor, boolean hasMore) {}
}
