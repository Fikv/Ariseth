package fikv.ariseth.services;

import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.TreeSet;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import fikv.ariseth.dtos.LinkedNoteResponse;
import fikv.ariseth.dtos.NoteLinksResponse;
import fikv.ariseth.dtos.NoteSummaryResponse;
import fikv.ariseth.entities.NoteLink;
import fikv.ariseth.entities.Task;
import fikv.ariseth.entities.User;
import fikv.ariseth.repositories.NoteLinkRepository;
import fikv.ariseth.repositories.NoteRepository;
import fikv.ariseth.repositories.TaskRepository;

/**
 * Notes attached to tasks and days. Links are stored by note path and resolved to the
 * current note row at read time; daily notes named exactly "YYYY-MM-DD.md" are attached
 * to their date automatically (computed, never stored).
 */
@Service
@Transactional
public class NoteLinkService {

	private static final Pattern DAILY = Pattern.compile("(?:^|/)(\\d{4}-\\d{2}-\\d{2})\\.md$", Pattern.CASE_INSENSITIVE);
	static final int MAX_RANGE_DAYS = 400;

	private final NoteLinkRepository links;
	private final NoteRepository notes;
	private final TaskRepository tasks;
	private final CurrentUserService currentUserService;

	public NoteLinkService(
			NoteLinkRepository links,
			NoteRepository notes,
			TaskRepository tasks,
			CurrentUserService currentUserService
	) {
		this.links = links;
		this.notes = notes;
		this.tasks = tasks;
		this.currentUserService = currentUserService;
	}

	// ---- tasks ----

	@Transactional(readOnly = true)
	public List<LinkedNoteResponse> taskNotes(Long taskId) {
		User user = currentUserService.requireUser();
		requireTask(taskId, user);
		return resolve(user.getId(), links.findPathsForTask(user.getId(), taskId), List.of());
	}

	public List<LinkedNoteResponse> linkToTask(Long taskId, Long noteId) {
		User user = currentUserService.requireUser();
		Task task = requireTask(taskId, user);
		NoteSummaryResponse note = requireNote(noteId, user);
		if (!links.existsForTask(user.getId(), taskId, note.path())) {
			NoteLink link = new NoteLink();
			link.setUser(user);
			link.setNotePath(note.path());
			link.setTask(task);
			links.saveAndFlush(link);
		}
		return resolve(user.getId(), links.findPathsForTask(user.getId(), taskId), List.of());
	}

	public List<LinkedNoteResponse> unlinkFromTask(Long taskId, String path) {
		User user = currentUserService.requireUser();
		requireTask(taskId, user);
		links.deleteForTask(user.getId(), taskId, requirePath(path));
		return resolve(user.getId(), links.findPathsForTask(user.getId(), taskId), List.of());
	}

	// ---- days ----

	@Transactional(readOnly = true)
	public List<LinkedNoteResponse> dayNotes(LocalDate date) {
		User user = currentUserService.requireUser();
		return dayNotes(user.getId(), date);
	}

	public List<LinkedNoteResponse> linkToDay(LocalDate date, Long noteId) {
		User user = currentUserService.requireUser();
		NoteSummaryResponse note = requireNote(noteId, user);
		// a daily note of this very date is already attached automatically
		if (!date.equals(autoDate(note.path())) && !links.existsForDay(user.getId(), date, note.path())) {
			NoteLink link = new NoteLink();
			link.setUser(user);
			link.setNotePath(note.path());
			link.setPlanDate(date);
			links.saveAndFlush(link);
		}
		return dayNotes(user.getId(), date);
	}

	/** auto daily notes can't be removed: deleting their path is a no-op */
	public List<LinkedNoteResponse> unlinkFromDay(LocalDate date, String path) {
		User user = currentUserService.requireUser();
		links.deleteForDay(user.getId(), date, requirePath(path));
		return dayNotes(user.getId(), date);
	}

