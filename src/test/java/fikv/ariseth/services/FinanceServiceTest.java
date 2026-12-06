package fikv.ariseth.services;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.List;

import org.junit.jupiter.api.Test;

import fikv.ariseth.dtos.FinanceSummaryResponse;
import fikv.ariseth.entities.ExpenseCategory;
import fikv.ariseth.entities.FinanceTransaction;
import fikv.ariseth.entities.TransactionType;

class FinanceServiceTest {

	private static final YearMonth FEB = YearMonth.of(2026, 2);

	private static ExpenseCategory cat(long id, String name, String budget) {
		ExpenseCategory c = new ExpenseCategory();
		c.setId(id);
		c.setName(name);
		c.setColor("#112233");
		c.setMonthlyBudget(budget == null ? null : new BigDecimal(budget));
		return c;
	}

	private static FinanceTransaction tx(TransactionType type, String amount, String date, ExpenseCategory c) {
		FinanceTransaction t = new FinanceTransaction();
		t.setType(type);
		t.setAmount(new BigDecimal(amount));
		t.setDate(LocalDate.parse(date));
		t.setCategory(c);
		return t;
	}

	@Test
	void sumsSpentIncomeBalanceAndBudget() {
		ExpenseCategory food = cat(1, "Jedzenie", "500");
		ExpenseCategory home = cat(2, "Mieszkanie", "1200.50");
		ExpenseCategory other = cat(3, "Inne", null);

		FinanceSummaryResponse s = FinanceService.computeSummary(FEB, List.of(
				tx(TransactionType.EXPENSE, "10.10", "2026-02-03", food),
				tx(TransactionType.EXPENSE, "20", "2026-02-03", food),
				tx(TransactionType.EXPENSE, "100.5", "2026-02-10", home),
				tx(TransactionType.INCOME, "3000", "2026-02-01", null)
		), List.of(food, home, other));

		assertThat(s.month()).isEqualTo("2026-02");
		assertThat(s.spent()).isEqualByComparingTo("130.60");
		assertThat(s.income()).isEqualByComparingTo("3000");
		assertThat(s.balance()).isEqualByComparingTo("2869.40");
		assertThat(s.budgetTotal()).isEqualByComparingTo("1700.50");
		assertThat(s.spent().scale()).isEqualTo(2);

		assertThat(s.byCategory()).hasSize(3);
		assertThat(s.byCategory().get(0).spent()).isEqualByComparingTo("30.10");
		assertThat(s.byCategory().get(0).budget()).isEqualByComparingTo("500");
		assertThat(s.byCategory().get(1).spent()).isEqualByComparingTo("100.50");
		assertThat(s.byCategory().get(2).spent()).isEqualByComparingTo("0");
		assertThat(s.byCategory().get(2).budget()).isNull();
	}

	@Test
	void addsUncategorisedEntryOnlyWhenThereIsUncategorisedSpending() {
		ExpenseCategory food = cat(1, "Jedzenie", null);

		FinanceSummaryResponse without = FinanceService.computeSummary(FEB, List.of(
				tx(TransactionType.INCOME, "50", "2026-02-02", null)
		), List.of(food));
		assertThat(without.byCategory()).hasSize(1);

		FinanceSummaryResponse with = FinanceService.computeSummary(FEB, List.of(
				tx(TransactionType.EXPENSE, "12.34", "2026-02-02", null)
		), List.of(food));
		assertThat(with.byCategory()).hasSize(2);
		var last = with.byCategory().get(1);
		assertThat(last.categoryId()).isNull();
		assertThat(last.name()).isEqualTo("Bez kategorii");
		assertThat(last.color()).isEqualTo("#6B6B73");
		assertThat(last.spent()).isEqualByComparingTo("12.34");
	}

	@Test
	void dailyHasOneEntryPerDayOfMonthWithExpensesOnly() {
		FinanceSummaryResponse s = FinanceService.computeSummary(FEB, List.of(
				tx(TransactionType.EXPENSE, "5", "2026-02-28", null),
				tx(TransactionType.EXPENSE, "7", "2026-02-28", null),
				tx(TransactionType.INCOME, "99", "2026-02-15", null)
		), List.of());

		assertThat(s.daily()).hasSize(28);
		assertThat(s.daily().get(0).date()).isEqualTo(LocalDate.of(2026, 2, 1));
		assertThat(s.daily().get(27).spent()).isEqualByComparingTo("12");
		assertThat(s.daily().get(14).spent()).isEqualByComparingTo("0");
	}

	@Test
	void leapYearAndEmptyMonth() {
		FinanceSummaryResponse s = FinanceService.computeSummary(YearMonth.of(2028, 2), List.of(), List.of());
		assertThat(s.daily()).hasSize(29);
		assertThat(s.spent()).isEqualByComparingTo("0");
		assertThat(s.balance()).isEqualByComparingTo("0");
		assertThat(s.budgetTotal()).isEqualByComparingTo("0");
		assertThat(s.byCategory()).isEmpty();
	}

	@Test
	void negativeBalanceWhenSpendingExceedsIncome() {
		FinanceSummaryResponse s = FinanceService.computeSummary(FEB, List.of(
				tx(TransactionType.EXPENSE, "100", "2026-02-02", null),
				tx(TransactionType.INCOME, "40", "2026-02-02", null)
		), List.of());
		assertThat(s.balance()).isEqualByComparingTo("-60");
	}
}
