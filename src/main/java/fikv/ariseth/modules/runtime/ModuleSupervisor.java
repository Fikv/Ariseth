package fikv.ariseth.modules.runtime;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.ThreadFactory;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.SmartLifecycle;
import org.springframework.stereotype.Component;

import fikv.ariseth.modules.core.CoreGrpcServer;
import fikv.ariseth.modules.discovery.DiscoveredModule;
import fikv.ariseth.modules.discovery.ModuleDiscovery;
import fikv.ariseth.modules.proto.v1.DescribeRequest;
import fikv.ariseth.modules.proto.v1.DescribeResponse;
import fikv.ariseth.modules.proto.v1.HealthRequest;
import fikv.ariseth.modules.proto.v1.HealthResponse;
import fikv.ariseth.modules.proto.v1.ModuleServiceGrpc;
import io.grpc.ManagedChannel;
import io.grpc.StatusRuntimeException;
import io.grpc.netty.shaded.io.grpc.netty.NettyChannelBuilder;

/**
 * Spawns and supervises module backends (docs/modules/lifecycle.md, steps 3-6).
 *
 * <p>Runs as a {@link SmartLifecycle} in a phase after the embedded web server has started, so the core
 * is already serving when modules come up, and stops before the web server stops. Starting never blocks
 * on a module and never throws: every spawn, health and restart step runs on the supervisor's own
 * daemon threads and failures are logged.
 *
 * <p>Per module: free 127.0.0.1 port, fresh 256-bit module token, {@code java -jar <jar> <args>} with a
 * minimal environment, Health polled until SERVING, Describe id checked, then ACTIVE. Process exit or
 * repeated health failures trigger a restart with exponential backoff; more than
 * {@code restart.max-restarts} restarts within {@code restart.window} marks the module FAILED.
 */
@Component
public class ModuleSupervisor implements SmartLifecycle {

	private static final Logger log = LoggerFactory.getLogger(ModuleSupervisor.class);
	private static final Logger output = LoggerFactory.getLogger("fikv.ariseth.modules.output");

	/** After WebServerStartStopLifecycle (DEFAULT_PHASE - 2048) and graceful shutdown (DEFAULT_PHASE - 1024). */
	public static final int PHASE = SmartLifecycle.DEFAULT_PHASE - 512;

	/** Variables copied from Ariseth's own environment into a child; everything else (DB, JWT secrets) is withheld. */
	private static final List<String> INHERITED_ENV = List.of("PATH", "HOME", "LANG", "LC_ALL", "TZ", "TMPDIR", "TEMP",
			"TMP", "JAVA_HOME", "SYSTEMROOT", "USER");

	private final ModuleDiscovery discovery;
	private final ModuleRegistry registry;
	private final ModuleRuntimeProperties props;
	private final CoreGrpcServer coreServer;

	private final Map<String, Supervised> supervised = new ConcurrentHashMap<>();
	private final Set<Process> live = ConcurrentHashMap.newKeySet();

	private volatile boolean running;
	private volatile boolean stopping;
	private volatile ScheduledExecutorService exec;
	private volatile Thread shutdownHook;
	private volatile int corePort = -1;

	public ModuleSupervisor(ModuleDiscovery discovery, ModuleRegistry registry, ModuleRuntimeProperties props,
			CoreGrpcServer coreServer) {
		this.discovery = discovery;
		this.registry = registry;
		this.props = props;
		this.coreServer = coreServer;
	}

	/** Mutable supervision state of one module; guarded by its own monitor. */
	private static final class Supervised {

		final ModuleHandle handle;
		int generation;
		Process process;
		ScheduledFuture<?> healthTask;
		int healthFailures;
		final Deque<Instant> restarts = new ArrayDeque<>();

		Supervised(ModuleHandle handle) {
			this.handle = handle;
		}
	}

	// ------------------------------------------------------------------ lifecycle

	@Override
	public int getPhase() {
		return PHASE;
	}

	@Override
	public boolean isRunning() {
		return running;
	}

	@Override
	public void start() {
		running = true;
		stopping = false;
		try {
			startModules(discovery.discover());
		} catch (Throwable t) {
			log.error("Module supervisor failed to start; continuing with zero modules", t);
		}
	}

