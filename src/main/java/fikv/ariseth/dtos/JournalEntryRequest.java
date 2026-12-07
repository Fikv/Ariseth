package fikv.ariseth.dtos;

import java.util.List;

public record JournalEntryRequest(Integer mood, Integer energy, List<String> tags, List<String> gratitude,
		String body, String baseRev) {}
