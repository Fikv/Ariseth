package fikv.ariseth.services;

import java.text.Collator;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import fikv.ariseth.dtos.NoteDetailResponse;
import fikv.ariseth.dtos.NoteFolderResponse;
import fikv.ariseth.dtos.NoteSummaryResponse;
import fikv.ariseth.dtos.NoteTreeResponse;
import fikv.ariseth.entities.DropboxConnection;
import fikv.ariseth.entities.Note;
import fikv.ariseth.entities.User;
import fikv.ariseth.repositories.DropboxConnectionRepository;
import fikv.ariseth.repositories.NoteRepository;

@Service
@Transactional
public class NoteService {

	private final NoteRepository noteRepository;
	private final CurrentUserService currentUserService;
	private final DropboxConnectionRepository connections;
	private final JdbcTemplate jdbc;

	public NoteService(
			NoteRepository noteRepository,
			CurrentUserService currentUserService,
			DropboxConnectionRepository connections,
			JdbcTemplate jdbc
	) {
		this.noteRepository = noteRepository;
		this.currentUserService = currentUserService;
		this.connections = connections;
		this.jdbc = jdbc;
	}

	@Transactional(readOnly = true)
	public List<NoteSummaryResponse> listMine() {
		User user = currentUserService.requireUser();
		return noteRepository.findSummaries(user.getId());
	}

	@Transactional(readOnly = true)
	public NoteDetailResponse getMine(Long id) {
		User user = currentUserService.requireUser();
		Note note = noteRepository.findByIdAndUserId(id, user.getId())
				.orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Note not found"));
		return toDetail(note);
	}

	@Transactional(readOnly = true)
	public long countMine() {
		User user = currentUserService.requireUser();
		return noteRepository.countByUserId(user.getId());
	}

	/** direct children (sub-folders with recursive counts + notes) of one folder; blank = vault root */
	@Transactional(readOnly = true)
	public NoteTreeResponse treeMine(String folder) {
		User user = currentUserService.requireUser();
		String root = trimSlash(connections.findByUserId(user.getId())
				.map(DropboxConnection::getRootPath)
				.orElse(""));
		String current = folder == null || folder.isBlank() ? root : trimSlash(folder.trim());
		String prefix = current + "/";

		Map<String, String> folderPaths = new LinkedHashMap<>();
		Map<String, Long> counts = new LinkedHashMap<>();
		List<NoteSummaryResponse> notes = new ArrayList<>();
		List<NoteSummaryResponse> under = noteRepository.findSummariesUnder(
				user.getId(), prefix.toLowerCase(Locale.ROOT), prefix.length());
		for (NoteSummaryResponse n : under) {
			String rest = n.path().substring(prefix.length());
			int slash = rest.indexOf('/');
			if (slash < 0) {
				notes.add(n);
				continue;
			}
			String name = rest.substring(0, slash);
			String key = name.toLowerCase(Locale.ROOT);
			folderPaths.putIfAbsent(key, prefix + name);
			counts.merge(key, 1L, Long::sum);
		}

		Collator collator = Collator.getInstance(Locale.forLanguageTag("pl"));
		List<NoteFolderResponse> folders = new ArrayList<>();
		folderPaths.forEach((key, path) ->
				folders.add(new NoteFolderResponse(path.substring(prefix.length()), path, counts.get(key))));
		folders.sort(Comparator.comparing(NoteFolderResponse::name, collator));
		notes.sort(Comparator.comparing(NoteSummaryResponse::title, collator));
		return new NoteTreeResponse(root, current, folders, notes);
	}

	@Transactional(readOnly = true)
	public List<NoteSummaryResponse> searchMine(String q, int limit) {
		User user = currentUserService.requireUser();
		if (q == null || q.isBlank()) {
			return List.of();
		}
		int size = Math.max(1, Math.min(limit, 500));
		String pattern = "%" + escapeLike(q.trim().toLowerCase(Locale.ROOT)) + "%";
		return noteRepository.search(user.getId(), pattern, PageRequest.of(0, size));
	}

	/** resolve an Obsidian wikilink target ("Note", "Folder/Note", "Note.md") to a note */
	@Transactional(readOnly = true)
	public NoteSummaryResponse resolveMine(String target) {
		User user = currentUserService.requireUser();
		String t = target == null ? "" : target.trim();
		int cut = indexOfAny(t, '|', '#');
		if (cut >= 0) {
			t = t.substring(0, cut).trim();
		}
		while (t.startsWith("/")) {
			t = t.substring(1);
		}
		String lower = t.toLowerCase(Locale.ROOT);
		if (lower.endsWith(".md")) {
			lower = lower.substring(0, lower.length() - 3);
		}
		if (lower.isBlank()) {
			throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "target is required");
		}
		PageRequest first = PageRequest.of(0, 1);
		List<NoteSummaryResponse> hit = noteRepository.findByPathPattern(
				user.getId(), "%/" + escapeLike(lower) + ".md", first);
		if (hit.isEmpty()) {
			hit = noteRepository.findByTitleLower(user.getId(), lower, first);
		}
		return hit.stream().findFirst()
				.orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Note not found"));
	}

	public long deleteAllMine() {
		return deleteAllForUser(currentUserService.requireUser().getId());
	}

	/**
	 * Removes every imported note of the user and resets the Dropbox cursor so the next
	 * sync imports from scratch. Bodies are Postgres large objects (@Lob), so they are
	 * unlinked first, otherwise they would stay in pg_largeobject forever.
	 */
	public long deleteAllForUser(Long userId) {
		jdbc.query(
				"select lo_unlink(cast(body as oid)) from notes where user_id = ? and body ~ '^[0-9]+$'",
				rs -> { },
				userId
		);
		long deleted = noteRepository.deleteAllByUserId(userId);
		connections.findByUserId(userId).ifPresent(c -> {
			c.setCursorToken(null);
			connections.save(c);
		});
		return deleted;
	}

	private static String trimSlash(String p) {
		String s = p == null ? "" : p;
		while (s.endsWith("/")) {
			s = s.substring(0, s.length() - 1);
		}
		return s;
	}

	private static String escapeLike(String s) {
		return s.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_");
	}

	private static int indexOfAny(String s, char a, char b) {
		int i = s.indexOf(a);
		int j = s.indexOf(b);
		if (i < 0) {
			return j;
		}
		return j < 0 ? i : Math.min(i, j);
	}

	private NoteSummaryResponse toSummary(Note n) {
		return new NoteSummaryResponse(
				n.getId(),
				n.getPath(),
				n.getTitle(),
				n.getTags(),
				n.getDropboxModified(),
				n.getUpdatedTimestamp()
		);
	}

	static NoteDetailResponse toDetail(Note n) {
		return new NoteDetailResponse(
				n.getId(),
				n.getPath(),
				n.getTitle(),
				n.getBody(),
				n.getTags(),
				n.getDropboxModified(),
				n.getCreatedTimestamp(),
				n.getUpdatedTimestamp(),
				n.getDropboxRev()
		);
	}
}
