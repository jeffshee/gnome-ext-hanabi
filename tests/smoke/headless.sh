#!/usr/bin/env bash
# Hermetic headless GNOME Shell smoke test for Hanabi.
#
# Starts a private gnome-shell --headless session with a temporary
# keyfile-backed GSettings profile and temporary XDG data/cache/state dirs.
# The real dconf database and GNOME Shell session data are fingerprinted
# before and after the run; the test fails if they change.
#
# Usage:
#   make install
#   tests/smoke/headless.sh
#
# Optional environment:
#   HANABI_TEST_VIDEO  Video to use instead of generating a tiny WebM file.

set -euo pipefail

# gnome-extensions localizes its output; keep state parsing deterministic.
export LC_ALL=C

UUID=hanabi-extension@jeffshee.github.io
SCHEMA=io.github.jeffshee.hanabi-extension
EXTENSION_DIR="${HOME}/.local/share/gnome-shell/extensions/${UUID}"

fail() {
    echo "FAIL: $*" >&2
    exit 1
}

for cmd in gnome-shell gnome-extensions gsettings gdbus sha256sum find; do
    command -v "$cmd" >/dev/null 2>&1 || fail "required command not found: $cmd"
done

[ -d "$EXTENSION_DIR" ] ||
    fail "extension is not installed at $EXTENSION_DIR (run make install)"

# Print a content and metadata fingerprint for a file or directory. Used to
# prove the private shell does not modify real user session data.
snapshot_tree() {
    local target=$1
    if [ ! -e "$target" ]; then
        printf 'missing %s\n' "$target"
        return
    fi
    {
        find "$target" -xdev -printf '%P|%y|%s|%T@\n' 2>/dev/null | sort
        find "$target" -xdev -type f -exec sha256sum {} + 2>/dev/null | sort
    }
}

# Re-exec once inside a private session bus. Everything below runs there.
if [ "${HANABI_SMOKE_IN_SESSION:-0}" != 1 ]; then
    # Capture real paths before redirecting the XDG environment. These must be
    # captured here: after the re-exec, XDG_* already point into the temp dir.
    REAL_CONFIG_HOME="${XDG_CONFIG_HOME:-$HOME/.config}"
    REAL_DATA_HOME="${XDG_DATA_HOME:-$HOME/.local/share}"
    REAL_CACHE_HOME="${XDG_CACHE_HOME:-$HOME/.cache}"
    REAL_STATE_HOME="${XDG_STATE_HOME:-$HOME/.local/state}"
    export REAL_CONFIG_HOME REAL_DATA_HOME REAL_CACHE_HOME REAL_STATE_HOME

    REAL_DCONF_DB="${REAL_CONFIG_HOME}/dconf/user"
    REAL_DCONF_HASH=""
    if [ -f "$REAL_DCONF_DB" ]; then
        REAL_DCONF_HASH=$(sha256sum "$REAL_DCONF_DB" | cut -d' ' -f1)
    fi

    # The private shell writes session history/state under XDG_DATA_HOME (and
    # may use cache/state dirs). Fingerprint the real locations so the exit
    # guard can prove they were not touched.
    REAL_SESSION_HASH=$(
        {
            snapshot_tree "$REAL_DATA_HOME/gnome-shell"
            snapshot_tree "$REAL_CACHE_HOME/gnome-shell"
            snapshot_tree "$REAL_STATE_HOME/gnome-shell"
            snapshot_tree "$REAL_CONFIG_HOME/glib-2.0"
        } | sha256sum | cut -d' ' -f1
    )
    export REAL_DCONF_DB REAL_DCONF_HASH REAL_SESSION_HASH

    TMP_ROOT=$(mktemp -d /tmp/hanabi-smoke.XXXXXX)
    export HANABI_SMOKE_TMP="$TMP_ROOT"
    export XDG_CONFIG_HOME="$TMP_ROOT/config"
    export XDG_DATA_HOME="$TMP_ROOT/data"
    export XDG_CACHE_HOME="$TMP_ROOT/cache"
    export XDG_STATE_HOME="$TMP_ROOT/state"
    export XDG_RUNTIME_DIR="$TMP_ROOT/runtime"
    mkdir -p "$XDG_CONFIG_HOME" \
        "$XDG_DATA_HOME/gnome-shell/extensions" \
        "$XDG_CACHE_HOME" "$XDG_STATE_HOME" "$XDG_RUNTIME_DIR"
    chmod 700 "$XDG_RUNTIME_DIR"

    # Make the installed extension visible in the temporary data dir. Copy
    # rather than symlink so the private shell cannot modify the real install.
    cp -a "$EXTENSION_DIR" "$XDG_DATA_HOME/gnome-shell/extensions/$UUID"

    # Make the schema installed by `make install` visible without pointing
    # GSettings at the real data dir.
    SCHEMA_SOURCE_DIR="$HOME/.local/share/glib-2.0/schemas"
    [ -f "$SCHEMA_SOURCE_DIR/io.github.jeffshee.hanabi-extension.gschema.xml" ] ||
        fail "Hanabi schema not found in $SCHEMA_SOURCE_DIR (run make install)"
    mkdir -p "$XDG_DATA_HOME/glib-2.0/schemas"
    cp -a "$SCHEMA_SOURCE_DIR/." "$XDG_DATA_HOME/glib-2.0/schemas/"
    export GSETTINGS_SCHEMA_DIR="$XDG_DATA_HOME/glib-2.0/schemas"

    # dbus-run-session alone does not isolate GSettings: without this, GSettings
    # still writes the real ~/.config/dconf/user.
    export GSETTINGS_BACKEND=keyfile
    # Avoid activating gvfs in the temporary runtime dir; it can keep the
    # directory busy when the cleanup trap tries to remove it.
    export GIO_USE_VFS=local
    # The headless session has no accessibility bus; silence the GTK warning.
    export GTK_A11Y=none
    export HANABI_SMOKE_IN_SESSION=1
    exec dbus-run-session -- "$0" "$@"
