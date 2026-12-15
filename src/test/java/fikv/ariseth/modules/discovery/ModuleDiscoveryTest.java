package fikv.ariseth.modules.discovery;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.slf4j.LoggerFactory;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import fikv.ariseth.modules.ModulesProperties;
import fikv.ariseth.modules.license.License;
import fikv.ariseth.modules.license.LicenseCodec;

class ModuleDiscoveryTest {

	static final Instant NOW = Instant.parse("2026-06-01T00:00:00Z");
	static final String CORE = "0.0.1-SNAPSHOT";

	static KeyPair keys;

	@TempDir
	Path tmp;

	Path modulesDir;
	ModulesProperties props;
	ListAppender<ILoggingEvent> logs;
	Logger logger;

	@BeforeAll
	static void keys() throws Exception {
		keys = KeyPairGenerator.getInstance("Ed25519").generateKeyPair();
	}

	@BeforeEach
	void setUp() throws IOException {
		modulesDir = Files.createDirectories(tmp.resolve("modules"));
		props = new ModulesProperties();
		props.setDir(modulesDir.toString());
		props.setLicensePublicKey(LicenseCodec.publicKeyToBase64(keys.getPublic()));
		logger = (Logger) LoggerFactory.getLogger(ModuleDiscovery.class);
		logs = new ListAppender<>();
		logs.start();
		logger.addAppender(logs);
	}

	@AfterEach
	void tearDown() {
		logger.detachAppender(logs);
	}

	// ------------------------------------------------------------------ helpers

	private List<DiscoveredModule> discover() {
		return new ModuleDiscovery(props, CORE, Clock.fixed(NOW, ZoneOffset.UTC)).discover();
	}

	private static String manifest(String id, String range) {
		return """
				schema: 1
				id: %s
				version: 1.0.0
				name: {pl: Moduł, en: Module}
				ariseth: "%s"
				license_feature: %s
				backend:
				  jar: server/app.jar
				nav:
				  - type: link
				    key: main
				    label: {pl: Główna, en: Main}
				    icon: box
				    route: /m/%s
				slots:
				  - type: page
				    exposed: ./Page
				""".formatted(id, range, id, id);
	}

	private static String license(Instant expires, String... features) {
		return LicenseCodec.sign(new License(1, "ACME", null, List.of(features), Instant.parse("2026-01-01T00:00:00Z"), expires),
				keys.getPrivate());
	}

	private static Path pkg(Path parent, String folder, String manifest, boolean jar, String license) throws IOException {
		Path dir = Files.createDirectories(parent.resolve(folder));
		if (manifest != null) {
			Files.writeString(dir.resolve("module.yaml"), manifest);
		}
		if (jar) {
			Files.createDirectories(dir.resolve("server"));
			Files.write(dir.resolve("server/app.jar"), new byte[] { 'P', 'K', 3, 4 });
		}
		Files.createDirectories(dir.resolve("ui"));
		if (license != null) {
			Files.writeString(dir.resolve("license.lic"), license + "\n");
		}
		return dir;
	}

	private Path good(Path parent, String folder, String id) throws IOException {
		return pkg(parent, folder, manifest(id, ">=0.0.1 <1.0.0"), true, license(Instant.parse("2027-01-01T00:00:00Z"), id));
	}

	private List<String> lines(Level level) {
		return logs.list.stream().filter(e -> e.getLevel() == level).map(ILoggingEvent::getFormattedMessage).toList();
	}

	// ------------------------------------------------------------------ tests

	@Test
	void validPackageIsDiscovered() throws IOException {
		Path dir = good(modulesDir, "hello", "hello");
		List<DiscoveredModule> found = discover();
		assertThat(found).singleElement().satisfies(m -> {
			assertThat(m.id()).isEqualTo("hello");
			assertThat(m.packageDir()).isEqualTo(dir.toAbsolutePath().normalize());
			assertThat(m.jar()).isEqualTo(dir.resolve("server/app.jar").toAbsolutePath().normalize());
			assertThat(m.jar()).isAbsolute();
			assertThat(m.uiDir()).isEqualTo(dir.resolve("ui").toAbsolutePath().normalize());
			assertThat(m.license().customer()).isEqualTo("ACME");
		});
		assertThat(lines(Level.WARN)).isEmpty();
	}

	@Test
	void brokenPackagesAreRejectedWithOneLineEachAndOthersSurvive() throws IOException {
		good(modulesDir, "a-good", "good");
		Path badManifest = pkg(modulesDir, "b-manifest", manifest("bad", ">=0.0.1").replace("type: page", "type: foo"), true,
				license(Instant.parse("2027-01-01T00:00:00Z"), "bad"));
		Path noJar = pkg(modulesDir, "c-nojar", manifest("nojar", ">=0.0.1"), false, license(Instant.parse("2027-01-01T00:00:00Z"), "nojar"));
		Path incompatible = pkg(modulesDir, "d-compat", manifest("newer", ">=2.0.0 <3.0.0"), true,
				license(Instant.parse("2027-01-01T00:00:00Z"), "newer"));
		Path expired = pkg(modulesDir, "e-expired", manifest("old", ">=0.0.1"), true, license(Instant.parse("2026-01-01T00:00:00Z"), "old"));
		Path noLicense = pkg(modulesDir, "f-nolicense", manifest("nolic", ">=0.0.1"), true, null);
		Path wrongFeature = pkg(modulesDir, "g-feature", manifest("feat", ">=0.0.1"), true,
				license(Instant.parse("2027-01-01T00:00:00Z"), "other"));
		Path tampered = pkg(modulesDir, "h-sig", manifest("sig", ">=0.0.1"), true, "eyJ2IjoxfQ.AAAA");
		Path noManifest = pkg(modulesDir, "i-empty", null, false, null);

		List<DiscoveredModule> found = discover();

		assertThat(found).extracting(DiscoveredModule::id).containsExactly("good");
		assertThat(lines(Level.WARN)).containsExactly(
				"Module rejected [" + badManifest + "]: unknown slot type 'foo'",
				"Module rejected [" + noJar + "]: backend jar not found: server/app.jar",
				"Module rejected [" + incompatible + "]: requires ariseth >=2.0.0 <3.0.0, have 0.0.1-SNAPSHOT",
				"Module rejected [" + expired + "]: license expired 2026-01-01",
				"Module rejected [" + noLicense + "]: license file missing: " + noLicense.resolve("license.lic"),
				"Module rejected [" + wrongFeature + "]: license does not cover feature feat",
				"Module rejected [" + tampered + "]: signature invalid",
				"Module rejected [" + noManifest + "]: missing module.yaml");
	}

