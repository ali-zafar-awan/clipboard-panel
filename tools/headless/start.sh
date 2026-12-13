#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-2.0-or-later
#
# tools/headless/start.sh — start a headless, fully isolated GNOME Shell
# with this extension enabled, for SCRIPTED tests (no window appears).
#
#     bash tools/headless/start.sh        # start
#     source tools/headless/env.sh        # then: check, ev '…'
#     bash tools/headless/stop.sh         # stop and delete the sandbox
#
# Isolation (same idea as nested-session.sh):
#   * private D-Bus session bus (dbus-run-session)
#   * XDG_CONFIG_HOME -> throwaway dconf database (real settings untouched)
#   * XDG_DATA_HOME   -> throwaway extensions folder with only:
#       - this extension (symlink to the project), and
#       - unsafe-helper@test.local: a TEST-ONLY extension that turns on
#         "unsafe mode", which GNOME requires before org.gnome.Shell.Eval
#         will run JavaScript. It exists only inside this sandbox and is
#         never part of the real extension.
#   * its own unlocked keyring daemon (throwaway password, files under
#     XDG_DATA_HOME), so storage tests never touch your real keyring
#   * --headless --virtual-monitor: draws into memory, not on your screen.
# Key presses for tests are made with a Clutter virtual keyboard INSIDE the
# headless shell (see keys-phase4.js), so they never reach the real desktop.

set -euo pipefail

PROJECT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
HERE="$PROJECT/tools/headless"
SB="${XDG_RUNTIME_DIR:-/tmp}/clipboard-panel-headless"
UUID="clipboard-panel@ali-zafar-awan.github.io"
# Which copy of the extension to load: the project folder (default), or an
# installed copy of the release zip (EXT_DIR=/path/to/installed/<uuid>).
EXT_DIR="${EXT_DIR:-$PROJECT}"

if [ -e "$SB/bus" ]; then
    echo "Already running (sandbox $SB). Stop it with: bash tools/headless/stop.sh" >&2
    exit 1
fi
if [ ! -f "$EXT_DIR/schemas/gschemas.compiled" ]; then
    echo "Schema not compiled. Run: glib-compile-schemas schemas/" >&2
    exit 1
fi

unset GSETTINGS_BACKEND GDK_BACKEND
unset GSETTINGS_SCHEMA_DIR
# VS Code (snap) points these at its own old copies of GNOME's schemas and
# data; the test shell must use the system ones.
export XDG_DATA_DIRS=/usr/share/ubuntu:/usr/share/gnome:/usr/local/share:/usr/share:/var/lib/snapd/desktop
export XDG_CONFIG_HOME="$SB/config" XDG_DATA_HOME="$SB/data"
EXT="$XDG_DATA_HOME/gnome-shell/extensions"
mkdir -p "$XDG_CONFIG_HOME" "$EXT"
ln -sfn "$EXT_DIR" "$EXT/$UUID"
ln -sfn "$HERE/unsafe-helper@test.local" "$EXT/unsafe-helper@test.local"

# Bus holder: keeps the private bus (and dconf) alive until stop.sh.
setsid dbus-run-session -- bash -c '
    echo "$DBUS_SESSION_BUS_ADDRESS" > "$1/bus"
    gsettings set org.gnome.shell enabled-extensions \
        "[\"unsafe-helper@test.local\", \"$2\"]"
    gsettings set org.gnome.shell welcome-dialog-last-shown-version "999"
    : > "$1/ready"
    while [ ! -e "$1/stop" ]; do sleep 1; done
' _ "$SB" "$UUID" >"$SB/bus.log" 2>&1 </dev/null &
disown

for _ in $(seq 1 20); do [ -e "$SB/ready" ] && break; sleep 0.5; done
[ -e "$SB/ready" ] || { echo "private bus did not start; see $SB/bus.log" >&2; exit 1; }

# shellcheck source=env.sh
source "$HERE/env.sh"
startkeyring
[ -n "$(keyringpid)" ] || { echo "sandbox keyring did not start" >&2; exit 1; }
startshell
waitshell
inputdevices >/dev/null
# Hide notification banners ("unsafe mode", "screen lock disabled"): they
# would cover the top of windows in screenshots.
ev 'Main.messageTray.bannerBlocked = true' >/dev/null
echo "Headless GNOME Shell ready (PID $(shellpid)). Log: $SB/shell.log"
grep -E "$UUID|JS ERROR" "$SB/shell.log" || true
