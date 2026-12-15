# Ariseth modules: write, build, package, license, install

A module is a folder that an operator drops next to Ariseth. After a restart, its sidebar entries, pages, slot widgets (dashboard card, settings section, day context) and backend API are live, and Ariseth itself is not rebuilt. Each module runs as its own child process, talks to Ariseth over gRPC on `127.0.0.1`, never sees the user's JWT, and can only use the core capabilities it declared.

This page walks through the whole path and ends with a step-by-step end-to-end check. The linked documents are the source of truth for the details.

## Reference documents

| Document | Covers |
|---|---|
| [package-format.md](package-format.md) | Package layout, where Ariseth looks, validation order, every `module.yaml` field, a complete example |
| [rpc.md](rpc.md) | `ModuleService` and `CoreService` RPCs, process environment, gateway mapping, call metadata, errors |
| [license-format.md](license-format.md) | Ed25519 license payload and encoding, verification rules, public-key config, dev tools |
| [security-model.md](security-model.md) | Trust boundaries: no JWT for modules, capability checks, localhost only, UI tickets, header allowlists |
| [lifecycle.md](lifecycle.md) | Discover, validate, spawn, health, restart with backoff, shutdown, all runtime settings |
| [versioning.md](versioning.md) | Ariseth version, compat-range grammar, proto evolution rules |
| [frontend.md](frontend.md) | Native Federation remotes, slot contracts, `@ariseth/ui`, `@ariseth/sdk`, icon allowlist, badges. *Host, libraries and specs are in place; Native Federation install/bootstrap is still pending (see its last section).* |
| Protos | `src/main/proto/ariseth/module/v1/module_service.proto`, `core_service.proto` |
| Example | `examples/hello-module/` (backend, remote, manifest, `build.sh`) |

## 1. Write a module

A package has three parts. `examples/hello-module` is a complete, neutral template for all of them.

```
examples/hello-module/
├── module.yaml          manifest
├── server/              Java 21 gRPC backend (standalone Gradle build, one fat jar)
├── ui/                  Angular 17.3 Native Federation remote (standalone workspace)
└── build.sh             builds and packages everything into dist/
```

### Manifest

Start from `examples/hello-module/module.yaml`. Change `id`, `name`, `license_feature`, `capabilities`, `nav` and `slots`. All field rules are in [package-format.md](package-format.md). The `id` is the URL namespace: `/m/{id}` for pages, `/api/modules/{id}` for the gateway, `/modules/{id}/ui` for UI files. Every `nav[].route` must be `/m/{id}` or start with `/m/{id}/`.

### Backend

- Implement `ModuleService` (`Describe`, `Health`, `Handle`, and optionally `Subscribe`) from `src/main/proto/ariseth/module/v1/module_service.proto`. The example compiles the protos in place from `../../../src/main/proto`. A vendor outside this repo copies the `.proto` files unchanged.
- Serve on **`127.0.0.1:$ARISETH_MODULE_PORT` only**. Ariseth also passes `ARISETH_MODULE_ID`, `ARISETH_CORE_ADDR` and `ARISETH_MODULE_TOKEN` ([rpc.md](rpc.md)).
- `Describe` must return the manifest `id`. `Health` must return `SERVING` within `startup-timeout` (default 30 s) of the spawn ([lifecycle.md](lifecycle.md)).
- Ship one executable jar: Ariseth runs `java -jar <jar>`. The example uses the Gradle shadow plugin.
- Exit promptly on SIGTERM. Ariseth sends SIGKILL after `shutdown-timeout`.

`Handle` receives one gateway request: method, sub-path, query, filtered headers, body and a `UserContext` (`user_id`, `locale`, `timezone`, `call_token`). It returns status, headers and body. Only `Content-Type`, `Content-Disposition`, `Cache-Control`, `ETag`, `Last-Modified` and `Location` reach the browser ([security-model.md](security-model.md)).

### Calling back into Ariseth

To act for the user, call `CoreService` at `ARISETH_CORE_ADDR` with two metadata entries:

- `x-ariseth-module-token`: the `ARISETH_MODULE_TOKEN` you were spawned with
- `x-ariseth-call-token`: `UserContext.call_token` of the request you are serving

Each RPC needs a capability you declared in `capabilities`: `tasks.create` for `CreateTask`, `user.profile.read` for `GetUserProfile`. Without the capability, the call fails with `PERMISSION_DENIED`. The call token is short-lived, so make core calls while you are serving the `Handle` call, not later.

### UI

