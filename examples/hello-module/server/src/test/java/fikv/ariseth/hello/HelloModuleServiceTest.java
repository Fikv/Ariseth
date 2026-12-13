package fikv.ariseth.hello;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.Iterator;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import fikv.ariseth.modules.proto.v1.CoreServiceGrpc;
import fikv.ariseth.modules.proto.v1.CreateTaskRequest;
import fikv.ariseth.modules.proto.v1.DescribeRequest;
import fikv.ariseth.modules.proto.v1.GetUserProfileRequest;
import fikv.ariseth.modules.proto.v1.HandleRequest;
import fikv.ariseth.modules.proto.v1.HandleResponse;
import fikv.ariseth.modules.proto.v1.HealthRequest;
import fikv.ariseth.modules.proto.v1.HealthResponse;
import fikv.ariseth.modules.proto.v1.ModuleEvent;
import fikv.ariseth.modules.proto.v1.ModuleServiceGrpc;
import fikv.ariseth.modules.proto.v1.SubscribeRequest;
import fikv.ariseth.modules.proto.v1.TaskInfo;
import fikv.ariseth.modules.proto.v1.UserContext;
import fikv.ariseth.modules.proto.v1.UserProfile;
import io.grpc.ManagedChannel;
import io.grpc.Metadata;
import io.grpc.Server;
import io.grpc.ServerCall;
import io.grpc.ServerCallHandler;
import io.grpc.ServerInterceptor;
import io.grpc.ServerInterceptors;
import io.grpc.Status;
import io.grpc.inprocess.InProcessChannelBuilder;
import io.grpc.inprocess.InProcessServerBuilder;
import io.grpc.stub.StreamObserver;

/** Runs HelloModuleService against an in-process fake CoreService. */
class HelloModuleServiceTest {

	private static final ObjectMapper JSON = new ObjectMapper();

	private final AtomicReference<String> seenModuleToken = new AtomicReference<>();
	private final AtomicReference<String> seenCallToken = new AtomicReference<>();
	private final AtomicReference<String> seenTitle = new AtomicReference<>();
	private final AtomicBoolean denyProfile = new AtomicBoolean();

	private Server coreServer;
	private Server modServer;
	private ManagedChannel coreChannel;
	private ManagedChannel modChannel;

	@BeforeEach
	void start() throws Exception {
		String coreName = InProcessServerBuilder.generateName();
		coreServer = InProcessServerBuilder.forName(coreName)
				.directExecutor()
				.addService(ServerInterceptors.intercept(new FakeCore(), new TokenCapture()))
				.build()
				.start();
		coreChannel = InProcessChannelBuilder.forName(coreName).directExecutor().build();
	}

	@AfterEach
	void stop() {
		for (ManagedChannel c : new ManagedChannel[] { modChannel, coreChannel }) {
			if (c != null) {
				c.shutdownNow();
			}
		}
		for (Server s : new Server[] { modServer, coreServer }) {
			if (s != null) {
				s.shutdownNow();
			}
		}
	}

	private ModuleServiceGrpc.ModuleServiceBlockingStub module(CoreClient core) throws Exception {
		String modName = InProcessServerBuilder.generateName();
		modServer = InProcessServerBuilder.forName(modName)
				.directExecutor()
				.addService(new HelloModuleService("hello", "1.0.0", core))
				.build()
				.start();
		modChannel = InProcessChannelBuilder.forName(modName).directExecutor().build();
		return ModuleServiceGrpc.newBlockingStub(modChannel);
	}

	private ModuleServiceGrpc.ModuleServiceBlockingStub module() throws Exception {
		return module(CoreClient.of(coreChannel, "module-secret"));
	}

	@Test
	void healthIsServing() throws Exception {
		assertEquals(HealthResponse.ServingStatus.SERVING,
				module().health(HealthRequest.getDefaultInstance()).getStatus());
	}

	@Test
	void describeMatchesManifest() throws Exception {
		var d = module().describe(DescribeRequest.getDefaultInstance());
		assertEquals("hello", d.getId());
		assertEquals("1.0.0", d.getVersion());
		assertTrue(d.getCapabilitiesList().contains("tasks.create"));
		assertTrue(d.getCapabilitiesList().contains("user.profile.read"));
	}

