package fikv.ariseth.modules.discovery;

import java.nio.file.Path;

import fikv.ariseth.modules.license.License;
import fikv.ariseth.modules.manifest.ModuleManifest;

/**
 * A module package that passed every static check (manifest, jar, compat, license, unique id) and may be
 * started.
 *
 * @param manifest   validated module.yaml
 * @param packageDir absolute, normalized package directory
 * @param jar        absolute path of the backend jar (inside packageDir)
 * @param uiDir      absolute path of {@code <package>/ui} (may not exist if the module has no UI)
 * @param license    verified license payload
 */
public record DiscoveredModule(ModuleManifest manifest, Path packageDir, Path jar, Path uiDir, License license) {

	public String id() {
		return manifest.id();
	}
}
