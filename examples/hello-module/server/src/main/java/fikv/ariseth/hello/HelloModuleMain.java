package fikv.ariseth.hello;

import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.util.concurrent.TimeUnit;

import io.grpc.ManagedChannel;
import io.grpc.ManagedChannelBuilder;
import io.grpc.Server;
import io.grpc.netty.shaded.io.grpc.netty.NettyServerBuilder;

/**
 * Entry point of the hello-module backend ({@code java -jar hello-module.jar}).
 *
 * <p>Environment (set by Ariseth, see docs/modules/rpc.md):
 * <ul>
 * <li>{@code ARISETH_MODULE_PORT} (required): serve ModuleService on {@code 127.0.0.1:<port>}. Never any other interface.</li>
 * <li>{@code ARISETH_MODULE_ID}: the manifest id, echoed by Describe (default {@code hello}).</li>
 * <li>{@code ARISETH_CORE_ADDR}: {@code 127.0.0.1:<port>} of Ariseth's CoreService. Without it, /tasks and /profile return 503.</li>
 * <li>{@code ARISETH_MODULE_TOKEN}: per-spawn secret, sent as {@code x-ariseth-module-token}. Never logged.</li>
 * </ul>
 */
public final class HelloModuleMain {

	static final String VERSION = "1.0.0";

	private HelloModuleMain() {
	}

	public static void main(String[] args) throws Exception {
		String id = envOr("ARISETH_MODULE_ID", "hello");
		String portRaw = System.getenv("ARISETH_MODULE_PORT");
		if (portRaw == null || portRaw.isBlank()) {
			System.err.println("[hello] ARISETH_MODULE_PORT is required");
			System.exit(2);
			return;
		}
		int port;
		try {
			port = Integer.parseInt(portRaw.trim());
		} catch (NumberFormatException e) {
			System.err.println("[hello] ARISETH_MODULE_PORT is not a number: " + portRaw);
			System.exit(2);
			return;
		}
		String coreAddr = System.getenv("ARISETH_CORE_ADDR");
		String moduleToken = System.getenv("ARISETH_MODULE_TOKEN");

		ManagedChannel coreChannel = null;
		CoreClient core = CoreClient.unavailable();
		if (coreAddr != null && !coreAddr.isBlank()) {
			coreChannel = ManagedChannelBuilder.forTarget(coreAddr.trim()).usePlaintext().build();
			core = CoreClient.of(coreChannel, moduleToken);
		} else {
			System.err.println("[hello] ARISETH_CORE_ADDR not set: CoreService calls are disabled");
		}

		Server server = NettyServerBuilder
				.forAddress(new InetSocketAddress(InetAddress.getByName("127.0.0.1"), port))
				.addService(new HelloModuleService(id, VERSION, core))
				.build()
				.start();
		System.out.println("[hello] ModuleService listening on 127.0.0.1:" + port + " id=" + id);

		ManagedChannel channelToClose = coreChannel;
		// Ariseth stops children with SIGTERM, then SIGKILL after its shutdown-timeout: exit promptly.
		Runtime.getRuntime().addShutdownHook(new Thread(() -> {
			server.shutdown();
			try {
				if (!server.awaitTermination(3, TimeUnit.SECONDS)) {
					server.shutdownNow();
				}
			} catch (InterruptedException e) {
				server.shutdownNow();
				Thread.currentThread().interrupt();
			}
			if (channelToClose != null) {
				channelToClose.shutdownNow();
			}
		}, "hello-shutdown"));
		server.awaitTermination();
	}

	private static String envOr(String name, String fallback) {
		String v = System.getenv(name);
		return v == null || v.isBlank() ? fallback : v.trim();
	}
}
