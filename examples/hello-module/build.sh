#!/bin/sh
# build.sh: build the hello-module package (docs/modules/README.md, package-format.md).
#
#   1. builds @ariseth/ui and @ariseth/sdk in ariseth-web/dist if they are missing
#   2. runs the backend tests and builds server/build/libs/hello-module.jar (one fat jar)
#   3. builds the Native Federation remote in ui/
#   4. assembles dist/hello/{module.yaml, server/hello-module.jar, ui/<remoteEntry.json + chunks>}
#      and dist/hello.zip (the zip never contains a license)
#   5. with -l: issues a dev license into dist/hello/license.lic via the root Gradle task
#      modulesDevLicense (run `sh ./gradlew modulesDevKeygen` at the repo root once before)
#
# Usage (from anywhere):
#   sh examples/hello-module/build.sh            # package + zip
#   sh examples/hello-module/build.sh -l         # ... plus dist/hello/license.lic
#   sh examples/hello-module/build.sh --jar-only # backend tests + jar only (no npm needed)
#   sh examples/hello-module/build.sh --rebuild-libs  # rebuild @ariseth/ui + sdk even if present
#                                                      (do this after pulling a newer host)
#
# License settings for -l (environment variables):
#   HELLO_LICENSE_CUSTOMER     default: Dev
#   HELLO_LICENSE_FEATURES     default: hello
#   HELLO_LICENSE_EXPIRES      default: 2027-12-31   (YYYY-MM-DD or ISO instant; a past date gives
#                                                      an expired license for the rejection test)
#   HELLO_LICENSE_INSTANCE_ID  optional (then set ARISETH_INSTANCE_ID on the Ariseth side)
#   HELLO_LICENSE_OUT          default: dist/hello/license.lic
#
# Requirements: java 21, node 18.13+/20 with npm, zip (or python3 as a fallback).
# dist/, build/, node_modules/ and any *.lic / *.pem are git-ignored. Never commit keys.
set -eu

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
ROOT=$(CDPATH= cd -- "$SCRIPT_DIR/../.." && pwd)
WEB="$ROOT/ariseth-web"
SERVER="$SCRIPT_DIR/server"
UI="$SCRIPT_DIR/ui"
DIST="$SCRIPT_DIR/dist"
OUT="$DIST/hello"
JAR="$SERVER/build/libs/hello-module.jar"

ISSUE_LICENSE=0
JAR_ONLY=0
REBUILD_LIBS=0
for arg in "$@"; do
	case "$arg" in
		-l | --license) ISSUE_LICENSE=1 ;;
		--rebuild-libs) REBUILD_LIBS=1 ;;
		--jar-only) JAR_ONLY=1 ;;
		-h | --help)
			sed -n '2,28p' "$0"
			exit 0
			;;
		*)
			echo "unknown argument: $arg (try --help)" >&2
			exit 2
			;;
	esac
done

die() {
	echo "build.sh: $*" >&2
	exit 1
}

need_cmd() {
	command -v "$1" >/dev/null 2>&1 || die "missing command: $1"
}

gradle() {
	# Same wrapper as the Ariseth root build; `sh` so a missing exec bit does not matter.
	sh "$ROOT/gradlew" "$@"
}

# Pinned version of a package in a package.json ("name": "x.y.z"); empty if absent.
pkg_version() {
	sed -n "s/^[[:space:]]*\"$2\"[[:space:]]*:[[:space:]]*\"[~^]*\([^\"]*\)\".*/\1/p" "$1" | head -n 1
}

check_federation_version() {
	host=$(pkg_version "$WEB/package.json" '@angular-architects\/native-federation')
	remote=$(pkg_version "$UI/package.json" '@angular-architects\/native-federation')
	[ -n "$host" ] ||
		die "ariseth-web/package.json does not pin @angular-architects/native-federation (frontend module host not merged/built?)"
	if [ "$host" != "$remote" ]; then
		die "@angular-architects/native-federation is $host in ariseth-web but $remote in ui/package.json; pin the same version"
	fi
}

