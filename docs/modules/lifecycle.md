# Module lifecycle

Implemented by:

- `fikv.ariseth.modules.discovery.ModuleDiscovery` (discover, validate)
- `fikv.ariseth.modules.runtime.ModuleSupervisor` (spawn, health, restart, shutdown)

Modules are installed, upgraded and removed **only by changing files and restarting Ariseth**. There is no runtime install or uninstall and no admin UI.

```
 discover ─▶ validate ─▶ spawn ─▶ health ─▶ ACTIVE
                │           ▲        │         │ process exit / health failure
                ▼           │        ▼         ▼
            REJECTED        └─ RESTARTING (backoff) ──▶ FAILED (limit reached)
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

The supervisor is a Spring `SmartLifecycle` in phase `DEFAULT_PHASE - 512`. It starts **after** the embedded web server is serving and stops **before** it. Its `start()` only runs discovery and schedules work on its own daemon threads, so it never blocks or fails core startup. Any error in it is logged and Ariseth continues with zero modules.

If at least one module passed validation, Ariseth first starts `CoreService` on `127.0.0.1:${ariseth.modules.core-port}` (default `0` = ephemeral port). Then, for each valid module, Ariseth:

- picks a free port on `127.0.0.1`
- creates a fresh random 256-bit `ARISETH_MODULE_TOKEN`
- starts the backend:

```
<java.home>/bin/java -jar <abs jar> <backend.args…>
  cwd: <package dir>
  env: PATH, HOME, LANG, LC_ALL, TZ, TMPDIR, TEMP, TMP, JAVA_HOME, SYSTEMROOT, USER (copied from Ariseth if set)
       + backend.env
       + ARISETH_MODULE_ID, ARISETH_MODULE_PORT, ARISETH_CORE_ADDR=127.0.0.1:<core port>, ARISETH_MODULE_TOKEN
