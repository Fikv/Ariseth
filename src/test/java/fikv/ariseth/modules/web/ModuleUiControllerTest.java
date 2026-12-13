package fikv.ariseth.modules.web;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.BDDMockito.given;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.io.IOException;
import java.net.URI;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.util.Date;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.security.core.userdetails.User;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import fikv.ariseth.configs.CorsConfig;
import fikv.ariseth.configs.WebSecurityConfig;
import fikv.ariseth.configs.filters.JwtFilter;
import fikv.ariseth.modules.discovery.DiscoveredModule;
import fikv.ariseth.modules.manifest.Capabilities;
import fikv.ariseth.modules.runtime.ModuleHandle;
import fikv.ariseth.modules.runtime.ModuleRegistry;
import fikv.ariseth.modules.runtime.ModuleState;
import fikv.ariseth.modules.runtime.TestModules;
import fikv.ariseth.services.JWTService;
import fikv.ariseth.services.ModuleTicketService;
import fikv.ariseth.services.UserServiceImpl;

/**
 * MockMvc over the real security chain (WebSecurityConfig, JwtFilter, CORS) for GET /api/modules and
 * /modules/{id}/ui/t/{ticket}/**: allowed files, content types, caching, CORS on success and errors,
 * missing/invalid/expired/foreign tickets, unknown/inactive/unlicensed modules and path traversal.
 */
@WebMvcTest(controllers = { ModuleUiController.class, ModulesController.class },
		properties = "ariseth.jwt.secret=dGVzdC1qd3Qtc2VjcmV0LXRlc3Qtand0LXNlY3JldC0xMjM0NTY3ODkw")
@Import({ WebSecurityConfig.class, CorsConfig.class, JwtFilter.class, JWTService.class, ModuleTicketService.class,
		ModuleRegistry.class })
class ModuleUiControllerTest {

	static final String ORIGIN = "http://localhost:4200";

	@Autowired
	MockMvc mvc;
	@Autowired
	ModuleRegistry registry;
	@Autowired
	ModuleTicketService tickets;
	@Autowired
	JWTService jwt;

	@MockitoBean
	UserServiceImpl userService;

	@TempDir
	Path tmp;

	Path pkg;

	@BeforeEach
	void setUp() throws IOException {
		pkg = tmp.resolve("hello");
		Path ui = Files.createDirectories(pkg.resolve("ui"));
		Files.writeString(ui.resolve("remoteEntry.json"), "{\"name\":\"hello\"}");
		Files.writeString(ui.resolve("chunk-ABC.js"), "export const a = 1;");
		Files.writeString(ui.resolve("main.mjs"), "export {};");
		Files.writeString(ui.resolve("styles.css"), "body{}");
		Files.writeString(ui.resolve("chunk-ABC.js.map"), "{}");
		Files.write(ui.resolve("logo.png"), new byte[] { (byte) 0x89, 'P', 'N', 'G' });
		Files.createDirectories(ui.resolve("sub/dir"));
		Files.writeString(ui.resolve("sub/deep.js"), "export const d = 1;");
		Files.writeString(pkg.resolve("secret.txt"), "TOP SECRET");
		try {
			Files.createSymbolicLink(ui.resolve("link.txt"), pkg.resolve("secret.txt"));
		} catch (UnsupportedOperationException | IOException ignored) {
			// file system without symlinks: the symlink case is skipped below
		}

		registry.register(TestModules.module("hello", pkg, pkg.resolve("server/app.jar"),
				List.of(Capabilities.TASKS_CREATE), Map.of())).activate(null, "tok-hello");
		registry.register(TestModules.module("sleepy", pkg, pkg.resolve("server/app.jar"), List.of(), Map.of()))
				.setState(ModuleState.STARTING);
		DiscoveredModule ok = TestModules.module("lapsed", pkg, pkg.resolve("server/app.jar"), List.of(), Map.of());
		registry.register(new DiscoveredModule(ok.manifest(), ok.packageDir(), ok.jar(), ok.uiDir(),
				TestModules.license("lapsed", Instant.now().minusSeconds(60)))).activate(null, "tok-lapsed");

		given(userService.loadUserByUsername(anyString())).willAnswer(inv ->
				User.withUsername(inv.getArgument(0)).password("x").authorities(List.of()).build());
	}