fi

TMP_ROOT="${HANABI_SMOKE_TMP:?}"
LOG="$TMP_ROOT/shell.log"
SHELL_PID=""

cleanup() {
    local status=$?
    if [ -n "$SHELL_PID" ] && kill -0 "$SHELL_PID" 2>/dev/null; then
        kill "$SHELL_PID" 2>/dev/null || true
        wait "$SHELL_PID" 2>/dev/null || true
    fi

    local current_dconf_hash=""
    if [ -f "$REAL_DCONF_DB" ]; then
        current_dconf_hash=$(sha256sum "$REAL_DCONF_DB" | cut -d' ' -f1)
    fi
    if [ "$current_dconf_hash" != "$REAL_DCONF_HASH" ]; then
        echo "FAIL: real dconf database changed during the smoke test" >&2
        status=1
    fi

    local current_session_hash
    current_session_hash=$(
        {
            snapshot_tree "$REAL_DATA_HOME/gnome-shell"
            snapshot_tree "$REAL_CACHE_HOME/gnome-shell"
            snapshot_tree "$REAL_STATE_HOME/gnome-shell"
            snapshot_tree "$REAL_CONFIG_HOME/glib-2.0"
        } | sha256sum | cut -d' ' -f1
    )
    if [ "$current_session_hash" != "$REAL_SESSION_HASH" ]; then
        echo "FAIL: real GNOME Shell session data changed during the smoke test" >&2
        status=1
    fi

    if [ "$status" -ne 0 ] && [ -f "$LOG" ]; then
        echo "---- shell log tail ($LOG) ----" >&2
        tail -n 120 "$LOG" >&2 || true
    fi

    rm -rf "$TMP_ROOT" 2>/dev/null || true
    exit "$status"
}
trap cleanup EXIT

[ "$GSETTINGS_BACKEND" = keyfile ] ||
    fail "GSETTINGS_BACKEND is not keyfile"
