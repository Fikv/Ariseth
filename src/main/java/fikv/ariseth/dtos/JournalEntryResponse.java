package fikv.ariseth.dtos;

import java.time.LocalDate;
import java.util.List;

/** noteId/rev are null when the day has no entry yet */
public record JournalEntryResponse(LocalDate date, Long noteId, String rev, Integer mood, Integer energy,
		List<String> tags, List<String> gratitude, String body) {}
