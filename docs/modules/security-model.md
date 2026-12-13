# Security model

> Design and implementation. Static checks live in `fikv.ariseth.modules.discovery`, `license`, `compat` and `manifest`. Runtime enforcement lives in `fikv.ariseth.modules.runtime`, `gateway`, `web`, `core`, plus `JWTService` / `ModuleTicketService` and `CorsConfig`.

## Trust boundaries

| Party | Trust |
|---|---|
| Ariseth core | Trusted. Authenticates users (JWT) and enforces everything below. |
| Module package (backend jar + UI remote) | **Semi-trusted third-party code.** It runs because the operator installed it and a valid license exists, but it gets only what it is explicitly given. |
| Browser | Holds the user's JWT. Loads the module UI as part of the Ariseth SPA. |

Process isolation, localhost binding and capability checks are the only sandbox. There are no containers, seccomp or JVM security manager. A module backend runs with the OS privileges of the Ariseth process, so operators should only install modules they trust at that level.

## Rules

1. **Modules never receive the JWT.** The gateway `/api/modules/{id}/**` strips the `Authorization` header, `Cookie` and hop-by-hop headers before building `HandleRequest`. No `UserContext` field, environment variable or `CoreService` response ever contains the JWT, the JWT signing secret or a session cookie. Module UI code calls its backend only through `@ariseth/sdk`, which goes through the host's gateway.

2. **Static gate before anything runs.** A package is spawned only if its manifest is valid, its jar exists inside the package, the Ariseth version is inside its compat range, and its license is valid (signature, expiry, feature, instance id). See docs/modules/license-format.md and package-format.md. A rejected package is never executed.

3. **Capabilities.** The capabilities a module declares in `module.yaml` are its granted set. When the license is valid, every declared capability is granted, and only known capabilities can be declared: `tasks.create`, `user.profile.read`. **Every** `CoreService` call is checked against the calling module's granted set before any work is done. A missing capability returns `PERMISSION_DENIED`.

4. **Module identity.** At each spawn, Ariseth issues a random per-module secret (`ARISETH_MODULE_TOKEN`, env only, never logged). Every `CoreService` call must carry it as metadata `x-ariseth-module-token`. The token identifies the module, and with it the module's grants. A missing or unknown token returns `UNAUTHENTICATED`. Tokens are rotated on restart.

5. **Acting user from a call token, never from the module.** For each gateway request, Ariseth mints a short-lived, opaque `call_token` bound to (module id, authenticated user id) and puts it in `UserContext.call_token`. User-scoped `CoreService` calls must send it as `x-ariseth-call-token`. Ariseth resolves the user **only** from this token. No `CoreService` request field names a user, so a module cannot act as a user who is not currently using it. A token issued to module A is rejected for module B. Expired or unknown tokens return `UNAUTHENTICATED`.

6. **Localhost only.** Module backends must bind `127.0.0.1:$ARISETH_MODULE_PORT`. Ariseth connects to them only on `127.0.0.1`. `CoreService` binds to `127.0.0.1` only. No module port is published by Docker or reachable from the network.

7. **Module UI access.** Module UI files are served from the package's `ui/` folder only at:

   ```
   /modules/{id}/ui/t/{ticket}/<path>
   ```

   - `{ticket}` is a per-user signed ticket. It is issued to an authenticated user by an authenticated API call, is bound to the module id, and expires.
   - The browser loads federation remotes with `fetch` and dynamic `import()`, which cannot send the Bearer header. That is why the credential sits in the path segment. Relative chunk URLs then inherit it automatically.
   - Files are served only while the module is **active and licensed**. Unknown, inactive or unlicensed modules give 404. A missing or invalid ticket gives 401 or 403.
   - Paths are normalized. Any path that escapes `ui/`, through `..`, encoded traversal or symlinks, is rejected (400/404).

8. **Failure containment.** Discovery, validation, spawn and health errors are logged, one line per module with the reason, and never stop core startup or affect `/api/v1/**`. A crashing module is restarted with backoff and then marked failed (docs/modules/lifecycle.md).

9. **Secrets in logs.** License contents, module tokens and call tokens are never logged. Rejection lines contain only the package path or id and the reason.