	@Test
	void getHelloReturnsUserContextJson() throws Exception {
		HandleResponse r = module().handle(request("GET", "/hello"));
		assertEquals(200, r.getStatus());
		assertEquals("application/json", r.getHeaders(0).getValue());
		JsonNode n = JSON.readTree(r.getBody().toByteArray());
		assertEquals(HelloModuleService.GREETING, n.get("message").asText());
		assertEquals(42, n.get("userId").asLong());
		assertEquals("pl", n.get("locale").asText());
		assertEquals("Europe/Warsaw", n.get("timezone").asText());
		assertTrue(n.hasNonNull("at"));
	}

	@Test
	void postTasksCallsCoreWithBothTokens() throws Exception {
		HandleResponse r = module().handle(request("POST", "/tasks"));
		assertEquals(201, r.getStatus());
		assertEquals("module-secret", seenModuleToken.get());
		assertEquals("call-abc", seenCallToken.get());
		assertEquals("Hello from module", seenTitle.get());
		JsonNode n = JSON.readTree(r.getBody().toByteArray());
		assertEquals(99, n.get("id").asLong());
		assertEquals("Hello from module", n.get("title").asText());
		assertEquals("todo", n.get("status").asText());
	}

	@Test
	void getProfileCallsCore() throws Exception {
		HandleResponse r = module().handle(request("GET", "/profile"));
		assertEquals(200, r.getStatus());
		assertEquals("call-abc", seenCallToken.get());
		assertEquals("demo", JSON.readTree(r.getBody().toByteArray()).get("login").asText());
	}

	@Test
	void deniedCapabilityBecomes403() throws Exception {
		denyProfile.set(true);
		HandleResponse r = module().handle(request("GET", "/profile"));
		assertEquals(403, r.getStatus());
		assertEquals("PERMISSION_DENIED", JSON.readTree(r.getBody().toByteArray()).get("error").asText());
	}

	@Test
	void missingCoreBecomes503() throws Exception {
		HandleResponse r = module(CoreClient.unavailable()).handle(request("POST", "/tasks"));
		assertEquals(503, r.getStatus());
	}

	@Test
	void badgesAndUnknownRoutes() throws Exception {
		var stub = module();
		HandleResponse badges = stub.handle(request("GET", "/badges"));
		assertEquals(200, badges.getStatus());
		assertEquals("{\"greetings\":1}", badges.getBody().toStringUtf8());

		assertEquals(404, stub.handle(request("GET", "/nope")).getStatus());
		assertEquals(404, stub.handle(request("DELETE", "/hello")).getStatus());
		assertEquals(200, stub.handle(request("get", "/hello/")).getStatus());
	}

	@Test
	void subscribeEmitsOneEventAndCompletes() throws Exception {
		Iterator<ModuleEvent> it = module().subscribe(
				SubscribeRequest.newBuilder().setUser(user()).setTopic("ping").build());
		assertTrue(it.hasNext());
		ModuleEvent ev = it.next();
		assertEquals("ping", ev.getTopic());
		assertEquals("{\"ok\":true}", ev.getPayload().toStringUtf8());
		assertFalse(it.hasNext());
	}

	private static HandleRequest request(String method, String path) {
		return HandleRequest.newBuilder().setMethod(method).setPath(path).setUser(user()).build();
	}

	private static UserContext user() {
		return UserContext.newBuilder()
				.setUserId(42)
				.setLocale("pl")
				.setTimezone("Europe/Warsaw")
				.setCallToken("call-abc")
				.build();
	}

	private final class TokenCapture implements ServerInterceptor {
		@Override
		public <ReqT, RespT> ServerCall.Listener<ReqT> interceptCall(ServerCall<ReqT, RespT> call, Metadata headers,
				ServerCallHandler<ReqT, RespT> next) {
			seenModuleToken.set(headers.get(CoreClient.MODULE_TOKEN));
			seenCallToken.set(headers.get(CoreClient.CALL_TOKEN));
			return next.startCall(call, headers);
		}
	}

	private final class FakeCore extends CoreServiceGrpc.CoreServiceImplBase {
		@Override
		public void createTask(CreateTaskRequest request, StreamObserver<TaskInfo> out) {
			seenTitle.set(request.getTitle());
			out.onNext(TaskInfo.newBuilder().setId(99).setTitle(request.getTitle()).setStatus("todo").build());
			out.onCompleted();
		}

		@Override
		public void getUserProfile(GetUserProfileRequest request, StreamObserver<UserProfile> out) {
			if (denyProfile.get()) {
				out.onError(Status.PERMISSION_DENIED.withDescription("capability not granted").asRuntimeException());
				return;
			}
			out.onNext(UserProfile.newBuilder().setUserId(42).setLogin("demo").setEmail("demo@example.com").build());
			out.onCompleted();
		}
	}
}