- Build a Native Federation **remote** that exposes every `slots[].exposed` entry. The slot inputs are listed in [frontend.md](frontend.md). In the example:
  - `./Page` exports `routes` (named and default export) and the page component. The routes are mounted under `/m/{id}`.
  - `./DashboardCard` and `./DayContext` export a standalone component (named and default export).
  - `day-context` receives the selected day as the `date` input (`YYYY-MM-DD`).
- Share `@angular/core`, `@angular/common`, `@angular/router`, `@ariseth/ui` and `@ariseth/sdk` as strict singletons, **at exactly the host's versions**. Then the remote runs on the host's instances, and `@ariseth/sdk` has a single context. Use the same pinned `@angular-architects/native-federation` version as `ariseth-web`.
- Consume the libraries from the host build output, `ariseth-web/dist/ariseth-ui` and `ariseth-web/dist/ariseth-sdk` (`ng build ariseth-ui`, `ng build ariseth-sdk`). The example uses `file:` dependencies plus `preserveSymlinks`, so the libraries resolve Angular from the remote's own `node_modules`.
- Call your backend only through the SDK `ModuleGateway` (`get`, `post`, … on paths relative to `/api/modules/{id}`). The host adds auth plus the locale and timezone headers. Never read or forward tokens yourself.
- The repo root `.gitignore` ignores `*.js`. The example keeps `federation.config.js` tracked with a negation in `examples/hello-module/ui/.gitignore`.
- Design rules: flat opaque surfaces with even outlines, the host's CSS variables (`--card`, `--raised`, `--line`, `--text`, `--sub`, `--radius-md`, …) and `@ariseth/ui` components. No one-sided colour stripes, translucent tints, glass, blur or glow.

### What hello-module does

| Gateway call | Module behaviour |
|---|---|
| `GET /api/modules/hello/hello` | `{message, userId, locale, timezone, at}` built by the backend |
| `POST /api/modules/hello/tasks` | `CoreService.CreateTask` titled `Hello from module`, returns the created task (`201`) |
| `GET /api/modules/hello/profile` | `CoreService.GetUserProfile` |
| `GET /api/modules/hello/badges` | `{"greetings": 1}`, the value of the sidebar badge key `greetings` |
| anything else | `404` JSON |

A `CoreService` error is mapped to HTTP: `PERMISSION_DENIED` → 403, `UNAUTHENTICATED` → 401, `INVALID_ARGUMENT` → 400, `NOT_FOUND` → 404, `UNAVAILABLE` / `DEADLINE_EXCEEDED` → 503, anything else → 502. Unexpected exceptions return 500 and print one `[hello] Handle … failed` line on stderr. Ariseth logs it under `[module hello]`. `Subscribe` emits a single event and completes.

UI: `./Page` is a card with a stat and two buttons. **Say hello** shows the `/hello` response, and **Create task** shows the created task. `./DashboardCard` is a card with a stat of the `/badges` value. `./DayContext` shows the selected date.

## 2. Build and package

```sh
sh examples/hello-module/build.sh            # from the repo root, or ./build.sh inside the folder
sh examples/hello-module/build.sh --help     # all options
```

Requirements: Java 21, Node 18.13+ or 20 with npm, and `zip` (or `python3`).

The script:

1. Builds `@ariseth/ui` and `@ariseth/sdk` into `ariseth-web/dist` if they are missing, or always with `--rebuild-libs` (use it after pulling a newer host) (`npm ci` + `ng build ariseth-ui` / `ng build ariseth-sdk` in `ariseth-web`).
2. Runs the backend tests and builds the fat jar with the root wrapper: `sh ./gradlew -p examples/hello-module/server test shadowJar`.
3. Installs and builds the remote in `examples/hello-module/ui` (`npm install`, `npm run build`). It stops if the remote's Native Federation version differs from the host's.
4. Assembles the package and the zip:

```
examples/hello-module/dist/
├── hello/
│   ├── module.yaml
│   ├── server/hello-module.jar
│   └── ui/remoteEntry.json  + chunks
└── hello.zip                (the hello/ folder, never containing a license)
```

`dist/hello` is the installable package ([package-format.md](package-format.md)). `--jar-only` builds and tests only the backend and needs no npm. Each run deletes and recreates `dist/`, **including a license you put there**, so issue the license after building.

`examples/hello-module/.gitignore` excludes `dist/`, `build/`, `node_modules/`, `*.lic`, `*.pem` and `*.key`. The example is not built in CI.

## 3. License