	/** Starts supervision of the given modules (normally the discovery result). Never throws. */
	void startModules(List<DiscoveredModule> modules) {
		if (modules.isEmpty()) {
			return;
		}
		try {
			corePort = coreServer.start();
		} catch (Exception e) {
			log.error("CoreService could not be started; modules will run without core callbacks: {}", e.toString());
			corePort = 0;
		}
		AtomicInteger n = new AtomicInteger();
		ThreadFactory tf = r -> {
			Thread t = new Thread(r, "module-supervisor-" + n.incrementAndGet());
			t.setDaemon(true);
			return t;
		};
		exec = Executors.newScheduledThreadPool(Math.max(2, modules.size() + 1), tf);
		installShutdownHook();
		for (DiscoveredModule m : modules) {
			Supervised s = new Supervised(registry.register(m));
			supervised.put(m.id(), s);
			exec.execute(() -> attempt(s));
		}
	}

	@Override
	public void stop() {
		if (!running) {
			return;
		}
		stopping = true;
		running = false;
		for (Supervised s : supervised.values()) {
			synchronized (s) {
				s.generation++;
				cancelHealth(s);
				s.handle.setState(ModuleState.STOPPED);
				s.handle.setModuleToken(null);
			}
		}
		terminateAll(new ArrayList<>(live), props.getShutdownTimeout());
		for (Supervised s : supervised.values()) {
			closeChannel(s.handle);
		}
		ScheduledExecutorService e = exec;
		if (e != null) {
			e.shutdownNow();
		}
		try {
			coreServer.stop();
		} catch (RuntimeException ex) {
			log.warn("CoreService stop failed: {}", ex.toString());
		}
		removeShutdownHook();
		if (!supervised.isEmpty()) {
			log.info("Module supervisor stopped; {} module process(es) terminated", supervised.size());
		}
	}

	/** Resolved CoreService port passed to children, -1 before start. */
	public int corePort() {
		return corePort;
	}

	// ------------------------------------------------------------------ spawn and health

	private void attempt(Supervised s) {
		ModuleHandle h = s.handle;
		DiscoveredModule m = h.module();
		int gen;
		String token = CallTokens.randomToken();
		int port;
		Process p;
		synchronized (s) {
			if (stopping) {
				return;
			}
			gen = ++s.generation;
			try {
				port = freePort();
				p = spawn(m, port, token);
			} catch (IOException | RuntimeException e) {
				failure(s, gen, "spawn failed: " + e.getMessage());
				return;
			}
			live.add(p);
			s.process = p;
			s.healthFailures = 0;
			h.setPid(p.pid());
			h.setModuleToken(token);
			closeChannel(h);
			h.setChannel(NettyChannelBuilder.forAddress("127.0.0.1", port).usePlaintext().build());
		}
		final int g = gen;
		final Process proc = p;
		p.onExit().thenRun(() -> {
			live.remove(proc);
			failure(s, g, "process exited with code " + proc.exitValue());
		});
		log.info("Module {} spawned (pid {}, port {})", m.id(), p.pid(), port);

		ManagedChannel ch = h.channel();
		if (!waitServing(s, g, ch, p)) {
			failure(s, g, "Health not SERVING within " + props.getStartupTimeout().toMillis() + " ms");
			return;
		}
		DescribeResponse d;
		try {
			d = ModuleServiceGrpc.newBlockingStub(ch)
					.withDeadlineAfter(props.getHealthTimeout().toMillis(), TimeUnit.MILLISECONDS)
					.describe(DescribeRequest.getDefaultInstance());
		} catch (StatusRuntimeException e) {
			failure(s, g, "Describe failed: " + e.getStatus().getCode());
			return;
		}
		if (!m.id().equals(d.getId())) {
			failure(s, g, "Describe returned id '" + d.getId() + "', expected '" + m.id() + "'");
			return;
		}
		if (!m.manifest().version().equals(d.getVersion())) {
			log.warn("Module {}: Describe version '{}' differs from manifest version '{}'", m.id(), d.getVersion(),
					m.manifest().version());
		}
		synchronized (s) {
			if (stopping || s.generation != g) {
				return;
			}
			h.setState(ModuleState.ACTIVE);
			long interval = props.getHealthInterval().toMillis();
			s.healthTask = exec.scheduleWithFixedDelay(() -> healthCheck(s, g), interval, interval, TimeUnit.MILLISECONDS);
		}
		log.info("Module {} ACTIVE", m.id());
	}

