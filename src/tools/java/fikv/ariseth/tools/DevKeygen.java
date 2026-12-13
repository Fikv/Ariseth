package fikv.ariseth.tools;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.PosixFilePermissions;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.util.Base64;
import java.util.Map;

import fikv.ariseth.modules.license.LicenseCodec;

/**
 * Dev-only: generates an Ed25519 license keypair. Run with {@code sh ./gradlew modulesDevKeygen [-Pforce]}.
 *
 * <p>Writes {@code <keys>/private.pem} (PKCS#8 PEM, owner-only permissions) and {@code <keys>/public.txt}
 * (standard base64 X.509 SubjectPublicKeyInfo DER, the form {@code ARISETH_LICENSE_PUBLIC_KEY} expects), then
 * prints {@code ARISETH_LICENSE_PUBLIC_KEY=<base64>}. The keys directory (.dev-keys/) is git-ignored; never
 * commit it and never use dev keys for real customers.
 */
public final class DevKeygen {

	public static final String PRIVATE_FILE = "private.pem";
	public static final String PUBLIC_FILE = "public.txt";

	private DevKeygen() {
	}

	public static void main(String[] args) throws Exception {
		Map<String, String> a = Args.parse(args);
		Path keys = Path.of(Args.require(a, "keys"));
		boolean force = Boolean.parseBoolean(a.getOrDefault("force", "false"));

		Path priv = keys.resolve(PRIVATE_FILE);
		Path pub = keys.resolve(PUBLIC_FILE);
		if (!force && (Files.exists(priv) || Files.exists(pub))) {
			System.err.println("Refusing to overwrite existing keys in " + keys.toAbsolutePath()
					+ " (re-run with -Pforce to replace them; existing licenses will stop verifying).");
			System.exit(1);
		}

		KeyPair kp = KeyPairGenerator.getInstance(LicenseCodec.ALGORITHM).generateKeyPair();
		Files.createDirectories(keys);
		String pem = "-----BEGIN PRIVATE KEY-----\n"
				+ Base64.getMimeEncoder(64, "\n".getBytes(StandardCharsets.US_ASCII)).encodeToString(kp.getPrivate().getEncoded())
				+ "\n-----END PRIVATE KEY-----\n";
		Files.writeString(priv, pem, StandardCharsets.US_ASCII);
		try {
			Files.setPosixFilePermissions(priv, PosixFilePermissions.fromString("rw-------"));
		} catch (UnsupportedOperationException e) {
			// non-POSIX filesystem: leave default permissions
		}
		String publicB64 = LicenseCodec.publicKeyToBase64(kp.getPublic());
		Files.writeString(pub, publicB64 + "\n", StandardCharsets.US_ASCII);

		System.out.println("Wrote " + priv.toAbsolutePath() + " (PRIVATE, git-ignored, never commit)");
		System.out.println("Wrote " + pub.toAbsolutePath());
		System.out.println("ARISETH_LICENSE_PUBLIC_KEY=" + publicB64);
	}
}
