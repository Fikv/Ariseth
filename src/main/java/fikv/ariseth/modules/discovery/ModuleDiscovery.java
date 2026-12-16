package fikv.ariseth.modules.discovery;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.InvalidPathException;
import java.nio.file.Path;
import java.security.PublicKey;
import java.time.Clock;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Stream;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;

import fikv.ariseth.modules.ModulesProperties;
import fikv.ariseth.modules.compat.CompatChecker;
import fikv.ariseth.modules.compat.CompatException;
import fikv.ariseth.modules.license.License;
import fikv.ariseth.modules.license.LicenseCodec;
import fikv.ariseth.modules.license.LicenseException;
import fikv.ariseth.modules.license.LicenseVerifier;
import fikv.ariseth.modules.manifest.ManifestException;
import fikv.ariseth.modules.manifest.ManifestParser;
import fikv.ariseth.modules.manifest.ModuleManifest;
import fikv.ariseth.modules.version.ArisethVersion;

/**
 * Finds and statically validates module packages (docs/modules/lifecycle.md, "discover" and "validate").
 *
 * <p>Packages are the immediate subdirectories of {@code ariseth.modules.dir} (sorted by name, hidden
 * directories skipped; license at {@code <pkg>/license.lic}) followed by {@code ariseth.modules.extra[]}
 * in configuration order. Each package is checked in order: manifest, jar exists, compat, license, unique id.
 * The first package with a given id wins.
 *
 * <p>Every rejected package logs exactly one WARN line {@code Module rejected [<path>]: <reason>}. A missing
 * or empty directory, or a missing public key, yields zero modules and one INFO/WARN line. This class never
 * throws and never starts processes.
 */
@Service
public class ModuleDiscovery {

	private static final Logger log = LoggerFactory.getLogger(ModuleDiscovery.class);

	private final ModulesProperties properties;
	private final String coreVersion;
	private final Clock clock;

	@Autowired
	public ModuleDiscovery(ModulesProperties properties, ArisethVersion version) {
		this(properties, version.value(), Clock.systemUTC());
	}

	public ModuleDiscovery(ModulesProperties properties, String coreVersion, Clock clock) {
		this.properties = properties;
		this.coreVersion = coreVersion;
		this.clock = clock;
	}

	/** A package to examine: its directory and its license file. {@code label} is used in log lines. */
	private record Candidate(String label, Path dir, Path licenseFile) {
	}

	/** Scans and validates all packages. Never throws. */
	public List<DiscoveredModule> discover() {
		try {
			return doDiscover();
		} catch (RuntimeException e) {
			log.warn("Module discovery failed, continuing with zero modules: {}", e.toString());
			return List.of();
		}
	}

	private List<DiscoveredModule> doDiscover() {
		List<Candidate> candidates = new ArrayList<>();
		String dirNote = collectDirCandidates(candidates);
		collectExtraCandidates(candidates);

		if (candidates.isEmpty()) {
			log.info("No module packages found ({}; no ariseth.modules.extra entries); running with zero modules", dirNote);
			return List.of();
		}

		if (!properties.hasPublicKey()) {
			log.warn("Modules disabled: ariseth.modules.license-public-key (ARISETH_LICENSE_PUBLIC_KEY) is not set; "
					+ "{} package(s) ignored", candidates.size());
			return List.of();
		}
		PublicKey key;
		try {
			key = LicenseCodec.publicKeyFromBase64(properties.getLicensePublicKey());
		} catch (LicenseException e) {
			log.warn("Modules disabled: {}; {} package(s) ignored", e.getMessage(), candidates.size());
			return List.of();
		}
		LicenseVerifier verifier = new LicenseVerifier(key, properties.getInstanceId(), clock);

		List<DiscoveredModule> accepted = new ArrayList<>();
		Map<String, Path> seen = new HashMap<>();
		for (Candidate c : candidates) {
			try {
				DiscoveredModule m = validate(c, verifier);
				Path first = seen.putIfAbsent(m.id(), m.packageDir());
				if (first != null) {
					reject(c, "duplicate id '" + m.id() + "' (already provided by " + first + ")");
					continue;
				}
				accepted.add(m);
			} catch (ManifestException | CompatException | LicenseException | PackageException e) {
				reject(c, e.getMessage());
			} catch (RuntimeException e) {
				reject(c, "unexpected error: " + e);
			}
		}
		log.info("Modules discovered: {} valid, {} rejected{}", accepted.size(), candidates.size() - accepted.size(),
				accepted.isEmpty() ? "" : " " + accepted.stream().map(m -> m.id() + "@" + m.manifest().version()).toList());
		return List.copyOf(accepted);
	}

