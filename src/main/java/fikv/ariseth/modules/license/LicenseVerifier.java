package fikv.ariseth.modules.license;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.GeneralSecurityException;
import java.security.PublicKey;
import java.security.Signature;
import java.time.Clock;
import java.time.ZoneOffset;
import java.util.Objects;

/**
 * Offline license verification (docs/modules/license-format.md). Checks, in order:
 * <ol>
 * <li>parseable: {@code <base64url>.<base64url>}</li>
 * <li>Ed25519 signature over the decoded payload bytes is valid for the configured public key
 * ({@code signature invalid})</li>
 * <li>payload JSON is well formed ({@code license unparseable: ...})</li>
 * <li>not expired: now &gt; expires_at gives {@code license expired <yyyy-mm-dd>}</li>
 * <li>features contains the module's license_feature ({@code license does not cover feature x})</li>
 * <li>if instance_id is set it equals {@code ariseth.modules.instance-id} ({@code instance id mismatch})</li>
 * </ol>
 */
public class LicenseVerifier {

	private final PublicKey publicKey;
	private final String instanceId;
	private final Clock clock;

	/**
	 * @param publicKey  Ed25519 verification key
	 * @param instanceId this instance's id (may be null/blank: then only licenses without instance_id pass)
	 * @param clock      time source for expiry
	 */
	public LicenseVerifier(PublicKey publicKey, String instanceId, Clock clock) {
		this.publicKey = Objects.requireNonNull(publicKey, "publicKey");
		this.instanceId = instanceId == null ? "" : instanceId.strip();
		this.clock = Objects.requireNonNull(clock, "clock");
	}

	/** Reads and verifies a license file; a missing file gives "license file missing: <path>". */
	public License verify(Path licenseFile, String feature) {
		if (!Files.isRegularFile(licenseFile)) {
			throw new LicenseException("license file missing: " + licenseFile);
		}
		String text;
		try {
			text = Files.readString(licenseFile, StandardCharsets.UTF_8);
		} catch (IOException e) {
			throw new LicenseException("cannot read license file " + licenseFile + ": " + e.getMessage(), e);
		}
		return verify(text, feature);
	}

	/** Verifies license text for {@code feature}; returns the payload or throws {@link LicenseException}. */
	public License verify(String licenseText, String feature) {
		LicenseCodec.SignedPayload signed = LicenseCodec.decode(licenseText);
		if (!signatureValid(signed)) {
			throw new LicenseException("signature invalid");
		}
		License license = LicenseCodec.parsePayload(signed.payload());
		if (clock.instant().isAfter(license.expiresAt())) {
			throw new LicenseException("license expired " + license.expiresAt().atZone(ZoneOffset.UTC).toLocalDate());
		}
		if (!license.covers(feature)) {
			throw new LicenseException("license does not cover feature " + feature);
		}
		if (license.instanceId() != null && !license.instanceId().equals(instanceId)) {
			throw new LicenseException("instance id mismatch");
		}
		return license;
	}

	private boolean signatureValid(LicenseCodec.SignedPayload signed) {
		try {
			Signature s = Signature.getInstance(LicenseCodec.ALGORITHM);
			s.initVerify(publicKey);
			s.update(signed.payload());
			return s.verify(signed.signature());
		} catch (GeneralSecurityException | IllegalArgumentException e) {
			return false;
		}
	}
}
