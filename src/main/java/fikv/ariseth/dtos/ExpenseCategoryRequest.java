package fikv.ariseth.dtos;

import java.math.BigDecimal;

/** POST: name required; PUT: null fields stay unchanged (monthlyBudget: null = unchanged, negative = clear) */
public record ExpenseCategoryRequest(
		String name,
		String color,
		String icon,
		BigDecimal monthlyBudget,
		Integer sortOrder
) {}
