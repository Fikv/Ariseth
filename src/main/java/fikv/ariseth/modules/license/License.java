package fikv.ariseth.modules.license;

import java.time.Instant;
import java.util.List;
import java.util.Objects;

/**
 * A license payload (docs/modules/license-format.md).
 *
 * @param v          payload format version, always 1
 * @param customer   licensee name
 * @param instanceId Ariseth instance the license is bound to, or {@code null} for any instance
 * @param features   licensed features; a module activates if its {@code license_feature} is listed
 * @param issuedAt   issue time
 * @param expiresAt  expiry time; the license is invalid when now is after it
 */
public record License(int v, String customer, String instanceId, List<String> features, Instant issuedAt,
		Instant expiresAt) {

	public static final int VERSION = 1;

	public License {
		Objects.requireNonNull(customer, "customer");
		Objects.requireNonNull(issuedAt, "issuedAt");
		Objects.requireNonNull(expiresAt, "expiresAt");
		features = List.copyOf(features);
	}

	public boolean covers(String feature) {
		return features.contains(feature);
	}
}
