#!/usr/bin/env bash
# Builds Hanabi and runs headless.sh against GNOME Shell in containers, so the
# desktop session is never touched. Versions run in parallel.
#
# Usage: tests/smoke/run.sh [50] [51]
# Environment: CONTAINER_ENGINE (default: podman if installed, else docker)

set -euo pipefail

ENGINE=${CONTAINER_ENGINE:-$(command -v podman docker | head -n 1 || true)}
[ -n "$ENGINE" ] || { echo "podman or docker is required" >&2; exit 2; }
command -v "$ENGINE" >/dev/null || { echo "$ENGINE not found" >&2; exit 2; }
HERE=$(cd "$(dirname "$0")" && pwd)
ROOT=$(cd "$HERE/../.." && pwd)

# GNOME version -> Fedora release that ships it.
declare -A FEDORA=([50]=44 [51]=45)

versions=("$@")
[ ${#versions[@]} -gt 0 ] || versions=(50 51)
for v in "${versions[@]}"; do
    [ -n "${FEDORA[$v]:-}" ] || { echo "Unsupported GNOME version: $v" >&2; exit 2; }
done

TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

(cd "$ROOT" && npm run --silent build && meson setup "$TMP/build" --prefix="$TMP/prefix" &&
    ninja -C "$TMP/build" install) >"$TMP/build.log" 2>&1 ||
    { cat "$TMP/build.log" >&2; echo "FAIL: build" >&2; exit 1; }

run_version() {
    local image="hanabi-smoke:$1"
    "$ENGINE" build -q --build-arg FEDORA="${FEDORA[$1]}" -t "$image" \
        -f "$HERE/Containerfile" "$HERE" &&
        timeout 150 "$ENGINE" run --rm --security-opt label=disable \
            -v "$HERE/headless.sh:/headless.sh:ro" -v "$TMP/prefix:/prefix:ro" \
            "$image" /headless.sh
}

declare -A pids
for v in "${versions[@]}"; do
    run_version "$v" >"$TMP/$v.log" 2>&1 &
    pids[$v]=$!
done

status=0
for v in "${versions[@]}"; do
    if wait "${pids[$v]}"; then
        echo "=== GNOME $v: PASS"
        grep -E '^(ok|PASS):' "$TMP/$v.log"
    else
        status=1
        echo "=== GNOME $v: FAIL"
        cat "$TMP/$v.log"
    fi
done
exit "$status"
