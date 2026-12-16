package fikv.ariseth.hello;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.google.protobuf.ByteString;

import fikv.ariseth.modules.proto.v1.DescribeRequest;
import fikv.ariseth.modules.proto.v1.DescribeResponse;
import fikv.ariseth.modules.proto.v1.HandleRequest;
import fikv.ariseth.modules.proto.v1.HandleResponse;
import fikv.ariseth.modules.proto.v1.Header;
import fikv.ariseth.modules.proto.v1.HealthRequest;
import fikv.ariseth.modules.proto.v1.HealthResponse;
import fikv.ariseth.modules.proto.v1.ModuleEvent;
import fikv.ariseth.modules.proto.v1.ModuleServiceGrpc;
import fikv.ariseth.modules.proto.v1.SubscribeRequest;
import fikv.ariseth.modules.proto.v1.TaskInfo;
import fikv.ariseth.modules.proto.v1.UserContext;
import fikv.ariseth.modules.proto.v1.UserProfile;
import io.grpc.Status;
import io.grpc.StatusRuntimeException;
import io.grpc.stub.StreamObserver;

/**
 * ModuleService of the hello module. Routes (sub-paths of /api/modules/hello):
 * <ul>
 * <li>GET /hello: {message, userId, locale, timezone, at}</li>
 * <li>POST /tasks: CoreService.CreateTask "Hello from module", returns the created task</li>
 * <li>GET /profile: CoreService.GetUserProfile</li>
 * <li>GET /badges: {"greetings": 1} (sidebar badge, key 'greetings' in module.yaml)</li>
 * <li>anything else: 404 JSON</li>
 * </ul>
 */
public final class HelloModuleService extends ModuleServiceGrpc.ModuleServiceImplBase {

	static final String GREETING = "Hello from the hello-module backend";

	private static final ObjectMapper JSON = new ObjectMapper();

	private final String id;
	private final String version;
	private final CoreClient core;

	public HelloModuleService(String id, String version, CoreClient core) {
		this.id = id;
		this.version = version;
		this.core = core;
	}

	@Override
	public void describe(DescribeRequest request, StreamObserver<DescribeResponse> out) {
		out.onNext(DescribeResponse.newBuilder()
				.setId(id)
				.setVersion(version)
				.addAllCapabilities(List.of("tasks.create", "user.profile.read"))
				.build());
		out.onCompleted();
	}

	@Override
	public void health(HealthRequest request, StreamObserver<HealthResponse> out) {
		out.onNext(HealthResponse.newBuilder().setStatus(HealthResponse.ServingStatus.SERVING).build());
		out.onCompleted();
	}

	@Override
	public void handle(HandleRequest request, StreamObserver<HandleResponse> out) {
		HandleResponse response;
		try {
			response = dispatch(request.getMethod().trim().toUpperCase(), normalizePath(request.getPath()),
					request.getUser());
		} catch (StatusRuntimeException e) {
			// CoreService refused or failed: surface it as an HTTP status, never as a gRPC error.
			String description = e.getStatus().getDescription();
			response = json(grpcToHttp(e.getStatus()), Map.of(
					"error", e.getStatus().getCode().name(),
					"message", description == null ? "" : description));
		} catch (RuntimeException e) {
			// stderr ends up in the Ariseth log as "[module hello] ...". Never print headers or tokens.
			System.err.println("[hello] Handle " + request.getMethod() + " " + request.getPath() + " failed: " + e);
			response = json(500, Map.of("error", "internal"));
		}
		out.onNext(response);
		out.onCompleted();
	}

	/** Optional stream: emits a single event and completes. */
	@Override
	public void subscribe(SubscribeRequest request, StreamObserver<ModuleEvent> out) {
		String topic = request.getTopic().isBlank() ? "hello" : request.getTopic();
		out.onNext(ModuleEvent.newBuilder()
				.setTopic(topic)
				.setPayload(ByteString.copyFromUtf8("{\"ok\":true}"))
				.build());
		out.onCompleted();
	}

	HandleResponse dispatch(String method, String path, UserContext user) {
		return switch (method + " " + path) {
			case "GET /hello" -> json(200, helloBody(user));
			case "POST /tasks" -> createTask(user);
			case "GET /profile" -> profile(user);
			case "GET /badges" -> json(200, Map.of("greetings", 1));
			default -> json(404, Map.of("error", "not found", "method", method, "path", path));
		};
	}

	private HandleResponse createTask(UserContext user) {
		if (!core.available()) {
			return json(503, Map.of("error", "core unavailable"));
		}
		TaskInfo task = core.createHelloTask(user.getCallToken());
		Map<String, Object> body = new LinkedHashMap<>();
		body.put("id", task.getId());
		body.put("title", task.getTitle());
		body.put("status", task.getStatus());
		body.put("dueDate", task.getDueDate().isEmpty() ? null : task.getDueDate());
		body.put("categoryId", task.getCategoryId() == 0 ? null : task.getCategoryId());
		return json(201, body);
	}

	private HandleResponse profile(UserContext user) {
		if (!core.available()) {
			return json(503, Map.of("error", "core unavailable"));
		}
		UserProfile p = core.getUserProfile(user.getCallToken());
		Map<String, Object> body = new LinkedHashMap<>();
		body.put("userId", p.getUserId());
		body.put("login", p.getLogin());
		body.put("email", p.getEmail());
		body.put("createdAt", p.getCreatedAt());
		body.put("locale", p.getLocale());
		body.put("timezone", p.getTimezone());
		return json(200, body);
	}

	private static Map<String, Object> helloBody(UserContext user) {
		Map<String, Object> body = new LinkedHashMap<>();
		body.put("message", GREETING);
		body.put("userId", user.getUserId());
		body.put("locale", user.getLocale());
		body.put("timezone", user.getTimezone());
		body.put("at", Instant.now().toString());
		return body;
	}

	static String normalizePath(String path) {
		String p = path == null ? "" : path.trim();
		if (p.isEmpty()) {
			return "/";
		}
		if (!p.startsWith("/")) {
			p = "/" + p;
		}
		if (p.length() > 1 && p.endsWith("/")) {
			p = p.substring(0, p.length() - 1);
		}
		return p;
	}

	private static int grpcToHttp(Status status) {
		return switch (status.getCode()) {
			case UNAUTHENTICATED -> 401;
			case PERMISSION_DENIED -> 403;
			case INVALID_ARGUMENT -> 400;
			case NOT_FOUND -> 404;
			case UNAVAILABLE, DEADLINE_EXCEEDED -> 503;
			default -> 502;
		};
	}

	static HandleResponse json(int status, Map<String, ?> body) {
		byte[] bytes;
		try {
			bytes = JSON.writeValueAsBytes(body);
		} catch (Exception e) {
			bytes = "{\"error\":\"encode\"}".getBytes(StandardCharsets.UTF_8);
		}
		return HandleResponse.newBuilder()
				.setStatus(status)
				.addHeaders(Header.newBuilder().setName("Content-Type").setValue("application/json").build())
				.setBody(ByteString.copyFrom(bytes))
				.build();
	}
}
