package fikv.ariseth.modules.manifest;

import java.util.List;
import java.util.Map;
import java.util.Objects;

/**
 * A validated {@code module.yaml} (schema 1). Immutable. See docs/modules/package-format.md.
 *
 * @param schema         always 1
 * @param id             module id, {@code ^[a-z][a-z0-9-]{0,30}[a-z0-9]$}
 * @param version        module version (semver)
 * @param name           display name in pl and en
 * @param ariseth        compatibility range for the core version (docs/modules/versioning.md)
 * @param licenseFeature feature a license must contain to activate the module
 * @param backend        how to launch the module backend
 * @param capabilities   requested CoreService capabilities (subset of {@link Capabilities#KNOWN})
 * @param nav            sidebar entries
 * @param slots          UI slots and their exposed federation entry points
 */
public record ModuleManifest(
		int schema,
		String id,
		String version,
		LocalizedText name,
		String ariseth,
		String licenseFeature,
		Backend backend,
		List<String> capabilities,
		List<NavEntry> nav,
		List<Slot> slots) {

	public static final String FILE_NAME = "module.yaml";

	public ModuleManifest {
		Objects.requireNonNull(id, "id");
		capabilities = List.copyOf(capabilities);
		nav = List.copyOf(nav);
		slots = List.copyOf(slots);
	}

	/** Localized text with Polish and English variants. */
	public record LocalizedText(String pl, String en) {
	}

	/**
	 * Backend launch spec.
	 *
	 * @param jar  path of the jar relative to the package dir (never escapes it)
	 * @param args extra program arguments, after {@code -jar <jar>}
	 * @param env  extra environment variables (never the reserved ARISETH_MODULE_* / ARISETH_CORE_ADDR)
	 */
	public record Backend(String jar, List<String> args, Map<String, String> env) {

		public Backend {
			args = List.copyOf(args);
			env = Map.copyOf(env);
		}
	}

	public enum NavType {
		LINK("link"), GROUP("group");

		private final String yaml;

		NavType(String yaml) {
			this.yaml = yaml;
		}

		public String yaml() {
			return yaml;
		}
	}

	/**
	 * A sidebar entry. For {@link NavType#LINK}: route set, badge optional, children empty. For
	 * {@link NavType#GROUP}: route and badge null, children are links.
	 */
	public record NavEntry(NavType type, String key, LocalizedText label, String icon, String route, String badge,
			List<NavEntry> children) {

		public NavEntry {
			children = List.copyOf(children);
		}
	}

	public enum SlotType {
		PAGE("page"), DASHBOARD_CARD("dashboard-card"), SETTINGS_SECTION("settings-section"), DAY_CONTEXT("day-context");

		private final String yaml;

		SlotType(String yaml) {
			this.yaml = yaml;
		}

		public String yaml() {
			return yaml;
		}

		public static SlotType fromYaml(String value) {
			for (SlotType t : values()) {
				if (t.yaml.equals(value)) {
					return t;
				}
			}
			return null;
		}
	}

	/** A UI slot: where it renders and which federation exposed module (e.g. {@code ./Page}) provides it. */
	public record Slot(SlotType type, String exposed) {
	}

	/** The page slot, if any. */
	public Slot pageSlot() {
		return slots.stream().filter(s -> s.type() == SlotType.PAGE).findFirst().orElse(null);
	}
}
