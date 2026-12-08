package fikv.ariseth.services;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

import fikv.ariseth.dtos.JournalEntryRequest;
import fikv.ariseth.dtos.JournalEntryResponse;
import fikv.ariseth.dtos.JournalListItem;
import fikv.ariseth.dtos.JournalStatsResponse;
import fikv.ariseth.dtos.NoteCreateRequest;
import fikv.ariseth.dtos.NoteDetailResponse;
import fikv.ariseth.dtos.NoteUpdateRequest;
import fikv.ariseth.entities.DropboxConnection;
import fikv.ariseth.entities.Note;
import fikv.ariseth.entities.User;
import fikv.ariseth.repositories.DropboxConnectionRepository;
import fikv.ariseth.repositories.NoteRepository;

/** Journal entries are notes at {vaultRoot}/Dziennik/YYYY-MM-DD.md with a small YAML frontmatter. */
@Service
public class JournalService {

	public static final String FOLDER = "Dziennik";
	static final int EXCERPT_LENGTH = 140;
	static final int MOOD_DAYS = 30;
	private static final Pattern FILE = Pattern.compile("^(\\d{4}-\\d{2}-\\d{2})\\.md$", Pattern.CASE_INSENSITIVE);

	private final NoteRepository notes;
	private final DropboxConnectionRepository connections;
	private final NoteEditService editService;
	private final CurrentUserService currentUserService;
	private final TransactionTemplate readTx;

	public JournalService(
			NoteRepository notes,
			DropboxConnectionRepository connections,
			NoteEditService editService,
			CurrentUserService currentUserService,
			PlatformTransactionManager txManager
	) {
		this.notes = notes;
		this.connections = connections;
		this.editService = editService;
		this.currentUserService = currentUserService;
		this.readTx = new TransactionTemplate(txManager);
		this.readTx.setReadOnly(true);
	}

	@Transactional(readOnly = true)
	public List<JournalListItem> list(LocalDate from, LocalDate to) {
		User user = currentUserService.requireUser();
		List<JournalListItem> out = new ArrayList<>();
		entries(user).forEach((date, note) -> {
			if ((from != null && date.isBefore(from)) || (to != null && date.isAfter(to))) {
				return;
			}
			JournalFile.Parsed p = JournalFile.parse(note.getBody());
			out.add(new JournalListItem(date, note.getId(), p.mood(), p.energy(), p.tags(),
					excerpt(p.body()), wordCount(p.body())));
		});
		out.sort(Comparator.comparing(JournalListItem::date).reversed());
		return out;
	}

	@Transactional(readOnly = true)
	public JournalEntryResponse get(LocalDate date) {
		User user = currentUserService.requireUser();
		Note note = find(user, date);
		return note == null ? empty(date) : toResponse(date, note.getId(), note.getDropboxRev(), note.getBody());
	}

	private record Pending(String rootPath, Long existingId, String text) {
	}

	/** not transactional: Dropbox calls must not run inside a DB transaction */
	public JournalEntryResponse save(LocalDate date, JournalEntryRequest req) {
		User user = currentUserService.requireUser();
		if (req == null) {
			throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Request body is required");
		}
		requireScale(req.mood(), "mood");
		requireScale(req.energy(), "energy");
		// DropboxConnection and Note have @Lob columns: Postgres only reads them inside a transaction
		Pending pending = readTx.execute(s -> {
			DropboxConnection conn = connections.findByUserId(user.getId()).orElse(null);
			if (conn == null) {
				throw new JournalVaultNotConnectedException();
			}
			Note existing = find(user, date);
			if (existing == null) {
				return new Pending(conn.getRootPath(), null,
						JournalFile.serialize(req.mood(), req.energy(), req.tags(), req.gratitude(), List.of(), req.body()));
			}
			// keep unknown frontmatter keys of the current file
			JournalFile.Parsed old = JournalFile.parse(existing.getBody());
			return new Pending(conn.getRootPath(), existing.getId(),
					JournalFile.serialize(req.mood(), req.energy(), req.tags(), req.gratitude(), old.extraLines(), req.body()));
		});

		NoteDetailResponse saved;
		if (pending.existingId() == null) {
			saved = editService.create(new NoteCreateRequest(folderPath(pending.rootPath()), date.toString(), pending.text()));
		} else {
			saved = editService.update(pending.existingId(), new NoteUpdateRequest(pending.text(), req.baseRev()));
		}
		return toResponse(date, saved.id(), saved.dropboxRev(), saved.body());
	}

