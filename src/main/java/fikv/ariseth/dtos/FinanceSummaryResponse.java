package fikv.ariseth.dtos;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

public record FinanceSummaryResponse(
		String month,
		BigDecimal spent,
		BigDecimal income,
		BigDecimal balance,
		BigDecimal budgetTotal,
		List<CategorySpend> byCategory,
		List<DailySpend> daily
) {
	public record CategorySpend(Long categoryId, String name, String color, BigDecimal spent, BigDecimal budget) {}

	public record DailySpend(LocalDate date, BigDecimal spent) {}
}
