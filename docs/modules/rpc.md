# gRPC contract (v1)

Source of truth: `src/main/proto/ariseth/module/v1/module_service.proto` and `core_service.proto`.

- package `ariseth.module.v1`
- Java package `fikv.ariseth.modules.proto.v1` (`java_multiple_files`)

The Ariseth build generates Java stubs on every `sh ./gradlew build/test`. protoc and the grpc-java plugin are pulled from Maven, so no manual step is needed. Module authors in Java can copy the `.proto` files into their own build. Other languages can generate from the same files.

All traffic is plaintext gRPC over `127.0.0.1`. Neither side ever listens on a non-loopback interface.

## Process environment

Ariseth starts the module backend as `java -jar <package>/<backend.jar> <backend.args…>`, with `backend.env` plus these variables. A manifest may not override them.

| Env var | Value | Use |
|---|---|---|
| `ARISETH_MODULE_ID` | the manifest `id` | Sanity check and logging. |
| `ARISETH_MODULE_PORT` | a free localhost port chosen by Ariseth | The module **must** serve `ModuleService` on `127.0.0.1:$ARISETH_MODULE_PORT`. |
| `ARISETH_CORE_ADDR` | `127.0.0.1:<port>` | Address of Ariseth's `CoreService`. |
| `ARISETH_MODULE_TOKEN` | random per-spawn secret | Send it as metadata `x-ariseth-module-token` on every `CoreService` call. It is regenerated on every (re)spawn. Never log it. |

## Shared messages

| Message | Fields |
|---|---|
| `UserContext` | `int64 user_id`, `string locale` (e.g. `pl`, `en`), `string timezone` (IANA, e.g. `Europe/Warsaw`), `string call_token` (opaque, short-lived, bound to this user and this request) |
| `Header` | `string name`, `string value` |

## ModuleService (implemented by the module)

| RPC | Request | Response | Semantics |
|---|---|---|---|
| `Describe` | `DescribeRequest{}` | `DescribeResponse{string id, string version, repeated string capabilities}` | Called after spawn. `id` and `version` must equal the manifest. `capabilities` is informational; the grant comes from the manifest. |
| `Health` | `HealthRequest{}` | `HealthResponse{ServingStatus status}` with enum `UNKNOWN=0`, `SERVING=1`, `NOT_SERVING=2` | Ariseth polls it. The module becomes active on the first `SERVING`. Failures while active trigger a restart (docs/modules/lifecycle.md). |
| `Handle` | `HandleRequest{string method, string path, string query, repeated Header headers, bytes body, UserContext user}` | `HandleResponse{int32 status, repeated Header headers, bytes body}` | One gateway HTTP request (below). |
| `Subscribe` | `SubscribeRequest{UserContext user, string topic}` | `stream ModuleEvent{string topic, bytes payload}` | Optional server stream. Return `UNIMPLEMENTED` if unsupported. |

### Gateway mapping for `Handle`

A browser request to `/api/modules/{id}/<sub-path>?<query>` by an authenticated user becomes:

| HandleRequest field | Value |
|---|---|
| `method` | HTTP method, upper case |
| `path` | `/<sub-path>` (always starts with `/`; `/` for the module root) |
| `query` | raw query string without `?` (may be empty) |
| `headers` | request headers **minus** `Authorization`, `Cookie` and hop-by-hop headers |
| `body` | raw request body bytes |
| `user` | `user_id`, `locale` and `timezone` of the authenticated caller, plus a fresh `call_token` |

`HandleResponse.status`, `body` and the allowed headers (content type and the module's own `X-*` headers; never `Set-Cookie` or hop-by-hop headers) are relayed unchanged. Gateway status codes produced by Ariseth itself:

- `401`: not authenticated
- `404`: unknown or inactive module
- `503`: module restarting or temporarily unavailable

## CoreService (implemented by Ariseth)

Listens on `127.0.0.1` at `ARISETH_CORE_ADDR`.

### Metadata keys

| Key | Required on | Value |
|---|---|---|
| `x-ariseth-module-token` | **every** CoreService call | The `ARISETH_MODULE_TOKEN` env var the module was spawned with. Identifies the calling module. |
| `x-ariseth-call-token` | user-scoped calls (all RPCs below) | `UserContext.call_token` of the `Handle` (or `Subscribe`) request being served. Ariseth resolves the acting user from this token only. A module can never pass a user id. |

### RPCs

| RPC | Capability | Request | Response |
|---|---|---|---|
| `CreateTask` | `tasks.create` | `CreateTaskRequest` | `TaskInfo` |
| `GetUserProfile` | `user.profile.read` | `GetUserProfileRequest{}` | `UserProfile` |

`CreateTaskRequest` mirrors the core `TaskRequestDTO`:

| Field | Type | Notes |
|---|---|---|
| `title` | string | required |
| `description` | optional string | |
| `status` | optional string | `todo` \| `progress` \| `done`, default `todo` |
| `priority` | optional string | `low` \| `medium` \| `high`, default `medium` |
| `tag` | optional string | |
| `due_date` | optional string | `YYYY-MM-DD` |
| `sort_order` | optional int32 | |
| `starts_at` | optional string | local `YYYY-MM-DDTHH:MM[:SS]` |
| `ends_at` | optional string | local `YYYY-MM-DDTHH:MM[:SS]` |
| `category_id` | optional int64 | must be one of the user's categories |

- `TaskInfo`: `int64 id`, `string title`, `string status`, `string due_date` (`YYYY-MM-DD` or empty), `int64 category_id` (0 = none). The task is owned by the call-token user and appears in their `GET /api/v1/tasks`.
- `UserProfile`: `int64 user_id`, `string login`, `string email`, `string created_at` (ISO-8601 instant), `string locale`, `string timezone`. Read-only.

### Errors

| gRPC status | When |
|---|---|
| `UNAUTHENTICATED` | Missing or invalid `x-ariseth-module-token`, or a missing, invalid or expired `x-ariseth-call-token`. |
| `PERMISSION_DENIED` | The calling module was not granted the RPC's capability. |
| `INVALID_ARGUMENT` | Malformed input (bad date, unknown status, foreign category, …). |

## Compatibility

Rules for evolving these files are in docs/modules/versioning.md ("Proto versioning").
