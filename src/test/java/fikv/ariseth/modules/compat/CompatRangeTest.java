package fikv.ariseth.modules.compat;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

class CompatRangeTest {

	private static boolean in(String range, String version) {
		return CompatRange.parse(range).includes(SemVer.parse(version));
	}

	@Test
	void insideRange() {
		assertThat(in(">=1.0.0 <2.0.0", "1.5.3")).isTrue();
		assertThat(in("1.2.3", "1.2.3")).isTrue();
		assertThat(in("=1.2.3", "1.2.3")).isTrue();
	}

	@Test
	void outsideRange() {
		assertThat(in(">=1.0.0 <2.0.0", "2.1.0")).isFalse();
		assertThat(in(">=1.0.0 <2.0.0", "0.9.9")).isFalse();
		assertThat(in("1.2.3", "1.2.4")).isFalse();
	}

	@Test
	void boundaries() {
		assertThat(in(">=1.0.0 <2.0.0", "1.0.0")).isTrue();
		assertThat(in(">=1.0.0 <2.0.0", "2.0.0")).isFalse();
		assertThat(in(">1.0.0", "1.0.0")).isFalse();
		assertThat(in(">1.0.0", "1.0.1")).isTrue();
		assertThat(in("<=2.0.0", "2.0.0")).isTrue();
		assertThat(in("<=2.0.0", "2.0.1")).isFalse();
	}

	@Test
	void orSets() {
		assertThat(in(">=1.0.0 <2.0.0 || >=3.0.0", "3.4.0")).isTrue();
		assertThat(in(">=1.0.0 <2.0.0 || >=3.0.0", "2.5.0")).isFalse();
	}

	@Test
	void spaceAfterOperatorIsTolerated() {
		assertThat(in(">= 1.0.0 < 2.0.0", "1.0.0")).isTrue();
	}

	@Test
	void snapshotCoreVersionIsEvaluatedAsRelease() {
		assertThat(in(">=0.0.1", "0.0.1-SNAPSHOT")).isTrue();
		assertThat(in("=0.0.1", "0.0.1-SNAPSHOT")).isTrue();
		assertThat(in(">0.0.1", "0.0.1-SNAPSHOT")).isFalse();
		assertThat(in("<0.0.1", "0.0.1-SNAPSHOT")).isFalse();
		assertThat(in(">=0.0.1", "0.0.1+build.5")).isTrue();
	}

	@ParameterizedTest
	@ValueSource(strings = { "", "   ", ">=1.0", "~1.0.0", "^1.0.0", ">=1.0.0 ||", "|| <2.0.0", "1.x.0",
			">=01.0.0", ">=1.0.0-beta", "=>1.0.0", "abc", ">=1.0.0,<2.0.0" })
	void malformedRangesAreErrors(String range) {
		assertThatThrownBy(() -> CompatRange.parse(range))
				.isInstanceOf(CompatException.class)
				.hasMessageStartingWith("malformed range");
	}

	@Test
	void checkerMessage() {
		assertThatThrownBy(() -> CompatChecker.check(">=2.0.0 <3.0.0", "0.0.1-SNAPSHOT"))
				.isInstanceOf(CompatException.class)
				.hasMessage("requires ariseth >=2.0.0 <3.0.0, have 0.0.1-SNAPSHOT");
		CompatChecker.check(">=0.0.1 <1.0.0", "0.0.1-SNAPSHOT");
		assertThat(CompatChecker.isCompatible("bogus", "1.0.0")).isFalse();
	}

	@Test
	void semverPrecedence() {
		assertThat(SemVer.parse("1.0.0-alpha").compareTo(SemVer.parse("1.0.0"))).isNegative();
		assertThat(SemVer.parse("1.0.0-alpha.1").compareTo(SemVer.parse("1.0.0-alpha.beta"))).isNegative();
		assertThat(SemVer.parse("1.10.0").compareTo(SemVer.parse("1.9.0"))).isPositive();
		assertThat(SemVer.isValid("1.0")).isFalse();
		assertThat(SemVer.isValid("1.0.0-rc.1+sha.abc")).isTrue();
	}
}
