package fikv.ariseth.services;

import java.time.LocalDateTime;
import java.util.Map;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.util.UriComponentsBuilder;

import fikv.ariseth.configs.DropboxProperties;
import fikv.ariseth.dtos.DropboxConfigRequest;
import fikv.ariseth.dtos.DropboxConfigResponse;
import fikv.ariseth.dtos.DropboxStatusResponse;
import fikv.ariseth.entities.DropboxAppSettings;
import fikv.ariseth.entities.DropboxConnection;
import fikv.ariseth.entities.User;
import fikv.ariseth.repositories.DropboxAppSettingsRepository;
import fikv.ariseth.repositories.DropboxConnectionRepository;
import fikv.ariseth.repositories.NoteRepository;
import fikv.ariseth.repositories.UserRepository;

@Service
@Transactional
public class DropboxAuthService {

	private final DropboxProperties properties;
	private final DropboxApiClient api;
	private final DropboxConnectionRepository connections;
	private final DropboxAppSettingsRepository appSettings;
	private final NoteRepository notes;
	private final CurrentUserService currentUserService;
	private final UserRepository userRepository;
	private final JWTService jwtService;
	private final NoteService noteService;

	public DropboxAuthService(
			DropboxProperties properties,
			DropboxApiClient api,
			DropboxConnectionRepository connections,
			DropboxAppSettingsRepository appSettings,
			NoteRepository notes,
			CurrentUserService currentUserService,
			UserRepository userRepository,
			JWTService jwtService,
			NoteService noteService
	) {
		this.properties = properties;
		this.api = api;
		this.connections = connections;
		this.appSettings = appSettings;
		this.notes = notes;
		this.currentUserService = currentUserService;
		this.userRepository = userRepository;
		this.jwtService = jwtService;
		this.noteService = noteService;
	}

	@Transactional(readOnly = true)
	public DropboxAppCreds resolveCreds(User user) {
		var saved = appSettings.findByUserId(user.getId());
		if (saved.isPresent()) {
			DropboxAppSettings s = saved.get();
			String redirect = blankTo(s.getRedirectUri(), properties.getRedirectUri());
			String root = blankTo(s.getRootPath(), properties.getRootPath());
			return new DropboxAppCreds(
					s.getAppKey(),
					s.getAppSecret(),
					redirect,
					root,
					properties.getFrontendRedirect(),
					"ui"
			);
		}
		return new DropboxAppCreds(
				properties.getAppKey(),
				properties.getAppSecret(),
				properties.getRedirectUri(),
				properties.getRootPath(),
				properties.getFrontendRedirect(),
				properties.isConfigured() ? "env" : "none"
		);
	}

	@Transactional(readOnly = true)
	public DropboxConfigResponse getConfig() {
		User user = currentUserService.requireUser();
		DropboxAppCreds creds = resolveCreds(user);
		return new DropboxConfigResponse(
				creds.isConfigured(),
				creds.appKey() == null ? "" : creds.appKey(),
				creds.appSecret() != null && !creds.appSecret().isBlank(),
				creds.rootPath(),
				creds.redirectUri(),
				creds.source()
		);
	}

	public DropboxConfigResponse saveConfig(DropboxConfigRequest req) {
		User user = currentUserService.requireUser();
		String key = req.appKey() == null ? "" : req.appKey().trim();
		if (key.isBlank()) {
			throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "App key is required");
		}

		DropboxAppSettings settings = appSettings.findByUserId(user.getId()).orElseGet(DropboxAppSettings::new);
		settings.setUser(user);
		settings.setAppKey(key);

