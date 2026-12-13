package fikv.ariseth.modules.web;

import java.time.Instant;
import java.util.Date;
import java.util.List;

import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import com.fasterxml.jackson.annotation.JsonInclude;

import fikv.ariseth.modules.manifest.ModuleManifest;
import fikv.ariseth.modules.runtime.ModuleHandle;
import fikv.ariseth.modules.runtime.ModuleRegistry;
import fikv.ariseth.services.JWTService;
import fikv.ariseth.services.ModuleTicketService;
import io.jsonwebtoken.JwtException;
import jakarta.servlet.http.HttpServletRequest;

/**
 * {@code GET /api/modules}: the ACTIVE, licensed modules for the signed-in user (contract shared with
 * ariseth-web's ModuleRegistryService). Each entry carries a fresh per-user UI ticket inside its
 * {@code remoteEntry} URL. Unauthenticated requests are answered 401 by the security chain.
 */
@RestController
public class ModulesController {

	private final ModuleRegistry registry;
	private final ModuleTicketService tickets;
	private final JWTService jwtService;

	public ModulesController(ModuleRegistry registry, ModuleTicketService tickets, JWTService jwtService) {
		this.registry = registry;
		this.tickets = tickets;
		this.jwtService = jwtService;
	}

	public record Name(String pl, String en) {
	}

	@JsonInclude(JsonInclude.Include.NON_NULL)
	public record Nav(String type, String key, Name label, String icon, String route, String badge, List<Nav> children) {
	}

	public record SlotInfo(String type, String exposed) {
	}

	public record ModuleInfo(String id, String version, Name name, String remoteEntry, List<Nav> nav,
			List<SlotInfo> slots) {
	}

	@GetMapping("/api/modules")
	public List<ModuleInfo> list(Authentication auth, HttpServletRequest request) {
		String login = auth.getName();
		Date sessionExpiry = sessionExpiry(request);
		Instant now = Instant.now();
		return registry.active().stream()
				.filter(h -> h.isServable(now))
				.map(h -> toInfo(h, tickets.issue(login, h.id(), sessionExpiry)))
				.toList();
	}

	private Date sessionExpiry(HttpServletRequest request) {
		String header = request.getHeader("Authorization");
		if (header == null || !header.startsWith("Bearer ")) {
			return null;
		}
		try {
			return jwtService.extractExpirationDate(header.substring(7));
		} catch (JwtException | IllegalArgumentException e) {
			return null;
		}
	}

	static ModuleInfo toInfo(ModuleHandle h, String ticket) {
		ModuleManifest m = h.module().manifest();
		return new ModuleInfo(
				m.id(),
				m.version(),
				name(m.name()),
				"/modules/" + m.id() + "/ui/t/" + ticket + "/remoteEntry.json",
				m.nav().stream().map(ModulesController::nav).toList(),
				m.slots().stream().map(s -> new SlotInfo(s.type().yaml(), s.exposed())).toList());
	}

	private static Nav nav(ModuleManifest.NavEntry e) {
		if (e.type() == ModuleManifest.NavType.GROUP) {
			return new Nav(e.type().yaml(), e.key(), name(e.label()), e.icon(), null, null,
					e.children().stream().map(ModulesController::nav).toList());
		}
		return new Nav(e.type().yaml(), e.key(), name(e.label()), e.icon(), e.route(), e.badge(), null);
	}

	private static Name name(ModuleManifest.LocalizedText t) {
		return t == null ? new Name("", "") : new Name(t.pl(), t.en());
	}
}
