package fikv.ariseth.it;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.time.ZoneId;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.atomic.AtomicReference;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;

import com.google.protobuf.ByteString;

import fikv.ariseth.modules.proto.v1.HandleRequest;
import fikv.ariseth.modules.proto.v1.HandleResponse;
import fikv.ariseth.modules.proto.v1.Header;
import fikv.ariseth.modules.proto.v1.ModuleServiceGrpc;
import fikv.ariseth.modules.runtime.ModuleState;
import fikv.ariseth.services.ModuleTicketService;
import io.grpc.stub.StreamObserver;

/**
 * Gateway /api/modules/{id}/** against an in-process fake ModuleService: full round-trip, header allowlists,
 * the JWT never reaching the module, user context, and the 401/404/413/503/504 cases.
 */
class ModuleGatewayIT extends ModuleBaseIT {

	@Autowired
	ModuleTicketService tickets;

	/** Records the last request and answers with a fixed response, or sleeps for /slow. */
	static final class Recorder extends ModuleServiceGrpc.ModuleServiceImplBase {

		final AtomicReference<HandleRequest> last = new AtomicReference<>();

		@Override
		public void handle(HandleRequest request, StreamObserver<HandleResponse> out) {
			last.set(request);
			if (request.getPath().equals("/slow")) {
				try {
					Thread.sleep(4000);
				} catch (InterruptedException ignored) {
					Thread.currentThread().interrupt();
				}
			}
			out.onNext(HandleResponse.newBuilder()
					.setStatus(201)
					.addHeaders(h("Content-Type", "application/json"))
					.addHeaders(h("ETag", "\"v1\""))
					.addHeaders(h("Location", "/api/modules/echo/items/43"))
					.addHeaders(h("Cache-Control", "no-store"))
					.addHeaders(h("Set-Cookie", "session=evil"))
					.addHeaders(h("X-Internal", "secret"))
					.setBody(ByteString.copyFromUtf8("{\"ok\":true}"))
					.build());
			out.onCompleted();
		}

		private static Header h(String n, String v) {
			return Header.newBuilder().setName(n).setValue(v).build();
		}
	}

	@Test
	void fullRoundTripRelaysStatusHeadersAndBodyAndNeverForwardsTheJwt() throws Exception {
		Recorder rec = new Recorder();
		fake("echo", List.of(), rec);
		TestUser u = registerAndLogin();

		mvc.perform(post(URI.create("/api/modules/echo/items/42?x=1&y=two%20words"))
						.header(HttpHeaders.AUTHORIZATION, "Bearer " + u.token())
						.header(HttpHeaders.COOKIE, "JSESSIONID=abc")
						.header(HttpHeaders.ACCEPT, "application/json")
						.header("X-Custom", "nope")
						.header("X-Ariseth-Locale", "en")
						.header("X-Ariseth-Timezone", "Europe/Warsaw")
						.contentType(MediaType.APPLICATION_JSON)
						.content("{\"name\":\"zażółć\"}".getBytes(StandardCharsets.UTF_8)))
				.andExpect(status().isCreated())
				.andExpect(content().string("{\"ok\":true}"))
				.andExpect(header().string(HttpHeaders.CONTENT_TYPE, "application/json"))
				.andExpect(header().string(HttpHeaders.ETAG, "\"v1\""))
				.andExpect(header().string(HttpHeaders.LOCATION, "/api/modules/echo/items/43"))
				.andExpect(header().string(HttpHeaders.CACHE_CONTROL, "no-store"))
				.andExpect(header().doesNotExist(HttpHeaders.SET_COOKIE))
				.andExpect(header().doesNotExist("X-Internal"));

		HandleRequest r = rec.last.get();
		assertThat(r.getMethod()).isEqualTo("POST");
		assertThat(r.getPath()).isEqualTo("/items/42");
		assertThat(r.getQuery()).isEqualTo("x=1&y=two%20words");
		assertThat(r.getBody().toString(StandardCharsets.UTF_8)).isEqualTo("{\"name\":\"zażółć\"}");
		List<String> names = r.getHeadersList().stream().map(h -> h.getName().toLowerCase(Locale.ROOT)).toList();
		assertThat(names).contains("content-type", "accept")
				.doesNotContain("authorization", "cookie", "x-custom", "x-ariseth-locale", "x-ariseth-timezone");
		assertThat(r.toString()).doesNotContain(u.token()).doesNotContain("Bearer");
		assertThat(r.getUser().getUserId()).isEqualTo(u.id());
		assertThat(r.getUser().getLocale()).isEqualTo("en");
		assertThat(r.getUser().getTimezone()).isEqualTo("Europe/Warsaw");
		assertThat(r.getUser().getCallToken()).isNotBlank().isNotEqualTo(u.token());
	}