	@Test
	void duplicateIdFirstWins() throws IOException {
		Path first = good(modulesDir, "a", "hello");
		Path second = good(modulesDir, "b", "hello");
		List<DiscoveredModule> found = discover();
		assertThat(found).singleElement().satisfies(m -> assertThat(m.packageDir()).isEqualTo(first));
		assertThat(lines(Level.WARN)).singleElement().satisfies(l -> {
			assertThat(l).startsWith("Module rejected [" + second + "]: duplicate id 'hello'");
		});
	}

	@Test
	void extraPackagesWithDefaultAndExplicitLicense() throws IOException {
		Path elsewhere = Files.createDirectories(tmp.resolve("elsewhere"));
		Path one = good(elsewhere, "one", "one");
		Path two = pkg(elsewhere, "two", manifest("two", ">=0.0.1"), true, null);
		Path lic = tmp.resolve("two.lic");
		Files.writeString(lic, license(Instant.parse("2027-01-01T00:00:00Z"), "two"));
		props.getExtra().add(new ModulesProperties.Extra(one.toString(), ""));
		props.getExtra().add(new ModulesProperties.Extra(two.toString(), lic.toString()));
		props.getExtra().add(new ModulesProperties.Extra(tmp.resolve("missing").toString(), ""));
		props.getExtra().add(new ModulesProperties.Extra("", ""));

		assertThat(discover()).extracting(DiscoveredModule::id).containsExactly("one", "two");
		assertThat(lines(Level.WARN)).containsExactly(
				"Module rejected [" + tmp.resolve("missing") + "]: package directory not found",
				"Module rejected [ariseth.modules.extra[3]]: invalid or empty package path");
	}

	@Test
	void extraDuplicatesOfDirModuleAreRejected() throws IOException {
		good(modulesDir, "hello", "hello");
		Path extra = good(Files.createDirectories(tmp.resolve("x")), "hello2", "hello");
		props.getExtra().add(new ModulesProperties.Extra(extra.toString(), null));
		assertThat(discover()).extracting(DiscoveredModule::packageDir).containsExactly(modulesDir.resolve("hello"));
		assertThat(lines(Level.WARN)).singleElement().asString().contains("duplicate id 'hello'");
	}

	@Test
	void missingDirGivesZeroModulesAndOneInfoLine() {
		props.setDir(tmp.resolve("does-not-exist").toString());
		assertThat(discover()).isEmpty();
		assertThat(logs.list).hasSize(1);
		assertThat(lines(Level.INFO)).singleElement().asString().contains("does not exist");
	}

	@Test
	void emptyDirGivesZeroModulesAndOneInfoLine() {
		assertThat(discover()).isEmpty();
		assertThat(logs.list).hasSize(1);
		assertThat(lines(Level.INFO)).singleElement().asString().contains("is empty");
	}

	@Test
	void missingPublicKeyGivesZeroModulesAndOneWarnLine() throws IOException {
		good(modulesDir, "hello", "hello");
		props.setLicensePublicKey("");
		assertThat(discover()).isEmpty();
		assertThat(logs.list).hasSize(1);
		assertThat(lines(Level.WARN)).singleElement().asString().contains("license-public-key");
	}

	@Test
	void invalidPublicKeyGivesZeroModulesAndOneWarnLine() throws IOException {
		good(modulesDir, "hello", "hello");
		props.setLicensePublicKey("bm90IGEga2V5");
		assertThat(discover()).isEmpty();
		assertThat(logs.list).hasSize(1);
		assertThat(lines(Level.WARN)).singleElement().asString().contains("invalid license public key");
	}

	@Test
	void hiddenDirectoriesAndFilesAreIgnored() throws IOException {
		good(modulesDir, ".staging", "hidden");
		Files.writeString(modulesDir.resolve("README.txt"), "not a package");
		assertThat(discover()).isEmpty();
		assertThat(lines(Level.WARN)).isEmpty();
	}

	@Test
	void jarSymlinkEscapingPackageIsRejected() throws IOException {
		Path dir = pkg(modulesDir, "sym", manifest("sym", ">=0.0.1"), false, license(Instant.parse("2027-01-01T00:00:00Z"), "sym"));
		Path outside = Files.write(tmp.resolve("outside.jar"), new byte[] { 1 });
		Files.createDirectories(dir.resolve("server"));
		try {
			Files.createSymbolicLink(dir.resolve("server/app.jar"), outside);
		} catch (UnsupportedOperationException | IOException e) {
			return; // filesystem without symlinks: nothing to test
		}
		assertThat(discover()).isEmpty();
		assertThat(lines(Level.WARN)).singleElement().asString().contains("backend jar escapes the package");
	}
}
