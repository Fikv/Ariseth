# License format

Licenses are verified fully offline with an Ed25519 public key configured in Ariseth. There is no license server.

## Payload

UTF-8 JSON object:

```json
{"v":1,"customer":"ACME sp. z o.o.","instance_id":null,"features":["hello","banking"],"issued_at":"2026-01-01T00:00:00Z","expires_at":"2027-01-01T00:00:00Z"}
```

| Field | Type | Required | Meaning |
|---|---|---|---|
| `v` | integer | yes | Format version. Must be `1`. |
| `customer` | string | yes | Licensee, informational. |
| `instance_id` | string or `null` | yes (may be `null`) | If a string, the license is valid only on the instance whose `ariseth.modules.instance-id` equals it exactly. `null` (or absent) means any instance. |
| `features` | array of string | yes | Licensed features. A module activates only if its manifest `license_feature` is in this list. One license can cover several modules. |
| `issued_at` | string | yes | ISO-8601 instant (`Instant.parse`, e.g. `2026-01-01T00:00:00Z`). |
| `expires_at` | string | yes | ISO-8601 instant. |

## Encoding and signed bytes

```
license.lic = base64url(payload_bytes) "." base64url(signature)
```

- `payload_bytes` are the exact UTF-8 bytes of the JSON payload. The issuer chooses the serialization (whitespace, key order). The verifier does **not** re-serialize or canonicalize: it checks the signature over exactly the bytes it decodes from the first part. Those bytes are the canonical signed bytes.
- `signature` = Ed25519 (RFC 8032, pure Ed25519, JDK `Signature.getInstance("Ed25519")`) over `payload_bytes`. 64 bytes.
- base64url is the RFC 4648 §5 URL-safe alphabet (`-` and `_`) **without padding** (`=` is rejected).
- There is exactly one `.`. Leading and trailing whitespace, including a trailing newline, is trimmed before parsing.

Implementation: `fikv.ariseth.modules.license.LicenseCodec` (encode, decode, sign) and `LicenseVerifier`.

## Where the license lives

- Packages in `ariseth.modules.dir`: `<package>/license.lic`.
- `ariseth.modules.extra[N]`: `extra[N].license` (env `ARISETH_MODULES_EXTRA_N_LICENSE`), defaulting to `<path>/license.lic`.

## Public key configuration

```
ariseth.modules.license-public-key=${ARISETH_LICENSE_PUBLIC_KEY:}
ariseth.modules.instance-id=${ARISETH_INSTANCE_ID:}
```

The key is the **standard** base64 (with padding) of the X.509 `SubjectPublicKeyInfo` DER encoding of the Ed25519 public key (44 bytes DER, 60 base64 chars, starts with `MCowBQYDK2Vw`). This is what Java's `PublicKey.getEncoded()` produces. In OpenSSL terms it is `openssl pkey -pubout -outform DER | base64`.

- If the key is empty, no module is loaded, and one warn line is logged when packages are present.
- If the key cannot be decoded, no module is loaded and one warn line is logged.

## Verification rules (offline, in this order)

The first failing rule rejects the module, logged as `Module rejected [<path>]: <reason>`.

| # | Check | Reason on failure |
|---|---|---|
| 0 | license file exists and is readable | `license file missing: <path>` |
| 1 | parseable: one `.`, two non-empty unpadded base64url parts | `license unparseable: …` |
| 2 | Ed25519 signature over the payload bytes is valid for the configured key | `signature invalid` |
| 3 | payload is a JSON object with the fields above, `v == 1` | `license unparseable: …` |
| 4 | not expired: rejected if *now > expires_at* (valid up to and including the instant) | `license expired <YYYY-MM-DD of expires_at in UTC>` |
| 5 | `features` contains the manifest `license_feature` | `license does not cover feature <feature>` |
| 6 | if `instance_id` is non-null, it equals `ariseth.modules.instance-id` | `instance id mismatch` |

The signature is checked before the JSON is interpreted, so a tampered payload always reports `signature invalid`. `issued_at` is informational and not enforced. The clock is injected (`java.time.Clock`), so tests fix the time. Licenses are checked when Ariseth starts. Replacing a license file takes effect after a restart.

## Dev tool

For local development and the example module only. **Never use dev keys for real customers, and never commit a private key.**

1. Generate a keypair once:

   ```
   sh ./gradlew modulesDevKeygen            # refuses to overwrite; add -Pforce to replace
   ```

   This writes `.dev-keys/private.pem` (PKCS#8 PEM, mode 600) and `.dev-keys/public.txt`, and prints:

   ```
   ARISETH_LICENSE_PUBLIC_KEY=MCowBQYDK2VwAyEA…
   ```

   `.dev-keys/` is git-ignored. Export that line, or put it in your untracked `.env`.

2. Issue a license:

   ```
   sh ./gradlew modulesDevLicense -Pcustomer="Dev" -Pfeatures=hello -Pexpires=2027-12-31 \
       -Pout=/opt/ariseth/modules/hello/license.lic
   # optional: -PinstanceId=my-laptop   (then set ARISETH_INSTANCE_ID=my-laptop)
   ```

   - `-Pexpires` accepts `YYYY-MM-DD`, meaning valid through `23:59:59Z` that day, or an ISO-8601 instant such as `2027-12-31T12:00:00Z`.
   - `-Pfeatures` is comma-separated.
   - `issued_at` is the current time.

   To test rejection, issue an already-expired license, e.g. `-Pexpires=2020-01-01`.

The tools live in the separate Gradle source set `tools` (`src/tools/java`) and are not part of `bootJar`.

## Production issuing

A vendor keeps its private key offline and signs payloads with any Ed25519 implementation using the encoding above. Ariseth only ever holds the public key.
