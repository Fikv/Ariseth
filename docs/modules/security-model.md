# Security model

> Initial version. It states the design. The static checks (manifest, license, compat, discovery) are implemented in `fikv.ariseth.modules.*`. The runtime parts (process supervision, gateway, UI serving, CoreService) are built on top of them and must follow this document.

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

## Out of scope

Per-user or role-based module access (a module is active for all authenticated users), revocation lists, online activation, and sandboxing beyond the rules above.
