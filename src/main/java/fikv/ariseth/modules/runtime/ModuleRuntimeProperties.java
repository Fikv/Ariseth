package fikv.ariseth.modules.runtime;

import java.time.Duration;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * Runtime knobs of the module host ({@code ariseth.modules.*}): process supervision, restart policy,
 * gateway deadline and the CoreService port. Values and their meaning are documented in
 * docs/modules/lifecycle.md. Static discovery settings live in {@link fikv.ariseth.modules.ModulesProperties}.
 */
@ConfigurationProperties(prefix = "ariseth.modules")
public class ModuleRuntimeProperties {

	/** Port of the CoreService gRPC server on 127.0.0.1; 0 = ephemeral. */
	private int corePort = 0;

	/** Max time from spawn until Health reports SERVING. */
	private Duration startupTimeout = Duration.ofSeconds(30);

	/** Interval between Health polls while waiting for SERVING. */
	private Duration startupPollInterval = Duration.ofMillis(200);

	/** Interval of the periodic Health check of an ACTIVE module. */
	private Duration healthInterval = Duration.ofSeconds(10);

	/** Deadline of a single Health / Describe call. */
	private Duration healthTimeout = Duration.ofSeconds(3);

	/** Consecutive failed periodic health checks that trigger a restart. */
	private int healthFailureThreshold = 3;

	/** Time to wait for children after destroy() before destroyForcibly(). */
	private Duration shutdownTimeout = Duration.ofSeconds(10);

	private final Restart restart = new Restart();

	private final Gateway gateway = new Gateway();

	public int getCorePort() {
		return corePort;
	}

	public void setCorePort(int corePort) {
		this.corePort = corePort;
	}

	public Duration getStartupTimeout() {
		return startupTimeout;
	}

	public void setStartupTimeout(Duration startupTimeout) {
		this.startupTimeout = startupTimeout;
	}

	public Duration getStartupPollInterval() {
		return startupPollInterval;
	}

	public void setStartupPollInterval(Duration startupPollInterval) {
		this.startupPollInterval = startupPollInterval;
	}

	public Duration getHealthInterval() {
		return healthInterval;
	}

	public void setHealthInterval(Duration healthInterval) {
		this.healthInterval = healthInterval;
	}

	public Duration getHealthTimeout() {
		return healthTimeout;
	}

	public void setHealthTimeout(Duration healthTimeout) {
		this.healthTimeout = healthTimeout;
	}

	public int getHealthFailureThreshold() {
		return healthFailureThreshold;
	}

	public void setHealthFailureThreshold(int healthFailureThreshold) {
		this.healthFailureThreshold = healthFailureThreshold;
	}

	public Duration getShutdownTimeout() {
		return shutdownTimeout;
	}

	public void setShutdownTimeout(Duration shutdownTimeout) {
		this.shutdownTimeout = shutdownTimeout;
	}

	public Restart getRestart() {
		return restart;
	}

	public Gateway getGateway() {
		return gateway;
	}

	/** Restart policy: exponential backoff, at most {@code maxRestarts} restarts within {@code window}. */
	public static class Restart {

		private Duration initialBackoff = Duration.ofSeconds(1);

		private Duration maxBackoff = Duration.ofSeconds(60);

		private int maxRestarts = 5;

		private Duration window = Duration.ofMinutes(10);

		public Duration getInitialBackoff() {
			return initialBackoff;
		}

		public void setInitialBackoff(Duration initialBackoff) {
			this.initialBackoff = initialBackoff;
		}

		public Duration getMaxBackoff() {
			return maxBackoff;
		}

		public void setMaxBackoff(Duration maxBackoff) {
			this.maxBackoff = maxBackoff;
		}

		public int getMaxRestarts() {
			return maxRestarts;
		}

		public void setMaxRestarts(int maxRestarts) {
			this.maxRestarts = maxRestarts;
		}

		public Duration getWindow() {
			return window;
		}

		public void setWindow(Duration window) {
			this.window = window;
		}
	}

	/** Gateway {@code /api/modules/{id}/**} settings. */
	public static class Gateway {

		/** Deadline of one Handle call; exceeded = 504. */
		private Duration timeout = Duration.ofSeconds(30);

		/** How long a call token stays valid after its Handle call finished. */
		private Duration callTokenGrace = Duration.ofSeconds(5);

		/** Max request body forwarded to a module; larger = 413. */
		private int maxBodyBytes = 10 * 1024 * 1024;

		public Duration getTimeout() {
			return timeout;
		}

		public void setTimeout(Duration timeout) {
			this.timeout = timeout;
		}

		public Duration getCallTokenGrace() {
			return callTokenGrace;
		}

		public void setCallTokenGrace(Duration callTokenGrace) {
			this.callTokenGrace = callTokenGrace;
		}

		public int getMaxBodyBytes() {
			return maxBodyBytes;
		}

		public void setMaxBodyBytes(int maxBodyBytes) {
			this.maxBodyBytes = maxBodyBytes;
		}
	}
}
