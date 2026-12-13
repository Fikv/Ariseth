package fikv.ariseth.modules.manifest;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import fikv.ariseth.modules.manifest.ModuleManifest.NavType;
import fikv.ariseth.modules.manifest.ModuleManifest.SlotType;

class ManifestParserTest {

	static final String VALID = """
			schema: 1
			id: hello
			version: 1.2.0
			name:
			  pl: Cześć
			  en: Hello
			ariseth: ">=0.0.1 <1.0.0"
			license_feature: hello
			backend:
			  jar: server/hello.jar
			  args: ["--verbose", 3]
			  env:
			    HELLO_GREETING: hi
			capabilities: [tasks.create, user.profile.read]
			nav:
			  - type: link
			    key: hello
			    label: {pl: Cześć, en: Hello}
			    icon: hand
			    route: /m/hello
			    badge: hello-count
			  - type: group
			    key: tools
			    label: {pl: Narzędzia, en: Tools}
			    icon: wrench
			    children:
			      - type: link
			        key: hello-stats
			        label: {pl: Statystyki, en: Stats}
			        icon: chart-bar
			        route: /m/hello/stats
			slots:
			  - type: page
			    exposed: ./Page
			  - type: dashboard-card
			    exposed: ./DashboardCard
			  - type: settings-section
			    exposed: ./Settings
			  - type: day-context
			    exposed: ./DayContext
			""";

	private static ModuleManifest parse(String yaml) {
		return ManifestParser.parse(yaml);
	}

	private static void assertInvalid(String yaml, String message) {
		assertThatThrownBy(() -> parse(yaml)).isInstanceOf(ManifestException.class).hasMessage(message);
	}

	/** Removes the single line containing {@code needle} (and nothing else). */
	private static String without(String needle) {
		StringBuilder sb = new StringBuilder();
		VALID.lines().filter(l -> !l.contains(needle)).forEach(l -> sb.append(l).append('\n'));
		return sb.toString();
	}

	private static String replace(String from, String to) {
		assertThat(VALID).contains(from);
		return VALID.replace(from, to);
	}

	@Test
	void validManifest() {
		ModuleManifest m = parse(VALID);
		assertThat(m.schema()).isEqualTo(1);
		assertThat(m.id()).isEqualTo("hello");
		assertThat(m.version()).isEqualTo("1.2.0");
		assertThat(m.name().pl()).isEqualTo("Cześć");
		assertThat(m.name().en()).isEqualTo("Hello");
		assertThat(m.ariseth()).isEqualTo(">=0.0.1 <1.0.0");
		assertThat(m.licenseFeature()).isEqualTo("hello");
		assertThat(m.backend().jar()).isEqualTo("server/hello.jar");
		assertThat(m.backend().args()).containsExactly("--verbose", "3");
		assertThat(m.backend().env()).containsEntry("HELLO_GREETING", "hi");
		assertThat(m.capabilities()).containsExactly("tasks.create", "user.profile.read");
		assertThat(m.nav()).hasSize(2);
		assertThat(m.nav().get(0).type()).isEqualTo(NavType.LINK);
		assertThat(m.nav().get(0).badge()).isEqualTo("hello-count");
		assertThat(m.nav().get(1).type()).isEqualTo(NavType.GROUP);
		assertThat(m.nav().get(1).children()).singleElement().satisfies(c -> {
			assertThat(c.route()).isEqualTo("/m/hello/stats");
			assertThat(c.type()).isEqualTo(NavType.LINK);
		});
		assertThat(m.slots()).extracting(ModuleManifest.Slot::type)
				.containsExactly(SlotType.PAGE, SlotType.DASHBOARD_CARD, SlotType.SETTINGS_SECTION, SlotType.DAY_CONTEXT);
		assertThat(m.pageSlot().exposed()).isEqualTo("./Page");
	}

