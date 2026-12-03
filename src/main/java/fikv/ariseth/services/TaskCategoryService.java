package fikv.ariseth.services;

import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Pattern;

import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import fikv.ariseth.dtos.TaskCategoryRef;
import fikv.ariseth.dtos.TaskCategoryRequest;
import fikv.ariseth.dtos.TaskCategoryResponse;
import fikv.ariseth.entities.TaskCategory;
import fikv.ariseth.entities.User;
import fikv.ariseth.repositories.TaskCategoryRepository;

@Service
@Transactional
public class TaskCategoryService {

	/** name, color, lucide icon; seeded for a user on the first GET when they have no category */
	static final List<String[]> DEFAULTS = List.of(
			new String[] {"Praca/Tech", "#4c8dff", "laptop"},
			new String[] {"Dom", "#f59e0b", "house"},
			new String[] {"Zdrowie", "#22c55e", "heart-pulse"},
			new String[] {"Zakupy", "#ec4899", "shopping-cart"},
			new String[] {"Sprawy/urzędy", "#a855f7", "file-text"},
			new String[] {"Nauka", "#06b6d4", "graduation-cap"},
			new String[] {"Osobiste", "#f97316", "user"}
	);

	private static final Pattern COLOR = Pattern.compile("^#[0-9a-fA-F]{3,8}$");
	private static final Pattern ICON = Pattern.compile("^[a-z0-9-]{1,40}$");

	private final TaskCategoryRepository categories;
	private final CurrentUserService currentUserService;
	private final JdbcTemplate jdbc;

	public TaskCategoryService(
			TaskCategoryRepository categories,
			CurrentUserService currentUserService,
			JdbcTemplate jdbc
	) {
		this.categories = categories;
		this.currentUserService = currentUserService;
		this.jdbc = jdbc;
	}

	public List<TaskCategoryResponse> listMine() {
		User user = currentUserService.requireUser();
		if (categories.countByUserId(user.getId()) == 0) {
			seedDefaults(user.getId());
		}
		Map<Long, Long> counts = new HashMap<>();
		for (Object[] row : categories.countTasksPerCategory(user.getId())) {
			counts.put(((Number) row[0]).longValue(), ((Number) row[1]).longValue());
		}
		return categories.findByUserIdOrderBySortOrderAscIdAsc(user.getId()).stream()
				.map(c -> toResponse(c, counts.getOrDefault(c.getId(), 0L)))
				.toList();
	}

	/** plain SQL with "on conflict do nothing": two parallel first GETs must not fail on the unique name index */
	private void seedDefaults(Long userId) {
		int order = 0;
		for (String[] d : DEFAULTS) {
			jdbc.update(
					"insert into task_categories (user_id, name, color, icon, sort_order) values (?, ?, ?, ?, ?) on conflict do nothing",
					userId, d[0], d[1], d[2], order++
			);
		}
	}

	public TaskCategoryResponse create(TaskCategoryRequest req) {
		User user = currentUserService.requireUser();
		String name = requireName(req.name());
		if (categories.existsName(user.getId(), name.toLowerCase(Locale.ROOT))) {
			throw duplicate();
		}
		TaskCategory c = new TaskCategory();
		c.setUser(user);
		c.setName(name);
		c.setColor(req.color() == null || req.color().isBlank() ? "#64748b" : requireColor(req.color()));
		c.setIcon(optionalIcon(req.icon()));
		c.setSortOrder(req.sortOrder() != null ? req.sortOrder() : categories.maxSortOrder(user.getId()) + 1);
		return toResponse(saveOrConflict(c), 0);
	}

	public TaskCategoryResponse update(Long id, TaskCategoryRequest req) {
		User user = currentUserService.requireUser();
		TaskCategory c = requireMine(id, user.getId());
		if (req.name() != null) {
			String name = requireName(req.name());
			if (categories.existsNameExcept(user.getId(), name.toLowerCase(Locale.ROOT), id)) {
				throw duplicate();
			}
			c.setName(name);
		}
		if (req.color() != null) {
			c.setColor(requireColor(req.color()));
		}
		if (req.icon() != null) {
			c.setIcon(optionalIcon(req.icon()));
		}
		if (req.sortOrder() != null) {
			c.setSortOrder(req.sortOrder());
		}
		TaskCategory saved = saveOrConflict(c);
		long count = 0;
		for (Object[] row : categories.countTasksPerCategory(user.getId())) {
			if (((Number) row[0]).longValue() == saved.getId()) {
				count = ((Number) row[1]).longValue();
			}
		}
		return toResponse(saved, count);
	}

	/** tasks keep existing; the DB sets their category_id to null (ON DELETE SET NULL) */
	public void delete(Long id) {
		User user = currentUserService.requireUser();
		categories.delete(requireMine(id, user.getId()));
		categories.flush();
	}

	/** for TaskService: the category must belong to the current user */
	@Transactional(readOnly = true)
	public TaskCategory requireMine(Long id, Long userId) {
		return categories.findByIdAndUserId(id, userId)
				.orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Category not found"));
	}

	public static TaskCategoryRef toRef(TaskCategory c) {
		if (c == null) {
			return null;
		}
		return new TaskCategoryRef(c.getId(), c.getName(), c.getColor(), c.getIcon());
	}

	private TaskCategory saveOrConflict(TaskCategory c) {
		try {
			return categories.saveAndFlush(c);
		} catch (DataIntegrityViolationException e) {
			throw duplicate();
		}
	}

	private static TaskCategoryResponse toResponse(TaskCategory c, long taskCount) {
		return new TaskCategoryResponse(c.getId(), c.getName(), c.getColor(), c.getIcon(), c.getSortOrder(), taskCount);
	}

	private static ResponseStatusException duplicate() {
		return new ResponseStatusException(HttpStatus.CONFLICT, "Category with this name already exists");
	}

	private static String requireName(String raw) {
		String name = raw == null ? "" : raw.trim();
		if (name.isEmpty()) {
			throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Category name is required");
		}
		if (name.length() > 40) {
			throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Category name is too long (max 40)");
		}
		return name;
	}

	private static String requireColor(String raw) {
		String color = raw.trim();
		if (!COLOR.matcher(color).matches()) {
			throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Color must be a hex value like #4c8dff");
		}
		return color;
	}

	private static String optionalIcon(String raw) {
		if (raw == null || raw.isBlank()) {
			return null;
		}
		String icon = raw.trim();
		if (!ICON.matcher(icon).matches()) {
			throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Icon must be a lucide icon name (kebab-case)");
		}
		return icon;
	}
}