	/** {"2026-12-03": 2, ...} distinct notes per day (manual + auto), days without notes omitted */
	@Transactional(readOnly = true)
	public Map<String, Integer> dayCounts(LocalDate from, LocalDate to) {
		User user = currentUserService.requireUser();
		if (from == null || to == null || to.isBefore(from)) {
			throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "from and to are required, from <= to");
		}
		if (ChronoUnit.DAYS.between(from, to) > MAX_RANGE_DAYS) {
			throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Range too long (max " + MAX_RANGE_DAYS + " days)");
		}
		Map<LocalDate, Set<String>> perDay = new HashMap<>();
		for (String path : notes.findDailyNotePathsBetween(user.getId(), from.toString(), to.toString())) {
			LocalDate d = autoDate(path);
			if (d != null && !d.isBefore(from) && !d.isAfter(to)) {
				perDay.computeIfAbsent(d, k -> new HashSet<>()).add(path.toLowerCase(Locale.ROOT));
			}
		}
		for (Object[] row : links.findDayLinksBetween(user.getId(), from, to)) {
			perDay.computeIfAbsent((LocalDate) row[0], k -> new HashSet<>()).add(((String) row[1]).toLowerCase(Locale.ROOT));
		}
		Map<String, Integer> out = new TreeMap<>();
		perDay.forEach((d, paths) -> out.put(d.toString(), paths.size()));
		return out;
	}

	// ---- notes ----

	@Transactional(readOnly = true)
	public NoteLinksResponse noteLinks(Long noteId) {
		User user = currentUserService.requireUser();
		NoteSummaryResponse note = requireNote(noteId, user);
		List<NoteLinksResponse.LinkedTask> linkedTasks = new ArrayList<>();
		Set<LocalDate> days = new TreeSet<>();
		LocalDate auto = autoDate(note.path());
		if (auto != null) {
			days.add(auto);
		}
		for (NoteLink l : links.findAllForPath(user.getId(), note.path().toLowerCase(Locale.ROOT))) {
			if (l.getTask() != null) {
				Task t = l.getTask();
				linkedTasks.add(new NoteLinksResponse.LinkedTask(
						t.getId(),
						t.getTitle(),
						t.getDayPlan() != null ? t.getDayPlan().getPlanDate() : null
				));
			} else if (l.getPlanDate() != null) {
				days.add(l.getPlanDate());
			}
		}
		return new NoteLinksResponse(linkedTasks, new ArrayList<>(days));
	}

	// ---- helpers ----

	private List<LinkedNoteResponse> dayNotes(Long userId, LocalDate date) {
		String name = date.toString() + ".md";
		List<NoteSummaryResponse> auto = notes.findDailyNotes(userId, "%/" + name, name);
		return resolve(userId, links.findPathsForDay(userId, date), auto);
	}

	/** auto notes first, then manual links in creation order; a manual link to an auto note is shown once */
	List<LinkedNoteResponse> resolve(Long userId, List<String> manualPaths, List<NoteSummaryResponse> autoNotes) {
		Set<String> lower = new LinkedHashSet<>();
		for (String p : manualPaths) {
			lower.add(p.toLowerCase(Locale.ROOT));
		}
		Map<String, NoteSummaryResponse> found = new HashMap<>();
		if (!lower.isEmpty()) {
			for (NoteSummaryResponse n : notes.findSummariesByPathsLower(userId, lower)) {
				found.put(n.path().toLowerCase(Locale.ROOT), n);
			}
		}
		return merge(manualPaths, autoNotes, found);
	}

	static List<LinkedNoteResponse> merge(
			Collection<String> manualPaths,
			List<NoteSummaryResponse> autoNotes,
			Map<String, NoteSummaryResponse> foundByLowerPath
	) {
		List<LinkedNoteResponse> out = new ArrayList<>();
		Set<String> seen = new HashSet<>();
		for (NoteSummaryResponse n : autoNotes) {
			if (seen.add(n.path().toLowerCase(Locale.ROOT))) {
				out.add(new LinkedNoteResponse(n.id(), n.path(), n.title(), true, false));
			}
		}
		for (String path : manualPaths) {
			String key = path.toLowerCase(Locale.ROOT);
			if (!seen.add(key)) {
				continue;
			}
			NoteSummaryResponse n = foundByLowerPath.get(key);
			if (n != null) {
				out.add(new LinkedNoteResponse(n.id(), n.path(), n.title(), false, false));
			} else {
				out.add(new LinkedNoteResponse(null, path, fileTitle(path), false, true));
			}
		}
		return out;
	}

	/** date of a daily note: file name exactly "YYYY-MM-DD.md" (any folder), else null */
	static LocalDate autoDate(String path) {
		if (path == null) {
			return null;
		}
		Matcher m = DAILY.matcher(path);
		if (!m.find()) {
			return null;
		}
		try {
			return LocalDate.parse(m.group(1));
		} catch (DateTimeParseException e) {
			return null;
		}
	}

	static String fileTitle(String path) {
		int slash = path.lastIndexOf('/');
		String name = slash >= 0 ? path.substring(slash + 1) : path;
		String lower = name.toLowerCase(Locale.ROOT);
		if (lower.endsWith(".md")) {
			name = name.substring(0, name.length() - 3);
		} else if (lower.endsWith(".markdown")) {
			name = name.substring(0, name.length() - 9);
		}
		return name.isBlank() ? path : name;
	}

	private Task requireTask(Long taskId, User user) {
		return tasks.findByIdForUser(taskId, user.getId())
				.orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Task not found"));
	}

	private NoteSummaryResponse requireNote(Long noteId, User user) {
		if (noteId == null) {
			throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "noteId is required");
		}
		return notes.findSummaryById(noteId, user.getId())
				.orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Note not found"));
	}

	private static String requirePath(String path) {
		if (path == null || path.isBlank()) {
			throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "path is required");
		}
		return path;
	}
}
