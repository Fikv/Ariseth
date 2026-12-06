package fikv.ariseth.dtos;

import java.math.BigDecimal;

public record ExpenseCategoryResponse(
		Long id,
		String name,
		String color,
		String icon,
		BigDecimal monthlyBudget,
		int sortOrder
) {}
