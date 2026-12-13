# SPDX-License-Identifier: GPL-2.0-or-later
#
# tools/headless/env.sh — SOURCE this (don't run it) after start.sh:
#
#     source tools/headless/env.sh
#
# Points gsettings/dconf/gdbus at the throwaway headless session, and
# defines helpers:
#   ev 'JS'     run JavaScript inside the headless GNOME Shell (Eval)
#   check       print toggle-message-tray and our backup keys
#   startshell  start (or restart) the headless shell
#   waitshell   wait until Eval answers
#   shellpid    PID of the headless shell (exact command-line match only)

SB="${XDG_RUNTIME_DIR:-/tmp}/clipboard-panel-headless"
export XDG_CONFIG_HOME="$SB/config" XDG_DATA_HOME="$SB/data"
unset GSETTINGS_BACKEND GDK_BACKEND
if [ -f "$SB/bus" ]; then
    DBUS_SESSION_BUS_ADDRESS="$(cat "$SB/bus")"
    export DBUS_SESSION_BUS_ADDRESS
else
    echo "No headless session. Run: bash tools/headless/start.sh" >&2
fi

U=clipboard-panel@ali-zafar-awan.github.io
X=org.gnome.shell.extensions.clipboard-panel
S="$XDG_DATA_HOME/gnome-shell/extensions/$U/schemas"
HEADLESS_CMD='gnome-shell --headless --virtual-monitor 1280x800 --wayland --no-x11'

ev() {
    gdbus call --session --dest org.gnome.Shell --object-path /org/gnome/Shell \
        --method org.gnome.Shell.Eval "$1"
}

check() {
    echo "tray:  $(gsettings get org.gnome.shell.keybindings toggle-message-tray)"
    echo "dconf: [$(dconf read /org/gnome/shell/keybindings/toggle-message-tray)]"
    echo "saved: $(gsettings --schemadir "$S" get $X message-tray-binding-saved) $(gsettings --schemadir "$S" get $X saved-message-tray-binding)"
    echo "ours:  $(gsettings --schemadir "$S" get $X toggle-shortcut)"
}

# Exact match (-x) on the full command line, so it can never match the real
# shell (/usr/bin/gnome-shell --mode=…) or a devkit nested shell.
shellpid() { pgrep -xf "$HEADLESS_CMD"; }

startshell() {
    # shellcheck disable=SC2086
    setsid $HEADLESS_CMD >>"$SB/shell.log" 2>&1 </dev/null &
    disown
}

waitshell() {
    local i
    for i in $(seq 1 30); do
        [[ "$(ev 'global.context.unsafe_mode' 2>/dev/null)" == *true* ]] && return 0
        sleep 1
    done
    echo "headless shell did not answer; see $SB/shell.log" >&2
    return 1
}
