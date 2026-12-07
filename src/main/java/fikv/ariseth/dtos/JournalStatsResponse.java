package fikv.ariseth.dtos;

import java.time.LocalDate;
import java.util.List;

public record JournalStatsResponse(int streak, int longestStreak, int total, List<MoodPoint> moodSeries) {

	public record MoodPoint(LocalDate date, Integer mood) {}
}