[ "$XDG_DATA_HOME" = "$TMP_ROOT/data" ] ||
    fail "XDG_DATA_HOME was not redirected to the temporary profile"
[ "$XDG_CACHE_HOME" = "$TMP_ROOT/cache" ] ||
    fail "XDG_CACHE_HOME was not redirected to the temporary profile"

# Always configure a real video so the renderer path is exercised and the
# extension does not open preferences (empty video-path) during the test.
if [ -n "${HANABI_TEST_VIDEO:-}" ]; then
    TEST_VIDEO="$HANABI_TEST_VIDEO"
    [ -f "$TEST_VIDEO" ] || fail "HANABI_TEST_VIDEO does not exist: $TEST_VIDEO"
else
    command -v gst-launch-1.0 >/dev/null 2>&1 ||
        fail "gst-launch-1.0 is required to generate a test video"
    TEST_VIDEO="$TMP_ROOT/hanabi-test.webm"
    gst-launch-1.0 -q \
        videotestsrc num-buffers=150 pattern=smpte ! \
        video/x-raw,width=320,height=180,framerate=30/1 ! \
        videoconvert ! vp8enc ! webmmux ! \
        filesink location="$TEST_VIDEO" \
        >"$TMP_ROOT/gst.log" 2>&1 || {
            cat "$TMP_ROOT/gst.log" >&2 || true
            fail "could not generate test video"
        }
fi
[ -s "$TEST_VIDEO" ] || fail "test video is empty: $TEST_VIDEO"

# Seed only the temporary profile.
gsettings set org.gnome.shell enabled-extensions "['$UUID']"
gsettings set org.gnome.shell disable-user-extensions false
gsettings set "$SCHEMA" video-path "$TEST_VIDEO"
gsettings set "$SCHEMA" debug-mode true
gsettings set "$SCHEMA" show-panel-menu true

# Prove the CLI and the shell will share the temporary keyfile profile.
[ "$(gsettings get "$SCHEMA" video-path)" = "'$TEST_VIDEO'" ] ||
    fail "video-path did not read back from the temporary profile"
KEYFILE="$XDG_CONFIG_HOME/glib-2.0/settings/keyfile"
[ -f "$KEYFILE" ] || fail "keyfile backend did not create $KEYFILE"
grep -qF "$TEST_VIDEO" "$KEYFILE" ||
    fail "temporary keyfile does not contain the test video path"

gnome-shell --headless --wayland --virtual-monitor 1920x1080 --debug-control \
    >"$LOG" 2>&1 &
SHELL_PID=$!

shell_ready=0
for _ in $(seq 1 120); do
    if ! kill -0 "$SHELL_PID" 2>/dev/null; then
        fail "gnome-shell exited during startup"
    fi
    if gdbus call --session \
        --dest org.freedesktop.DBus \
        --object-path /org/freedesktop/DBus \
        --method org.freedesktop.DBus.NameHasOwner org.gnome.Shell \
        2>/dev/null | grep -q true; then
        shell_ready=1
        break
    fi
    sleep 0.5
done
[ "$shell_ready" -eq 1 ] || fail "org.gnome.Shell did not appear on the private bus"

extension_state() {
    gnome-extensions info "$UUID" 2>/dev/null |
        sed -n 's/^[[:space:]]*State: //p' | head -n 1
}

enable_and_wait() {
    gnome-extensions enable "$UUID" >/dev/null 2>&1 || true
    local info=""
    for _ in $(seq 1 120); do
        info=$(gnome-extensions info "$UUID" 2>&1 || true)
        if [ "$(printf '%s\n' "$info" | sed -n 's/^[[:space:]]*State: //p' | head -n 1)" = ACTIVE ]; then
            return 0
        fi
        kill -0 "$SHELL_PID" 2>/dev/null || return 1
        sleep 0.5
    done
    printf '%s\n' "$info" >&2
    return 1
}

enable_and_wait || fail "extension did not reach ACTIVE"

