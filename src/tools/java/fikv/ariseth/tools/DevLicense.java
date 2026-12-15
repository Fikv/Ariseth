package fikv.ariseth.tools;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.PrivateKey;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.format.DateTimeParseException;
import java.time.temporal.ChronoUnit;
import java.util.Arrays;
import java.util.Base64;
import java.util.List;
import java.util.Map;

import fikv.ariseth.modules.license.License;
import fikv.ariseth.modules.license.LicenseCodec;

/**
 * Dev-only: issues a license signed with {@code .dev-keys/private.pem}.
 *
 * <pre>
 * sh ./gradlew modulesDevLicense -Pcustomer="Dev" -Pfeatures=hello,banking -Pexpires=2027-12-31 \
 *     [-PinstanceId=my-instance] -Pout=/opt/ariseth/modules/hello/license.lic
 * </pre>
 *
 * {@code expires} is either a date (valid through the end of that day, 23:59:59Z) or an ISO-8601 instant.
 * Output format: docs/modules/license-format.md.
 */
public final class DevLicense {

	private DevLicense() {
	}

	public static void main(String[] args) throws Exception {
		Map<String, String> a = Args.parse(args);
		Path keys = Path.of(Args.require(a, "keys"));
		String customer = Args.require(a, "customer");
		List<String> features = Arrays.stream(Args.require(a, "features").split(","))
				.map(String::strip)
				.filter(s -> !s.isEmpty())
				.distinct()
				.toList();
		if (features.isEmpty()) {
			Args.fail("-Pfeatures must list at least one feature");
		}
		Instant expires = parseExpiry(Args.require(a, "expires"));
		String instanceId = a.get("instanceId");
		if (instanceId != null && instanceId.isBlank()) {
			instanceId = null;
		}
		Path out = Path.of(Args.require(a, "out"));

		Path priv = keys.resolve(DevKeygen.PRIVATE_FILE);
		if (!Files.isRegularFile(priv)) {
			Args.fail("No dev key at " + priv.toAbsolutePath() + "; run `sh ./gradlew modulesDevKeygen` first.");
		}
		PrivateKey key = LicenseCodec.privateKeyFromPkcs8(readPem(priv));

		License license = new License(License.VERSION, customer, instanceId == null ? null : instanceId.strip(), features,
				Instant.now().truncatedTo(ChronoUnit.SECONDS), expires);
		String text = LicenseCodec.sign(license, key);

		Path parent = out.toAbsolutePath().getParent();
		if (parent != null) {
			Files.createDirectories(parent);
		}
		Files.writeString(out, text + "\n", StandardCharsets.US_ASCII);
		System.out.println("Wrote " + out.toAbsolutePath());
		System.out.println("payload: " + new String(LicenseCodec.payloadBytes(license), StandardCharsets.UTF_8));
	}

	static Instant parseExpiry(String s) {
		try {
			if (s.length() == 10) {
				return LocalDate.parse(s).atTime(23, 59, 59).toInstant(ZoneOffset.UTC);
			}
			return Instant.parse(s);
		} catch (DateTimeParseException e) {
			Args.fail("-Pexpires must be YYYY-MM-DD or an ISO-8601 instant (e.g. 2027-12-31T23:59:59Z), got '" + s + "'");
			return null;
		}
	}

	static byte[] readPem(Path file) throws java.io.IOException {
		String pem = Files.readString(file, StandardCharsets.US_ASCII);
		String body = pem.replaceAll("-----(BEGIN|END) [A-Z ]+-----", "").replaceAll("\\s", "");
		return Base64.getDecoder().decode(body);
	}
}