Licenses are Ed25519-signed and verified offline ([license-format.md](license-format.md)). For development:

```sh
# once per machine, at the repo root: writes .dev-keys/private.pem + public.txt (git-ignored)
sh ./gradlew modulesDevKeygen
# prints: ARISETH_LICENSE_PUBLIC_KEY=MCowBQYDK2VwAyEA…

# issue a license for the package
sh ./gradlew modulesDevLicense -Pcustomer=Dev -Pfeatures=hello -Pexpires=2027-12-31 \
    -Pout="$PWD/examples/hello-module/dist/hello/license.lic"
# optional: -PinstanceId=my-laptop   (then also set ARISETH_INSTANCE_ID=my-laptop)
```

`build.sh -l` does the same as its last step. It uses the environment variables `HELLO_LICENSE_CUSTOMER` (default `Dev`), `HELLO_LICENSE_FEATURES` (`hello`), `HELLO_LICENSE_EXPIRES` (`2027-12-31`), `HELLO_LICENSE_INSTANCE_ID` and `HELLO_LICENSE_OUT` (`dist/hello/license.lic`).

**Never commit a private key, and never ship dev keys to customers.** A vendor signs production licenses with its own offline key. Ariseth only ever holds the public key.

## 4. Install

1. Put the package folder where Ariseth looks for it, with `license.lic` inside it (or next to it via `ARISETH_MODULES_EXTRA_N_LICENSE`).
2. Set the public key, plus anything else from the table below.
3. Restart Ariseth. Modules are only discovered at startup.

| Setting | Env var | Notes |
|---|---|---|
| modules directory | `ARISETH_MODULES_DIR` | default `/opt/ariseth/modules`. Every immediate subdirectory is one package. |
| extra package | `ARISETH_MODULES_EXTRA_0_PATH` (`_1_`, …) | a package folder anywhere on disk |
| extra package license | `ARISETH_MODULES_EXTRA_0_LICENSE` | default `<path>/license.lic` |
| public key | `ARISETH_LICENSE_PUBLIC_KEY` | the line printed by `modulesDevKeygen`. **Empty = no module is loaded.** |
| instance id | `ARISETH_INSTANCE_ID` | only if the license has an `instance_id` |
| SPA origins | `ARISETH_CORS_ORIGINS` | default `http://localhost:4200,http://localhost:4000`. Add your frontend origin if it differs. |
| Docker host dir | `ARISETH_MODULES_HOST_DIR` | `docker-compose.yml` mounts it read-only at `/opt/ariseth/modules` (default `./modules`) |

Every rejected package logs exactly one line, `Module rejected [<path>]: <reason>`, and never affects the core or other modules. Runtime states and restarts are described in [lifecycle.md](lifecycle.md).

---

## 5. End-to-end check (AC24)

Run these from the repo root against a normal local setup: Postgres up (`make db-up`), backend, frontend. Each step says what you should see.

### Step 1: keypair, package, license

```sh
sh ./gradlew modulesDevKeygen                 # once; copy the printed ARISETH_LICENSE_PUBLIC_KEY=… line
sh examples/hello-module/build.sh
sh ./gradlew modulesDevLicense -Pcustomer=Dev -Pfeatures=hello -Pexpires=2027-12-31 \
    -Pout="$PWD/examples/hello-module/dist/hello/license.lic"
git status --short --ignored .dev-keys examples/hello-module/dist   # both listed as ignored (!!), never staged
```

Expected: `examples/hello-module/dist/hello/` contains `module.yaml`, `server/hello-module.jar`, `ui/remoteEntry.json` plus chunks, and `license.lic`.

### Step 2: install, configure, restart

**Local backend.** Add the variables to your untracked `.env` (`make run` loads it) or export them in the shell that runs the backend:

```sh
ARISETH_LICENSE_PUBLIC_KEY=MCowBQYDK2VwAyEA…                       # from step 1
ARISETH_MODULES_DIR=/abs/path/to/repo/examples/hello-module/dist    # dist/hello is the package
# or, instead of ARISETH_MODULES_DIR:
# ARISETH_MODULES_EXTRA_0_PATH=/abs/path/to/repo/examples/hello-module/dist/hello
# only if the frontend origin is not :4200 / :4000:
# ARISETH_CORS_ORIGINS=http://localhost:4200,http://localhost:4000
```

Restart the backend (`make run`, or `sh ./gradlew bootRun`). Start the frontend (`make web-start`, or `npm run serve:ssr:ariseth-web` after a build).

