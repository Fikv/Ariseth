package fikv.ariseth.dtos;

import java.time.LocalDate;
import java.time.LocalDateTime;

public record TaskResponse(
		Long id,
		String title,
		String description,
		String status,
		String priority,
		String tag,
		LocalDate dueDate,
		Integer sortOrder,
		Integer progress,
		LocalDateTime startsAt,
		LocalDateTime endsAt,
		LocalDateTime createdTimestamp,
		LocalDateTime updatedTimestamp,
		Long categoryId,
		TaskCategoryRef category,
		long noteCount
) {
}
