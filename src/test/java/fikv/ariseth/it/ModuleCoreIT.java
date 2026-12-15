package fikv.ariseth.it;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.concurrent.TimeUnit;
import java.util.function.Supplier;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;

import com.fasterxml.jackson.databind.JsonNode;
import com.google.protobuf.ByteString;

import fikv.ariseth.modules.core.CoreGrpcServer;
import fikv.ariseth.modules.manifest.Capabilities;
import fikv.ariseth.modules.proto.v1.CoreServiceGrpc;
import fikv.ariseth.modules.proto.v1.CreateTaskRequest;
import fikv.ariseth.modules.proto.v1.GetUserProfileRequest;
import fikv.ariseth.modules.proto.v1.HandleRequest;
import fikv.ariseth.modules.proto.v1.HandleResponse;
import fikv.ariseth.modules.proto.v1.ModuleServiceGrpc;
import fikv.ariseth.modules.proto.v1.TaskInfo;
import fikv.ariseth.modules.proto.v1.UserProfile;
import io.grpc.ManagedChannel;
import io.grpc.Metadata;
import io.grpc.Status;
import io.grpc.StatusRuntimeException;
import io.grpc.netty.shaded.io.grpc.netty.NettyChannelBuilder;
import io.grpc.stub.MetadataUtils;
import io.grpc.stub.StreamObserver;

/**
 * CoreService over real localhost gRPC, called by in-process fake modules while they serve a gateway Handle:
 * tasks.create creates a task visible in GET /api/v1/tasks, user.profile.read returns the caller's profile,
 * ungranted capabilities and foreign call tokens are PERMISSION_DENIED, bad module tokens UNAUTHENTICATED.
 */
class ModuleCoreIT extends ModuleBaseIT {

	@Autowired
	CoreGrpcServer coreServer;

	ManagedChannel core;

	@BeforeEach
	void connectCore() throws Exception {
		int port = coreServer.start();
		assertThat(port).isPositive();
		core = NettyChannelBuilder.forAddress("127.0.0.1", port).usePlaintext().build();
	}

	@AfterEach
	void closeCore() throws InterruptedException {
		core.shutdownNow();
		core.awaitTermination(5, TimeUnit.SECONDS);
	}

	private CoreServiceGrpc.CoreServiceBlockingStub coreAs(String moduleToken, String callToken) {
		Metadata md = new Metadata();
		if (moduleToken != null) {
			md.put(Metadata.Key.of("x-ariseth-module-token", Metadata.ASCII_STRING_MARSHALLER), moduleToken);
		}
		if (callToken != null) {
			md.put(Metadata.Key.of("x-ariseth-call-token", Metadata.ASCII_STRING_MARSHALLER), callToken);
		}
		return CoreServiceGrpc.newBlockingStub(core).withInterceptors(MetadataUtils.newAttachHeadersInterceptor(md))
				.withDeadlineAfter(10, TimeUnit.SECONDS);
	}

	/**
	 * A module backend that calls CoreService while handling a request: POST /tasks (body = title),
	 * GET /profile, POST /tasks-as-other (uses {@code otherToken} as module token). gRPC errors are answered as
	 * HTTP 299 with the status code name as body, so the test sees exactly what the module saw.
	 */
	final class CallingModule extends ModuleServiceGrpc.ModuleServiceImplBase {

		final Supplier<String> ownToken;
		final Supplier<String> otherToken;

		CallingModule(Supplier<String> ownToken, Supplier<String> otherToken) {
			this.ownToken = ownToken;
			this.otherToken = otherToken;
		}

