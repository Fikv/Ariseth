package fikv.ariseth.services;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.Base64;
import java.util.Date;

import org.junit.jupiter.api.Test;
import org.springframework.security.core.userdetails.User;
import org.springframework.security.core.userdetails.UserDetails;

import io.jsonwebtoken.ExpiredJwtException;
import io.jsonwebtoken.JwtException;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.io.Decoders;
import io.jsonwebtoken.security.Keys;

class JWTServiceTest {

	private final JWTService jwt = new JWTService("");

	private static UserDetails details(String login) {
		return new User(login, "pw", java.util.List.of());
	}

	private String token(String subject, long expiresInMs, String purpose, String secret) {
		var b = Jwts.builder().subject(subject)
				.issuedAt(new Date(System.currentTimeMillis() - 100_000))
				.expiration(new Date(System.currentTimeMillis() + expiresInMs));
		if (purpose != null) {
			b.claim("purpose", purpose);
		}
		return b.signWith(Keys.hmacShaKeyFor(Decoders.BASE64.decode(secret))).compact();
	}

	@Test
	void generatedTokenRoundTripsSubjectAndValidates() {
		String t = jwt.generateToken("john");

		assertThat(jwt.extractUserName(t)).isEqualTo("john");
		assertThat(jwt.validateToken(t, details("john"))).isTrue();
	}

	@Test
	void tokenDoesNotValidateForOtherUser() {
		assertThat(jwt.validateToken(jwt.generateToken("john"), details("mallory"))).isFalse();
	}

	@Test
	void expiredTokenIsRejected() {
		String expired = token("john", -1000, null, jwt.secret);
		assertThatThrownBy(() -> jwt.validateToken(expired, details("john"))).isInstanceOf(ExpiredJwtException.class);
		assertThatThrownBy(() -> jwt.extractUserName(expired)).isInstanceOf(ExpiredJwtException.class);
	}

	@Test
	void tamperedPayloadIsRejected() {
		String t = jwt.generateToken("john");
		String[] parts = t.split("\\.");
		String forgedPayload = Base64.getUrlEncoder().withoutPadding()
				.encodeToString("{\"sub\":\"admin\",\"exp\":9999999999}".getBytes());
		String forged = parts[0] + "." + forgedPayload + "." + parts[2];

		assertThatThrownBy(() -> jwt.extractUserName(forged)).isInstanceOf(JwtException.class);
	}

	@Test
	void tamperedSignatureIsRejected() {
		String t = jwt.generateToken("john");
		String bad = t.substring(0, t.length() - 4) + (t.endsWith("AAAA") ? "BBBB" : "AAAA");
		assertThatThrownBy(() -> jwt.extractUserName(bad)).isInstanceOf(JwtException.class);
	}

	@Test
	void tokenSignedWithOtherKeyIsRejected() {
		JWTService other = new JWTService("");
		assertThatThrownBy(() -> jwt.extractUserName(other.generateToken("john"))).isInstanceOf(JwtException.class);
	}

	@Test
	void garbageAndEmptyTokensAreRejected() {
		assertThatThrownBy(() -> jwt.extractUserName("not-a-jwt")).isInstanceOf(JwtException.class);
		assertThatThrownBy(() -> jwt.extractUserName("")).isInstanceOf(IllegalArgumentException.class);
	}

	@Test
	void unsignedTokenIsRejected() {
		String unsigned = Jwts.builder().subject("john")
				.expiration(new Date(System.currentTimeMillis() + 60_000)).compact();
		assertThatThrownBy(() -> jwt.extractUserName(unsigned)).isInstanceOf(JwtException.class);
	}

	@Test
	void configuredSecretIsUsedAndTokensAreStableAcrossInstances() {
		String secret = Base64.getEncoder().encodeToString(new byte[32]);
		JWTService a = new JWTService(secret);
		JWTService b = new JWTService("  " + secret + " ");

		assertThat(a.secret).isEqualTo(secret);
		assertThat(b.extractUserName(a.generateToken("john"))).isEqualTo("john");
	}

	@Test
	void tooShortConfiguredSecretFallsBackToRandomKey() {
		String shortSecret = Base64.getEncoder().encodeToString(new byte[16]);
		JWTService s = new JWTService(shortSecret);
		assertThat(s.secret).isNotEqualTo(shortSecret);
		assertThat(Base64.getDecoder().decode(s.secret)).hasSizeGreaterThanOrEqualTo(32);
	}

	@Test
	void nullOrBlankSecretGeneratesRandomKeyPerInstance() {
		assertThat(new JWTService(null).secret).isNotEmpty();
		assertThat(new JWTService("").secret).isNotEqualTo(new JWTService("").secret);
	}

	@Test
	void oauthStateRoundTripsLogin() {
		assertThat(jwt.extractOAuthLogin(jwt.generateOAuthState("john"))).isEqualTo("john");
	}

	@Test
	void regularLoginTokenCannotBeUsedAsOAuthState() {
		assertThatThrownBy(() -> jwt.extractOAuthLogin(jwt.generateToken("john")))
				.isInstanceOf(IllegalArgumentException.class).hasMessage("Invalid OAuth state");
	}

	@Test
	void oauthStateWithWrongPurposeOrExpiredIsRejected() {
		assertThatThrownBy(() -> jwt.extractOAuthLogin(token("john", 60_000, "other", jwt.secret)))
				.isInstanceOf(IllegalArgumentException.class);
		assertThatThrownBy(() -> jwt.extractOAuthLogin(token("john", -1000, "dropbox_oauth", jwt.secret)))
				.isInstanceOf(ExpiredJwtException.class);
	}

	@Test
	void oauthStateOfAnotherInstanceIsRejected() {
		assertThatThrownBy(() -> jwt.extractOAuthLogin(new JWTService("").generateOAuthState("john")))
				.isInstanceOf(JwtException.class);
	}
}
