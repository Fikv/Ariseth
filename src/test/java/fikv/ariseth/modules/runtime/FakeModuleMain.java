package fikv.ariseth.modules.runtime;

import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.TreeSet;
import java.util.concurrent.atomic.AtomicBoolean;

import fikv.ariseth.modules.proto.v1.DescribeRequest;
import fikv.ariseth.modules.proto.v1.DescribeResponse;
import fikv.ariseth.modules.proto.v1.HandleRequest;
import fikv.ariseth.modules.proto.v1.HandleResponse;
import fikv.ariseth.modules.proto.v1.HealthRequest;
import fikv.ariseth.modules.proto.v1.HealthResponse;
import fikv.ariseth.modules.proto.v1.ModuleServiceGrpc;
import io.grpc.Server;
import io.grpc.netty.shaded.io.grpc.netty.NettyServerBuilder;
import io.grpc.stub.StreamObserver;

/**
 * Main class of the throw-away module backend jar built by {@link TestModuleJar}. Behaviour is chosen with
 * env {@code FAKE_MODE}:
 * <ul>
 * <li>{@code ok}: serves ModuleService, Health SERVING</li>
 * <li>{@code crash}: exits with code 3 immediately</li>
 * <li>{@code unhealthy}: serves, but Health is always NOT_SERVING</li>
 * <li>{@code crash-once}: first run (no {@code FAKE_MARKER} file) is healthy, then exits after
 * {@code FAKE_AFTER_MS}; later runs behave like {@code ok}</li>
 * <li>{@code flaky-once}: first run turns NOT_SERVING after {@code FAKE_AFTER_MS} but stays alive; later
 * runs behave like {@code ok}</li>
 * <li>{@code slow-exit}: like {@code ok}, but ignores SIGTERM for 60 s (shutdown hook sleeps)</li>
 * </ul>
 * If {@code FAKE_ENV_OUT} is set, the names of all environment variables are written there.
 */
public final class FakeModuleMain {

	private FakeModuleMain() {
	}

	public static void main(String[] args) throws Exception {
		String mode = System.getenv().getOrDefault("FAKE_MODE", "ok");
		String id = System.getenv().getOrDefault("ARISETH_MODULE_ID", "fake");
		int port = Integer.parseInt(System.getenv("ARISETH_MODULE_PORT"));
		long after = Long.parseLong(System.getenv().getOrDefault("FAKE_AFTER_MS", "1000"));
		String envOut = System.getenv("FAKE_ENV_OUT");
		if (envOut != null) {
			Files.writeString(Path.of(envOut), String.join("\n", new TreeSet<>(System.getenv().keySet())));
		}

		boolean firstRun = false;
		String marker = System.getenv("FAKE_MARKER");
		if (marker != null && !Files.exists(Path.of(marker))) {
			Files.writeString(Path.of(marker), "x");
			firstRun = true;
		}

		if ("crash".equals(mode)) {
			System.err.println("fake module crashing on purpose");
			System.exit(3);
		}

		AtomicBoolean serving = new AtomicBoolean(!"unhealthy".equals(mode));
		Server server = NettyServerBuilder.forAddress(new InetSocketAddress(InetAddress.getByName("127.0.0.1"), port))
				.addService(new ModuleServiceGrpc.ModuleServiceImplBase() {
					@Override
					public void describe(DescribeRequest request, StreamObserver<DescribeResponse> out) {
						out.onNext(DescribeResponse.newBuilder().setId(id).setVersion("1.0.0").build());
						out.onCompleted();
					}

					@Override
					public void health(HealthRequest request, StreamObserver<HealthResponse> out) {
						out.onNext(HealthResponse.newBuilder()
								.setStatus(serving.get() ? HealthResponse.ServingStatus.SERVING
										: HealthResponse.ServingStatus.NOT_SERVING)
								.build());
						out.onCompleted();
					}

					@Override
					public void handle(HandleRequest request, StreamObserver<HandleResponse> out) {
						out.onNext(HandleResponse.newBuilder().setStatus(200).build());
						out.onCompleted();
					}
				})
				.build()
				.start();
		System.out.println("fake module " + id + " listening on " + port + " mode " + mode);

		if ("slow-exit".equals(mode)) {
			Runtime.getRuntime().addShutdownHook(new Thread(() -> {
				try {
					Thread.sleep(60_000);
				} catch (InterruptedException ignored) {
					// killed
				}
			}));
		} else {
			Runtime.getRuntime().addShutdownHook(new Thread(server::shutdownNow));
		}

		if (firstRun && "crash-once".equals(mode)) {
			Thread.sleep(after);
			System.exit(4);
		}
		if (firstRun && "flaky-once".equals(mode)) {
			Thread.sleep(after);
			serving.set(false);
		}
		server.awaitTermination();
	}
}
