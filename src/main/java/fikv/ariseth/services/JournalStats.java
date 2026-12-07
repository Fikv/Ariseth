package fikv.ariseth.services;

import java.time.LocalDate;
import java.util.Collection;
import java.util.Set;
import java.util.TreeSet;

/** streak arithmetic over the set of dates that have an entry */
public final class JournalStats {

	private JournalStats() {}

	/** consecutive days with an entry ending today, or yesterday when today has none */
	public static int currentStreak(Collection<LocalDate> dates, LocalDate today) {
		Set<LocalDate> set = new TreeSet<>(dates);
		LocalDate day = set.contains(today) ? today : today.minusDays(1);
		int n = 0;
		while (set.contains(day)) {
			n++;
			day = day.minusDays(1);
		}
		return n;
	}

	public static int longestStreak(Collection<LocalDate> dates) {
		int best = 0;
		int run = 0;
		LocalDate prev = null;
		for (LocalDate d : new TreeSet<>(dates)) {
			run = prev != null && prev.plusDays(1).equals(d) ? run + 1 : 1;
			best = Math.max(best, run);
			prev = d;
		}
		return best;
	}
}
