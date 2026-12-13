package fikv.ariseth.modules.runtime;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.TimeUnit;
import java.util.function.BooleanSupplier;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.slf4j.LoggerFactory;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import fikv.ariseth.modules.core.CoreGrpcServer;
import fikv.ariseth.modules.discovery.DiscoveredModule;
import fikv.ariseth.modules.discovery.ModuleDiscovery;
import fikv.ariseth.modules.proto.v1.HealthRequest;
import fikv.ariseth.modules.proto.v1.HealthResponse;
import fikv.ariseth.modules.proto.v1.ModuleServiceGrpc;

/**
 * Real child processes: a tiny jar ({@link TestModuleJar}) running {@link FakeModuleMain} is spawned with
 * {@code java -jar}. Proves start, health, ACTIVE, crash and restart, health-failure restart, FAILED after
 * the limit, never-healthy, graceful and forced shutdown, and that no process survives.
 */
class ModuleSupervisorTest {

	@TempDir
	static Path shared;

	static Path jar;

	@TempDir
	Path tmp;

	ModuleRuntimeProperties props;
	ModuleRegistry registry;
	ModuleSupervisor supervisor;
	final List<Long> pids = new ArrayList<>();
	ListAppender<ILoggingEvent> logs;
	Logger logger;

	@BeforeAll
	static void buildJar() throws IOException {
		jar = TestModuleJar.build(shared.resolve("server/app.jar"));
	}

	@BeforeEach
	void setUp() {
		props = new ModuleRuntimeProperties();
		props.setStartupTimeout(Duration.ofSeconds(30));
		props.setStartupPollInterval(Duration.ofMillis(100));
		props.setHealthInterval(Duration.ofMillis(300));
		props.setHealthTimeout(Duration.ofSeconds(1));
		props.setHealthFailureThreshold(2);
		props.setShutdownTimeout(Duration.ofSeconds(5));
		props.getRestart().setInitialBackoff(Duration.ofMillis(100));
		props.getRestart().setMaxBackoff(Duration.ofMillis(400));
		props.getRestart().setMaxRestarts(2);
		props.getRestart().setWindow(Duration.ofMinutes(5));
		registry = new ModuleRegistry();
		logger = (Logger) LoggerFactory.getLogger(ModuleSupervisor.class);
		logs = new ListAppender<>();
		logs.start();
		logger.addAppender(logs);
	}

	@AfterEach
	void tearDown() {
		if (supervisor != null) {
			supervisor.stop();
		}
		logger.detachAppender(logs);
		for (long pid : pids) {
			ProcessHandle.of(pid).ifPresent(ProcessHandle::destroyForcibly);
		}
	}

	// ------------------------------------------------------------------ helpers

	private ModuleHandle start(String id, Map<String, String> env) throws Exception {
		Map<String, String> e = new HashMap<>(env);
		DiscoveredModule m = TestModules.module(id, shared, jar, List.of(), e);
		ModuleDiscovery discovery = mock(ModuleDiscovery.class);
		when(discovery.discover()).thenReturn(List.of(m));
		CoreGrpcServer core = mock(CoreGrpcServer.class);
		when(core.start()).thenReturn(45678);
		supervisor = new ModuleSupervisor(discovery, registry, props, core);
		supervisor.start();
		assertThat(supervisor.isRunning()).isTrue();
		return registry.find(id).orElseThrow();
	}

	private static void await(String what, Duration timeout, BooleanSupplier cond) throws InterruptedException {
		long end = System.nanoTime() + timeout.toNanos();
		while (System.nanoTime() < end) {
			if (cond.getAsBoolean()) {
				return;
			}
			Thread.sleep(50);
		}
		throw new AssertionError("timed out waiting for " + what);
	}

	private long awaitActive(ModuleHandle h) throws InterruptedException {
		await(h.id() + " ACTIVE", Duration.ofSeconds(60), () -> h.state() == ModuleState.ACTIVE && h.pid() > 0);
		long pid = h.pid();
		pids.add(pid);
		return pid;
	}

	private static boolean alive(long pid) {
		return ProcessHandle.of(pid).map(ProcessHandle::isAlive).orElse(false);
	}

	private List<String> lines(Level level) {
		return logs.list.stream().filter(e -> e.getLevel() == level).map(ILoggingEvent::getFormattedMessage).toList();
	}

	// ------------------------------------------------------------------ tests

	@Test
	void startsBecomesActiveAndShutdownLeavesNoProcess() throws Exception {
		Path envOut = tmp.resolve("env.txt");
		ModuleHandle h = start("alpha", Map.of("FAKE_MODE", "ok", "FAKE_ENV_OUT", envOut.toString(), "CUSTOM", "1"));
		long pid = awaitActive(h);
		assertThat(alive(pid)).isTrue();
		assertThat(registry.active()).extracting(ModuleHandle::id).containsExactly("alpha");

		HealthResponse health = ModuleServiceGrpc.newBlockingStub(h.channel()).withDeadlineAfter(2, TimeUnit.SECONDS)
				.health(HealthRequest.getDefaultInstance());
		assertThat(health.getStatus()).isEqualTo(HealthResponse.ServingStatus.SERVING);

		// the child gets the documented variables, its manifest env, and nothing else from Ariseth's environment
		Set<String> env = Set.copyOf(Files.readAllLines(envOut));
		assertThat(env).contains("ARISETH_MODULE_ID", "ARISETH_MODULE_PORT", "ARISETH_CORE_ADDR", "ARISETH_MODULE_TOKEN",
				"CUSTOM");
		Set<String> allowed = Set.of("PATH", "HOME", "LANG", "LC_ALL", "TZ", "TMPDIR", "TEMP", "TMP", "JAVA_HOME",
				"SYSTEMROOT", "USER", "ARISETH_MODULE_ID", "ARISETH_MODULE_PORT", "ARISETH_CORE_ADDR",
				"ARISETH_MODULE_TOKEN", "FAKE_MODE", "FAKE_ENV_OUT", "CUSTOM");
		assertThat(allowed).containsAll(env.stream().filter(k -> !k.isBlank()).toList());

		supervisor.stop();
		assertThat(alive(pid)).isFalse();
		assertThat(h.state()).isEqualTo(ModuleState.STOPPED);
		assertThat(registry.active()).isEmpty();
	}

