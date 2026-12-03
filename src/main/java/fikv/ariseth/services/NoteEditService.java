package fikv.ariseth.services;

import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.Optional;
import java.util.function.Supplier;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.orm.ObjectOptimisticLockingFailureException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

import fikv.ariseth.dtos.NoteCreateRequest;
import fikv.ariseth.dtos.NoteDetailResponse;
import fikv.ariseth.dtos.NoteUpdateRequest;
import fikv.ariseth.entities.DropboxConnection;
import fikv.ariseth.entities.Note;
import fikv.ariseth.entities.User;
import fikv.ariseth.repositories.DropboxConnectionRepository;
import fikv.ariseth.repositories.NoteRepository;

/**
 * Writes notes back to Dropbox (files/upload) and mirrors the result in the notes table.
 * Not @Transactional: Dropbox calls run outside DB transactions, and the per-user sync
 * guard wraps the whole save so a running sync can't touch the same row meanwhile.
 */
@Service
public class NoteEditService {

	private static final Logger log = LoggerFactory.getLogger(NoteEditService.class);

	private final NoteRepository notes;
	private final DropboxConnectionRepository connections;
	private final DropboxAuthService auth;
	private final DropboxApiClient api;
	private final DropboxSyncService sync;
	private final CurrentUserService currentUserService;
	private final JdbcTemplate jdbc;
	private final TransactionTemplate tx;

	public NoteEditService(
			NoteRepository notes,
			DropboxConnectionRepository connections,
			DropboxAuthService auth,
			DropboxApiClient api,
			DropboxSyncService sync,
			CurrentUserService currentUserService,
			JdbcTemplate jdbc,
			PlatformTransactionManager txManager
	) {
		this.notes = notes;
		this.connections = connections;
		this.auth = auth;
		this.api = api;
		this.sync = sync;
		this.currentUserService = currentUserService;
		this.jdbc = jdbc;
		this.tx = new TransactionTemplate(txManager);
	}

	public NoteDetailResponse update(Long id, NoteUpdateRequest req) {
		User user = currentUserService.requireUser();
		if (req == null || req.body() == null) {
			throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "body is required");
		}
		String[] pathAndRev = tx.execute(s -> notes.findByIdAndUserId(id, user.getId())
				.map(n -> new String[] {n.getPath(), n.getDropboxRev()})
				.orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Note not found")));
		String path = pathAndRev[0];
		String baseRev = req.baseRev() != null && !req.baseRev().isBlank() ? req.baseRev().trim() : pathAndRev[1];
		if (baseRev == null) {
			throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "baseRev is required");
		}
		String body = req.body();

