package fikv.ariseth.services;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.util.HexFormat;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import fikv.ariseth.dtos.DropboxSyncResponse;
import fikv.ariseth.entities.DropboxConnection;
import fikv.ariseth.entities.Note;
import fikv.ariseth.entities.User;
import fikv.ariseth.repositories.DropboxConnectionRepository;
import fikv.ariseth.repositories.NoteRepository;
import fikv.ariseth.repositories.UserRepository;

@Service
public class DropboxSyncService {

	private static final Pattern H1 = Pattern.compile("(?m)^#\\s+(.+)$");
	private static final Pattern FRONT_TITLE = Pattern.compile("(?m)^title:\\s*[\"']?([^\"'\\n]+)[\"']?\\s*$");

	private final DropboxApiClient api;
	private final DropboxAuthService auth;
	private final DropboxConnectionRepository connections;
	private final NoteRepository notes;
	private final UserRepository users;
	private final CurrentUserService currentUserService;

	public DropboxSyncService(
			DropboxApiClient api,
			DropboxAuthService auth,
			DropboxConnectionRepository connections,
			NoteRepository notes,
			UserRepository users,
			CurrentUserService currentUserService
	) {
		this.api = api;
		this.auth = auth;
		this.connections = connections;
		this.notes = notes;
		this.users = users;
		this.currentUserService = currentUserService;
	}

	@Transactional
	public DropboxSyncResponse syncMine() {
		return syncForUserId(currentUserService.requireUser().getId());
	}

	@Transactional
	public DropboxSyncResponse syncForUserId(Long userId) {
		User user = users.findById(userId)
				.orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "User not found"));
		return syncUser(user);
	}

	private DropboxSyncResponse syncUser(User user) {
		DropboxConnection conn;
		try {
			conn = auth.requireFreshConnection(user);
		} catch (ResponseStatusException e) {
			throw e;
		} catch (Exception e) {
			throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Dropbox auth failed", e);
		}

		int upserted = 0;
		int skipped = 0;
		try {
			DropboxApiClient.ListFolderResult page;
			if (conn.getCursorToken() == null || conn.getCursorToken().isBlank()) {
				page = api.listFolder(conn.getAccessToken(), conn.getRootPath());
			} else {
				page = api.listFolderContinue(conn.getAccessToken(), conn.getCursorToken());
			}

			while (true) {
				for (DropboxApiClient.FileEntry entry : page.entries()) {
					if (!isMarkdownNote(entry.path())) {
						skipped++;
						continue;
					}
					if (upsertFile(user, conn, entry)) {
						upserted++;
					} else {
						skipped++;
					}
				}
				conn.setCursorToken(page.cursor());
				if (!page.hasMore()) {
					break;
				}
				page = api.listFolderContinue(conn.getAccessToken(), page.cursor());
			}

			conn.setLastSyncAt(LocalDateTime.now());
			conn.setLastSyncError(null);
			connections.save(conn);
			return new DropboxSyncResponse(
					upserted,
					skipped,
					notes.countByUserId(user.getId()),
					"ok"
			);
		} catch (Exception e) {
			String msg = e.getMessage() == null ? "sync failed" : e.getMessage();
			if (msg.length() > 480) {
				msg = msg.substring(0, 480);
			}
			conn.setLastSyncError(msg);
			connections.save(conn);
			throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, msg, e);
		}
	}

	private boolean upsertFile(User user, DropboxConnection conn, DropboxApiClient.FileEntry entry) {
		Note existing = notes.findByUserIdAndPath(user.getId(), entry.path()).orElse(null);
		if (existing != null && entry.rev() != null && entry.rev().equals(existing.getDropboxRev())) {
			return false;
		}

		byte[] bytes = api.download(conn.getAccessToken(), entry.path());
		String body = new String(bytes == null ? new byte[0] : bytes, StandardCharsets.UTF_8);
		String hash = sha256(body);
		if (existing != null && hash.equals(existing.getContentHash())) {
			existing.setDropboxRev(entry.rev());
			existing.setDropboxModified(parseTime(entry.serverModified()));
			notes.save(existing);
			return false;
		}

		Note note = existing != null ? existing : new Note();
		note.setUser(user);
		note.setPath(entry.path());
		note.setBody(body);
		note.setContentHash(hash);
		note.setTitle(deriveTitle(body, entry.path()));
		note.setTags(deriveTags(body));
		note.setDropboxRev(entry.rev());
		note.setDropboxModified(parseTime(entry.serverModified()));
		notes.save(note);
		return true;
	}

	static boolean isMarkdownNote(String path) {
		if (path == null) {
			return false;
		}
		String lower = path.toLowerCase(Locale.ROOT);
		if (!lower.endsWith(".md") && !lower.endsWith(".markdown")) {
			return false;
		}
		return !lower.contains("/.obsidian/") && !lower.contains("/.trash/");
	}

	static String deriveTitle(String body, String path) {
		Matcher fm = FRONT_TITLE.matcher(body);
		if (fm.find()) {
			return trimTitle(fm.group(1));
		}
		Matcher h1 = H1.matcher(body);
		if (h1.find()) {
			return trimTitle(h1.group(1));
		}
		int slash = path.lastIndexOf('/');
		String name = slash >= 0 ? path.substring(slash + 1) : path;
		if (name.toLowerCase(Locale.ROOT).endsWith(".md")) {
			name = name.substring(0, name.length() - 3);
		} else if (name.toLowerCase(Locale.ROOT).endsWith(".markdown")) {
			name = name.substring(0, name.length() - 9);
		}
		return trimTitle(name);
	}

	static String deriveTags(String body) {
		if (!body.startsWith("---")) {
			return null;
		}
		int end = body.indexOf("---", 3);
		if (end < 0) {
			return null;
		}
		String front = body.substring(3, end);
		Matcher tags = Pattern.compile("(?m)^tags:\\s*\\[(.+)]\\s*$").matcher(front);
		if (tags.find()) {
			return trimTitle(tags.group(1).replace("\"", "").replace("'", ""));
		}
		Matcher tagLine = Pattern.compile("(?m)^tags:\\s*(.+)$").matcher(front);
		if (tagLine.find()) {
			return trimTitle(tagLine.group(1));
		}
		return null;
	}

	private static String trimTitle(String value) {
		String t = value == null ? "" : value.trim();
		if (t.length() > 255) {
			return t.substring(0, 255);
		}
		return t.isEmpty() ? "Untitled" : t;
	}

	private static LocalDateTime parseTime(String iso) {
		if (iso == null || iso.isBlank()) {
			return null;
		}
		try {
			return OffsetDateTime.parse(iso).toLocalDateTime();
		} catch (Exception e) {
			try {
				return LocalDateTime.parse(iso);
			} catch (Exception ignored) {
				return null;
			}
		}
	}

	private static String sha256(String body) {
		try {
			MessageDigest md = MessageDigest.getInstance("SHA-256");
			byte[] dig = md.digest(body.getBytes(StandardCharsets.UTF_8));
			return HexFormat.of().formatHex(dig);
		} catch (Exception e) {
			return Integer.toHexString(body.hashCode());
		}
	}
}
