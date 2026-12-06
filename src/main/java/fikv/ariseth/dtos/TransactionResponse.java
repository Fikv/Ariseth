package fikv.ariseth.dtos;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;

public record TransactionResponse(
		Long id,
		String type,
		BigDecimal amount,
		LocalDate date,
		String description,
		String note,
		Long categoryId,
		TransactionCategoryRef category,
		LocalDateTime createdTimestamp
) {}
