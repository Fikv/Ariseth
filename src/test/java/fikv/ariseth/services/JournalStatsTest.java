package fikv.ariseth.services;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;
import java.util.List;

import org.junit.jupiter.api.Test;

class JournalStatsTest {

	private static final LocalDate TODAY = LocalDate.of(2026, 12, 7);

	@Test
	void streakEndsToday() {
		var d = List.of(TODAY, TODAY.minusDays(1), TODAY.minusDays(2), TODAY.minusDays(4));
		assertThat(JournalStats.currentStreak(d, TODAY)).isEqualTo(3);
	}

	@Test
	void streakFallsBackToYesterday() {
		var d = List.of(TODAY.minusDays(1), TODAY.minusDays(2));
		assertThat(JournalStats.currentStreak(d, TODAY)).isEqualTo(2);
	}

	@Test
	void streakBrokenWhenYesterdayAndTodayMissing() {
		assertThat(JournalStats.currentStreak(List.of(TODAY.minusDays(2)), TODAY)).isZero();
		assertThat(JournalStats.currentStreak(List.of(), TODAY)).isZero();
	}

	@Test
	void longestStreak() {
		var d = List.of(LocalDate.of(2026, 1, 1), LocalDate.of(2026, 1, 2), LocalDate.of(2026, 1, 3),
				LocalDate.of(2026, 2, 1), LocalDate.of(2026, 2, 2), TODAY);
		assertThat(JournalStats.longestStreak(d)).isEqualTo(3);
		assertThat(JournalStats.longestStreak(List.of())).isZero();
	}
}