		String secret = req.appSecret() == null ? "" : req.appSecret().trim();
		if (!secret.isBlank()) {
			settings.setAppSecret(secret);
		} else if (settings.getAppSecret() == null || settings.getAppSecret().isBlank()) {
			throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "App secret is required");
		}

		String rootRaw = req.rootPath() == null ? properties.getRootPath() : req.rootPath().trim();
		final String rootPath;
		if (rootRaw.isEmpty()) {
			rootPath = "";
		} else if (!rootRaw.startsWith("/")) {
			rootPath = "/" + rootRaw;
		} else {
			rootPath = rootRaw;
		}
		String previousRoot = settings.getRootPath() == null ? properties.getRootPath() : settings.getRootPath();
		settings.setRootPath(rootPath);

		String redirect = req.redirectUri() == null || req.redirectUri().isBlank()
				? properties.getRedirectUri()
				: req.redirectUri().trim();
		settings.setRedirectUri(redirect);
		appSettings.save(settings);

		connections.findByUserId(user.getId()).ifPresent(conn -> {
			conn.setRootPath(rootPath);
			connections.save(conn);
		});
		if (!stripSlash(previousRoot).equalsIgnoreCase(stripSlash(rootPath))) {
			// notes from the old Dropbox folder no longer belong to the vault: start clean
			noteService.deleteAllForUser(user.getId());
		}

		return getConfig();
	}

	@Transactional(readOnly = true)
	public DropboxStatusResponse status() {
		User user = currentUserService.requireUser();
		DropboxAppCreds creds = resolveCreds(user);
		var conn = connections.findByUserId(user.getId());
		long count = notes.countByUserId(user.getId());
		if (conn.isEmpty()) {
			return new DropboxStatusResponse(
					creds.isConfigured(),
					false,
					creds.rootPath(),
					null,
					null,
					null,
					null,
					count,
					false
			);
		}
		DropboxConnection c = conn.get();
		return new DropboxStatusResponse(
				creds.isConfigured(),
				true,
				c.getRootPath(),
				c.getAccountId(),
				c.getConnectedAt(),
				c.getLastSyncAt(),
				c.getLastSyncError(),
				count,
				c.canWrite()
		);
	}

	public Map<String, String> authorizeUrl() {
		User user = currentUserService.requireUser();
		DropboxAppCreds creds = resolveCreds(user);
		if (!creds.isConfigured()) {
			throw new ResponseStatusException(
					HttpStatus.SERVICE_UNAVAILABLE,
					"Dropbox is not configured — save App key & secret in Settings first"
			);
		}
		String state = jwtService.generateOAuthState(user.getLogin());
		return Map.of("url", api.buildAuthorizeUrl(creds, state));
	}

	public String handleCallback(String code, String state) {
		String login;
		try {
			login = jwtService.extractOAuthLogin(state);
		} catch (Exception e) {
			return redirect(null, "error", "invalid_state");
		}
		User user = userRepository.findByLogin(login).orElse(null);
		if (user == null) {
			return redirect(null, "error", "user_not_found");
		}
		DropboxAppCreds creds = resolveCreds(user);
		try {
			DropboxApiClient.TokenResult tokens = api.exchangeCode(creds, code);
			String accountId = api.getAccountId(tokens.accessToken());
			DropboxConnection conn = connections.findByUserId(user.getId()).orElseGet(DropboxConnection::new);
			conn.setUser(user);
			conn.setAccountId(accountId);
			conn.setAccessToken(tokens.accessToken());
			if (tokens.refreshToken() != null) {
				conn.setRefreshToken(tokens.refreshToken());
			}
			conn.setExpiresAt(LocalDateTime.now().plusSeconds(Math.max(60, tokens.expiresInSeconds() - 60)));
			conn.setRootPath(creds.rootPath());
			conn.setGrantedScope(tokens.scope());
			conn.setCursorToken(null);
			conn.setLastSyncError(null);
			connections.save(conn);
			return redirect(creds, "ok", null);
		} catch (Exception e) {
			return redirect(creds, "error", "token_exchange");
		}
	}

	private static String stripSlash(String p) {
		String s = p == null ? "" : p.trim();
		while (s.endsWith("/")) {
			s = s.substring(0, s.length() - 1);
		}
		return s;
	}

	public void disconnect() {
		User user = currentUserService.requireUser();
		connections.findByUserId(user.getId()).ifPresent(connections::delete);
	}

	public DropboxConnection requireFreshConnection(User user) {
		DropboxConnection conn = connections.findByUserId(user.getId())
				.orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST, "Dropbox not connected"));
		if (conn.getExpiresAt() != null && conn.getExpiresAt().isAfter(LocalDateTime.now().plusMinutes(2))) {
			return conn;
		}
		if (conn.getRefreshToken() == null || conn.getRefreshToken().isBlank()) {
			throw new ResponseStatusException(HttpStatus.CONFLICT, "Dropbox session expired — reconnect");
		}
		DropboxAppCreds creds = resolveCreds(user);
		DropboxApiClient.TokenResult tokens = api.refresh(creds, conn.getRefreshToken());
		conn.setAccessToken(tokens.accessToken());
		if (tokens.refreshToken() != null) {
			conn.setRefreshToken(tokens.refreshToken());
		}
		if (tokens.scope() != null) {
			conn.setGrantedScope(tokens.scope());
		}
		conn.setExpiresAt(LocalDateTime.now().plusSeconds(Math.max(60, tokens.expiresInSeconds() - 60)));
		return connections.save(conn);
	}

	private String redirect(DropboxAppCreds creds, String status, String reason) {
		String front = creds != null ? creds.frontendRedirect() : properties.getFrontendRedirect();
		UriComponentsBuilder b = UriComponentsBuilder
				.fromUriString(front)
				.queryParam("dropbox", status);
		if (reason != null) {
			b.queryParam("reason", reason);
		}
		return b.build().toUriString();
	}

	private static String blankTo(String value, String fallback) {
		if (value == null || value.isBlank()) {
			return fallback;
		}
		return value;
	}
}