build_libs_if_needed() {
	ui_pkg="$WEB/dist/ariseth-ui/package.json"
	sdk_pkg="$WEB/dist/ariseth-sdk/package.json"
	if [ "$REBUILD_LIBS" -eq 0 ] && [ -f "$ui_pkg" ] && [ -f "$sdk_pkg" ]; then
		echo ">> using existing @ariseth/ui $(pkg_version "$ui_pkg" version) and @ariseth/sdk $(pkg_version "$sdk_pkg" version) from ariseth-web/dist"
		echo "   (built from an older host checkout? re-run with --rebuild-libs)"
		return
	fi
	echo ">> building @ariseth/ui and @ariseth/sdk into ariseth-web/dist"
	[ -d "$WEB/node_modules" ] || (cd "$WEB" && npm ci)
	(cd "$WEB" && npx ng build ariseth-ui && npx ng build ariseth-sdk)
	[ -f "$ui_pkg" ] && [ -f "$sdk_pkg" ] ||
		die "library build did not produce $ui_pkg and $sdk_pkg (see docs/modules/frontend.md)"
}

build_jar() {
	echo ">> testing and building hello-module.jar"
	gradle -p "$SERVER" --quiet test shadowJar
	[ -f "$JAR" ] || die "shadow jar missing: $JAR"
}

build_remote() {
	echo ">> building the Native Federation remote"
	check_federation_version
	# file: deps are symlinks into ariseth-web/dist, so rebuilt libraries are picked up as is.
	[ -d "$UI/node_modules" ] || (cd "$UI" && npm install --no-audit --no-fund)
	rm -rf "$UI/dist"
	(cd "$UI" && npm run build)
}

remote_root() {
	# The application builder writes dist/hello-module/browser/; remoteEntry.json sits there.
	entry=$(find "$UI/dist" -name remoteEntry.json -type f 2>/dev/null | head -n 1)
	[ -n "$entry" ] || die "remoteEntry.json not found under $UI/dist"
	dirname "$entry"
}

make_zip() {
	(
		cd "$DIST"
		rm -f hello.zip
		if command -v zip >/dev/null 2>&1; then
			zip -r -q hello.zip hello
		elif command -v python3 >/dev/null 2>&1; then
			python3 -I -c 'import pathlib, zipfile
with zipfile.ZipFile("hello.zip", "w", zipfile.ZIP_DEFLATED) as z:
    for p in sorted(pathlib.Path("hello").rglob("*")):
        if p.is_file():
            z.write(p, p.as_posix())'
		else
			die "need zip or python3 to write hello.zip"
		fi
	)
}

assemble() {
	echo ">> assembling $OUT"
	rm -rf "$DIST"
	mkdir -p "$OUT/server" "$OUT/ui"
	cp "$SCRIPT_DIR/module.yaml" "$OUT/module.yaml"
	cp "$JAR" "$OUT/server/hello-module.jar"
	cp -R "$(remote_root)"/. "$OUT/ui/"
	# The standalone dev shell is not part of the package.
	rm -f "$OUT/ui/index.html"
	[ -f "$OUT/ui/remoteEntry.json" ] || die "package ui/ is missing remoteEntry.json"
	make_zip
	echo ">> wrote $DIST/hello.zip"
}

issue_license() {
	out=${HELLO_LICENSE_OUT:-$OUT/license.lic}
	case "$out" in
		/*) ;;
		*) out="$(pwd)/$out" ;;
	esac
	[ -f "$ROOT/.dev-keys/private.pem" ] ||
		die "no dev key: run 'sh ./gradlew modulesDevKeygen' in $ROOT first"
	echo ">> issuing a dev license into $out"
	set -- -Pcustomer="${HELLO_LICENSE_CUSTOMER:-Dev}" \
		-Pfeatures="${HELLO_LICENSE_FEATURES:-hello}" \
		-Pexpires="${HELLO_LICENSE_EXPIRES:-2027-12-31}" \
		-Pout="$out"
	if [ -n "${HELLO_LICENSE_INSTANCE_ID:-}" ]; then
		set -- "$@" -PinstanceId="$HELLO_LICENSE_INSTANCE_ID"
	fi
	mkdir -p "$(dirname "$out")"
	gradle -p "$ROOT" modulesDevLicense "$@"
}

need_cmd java
[ -f "$ROOT/gradlew" ] || die "gradle wrapper not found at $ROOT/gradlew"

if [ "$JAR_ONLY" -eq 1 ]; then
	build_jar
	echo "jar ready: $JAR"
	exit 0
fi

need_cmd npm
build_libs_if_needed
build_jar
build_remote
assemble
if [ "$ISSUE_LICENSE" -eq 1 ]; then
	issue_license
fi
echo "package ready: $OUT"