	private boolean waitServing(Supervised s, int gen, ManagedChannel ch, Process p) {
		long deadline = System.nanoTime() + props.getStartupTimeout().toNanos();
		ModuleServiceGrpc.ModuleServiceBlockingStub stub = ModuleServiceGrpc.newBlockingStub(ch);
		while (System.nanoTime() < deadline) {
			if (stopping || stale(s, gen) || !p.isAlive()) {
				return false;
			}
			try {
				HealthResponse r = stub.withDeadlineAfter(props.getHealthTimeout().toMillis(), TimeUnit.MILLISECONDS)
						.health(HealthRequest.getDefaultInstance());
				if (r.getStatus() == HealthResponse.ServingStatus.SERVING) {
					return true;
				}
			} catch (StatusRuntimeException ignored) {
				// not listening yet
			}
			try {
				Thread.sleep(props.getStartupPollInterval().toMillis());
			} catch (InterruptedException e) {
				Thread.currentThread().interrupt();
				return false;
			}
		}
		return false;
	}

	private void healthCheck(Supervised s, int gen) {
		if (stopping || stale(s, gen)) {
			return;
		}
		ManagedChannel ch = s.handle.channel();
		boolean ok = false;
		try {
			ok = ch != null && ModuleServiceGrpc.newBlockingStub(ch)
					.withDeadlineAfter(props.getHealthTimeout().toMillis(), TimeUnit.MILLISECONDS)
					.health(HealthRequest.getDefaultInstance())
					.getStatus() == HealthResponse.ServingStatus.SERVING;
		} catch (StatusRuntimeException ignored) {
			// counted below
		}
		int failures;
		synchronized (s) {
			if (stale(s, gen)) {
				return;
			}
			failures = ok ? (s.healthFailures = 0) : ++s.healthFailures;
		}
		if (failures >= props.getHealthFailureThreshold()) {
			failure(s, gen, "health check failed " + failures + " times in a row");
		}
	}

	private static boolean stale(Supervised s, int gen) {
		synchronized (s) {
			return s.generation != gen;
		}
	}

	// ------------------------------------------------------------------ failure and restart

	private void failure(Supervised s, int gen, String reason) {
		ModuleHandle h = s.handle;
		Process p;
		long backoff;
		int count;
		synchronized (s) {
			if (stopping || s.generation != gen) {
				return;
			}
			s.generation++;
			cancelHealth(s);
			h.setState(ModuleState.RESTARTING);
			h.setModuleToken(null);
			closeChannel(h);
			h.setPid(-1);
			p = s.process;
			s.process = null;

			Instant now = Instant.now();
			Instant windowStart = now.minus(props.getRestart().getWindow());
			while (!s.restarts.isEmpty() && s.restarts.peekFirst().isBefore(windowStart)) {
				s.restarts.pollFirst();
			}
			count = s.restarts.size();
			if (count >= props.getRestart().getMaxRestarts()) {
				h.setState(ModuleState.FAILED);
				backoff = -1;
			} else {
				backoff = backoffMillis(count);
				s.restarts.addLast(now);
			}
		}
		if (p != null && p.isAlive()) {
			Process dying = p;
			exec.execute(() -> terminateAll(List.of(dying), props.getShutdownTimeout()));
		}
		if (backoff < 0) {
			log.error("Module {} FAILED: {} (restart limit {} within {} reached); it stays failed until Ariseth restarts",
					h.id(), reason, props.getRestart().getMaxRestarts(), props.getRestart().getWindow());
			return;
		}
		log.warn("Module {} unavailable: {}; restart {}/{} in {} ms", h.id(), reason, count + 1,
				props.getRestart().getMaxRestarts(), backoff);
		try {
			exec.schedule(() -> attempt(s), backoff, TimeUnit.MILLISECONDS);
		} catch (RuntimeException e) {
			// executor shut down concurrently with stop()
		}
	}

	/** initial * 2^count, capped at max-backoff. */
	long backoffMillis(int count) {
		long initial = Math.max(1, props.getRestart().getInitialBackoff().toMillis());
		long max = Math.max(initial, props.getRestart().getMaxBackoff().toMillis());
		long b = initial << Math.min(count, 30);
		return b <= 0 || b > max ? max : b;
	}

	private static void cancelHealth(Supervised s) {
		if (s.healthTask != null) {
			s.healthTask.cancel(false);
			s.healthTask = null;
		}
	}

	private static void closeChannel(ModuleHandle h) {
		ManagedChannel ch = h.channel();
		if (ch != null) {
			ch.shutdownNow();
			h.setChannel(null);
		}
	}

	// ------------------------------------------------------------------ processes

