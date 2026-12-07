package fikv.ariseth.dtos;

import java.time.LocalDate;
import java.util.List;

public record JournalListItem(LocalDate date, Long noteId, Integer mood, Integer energy, List<String> tags,
		String excerpt, int wordCount) {}
