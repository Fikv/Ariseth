package fikv.ariseth.modules.manifest;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.InvalidPathException;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

import org.yaml.snakeyaml.LoaderOptions;
import org.yaml.snakeyaml.Yaml;
import org.yaml.snakeyaml.constructor.SafeConstructor;
import org.yaml.snakeyaml.error.YAMLException;

import fikv.ariseth.modules.compat.CompatException;
import fikv.ariseth.modules.compat.CompatRange;
import fikv.ariseth.modules.compat.SemVer;
import fikv.ariseth.modules.manifest.ModuleManifest.Backend;
import fikv.ariseth.modules.manifest.ModuleManifest.LocalizedText;
import fikv.ariseth.modules.manifest.ModuleManifest.NavEntry;
import fikv.ariseth.modules.manifest.ModuleManifest.NavType;
import fikv.ariseth.modules.manifest.ModuleManifest.Slot;
import fikv.ariseth.modules.manifest.ModuleManifest.SlotType;

/**
 * Parses and validates {@code module.yaml}. The first violation found is thrown as a
 * {@link ManifestException} with a specific message, e.g. {@code unknown slot type 'foo'} or
 * {@code missing field 'license_feature'}. Unknown top-level keys are ignored (forward compatibility).
 */
public final class ManifestParser {

	public static final int SUPPORTED_SCHEMA = 1;

	public static final Pattern ID = Pattern.compile("^[a-z][a-z0-9-]{0,30}[a-z0-9]$");
	public static final Pattern NAV_KEY = Pattern.compile("^[a-z0-9-]+$");
	public static final Pattern ICON = Pattern.compile("^[a-z0-9]+(-[a-z0-9]+)*$");
	public static final Pattern BADGE = Pattern.compile("^[a-z0-9-]+$");

	/** Env vars Ariseth sets for the child; a manifest may not override them. */
	public static final Set<String> RESERVED_ENV = Set.of("ARISETH_MODULE_ID", "ARISETH_MODULE_PORT", "ARISETH_CORE_ADDR",
			"ARISETH_MODULE_TOKEN");

	private ManifestParser() {
	}

	/** Reads and validates {@code <packageDir>/module.yaml}. */
	public static ModuleManifest parse(Path packageDir) {
		Path file = packageDir.resolve(ModuleManifest.FILE_NAME);
		if (!Files.isRegularFile(file)) {
			throw new ManifestException("missing " + ModuleManifest.FILE_NAME);
		}
		String yaml;
		try {
			yaml = Files.readString(file, StandardCharsets.UTF_8);
		} catch (IOException e) {
			throw new ManifestException("cannot read " + ModuleManifest.FILE_NAME + ": " + e.getMessage());
		}
		return parse(yaml);
	}

	/** Parses and validates manifest YAML text. */
	public static ModuleManifest parse(String yamlText) {
		Object root;
		try {
			LoaderOptions options = new LoaderOptions();
			options.setAllowDuplicateKeys(false);
			options.setMaxAliasesForCollections(10);
			root = new Yaml(new SafeConstructor(options)).load(yamlText);
		} catch (YAMLException e) {
			String msg = e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage().lines().findFirst().orElse("");
			throw new ManifestException("invalid YAML: " + msg);
		}
		if (!(root instanceof Map<?, ?> map)) {
			throw new ManifestException(ModuleManifest.FILE_NAME + " must be a YAML mapping");
		}
		return validate(map);
	}

	private static ModuleManifest validate(Map<?, ?> m) {
		Object schema = require(m, "schema", "schema");
		if (!(schema instanceof Integer s) || s != SUPPORTED_SCHEMA) {
			throw new ManifestException("unsupported schema '" + schema + "' (expected " + SUPPORTED_SCHEMA + ")");
		}

		String id = requireString(m, "id", "id");
		if (!ID.matcher(id).matches()) {
			throw new ManifestException("invalid id '" + id + "' (must match " + ID.pattern() + ")");
		}

		String version = requireString(m, "version", "version");
		if (!SemVer.isValid(version)) {
			throw new ManifestException("invalid version '" + version + "' (must be semver X.Y.Z)");
		}

		LocalizedText name = localized(require(m, "name", "name"), "name");

		String ariseth = requireString(m, "ariseth", "ariseth");
		try {
			CompatRange.parse(ariseth);
		} catch (CompatException e) {
			throw new ManifestException("invalid field 'ariseth': " + e.getMessage());
		}

		String licenseFeature = requireString(m, "license_feature", "license_feature");

		Backend backend = backend(require(m, "backend", "backend"));
		List<String> capabilities = capabilities(m.get("capabilities"));
		List<NavEntry> nav = nav(m.get("nav"), id);
		List<Slot> slots = slots(m.get("slots"));

		if (!nav.isEmpty() && slots.stream().noneMatch(slot -> slot.type() == SlotType.PAGE)) {
			throw new ManifestException("nav requires a 'page' slot");
		}

		return new ModuleManifest(SUPPORTED_SCHEMA, id, version, name, ariseth, licenseFeature, backend, capabilities, nav,
				slots);
	}

