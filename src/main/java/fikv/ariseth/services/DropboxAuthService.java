package fikv.ariseth.services;

import java.time.LocalDateTime;
import java.util.Map;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.util.UriComponentsBuilder;

import fikv.ariseth.configs.DropboxProperties;
import fikv.ariseth.dtos.DropboxStatusResponse;
import fikv.ariseth.entities.DropboxConnection;
import fikv.ariseth.entities.User;
import fikv.ariseth.repositories.DropboxConnectionRepository;
import fikv.ariseth.repositories.NoteRepository;
import fikv.ariseth.repositories.UserRepository;

@Service
@Transactional
public class DropboxAuthService {

	private final DropboxProperties properties;
	private final DropboxApiClient api;
	private final DropboxConnectionRepository connections;
	private final NoteRepository notes;
	private final CurrentUserService currentUserService;
	private final UserRepository userRepository;
	private final JWTService jwtService;

	public DropboxAuthService(
			DropboxProperties properties,
			DropboxApiClient api,
			DropboxConnectionRepository connections,
			NoteRepository notes,
			CurrentUserService currentUserService,
			UserRepository userRepository,
			JWTService jwtService
	) {
		this.properties = properties;
		this.api = api;
		this.connections = connections;
		this.notes = notes;
		this.currentUserService = currentUserService;
		this.userRepository = userRepository;
		this.jwtService = jwtService;
	}

	@Transactional(readOnly = true)
	public DropboxStatusResponse status() {
		User user = currentUserService.requireUser();
		var conn = connections.findByUserId(user.getId());
		long count = notes.countByUserId(user.getId());
		if (conn.isEmpty()) {
			return new DropboxStatusResponse(
					properties.isConfigured(),
					false,
					properties.getRootPath(),
					null,
					null,
					null,
					null,
					count
			);
		}
		DropboxConnection c = conn.get();
		return new DropboxStatusResponse(
				properties.isConfigured(),
				true,
				c.getRootPath(),
				c.getAccountId(),
				c.getConnectedAt(),
				c.getLastSyncAt(),
				c.getLastSyncError(),
				count
		);
	}

	public Map<String, String> authorizeUrl() {
		if (!properties.isConfigured()) {
			throw new ResponseStatusException(
					HttpStatus.SERVICE_UNAVAILABLE,
					"Dropbox is not configured (set DROPBOX_APP_KEY and DROPBOX_APP_SECRET)"
			);
		}
		User user = currentUserService.requireUser();
		String state = jwtService.generateOAuthState(user.getLogin());
		return Map.of("url", api.buildAuthorizeUrl(state));
	}

	public String handleCallback(String code, String state) {
		String login;
		try {
			login = jwtService.extractOAuthLogin(state);
		} catch (Exception e) {
			return redirect("error", "invalid_state");
		}
		User user = userRepository.findByLogin(login)
				.orElse(null);
		if (user == null) {
			return redirect("error", "user_not_found");
		}
		try {
			DropboxApiClient.TokenResult tokens = api.exchangeCode(code);
			String accountId = api.getAccountId(tokens.accessToken());
			DropboxConnection conn = connections.findByUserId(user.getId()).orElseGet(DropboxConnection::new);
			conn.setUser(user);
			conn.setAccountId(accountId);
			conn.setAccessToken(tokens.accessToken());
			if (tokens.refreshToken() != null) {
				conn.setRefreshToken(tokens.refreshToken());
			}
			conn.setExpiresAt(LocalDateTime.now().plusSeconds(Math.max(60, tokens.expiresInSeconds() - 60)));
			if (conn.getRootPath() == null || conn.getRootPath().isBlank()) {
				conn.setRootPath(properties.getRootPath());
			}
			conn.setCursorToken(null);
			conn.setLastSyncError(null);
			connections.save(conn);
			return redirect("ok", null);
		} catch (Exception e) {
			return redirect("error", "token_exchange");
		}
	}

	public void disconnect() {
		User user = currentUserService.requireUser();
		connections.findByUserId(user.getId()).ifPresent(connections::delete);
	}

	/** Ensure access token is valid; refresh if needed. */
	public DropboxConnection requireFreshConnection(User user) {
		DropboxConnection conn = connections.findByUserId(user.getId())
				.orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST, "Dropbox not connected"));
		if (conn.getExpiresAt() != null && conn.getExpiresAt().isAfter(LocalDateTime.now().plusMinutes(2))) {
			return conn;
		}
		if (conn.getRefreshToken() == null || conn.getRefreshToken().isBlank()) {
			throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Dropbox session expired — reconnect");
		}
		DropboxApiClient.TokenResult tokens = api.refresh(conn.getRefreshToken());
		conn.setAccessToken(tokens.accessToken());
		if (tokens.refreshToken() != null) {
			conn.setRefreshToken(tokens.refreshToken());
		}
		conn.setExpiresAt(LocalDateTime.now().plusSeconds(Math.max(60, tokens.expiresInSeconds() - 60)));
		return connections.save(conn);
	}

	private String redirect(String status, String reason) {
		UriComponentsBuilder b = UriComponentsBuilder
				.fromUriString(properties.getFrontendRedirect())
				.queryParam("dropbox", status);
		if (reason != null) {
			b.queryParam("reason", reason);
		}
		return b.build().toUriString();
	}
}
