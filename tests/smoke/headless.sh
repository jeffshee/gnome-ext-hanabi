#!/usr/bin/env bash
# Headless GNOME Shell smoke test for Hanabi. Runs inside the container that
# run.sh starts; do not run it on a desktop session.
#
# Expects the extension installed under /prefix and a video at /test.webm.

set -euo pipefail

# gnome-extensions localizes its output; keep state parsing deterministic.
export LC_ALL=C.UTF-8

UUID=hanabi-extension@jeffshee.github.io
SCHEMA=io.github.jeffshee.hanabi-extension
LOG=/tmp/shell.log
SHELL_PID=""

fail() {
    echo "FAIL: $*" >&2
    if [ -f "$LOG" ]; then
        echo "---- shell log tail ----" >&2
        tail -n 80 "$LOG" | cut -c1-300 >&2
    fi
    exit 1
}

# wait_for SECONDS COMMAND...
wait_for() {
    local tries=$(($1 * 4))
    shift
    for _ in $(seq "$tries"); do
        "$@" >/dev/null 2>&1 && return 0
        [ -z "$SHELL_PID" ] || kill -0 "$SHELL_PID" 2>/dev/null || fail "gnome-shell exited"
        sleep 0.25
    done
    return 1
}

# Re-exec once inside a private session bus. Everything below runs there.
if [ "${HANABI_SMOKE_IN_SESSION:-0}" != 1 ]; then
    [ -d /prefix ] && [ -f /test.webm ] || fail "not in the smoke test container; use run.sh"

    export XDG_RUNTIME_DIR=/tmp/runtime GSETTINGS_BACKEND=keyfile GIO_USE_VFS=local
    export GTK_A11Y=none LIBGL_ALWAYS_SOFTWARE=1
    mkdir -p "$XDG_RUNTIME_DIR" /run/dbus "$HOME/.local/share"
    chmod 700 "$XDG_RUNTIME_DIR"
    cp -r /prefix/share/. "$HOME/.local/share/"
    export GSETTINGS_SCHEMA_DIR="$HOME/.local/share/glib-2.0/schemas"

    # GNOME Shell does not start without logind, which containers lack.
    dbus-uuidgen --ensure
    dbus-daemon --system --fork
    python3 -m dbusmock --system --template logind >/tmp/logind.log 2>&1 &
    wait_for 10 gdbus call --system -d org.freedesktop.login1 \
        -o /org/freedesktop/login1 -m org.freedesktop.DBus.Peer.Ping ||
        fail "mock logind did not start"

    export HANABI_SMOKE_IN_SESSION=1
    exec dbus-run-session -- "$0"
fi

log_count() { grep -cE "$1" "$LOG" || true; }
log_exceeds() { [ "$(log_count "$1")" -gt "$2" ]; }
renderers() { pgrep -fc '^gjs -m .*/renderer/renderer\.js' || true; }
renderers_are() { [ "$(renderers)" = "$1" ]; }
state() { gnome-extensions info "$UUID" 2>/dev/null | sed -n 's/^ *State: //p'; }
state_is() { [ "$(state)" = "$1" ]; }
shell_eval() {
    gdbus call --session -d org.gnome.Shell -o /org/gnome/Shell \
        -m org.gnome.Shell.Eval "$1" | grep -q '^(true' || fail "Eval failed: $1"
}

# The checks below read Hanabi's debug log, so they depend on these messages.
APPLIED='Hanabi: \(wallpaper\) Wallpaper applied'
LAUNCHED='Hanabi: \(extension\) Launching renderer'

gsettings set org.gnome.shell enabled-extensions "['$UUID']"
gsettings set "$SCHEMA" video-path /test.webm
gsettings set "$SCHEMA" debug-mode true

# --unsafe-mode enables org.gnome.Shell.Eval.
gnome-shell --headless --unsafe-mode --virtual-monitor 1280x720 >"$LOG" 2>&1 &
SHELL_PID=$!

wait_for 30 state_is ACTIVE || fail "extension state is '$(state)', expected ACTIVE"

# textureMapping is logged from vfunc_paint_target, so it proves the rounded
# corners effect was painted.
wait_for 20 log_exceeds "$APPLIED" 0 || fail "wallpaper was not applied"
wait_for 10 log_exceeds 'Hanabi: \(roundedCorners\) textureMapping' 0 ||
    fail "rounded corners effect was not painted"
wait_for 10 renderers_are 1 || fail "expected 1 renderer, found $(renderers)"
echo "ok: extension active, wallpaper and effect painted"

gnome-extensions disable "$UUID"
wait_for 10 renderers_are 0 || fail "renderer still running after disable"
applied=$(log_count "$APPLIED")
gnome-extensions enable "$UUID"
wait_for 20 log_exceeds "$APPLIED" "$applied" || fail "wallpaper not reapplied after enable"
echo "ok: disable and re-enable"

# A screen lock can cycle the extension several times at once (#272). It must
# launch a single renderer and not end up in a relaunch loop.
sleep 3
launched=$(log_count "$LAUNCHED")
shell_eval "const e = Main.extensionManager.lookup('$UUID').stateObj;
    for (let i = 0; i < 7; i++) { e.disable(); e.enable(); }"
wait_for 10 log_exceeds "$LAUNCHED" "$launched" || fail "no renderer after quick cycles"
sleep 12
launches=$(($(log_count "$LAUNCHED") - launched))
[ "$launches" -eq 1 ] || fail "7 quick cycles launched $launches renderers, expected 1"
renderers_are 1 || fail "expected 1 renderer after quick cycles, found $(renderers)"
echo "ok: quick disable/enable cycles"

# A renderer left over from a crashed session must be killed on enable.
gnome-extensions disable "$UUID"
wait_for 10 renderers_are 0 || fail "renderer still running after quick cycles and disable"
EXT="$HOME/.local/share/gnome-shell/extensions/$UUID"
WAYLAND_DISPLAY=$(basename "$(find "$XDG_RUNTIME_DIR" -name 'wayland-?' | head -n 1)") \
    gjs -m "$EXT/renderer/renderer.js" -P "$EXT" -F /test.webm >/dev/null 2>&1 &
orphan=$!
sleep 2
kill -0 "$orphan" 2>/dev/null || fail "could not start the leftover renderer"
gnome-extensions enable "$UUID"
orphan_gone() { ! kill -0 "$orphan" 2>/dev/null; }
wait_for 10 orphan_gone || fail "leftover renderer survived enable"
echo "ok: leftover renderer killed"

kill -0 "$SHELL_PID" 2>/dev/null || fail "gnome-shell exited"
if grep -nE "JS ERROR|makeProxyWrapper|Extension $UUID|(Cogl|Clutter|libmutter)-CRITICAL" "$LOG"; then
    fail "runtime errors in the shell log"
fi
# Renderer output is forwarded too and contains unrelated GTK/GDBus messages.
if grep -iE 'Hanabi:.*(error|critical)' "$LOG" | grep -v 'Hanabi: (renderer)'; then
    fail "Hanabi errors in the shell log"
fi

echo "PASS: $(gnome-shell --version)"