	// ---------------------------------------------------------------- backend

	private static Backend backend(Object raw) {
		Map<?, ?> b = map(raw, "backend");
		String jar = requireString(b, "jar", "backend.jar");
		checkRelativePath(jar, "backend.jar");

		List<String> args = new ArrayList<>();
		Object rawArgs = b.get("args");
		if (rawArgs != null) {
			List<?> list = list(rawArgs, "backend.args");
			for (int i = 0; i < list.size(); i++) {
				args.add(scalar(list.get(i), "backend.args[" + i + "]"));
			}
		}

		Map<String, String> env = new LinkedHashMap<>();
		Object rawEnv = b.get("env");
		if (rawEnv != null) {
			for (Map.Entry<?, ?> e : map(rawEnv, "backend.env").entrySet()) {
				if (!(e.getKey() instanceof String k) || k.isBlank()) {
					throw new ManifestException("field 'backend.env' keys must be non-blank strings");
				}
				if (RESERVED_ENV.contains(k)) {
					throw new ManifestException("backend.env must not set reserved variable '" + k + "'");
				}
				env.put(k, scalar(e.getValue(), "backend.env." + k));
			}
		}
		return new Backend(jar, args, env);
	}

	/** A path relative to the package that cannot escape it (lexically). */
	static void checkRelativePath(String value, String field) {
		Path p;
		try {
			p = Path.of(value);
		} catch (InvalidPathException e) {
			throw new ManifestException("invalid path in '" + field + "': '" + value + "'");
		}
		if (p.isAbsolute() || value.startsWith("/") || value.startsWith("\\")) {
			throw new ManifestException("field '" + field + "' must be relative to the package: '" + value + "'");
		}
		Path n = p.normalize();
		if (n.toString().isEmpty() || n.startsWith("..")) {
			throw new ManifestException("field '" + field + "' escapes the package: '" + value + "'");
		}
	}

	// ---------------------------------------------------------------- capabilities

	private static List<String> capabilities(Object raw) {
		if (raw == null) {
			return List.of();
		}
		Set<String> out = new LinkedHashSet<>();
		List<?> list = list(raw, "capabilities");
		for (int i = 0; i < list.size(); i++) {
			Object c = list.get(i);
			if (!(c instanceof String s) || !Capabilities.KNOWN.contains(s)) {
				throw new ManifestException("unknown capability '" + c + "'");
			}
			out.add(s);
		}
		return List.copyOf(out);
	}

	// ---------------------------------------------------------------- nav

	private static List<NavEntry> nav(Object raw, String moduleId) {
		if (raw == null) {
			return List.of();
		}
		List<?> list = list(raw, "nav");
		Set<String> keys = new HashSet<>();
		List<NavEntry> out = new ArrayList<>();
		for (int i = 0; i < list.size(); i++) {
			out.add(navEntry(list.get(i), "nav[" + i + "]", moduleId, keys, true));
		}
		return out;
	}

