package fikv.ariseth.modules.runtime;

/** Runtime state of a discovered module (docs/modules/lifecycle.md). */
public enum ModuleState {
	/** First spawn, waiting for Health SERVING. */
	STARTING,
	/** Healthy; listed, routed and its UI served. */
	ACTIVE,
	/** Crashed or unhealthy; waiting for / running a restart attempt. */
	RESTARTING,
	/** Restart limit reached; stays failed until Ariseth restarts. */
	FAILED,
	/** Ariseth is shutting down. */
	STOPPED
}
