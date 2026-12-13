package fikv.ariseth.modules.compat;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Semantic version (semver.org 2.0.0). Ordering follows semver precedence; build metadata is ignored.
 */
public record SemVer(int major, int minor, int patch, String prerelease, String build) implements Comparable<SemVer> {

	private static final Pattern SEMVER = Pattern.compile(
			"^(0|[1-9]\\d*)\\.(0|[1-9]\\d*)\\.(0|[1-9]\\d*)"
					+ "(?:-((?:0|[1-9]\\d*|\\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\\.(?:0|[1-9]\\d*|\\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?"
					+ "(?:\\+([0-9a-zA-Z-]+(?:\\.[0-9a-zA-Z-]+)*))?$");

	public SemVer {
		prerelease = prerelease == null ? "" : prerelease;
		build = build == null ? "" : build;
	}

	public static SemVer of(int major, int minor, int patch) {
		return new SemVer(major, minor, patch, "", "");
	}

	public static boolean isValid(String text) {
		return text != null && SEMVER.matcher(text.trim()).matches();
	}

	/** Parses a full semver string; throws {@link CompatException} if malformed. */
	public static SemVer parse(String text) {
		if (text == null) {
			throw new CompatException("invalid version 'null'");
		}
		Matcher m = SEMVER.matcher(text.trim());
		if (!m.matches()) {
			throw new CompatException("invalid version '" + text + "'");
		}
		try {
			return new SemVer(Integer.parseInt(m.group(1)), Integer.parseInt(m.group(2)), Integer.parseInt(m.group(3)),
					m.group(4), m.group(5));
		} catch (NumberFormatException e) {
			throw new CompatException("invalid version '" + text + "'");
		}
	}

	/** This version without prerelease and build qualifiers (0.0.1-SNAPSHOT becomes 0.0.1). */
	public SemVer release() {
		return of(major, minor, patch);
	}

	public boolean isRelease() {
		return prerelease.isEmpty() && build.isEmpty();
	}

	@Override
	public int compareTo(SemVer o) {
		int c = Integer.compare(major, o.major);
		if (c == 0) {
			c = Integer.compare(minor, o.minor);
		}
		if (c == 0) {
			c = Integer.compare(patch, o.patch);
		}
		if (c != 0) {
			return c;
		}
		return comparePrerelease(prerelease, o.prerelease);
	}

	private static int comparePrerelease(String a, String b) {
		if (a.equals(b)) {
			return 0;
		}
		if (a.isEmpty()) {
			return 1;
		}
		if (b.isEmpty()) {
			return -1;
		}
		String[] pa = a.split("\\.");
		String[] pb = b.split("\\.");
		for (int i = 0; i < Math.min(pa.length, pb.length); i++) {
			boolean na = pa[i].chars().allMatch(Character::isDigit);
			boolean nb = pb[i].chars().allMatch(Character::isDigit);
			int c;
			if (na && nb) {
				c = new java.math.BigInteger(pa[i]).compareTo(new java.math.BigInteger(pb[i]));
			} else if (na) {
				c = -1;
			} else if (nb) {
				c = 1;
			} else {
				c = pa[i].compareTo(pb[i]);
			}
			if (c != 0) {
				return c;
			}
		}
		return Integer.compare(pa.length, pb.length);
	}

	@Override
	public String toString() {
		return major + "." + minor + "." + patch + (prerelease.isEmpty() ? "" : "-" + prerelease)
				+ (build.isEmpty() ? "" : "+" + build);
	}
}