	@Test
	void minimalManifestWithoutOptionalFields() {
		ModuleManifest m = parse("""
				schema: 1
				id: ab
				version: 0.1.0-beta.1
				name: {pl: A, en: B}
				ariseth: ">=0.0.1"
				license_feature: ab
				backend: {jar: app.jar}
				""");
		assertThat(m.capabilities()).isEmpty();
		assertThat(m.nav()).isEmpty();
		assertThat(m.slots()).isEmpty();
		assertThat(m.backend().args()).isEmpty();
		assertThat(m.backend().env()).isEmpty();
	}

	@Test
	void readsFromPackageDir(@TempDir Path dir) throws IOException {
		assertThatThrownBy(() -> ManifestParser.parse(dir)).hasMessage("missing module.yaml");
		Files.writeString(dir.resolve("module.yaml"), VALID);
		assertThat(ManifestParser.parse(dir).id()).isEqualTo("hello");
	}

	@ParameterizedTest
	@CsvSource({
			"'schema: 1', schema",
			"'id: hello', id",
			"'version: 1.2.0', version",
			"'ariseth: \">=0.0.1 <1.0.0\"', ariseth",
			"'license_feature: hello', license_feature" })
	void eachRequiredScalarMissing(String line, String field) {
		assertInvalid(without(line), "missing field '" + field + "'");
	}

	@Test
	void nameMissing() {
		assertInvalid(VALID.replace("name:\n  pl: Cześć\n  en: Hello\n", ""), "missing field 'name'");
		assertInvalid(replace("  pl: Cześć\n  en: Hello\n", "  en: Hello\n"), "missing field 'name.pl'");
		assertInvalid(replace("  pl: Cześć\n  en: Hello\n", "  pl: Cześć\n  en: '  '\n"), "missing field 'name.en'");
	}

	@Test
	void backendMissing() {
		assertInvalid(replace("backend:\n  jar: server/hello.jar\n  args: [\"--verbose\", 3]\n  env:\n    HELLO_GREETING: hi\n", ""),
				"missing field 'backend'");
		assertInvalid(without("jar: server/hello.jar"), "missing field 'backend.jar'");
	}

	@Test
	void blankLicenseFeature() {
		assertInvalid(replace("license_feature: hello", "license_feature: '  '"), "missing field 'license_feature'");
	}

	@Test
	void unsupportedSchema() {
		assertInvalid(replace("schema: 1", "schema: 2"), "unsupported schema '2' (expected 1)");
	}

	@ParameterizedTest
	@CsvSource({ "Hello", "1hello", "h", "hello-", "hello_world", "abcdefghijklmnopqrstuvwxyz0123456789" })
	void badId(String id) {
		assertThatThrownBy(() -> parse(replace("id: hello", "id: " + id)))
				.isInstanceOf(ManifestException.class)
				.hasMessageStartingWith("invalid id '" + id + "'");
	}

	@Test
	void badVersion() {
		assertInvalid(replace("version: 1.2.0", "version: '1.2'"), "invalid version '1.2' (must be semver X.Y.Z)");
		assertInvalid(replace("version: 1.2.0", "version: 1.2"), "field 'version' must be a string");
	}

	@Test
	void malformedAriseth() {
		assertThatThrownBy(() -> parse(replace("ariseth: \">=0.0.1 <1.0.0\"", "ariseth: \"~1.0\"")))
				.hasMessageStartingWith("invalid field 'ariseth': malformed range");
	}

	@Test
	void badRoutePrefix() {
		assertInvalid(replace("route: /m/hello/stats", "route: /m/other/stats"),
				"invalid route '/m/other/stats' at nav[1].children[0] (must be /m/hello or start with /m/hello/)");
		assertInvalid(replace("route: /m/hello\n", "route: /m/helloworld\n"),
				"invalid route '/m/helloworld' at nav[0] (must be /m/hello or start with /m/hello/)");
		assertThatThrownBy(() -> parse(replace("route: /m/hello\n", "route: /m/hello/../x\n")))
				.hasMessageStartingWith("invalid route");
	}