	private String collectDirCandidates(List<Candidate> out) {
		String dir = properties.getDir();
		if (dir == null || dir.isBlank()) {
			return "ariseth.modules.dir not set";
		}
		Path root;
		try {
			root = Path.of(dir.strip()).toAbsolutePath().normalize();
		} catch (InvalidPathException e) {
			return "invalid ariseth.modules.dir '" + dir + "'";
		}
		if (!Files.isDirectory(root)) {
			return "directory " + root + " does not exist";
		}
		try (Stream<Path> s = Files.list(root)) {
			s.filter(Files::isDirectory)
					.filter(p -> !p.getFileName().toString().startsWith("."))
					.sorted(Comparator.comparing(p -> p.getFileName().toString()))
					.forEach(p -> out.add(new Candidate(p.toString(), p, p.resolve(ModulesProperties.DEFAULT_LICENSE_FILE))));
		} catch (IOException e) {
			return "directory " + root + " is not readable (" + e.getMessage() + ")";
		}
		return "directory " + root + " is empty";
	}

	private void collectExtraCandidates(List<Candidate> out) {
		List<ModulesProperties.Extra> extras = properties.getExtra();
		for (int i = 0; i < extras.size(); i++) {
			ModulesProperties.Extra e = extras.get(i);
			String label = "ariseth.modules.extra[" + i + "]";
			if (e == null || e.getPath() == null || e.getPath().isBlank()) {
				out.add(new Candidate(label, null, null));
				continue;
			}
			try {
				Path dir = Path.of(e.getPath().strip()).toAbsolutePath().normalize();
				Path lic = e.resolvedLicense().toAbsolutePath().normalize();
				out.add(new Candidate(dir.toString(), dir, lic));
			} catch (InvalidPathException ex) {
				out.add(new Candidate(label + " " + e.getPath(), null, null));
			}
		}
	}

	private DiscoveredModule validate(Candidate c, LicenseVerifier verifier) {
		if (c.dir() == null) {
			throw new PackageException("invalid or empty package path");
		}
		if (!Files.isDirectory(c.dir())) {
			throw new PackageException("package directory not found");
		}
		// 1. manifest
		ModuleManifest manifest = ManifestParser.parse(c.dir());
		// 2. jar exists (and, after resolving symlinks, still lies inside the package)
		Path jar = c.dir().resolve(manifest.backend().jar()).normalize();
		if (!jar.startsWith(c.dir()) || !Files.isRegularFile(jar)) {
			throw new PackageException("backend jar not found: " + manifest.backend().jar());
		}
		try {
			if (!jar.toRealPath().startsWith(c.dir().toRealPath())) {
				throw new PackageException("backend jar escapes the package: " + manifest.backend().jar());
			}
		} catch (IOException e) {
			throw new PackageException("backend jar not readable: " + manifest.backend().jar());
		}
		// 3. compat
		CompatChecker.check(manifest.ariseth(), coreVersion);
		// 4. license
		License license = verifier.verify(c.licenseFile(), manifest.licenseFeature());
		return new DiscoveredModule(manifest, c.dir(), jar, c.dir().resolve("ui"), license);
	}

	private static void reject(Candidate c, String reason) {
		log.warn("Module rejected [{}]: {}", c.label(), reason);
	}

	/** Package layout problem (missing dir or jar). */
	static final class PackageException extends RuntimeException {

		PackageException(String message) {
			super(message);
		}
	}
}