	private static NavEntry navEntry(Object raw, String path, String moduleId, Set<String> keys, boolean topLevel) {
		Map<?, ?> e = map(raw, path);
		Object rawType = e.get("type");
		if (rawType == null && !topLevel) {
			rawType = NavType.LINK.yaml();
		}
		if (rawType == null) {
			throw new ManifestException("missing field '" + path + ".type'");
		}
		NavType type;
		if (NavType.LINK.yaml().equals(rawType)) {
			type = NavType.LINK;
		} else if (NavType.GROUP.yaml().equals(rawType)) {
			if (!topLevel) {
				throw new ManifestException(path + ": nested groups are not allowed");
			}
			type = NavType.GROUP;
		} else {
			throw new ManifestException("unknown nav type '" + rawType + "' at " + path);
		}

		String key = requireString(e, "key", path + ".key");
		if (!NAV_KEY.matcher(key).matches()) {
			throw new ManifestException("invalid nav key '" + key + "' at " + path + " (must match " + NAV_KEY.pattern() + ")");
		}
		if (!keys.add(key)) {
			throw new ManifestException("duplicate nav key '" + key + "'");
		}
		LocalizedText label = localized(require(e, "label", path + ".label"), path + ".label");
		String icon = requireString(e, "icon", path + ".icon");
		if (!ICON.matcher(icon).matches()) {
			throw new ManifestException("invalid icon '" + icon + "' at " + path + " (must be a lucide icon name like 'calendar-days')");
		}

		if (type == NavType.GROUP) {
			if (e.get("route") != null) {
				throw new ManifestException(path + ": a group has no route");
			}
			if (e.get("badge") != null) {
				throw new ManifestException(path + ": a group has no badge");
			}
			List<?> rawChildren = list(require(e, "children", path + ".children"), path + ".children");
			if (rawChildren.isEmpty()) {
				throw new ManifestException(path + ".children must not be empty");
			}
			List<NavEntry> children = new ArrayList<>();
			for (int i = 0; i < rawChildren.size(); i++) {
				children.add(navEntry(rawChildren.get(i), path + ".children[" + i + "]", moduleId, keys, false));
			}
			return new NavEntry(type, key, label, icon, null, null, children);
		}

		if (e.get("children") != null) {
			throw new ManifestException(path + ": a link has no children");
		}
		String route = requireString(e, "route", path + ".route");
		String base = "/m/" + moduleId;
		if (!(route.equals(base) || route.startsWith(base + "/")) || route.contains("..") || route.contains("//")) {
			throw new ManifestException("invalid route '" + route + "' at " + path + " (must be " + base + " or start with " + base + "/)");
		}
		String badge = null;
		Object rawBadge = e.get("badge");
		if (rawBadge != null) {
			if (!(rawBadge instanceof String b) || !BADGE.matcher(b).matches()) {
				throw new ManifestException("invalid badge '" + rawBadge + "' at " + path + " (must match " + BADGE.pattern() + ")");
			}
			badge = b;
		}
		return new NavEntry(type, key, label, icon, route, badge, List.of());
	}

	// ---------------------------------------------------------------- slots

	private static List<Slot> slots(Object raw) {
		if (raw == null) {
			return List.of();
		}
		List<?> list = list(raw, "slots");
		List<Slot> out = new ArrayList<>();
		boolean page = false;
		for (int i = 0; i < list.size(); i++) {
			String path = "slots[" + i + "]";
			Map<?, ?> s = map(list.get(i), path);
			Object rawType = require(s, "type", path + ".type");
			SlotType type = rawType instanceof String t ? SlotType.fromYaml(t) : null;
			if (type == null) {
				throw new ManifestException("unknown slot type '" + rawType + "'");
			}
			String exposed = requireString(s, "exposed", path + ".exposed");
			if (type == SlotType.PAGE) {
				if (page) {
					throw new ManifestException("at most one 'page' slot is allowed");
				}
				page = true;
			}
			out.add(new Slot(type, exposed));
		}
		return out;
	}

	// ---------------------------------------------------------------- helpers

	private static Object require(Map<?, ?> m, String key, String path) {
		Object v = m.get(key);
		if (v == null) {
			throw new ManifestException("missing field '" + path + "'");
		}
		return v;
	}

	private static String requireString(Map<?, ?> m, String key, String path) {
		Object v = require(m, key, path);
		if (!(v instanceof String s)) {
			throw new ManifestException("field '" + path + "' must be a string");
		}
		if (s.isBlank()) {
			throw new ManifestException("missing field '" + path + "'");
		}
		return s.trim();
	}

	private static LocalizedText localized(Object raw, String path) {
		Map<?, ?> m = map(raw, path);
		return new LocalizedText(requireString(m, "pl", path + ".pl"), requireString(m, "en", path + ".en"));
	}

	private static Map<?, ?> map(Object raw, String path) {
		if (!(raw instanceof Map<?, ?> m)) {
			throw new ManifestException("field '" + path + "' must be a mapping");
		}
		return m;
	}

	private static List<?> list(Object raw, String path) {
		if (!(raw instanceof List<?> l)) {
			throw new ManifestException("field '" + path + "' must be a list");
		}
		return l;
	}

	private static String scalar(Object v, String path) {
		if (v instanceof String s) {
			return s;
		}
		if (v instanceof Number || v instanceof Boolean) {
			return String.valueOf(v);
		}
		throw new ManifestException("field '" + path + "' must be a string");
	}
}