	@Test
	void moduleRootAndContextDefaults() throws Exception {
		Recorder rec = new Recorder();
		fake("echo", List.of(), rec);
		TestUser u = registerAndLogin();

		mvc.perform(get("/api/modules/echo").header(HttpHeaders.AUTHORIZATION, "Bearer " + u.token())
						.header("X-Ariseth-Locale", "de")
						.header("X-Ariseth-Timezone", "Mars/Olympus_Mons"))
				.andExpect(status().isCreated());
		HandleRequest r = rec.last.get();
		assertThat(r.getMethod()).isEqualTo("GET");
		assertThat(r.getPath()).isEqualTo("/");
		assertThat(r.getQuery()).isEmpty();
		assertThat(r.getUser().getLocale()).isEqualTo("pl");
		assertThat(r.getUser().getTimezone()).isEqualTo(ZoneId.systemDefault().getId());

		mvc.perform(put("/api/modules/echo/a/b/").header(HttpHeaders.AUTHORIZATION, "Bearer " + u.token()))
				.andExpect(status().isCreated());
		assertThat(rec.last.get().getMethod()).isEqualTo("PUT");
		assertThat(rec.last.get().getPath()).isEqualTo("/a/b/");
	}

	@Test
	void callTokenIsRevokedShortlyAfterTheCall() throws Exception {
		Recorder rec = new Recorder();
		fake("echo", List.of(), rec);
		TestUser u = registerAndLogin();
		mvc.perform(get("/api/modules/echo/x").header(HttpHeaders.AUTHORIZATION, "Bearer " + u.token()))
				.andExpect(status().isCreated());
		String callToken = rec.last.get().getUser().getCallToken();
		Thread.sleep(800);
		assertThat(callTokens.resolve(callToken)).isEmpty();
	}

	@Test
	void unauthenticatedIs401AndModuleIsNotCalled() throws Exception {
		Recorder rec = new Recorder();
		fake("echo", List.of(), rec);
		mvc.perform(get("/api/modules/echo/items")).andExpect(status().isUnauthorized());
		mvc.perform(get("/api/modules/echo/items").header(HttpHeaders.AUTHORIZATION, "Bearer nonsense"))
				.andExpect(status().isUnauthorized());
		// a module UI ticket is not an API credential
		mvc.perform(get("/api/modules/echo/items")
						.header(HttpHeaders.AUTHORIZATION, "Bearer " + tickets.issue("someone", "echo", null)))
				.andExpect(status().isUnauthorized());
		assertThat(rec.last.get()).isNull();
	}

	@Test
	void unknownModuleIs404() throws Exception {
		TestUser u = registerAndLogin();
		mvc.perform(get("/api/modules/does-not-exist/x").header(HttpHeaders.AUTHORIZATION, "Bearer " + u.token()))
				.andExpect(status().isNotFound());
	}

	@Test
	void failedModuleIs404AndStartingOrRestartingIs503() throws Exception {
		FakeModule f = fake("echo", List.of(), new Recorder());
		TestUser u = registerAndLogin();
		f.handle().setState(ModuleState.STARTING);
		mvc.perform(get("/api/modules/echo/x").header(HttpHeaders.AUTHORIZATION, "Bearer " + u.token()))
				.andExpect(status().isServiceUnavailable());
		f.handle().setState(ModuleState.RESTARTING);
		mvc.perform(get("/api/modules/echo/x").header(HttpHeaders.AUTHORIZATION, "Bearer " + u.token()))
				.andExpect(status().isServiceUnavailable());
		f.handle().setState(ModuleState.FAILED);
		mvc.perform(get("/api/modules/echo/x").header(HttpHeaders.AUTHORIZATION, "Bearer " + u.token()))
				.andExpect(status().isNotFound());
	}

	@Test
	void unreachableModuleIs503() throws Exception {
		FakeModule f = fake("echo", List.of(), new Recorder());
		TestUser u = registerAndLogin();
		f.server().shutdownNow();
		f.server().awaitTermination();
		mvc.perform(get("/api/modules/echo/x").header(HttpHeaders.AUTHORIZATION, "Bearer " + u.token()))
				.andExpect(status().isServiceUnavailable());
	}

	@Test
	void slowModuleIs504() throws Exception {
		fake("echo", List.of(), new Recorder());
		TestUser u = registerAndLogin();
		mvc.perform(get("/api/modules/echo/slow").header(HttpHeaders.AUTHORIZATION, "Bearer " + u.token()))
				.andExpect(status().isGatewayTimeout());
	}

	@Test
	void oversizedBodyIs413() throws Exception {
		Recorder rec = new Recorder();
		fake("echo", List.of(), rec);
		TestUser u = registerAndLogin();
		byte[] big = new byte[10 * 1024 * 1024 + 1];
		mvc.perform(post("/api/modules/echo/upload").header(HttpHeaders.AUTHORIZATION, "Bearer " + u.token())
						.contentType(MediaType.APPLICATION_OCTET_STREAM).content(big))
				.andExpect(status().isPayloadTooLarge());
		assertThat(rec.last.get()).isNull();
	}

	@Test
	void modulesListShowsActiveFakeOnly() throws Exception {
		FakeModule f = fake("echo", List.of(), new Recorder());
		TestUser u = registerAndLogin();
		getAs(u, "/api/modules").andExpect(status().isOk())
				.andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath("$[0].id").value("echo"));
		f.handle().setState(ModuleState.RESTARTING);
		getAs(u, "/api/modules").andExpect(status().isOk()).andExpect(content().json("[]"));
	}
}
