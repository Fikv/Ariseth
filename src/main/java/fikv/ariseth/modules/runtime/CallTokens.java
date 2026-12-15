package fikv.ariseth.modules.runtime;

import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

/**
 * Opaque per-request call tokens (docs/modules/security-model.md, rule 5). The gateway issues one for each
 * Handle call, bound to (module id, user id, locale, timezone). CoreService resolves the acting user only
 * from such a token. A token lives for the Handle deadline, and once the call finishes it is cut down to
 * a short grace period; expired tokens are purged lazily.
 */
@Component
public class CallTokens {

	private static final SecureRandom RANDOM = new SecureRandom();

	/** What a call token stands for. */
	public record CallContext(String moduleId, long userId, String locale, String timezone) {
	}

	private record Entry(CallContext context, Instant expiresAt) {
	}

	private final Map<String, Entry> tokens = new ConcurrentHashMap<>();
	private final Clock clock;

	@Autowired
	public CallTokens() {
		this(Clock.systemUTC());
	}

	public CallTokens(Clock clock) {
		this.clock = clock;
	}

	/** A random 256-bit token, base64url without padding. Also used for module tokens. */
	public static String randomToken() {
		byte[] b = new byte[32];
		RANDOM.nextBytes(b);
		return Base64.getUrlEncoder().withoutPadding().encodeToString(b);
	}

	/** Issues a token valid for {@code ttl} (the Handle deadline plus grace). */
	public String issue(CallContext context, Duration ttl) {
		purgeExpired();
		String token = randomToken();
		tokens.put(token, new Entry(context, clock.instant().plus(ttl)));
		return token;
	}

	/** Marks the Handle call as finished: the token stays valid for at most {@code grace} more. */
	public void finish(String token, Duration grace) {
		Instant cutoff = clock.instant().plus(grace);
		tokens.computeIfPresent(token, (k, e) -> e.expiresAt().isAfter(cutoff) ? new Entry(e.context(), cutoff) : e);
	}

	/** Removes a token immediately. */
	public void revoke(String token) {
		tokens.remove(token);
	}

	/** The live context for {@code token}, or empty when unknown or expired. */
	public Optional<CallContext> resolve(String token) {
		if (token == null || token.isEmpty()) {
			return Optional.empty();
		}
		Entry e = tokens.get(token);
		if (e == null) {
			return Optional.empty();
		}
		if (!e.expiresAt().isAfter(clock.instant())) {
			tokens.remove(token, e);
			return Optional.empty();
		}
		return Optional.of(e.context());
	}

	int size() {
		return tokens.size();
	}

	private void purgeExpired() {
		Instant now = clock.instant();
		tokens.entrySet().removeIf(en -> !en.getValue().expiresAt().isAfter(now));
	}
}
