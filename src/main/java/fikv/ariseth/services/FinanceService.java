package fikv.ariseth.services;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.DateTimeException;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import fikv.ariseth.dtos.FinanceSummaryResponse;
import fikv.ariseth.dtos.FinanceSummaryResponse.CategorySpend;
import fikv.ariseth.dtos.FinanceSummaryResponse.DailySpend;
import fikv.ariseth.dtos.TransactionCategoryRef;
import fikv.ariseth.dtos.TransactionRequest;
import fikv.ariseth.dtos.TransactionResponse;
import fikv.ariseth.entities.ExpenseCategory;
import fikv.ariseth.entities.FinanceTransaction;
import fikv.ariseth.entities.TransactionType;
import fikv.ariseth.entities.User;
import fikv.ariseth.repositories.ExpenseCategoryRepository;
import fikv.ariseth.repositories.FinanceTransactionRepository;

@Service
@Transactional
public class FinanceService {

	static final String UNCATEGORISED_NAME = "Bez kategorii";
	static final String UNCATEGORISED_COLOR = "#6B6B73";

	private static final LocalDate MIN_DATE = LocalDate.of(1900, 1, 1);
	private static final LocalDate MAX_DATE = LocalDate.of(9999, 12, 31);
	private static final BigDecimal MAX_AMOUNT = new BigDecimal("9999999999.99");

	private final FinanceTransactionRepository transactions;
	private final ExpenseCategoryRepository categories;
	private final ExpenseCategoryService categoryService;
	private final CurrentUserService currentUserService;

	public FinanceService(
			FinanceTransactionRepository transactions,
			ExpenseCategoryRepository categories,
			ExpenseCategoryService categoryService,
			CurrentUserService currentUserService
	) {
		this.transactions = transactions;
		this.categories = categories;
		this.categoryService = categoryService;
		this.currentUserService = currentUserService;
	}

	@Transactional(readOnly = true)
	public List<TransactionResponse> list(LocalDate from, LocalDate to) {
		User user = currentUserService.requireUser();
		return transactions.findInRange(user.getId(), from != null ? from : MIN_DATE, to != null ? to : MAX_DATE)
				.stream().map(FinanceService::toResponse).toList();
	}

	public TransactionResponse create(TransactionRequest req) {
		User user = currentUserService.requireUser();
		FinanceTransaction t = new FinanceTransaction();
		t.setUser(user);
		t.setType(requireType(req.type()));
		t.setAmount(requireAmount(req.amount()));
		t.setDate(requireDate(req.date()));
		t.setDescription(description(req.description()));
		t.setNote(blankToNull(req.note()));
		t.setCategory(req.categoryId() == null ? null : categoryService.requireMine(req.categoryId(), user.getId()));
		return toResponse(transactions.saveAndFlush(t));
	}

	/** PUT replaces the whole transaction (categoryId null clears the category) */
	public TransactionResponse update(Long id, TransactionRequest req) {
		User user = currentUserService.requireUser();
		FinanceTransaction t = requireMine(id, user.getId());
		t.setType(requireType(req.type()));
		t.setAmount(requireAmount(req.amount()));
		t.setDate(requireDate(req.date()));
		t.setDescription(description(req.description()));
		t.setNote(blankToNull(req.note()));
		t.setCategory(req.categoryId() == null ? null : categoryService.requireMine(req.categoryId(), user.getId()));
		return toResponse(transactions.saveAndFlush(t));
	}

	public void delete(Long id) {
		User user = currentUserService.requireUser();
		transactions.delete(requireMine(id, user.getId()));
	}

	@Transactional(readOnly = true)
	public FinanceSummaryResponse summary(String month) {
		User user = currentUserService.requireUser();
		YearMonth ym = parseMonth(month);
		List<FinanceTransaction> txs = transactions.findInRange(user.getId(), ym.atDay(1), ym.atEndOfMonth());
		List<ExpenseCategory> cats = categories.findByUserIdOrderBySortOrderAscIdAsc(user.getId());
		return computeSummary(ym, txs, cats);
	}

