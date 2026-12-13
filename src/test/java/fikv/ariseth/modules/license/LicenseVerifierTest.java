package fikv.ariseth.modules.license;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Base64;
import java.util.List;

import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class LicenseVerifierTest {

	static final Instant NOW = Instant.parse("2026-06-01T12:00:00Z");
	static final Instant EXPIRES = Instant.parse("2027-01-01T00:00:00Z");

	static KeyPair keys;
	static KeyPair otherKeys;

	@BeforeAll
	static void generateKeys() throws Exception {
		KeyPairGenerator g = KeyPairGenerator.getInstance("Ed25519");
		keys = g.generateKeyPair();
		otherKeys = g.generateKeyPair();
	}

	private static License license(String instanceId, Instant expires, String... features) {
		return new License(1, "ACME", instanceId, List.of(features), Instant.parse("2026-01-01T00:00:00Z"), expires);
	}

	private static LicenseVerifier verifier(String instanceId, Instant now) {
		return new LicenseVerifier(keys.getPublic(), instanceId, Clock.fixed(now, ZoneOffset.UTC));
	}

	private static String signed(License l) {
		return LicenseCodec.sign(l, keys.getPrivate());
	}

	@Test
	void valid() {
		String text = "  \n" + signed(license(null, EXPIRES, "hello", "banking")) + "\n";
		License l = verifier("", NOW).verify(text, "hello");
		assertThat(l.customer()).isEqualTo("ACME");
		assertThat(l.instanceId()).isNull();
		assertThat(l.features()).containsExactly("hello", "banking");
		assertThat(l.expiresAt()).isEqualTo(EXPIRES);
	}

	@Test
	void validWithMatchingInstanceId() {
		License l = verifier("inst-1", NOW).verify(signed(license("inst-1", EXPIRES, "hello")), "hello");
		assertThat(l.instanceId()).isEqualTo("inst-1");
	}

	@Test
	void validAtExactExpiryInstant() {
		verifier("", EXPIRES).verify(signed(license(null, EXPIRES, "hello")), "hello");
	}

	@Test
	void expired() {
		String text = signed(license(null, Instant.parse("2026-01-01T00:00:00Z"), "hello"));
		assertThatThrownBy(() -> verifier("", NOW).verify(text, "hello"))
				.isInstanceOf(LicenseException.class)
				.hasMessage("license expired 2026-01-01");
	}

	@Test
	void tamperedPayload() {
		String text = signed(license(null, EXPIRES, "hello"));
		String sig = text.substring(text.indexOf('.') + 1);
		byte[] forged = LicenseCodec.payloadBytes(license(null, EXPIRES, "hello", "banking"));
		String tampered = Base64.getUrlEncoder().withoutPadding().encodeToString(forged) + "." + sig;
		assertThatThrownBy(() -> verifier("", NOW).verify(tampered, "banking")).hasMessage("signature invalid");
	}

	@Test
	void tamperedPayloadSingleByte() {
		String text = signed(license(null, EXPIRES, "hello"));
		LicenseCodec.SignedPayload sp = LicenseCodec.decode(text);
		byte[] p = sp.payload().clone();
		p[p.length - 3] ^= 0x01;
		assertThatThrownBy(() -> verifier("", NOW).verify(LicenseCodec.encode(p, sp.signature()), "hello"))
				.hasMessage("signature invalid");
	}

	@Test
	void tamperedSignature() {
		LicenseCodec.SignedPayload sp = LicenseCodec.decode(signed(license(null, EXPIRES, "hello")));
		byte[] s = sp.signature().clone();
		s[0] ^= 0x01;
		assertThatThrownBy(() -> verifier("", NOW).verify(LicenseCodec.encode(sp.payload(), s), "hello"))
				.hasMessage("signature invalid");
		byte[] shortSig = new byte[10];
		assertThatThrownBy(() -> verifier("", NOW).verify(LicenseCodec.encode(sp.payload(), shortSig), "hello"))
				.hasMessage("signature invalid");
	}

	@Test
	void wrongPublicKey() {
		String text = signed(license(null, EXPIRES, "hello"));
		LicenseVerifier other = new LicenseVerifier(otherKeys.getPublic(), "", Clock.fixed(NOW, ZoneOffset.UTC));
		assertThatThrownBy(() -> other.verify(text, "hello")).hasMessage("signature invalid");
	}

	@Test
	void featureNotCovered() {
		String text = signed(license(null, EXPIRES, "hello"));
		assertThatThrownBy(() -> verifier("", NOW).verify(text, "banking")).hasMessage("license does not cover feature banking");
	}

	@Test
	void instanceIdMismatch() {
		String text = signed(license("inst-1", EXPIRES, "hello"));
		assertThatThrownBy(() -> verifier("inst-2", NOW).verify(text, "hello")).hasMessage("instance id mismatch");
		assertThatThrownBy(() -> verifier("", NOW).verify(text, "hello")).hasMessage("instance id mismatch");
	}

	@Test
	void unparseable() {
		LicenseVerifier v = verifier("", NOW);
		assertThatThrownBy(() -> v.verify("", "hello")).hasMessageStartingWith("license unparseable");
		assertThatThrownBy(() -> v.verify("abc", "hello")).hasMessageStartingWith("license unparseable");
		assertThatThrownBy(() -> v.verify("a.b.c", "hello")).hasMessageStartingWith("license unparseable");
		assertThatThrownBy(() -> v.verify("!!!.???", "hello")).hasMessageStartingWith("license unparseable");
		String padded = signed(license(null, EXPIRES, "hello")) + "==";
		assertThatThrownBy(() -> v.verify(padded, "hello")).hasMessageStartingWith("license unparseable");
	}

	@Test
	void signedButMalformedJsonIsUnparseable() throws Exception {
		byte[] payload = "{\"v\":1,\"customer\":\"x\"}".getBytes(StandardCharsets.UTF_8);
		java.security.Signature s = java.security.Signature.getInstance("Ed25519");
		s.initSign(keys.getPrivate());
		s.update(payload);
		String text = LicenseCodec.encode(payload, s.sign());
		assertThatThrownBy(() -> verifier("", NOW).verify(text, "hello")).hasMessage("license unparseable: missing 'features'");
	}

	@Test
	void payloadEncodingIsDocumentedJson() {
		String json = new String(LicenseCodec.payloadBytes(license(null, EXPIRES, "hello")), StandardCharsets.UTF_8);
		assertThat(json).isEqualTo("{\"v\":1,\"customer\":\"ACME\",\"instance_id\":null,\"features\":[\"hello\"],"
				+ "\"issued_at\":\"2026-01-01T00:00:00Z\",\"expires_at\":\"2027-01-01T00:00:00Z\"}");
		String text = signed(license(null, EXPIRES, "hello"));
		assertThat(text).doesNotContain("=").contains(".");
	}

	@Test
	void publicKeyRoundTripAndFile(@TempDir Path dir) throws Exception {
		String b64 = LicenseCodec.publicKeyToBase64(keys.getPublic());
		LicenseVerifier v = new LicenseVerifier(LicenseCodec.publicKeyFromBase64(b64), "", Clock.fixed(NOW, ZoneOffset.UTC));
		Path file = dir.resolve("license.lic");
		assertThatThrownBy(() -> v.verify(file, "hello")).hasMessageStartingWith("license file missing");
		Files.writeString(file, signed(license(null, EXPIRES, "hello")) + "\n");
		assertThat(v.verify(file, "hello").customer()).isEqualTo("ACME");
		assertThatThrownBy(() -> LicenseCodec.publicKeyFromBase64("not-a-key")).isInstanceOf(LicenseException.class);
	}
}