# textureMapping is logged from vfunc_paint_target, and Wallpaper applied is
# logged once the renderer window is cloned onto the desktop.
effect_seen=0
for _ in $(seq 1 120); do
    if grep -q 'Hanabi: (roundedCorners) textureMapping' "$LOG" &&
        grep -q 'Hanabi: (wallpaper) Wallpaper applied' "$LOG"; then
        effect_seen=1
        break
    fi
    kill -0 "$SHELL_PID" 2>/dev/null || fail "gnome-shell exited while waiting for effect"
    sleep 0.5
done
[ "$effect_seen" -eq 1 ] ||
    fail "effect paint/wallpaper logs did not appear"

private_renderer_running() {
    local pid
    for pid in $(pgrep -f "$UUID/renderer/renderer.js" 2>/dev/null || true); do
        [ -r "/proc/$pid/environ" ] || continue
        if tr '\0' '\n' <"/proc/$pid/environ" 2>/dev/null |
            grep -Fqx "HANABI_SMOKE_TMP=$TMP_ROOT"; then
            return 0
        fi
    done
    return 1
}

private_renderer_running ||
    fail "renderer process for the private session was not found"

grep -qE 'Hanabi: \(roundedCorners\) Shell .*; using (gls|shader) effect' "$LOG" ||
    fail "effect implementation selection was not logged"

if grep -nE 'JS ERROR|Gjs-Console-(ERROR|CRITICAL)|Gjs-CRITICAL|Cogl-CRITICAL|Clutter-CRITICAL|libmutter-CRITICAL' "$LOG"; then
    fail "JavaScript/GNOME runtime error in shell log"
fi
# Renderer stdout is forwarded with the "Hanabi: (renderer)" prefix and can
# contain GTK/GDBus warnings that are not extension failures.
if grep -inE 'Hanabi:.*(error|critical)' "$LOG" | grep -v 'Hanabi: (renderer)'; then
    fail "Hanabi error/critical in shell log"
fi
# Hanabi is the only enabled user extension in this session, so any
# makeProxyWrapper warning is ours (GNOME 51 requires `new`).
if grep -in 'makeProxyWrapper' "$LOG"; then
    fail "makeProxyWrapper warning in shell log"
fi

# Disable and re-enable, then check that the renderer/wallpaper returns without
# new errors.
log_lines_before=$(wc -l <"$LOG")
gnome-extensions disable "$UUID" >/dev/null 2>&1 || true
disabled=0
for _ in $(seq 1 60); do
    if [ "$(extension_state)" != ACTIVE ]; then
        disabled=1
        break
    fi
    sleep 0.5
done
[ "$disabled" -eq 1 ] || fail "extension did not leave ACTIVE after disable"

enable_and_wait || fail "extension did not return to ACTIVE after re-enable"

reapplied=0
for _ in $(seq 1 120); do
    if tail -n +"$((log_lines_before + 1))" "$LOG" |
        grep -q 'Hanabi: (wallpaper) Wallpaper applied'; then
        reapplied=1
        break
    fi
    sleep 0.5
done
[ "$reapplied" -eq 1 ] || fail "wallpaper was not reapplied after re-enable"

new_log=$(tail -n +"$((log_lines_before + 1))" "$LOG")
if printf '%s\n' "$new_log" |
    grep -nE 'JS ERROR|Gjs-Console-(ERROR|CRITICAL)|Gjs-CRITICAL|Cogl-CRITICAL|Clutter-CRITICAL|libmutter-CRITICAL'; then
    fail "JavaScript/GNOME runtime error after re-enable"
fi
if printf '%s\n' "$new_log" | grep -inE 'Hanabi:.*(error|critical)' |
    grep -v 'Hanabi: (renderer)'; then
    fail "Hanabi error/critical after re-enable"
fi
if printf '%s\n' "$new_log" | grep -in 'makeProxyWrapper'; then
    fail "makeProxyWrapper warning after re-enable"
fi

echo "PASS: extension ACTIVE on $(gnome-shell --version), renderer and effect verified, real dconf/session data unchanged"