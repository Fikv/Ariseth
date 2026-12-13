# Versioning and compatibility

## Versions

- **Ariseth version**: the Gradle `version` in `build.gradle` (currently `0.0.1-SNAPSHOT`). At build time `processResources` copies it into the runtime property `ariseth.version`, exposed as the bean `fikv.ariseth.modules.version.ArisethVersion`. If the resource was not filtered (e.g. run from an IDE without Gradle), the value falls back to `0.0.0`.
- **Module version**: `module.yaml` `version`, which must be semver 2.0.0.

## Compat range grammar (`module.yaml` → `ariseth`)

```
range      := set ( "||" set )*
set        := comparator ( " "+ comparator )*
comparator := op? version
op         := ">=" | ">" | "<=" | "<" | "="
version    := MAJOR "." MINOR "." PATCH        ; full X.Y.Z, no leading zeros, no prerelease/build
```

- A comparator without an operator means `=`.
- Whitespace between an operator and its version is tolerated (`>= 1.0.0` is the same as `>=1.0.0`).
- A set matches when **all** its comparators match (AND). The range matches when **any** set matches (OR).
- Not supported, and reported as malformed: `~`, `^`, `x`/`*` wildcards, hyphen ranges, partial versions (`1.0`), comma separators, prerelease comparator versions, and empty sets (`>=1.0.0 ||`).
- A malformed range makes the manifest invalid: `invalid field 'ariseth': malformed range '…': …`.

Examples:

| Range | Matches |
|---|---|
| `>=0.0.1 <1.0.0` | any 0.x from 0.0.1 |
| `>=1.2.0 <2.0.0` | 1.2.0 … 1.x |
| `1.4.2` / `=1.4.2` | exactly 1.4.2 |
| `>=1.0.0 <2.0.0 \|\| >=3.0.0` | 1.x, or 3.0.0 and later |

## SNAPSHOT / prerelease rule

The core version's prerelease and build qualifiers are **ignored** for compat checks. `0.0.1-SNAPSHOT` is evaluated as `0.0.1`, and `1.2.0-rc.1+abc` as `1.2.0`. So a module declaring `>=0.0.1` runs on a `0.0.1-SNAPSHOT` development build, and `<0.0.1` does not.

On mismatch the module is rejected with:

```
requires ariseth <range>, have <ariseth version>
```

e.g. `requires ariseth >=2.0.0 <3.0.0, have 0.0.1-SNAPSHOT`.

Implementation: `fikv.ariseth.modules.compat` (`SemVer`, `CompatRange`, `CompatChecker`).

## Choosing a range (module authors)

Declare the lowest Ariseth version you tested against, and an upper bound below the next major: `>=X.Y.0 <(X+1).0.0`. While Ariseth is 0.x, minor releases may break the UI or SDK contract, so prefer `<0.(Y+1).0` if you depend on UI details.

## Proto versioning policy

The gRPC contract lives in package `ariseth.module.v1`.

- **Within v1, changes are additive only**: new RPCs, new messages, new fields with new field numbers, new enum values. Field numbers and names are never reused or renumbered. Removed fields are marked `reserved`.
- Every new field must have a safe default (proto3 zero value or `optional`), so old modules and old cores keep working. Modules must ignore unknown fields and treat unknown enum values as `UNKNOWN`.
- New `CoreService` RPCs come with new capabilities. A module that needs one must declare it, and should set its `ariseth` range to a core version that has it.
- `ModuleService` RPCs added later are optional for modules. The core treats `UNIMPLEMENTED` as "feature not supported".
- A breaking change goes into a new package `ariseth.module.v2` (new directory `src/main/proto/ariseth/module/v2`). The core then serves both versions for at least one Ariseth minor release.
- The `module.yaml` `schema` number follows the same idea: additive keys keep `schema: 1`, and a breaking manifest change bumps it.
