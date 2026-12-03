package fikv.ariseth.dtos;

import java.time.LocalDate;
import java.util.List;

/** where one note is used: linked tasks and days (days include its own date for daily notes) */
public record NoteLinksResponse(
		List<LinkedTask> tasks,
		List<LocalDate> days
) {
	public record LinkedTask(Long id, String title, LocalDate dueDate) {}
}
