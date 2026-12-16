package fikv.ariseth.modules.gateway;

import java.io.IOException;
import java.io.InputStream;
import java.time.DateTimeException;
import java.time.Duration;
import java.time.ZoneId;
import java.util.Collections;
import java.util.Locale;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.TimeUnit;

import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import com.google.protobuf.ByteString;

import fikv.ariseth.entities.User;
import fikv.ariseth.modules.proto.v1.HandleRequest;
import fikv.ariseth.modules.proto.v1.HandleResponse;
import fikv.ariseth.modules.proto.v1.Header;
import fikv.ariseth.modules.proto.v1.ModuleServiceGrpc;
import fikv.ariseth.modules.proto.v1.UserContext;
import fikv.ariseth.modules.runtime.CallTokens;
import fikv.ariseth.modules.runtime.ModuleHandle;
import fikv.ariseth.modules.runtime.ModuleRegistry;
import fikv.ariseth.modules.runtime.ModuleRuntimeProperties;
import fikv.ariseth.modules.runtime.ModuleState;
import fikv.ariseth.services.CurrentUserService;
import io.grpc.ManagedChannel;
import io.grpc.Status;
import io.grpc.StatusRuntimeException;
import jakarta.servlet.http.HttpServletRequest;

/**
 * Gateway {@code /api/modules/{id}/**} → {@code ModuleService.Handle} (docs/modules/rpc.md, security-model.md).
 *
 * <p>Authenticated by JwtFilter like every /api route. The module receives the method, the raw sub-path
 * (always starting with "/"), the raw query, an allowlist of request headers (never Authorization or Cookie),
 * the body (max {@code ariseth.modules.gateway.max-body-bytes}, else 413) and a {@link UserContext} with the
 * caller's id, locale (X-Ariseth-Locale, pl|en, default pl), timezone (X-Ariseth-Timezone, any valid IANA
 * zone, default the JVM zone) and a fresh call token that lives only for this call plus a short grace.
 *
 * <p>Status mapping: unknown, failed or never-active module 404; STARTING/RESTARTING or gRPC UNAVAILABLE 503;
 * deadline 504; any other gRPC failure 502. The module's status, body and allowlisted headers are relayed.
 */
@RestController
public class ModuleGatewayController {

	public static final String LOCALE_HEADER = "X-Ariseth-Locale";
	public static final String TIMEZONE_HEADER = "X-Ariseth-Timezone";

	/** Request headers forwarded to the module (lower case). */
	static final Set<String> REQUEST_HEADERS = Set.of("content-type", "content-language", "accept", "accept-language",
			"if-none-match", "if-match", "if-modified-since", "if-unmodified-since");

	/** Response headers relayed to the browser (lower case). */
	static final Set<String> RESPONSE_HEADERS = Set.of("content-type", "content-disposition", "cache-control", "etag",
			"last-modified", "location");

	static final Set<String> LOCALES = Set.of("pl", "en");

	private final ModuleRegistry registry;
	private final CurrentUserService currentUserService;
	private final CallTokens callTokens;
	private final ModuleRuntimeProperties props;

	public ModuleGatewayController(ModuleRegistry registry, CurrentUserService currentUserService, CallTokens callTokens,
			ModuleRuntimeProperties props) {
		this.registry = registry;
		this.currentUserService = currentUserService;
		this.callTokens = callTokens;
		this.props = props;
	}

