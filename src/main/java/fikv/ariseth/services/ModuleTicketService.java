package fikv.ariseth.services;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Date;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;

import io.jsonwebtoken.Claims;
import io.jsonwebtoken.JwtException;

/**
 * Module UI tickets (docs/modules/security-model.md, "Module UI tickets"). A ticket is a JWT signed with the
 * session key ({@code ariseth.jwt.secret}) carrying {@code purpose=module_ui}, {@code sub=<login>},
 * {@code mod=<module id>} and an expiry equal to the caller's session expiry (at most 10 h). It sits in the
 * URL path of /modules/{id}/ui/t/{ticket}/... and is accepted only there: JwtFilter rejects every token with
 * a purpose claim as a Bearer credential.
 */
@Service
public class ModuleTicketService {

	public static final Duration MAX_LIFETIME = Duration.ofHours(10);

	/** Outcome of a ticket check. */
	public enum Verdict {
		/** Signature, purpose, module and expiry are all fine. */
		VALID,
		/** Missing, malformed, forged or expired: 401. */
		INVALID,
		/** Genuine, but for another purpose or module: 403. */
		FORBIDDEN
	}

	public record Result(Verdict verdict, String login) {
	}

	private final JWTService jwtService;
	private final Clock clock;

	@Autowired
	public ModuleTicketService(JWTService jwtService) {
		this(jwtService, Clock.systemUTC());
	}

	public ModuleTicketService(JWTService jwtService, Clock clock) {
		this.jwtService = jwtService;
		this.clock = clock;
	}

	/**
	 * Issues a ticket for {@code login} and {@code moduleId}. It expires with the caller's session
	 * ({@code sessionExpiry}, may be null) and never later than {@link #MAX_LIFETIME} from now.
	 */
	public String issue(String login, String moduleId, Date sessionExpiry) {
		Instant max = clock.instant().plus(MAX_LIFETIME);
		Instant exp = sessionExpiry == null || sessionExpiry.toInstant().isAfter(max) ? max : sessionExpiry.toInstant();
		return jwtService.generateModuleTicket(login, moduleId, Date.from(exp));
	}

	/** Checks a ticket presented on /modules/{moduleId}/ui/t/{ticket}/... */
	public Result verify(String ticket, String moduleId) {
		if (ticket == null || ticket.isBlank()) {
			return new Result(Verdict.INVALID, null);
		}
		Claims claims;
		try {
			claims = jwtService.parseVerifiedClaims(ticket);
		} catch (JwtException | IllegalArgumentException e) {
			return new Result(Verdict.INVALID, null);
		}
		if (claims.getExpiration() == null || !claims.getExpiration().toInstant().isAfter(clock.instant())
				|| claims.getSubject() == null || claims.getSubject().isBlank()) {
			return new Result(Verdict.INVALID, null);
		}
		if (!JWTService.MODULE_UI_PURPOSE.equals(claims.get(JWTService.PURPOSE_CLAIM))
				|| moduleId == null || !moduleId.equals(claims.get(JWTService.MODULE_CLAIM))) {
			return new Result(Verdict.FORBIDDEN, null);
		}
		return new Result(Verdict.VALID, claims.getSubject());
	}
}