		@Override
		public void handle(HandleRequest req, StreamObserver<HandleResponse> out) {
			String callToken = req.getUser().getCallToken();
			HandleResponse.Builder resp = HandleResponse.newBuilder().setStatus(200);
			try {
				switch (req.getPath()) {
					case "/tasks" -> {
						TaskInfo t = coreAs(ownToken.get(), callToken).createTask(CreateTaskRequest.newBuilder()
								.setTitle(req.getBody().toString(StandardCharsets.UTF_8))
								.setDueDate("2026-12-20")
								.setPriority("high")
								.build());
						resp.setStatus(201).setBody(ByteString.copyFromUtf8(
								"{\"id\":" + t.getId() + ",\"title\":\"" + t.getTitle() + "\",\"status\":\"" + t.getStatus()
										+ "\",\"dueDate\":\"" + t.getDueDate() + "\"}"));
					}
					case "/tasks-bad-date" -> coreAs(ownToken.get(), callToken)
							.createTask(CreateTaskRequest.newBuilder().setTitle("x").setDueDate("not-a-date").build());
					case "/tasks-as-other" -> coreAs(otherToken.get(), callToken)
							.createTask(CreateTaskRequest.newBuilder().setTitle("x").build());
					case "/tasks-no-call-token" -> coreAs(ownToken.get(), null)
							.createTask(CreateTaskRequest.newBuilder().setTitle("x").build());
					case "/profile" -> {
						UserProfile p = coreAs(ownToken.get(), callToken).getUserProfile(GetUserProfileRequest.getDefaultInstance());
						resp.setBody(ByteString.copyFromUtf8("{\"userId\":" + p.getUserId() + ",\"login\":\"" + p.getLogin()
								+ "\",\"email\":\"" + p.getEmail() + "\",\"createdAt\":\"" + p.getCreatedAt()
								+ "\",\"locale\":\"" + p.getLocale() + "\",\"timezone\":\"" + p.getTimezone() + "\",\"raw\":\""
								+ p.toString().replace("\n", " ").replace("\"", "'") + "\"}"));
					}
					default -> resp.setStatus(404);
				}
			} catch (StatusRuntimeException e) {
				resp.setStatus(299).setBody(ByteString.copyFromUtf8(e.getStatus().getCode().name()));
			}
			out.onNext(resp.build());
			out.onCompleted();
		}
	}

	private FakeModule[] modules() throws Exception {
		FakeModule[] m = new FakeModule[2];
		m[0] = fake("coremod", List.of(Capabilities.TASKS_CREATE, Capabilities.USER_PROFILE_READ),
				new CallingModule(() -> m[0].moduleToken(), () -> m[1].moduleToken()));
		m[1] = fake("limited", List.of(Capabilities.TASKS_CREATE),
				new CallingModule(() -> m[1].moduleToken(), () -> m[0].moduleToken()));
		return m;
	}

	@Test
	void createTaskInsideHandleIsVisibleInTheUsersTaskList() throws Exception {
		modules();
		TestUser u = registerAndLogin();
		TestUser other = registerAndLogin();

		JsonNode created = body(mvc.perform(post("/api/modules/coremod/tasks")
						.header(HttpHeaders.AUTHORIZATION, "Bearer " + u.token())
						.contentType(MediaType.TEXT_PLAIN).content("Created by module"))
				.andExpect(status().isCreated()).andReturn());
		assertThat(created.get("id").asLong()).isPositive();
		assertThat(created.get("status").asText()).isEqualTo("todo");
		assertThat(created.get("dueDate").asText()).isEqualTo("2026-12-20");

		JsonNode tasks = body(getAs(u, "/api/v1/tasks").andExpect(status().isOk()).andReturn());
		assertThat(tasks.findValuesAsText("title")).contains("Created by module");
		JsonNode mine = null;
		for (JsonNode t : tasks) {
			if (t.get("id").asLong() == created.get("id").asLong()) {
				mine = t;
			}
		}
		assertThat(mine).isNotNull();
		assertThat(mine.get("priority").asText()).isEqualTo("high");

		JsonNode othersTasks = body(getAs(other, "/api/v1/tasks").andExpect(status().isOk()).andReturn());
		assertThat(othersTasks.findValuesAsText("title")).doesNotContain("Created by module");
	}

