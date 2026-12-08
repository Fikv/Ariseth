package fikv.ariseth.services;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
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

	private static final Logger log = LoggerFactory.getLogger(DropboxSyncService.class);

	private static final Pattern H1 = Pattern.compile("(?m)^#\\s+(.+)$");
	private static final Pattern FRONT_TITLE = Pattern.compile("(?m)^title:\\s*[\"']?([^\"'\\n]+)[\"']?\\s*$");

	private final DropboxApiClient api;
	private final DropboxAuthService auth;
	private final DropboxConnectionRepository connections;
	private final NoteRepository notes;
	private final UserRepository users;
	private final CurrentUserService currentUserService;
	private final TransactionTemplate tx;
	/** users with a sync in progress (scheduler + "Sync" button must not run at the same time) */
	private final Set<Long> running = ConcurrentHashMap.newKeySet();

	public DropboxSyncService(
			DropboxApiClient api,
			DropboxAuthService auth,
			DropboxConnectionRepository connections,
			NoteRepository notes,
			UserRepository users,
			CurrentUserService currentUserService,
			PlatformTransactionManager txManager
	) {
		this.api = api;
		this.auth = auth;
		this.connections = connections;
		this.notes = notes;
		this.users = users;
		this.currentUserService = currentUserService;
		this.tx = new TransactionTemplate(txManager);
	}

	/**
	 * Per-user guard shared by sync and note write-back, so a save and a sync never
	 * update the same note row at once. Returns false when the user is already busy.
	 */
	public boolean tryLock(Long userId) {
		return running.add(userId);
	}

	public void unlock(Long userId) {
		running.remove(userId);
	}

	public DropboxSyncResponse syncMine() {
		return syncForUserId(currentUserService.requireUser().getId());
	}

	/**
	 * Not @Transactional on purpose: the per-user guard must wrap the whole transaction
	 * (including commit), and a failure is recorded in a separate transaction so it
	 * survives the rollback of the sync itself.
	 */
	public DropboxSyncResponse syncForUserId(Long userId) {
		if (!tryLock(userId)) {
			throw new ResponseStatusException(HttpStatus.CONFLICT, "Sync already running, try again in a moment");
		}
		try {
			return tx.execute(status -> {
				User user = users.findById(userId)
						.orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "User not found"));
				return syncUser(user);
			});
		} catch (ResponseStatusException e) {
			recordError(userId, e.getReason());
			throw e;
		} catch (RuntimeException e) {
			log.error("Dropbox sync failed for user {}", userId, e);
			String msg = shorten(e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage());
			recordError(userId, msg);
			throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, msg, e);
		} finally {
			unlock(userId);
		}
	}

	private void recordError(Long userId, String msg) {
		try {
			tx.executeWithoutResult(status -> connections.findByUserId(userId).ifPresent(c -> {
				c.setLastSyncError(shorten(msg));
				connections.save(c);
			}));
		} catch (RuntimeException e) {
			log.warn("Could not record Dropbox sync error for user {}: {}", userId, e.getMessage());
		}
	}

	private static String shorten(String msg) {
		if (msg == null) {
			return "sync failed";
		}
		return msg.length() > 480 ? msg.substring(0, 480) : msg;
	}

	private DropboxSyncResponse syncUser(User user) {
		DropboxConnection conn;
		try {
			conn = auth.requireFreshConnection(user);
		} catch (ResponseStatusException e) {
			throw e;
		} catch (Exception e) {
			log.error("Dropbox auth refresh failed for user {}", user.getId(), e);
			throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Dropbox auth failed", e);
		}

		int upserted = 0;
		int skipped = 0;
		int failed = 0;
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
				byte[] bytes;
				try {
					bytes = needsDownload(user, entry) ? api.download(conn.getAccessToken(), entry.path()) : null;
				} catch (RuntimeException e) {
					// one unreadable file must not stop the whole vault from syncing
					log.warn("Dropbox download failed for {}: {}", entry.path(), e.getMessage());
					failed++;
					continue;
				}
				if (bytes != null && upsertFile(user, entry, bytes)) {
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

		String message = failed == 0 ? "ok" : failed + " file(s) could not be downloaded, will retry next sync";
		if (failed > 0) {
			// forget the cursor so the next sync lists everything again and retries the failed files
			// (unchanged files are skipped cheaply by their rev)
			conn.setCursorToken(null);
		}
		conn.setLastSyncAt(LocalDateTime.now());
		conn.setLastSyncError(failed == 0 ? null : message);
		connections.save(conn);
		return new DropboxSyncResponse(
				upserted,
				skipped,
				notes.countByUserId(user.getId()),
				message
		);
	}

	private boolean needsDownload(User user, DropboxApiClient.FileEntry entry) {
		Note existing = notes.findByUserIdAndPath(user.getId(), entry.path()).orElse(null);
		return existing == null || entry.rev() == null || !entry.rev().equals(existing.getDropboxRev());
	}

	private boolean upsertFile(User user, DropboxApiClient.FileEntry entry, byte[] bytes) {
		Note existing = notes.findByUserIdAndPath(user.getId(), entry.path()).orElse(null);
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

	public static String deriveTitle(String body, String path) {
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

	public static String deriveTags(String body) {
		if (!body.startsWith("---")) {
			return null;
		}
		int end = body.indexOf("---", 3);
		if (end < 0) {
			return null;
		}
		String front = body.substring(3, end);
		// [ \t]* rather than \s*: \s would swallow the newline and read a block list's "- a" as the value
		Matcher tags = Pattern.compile("(?m)^tags:[ \t]*\\[(.+)][ \t]*$").matcher(front);
		if (tags.find()) {
			return trimTitle(tags.group(1).replace("\"", "").replace("'", ""));
		}
		Matcher block = Pattern.compile("(?m)^tags:[ \t]*\\R((?:[ \t]*-.*(?:\\R|$))+)").matcher(front);
		if (block.find()) {
			List<String> items = new ArrayList<>();
			for (String line : block.group(1).split("\\R")) {
				String item = line.trim().substring(1).trim().replace("\"", "").replace("'", "");
				if (!item.isEmpty()) {
					items.add(item);
				}
			}
			return items.isEmpty() ? null : trimTitle(String.join(", ", items));
		}
		Matcher tagLine = Pattern.compile("(?m)^tags:[ \t]*(.+)$").matcher(front);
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

	public static LocalDateTime parseTime(String iso) {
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

	public static String sha256(String body) {
		try {
			MessageDigest md = MessageDigest.getInstance("SHA-256");
			byte[] dig = md.digest(body.getBytes(StandardCharsets.UTF_8));
			return HexFormat.of().formatHex(dig);
		} catch (Exception e) {
			return Integer.toHexString(body.hashCode());
		}
	}
}