	/** pure computation, kept separate from the data access so it can be tested directly */
	static FinanceSummaryResponse computeSummary(YearMonth ym, List<FinanceTransaction> txs, List<ExpenseCategory> cats) {
		BigDecimal spent = BigDecimal.ZERO;
		BigDecimal income = BigDecimal.ZERO;
		BigDecimal uncategorised = BigDecimal.ZERO;
		Map<Long, BigDecimal> perCategory = new LinkedHashMap<>();
		Map<LocalDate, BigDecimal> perDay = new LinkedHashMap<>();
		for (int d = 1; d <= ym.lengthOfMonth(); d++) {
			perDay.put(ym.atDay(d), BigDecimal.ZERO);
		}

		for (FinanceTransaction t : txs) {
			if (t.getDate() == null || !YearMonth.from(t.getDate()).equals(ym)) {
				continue;
			}
			if (t.getType() == TransactionType.INCOME) {
				income = income.add(t.getAmount());
				continue;
			}
			spent = spent.add(t.getAmount());
			perDay.merge(t.getDate(), t.getAmount(), BigDecimal::add);
			if (t.getCategory() == null) {
				uncategorised = uncategorised.add(t.getAmount());
			} else {
				perCategory.merge(t.getCategory().getId(), t.getAmount(), BigDecimal::add);
			}
		}

		BigDecimal budgetTotal = BigDecimal.ZERO;
		List<CategorySpend> byCategory = new ArrayList<>();
		for (ExpenseCategory c : cats) {
			BigDecimal budget = c.getMonthlyBudget() == null ? null : money(c.getMonthlyBudget());
			if (budget != null) {
				budgetTotal = budgetTotal.add(budget);
			}
			byCategory.add(new CategorySpend(
					c.getId(), c.getName(), c.getColor(),
					money(perCategory.getOrDefault(c.getId(), BigDecimal.ZERO)), budget));
		}
		if (uncategorised.signum() > 0) {
			byCategory.add(new CategorySpend(null, UNCATEGORISED_NAME, UNCATEGORISED_COLOR, money(uncategorised), null));
		}

		List<DailySpend> daily = perDay.entrySet().stream()
				.map(e -> new DailySpend(e.getKey(), money(e.getValue())))
				.toList();

		return new FinanceSummaryResponse(
				ym.toString(), money(spent), money(income), money(income.subtract(spent)), money(budgetTotal),
				byCategory, daily);
	}

	private FinanceTransaction requireMine(Long id, Long userId) {
		return transactions.findByIdAndUserId(id, userId)
				.orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Transaction not found"));
	}

	private static TransactionResponse toResponse(FinanceTransaction t) {
		ExpenseCategory c = t.getCategory();
		return new TransactionResponse(
				t.getId(), t.getType().toApi(), money(t.getAmount()), t.getDate(), t.getDescription(), t.getNote(),
				c == null ? null : c.getId(),
				c == null ? null : new TransactionCategoryRef(c.getId(), c.getName(), c.getColor()),
				t.getCreatedTimestamp());
	}

	private static BigDecimal money(BigDecimal v) {
		return v.setScale(2, RoundingMode.HALF_UP);
	}

	private static YearMonth parseMonth(String raw) {
		try {
			return YearMonth.parse(raw == null ? "" : raw.trim());
		} catch (DateTimeException e) {
			throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "month must be YYYY-MM");
		}
	}

	private static TransactionType requireType(String raw) {
		TransactionType type = TransactionType.fromApi(raw);
		if (type == null) {
			throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "type must be 'expense' or 'income'");
		}
		return type;
	}

	private static BigDecimal requireAmount(BigDecimal raw) {
		if (raw == null || raw.signum() <= 0) {
			throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "amount must be greater than 0");
		}
		BigDecimal v = money(raw);
		if (v.signum() <= 0) {
			throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "amount must be at least 0.01");
		}
		if (v.compareTo(MAX_AMOUNT) > 0) {
			throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "amount is too large");
		}
		return v;
	}

	private static LocalDate requireDate(LocalDate raw) {
		if (raw == null) {
			throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "date is required");
		}
		return raw;
	}

	private static String description(String raw) {
		String d = raw == null ? "" : raw.trim();
		if (d.length() > 200) {
			throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "description is too long (max 200)");
		}
		return d;
	}

	private static String blankToNull(String raw) {
		return raw == null || raw.isBlank() ? null : raw;
	}
}
