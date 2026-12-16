package fikv.ariseth.modules.web;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.InvalidPathException;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.time.Instant;
import java.util.Locale;
import java.util.Optional;

import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.Resource;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.MediaTypeFactory;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RestController;

import fikv.ariseth.modules.runtime.ModuleHandle;
import fikv.ariseth.modules.runtime.ModuleRegistry;
import fikv.ariseth.services.ModuleTicketService;

/**
 * Serves module UI files: {@code GET /modules/{id}/ui/t/{ticket}/{path}} (docs/modules/security-model.md).
 *
 * <p>/modules/** is permitAll in the security chain; this controller is the gate. Order of checks:
 * ticket (missing/invalid 401, other module or purpose 403), then module ACTIVE and licensed (else 404),
 * then the path (bad segments 400; outside ui/ after normalisation or symlink resolution, or not a regular
 * file, 404). Only ticket-shaped URLs are served; anything else under /modules/{id}/ui is 401.
 *
 * <p>Responses carry {@code Cache-Control: private, no-cache}, {@code Referrer-Policy: no-referrer} (the
 * ticket is in the URL) and {@code X-Content-Type-Options: nosniff}. CORS headers come from the global
 * CORS config through the security chain's CorsFilter, so errors carry them too.
 */
@RestController
public class ModuleUiController {

	private final ModuleRegistry registry;
	private final ModuleTicketService tickets;

	public ModuleUiController(ModuleRegistry registry, ModuleTicketService tickets) {
		this.registry = registry;
		this.tickets = tickets;
	}

	@GetMapping("/modules/{id}/ui/{*rest}")
	public ResponseEntity<Resource> serve(@PathVariable("id") String id, @PathVariable("rest") String rest,
			@RequestHeader(value = HttpHeaders.IF_NONE_MATCH, required = false) String ifNoneMatch) {
		// rest = "/t/<ticket>/<file path>"
		String[] parts = rest.split("/", 4);
		if (parts.length < 4 || !parts[0].isEmpty() || !"t".equals(parts[1]) || parts[2].isEmpty()) {
			return error(HttpStatus.UNAUTHORIZED);
		}
		ModuleTicketService.Result ticket = tickets.verify(parts[2], id);
		switch (ticket.verdict()) {
			case INVALID:
				return error(HttpStatus.UNAUTHORIZED);
			case FORBIDDEN:
				return error(HttpStatus.FORBIDDEN);
			default:
				break;
		}
		Optional<ModuleHandle> module = registry.find(id);
		if (module.isEmpty() || !module.get().isServable(Instant.now())) {
			return error(HttpStatus.NOT_FOUND);
		}
		Path uiDir = module.get().module().uiDir();
		Path file;
		try {
			file = resolve(uiDir, parts[3]);
		} catch (BadPathException e) {
			return error(HttpStatus.BAD_REQUEST);
		}
		if (file == null) {
			return error(HttpStatus.NOT_FOUND);
		}

		String etag;
		long length;
		try {
			length = Files.size(file);
			etag = "\"" + Long.toHexString(length) + "-" + Long.toHexString(Files.getLastModifiedTime(file).toMillis()) + "\"";
		} catch (IOException e) {
			return error(HttpStatus.NOT_FOUND);
		}
		HttpHeaders headers = commonHeaders();
		headers.setETag(etag);
		if (etag.equals(ifNoneMatch)) {
			return new ResponseEntity<>(headers, HttpStatus.NOT_MODIFIED);
		}
		headers.setContentType(contentType(file.getFileName().toString()));
		headers.setContentLength(length);
		return new ResponseEntity<>(new FileSystemResource(file), headers, HttpStatus.OK);
	}

	/**
	 * Resolves {@code relative} inside {@code uiDir}. Throws {@link BadPathException} (400) for malformed
	 * segments; returns null (404) when the file is missing, not regular, or escapes ui/ (including through
	 * symlinks: the real path must stay under the real ui/ path).
	 */
	static Path resolve(Path uiDir, String relative) {
		if (relative.isEmpty()) {
			return null;
		}
		for (String seg : relative.split("/", -1)) {
			if (seg.isEmpty() || seg.equals(".") || seg.equals("..") || seg.indexOf('\\') >= 0 || seg.indexOf(':') >= 0
					|| seg.indexOf('\0') >= 0 || seg.indexOf('%') >= 0) {
				throw new BadPathException();
			}
		}
		try {
			Path base = uiDir.toAbsolutePath().normalize();
			Path candidate = base.resolve(relative).normalize();
			if (!candidate.startsWith(base) || !Files.isDirectory(base)) {
				return null;
			}
			Path realBase = base.toRealPath();
			if (!Files.exists(candidate, LinkOption.NOFOLLOW_LINKS)) {
				return null;
			}
			Path real = candidate.toRealPath();
			if (!real.startsWith(realBase) || !Files.isRegularFile(real)) {
				return null;
			}
			return real;
		} catch (InvalidPathException e) {
			throw new BadPathException();
		} catch (IOException e) {
			return null;
		}
	}

	static MediaType contentType(String fileName) {
		String lower = fileName.toLowerCase(Locale.ROOT);
		if (lower.endsWith(".json") || lower.endsWith(".map")) {
			return MediaType.APPLICATION_JSON;
		}
		if (lower.endsWith(".js") || lower.endsWith(".mjs")) {
			return new MediaType("text", "javascript");
		}
		if (lower.endsWith(".css")) {
			return new MediaType("text", "css");
		}
		return MediaTypeFactory.getMediaType(fileName).orElse(MediaType.APPLICATION_OCTET_STREAM);
	}

	private static HttpHeaders commonHeaders() {
		HttpHeaders h = new HttpHeaders();
		h.set(HttpHeaders.CACHE_CONTROL, "private, no-cache");
		h.set("Referrer-Policy", "no-referrer");
		h.set("X-Content-Type-Options", "nosniff");
		return h;
	}

	private static ResponseEntity<Resource> error(HttpStatus status) {
		return new ResponseEntity<>(commonHeaders(), status);
	}

	static final class BadPathException extends RuntimeException {

		BadPathException() {
			super(null, null, false, false);
		}
	}
}
