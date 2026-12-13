package fikv.ariseth.modules.compat;

import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * An Ariseth compatibility range (docs/modules/versioning.md).
 *
 * <pre>
 * range      := set ( "||" set )*
 * set        := comparator ( SPACE+ comparator )*
 * comparator := [ "&gt;=" | "&gt;" | "&lt;=" | "&lt;" | "=" ] X.Y.Z
 * </pre>
 *
 * A version satisfies the range if it satisfies every comparator of at least one set. Comparator versions
 * must be plain X.Y.Z (no prerelease/build). The core version is matched by its release part only:
 * {@code 0.0.1-SNAPSHOT} is evaluated as {@code 0.0.1}.
 */
public final class CompatRange {

	private static final Pattern COMPARATOR = Pattern.compile("^(>=|<=|>|<|=)?((?:0|[1-9]\\d*)\\.(?:0|[1-9]\\d*)\\.(?:0|[1-9]\\d*))$");
	private static final Pattern OP_SPACE = Pattern.compile("(>=|<=|>|<|=)\\s+");

	private enum Op {
		GE, GT, LE, LT, EQ
	}

	private record Comparator(Op op, SemVer version) {

		boolean test(SemVer v) {
			int c = v.compareTo(version);
			return switch (op) {
				case GE -> c >= 0;
				case GT -> c > 0;
				case LE -> c <= 0;
				case LT -> c < 0;
				case EQ -> c == 0;
			};
		}
	}

	private final String text;
	private final List<List<Comparator>> sets;

	private CompatRange(String text, List<List<Comparator>> sets) {
		this.text = text;
		this.sets = sets;
	}

	/** Parses a range; throws {@link CompatException} with "malformed range '...'" when invalid. */
	public static CompatRange parse(String text) {
		if (text == null || text.isBlank()) {
			throw new CompatException("malformed range '" + text + "': empty");
		}
		String normalized = OP_SPACE.matcher(text.trim()).replaceAll("$1");
		List<List<Comparator>> sets = new ArrayList<>();
		for (String rawSet : normalized.split("\\|\\|", -1)) {
			String set = rawSet.trim();
			if (set.isEmpty()) {
				throw new CompatException("malformed range '" + text + "': empty comparator set");
			}
			List<Comparator> comparators = new ArrayList<>();
			for (String token : set.split("\\s+")) {
				Matcher m = COMPARATOR.matcher(token);
				if (!m.matches()) {
					throw new CompatException("malformed range '" + text + "': bad comparator '" + token + "'");
				}
				comparators.add(new Comparator(op(m.group(1)), SemVer.parse(m.group(2))));
			}
			sets.add(List.copyOf(comparators));
		}
		return new CompatRange(text.trim(), List.copyOf(sets));
	}

	private static Op op(String s) {
		if (s == null) {
			return Op.EQ;
		}
		return switch (s) {
			case ">=" -> Op.GE;
			case ">" -> Op.GT;
			case "<=" -> Op.LE;
			case "<" -> Op.LT;
			default -> Op.EQ;
		};
	}

	/** True if the release part of {@code version} (qualifiers dropped) lies inside this range. */
	public boolean includes(SemVer version) {
		SemVer v = version.release();
		for (List<Comparator> set : sets) {
			if (set.stream().allMatch(c -> c.test(v))) {
				return true;
			}
		}
		return false;
	}

	@Override
	public String toString() {
		return text;
	}
}
