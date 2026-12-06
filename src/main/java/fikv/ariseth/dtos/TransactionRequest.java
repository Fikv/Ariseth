package fikv.ariseth.dtos;

import java.math.BigDecimal;
import java.time.LocalDate;

public record TransactionRequest(
		String type,
		BigDecimal amount,
		LocalDate date,
		String description,
		String note,
		Long categoryId
) {}
