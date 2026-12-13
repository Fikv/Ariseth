# Module package format and `module.yaml` schema

A module package is a plain folder. Ariseth needs no rebuild to use it: put it in the modules directory (or list it in `ariseth.modules.extra[]`) and restart.

## Layout

```
<module>/                      package folder (any name; the id comes from module.yaml)
├── module.yaml                manifest (this document)
├── license.lic                license (docs/modules/license-format.md); may live elsewhere for extra[] entries
├── server/
│   └── <name>.jar             backend: executable jar (`java -jar`), serves ModuleService over gRPC
└── ui/                        prebuilt Native Federation remote
    ├── remoteEntry.json       federation metadata
    └── *.js, *.css, assets…   chunks referenced by remoteEntry.json
```

- `backend.jar` in the manifest points at the jar. By convention it lives in `server/`, but any path inside the package works.
- `ui/` is served as is by Ariseth under `/modules/{id}/ui/t/{ticket}/…` (docs/modules/security-model.md). A module without UI slots may omit `ui/`.
- Nothing outside the package folder is read, apart from an explicit `extra[].license` file.

## Where Ariseth looks

| Property | Env var | Default | Meaning |
|---|---|---|---|
| `ariseth.modules.dir` | `ARISETH_MODULES_DIR` | `/opt/ariseth/modules` | Every immediate subdirectory is a package (sorted by folder name, names starting with `.` are skipped). The license is `<pkg>/license.lic`. |
| `ariseth.modules.extra[N].path` | `ARISETH_MODULES_EXTRA_N_PATH` | none | Extra package folder anywhere on disk. Processed after `dir`, in index order. |
| `ariseth.modules.extra[N].license` | `ARISETH_MODULES_EXTRA_N_LICENSE` | `<path>/license.lic` | License file for that extra package. |
| `ariseth.modules.license-public-key` | `ARISETH_LICENSE_PUBLIC_KEY` | empty | Ed25519 verification key. When empty, **no module is loaded**. |
| `ariseth.modules.instance-id` | `ARISETH_INSTANCE_ID` | empty | This instance's id, matched against a license's `instance_id`. |

A missing or empty directory, or a missing public key, is not an error: Ariseth starts with zero modules and logs a single info/warn line.

## Validation order

Each package is checked in this order. The first failure rejects the package, with exactly one log line:
`Module rejected [<path>]: <reason>`

1. **manifest**: `module.yaml` exists, parses and passes every rule below.
2. **jar**: `backend.jar` exists as a regular file inside the package, including after symlinks are resolved.
3. **compat**: the Ariseth version satisfies `ariseth` (docs/modules/versioning.md).
4. **license**: the license verifies and covers `license_feature` (docs/modules/license-format.md).
5. **unique id**: the first valid package with a given `id` wins. Later ones get `duplicate id '<id>'`.

Rejected packages never affect other modules or the core.

## `module.yaml` fields (schema 1)

Unknown top-level keys are ignored, for forward compatibility. Within the fields below, values must have the stated type. String fields are trimmed, and a blank string counts as missing.