	@AfterEach
	void tearDown() {
		registry.remove("hello");
		registry.remove("sleepy");
		registry.remove("lapsed");
	}

	// ------------------------------------------------------------------ helpers

	private String ticket(String id) {
		return tickets.issue("alice", id, null);
	}

	private static MockHttpServletRequestBuilder ui(String rawPath) {
		return get(URI.create(rawPath)).header(HttpHeaders.ORIGIN, ORIGIN);
	}

	private String url(String id, String ticket, String file) {
		return "/modules/" + id + "/ui/t/" + ticket + "/" + file;
	}

	/** 400 or 404; a firewall rejection that escapes MockMvc counts as rejected (it is a 400 in Tomcat). */
	private void assertRejectedPath(String rawPath) {
		int status;
		try {
			MvcResult r = mvc.perform(ui(rawPath)).andReturn();
			status = r.getResponse().getStatus();
			assertThat(r.getResponse().getContentAsString()).doesNotContain("TOP SECRET");
		} catch (Exception e) {
			assertThat(e).hasStackTraceContaining("RequestRejectedException");
			return;
		}
		assertThat(status).as(rawPath).isIn(400, 404);
	}

	// ------------------------------------------------------------------ allowed

	@Test
	void remoteEntryIsServedWithJsonTypeNoCacheAndCors() throws Exception {
		mvc.perform(ui(url("hello", ticket("hello"), "remoteEntry.json")))
				.andExpect(status().isOk())
				.andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_JSON))
				.andExpect(content().string("{\"name\":\"hello\"}"))
				.andExpect(header().string(HttpHeaders.CACHE_CONTROL, "private, no-cache"))
				.andExpect(header().string("Referrer-Policy", "no-referrer"))
				.andExpect(header().string(HttpHeaders.ACCESS_CONTROL_ALLOW_ORIGIN, ORIGIN));
	}

	@Test
	void chunksGetTheirContentTypes() throws Exception {
		String t = ticket("hello");
		mvc.perform(ui(url("hello", t, "chunk-ABC.js"))).andExpect(status().isOk())
				.andExpect(content().contentTypeCompatibleWith("text/javascript"));
		mvc.perform(ui(url("hello", t, "main.mjs"))).andExpect(status().isOk())
				.andExpect(content().contentTypeCompatibleWith("text/javascript"));
		mvc.perform(ui(url("hello", t, "styles.css"))).andExpect(status().isOk())
				.andExpect(content().contentTypeCompatibleWith("text/css"));
		mvc.perform(ui(url("hello", t, "chunk-ABC.js.map"))).andExpect(status().isOk())
				.andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_JSON));
		mvc.perform(ui(url("hello", t, "logo.png"))).andExpect(status().isOk())
				.andExpect(content().contentTypeCompatibleWith(MediaType.IMAGE_PNG));
		mvc.perform(ui(url("hello", t, "sub/deep.js"))).andExpect(status().isOk())
				.andExpect(content().string("export const d = 1;"));
	}

	@Test
	void etagRevalidationGives304() throws Exception {
		String u = url("hello", ticket("hello"), "remoteEntry.json");
		String etag = mvc.perform(ui(u)).andReturn().getResponse().getHeader(HttpHeaders.ETAG);
		assertThat(etag).isNotBlank();
		mvc.perform(ui(u).header(HttpHeaders.IF_NONE_MATCH, etag)).andExpect(status().isNotModified());
	}

	@Test
	void strayOrGarbageBearerDoesNotBreakUiLoading() throws Exception {
		mvc.perform(ui(url("hello", ticket("hello"), "remoteEntry.json")).header(HttpHeaders.AUTHORIZATION, "Bearer garbage"))
				.andExpect(status().isOk());
	}

	// ------------------------------------------------------------------ ticket rejected

	@Test
	void missingTicketIs401WithCors() throws Exception {
		mvc.perform(ui("/modules/hello/ui/remoteEntry.json"))
				.andExpect(status().isUnauthorized())
				.andExpect(header().string(HttpHeaders.ACCESS_CONTROL_ALLOW_ORIGIN, ORIGIN));
		mvc.perform(ui("/modules/hello/ui/t/")).andExpect(status().isUnauthorized());
	}

	@Test
	void invalidTicketsAre401Or403() throws Exception {
		mvc.perform(ui(url("hello", "garbage", "remoteEntry.json")))
				.andExpect(status().isUnauthorized())
				.andExpect(header().string(HttpHeaders.ACCESS_CONTROL_ALLOW_ORIGIN, ORIGIN));
		String expired = jwt.generateModuleTicket("alice", "hello", new Date(System.currentTimeMillis() - 60_000));
		mvc.perform(ui(url("hello", expired, "remoteEntry.json"))).andExpect(status().isUnauthorized());
		String forged = new JWTService("b3RoZXItc2VjcmV0LW90aGVyLXNlY3JldC1vdGhlci1zZWNyZXQtMTIzNA==")
				.generateModuleTicket("alice", "hello", new Date(System.currentTimeMillis() + 60_000));
		mvc.perform(ui(url("hello", forged, "remoteEntry.json"))).andExpect(status().isUnauthorized());
		// genuine ticket for another module
		mvc.perform(ui(url("hello", ticket("other"), "remoteEntry.json")))
				.andExpect(status().isForbidden())
				.andExpect(header().string(HttpHeaders.ACCESS_CONTROL_ALLOW_ORIGIN, ORIGIN));
		// a session JWT is not a ticket
		mvc.perform(ui(url("hello", jwt.generateToken("alice"), "remoteEntry.json"))).andExpect(status().isForbidden());
	}

	@Test
	void ticketIsNeverAcceptedOnApi() throws Exception {
		mvc.perform(get("/api/modules").header(HttpHeaders.AUTHORIZATION, "Bearer " + ticket("hello")))
				.andExpect(status().isUnauthorized());
	}

	// ------------------------------------------------------------------ module rejected

	@Test
	void unknownInactiveOrUnlicensedModuleIs404() throws Exception {
		mvc.perform(ui(url("nope", ticket("nope"), "remoteEntry.json")))
				.andExpect(status().isNotFound())
				.andExpect(header().string(HttpHeaders.ACCESS_CONTROL_ALLOW_ORIGIN, ORIGIN));
		mvc.perform(ui(url("sleepy", ticket("sleepy"), "remoteEntry.json"))).andExpect(status().isNotFound());
		mvc.perform(ui(url("lapsed", ticket("lapsed"), "remoteEntry.json"))).andExpect(status().isNotFound());
	}

	// ------------------------------------------------------------------ paths rejected

	@Test
	void missingFileOrDirectoryIs404() throws Exception {
		String t = ticket("hello");
		mvc.perform(ui(url("hello", t, "nope.js"))).andExpect(status().isNotFound());
		mvc.perform(ui(url("hello", t, "sub/dir"))).andExpect(status().isNotFound());
	}

	@Test
	void pathTraversalIsRejected() {
		String t = ticket("hello");
		assertRejectedPath(url("hello", t, "../secret.txt"));
		assertRejectedPath(url("hello", t, "sub/../../secret.txt"));
		assertRejectedPath(url("hello", t, "%2e%2e/secret.txt"));
		assertRejectedPath(url("hello", t, "%2E%2E/secret.txt"));
		assertRejectedPath(url("hello", t, "sub/%2e%2e/%2e%2e/secret.txt"));
		assertRejectedPath(url("hello", t, "..%2fsecret.txt"));
		assertRejectedPath(url("hello", t, "..%5csecret.txt"));
		assertRejectedPath(url("hello", t, "/etc/passwd"));
		assertRejectedPath(url("hello", t, "./remoteEntry.json/../../secret.txt"));
	}

	@Test
	void symlinkEscapingUiIs404() throws Exception {
		if (!Files.isSymbolicLink(pkg.resolve("ui/link.txt"))) {
			return;
		}
		MvcResult r = mvc.perform(ui(url("hello", ticket("hello"), "link.txt"))).andReturn();
		assertThat(r.getResponse().getStatus()).isEqualTo(404);
		assertThat(r.getResponse().getContentAsString()).doesNotContain("TOP SECRET");
	}

	@Test
	void resolveRejectsBadSegmentsDirectly() {
		Path ui = pkg.resolve("ui");
		org.junit.jupiter.api.Assertions.assertThrows(ModuleUiController.BadPathException.class,
				() -> ModuleUiController.resolve(ui, "../secret.txt"));
		org.junit.jupiter.api.Assertions.assertThrows(ModuleUiController.BadPathException.class,
				() -> ModuleUiController.resolve(ui, "a//b"));
		assertThat(ModuleUiController.resolve(ui, "remoteEntry.json")).isNotNull();
		assertThat(ModuleUiController.resolve(ui, "missing.js")).isNull();
	}

	// ------------------------------------------------------------------ GET /api/modules

	@Test
	void listRequiresAuthentication() throws Exception {
		mvc.perform(get("/api/modules")).andExpect(status().isUnauthorized());
	}

	@Test
	void listReturnsActiveLicensedModulesInContractShape() throws Exception {
		String token = jwt.generateToken("alice");
		MvcResult r = mvc.perform(get("/api/modules").header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.length()").value(1))
				.andExpect(jsonPath("$[0].id").value("hello"))
				.andExpect(jsonPath("$[0].version").value("1.0.0"))
				.andExpect(jsonPath("$[0].name.pl").value("Moduł hello"))
				.andExpect(jsonPath("$[0].name.en").value("Module hello"))
				.andExpect(jsonPath("$[0].nav[0].type").value("link"))
				.andExpect(jsonPath("$[0].nav[0].key").value("main"))
				.andExpect(jsonPath("$[0].nav[0].label.en").value("Main"))
				.andExpect(jsonPath("$[0].nav[0].icon").value("box"))
				.andExpect(jsonPath("$[0].nav[0].route").value("/m/hello"))
				.andExpect(jsonPath("$[0].nav[0].badge").value("count"))
				.andExpect(jsonPath("$[0].nav[0].children").doesNotExist())
				.andExpect(jsonPath("$[0].nav[1].type").value("group"))
				.andExpect(jsonPath("$[0].nav[1].route").doesNotExist())
				.andExpect(jsonPath("$[0].nav[1].children[0].route").value("/m/hello/sub"))
				.andExpect(jsonPath("$[0].nav[1].children[0].badge").doesNotExist())
				.andExpect(jsonPath("$[0].slots[0].type").value("page"))
				.andExpect(jsonPath("$[0].slots[0].exposed").value("./Page"))
				.andExpect(jsonPath("$[0].slots[1].type").value("dashboard-card"))
				.andReturn();
		String remoteEntry = com.jayway.jsonpath.JsonPath.read(r.getResponse().getContentAsString(), "$[0].remoteEntry");
		assertThat(remoteEntry).startsWith("/modules/hello/ui/t/").endsWith("/remoteEntry.json");

		// the URL works as-is, and its ticket expires no later than the session token
		mvc.perform(ui(remoteEntry)).andExpect(status().isOk());
		String ticket = remoteEntry.substring("/modules/hello/ui/t/".length(), remoteEntry.length() - "/remoteEntry.json".length());
		assertThat(jwt.extractExpirationDate(ticket)).isBeforeOrEqualTo(jwt.extractExpirationDate(token));
		assertThat(jwt.parseVerifiedClaims(ticket).get("purpose")).isEqualTo("module_ui");
		assertThat(jwt.parseVerifiedClaims(ticket).get("mod")).isEqualTo("hello");
		assertThat(jwt.parseVerifiedClaims(ticket).getSubject()).isEqualTo("alice");
	}

	@Test
	void listIsEmptyWithoutActiveModules() throws Exception {
		registry.find("hello").ifPresent(h -> h.setState(ModuleState.RESTARTING));
		mvc.perform(get("/api/modules").header(HttpHeaders.AUTHORIZATION, "Bearer " + jwt.generateToken("alice")))
				.andExpect(status().isOk())
				.andExpect(content().json("[]"));
	}

	@Test
	void handleActivateHelperIsServable() {
		ModuleHandle h = registry.find("hello").orElseThrow();
		assertThat(h.isServable(Instant.now())).isTrue();
		assertThat(registry.find("lapsed").orElseThrow().isServable(Instant.now())).isFalse();
	}
}
