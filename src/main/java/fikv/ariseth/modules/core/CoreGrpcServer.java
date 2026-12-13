package fikv.ariseth.modules.core;

import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.util.concurrent.TimeUnit;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import fikv.ariseth.modules.runtime.ModuleRuntimeProperties;
import io.grpc.Server;
import io.grpc.ServerInterceptors;
import io.grpc.netty.shaded.io.grpc.netty.NettyServerBuilder;
import jakarta.annotation.PreDestroy;

/**
 * The CoreService gRPC server. Binds to 127.0.0.1 only, on {@code ariseth.modules.core-port}
 * (0 = ephemeral). Started lazily by the supervisor when at least one module was discovered; every call
 * passes {@link CoreAuthInterceptor} first.
 */
@Component
public class CoreGrpcServer {

	private static final Logger log = LoggerFactory.getLogger(CoreGrpcServer.class);

	private final ModuleRuntimeProperties props;
	private final CoreServiceImpl service;
	private final CoreAuthInterceptor interceptor;
	private Server server;

	public CoreGrpcServer(ModuleRuntimeProperties props, CoreServiceImpl service, CoreAuthInterceptor interceptor) {
		this.props = props;
		this.service = service;
		this.interceptor = interceptor;
	}

	/** Starts the server if needed and returns its bound port. */
	public synchronized int start() throws IOException {
		if (server != null && !server.isShutdown()) {
			return server.getPort();
		}
		InetSocketAddress addr = new InetSocketAddress(InetAddress.getByName("127.0.0.1"), props.getCorePort());
		server = NettyServerBuilder.forAddress(addr)
				.addService(ServerInterceptors.intercept(service, interceptor))
				.build()
				.start();
		log.info("CoreService listening on 127.0.0.1:{}", server.getPort());
		return server.getPort();
	}

	/** Bound port, or -1 when not running. */
	public synchronized int port() {
		return server == null || server.isShutdown() ? -1 : server.getPort();
	}

	@PreDestroy
	public synchronized void stop() {
		if (server == null) {
			return;
		}
		server.shutdown();
		try {
			if (!server.awaitTermination(2, TimeUnit.SECONDS)) {
				server.shutdownNow();
			}
		} catch (InterruptedException e) {
			server.shutdownNow();
			Thread.currentThread().interrupt();
		}
		server = null;
	}
}
