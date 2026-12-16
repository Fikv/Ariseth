package fikv.ariseth.modules.compat;

/**
 * Checks a module's {@code ariseth} range against the running core version.
 *
 * <p>The core version's prerelease/build qualifier is ignored: {@code 0.0.1-SNAPSHOT} is evaluated as
 * {@code 0.0.1}, so a module declaring {@code >=0.0.1} works on snapshot builds.
 */
public final class CompatChecker {

	private CompatChecker() {
	}

	/**
	 * @throws CompatException "malformed range ..." when the range is invalid, "invalid version ..." when the
	 *                         core version is not semver, or "requires ariseth &lt;range&gt;, have &lt;version&gt;"
	 *                         when the version is outside the range.
	 */
	public static void check(String range, String coreVersion) {
		CompatRange r = CompatRange.parse(range);
		SemVer core = SemVer.parse(coreVersion);
		if (!r.includes(core)) {
			throw new CompatException("requires ariseth " + r + ", have " + coreVersion);
		}
	}

	public static boolean isCompatible(String range, String coreVersion) {
		try {
			check(range, coreVersion);
			return true;
		} catch (CompatException e) {
			return false;
		}
	}
}