	@RequestMapping("/api/modules/{id}/**")
	public ResponseEntity<byte[]> forward(@PathVariable("id") String id, HttpServletRequest request) throws IOException {
		Optional<ModuleHandle> found = registry.find(id);
		if (found.isEmpty()) {
			throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Module not found");
		}
		ModuleHandle module = found.get();
		ModuleState state = module.state();
		if (state == ModuleState.FAILED) {
			throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Module not found");
		}
		ManagedChannel channel = module.channel();
		if (state != ModuleState.ACTIVE || channel == null) {
			throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Module temporarily unavailable");
		}

		User user = currentUserService.requireUser();
		byte[] body = readBody(request, props.getGateway().getMaxBodyBytes());
		String locale = locale(request.getHeader(LOCALE_HEADER));
		String timezone = timezone(request.getHeader(TIMEZONE_HEADER));

		Duration timeout = props.getGateway().getTimeout();
		Duration grace = props.getGateway().getCallTokenGrace();
		String callToken = callTokens.issue(new CallTokens.CallContext(id, user.getId(), locale, timezone),
				timeout.plus(grace));
		HandleRequest.Builder req = HandleRequest.newBuilder()
				.setMethod(request.getMethod().toUpperCase(Locale.ROOT))
				.setPath(subPath(request, id))
				.setQuery(request.getQueryString() == null ? "" : request.getQueryString())
				.setBody(ByteString.copyFrom(body))
				.setUser(UserContext.newBuilder()
						.setUserId(user.getId())
						.setLocale(locale)
						.setTimezone(timezone)
						.setCallToken(callToken));
		for (String name : Collections.list(request.getHeaderNames())) {
			if (REQUEST_HEADERS.contains(name.toLowerCase(Locale.ROOT))) {
				for (String value : Collections.list(request.getHeaders(name))) {
					req.addHeaders(Header.newBuilder().setName(name).setValue(value));
				}
			}
		}

		HandleResponse resp;
		try {
			resp = ModuleServiceGrpc.newBlockingStub(channel)
					.withDeadlineAfter(timeout.toMillis(), TimeUnit.MILLISECONDS)
					.handle(req.build());
		} catch (StatusRuntimeException e) {
			Status.Code code = e.getStatus().getCode();
			if (code == Status.Code.UNAVAILABLE || code == Status.Code.CANCELLED) {
				throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Module temporarily unavailable");
			}
			if (code == Status.Code.DEADLINE_EXCEEDED) {
				throw new ResponseStatusException(HttpStatus.GATEWAY_TIMEOUT, "Module did not answer in time");
			}
			throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Module call failed: " + code);
		} finally {
			callTokens.finish(callToken, grace);
		}

		int status = resp.getStatus();
		if (status < 100 || status > 599) {
			throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "Module returned invalid status " + status);
		}
		HttpHeaders headers = new HttpHeaders();
		for (Header h : resp.getHeadersList()) {
			if (RESPONSE_HEADERS.contains(h.getName().toLowerCase(Locale.ROOT))) {
				headers.add(h.getName(), h.getValue());
			}
		}
		return ResponseEntity.status(status).headers(headers).body(resp.getBody().toByteArray());
	}

	/** Raw sub-path after /api/modules/{id}, always starting with "/". */
	static String subPath(HttpServletRequest request, String id) {
		String uri = request.getRequestURI();
		String prefix = request.getContextPath() + "/api/modules/" + id;
		String sub = uri.length() > prefix.length() && uri.startsWith(prefix) ? uri.substring(prefix.length()) : "";
		return sub.isEmpty() ? "/" : sub;
	}

	static String locale(String header) {
		if (header == null) {
			return "pl";
		}
		String l = header.trim().toLowerCase(Locale.ROOT);
		return LOCALES.contains(l) ? l : "pl";
	}

	static String timezone(String header) {
		if (header != null && !header.isBlank()) {
			try {
				return ZoneId.of(header.trim()).getId();
			} catch (DateTimeException e) {
				// fall through to the default
			}
		}
		return ZoneId.systemDefault().getId();
	}

	private static byte[] readBody(HttpServletRequest request, int max) throws IOException {
		long declared = request.getContentLengthLong();
		if (declared > max) {
			throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE, "Request body too large");
		}
		try (InputStream in = request.getInputStream()) {
			byte[] body = in.readNBytes(max + 1);
			if (body.length > max) {
				throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE, "Request body too large");
			}
			return body;
		}
	}
}
