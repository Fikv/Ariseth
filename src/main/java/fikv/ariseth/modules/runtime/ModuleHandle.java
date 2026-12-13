package fikv.ariseth.modules.runtime;

import java.security.MessageDigest;
import java.nio.charset.StandardCharsets;
import java.time.Instant;

import fikv.ariseth.modules.discovery.DiscoveredModule;
import io.grpc.ManagedChannel;

/**
 * Live view of one discovered module: its state, the gRPC channel to its backend and its current
 * per-spawn module token. Written by {@link ModuleSupervisor} (and by tests that plug in fake modules);
 * read by the gateway, the UI controller and CoreService. All fields are volatile; readers take a
 * snapshot of {@link #state()} and {@link #channel()} once per request.
 */
public class ModuleHandle {

	private final DiscoveredModule module;
	private volatile ModuleState state = ModuleState.STARTING;
	private volatile ManagedChannel channel;
	private volatile String moduleToken;
	private volatile long pid = -1;

	public ModuleHandle(DiscoveredModule module) {
		this.module = module;
	}

	public String id() {
		return module.id();
	}

	public DiscoveredModule module() {
		return module;
	}

	public ModuleState state() {
		return state;
	}

	public void setState(ModuleState state) {
		this.state = state;
	}

	public boolean isActive() {
		return state == ModuleState.ACTIVE;
	}

	/** The license verified at discovery has not expired since (a module never outlives its license). */
	public boolean isLicensed(Instant now) {
		return module.license() != null && module.license().expiresAt().isAfter(now);
	}

	/** ACTIVE and licensed: listed in /api/modules and its UI is served. */
	public boolean isServable(Instant now) {
		return isActive() && isLicensed(now);
	}

	/** Channel to the module backend; null while no backend is attached. */
	public ManagedChannel channel() {
		return channel;
	}

	public void setChannel(ManagedChannel channel) {
		this.channel = channel;
	}

	public void setModuleToken(String moduleToken) {
		this.moduleToken = moduleToken;
	}

	/** Constant-time comparison against the current module token. */
	public boolean tokenMatches(String candidate) {
		String current = moduleToken;
		if (current == null || candidate == null) {
			return false;
		}
		return MessageDigest.isEqual(current.getBytes(StandardCharsets.UTF_8), candidate.getBytes(StandardCharsets.UTF_8));
	}

	/** PID of the current backend process, -1 when none. */
	public long pid() {
		return pid;
	}

	void setPid(long pid) {
		this.pid = pid;
	}

	/** Convenience for tests and in-process modules: attach a channel and token and mark ACTIVE. */
	public void activate(ManagedChannel channel, String moduleToken) {
		this.channel = channel;
		this.moduleToken = moduleToken;
		this.state = ModuleState.ACTIVE;
	}
}
