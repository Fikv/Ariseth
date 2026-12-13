package fikv.ariseth.modules;

import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * Module host configuration ({@code ariseth.modules.*}). See docs/modules/package-format.md.
 *
 * <p>Every property can be set from the environment: {@code ARISETH_MODULES_DIR},
 * {@code ARISETH_LICENSE_PUBLIC_KEY}, {@code ARISETH_INSTANCE_ID} and, through relaxed binding,
 * {@code ARISETH_MODULES_EXTRA_0_PATH} / {@code ARISETH_MODULES_EXTRA_0_LICENSE}.
 */
@ConfigurationProperties(prefix = "ariseth.modules")
public class ModulesProperties {

	public static final String DEFAULT_LICENSE_FILE = "license.lic";

	/** Directory whose immediate subdirectories are module packages. */
	private String dir = "/opt/ariseth/modules";

	/** Base64 (standard) X.509 SubjectPublicKeyInfo DER of the Ed25519 license key. Empty disables modules. */
	private String licensePublicKey = "";

	/** Id of this Ariseth instance; matched against a license's instance_id when present. */
	private String instanceId = "";

	/** Additional package folders outside {@link #dir}. */
	private List<Extra> extra = new ArrayList<>();

	public String getDir() {
		return dir;
	}

	public void setDir(String dir) {
		this.dir = dir;
	}

	public String getLicensePublicKey() {
		return licensePublicKey;
	}

	public void setLicensePublicKey(String licensePublicKey) {
		this.licensePublicKey = licensePublicKey;
	}

	public String getInstanceId() {
		return instanceId;
	}

	public void setInstanceId(String instanceId) {
		this.instanceId = instanceId;
	}

	public List<Extra> getExtra() {
		return extra;
	}

	public void setExtra(List<Extra> extra) {
		this.extra = extra == null ? new ArrayList<>() : extra;
	}

	public boolean hasPublicKey() {
		return licensePublicKey != null && !licensePublicKey.isBlank();
	}

	/** One extra package: its folder and (optionally) an explicit license file. */
	public static class Extra {

		private String path = "";

		/** License file; empty means {@code <path>/license.lic}. */
		private String license = "";

		public Extra() {
		}

		public Extra(String path, String license) {
			this.path = path;
			this.license = license;
		}

		public String getPath() {
			return path;
		}

		public void setPath(String path) {
			this.path = path;
		}

		public String getLicense() {
			return license;
		}

		public void setLicense(String license) {
			this.license = license;
		}

		/** The effective license file: the configured one, or {@code <path>/license.lic}. */
		public Path resolvedLicense() {
			if (license != null && !license.isBlank()) {
				return Path.of(license.trim());
			}
			return Path.of(path.trim()).resolve(DEFAULT_LICENSE_FILE);
		}
	}
}