	private Process spawn(DiscoveredModule m, int port, String token) throws IOException {
		List<String> cmd = new ArrayList<>();
		cmd.add(javaBinary());
		cmd.add("-jar");
		cmd.add(m.jar().toString());
		cmd.addAll(m.manifest().backend().args());
		ProcessBuilder pb = new ProcessBuilder(cmd).directory(m.packageDir().toFile());
		Map<String, String> env = pb.environment();
		Map<String, String> parent = Map.copyOf(env);
		env.clear();
		for (String k : INHERITED_ENV) {
			if (parent.containsKey(k)) {
				env.put(k, parent.get(k));
			}
		}
		env.putAll(m.manifest().backend().env());
		env.put("ARISETH_MODULE_ID", m.id());
		env.put("ARISETH_MODULE_PORT", Integer.toString(port));
		env.put("ARISETH_CORE_ADDR", "127.0.0.1:" + Math.max(corePort, 0));
		env.put("ARISETH_MODULE_TOKEN", token);
		Process p = pb.start();
		pipe(m.id(), p.getInputStream(), false);
		pipe(m.id(), p.getErrorStream(), true);
		return p;
	}

	/** The java executable of the running JVM. */
	static String javaBinary() {
		String home = System.getProperty("java.home");
		if (home != null) {
			boolean win = System.getProperty("os.name", "").toLowerCase().contains("win");
			Path bin = Path.of(home, "bin", win ? "java.exe" : "java");
			if (Files.isExecutable(bin)) {
				return bin.toString();
			}
		}
		return ProcessHandle.current().info().command().orElse("java");
	}

	private static void pipe(String id, InputStream in, boolean err) {
		Thread t = new Thread(() -> {
			try (BufferedReader r = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8))) {
				String line;
				while ((line = r.readLine()) != null) {
					if (err) {
						output.warn("[module {}] {}", id, line);
					} else {
						output.info("[module {}] {}", id, line);
					}
				}
			} catch (IOException ignored) {
				// stream closed when the process ends
			}
		}, "module-" + id + (err ? "-stderr" : "-stdout"));
		t.setDaemon(true);
		t.start();
	}

	static int freePort() throws IOException {
		try (ServerSocket s = new ServerSocket(0, 0, InetAddress.getLoopbackAddress())) {
			s.setReuseAddress(true);
			return s.getLocalPort();
		}
	}

	/**
	 * destroy() every process and its descendants, wait up to {@code timeout} in total, then destroyForcibly()
	 * whatever is still alive and wait briefly for it to go.
	 */
	static void terminateAll(List<Process> processes, Duration timeout) {
		List<ProcessHandle> all = new ArrayList<>();
		for (Process p : processes) {
			try {
				all.addAll(p.descendants().toList());
			} catch (RuntimeException ignored) {
				// process already gone
			}
			all.add(p.toHandle());
		}
		all.forEach(ProcessHandle::destroy);
		long deadline = System.nanoTime() + timeout.toNanos();
		for (ProcessHandle ph : all) {
			long left = deadline - System.nanoTime();
			if (left <= 0) {
				break;
			}
			try {
				ph.onExit().get(left, TimeUnit.NANOSECONDS);
			} catch (Exception ignored) {
				// timeout or interrupt: forced below
			}
		}
		List<ProcessHandle> forced = all.stream().filter(ProcessHandle::isAlive).toList();
		if (!forced.isEmpty()) {
			log.warn("{} module process(es) did not exit within {} ms; killing", forced.size(), timeout.toMillis());
			forced.forEach(ProcessHandle::destroyForcibly);
			for (ProcessHandle ph : forced) {
				try {
					ph.onExit().get(5, TimeUnit.SECONDS);
				} catch (Exception ignored) {
					// nothing more we can do
				}
			}
		}
	}

	private void installShutdownHook() {
		Thread hook = new Thread(() -> terminateAll(new ArrayList<>(live), props.getShutdownTimeout()),
				"module-supervisor-shutdown");
		try {
			Runtime.getRuntime().addShutdownHook(hook);
			shutdownHook = hook;
		} catch (IllegalStateException e) {
			// JVM already shutting down
		}
	}

	private void removeShutdownHook() {
		Thread hook = shutdownHook;
		shutdownHook = null;
		if (hook != null) {
			try {
				Runtime.getRuntime().removeShutdownHook(hook);
			} catch (IllegalStateException e) {
				// called from within shutdown: the hook runs anyway and finds nothing left
			}
		}
	}
}