**Docker.** Point the host modules dir at the build output (git-ignored, so the jar and license can't be committed by accident) and recreate the app container:

```sh
# in .env:
#   ARISETH_LICENSE_PUBLIC_KEY=…
#   ARISETH_MODULES_HOST_DIR=./examples/hello-module/dist      (dist/hello is the package)
docker compose up -d --force-recreate app
```

If you use a separate modules folder instead, keep it **outside the repository**. The repo root `.gitignore` ignores neither `modules/` nor `*.lic`.

Expected in the backend log: `[module hello] [hello] ModuleService listening on 127.0.0.1:<port> id=hello`. There is no `Module rejected` line for hello. `GET /api/modules` (signed in) returns one entry with `"id":"hello"`.

### Step 3: sidebar

Sign in. Expected: a top-level **Hello** entry (**Cześć** in Polish; the label switches with the language) with the `hand` icon and badge `1` (from `GET /api/modules/hello/badges`).

### Step 4: module page

Click **Hello**, or open `/m/hello`. Expected: the remote page renders inside the shell, a card with a "Successful calls" stat and the buttons **Say hello** and **Create task**. The **Hello** sidebar entry is active.

### Step 5: dashboard card

Open the home page. Expected: the module slot row shows the **Hello module** card with a **Greetings** stat of `1`.

### Step 6: round-trip

On `/m/hello`:

- Click **Say hello**. Expected: the card shows `Hello from the hello-module backend · user <your id> · <pl|en> · <your time zone> · <timestamp>`. This text is produced by the module backend and comes back through `/api/modules/hello/hello`.
- Click **Create task**. Expected: `#<id> Hello from module (todo)`.
- Open **Tasks**. Expected: the task **Hello from module** is in the signed-in user's list.

### Step 7: expired license

Issue a license that has already expired, over the existing one, then restart:

```sh
sh ./gradlew modulesDevLicense -Pcustomer=Dev -Pfeatures=hello -Pexpires=2020-01-01 \
    -Pout="$PWD/examples/hello-module/dist/hello/license.lic"
# Docker: docker compose up -d --force-recreate app
```

Restart the backend and reload the frontend. Expected:

- the log line `Module rejected [<…>/hello]: license expired 2020-01-01`, and no `[module hello]` output
- `GET /api/modules` returns `[]`
- no **Hello** sidebar entry, no dashboard card, and `/m/hello` shows the "module not available" state
- `GET /api/modules/hello/hello` returns `404`
- login, Tasks, Journal, Planner and the other core pages work as before. The task created in step 6 is still there.

To go back, issue a valid license again (step 1) and restart.

### Quick backend-only check

Without the frontend libraries, you can still check the backend contract:

```sh
sh examples/hello-module/build.sh --jar-only            # runs HelloModuleServiceTest, builds the jar
ARISETH_MODULE_PORT=50071 java -jar examples/hello-module/server/build/libs/hello-module.jar
# prints: [hello] ModuleService listening on 127.0.0.1:50071 id=hello   (Ctrl+C to stop)
```

## Troubleshooting

| Log or symptom | Cause |
|---|---|
| one warn line about the public key, and no modules | `ARISETH_LICENSE_PUBLIC_KEY` is empty or not decodable |
| `Module rejected [...]: license file missing: ...` | no `license.lic` in the package. `build.sh` wipes `dist/`, so issue the license after building. |
| `signature invalid` | the license was signed by a different key than the configured public key |
| `license does not cover feature hello` / `instance id mismatch` | wrong `-Pfeatures` / `-PinstanceId`, or `ARISETH_INSTANCE_ID` is not set |
| `requires ariseth >=0.0.1 <1.0.0, have …` | the core version is outside the module's compat range ([versioning.md](versioning.md)) |
| module never becomes active, then FAILED | the backend did not answer `Health` with `SERVING` in time, or it crashed. See `[module hello]` log lines. |
| page or card shows the module error panel | `remoteEntry.json` or a chunk failed to load (CORS origin, ticket expired, version mismatch of shared libraries). Retry fetches a fresh ticket. |
| gateway `503` | the module is restarting ([lifecycle.md](lifecycle.md)) |
| remote fails with a shared-version or singleton error after pulling a newer host | `ariseth-web/dist` holds libraries from an older host checkout. Run `build.sh --rebuild-libs`. |
| `build.sh`: `ariseth-web/package.json does not pin @angular-architects/native-federation` | the frontend module host is not in your checkout. Only `--jar-only` works without it. |