	@Test
	void invalidInputIsInvalidArgument() throws Exception {
		modules();
		TestUser u = registerAndLogin();
		mvc.perform(post("/api/modules/coremod/tasks-bad-date").header(HttpHeaders.AUTHORIZATION, "Bearer " + u.token()))
				.andExpect(status().is(299)).andExpect(content().string("INVALID_ARGUMENT"));
		mvc.perform(post("/api/modules/coremod/tasks").header(HttpHeaders.AUTHORIZATION, "Bearer " + u.token())
						.contentType(MediaType.TEXT_PLAIN).content(""))
				.andExpect(status().is(299)).andExpect(content().string("INVALID_ARGUMENT"));
	}

	@Test
	void profileReadReturnsTheCallerWithLocaleAndTimezoneButNoPassword() throws Exception {
		modules();
		TestUser u = registerAndLogin();
		JsonNode p = body(mvc.perform(get("/api/modules/coremod/profile")
						.header(HttpHeaders.AUTHORIZATION, "Bearer " + u.token())
						.header("X-Ariseth-Locale", "en")
						.header("X-Ariseth-Timezone", "Europe/Warsaw"))
				.andExpect(status().isOk()).andReturn());
		assertThat(p.get("userId").asLong()).isEqualTo(u.id());
		assertThat(p.get("login").asText()).isEqualTo(u.login());
		assertThat(p.get("email").asText()).isEqualTo(u.login() + "@example.com");
		assertThat(p.get("createdAt").asText()).isNotBlank();
		assertThat(p.get("locale").asText()).isEqualTo("en");
		assertThat(p.get("timezone").asText()).isEqualTo("Europe/Warsaw");
		String stored = jdbc.queryForObject("select password from users where login = ?", String.class, u.login());
		assertThat(p.get("raw").asText()).doesNotContain(stored).doesNotContainIgnoringCase("password");
	}

	@Test
	void ungrantedCapabilityIsPermissionDenied() throws Exception {
		modules();
		TestUser u = registerAndLogin();
		mvc.perform(get("/api/modules/limited/profile").header(HttpHeaders.AUTHORIZATION, "Bearer " + u.token()))
				.andExpect(status().is(299)).andExpect(content().string("PERMISSION_DENIED"));
	}

	@Test
	void callTokenOfAnotherModuleIsPermissionDenied() throws Exception {
		modules();
		TestUser u = registerAndLogin();
		// coremod's call token presented with limited's module token
		mvc.perform(post("/api/modules/coremod/tasks-as-other").header(HttpHeaders.AUTHORIZATION, "Bearer " + u.token()))
				.andExpect(status().is(299)).andExpect(content().string("PERMISSION_DENIED"));
	}

	@Test
	void missingCallTokenIsUnauthenticated() throws Exception {
		modules();
		TestUser u = registerAndLogin();
		mvc.perform(post("/api/modules/coremod/tasks-no-call-token").header(HttpHeaders.AUTHORIZATION, "Bearer " + u.token()))
				.andExpect(status().is(299)).andExpect(content().string("UNAUTHENTICATED"));
	}

	@Test
	void badOrMissingModuleTokenIsRejected() throws Exception {
		FakeModule[] m = modules();
		assertThatThrownBy(() -> coreAs("bogus-token", "whatever").getUserProfile(GetUserProfileRequest.getDefaultInstance()))
				.isInstanceOfSatisfying(StatusRuntimeException.class,
						e -> assertThat(e.getStatus().getCode()).isEqualTo(Status.Code.UNAUTHENTICATED));
		assertThatThrownBy(() -> coreAs(null, null).createTask(CreateTaskRequest.newBuilder().setTitle("x").build()))
				.isInstanceOfSatisfying(StatusRuntimeException.class,
						e -> assertThat(e.getStatus().getCode()).isEqualTo(Status.Code.UNAUTHENTICATED));
		// a valid module token outside any Handle call has no live call token
		assertThatThrownBy(() -> coreAs(m[0].moduleToken(), "expired-or-made-up")
				.createTask(CreateTaskRequest.newBuilder().setTitle("x").build()))
				.isInstanceOfSatisfying(StatusRuntimeException.class,
						e -> assertThat(e.getStatus().getCode()).isEqualTo(Status.Code.UNAUTHENTICATED));
	}
}
