package fikv.ariseth.services;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;

import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import fikv.ariseth.dtos.ExpenseCategoryRequest;
import fikv.ariseth.dtos.ExpenseCategoryResponse;
import fikv.ariseth.entities.ExpenseCategory;
import fikv.ariseth.entities.User;
import fikv.ariseth.repositories.ExpenseCategoryRepository;

@Service
@Transactional
public class ExpenseCategoryService {

	/** name, color, icon; seeded for a user on the first GET when they have no category */
	static final List<String[]> DEFAULTS = List.of(
			new String[] {"Jedzenie", "#E8A33D", "utensils"},
			new String[] {"Mieszkanie", "#6C8CFF", "home"},
			new String[] {"Transport", "#4FB39A", "car"},
			new String[] {"Subskrypcje", "#B07CF0", "repeat"},
			new String[] {"Rozrywka", "#E06C8A", "film"},
			new String[] {"Zdrowie", "#59B0E0", "heart-pulse"},
			new String[] {"Inne", "#8A8A90", "circle"}
	);

	private static final BigDecimal MAX_BUDGET = new BigDecimal("9999999999.99");
	private static final Pattern COLOR = Pattern.compile("^#[0-9a-fA-F]{3,8}$");
	private static final Pattern ICON = Pattern.compile("^[a-z0-9-]{1,40}$");

	private final ExpenseCategoryRepository categories;
	private final CurrentUserService currentUserService;
	private final JdbcTemplate jdbc;

	public ExpenseCategoryService(
			ExpenseCategoryRepository categories,
			CurrentUserService currentUserService,
			JdbcTemplate jdbc
	) {
		this.categories = categories;
		this.currentUserService = currentUserService;
		this.jdbc = jdbc;
	}

	public List<ExpenseCategoryResponse> listMine() {
		User user = currentUserService.requireUser();
		if (categories.countByUserId(user.getId()) == 0) {
			seedDefaults(user.getId());
		}
		return categories.findByUserIdOrderBySortOrderAscIdAsc(user.getId()).stream()
				.map(ExpenseCategoryService::toResponse)
				.toList();
	}

	/** plain SQL with "on conflict do nothing": two parallel first GETs must not fail on the unique name index */
	private void seedDefaults(Long userId) {
		int order = 0;
		for (String[] d : DEFAULTS) {
			jdbc.update(
					"insert into expense_categories (user_id, name, color, icon, sort_order) values (?, ?, ?, ?, ?) on conflict do nothing",
					userId, d[0], d[1], d[2], order++
			);
		}
	}

	public ExpenseCategoryResponse create(ExpenseCategoryRequest req) {
		User user = currentUserService.requireUser();
		String name = requireName(req.name());
		if (categories.existsName(user.getId(), name.toLowerCase(Locale.ROOT))) {
			throw duplicate();
		}
		ExpenseCategory c = new ExpenseCategory();
		c.setUser(user);
		c.setName(name);
		c.setColor(req.color() == null || req.color().isBlank() ? "#8A8A90" : requireColor(req.color()));
		c.setIcon(optionalIcon(req.icon()));
		if (req.monthlyBudget() != null) {
			c.setMonthlyBudget(requireBudget(req.monthlyBudget()));
		}
		c.setSortOrder(req.sortOrder() != null ? req.sortOrder() : categories.maxSortOrder(user.getId()) + 1);
		return toResponse(saveOrConflict(c));
	}

	public ExpenseCategoryResponse update(Long id, ExpenseCategoryRequest req) {
		User user = currentUserService.requireUser();
		ExpenseCategory c = requireMine(id, user.getId());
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
		if (req.monthlyBudget() != null) {
			// negative value clears the budget (JSON null cannot be told apart from "absent")
			c.setMonthlyBudget(req.monthlyBudget().signum() < 0 ? null : requireBudget(req.monthlyBudget()));
		}
		if (req.sortOrder() != null) {
			c.setSortOrder(req.sortOrder());
		}
		return toResponse(saveOrConflict(c));
	}

	/** transactions keep existing; the DB sets their category_id to null (ON DELETE SET NULL) */
	public void delete(Long id) {
		User user = currentUserService.requireUser();
		categories.delete(requireMine(id, user.getId()));
		categories.flush();
	}

	/** for FinanceService: the category must belong to the current user */
	@Transactional(readOnly = true)
	public ExpenseCategory requireMine(Long id, Long userId) {
		return categories.findByIdAndUserId(id, userId)
				.orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Category not found"));
	}

	private ExpenseCategory saveOrConflict(ExpenseCategory c) {
		try {
			return categories.saveAndFlush(c);
		} catch (DataIntegrityViolationException e) {
			throw duplicate();
		}
	}

	private static ExpenseCategoryResponse toResponse(ExpenseCategory c) {
		BigDecimal budget = c.getMonthlyBudget() == null ? null : c.getMonthlyBudget().setScale(2, RoundingMode.HALF_UP);
		return new ExpenseCategoryResponse(c.getId(), c.getName(), c.getColor(), c.getIcon(), budget, c.getSortOrder());
	}

	private static ResponseStatusException duplicate() {
		return new ResponseStatusException(HttpStatus.CONFLICT, "Category with this name already exists");
	}

	private static BigDecimal requireBudget(BigDecimal raw) {
		BigDecimal v = raw.setScale(2, RoundingMode.HALF_UP);
		if (v.compareTo(MAX_BUDGET) > 0) {
			throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Budget is too large");
		}
		return v;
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
