package fikv.ariseth.it;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.AfterEach;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.context.TestPropertySource;

import fikv.ariseth.modules.proto.v1.ModuleServiceGrpc;
import fikv.ariseth.modules.runtime.CallTokens;
import fikv.ariseth.modules.runtime.ModuleHandle;
import fikv.ariseth.modules.runtime.ModuleRegistry;
import fikv.ariseth.modules.runtime.TestModules;
import io.grpc.ManagedChannel;
import io.grpc.Server;
import io.grpc.inprocess.InProcessChannelBuilder;
import io.grpc.inprocess.InProcessServerBuilder;

/**
 * Shared Spring context for the gateway and CoreService ITs: modules are in-process fake ModuleService
 * servers (grpc-inprocess) registered straight into the {@link ModuleRegistry}, so no child process is needed.
 * Short gateway deadline and call-token grace so the 504 and token-expiry cases run fast.
 */
@TestPropertySource(properties = {
		"ariseth.modules.gateway.timeout=2s",
		"ariseth.modules.gateway.call-token-grace=300ms"
})
abstract class ModuleBaseIT extends AbstractIT {

	@Autowired
	protected ModuleRegistry registry;

	@Autowired
	protected CallTokens callTokens;

	/** A registered in-process module. */
	protected record FakeModule(String id, String moduleToken, Server server, ManagedChannel channel, ModuleHandle handle) {
	}

	private final List<FakeModule> fakes = new ArrayList<>();

	/** Starts {@code impl} in-process and registers it as an ACTIVE module with the given capabilities. */
	protected FakeModule fake(String id, List<String> capabilities, ModuleServiceGrpc.ModuleServiceImplBase impl)
			throws Exception {
		String name = InProcessServerBuilder.generateName();
		Server server = InProcessServerBuilder.forName(name).addService(impl).build().start();
		ManagedChannel channel = InProcessChannelBuilder.forName(name).build();
		String token = CallTokens.randomToken();
		ModuleHandle h = registry.register(TestModules.module(id, capabilities));
		h.activate(channel, token);
		FakeModule f = new FakeModule(id, token, server, channel, h);
		fakes.add(f);
		return f;
	}

	@AfterEach
	void removeFakes() throws InterruptedException {
		for (FakeModule f : fakes) {
			registry.remove(f.id());
			f.channel().shutdownNow();
			f.server().shutdownNow();
			f.server().awaitTermination(5, TimeUnit.SECONDS);
		}
		fakes.clear();
	}
}
