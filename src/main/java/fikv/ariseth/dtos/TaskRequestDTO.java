package fikv.ariseth.dtos;

import java.time.LocalDate;
import java.time.LocalDateTime;

public record TaskRequestDTO(
		String title,
		String description,
		String status,
		String priority,
		String tag,
		LocalDate dueDate,
		Integer sortOrder,
		LocalDateTime startsAt,
		LocalDateTime endsAt,
		Long categoryId
) {
}
