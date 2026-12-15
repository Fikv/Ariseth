package fikv.ariseth.it;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpHeaders;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

import fikv.ariseth.modules.license.License;
import fikv.ariseth.modules.license.LicenseCodec;
import fikv.ariseth.modules.runtime.ModuleHandle;
import fikv.ariseth.modules.runtime.ModuleRegistry;
import fikv.ariseth.modules.runtime.ModuleState;
import fikv.ariseth.modules.runtime.TestModuleJar;

/**
 * AC13: boots the whole app with a modules dir holding an invalid manifest, a backend that crashes at once
 * and a backend that never becomes healthy. Startup, login, /api/v1 and /actuator/health behave as before,
 * GET /api/modules is [] and the bad modules end FAILED (their processes gone).
 */
class ModuleRobustnessIT extends AbstractIT {

	private static Path modulesDir;
	private static KeyPair keys;

	@DynamicPropertySource
	static void modules(DynamicPropertyRegistry r) {
		prepare();
		r.add("ariseth.modules.dir", () -> modulesDir.toString());
		r.add("ariseth.modules.license-public-key", () -> LicenseCodec.publicKeyToBase64(keys.getPublic()));
		r.add("ariseth.modules.startup-timeout", () -> "3s");
		r.add("ariseth.modules.startup-poll-interval", () -> "100ms");
		r.add("ariseth.modules.shutdown-timeout", () -> "2s");
		r.add("ariseth.modules.restart.initial-backoff", () -> "100ms");
		r.add("ariseth.modules.restart.max-backoff", () -> "200ms");
		r.add("ariseth.modules.restart.max-restarts", () -> "1");
	}

	private static synchronized void prepare() {
		if (modulesDir != null) {
			return;
		}
		try {
			keys = KeyPairGenerator.getInstance("Ed25519").generateKeyPair();
			Path root = Files.createTempDirectory("ariseth-robustness-");
			modulesDir = Files.createDirectories(root.resolve("modules"));
			Path jar = TestModuleJar.build(root.resolve("shared/app.jar"));

			Path broken = Files.createDirectories(modulesDir.resolve("broken"));
			Files.writeString(broken.resolve("module.yaml"), "schema: 1\nid: 'Not A Valid Id'\nversion: nope\n");

			pkg("crasher", jar, "crash");
			pkg("sleeper", jar, "unhealthy");
		} catch (IOException e) {
			throw new UncheckedIOException(e);
		} catch (NoSuchAlgorithmException e) {
			throw new IllegalStateException(e);
		}
	}

	private static void pkg(String id, Path jar, String mode) throws IOException {
		Path dir = Files.createDirectories(modulesDir.resolve(id));
		Files.createDirectories(dir.resolve("server"));
		Files.copy(jar, dir.resolve("server/app.jar"));
		Files.createDirectories(dir.resolve("ui"));
		Files.writeString(dir.resolve("ui/remoteEntry.json"), "{}");
		Files.writeString(dir.resolve("module.yaml"), """
				schema: 1
				id: %s
				version: 1.0.0
				name: {pl: Moduł, en: Module}
				ariseth: ">=0.0.1 <1.0.0"
				license_feature: %s
				backend:
				  jar: server/app.jar
				  env:
				    FAKE_MODE: %s
				nav:
				  - type: link
				    key: main
				    label: {pl: Główna, en: Main}
				    icon: box
				    route: /m/%s
				slots:
				  - type: page
				    exposed: ./Page
				""".formatted(id, id, mode, id));
		License lic = new License(1, "ACME", null, List.of(id), Instant.now().minus(1, ChronoUnit.DAYS),
				Instant.now().plus(365, ChronoUnit.DAYS));
		Files.writeString(dir.resolve("license.lic"), LicenseCodec.sign(lic, keys.getPrivate()) + "\n");
	}

	@Autowired
	ModuleRegistry registry;

	private void awaitBothFailed() throws InterruptedException {
		long end = System.nanoTime() + 90_000_000_000L;
		while (System.nanoTime() < end) {
			boolean done = registry.find("crasher").map(h -> h.state() == ModuleState.FAILED).orElse(false)
					&& registry.find("sleeper").map(h -> h.state() == ModuleState.FAILED).orElse(false);
			if (done) {
				return;
			}
			Thread.sleep(100);
		}
		throw new AssertionError("modules did not reach FAILED: "
				+ registry.all().stream().map(h -> h.id() + "=" + h.state()).toList());
	}

	@Test
	void coreKeepsWorkingWithBrokenModules() throws Exception {
		// the invalid package was rejected at discovery; the two backends were spawned and supervised
		assertThat(registry.find("broken")).isEmpty();
		assertThat(registry.find("crasher")).isPresent();
		assertThat(registry.find("sleeper")).isPresent();

		TestUser u = registerAndLogin();
		getAs(u, "/api/modules").andExpect(status().isOk()).andExpect(content().json("[]"));

		awaitBothFailed();
		for (ModuleHandle h : registry.all()) {
			assertThat(h.pid()).isEqualTo(-1);
		}

		// login and existing endpoints behave as before
		login(u.login(), PASSWORD).andExpect(status().isOk()).andExpect(jsonPath("$.token").isNotEmpty());
		long id = create(u, "/api/v1/tasks", Map.of("title", "Still works"));
		assertThat(id).isPositive();
		getAs(u, "/api/v1/tasks").andExpect(status().isOk()).andExpect(jsonPath("$[0].title").value("Still works"));
		getAs(u, "/api/modules").andExpect(status().isOk()).andExpect(content().json("[]"));

		// failed modules are gone from the gateway
		getAs(u, "/api/modules/crasher/x").andExpect(status().isNotFound());
		getAs(u, "/api/modules/broken/x").andExpect(status().isNotFound());

		// actuator health unchanged: needs authentication, healthy when authenticated
		mvc.perform(get("/actuator/health")).andExpect(status().isUnauthorized());
		mvc.perform(get("/actuator/health").header(HttpHeaders.AUTHORIZATION, "Bearer " + u.token()))
				.andExpect(status().isOk())
				.andExpect(jsonPath("$.status").value("UP"));
	}
}
