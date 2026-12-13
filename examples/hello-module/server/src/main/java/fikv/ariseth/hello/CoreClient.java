package fikv.ariseth.hello;

import java.util.concurrent.TimeUnit;

import fikv.ariseth.modules.proto.v1.CoreServiceGrpc;
import fikv.ariseth.modules.proto.v1.CreateTaskRequest;
import fikv.ariseth.modules.proto.v1.GetUserProfileRequest;
import fikv.ariseth.modules.proto.v1.TaskInfo;
import fikv.ariseth.modules.proto.v1.UserProfile;
import io.grpc.Channel;
import io.grpc.Metadata;
import io.grpc.stub.MetadataUtils;

/**
 * Calls Ariseth's CoreService. Every call carries {@code x-ariseth-module-token} (who the module is)
 * and {@code x-ariseth-call-token} (which user, taken from the Handle request's UserContext).
 * Tokens are never logged.
 */
public final class CoreClient {

	public static final Metadata.Key<String> MODULE_TOKEN =
			Metadata.Key.of("x-ariseth-module-token", Metadata.ASCII_STRING_MARSHALLER);
	public static final Metadata.Key<String> CALL_TOKEN =
			Metadata.Key.of("x-ariseth-call-token", Metadata.ASCII_STRING_MARSHALLER);

	static final String HELLO_TASK_TITLE = "Hello from module";

	private final CoreServiceGrpc.CoreServiceBlockingStub stub;
	private final String moduleToken;

	private CoreClient(CoreServiceGrpc.CoreServiceBlockingStub stub, String moduleToken) {
		this.stub = stub;
		this.moduleToken = moduleToken == null ? "" : moduleToken;
	}

	public static CoreClient of(Channel channel, String moduleToken) {
		return new CoreClient(CoreServiceGrpc.newBlockingStub(channel), moduleToken);
	}

	/** Used when ARISETH_CORE_ADDR is missing (e.g. running the jar by hand). */
	public static CoreClient unavailable() {
		return new CoreClient(null, "");
	}

	public boolean available() {
		return stub != null;
	}

	/** Capability tasks.create. */
	public TaskInfo createHelloTask(String callToken) {
		return withTokens(callToken).createTask(CreateTaskRequest.newBuilder().setTitle(HELLO_TASK_TITLE).build());
	}

	/** Capability user.profile.read. */
	public UserProfile getUserProfile(String callToken) {
		return withTokens(callToken).getUserProfile(GetUserProfileRequest.getDefaultInstance());
	}

	private CoreServiceGrpc.CoreServiceBlockingStub withTokens(String callToken) {
		if (stub == null) {
			throw new IllegalStateException("CoreService is not configured (ARISETH_CORE_ADDR missing)");
		}
		Metadata md = new Metadata();
		md.put(MODULE_TOKEN, moduleToken);
		if (callToken != null && !callToken.isBlank()) {
			md.put(CALL_TOKEN, callToken);
		}
		// Stay well inside the gateway's Handle deadline (ariseth.modules.gateway.timeout, default 30s).
		return stub.withInterceptors(MetadataUtils.newAttachHeadersInterceptor(md))
				.withDeadlineAfter(10, TimeUnit.SECONDS);
	}
}