	@Transactional(readOnly = true)
	public JournalStatsResponse stats() {
		User user = currentUserService.requireUser();
		Map<LocalDate, Note> byDate = entries(user);
		LocalDate today = LocalDate.now();
		LocalDate start = today.minusDays(MOOD_DAYS - 1L);
		List<JournalStatsResponse.MoodPoint> series = new ArrayList<>();
		for (LocalDate d = start; !d.isAfter(today); d = d.plusDays(1)) {
			Note n = byDate.get(d);
			series.add(new JournalStatsResponse.MoodPoint(d, n == null ? null : JournalFile.parse(n.getBody()).mood()));
		}
		Set<LocalDate> dates = new HashSet<>(byDate.keySet());
		return new JournalStatsResponse(
				JournalStats.currentStreak(dates, today),
				JournalStats.longestStreak(dates),
				dates.size(),
				series
		);
	}

	private Map<LocalDate, Note> entries(User user) {
		String prefix = (root(user) + "/" + FOLDER + "/");
		Map<LocalDate, Note> out = new TreeMap<>();
		for (Note n : notes.findFullUnder(user.getId(), prefix.toLowerCase(Locale.ROOT), prefix.length())) {
			String name = n.getPath().substring(prefix.length());
			Matcher m = FILE.matcher(name);
			if (!m.matches()) {
				continue;
			}
			try {
				out.put(LocalDate.parse(m.group(1)), n);
			} catch (RuntimeException ignored) {
				// 2026-13-45.md and the like are not entries
			}
		}
		return out;
	}

	private Note find(User user, LocalDate date) {
		String path = root(user) + "/" + FOLDER + "/" + date + ".md";
		List<Note> hit = notes.findFullByPathLower(user.getId(), path.toLowerCase(Locale.ROOT));
		return hit.isEmpty() ? null : hit.get(0);
	}

	private String root(User user) {
		return trimSlash(connections.findByUserId(user.getId()).map(DropboxConnection::getRootPath).orElse(""));
	}

	static String folderPath(String root) {
		return trimSlash(root) + "/" + FOLDER;
	}

	private static String trimSlash(String p) {
		String s = p == null ? "" : p;
		while (s.endsWith("/")) {
			s = s.substring(0, s.length() - 1);
		}
		return s;
	}

	private static void requireScale(Integer v, String name) {
		if (v != null && (v < 1 || v > 5)) {
			throw new ResponseStatusException(HttpStatus.BAD_REQUEST, name + " must be between 1 and 5");
		}
	}

	private static JournalEntryResponse empty(LocalDate date) {
		return new JournalEntryResponse(date, null, null, null, null, List.of(), List.of(), "");
	}

	private static JournalEntryResponse toResponse(LocalDate date, Long id, String rev, String text) {
		JournalFile.Parsed p = JournalFile.parse(text);
		return new JournalEntryResponse(date, id, rev, p.mood(), p.energy(), p.tags(), p.gratitude(), p.body());
	}

	/** first ~140 characters of the body with markdown syntax roughly removed */
	static String excerpt(String body) {
		String s = body == null ? "" : body;
		s = s.replaceAll("(?s)```.*?```", " ")
				.replaceAll("(?s)<!--.*?-->", " ")
				.replaceAll("!\\[\\[[^\\]]*]]", " ")
				.replaceAll("!\\[([^\\]]*)]\\([^)]*\\)", "$1")
				.replaceAll("\\[\\[(?:[^\\]|]*\\|)?([^\\]]*)]]", "$1")
				.replaceAll("\\[([^\\]]*)]\\([^)]*\\)", "$1")
				.replaceAll("<[^>]+>", " ")
				.replaceAll("(?m)^\\s{0,3}#{1,6}\\s+", "")
				.replaceAll("(?m)^\\s*>+\\s?", "")
				.replaceAll("(?m)^\\s*(?:[-*+]|\\d+[.)])\\s+(?:\\[[ xX]]\\s+)?", "")
				.replaceAll("(?m)^\\s*([-*_])(\\s*\\1){2,}\\s*$", " ")
				.replaceAll("[*_~`]+", "")
				.replaceAll("\\s+", " ")
				.trim();
		if (s.length() <= EXCERPT_LENGTH) {
			return s;
		}
		return s.substring(0, EXCERPT_LENGTH).stripTrailing() + "…";
	}

	static int wordCount(String body) {
		if (body == null || body.isBlank()) {
			return 0;
		}
		int n = 0;
		for (String w : body.trim().split("\\s+")) {
			if (w.codePoints().anyMatch(Character::isLetterOrDigit)) {
				n++;
			}
		}
		return n;
	}
}
