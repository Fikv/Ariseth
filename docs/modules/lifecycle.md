# Module lifecycle

> Initial version. It states the design. Discover and validate are implemented in `fikv.ariseth.modules.discovery.ModuleDiscovery`. Spawn, health, restart and shutdown are implemented by the runtime on top of it and must follow this document.

Modules are installed, upgraded and removed **only by changing files and restarting Ariseth**. There is no runtime install or uninstall and no admin UI.

```
 discover ─▶ validate ─▶ spawn ─▶ health ─▶ ACTIVE
                │           ▲        │         │ process exit / health failure
                ▼           │        ▼         ▼
            REJECTED        └── restart with backoff ──▶ FAILED (limit reached)
                                                    shutdown: every state ─▶ STOPPED
```

## 1. Discover

At startup, Ariseth lists the packages:

1. Every immediate, non-hidden subdirectory of `ariseth.modules.dir`, in folder-name order.
2. Then every `ariseth.modules.extra[]` entry, in index order.

If there are no packages, Ariseth logs one info line and continues with zero modules. If the public key is not configured, or cannot be decoded, it logs one warn line and continues with zero modules.

## 2. Validate

For each package, in order:

1. manifest
2. jar exists inside the package
3. compat range
4. license
5. unique id (first wins)

Each rejection logs exactly one line, `Module rejected [<path>]: <reason>`, and the package moves to **REJECTED**. Nothing in this phase throws, and nothing in it starts a process. See package-format.md, license-format.md and versioning.md.

## 3. Spawn

For each valid module, Ariseth:

- picks a free localhost port
- creates a fresh `ARISETH_MODULE_TOKEN`
- starts the backend:

```
java -jar <abs jar> <backend.args…>
  env: backend.env + ARISETH_MODULE_ID, ARISETH_MODULE_PORT, ARISETH_CORE_ADDR, ARISETH_MODULE_TOKEN
  cwd: <package dir>
```

The `java` executable is the one running Ariseth (`$JAVA_HOME/bin/java`). The child's stdout and stderr go to the Ariseth log, prefixed with the module id. The module is now **STARTING**.

## 4. Health

Ariseth connects to `127.0.0.1:$ARISETH_MODULE_PORT` and polls `ModuleService.Health` (and `Describe`, whose id and version must match the manifest).

- **First `SERVING`:** the module becomes **ACTIVE**. It then appears in `GET /api/modules`, the gateway routes to it, and its UI is served.
- **No `SERVING` within the startup timeout, or the process exits first:** this counts as a failure (step 5).

## 5. Active, restart with backoff, failed

While ACTIVE, Ariseth watches the process and polls `Health` periodically.

- **Process exits or health fails:** the module leaves ACTIVE at once. The gateway returns 503 and the UI and the `/api/modules` entry are withdrawn. Ariseth then restarts it after an exponential backoff (e.g. 1 s, 2 s, 4 s, … capped), with a new port and token.
- **Restart limit reached:** after a documented maximum number of consecutive failed restarts, the module is marked **FAILED** and one error line is logged. It stays FAILED until the next Ariseth restart. A module that stays healthy for a while resets its failure counter.
- **During any of this:** other modules and the core are never affected.

The runtime documents the exact backoff values and limits next to its implementation.

## 6. Shutdown

On Ariseth shutdown (Spring context close or SIGTERM), every child process:

1. is asked to stop gracefully (`Process.destroy()`, i.e. SIGTERM)
2. is force-killed (`destroyForcibly()`) once a documented timeout passes

Ariseth waits for all children before it exits, so no orphan processes remain. The child must exit promptly on SIGTERM.

## Summary of states

| State | In `/api/modules` | Gateway | UI files |
|---|---|---|---|
| REJECTED | no | 404 | 404 |
| STARTING / RESTARTING | no | 503 | 404 |
| ACTIVE | yes | forwarded | served with valid ticket |
| FAILED | no | 404 | 404 |
| STOPPED | no | n/a | n/a |
