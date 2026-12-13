package fikv.ariseth.modules.runtime;

import java.nio.file.Path;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;

import fikv.ariseth.modules.discovery.DiscoveredModule;
import fikv.ariseth.modules.license.License;
import fikv.ariseth.modules.manifest.ModuleManifest;
import fikv.ariseth.modules.manifest.ModuleManifest.Backend;
import fikv.ariseth.modules.manifest.ModuleManifest.LocalizedText;
import fikv.ariseth.modules.manifest.ModuleManifest.NavEntry;
import fikv.ariseth.modules.manifest.ModuleManifest.NavType;
import fikv.ariseth.modules.manifest.ModuleManifest.Slot;
import fikv.ariseth.modules.manifest.ModuleManifest.SlotType;

/** Builds {@link DiscoveredModule} fixtures without going through discovery. */
public final class TestModules {

	private TestModules() {
	}

	public static ModuleManifest manifest(String id, List<String> capabilities, Map<String, String> env) {
		List<NavEntry> nav = List.of(
				new NavEntry(NavType.LINK, "main", new LocalizedText("Główna", "Main"), "box", "/m/" + id, "count",
						List.of()),
				new NavEntry(NavType.GROUP, "more", new LocalizedText("Więcej", "More"), "folder", null, null,
						List.of(new NavEntry(NavType.LINK, "sub", new LocalizedText("Pod", "Sub"), "file",
								"/m/" + id + "/sub", null, List.of()))));
		List<Slot> slots = List.of(new Slot(SlotType.PAGE, "./Page"), new Slot(SlotType.DASHBOARD_CARD, "./Card"));
		return new ModuleManifest(1, id, "1.0.0", new LocalizedText("Moduł " + id, "Module " + id), ">=0.0.0", id,
				new Backend("server/app.jar", List.of(), env), capabilities, nav, slots);
	}

	public static License license(String id, Instant expiresAt) {
		return new License(1, "ACME", null, List.of(id), Instant.parse("2026-01-01T00:00:00Z"), expiresAt);
	}

	/** A module whose package lives in {@code packageDir}, with a jar at {@code jar}. */
	public static DiscoveredModule module(String id, Path packageDir, Path jar, List<String> capabilities,
			Map<String, String> env) {
		Path dir = packageDir.toAbsolutePath().normalize();
		return new DiscoveredModule(manifest(id, capabilities, env), dir, jar, dir.resolve("ui"),
				license(id, Instant.now().plus(365, ChronoUnit.DAYS)));
	}

	/** A module with no real package on disk (in-process fakes). */
	public static DiscoveredModule module(String id, List<String> capabilities) {
		Path dir = Path.of(System.getProperty("java.io.tmpdir"), "ariseth-test-nonexistent", id);
		return module(id, dir, dir.resolve("server/app.jar"), capabilities, Map.of());
	}
}