		return withUserLock(user, () -> {
			String token = requireWritableToken(user);
			DropboxApiClient.UploadResult up;
			try {
				up = api.upload(token, path, body.getBytes(StandardCharsets.UTF_8), DropboxApiClient.WriteMode.update(baseRev));
			} catch (DropboxApiClient.ConflictException e) {
				throw remoteConflict(token, path);
			}
			return persist(user, id, up.path(), up, body);
		});
	}

	public NoteDetailResponse create(NoteCreateRequest req) {
		User user = currentUserService.requireUser();
		if (req == null) {
			throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Request body is required");
		}
		String name = cleanName(req.name());
		String body = req.body() == null ? "" : req.body();
		String root = trimSlash(tx.execute(s -> connections.findByUserId(user.getId())
				.map(DropboxConnection::getRootPath)
				.orElse("")));
		String folder = resolveFolder(req.folder(), root);
		String path = folder + "/" + name + ".md";

		return withUserLock(user, () -> {
			String token = requireWritableToken(user);
			DropboxApiClient.UploadResult up;
			try {
				up = api.upload(token, path, body.getBytes(StandardCharsets.UTF_8), DropboxApiClient.WriteMode.add());
			} catch (DropboxApiClient.ConflictException e) {
				throw new ResponseStatusException(HttpStatus.CONFLICT, "A note with this name already exists");
			}
			return persist(user, null, up.path(), up, body);
		});
	}

	private <T> T withUserLock(User user, Supplier<T> work) {
		if (!sync.tryLock(user.getId())) {
			throw new ResponseStatusException(HttpStatus.CONFLICT, "Dropbox sync is running, try saving again in a moment");
		}
		try {
			return work.get();
		} catch (DropboxApiClient.MissingScopeException e) {
			throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Dropbox did not allow writing — reconnect Dropbox to grant edit access");
		} catch (DataIntegrityViolationException | ObjectOptimisticLockingFailureException e) {
			log.warn("Note save for user {} clashed with another change: {}", user.getId(), e.getMessage());
			throw new ResponseStatusException(HttpStatus.CONFLICT, "The note was changed at the same time, reload it and try again");
		} catch (IllegalStateException e) {
			log.warn("Dropbox write failed for user {}: {}", user.getId(), e.getMessage());
			throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, shorten(e.getMessage()));
		} finally {
			sync.unlock(user.getId());
		}
	}

	/** 403 unless the connection was granted files.content.write; returns a fresh access token */
	private String requireWritableToken(User user) {
		return tx.execute(s -> {
			DropboxConnection conn = connections.findByUserId(user.getId())
					.orElseThrow(() -> new ResponseStatusException(HttpStatus.FORBIDDEN, "Dropbox is not connected"));
			if (!conn.canWrite()) {
				throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Reconnect Dropbox to allow editing notes");
			}
			return auth.requireFreshConnection(user).getAccessToken();
		});
	}

	private NoteConflictException remoteConflict(String token, String path) {
		String remoteBody = null;
		String remoteRev = null;
		try {
			DropboxApiClient.DownloadResult remote = api.downloadWithRev(token, path);
			remoteBody = new String(remote.bytes(), StandardCharsets.UTF_8);
			remoteRev = remote.rev();
		} catch (RuntimeException e) {
			log.warn("Could not download remote version of {}: {}", path, e.getMessage());
		}
		return new NoteConflictException("The note was changed in Dropbox since you opened it", remoteBody, remoteRev);
	}

	/**
	 * Mirrors an uploaded file into the notes table (same fields the sync derives), so the next
	 * sync sees an equal rev and skips it. The replaced body large object is unlinked.
	 */
	private NoteDetailResponse persist(User user, Long noteId, String storedPath, DropboxApiClient.UploadResult up, String body) {
		return tx.execute(s -> {
			Optional<Note> found = noteId != null ? notes.findByIdAndUserId(noteId, user.getId()) : Optional.empty();
			Note note = found.or(() -> notes.findByUserIdAndPath(user.getId(), storedPath)).orElseGet(Note::new);
			String oldOid = note.getId() == null ? null : bodyOid(note.getId());
			if (note.getId() == null) {
				note.setUser(user);
				note.setPath(storedPath);
			}
			note.setBody(body);
			note.setContentHash(DropboxSyncService.sha256(body));
			note.setTitle(DropboxSyncService.deriveTitle(body, note.getPath()));
			note.setTags(DropboxSyncService.deriveTags(body));
			note.setDropboxRev(up.rev());
			note.setDropboxModified(DropboxSyncService.parseTime(up.serverModified()));
			Note saved = notes.saveAndFlush(note);
			if (oldOid != null) {
				String newOid = bodyOid(saved.getId());
				if (!oldOid.equals(newOid)) {
					jdbc.query("select lo_unlink(cast(? as oid))", rs -> { }, Long.parseLong(oldOid));
				}
			}
			return NoteService.toDetail(saved);
		});
	}

	/** the large-object OID stored in notes.body (null if the column holds plain text) */
	private String bodyOid(Long noteId) {
		String raw = jdbc.query(
				"select body from notes where id = ?",
				rs -> rs.next() ? rs.getString(1) : null,
				noteId
		);
		return raw != null && raw.matches("[0-9]+") ? raw : null;
	}

	static String cleanName(String raw) {
		String name = raw == null ? "" : raw.trim();
		if (name.toLowerCase(Locale.ROOT).endsWith(".md")) {
			name = name.substring(0, name.length() - 3).trim();
		}
		if (name.isEmpty()) {
			throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Note name is required");
		}
		if (name.length() > 200 || name.contains("/") || name.contains("\\") || name.startsWith(".")) {
			throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid note name");
		}
		return name;
	}

	/** blank = vault root; otherwise a full path that must lie inside the vault root */
	static String resolveFolder(String raw, String root) {
		String folder = raw == null ? "" : trimSlash(raw.trim());
		if (folder.isEmpty()) {
			return root;
		}
		if (!folder.startsWith("/") || folder.contains("/../") || folder.endsWith("/..")) {
			throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid folder");
		}
		String lower = folder.toLowerCase(Locale.ROOT);
		String rootLower = root.toLowerCase(Locale.ROOT);
		if (!rootLower.isEmpty() && !lower.equals(rootLower) && !lower.startsWith(rootLower + "/")) {
			throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Folder must be inside the vault");
		}
		return folder;
	}

	private static String trimSlash(String p) {
		String s = p == null ? "" : p;
		while (s.endsWith("/")) {
			s = s.substring(0, s.length() - 1);
		}
		return s;
	}

	private static String shorten(String msg) {
		if (msg == null) {
			return "Dropbox write failed";
		}
		return msg.length() > 300 ? msg.substring(0, 300) : msg;
	}
}