```

- The `java` executable is the one running Ariseth: `java.home/bin/java`, or `ProcessHandle.current().info().command()` as a fallback.
- No other part of Ariseth's environment is passed on. In particular, `DB_*`, `JWT_SECRET` and Dropbox keys never reach a module.
- `JAVA_OPTS` is not passed either. A module that needs JVM flags uses `backend.args` only for program arguments, so it should set JVM options in its jar manifest or code.
- The child's stdout and stderr go to the Ariseth log through logger `fikv.ariseth.modules.output`, one line at a time, prefixed with `[module <id>]` (stdout at INFO, stderr at WARN).
- The module is now **STARTING** on its first spawn, or **RESTARTING** on later ones.

## 4. Health

Ariseth opens a plaintext gRPC channel to `127.0.0.1:$ARISETH_MODULE_PORT` and polls `ModuleService.Health` every `startup-poll-interval`.

- **First `SERVING`:** Ariseth calls `Describe`.
  - The returned `id` must equal the manifest id, otherwise the attempt fails.
  - A different `version` only logs a warning.
  - The module then becomes **ACTIVE**: it appears in `GET /api/modules`, the gateway routes to it, and its UI is served.
- **No `SERVING` within `startup-timeout`, or the process exits first:** this counts as a failure (step 5), and the process is stopped.

## 5. Active, restart with backoff, failed

While ACTIVE, Ariseth watches the process (`Process.onExit`) and calls `Health` every `health-interval`.

- **Process exits, or `health-failure-threshold` consecutive health checks fail** (error, timeout or not `SERVING`):
  - The module leaves ACTIVE at once and becomes **RESTARTING**: the gateway returns 503, and the UI and the `/api/modules` entry are withdrawn.
  - Its module token is revoked and its channel closed. A still-running process is stopped (`destroy()`, then `destroyForcibly()` after `shutdown-timeout`).
  - Ariseth respawns it after a backoff of `initial-backoff × 2^n`, capped at `max-backoff`. Here `n` is the number of restarts already inside the window. Every respawn gets a new port and a new token.
- **Restart limit:**
  - At most `restart.max-restarts` restarts are allowed within a sliding `restart.window`.
  - The next failure after that marks the module **FAILED**, with exactly one ERROR log line naming the module and the last reason.
  - It stays FAILED until Ariseth restarts.
  - Restarts older than the window no longer count, so a module that stays healthy long enough gets its full budget back.
- **During any of this:** other modules and the core are never affected.

## 6. Shutdown

On Ariseth shutdown (Spring context close or SIGTERM), the supervisor:

1. marks every module **STOPPED** and revokes its token
2. sends `destroy()` (SIGTERM) to every child **and its descendants**
3. waits up to `shutdown-timeout` in total
4. sends `destroyForcibly()` (SIGKILL) to whatever is still alive, and waits briefly for it
5. stops `CoreService`

A JVM shutdown hook, registered when the first module is spawned, runs the same terminate routine as a safety net, so no orphan processes remain even if the context is not closed cleanly. The child should exit promptly on SIGTERM.

## Settings and defaults

All settings are under `ariseth.modules.*`. Durations accept `500ms`, `30s`, `10m`.

| Property | Env var | Default | Meaning |
|---|---|---|---|
| `core-port` | `ARISETH_MODULES_CORE_PORT` | `0` | CoreService port on 127.0.0.1 (0 = ephemeral) |
| `startup-timeout` | `ARISETH_MODULES_STARTUP_TIMEOUT` | `30s` | spawn → first `SERVING` |
| `startup-poll-interval` | (property only) | `200ms` | Health poll interval while starting |
| `health-interval` | `ARISETH_MODULES_HEALTH_INTERVAL` | `10s` | periodic Health check while ACTIVE |
| `health-timeout` | `ARISETH_MODULES_HEALTH_TIMEOUT` | `3s` | deadline of one Health/Describe call |
| `health-failure-threshold` | `ARISETH_MODULES_HEALTH_FAILURE_THRESHOLD` | `3` | consecutive failed checks before a restart |
| `restart.initial-backoff` | `ARISETH_MODULES_RESTART_INITIAL_BACKOFF` | `1s` | first restart delay, doubled each time |
| `restart.max-backoff` | `ARISETH_MODULES_RESTART_MAX_BACKOFF` | `60s` | backoff cap |
| `restart.max-restarts` | `ARISETH_MODULES_RESTART_MAX_RESTARTS` | `5` | restarts allowed within the window |
| `restart.window` | `ARISETH_MODULES_RESTART_WINDOW` | `10m` | sliding window for the restart count |
| `shutdown-timeout` | `ARISETH_MODULES_SHUTDOWN_TIMEOUT` | `10s` | SIGTERM → SIGKILL grace on shutdown and when killing an unhealthy child |
| `gateway.timeout` | `ARISETH_MODULES_GATEWAY_TIMEOUT` | `30s` | deadline of one `Handle` call (504 above it) |
| `gateway.max-body-bytes` | `ARISETH_MODULES_GATEWAY_MAX_BODY_BYTES` | `10485760` | request body limit (413 above it) |
| `gateway.call-token-grace` | (property only) | `5s` | how long a call token stays valid after its `Handle` call ended |

With the defaults, a module that crashes at once is spawned 6 times (after 1 s, 2 s, 4 s, 8 s and 16 s) and is FAILED about 31 s after its first start.

## Summary of states

| State | In `/api/modules` | Gateway | UI files |
|---|---|---|---|
| REJECTED (never registered) | no | 404 | 404 |
| STARTING / RESTARTING | no | 503 | 404 |
| ACTIVE (license not expired) | yes | forwarded | served with a valid ticket |
| FAILED | no | 404 | 404 |
| STOPPED (shutting down) | no | 503 | 404 |

A license that expires while Ariseth runs withdraws the module from `/api/modules` and from UI serving at once. The backend keeps running until the next restart, when discovery rejects it.