	@Test
	void crashedModuleIsRestartedAndBecomesActiveAgain() throws Exception {
		ModuleHandle h = start("beta", Map.of("FAKE_MODE", "crash-once", "FAKE_MARKER", tmp.resolve("m").toString(),
				"FAKE_AFTER_MS", "1500"));
		long first = awaitActive(h);
		await("restart with new pid", Duration.ofSeconds(60),
				() -> h.state() == ModuleState.ACTIVE && h.pid() > 0 && h.pid() != first);
		pids.add(h.pid());
		assertThat(alive(first)).isFalse();
		assertThat(alive(h.pid())).isTrue();
		assertThat(lines(Level.WARN)).anyMatch(l -> l.contains("beta") && l.contains("process exited"));
	}

	@Test
	void repeatedHealthFailureRestartsAndKillsTheHungProcess() throws Exception {
		ModuleHandle h = start("gamma", Map.of("FAKE_MODE", "flaky-once", "FAKE_MARKER", tmp.resolve("m").toString(),
				"FAKE_AFTER_MS", "1000"));
		long first = awaitActive(h);
		await("restart after health failures", Duration.ofSeconds(60),
				() -> h.state() == ModuleState.ACTIVE && h.pid() > 0 && h.pid() != first);
		pids.add(h.pid());
		await("unhealthy process killed", Duration.ofSeconds(15), () -> !alive(first));
		assertThat(lines(Level.WARN)).anyMatch(l -> l.contains("gamma") && l.contains("health check failed"));
	}

	@Test
	void crashingModuleEndsFailedAfterRestartLimitWithOneErrorLine() throws Exception {
		ModuleHandle h = start("delta", Map.of("FAKE_MODE", "crash"));
		await("FAILED", Duration.ofSeconds(60), () -> h.state() == ModuleState.FAILED);
		assertThat(h.pid()).isEqualTo(-1);
		assertThat(registry.active()).isEmpty();
		assertThat(lines(Level.ERROR)).hasSize(1).first().asString().contains("delta").contains("FAILED");
		// max-restarts=2: one start + two restarts
		assertThat(lines(Level.INFO).stream().filter(l -> l.startsWith("Module delta spawned")).count()).isEqualTo(3);
		Thread.sleep(500);
		assertThat(h.state()).isEqualTo(ModuleState.FAILED);
	}

	@Test
	void moduleThatNeverBecomesHealthyIsKilledAndFails() throws Exception {
		props.setStartupTimeout(Duration.ofSeconds(4));
		props.getRestart().setMaxRestarts(0);
		ModuleHandle h = start("epsilon", Map.of("FAKE_MODE", "unhealthy"));
		await("spawned", Duration.ofSeconds(30), () -> h.pid() > 0);
		long pid = h.pid();
		pids.add(pid);
		await("FAILED", Duration.ofSeconds(60), () -> h.state() == ModuleState.FAILED);
		await("unhealthy process killed", Duration.ofSeconds(15), () -> !alive(pid));
		assertThat(lines(Level.ERROR)).singleElement().asString().contains("not SERVING");
	}

	@Test
	void shutdownForceKillsChildThatIgnoresSigterm() throws Exception {
		props.setShutdownTimeout(Duration.ofSeconds(1));
		ModuleHandle h = start("zeta", Map.of("FAKE_MODE", "slow-exit"));
		long pid = awaitActive(h);
		long t0 = System.nanoTime();
		supervisor.stop();
		long tookMs = (System.nanoTime() - t0) / 1_000_000;
		assertThat(alive(pid)).isFalse();
		assertThat(tookMs).isLessThan(15_000);
		assertThat(lines(Level.WARN)).anyMatch(l -> l.contains("did not exit"));
	}

	@Test
	void startWithoutModulesDoesNothingAndNeverThrows() {
		ModuleDiscovery discovery = mock(ModuleDiscovery.class);
		when(discovery.discover()).thenThrow(new IllegalStateException("boom"));
		supervisor = new ModuleSupervisor(discovery, registry, props, mock(CoreGrpcServer.class));
		supervisor.start();
		assertThat(supervisor.isRunning()).isTrue();
		assertThat(registry.all()).isEmpty();
	}

	@Test
	void backoffDoublesAndIsCapped() {
		supervisor = new ModuleSupervisor(mock(ModuleDiscovery.class), registry, props, mock(CoreGrpcServer.class));
		assertThat(supervisor.backoffMillis(0)).isEqualTo(100);
		assertThat(supervisor.backoffMillis(1)).isEqualTo(200);
		assertThat(supervisor.backoffMillis(2)).isEqualTo(400);
		assertThat(supervisor.backoffMillis(3)).isEqualTo(400);
		assertThat(supervisor.backoffMillis(40)).isEqualTo(400);
		supervisor = null;
	}
}