| Field | Type | Required | Rule |
|---|---|---|---|
| `schema` | integer | yes | Must be `1`. |
| `id` | string | yes | `^[a-z][a-z0-9-]{0,30}[a-z0-9]$`: 2–32 chars, lowercase letters, digits and `-`, starts with a letter and does not end with `-`. Used in URLs (`/m/{id}`, `/api/modules/{id}`, `/modules/{id}/ui`). |
| `version` | string | yes | Semver 2.0.0 (`X.Y.Z[-prerelease][+build]`). Quote it if YAML would read it as a number. |
| `name` | map | yes | Display name. |
| `name.pl` | string | yes | Non-blank Polish name. |
| `name.en` | string | yes | Non-blank English name. |
| `ariseth` | string | yes | Compat range over the Ariseth version, e.g. `">=0.0.1 <1.0.0"`. Grammar in docs/modules/versioning.md. A malformed range is a manifest error. |
| `license_feature` | string | yes | Non-blank. The license's `features` must contain it. |
| `backend` | map | yes | How to launch the backend. |
| `backend.jar` | string | yes | Path relative to the package folder. Must not be absolute and must not escape the package (`..`). Started as `java -jar <abs jar> <args…>`. |
| `backend.args` | list of string | no | Extra program arguments after the jar. Numbers and booleans are converted to strings. |
| `backend.env` | map string→string | no | Extra environment variables. Must not set `ARISETH_MODULE_ID`, `ARISETH_MODULE_PORT`, `ARISETH_CORE_ADDR` or `ARISETH_MODULE_TOKEN`. |
| `capabilities` | list of string | no | Requested CoreService capabilities. Known set: `tasks.create`, `user.profile.read`. Anything else gives `unknown capability '<x>'`. Duplicates are merged. |
| `nav` | list of entry | no | Sidebar entries, in order. If non-empty, a `page` slot is required. |
| `nav[].type` | string | yes (top level) | `link` or `group`. Inside `children` it defaults to `link`, and `group` is rejected (no nested groups). |
| `nav[].key` | string | yes | `^[a-z0-9-]+$`. Unique across the whole module, children included. |
| `nav[].label` | map | yes | `{pl, en}`, both non-blank. |
| `nav[].icon` | string | yes | Lucide icon name in kebab case, `^[a-z0-9]+(-[a-z0-9]+)*$` (e.g. `calendar-days`). The frontend falls back to a default icon for unknown names. |
| `nav[].route` | string | link: yes; group: forbidden | Must equal `/m/<id>` or start with `/m/<id>/`. Must not contain `..` or `//`. |
| `nav[].badge` | string | no (links only) | Badge key, `^[a-z0-9-]+$`. |
| `nav[].children` | list of link | group: yes, non-empty; link: forbidden | The group's links (same rules as top-level links). |
| `slots` | list of slot | no | UI contributions. |
| `slots[].type` | string | yes | One of `page`, `dashboard-card`, `settings-section`, `day-context`. Anything else gives `unknown slot type '<x>'`. At most one `page`. |
| `slots[].exposed` | string | yes | Non-blank name of the federation exposed module in the remote, e.g. `./Page`. |

Slot types:

| Type | Where it renders | Inputs |
|---|---|---|
| `page` | Route `/m/{id}/**` inside the authenticated shell. The remote handles its own sub-routes. | none |
| `dashboard-card` | Home dashboard card area | none |
| `settings-section` | Settings page | none |
| `day-context` | Journal and planner day views | the selected date |

### Example error messages

- `missing field 'license_feature'`, `missing field 'name.pl'`, `missing field 'backend.jar'`
- `invalid id 'Hello' (must match ^[a-z][a-z0-9-]{0,30}[a-z0-9]$)`
- `invalid route '/m/other' at nav[0] (must be /m/hello or start with /m/hello/)`
- `unknown slot type 'foo'`, `unknown capability 'tasks.delete'`, `unknown nav type 'button' at nav[0]`
- `at most one 'page' slot is allowed`, `nav requires a 'page' slot`, `nav[1].children[0]: nested groups are not allowed`
- `field 'backend.jar' escapes the package: '../x.jar'`, `backend.env must not set reserved variable 'ARISETH_MODULE_TOKEN'`

## Complete example

```yaml
schema: 1
id: hello
version: 1.0.0
name:
  pl: Cześć
  en: Hello
ariseth: ">=0.0.1 <1.0.0"
license_feature: hello

backend:
  jar: server/hello-module.jar
  args: ["--greeting-style", "friendly"]
  env:
    HELLO_LOG_LEVEL: info

capabilities:
  - tasks.create
  - user.profile.read

nav:
  - type: link
    key: hello
    label: { pl: Cześć, en: Hello }
    icon: hand
    route: /m/hello
    badge: hello-unread
  - type: group
    key: hello-tools
    label: { pl: Narzędzia, en: Tools }
    icon: wrench
    children:
      - type: link
        key: hello-stats
        label: { pl: Statystyki, en: Stats }
        icon: chart-bar
        route: /m/hello/stats

slots:
  - type: page
    exposed: ./Page
  - type: dashboard-card
    exposed: ./DashboardCard
  - type: settings-section
    exposed: ./SettingsSection
  - type: day-context
    exposed: ./DayContext
```

The parser lives in `fikv.ariseth.modules.manifest.ManifestParser`, and its tests in `ManifestParserTest`.