10. **Dev keys.** The dev keypair lives in git-ignored `.dev-keys/`. No private key is ever committed. Production signing keys stay with the vendor; Ariseth stores only the public key.

## Implementation reference

This section matches the running code. Use it when auditing or extending the host.

### Module UI tickets

| Item | Detail |
|---|---|
| Issuer | `JWTService.generateModuleTicket` / `ModuleTicketService`, on authenticated `GET /api/modules` |
| Algorithm | Same HMAC key as session JWT (`ariseth.jwt.secret`) |
| Claims | `purpose=module_ui`, `sub=<login>`, `mod=<module id>`, `exp` = min(session JWT expiry, ~10 h cap) |
| Accepted on | `GET /modules/{id}/ui/t/{ticket}/**` only (`ModuleUiController`) |
| Rejected on | Every `/api/**` route: `JwtFilter` uses `extractSessionUserName`, which throws if `purpose` is present |
| Validation | Signature, expiry, `purpose`, `mod` equals path `{id}`; module must be ACTIVE and licensed (`ModuleHandle.isServable`) |
| HTTP codes | Missing ticket 401; bad signature/expiry 401; wrong `mod` 403; inactive/unlicensed module 404 |

**Leakage mitigations.** The ticket sits in the URL because federation `fetch` / dynamic `import()` cannot send `Authorization`. Mitigations in the host:

- `Referrer-Policy: no-referrer` on every UI response so the ticket is not sent as a Referer to third parties.
- `Cache-Control: private, no-cache` so shared caches do not store ticketed URLs.
- Tickets inherit the user's session expiry; they are not revocable individually before expiry.
- Tickets are useless on `/api/**` even if copied into an `Authorization` header.

### Gateway call tokens

For each gateway request, `CallTokens` mints a random opaque string, stores `(moduleId, userId)` in memory, puts it in `UserContext.call_token`, and removes it after the `Handle` RPC finishes plus `ariseth.modules.gateway.call-token-grace` (default 5 s). `CoreAuthInterceptor` requires `x-ariseth-call-token` on user-scoped Core RPCs and rejects tokens issued for another module or after removal.

### Header allowlists

Gateway **request** headers forwarded to the module (case-insensitive): `Content-Type`, `Content-Language`, `Accept`, `Accept-Language`, `If-None-Match`, `If-Match`, `If-Modified-Since`, `If-Unmodified-Since`. Never forwarded: `Authorization`, `Cookie`, hop-by-hop headers, and anything not on the list.

Gateway **response** headers relayed to the browser: `Content-Type`, `Content-Disposition`, `Cache-Control`, `ETag`, `Last-Modified`, `Location`. Custom `X-*` headers from modules are **not** relayed (differs from the aspirational note in rpc.md; the host uses this fixed list).

User context headers read only by the host: `X-Ariseth-Locale` (`pl` or `en`, default `pl`), `X-Ariseth-Timezone` (valid `ZoneId`, default JVM zone). They are not forwarded as raw headers; values appear in `UserContext`.

### Localhost and Docker

- Module backends bind `127.0.0.1` only; the supervisor dials `127.0.0.1` for Health/Handle.
- `CoreService` listens on `127.0.0.1:ariseth.modules.core-port` (default ephemeral).
- `docker-compose` mounts the host modules dir at `/opt/ariseth/modules` read-only and does **not** publish module ports. The runtime image is JRE 21; child modules are spawned with the same `java` as the host process (`Dockerfile`).

### CORS

Allowed origins come from `ariseth.cors.allowed-origins` / `ARISETH_CORS_ORIGINS` (default `http://localhost:4200` and `http://localhost:4000`). Credentials stay disabled. CORS applies to `/modules/**` responses including errors, so federation loads from the SPA origin succeed.

### Optional hardening: same-origin reverse proxy

The ticket-in-path design is sufficient when the SPA and API share one origin (typical dev: Angular on `:4200`, API on `:8080` with CORS). In production you may additionally put Ariseth and the SPA behind one origin (reverse proxy) so module UI URLs never cross origins. That does not remove tickets; it reduces exposure of API and UI on different hostnames. No proxy configuration ships with this repo.

## Out of scope

Per-user or role-based module access (a module is active for all authenticated users), revocation lists, online activation, and sandboxing beyond the rules above.