	@Test
	void unknownSlotType() {
		assertInvalid(replace("type: day-context", "type: foo"), "unknown slot type 'foo'");
	}

	@Test
	void unknownCapability() {
		assertInvalid(replace("capabilities: [tasks.create, user.profile.read]", "capabilities: [tasks.create, tasks.delete]"),
				"unknown capability 'tasks.delete'");
	}

	@Test
	void atMostOnePageSlot() {
		assertInvalid(replace("type: dashboard-card", "type: page"), "at most one 'page' slot is allowed");
	}

	@Test
	void navRequiresPageSlot() {
		assertInvalid(replace("  - type: page\n    exposed: ./Page\n", ""), "nav requires a 'page' slot");
	}

	@Test
	void slotNeedsExposed() {
		assertInvalid(replace("exposed: ./Settings", "exposed: ''"), "missing field 'slots[2].exposed'");
	}

	@Test
	void nestedGroupsAreRejected() {
		assertInvalid(replace("      - type: link\n        key: hello-stats", "      - type: group\n        key: hello-stats"),
				"nav[1].children[0]: nested groups are not allowed");
	}

	@Test
	void unknownNavType() {
		assertInvalid(replace("  - type: link\n    key: hello\n", "  - type: button\n    key: hello\n"),
				"unknown nav type 'button' at nav[0]");
	}

	@Test
	void duplicateNavKey() {
		assertInvalid(replace("key: hello-stats", "key: hello"), "duplicate nav key 'hello'");
	}

	@Test
	void badNavKeyIconAndBadge() {
		assertThatThrownBy(() -> parse(replace("key: tools", "key: Tools"))).hasMessageStartingWith("invalid nav key 'Tools'");
		assertThatThrownBy(() -> parse(replace("icon: chart-bar", "icon: ChartBar"))).hasMessageStartingWith("invalid icon 'ChartBar'");
		assertThatThrownBy(() -> parse(replace("icon: chart-bar", "icon: chart--bar"))).hasMessageStartingWith("invalid icon");
		assertThatThrownBy(() -> parse(replace("badge: hello-count", "badge: Hello!"))).hasMessageStartingWith("invalid badge 'Hello!'");
	}

	@Test
	void navLabelRequired() {
		assertInvalid(replace("    label: {pl: Narzędzia, en: Tools}\n", "    label: {pl: Narzędzia}\n"),
				"missing field 'nav[1].label.en'");
	}

	@Test
	void groupNeedsChildren() {
		assertInvalid(replace("    children:\n      - type: link", "    children: []\n    x:\n      - type: link"),
				"nav[1].children must not be empty");
	}

	@Test
	void jarMustStayInsidePackage() {
		assertInvalid(replace("jar: server/hello.jar", "jar: ../other/x.jar"), "field 'backend.jar' escapes the package: '../other/x.jar'");
		assertInvalid(replace("jar: server/hello.jar", "jar: server/../../x.jar"),
				"field 'backend.jar' escapes the package: 'server/../../x.jar'");
		assertInvalid(replace("jar: server/hello.jar", "jar: /opt/x.jar"), "field 'backend.jar' must be relative to the package: '/opt/x.jar'");
	}

	@Test
	void reservedEnvIsRejected() {
		assertInvalid(replace("HELLO_GREETING: hi", "ARISETH_MODULE_TOKEN: x"),
				"backend.env must not set reserved variable 'ARISETH_MODULE_TOKEN'");
		assertInvalid(replace("HELLO_GREETING: hi", "ARISETH_CORE_ADDR: x"),
				"backend.env must not set reserved variable 'ARISETH_CORE_ADDR'");
	}

	@Test
	void notYaml() {
		assertThatThrownBy(() -> parse("id: [unclosed")).hasMessageStartingWith("invalid YAML");
		assertInvalid("- a\n- b\n", "module.yaml must be a YAML mapping");
	}
}
