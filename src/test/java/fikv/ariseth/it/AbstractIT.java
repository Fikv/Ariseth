package fikv.ariseth.it;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import java.util.Map;
import java.util.UUID;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Testcontainers;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import java.time.LocalDateTime;
import java.util.concurrent.atomic.AtomicInteger;

import org.mockito.Mockito;

import fikv.ariseth.entities.DropboxConnection;
import fikv.ariseth.repositories.DropboxConnectionRepository;
import fikv.ariseth.repositories.UserRepository;
import fikv.ariseth.services.DropboxApiClient;

/**
 * Base for integration tests: full Spring context on ONE shared postgres:16-alpine container
 * (started lazily, stopped by Ryuk at JVM exit), real Liquibase migrations, MockMvc.
 * Dropbox HTTP client is mocked, so there is no network access.
 * Skipped when Docker is not available.
 */
@Testcontainers(disabledWithoutDocker = true)
@SpringBootTest(properties = {
		"spring.liquibase.enabled=true",
		"ariseth.registration.enabled=true"
})
@AutoConfigureMockMvc
public abstract class AbstractIT {

	private static PostgreSQLContainer<?> postgres;

	private static synchronized PostgreSQLContainer<?> postgres() {
		if (postgres == null) {
			postgres = new PostgreSQLContainer<>("postgres:16-alpine");
			postgres.start();
		}
		return postgres;
	}

	@DynamicPropertySource
	static void properties(DynamicPropertyRegistry r) {
		r.add("spring.datasource.url", () -> postgres().getJdbcUrl());
		r.add("spring.datasource.username", () -> postgres().getUsername());
		r.add("spring.datasource.password", () -> postgres().getPassword());
		r.add("security.bcrypt.strength", () -> "4");
		r.add("security.bcrypt.version", () -> "2a");
		r.add("ariseth.jwt.secret", () -> "dGVzdC1qd3Qtc2VjcmV0LXRlc3Qtand0LXNlY3JldC0xMjM0NTY3ODkw");
	}

	@Autowired protected MockMvc mvc;
	@Autowired protected ObjectMapper json;
	@Autowired protected org.springframework.jdbc.core.JdbcTemplate jdbc;

	/** no network: every Dropbox HTTP call goes through this client */
	@MockitoBean protected DropboxApiClient dropboxApi;

	@Autowired protected DropboxConnectionRepository connections;
	@Autowired protected UserRepository users;

	private final AtomicInteger revCounter = new AtomicInteger();

	/**
	 * Gives the user a "connected" Dropbox vault with write access (fresh token, so no refresh call)
	 * and makes the mocked upload succeed: it echoes the path with a new rev.
	 */
	protected void connectVault(TestUser u, String rootPath) {
		DropboxConnection c = new DropboxConnection();
		c.setUser(users.findById(u.id()).orElseThrow());
		c.setAccessToken("test-access-token");
		c.setRefreshToken("test-refresh-token");
		c.setExpiresAt(LocalDateTime.now().plusHours(4));
		c.setRootPath(rootPath);
		c.setGrantedScope("files.metadata.read files.content.read files.content.write");
		connections.save(c);
		Mockito.when(dropboxApi.upload(Mockito.anyString(), Mockito.anyString(), Mockito.any(), Mockito.any()))
				.thenAnswer(inv -> new DropboxApiClient.UploadResult(inv.getArgument(1),
						"rev" + revCounter.incrementAndGet(), "2026-01-01T10:00:00Z"));
	}

	/** a registered user with a valid JWT */
	public record TestUser(Long id, String login, String password, String token) {}

	protected static final String PASSWORD = "Passw0rd!x";

	protected String unique(String prefix) {
		return prefix + "-" + UUID.randomUUID().toString().substring(0, 8);
	}

	protected TestUser registerAndLogin() throws Exception {
		String login = unique("user");
		JsonNode created = body(register(login, PASSWORD, login + "@example.com").andReturn());
		String token = body(login(login, PASSWORD).andReturn()).get("token").asText();
		return new TestUser(created.get("id").asLong(), login, PASSWORD, token);
	}

	protected ResultActions register(String login, String password, String email) throws Exception {
		return mvc.perform(post("/api/v1/users/register").contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of("login", login, "password", password, "email", email))));
	}

	protected ResultActions login(String login, String password) throws Exception {
		return mvc.perform(post("/api/v1/users/login").contentType(MediaType.APPLICATION_JSON)
				.content(json.writeValueAsString(Map.of("login", login, "password", password))));
	}

	protected JsonNode body(org.springframework.test.web.servlet.MvcResult r) throws Exception {
		String s = r.getResponse().getContentAsString();
		return s.isEmpty() ? json.nullNode() : json.readTree(s);
	}

	// --- authenticated request helpers (return ResultActions so tests can chain andExpect) ---

	protected ResultActions getAs(TestUser u, String url) throws Exception {
		return mvc.perform(auth(get(url), u));
	}

	protected ResultActions postAs(TestUser u, String url, Object payload) throws Exception {
		return mvc.perform(auth(post(url), u).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(payload)));
	}

	protected ResultActions putAs(TestUser u, String url, Object payload) throws Exception {
		return mvc.perform(auth(put(url), u).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(payload)));
	}

	protected ResultActions deleteAs(TestUser u, String url) throws Exception {
		return mvc.perform(auth(delete(url), u));
	}

	private static MockHttpServletRequestBuilder auth(MockHttpServletRequestBuilder b, TestUser u) {
		return b.header("Authorization", "Bearer " + u.token());
	}

	/** POST and return the created resource id */
	protected long create(TestUser u, String url, Object payload) throws Exception {
		return body(postAs(u, url, payload).andReturn()).get("id").asLong();
	}
}
