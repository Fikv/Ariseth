package fikv.ariseth.modules.license;

import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyFactory;
import java.security.PrivateKey;
import java.security.PublicKey;
import java.security.Signature;
import java.security.spec.PKCS8EncodedKeySpec;
import java.security.spec.X509EncodedKeySpec;
import java.time.Instant;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

/**
 * License file encoding (docs/modules/license-format.md):
 *
 * <pre>
 * file      = base64url(payload) "." base64url(signature)     ; no padding, surrounding whitespace trimmed
 * payload   = UTF-8 JSON {"v":1,"customer":..,"instance_id":..,"features":[..],"issued_at":..,"expires_at":..}
 * signature = Ed25519 over exactly the decoded payload bytes
 * </pre>
 *
 * The verifier never re-serializes the payload: the signature is checked over the bytes as found in the file.
 */
public final class LicenseCodec {

	public static final String ALGORITHM = "Ed25519";

	private static final ObjectMapper MAPPER = new ObjectMapper();
	private static final Base64.Encoder B64URL = Base64.getUrlEncoder().withoutPadding();
	private static final Base64.Decoder B64URL_DEC = Base64.getUrlDecoder();

	private LicenseCodec() {
	}

	/** The two decoded parts of a license file. */
	public record SignedPayload(byte[] payload, byte[] signature) {
	}

	// ------------------------------------------------------------------ encoding / signing

	/** Serializes the payload JSON as UTF-8 (field order as documented). */
	public static byte[] payloadBytes(License license) {
		Map<String, Object> json = new LinkedHashMap<>();
		json.put("v", license.v());
		json.put("customer", license.customer());
		json.put("instance_id", license.instanceId());
		json.put("features", license.features());
		json.put("issued_at", license.issuedAt().toString());
		json.put("expires_at", license.expiresAt().toString());
		try {
			return MAPPER.writeValueAsBytes(json);
		} catch (JsonProcessingException e) {
			throw new IllegalStateException(e);
		}
	}

	/** Signs the license and returns the file content (without trailing newline). */
	public static String sign(License license, PrivateKey privateKey) {
		byte[] payload = payloadBytes(license);
		try {
			Signature s = Signature.getInstance(ALGORITHM);
			s.initSign(privateKey);
			s.update(payload);
			return encode(payload, s.sign());
		} catch (GeneralSecurityException e) {
			throw new IllegalStateException("cannot sign license: " + e.getMessage(), e);
		}
	}

	public static String encode(byte[] payload, byte[] signature) {
		return B64URL.encodeToString(payload) + "." + B64URL.encodeToString(signature);
	}

	// ------------------------------------------------------------------ decoding

	/** Splits and base64url-decodes a license file; throws "license unparseable: ..." on bad framing. */
	public static SignedPayload decode(String text) {
		if (text == null) {
			throw new LicenseException("license unparseable: empty");
		}
		String t = text.strip();
		int dot = t.indexOf('.');
		if (t.isEmpty() || dot <= 0 || dot != t.lastIndexOf('.') || dot == t.length() - 1) {
			throw new LicenseException("license unparseable: expected <payload>.<signature>");
		}
		try {
			return new SignedPayload(decodePart(t.substring(0, dot)), decodePart(t.substring(dot + 1)));
		} catch (IllegalArgumentException e) {
			throw new LicenseException("license unparseable: invalid base64url");
		}
	}

	private static byte[] decodePart(String part) {
		if (part.indexOf('=') >= 0) {
			throw new IllegalArgumentException("padding");
		}
		return B64URL_DEC.decode(part);
	}

	/** Parses the payload JSON; throws "license unparseable: ..." when fields are missing or of the wrong type. */
	public static License parsePayload(byte[] payload) {
		JsonNode n;
		try {
			n = MAPPER.readTree(new String(payload, StandardCharsets.UTF_8));
		} catch (JsonProcessingException e) {
			throw new LicenseException("license unparseable: payload is not JSON");
		}
		if (n == null || !n.isObject()) {
			throw new LicenseException("license unparseable: payload is not a JSON object");
		}
		JsonNode v = n.get("v");
		if (v == null || !v.isInt()) {
			throw new LicenseException("license unparseable: missing 'v'");
		}
		if (v.intValue() != License.VERSION) {
			throw new LicenseException("license unparseable: unsupported version " + v.intValue());
		}
		String customer = text(n, "customer");
		JsonNode inst = n.get("instance_id");
		String instanceId = null;
		if (inst != null && !inst.isNull()) {
			if (!inst.isTextual()) {
				throw new LicenseException("license unparseable: 'instance_id' must be a string or null");
			}
			instanceId = inst.textValue();
		}
		JsonNode f = n.get("features");
		if (f == null || !f.isArray()) {
			throw new LicenseException("license unparseable: missing 'features'");
		}
		List<String> features = new ArrayList<>();
		for (JsonNode e : f) {
			if (!e.isTextual()) {
				throw new LicenseException("license unparseable: 'features' must be strings");
			}
			features.add(e.textValue());
		}
		return new License(License.VERSION, customer, instanceId, features, instant(n, "issued_at"), instant(n, "expires_at"));
	}

	private static String text(JsonNode n, String field) {
		JsonNode x = n.get(field);
		if (x == null || !x.isTextual()) {
			throw new LicenseException("license unparseable: missing '" + field + "'");
		}
		return x.textValue();
	}

	private static Instant instant(JsonNode n, String field) {
		String s = text(n, field);
		try {
			return Instant.parse(s);
		} catch (DateTimeParseException e) {
			throw new LicenseException("license unparseable: '" + field + "' is not an ISO-8601 instant");
		}
	}

	// ------------------------------------------------------------------ keys

	/** Decodes standard base64 of an X.509 SubjectPublicKeyInfo DER Ed25519 key. */
	public static PublicKey publicKeyFromBase64(String base64) {
		try {
			byte[] der = Base64.getDecoder().decode(base64.strip());
			return KeyFactory.getInstance(ALGORITHM).generatePublic(new X509EncodedKeySpec(der));
		} catch (IllegalArgumentException | GeneralSecurityException e) {
			throw new LicenseException("invalid license public key (expected base64 X.509 Ed25519 key)", e);
		}
	}

	/** Standard base64 of the X.509 SubjectPublicKeyInfo DER (the form ARISETH_LICENSE_PUBLIC_KEY expects). */
	public static String publicKeyToBase64(PublicKey key) {
		return Base64.getEncoder().encodeToString(key.getEncoded());
	}

	/** Decodes a PKCS#8 DER Ed25519 private key. */
	public static PrivateKey privateKeyFromPkcs8(byte[] der) {
		try {
			return KeyFactory.getInstance(ALGORITHM).generatePrivate(new PKCS8EncodedKeySpec(der));
		} catch (GeneralSecurityException e) {
			throw new IllegalArgumentException("invalid Ed25519 PKCS#8 private key", e);
		}
	}
}
