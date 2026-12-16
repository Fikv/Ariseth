package fikv.ariseth.modules.core;

import java.util.Map;
import java.util.Optional;

import org.springframework.stereotype.Component;

import fikv.ariseth.modules.manifest.Capabilities;
import fikv.ariseth.modules.proto.v1.CoreServiceGrpc;
import fikv.ariseth.modules.runtime.CallTokens;
import fikv.ariseth.modules.runtime.ModuleHandle;
import fikv.ariseth.modules.runtime.ModuleRegistry;
import io.grpc.Context;
import io.grpc.Contexts;
import io.grpc.Metadata;
import io.grpc.ServerCall;
import io.grpc.ServerCallHandler;
import io.grpc.ServerInterceptor;
import io.grpc.Status;

/**
 * Authenticates and authorizes every CoreService call (docs/modules/security-model.md, rules 3-5):
 * <ol>
 * <li>{@code x-ariseth-module-token} must equal a module's current spawn token, which identifies the module
 * (else UNAUTHENTICATED);</li>
 * <li>the RPC's capability must be declared by that module (else PERMISSION_DENIED);</li>
 * <li>{@code x-ariseth-call-token} must be a live call token (else UNAUTHENTICATED) issued for the same module
 * (else PERMISSION_DENIED); it yields the acting user, locale and timezone.</li>
 * </ol>
 * The resolved {@link Caller} is placed in the gRPC {@link Context} for the service implementation.
 */
@Component
public class CoreAuthInterceptor implements ServerInterceptor {

	public static final Metadata.Key<String> MODULE_TOKEN =
			Metadata.Key.of("x-ariseth-module-token", Metadata.ASCII_STRING_MARSHALLER);
	public static final Metadata.Key<String> CALL_TOKEN =
			Metadata.Key.of("x-ariseth-call-token", Metadata.ASCII_STRING_MARSHALLER);

	/** The authenticated module and acting user of the current call. */
	public record Caller(String moduleId, long userId, String locale, String timezone) {
	}

	public static final Context.Key<Caller> CALLER = Context.key("ariseth-core-caller");

	static final Map<String, String> CAPABILITY_BY_METHOD = Map.of(
			CoreServiceGrpc.getCreateTaskMethod().getFullMethodName(), Capabilities.TASKS_CREATE,
			CoreServiceGrpc.getGetUserProfileMethod().getFullMethodName(), Capabilities.USER_PROFILE_READ);

	private final ModuleRegistry registry;
	private final CallTokens callTokens;

	public CoreAuthInterceptor(ModuleRegistry registry, CallTokens callTokens) {
		this.registry = registry;
		this.callTokens = callTokens;
	}

	@Override
	public <Q, R> ServerCall.Listener<Q> interceptCall(ServerCall<Q, R> call, Metadata headers,
			ServerCallHandler<Q, R> next) {
		Optional<ModuleHandle> module = registry.findByToken(headers.get(MODULE_TOKEN));
		if (module.isEmpty()) {
			return reject(call, Status.UNAUTHENTICATED.withDescription("missing or invalid module token"));
		}
		ModuleHandle m = module.get();
		String capability = CAPABILITY_BY_METHOD.get(call.getMethodDescriptor().getFullMethodName());
		if (capability == null || !m.module().manifest().capabilities().contains(capability)) {
			return reject(call, Status.PERMISSION_DENIED.withDescription("capability not granted: "
					+ (capability == null ? call.getMethodDescriptor().getFullMethodName() : capability)));
		}
		Optional<CallTokens.CallContext> ctx = callTokens.resolve(headers.get(CALL_TOKEN));
		if (ctx.isEmpty()) {
			return reject(call, Status.UNAUTHENTICATED.withDescription("missing, invalid or expired call token"));
		}
		CallTokens.CallContext c = ctx.get();
		if (!c.moduleId().equals(m.id())) {
			return reject(call, Status.PERMISSION_DENIED.withDescription("call token belongs to another module"));
		}
		Context grpcCtx = Context.current().withValue(CALLER, new Caller(m.id(), c.userId(), c.locale(), c.timezone()));
		return Contexts.interceptCall(grpcCtx, call, headers, next);
	}

	private static <Q, R> ServerCall.Listener<Q> reject(ServerCall<Q, R> call, Status status) {
		call.close(status, new Metadata());
		return new ServerCall.Listener<>() {
		};
	}
}
