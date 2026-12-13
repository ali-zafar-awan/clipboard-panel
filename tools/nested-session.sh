#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-2.0-or-later
#
# Start a throwaway GNOME Shell in a window ("devkit", GNOME 49+) with this
# extension enabled, so a bug can never break your real desktop.
#
# Isolation:
#   * dbus-run-session  -> a private session bus, separate from your desktop's
#   * XDG_CONFIG_HOME   -> a temporary, empty settings (dconf) database.
#     Anything the nested session changes — enabled extensions, our Super+V
#     takeover of toggle-message-tray — is thrown away on exit. Your real
#     session's settings are never touched.
#
# Usage:  bash tools/nested-session.sh
# Needs:  sudo apt install mutter-dev-bin

set -euo pipefail

# --- Clean environment ------------------------------------------------------
# Some terminals (notably VS Code installed as a snap) inject variables that
# break a nested GNOME Shell:
#   GDK_BACKEND=x11         -> the devkit window tries the NESTED shell's
#                              private X server and fails ("Invalid
#                              MIT-MAGIC-COOKIE-1 key", "Failed to open display")
#   GSETTINGS_BACKEND=keyfile -> settings go to a text file instead of dconf,
#                              so the nested shell wouldn't behave like a real
#                              session
#   GIO_LAUNCHED_DESKTOP_FILE* -> make apps think they were launched by VS Code
unset GDK_BACKEND GSETTINGS_BACKEND GIO_LAUNCHED_DESKTOP_FILE GIO_LAUNCHED_DESKTOP_FILE_PID
unset GSETTINGS_SCHEMA_DIR
# VS Code (snap) points these at its own old copies of GNOME's schemas and
# data; the test shell must use the system ones.
export XDG_DATA_DIRS=/usr/share/ubuntu:/usr/share/gnome:/usr/local/share:/usr/share:/var/lib/snapd/desktop

UUID="clipboard-panel@ali-zafar-awan.github.io"
EXT_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions/$UUID"
LOG="${XDG_RUNTIME_DIR:?XDG_RUNTIME_DIR is not set}/clipboard-panel-nested.log"

# --- Preflight checks -------------------------------------------------------

if ! dpkg-query -W -f='${Status}' mutter-dev-bin 2>/dev/null | grep -q 'install ok installed'; then
    echo "The devkit viewer is missing. Install it with:" >&2
    echo "    sudo apt install mutter-dev-bin" >&2
    exit 1
fi

if [[ ! -f "$EXT_DIR/metadata.json" ]]; then
    echo "Extension not found at: $EXT_DIR" >&2
    echo "Link it first (see README, 'Install for development')." >&2
    exit 1
fi

if [[ ! -f "$EXT_DIR/schemas/gschemas.compiled" ]]; then
    echo "Schema not compiled. Run:  glib-compile-schemas \"$EXT_DIR/schemas\"" >&2
    exit 1
fi

# --- Throwaway settings database --------------------------------------------

SANDBOX="$(mktemp -d -t clipboard-panel-nested.XXXXXX)"
trap 'rm -rf "$SANDBOX"' EXIT
export XDG_CONFIG_HOME="$SANDBOX/config"
mkdir -p "$XDG_CONFIG_HOME"

# --- Run --------------------------------------------------------------------
# Everything inside 'bash -c' shares the private bus, so the helper prompt at
# the end can talk to the nested shell with gnome-extensions.

dbus-run-session -- bash -c '
    set -euo pipefail
    UUID="$1"
    LOG="$2"

    # Enable only our extension, in the throwaway database.
    gsettings set org.gnome.shell enabled-extensions "[\"$UUID\"]"

    gnome-shell --devkit --wayland >"$LOG" 2>&1 &
    SHELL_PID=$!
    trap "kill $SHELL_PID 2>/dev/null || true; wait $SHELL_PID 2>/dev/null || true" EXIT

    cat <<EOF

  Nested GNOME Shell is starting in a new window.

  Logs (run in a second terminal):
      tail -f "$LOG"

  Commands you can type here (they control the NESTED shell only):
      gnome-extensions info    $UUID
      gnome-extensions disable $UUID
      gnome-extensions enable  $UUID

  Type "exit" (or press Ctrl+D) to stop the nested shell.

EOF
    PS1="[nested] \$ " bash --norc --noprofile -i
' _ "$UUID" "$LOG"
