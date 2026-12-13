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
unset GSETTINGS_SCHEMA_DIR
# VS Code (snap) points these at its own old copies of GNOME's schemas and
# data; the test shell must use the system ones.
export XDG_DATA_DIRS=/usr/share/ubuntu:/usr/share/gnome:/usr/local/share:/usr/share:/var/lib/snapd/desktop
# The sandbox has its own keyring daemon (started by start.sh). Point
# keyring discovery at it, never at the real one in $XDG_RUNTIME_DIR/keyring.
KEYRING_RUN="$SB/keyring-run"
export GNOME_KEYRING_CONTROL="$KEYRING_RUN/keyring"
if [ -f "$SB/bus" ]; then
    DBUS_SESSION_BUS_ADDRESS="$(cat "$SB/bus")"
    export DBUS_SESSION_BUS_ADDRESS
else
    echo "No headless session. Run: bash tools/headless/start.sh" >&2
fi

U=clipboard-panel@ali-zafar-awan.github.io
PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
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

# PID of whatever owns the Secret Service on the SANDBOX bus (our keyring
# daemon), asked from that bus itself: never matches the real keyring.
keyringpid() {
    gdbus call --session --dest org.freedesktop.DBus --object-path /org/freedesktop/DBus \
        --method org.freedesktop.DBus.GetConnectionUnixProcessID org.freedesktop.secrets 2>/dev/null |
        sed -nE 's/^\(uint32 ([0-9]+),\)$/\1/p'
}

# startkeyring — unlocked throwaway login keyring for the sandbox: files in
# $XDG_DATA_HOME/keyrings, control socket in $KEYRING_RUN. If it dies, D-Bus
# would auto-start another one: the activation environment points that one
# at the sandbox too (it then finds the keyring LOCKED and asks to unlock).
startkeyring() {
    mkdir -p -m 700 "$KEYRING_RUN"
    dbus-update-activation-environment XDG_RUNTIME_DIR="$KEYRING_RUN" \
        GNOME_KEYRING_CONTROL="$GNOME_KEYRING_CONTROL" \
        XDG_DATA_HOME="$XDG_DATA_HOME" XDG_CONFIG_HOME="$XDG_CONFIG_HOME"
    printf '%s' 'sandbox-only-password' |
        XDG_RUNTIME_DIR="$KEYRING_RUN" gnome-keyring-daemon --unlock \
            --components=secrets --control-directory="$GNOME_KEYRING_CONTROL" >/dev/null
}

# restartkeyring — the test's way to "unlock" a keyring it locked: replace
# the daemon with a fresh unlocked one. If something talks to the secret
# service in between, D-Bus auto-starts a daemon that finds the keyring
# locked; then kill that one (it's on the sandbox bus) and try again.
restartkeyring() {
    local i j old pid
    for i in 1 2 3 4 5; do
        old="$(keyringpid)"
        if [ -n "$old" ]; then
            kill "$old"
            # Wait until it has really exited (it owns the bus name until then).
            for j in $(seq 1 50); do kill -0 "$old" 2>/dev/null || break; sleep 0.1; done
        fi
        startkeyring
        pid="$(keyringpid)"
        [[ -n "$pid" && "$pid" != "$old" && "$(ps -o args= -p "$pid")" == *--unlock* ]] && return 0
    done
    echo "could not restart the sandbox keyring unlocked" >&2
    return 1
}

# secret lookup|clear|store JSON|lock — the extension's keyring item (secret.js)
secret() { gjs -m "$PROJECT_DIR/tools/headless/secret.js" "$@"; }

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

SHOTS="${XDG_RUNTIME_DIR:-/tmp}/clipboard-panel-shots"

# shot NAME — screenshot of the headless screen to $SHOTS/NAME.png
shot() {
    mkdir -p "$SHOTS"
    ev "(async () => {
        const file = Gio.File.new_for_path('$SHOTS/$1.png');
        const stream = file.replace(null, false, Gio.FileCreateFlags.NONE, null);
        await new Shell.Screenshot().screenshot(false, stream);
        stream.close(null);
        return '$SHOTS/$1.png';
    })()"
}

# press KEYS... — each argument is one chord, keys joined by "+", using
# Clutter key names without KEY_: press Super_L+v  Down  Return  Control_L+a
# Text: press_text 'hello' types characters one by one.
press() {
    local chords=""
    for chord in "$@"; do chords+="'$chord',"; done
    ev "(async () => {
        const Clutter = imports.gi.Clutter;
        const wait = ms => new Promise(r => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => { r(); return GLib.SOURCE_REMOVE; }));
        const kb = globalThis.__clipboardPanelTestKeyboard;
        if (!kb) throw new Error('no test keyboard; run inputdevices first');
        for (const chord of [$chords]) {
            const keys = chord.split('+').map(n => {
                const k = Clutter['KEY_' + n];
                if (k === undefined) throw new Error('unknown key ' + n);
                return k;
            });
            for (const k of keys) kb.notify_keyval(GLib.get_monotonic_time(), k, Clutter.KeyState.PRESSED);
            for (const k of keys.reverse()) kb.notify_keyval(GLib.get_monotonic_time(), k, Clutter.KeyState.RELEASED);
            await wait(300);
        }
        return 'ok';
    })()"
}

press_text() {
    local chords=() i c
    for ((i = 0; i < ${#1}; i++)); do
        c="${1:i:1}"
        [ "$c" = " " ] && c=space
        chords+=("$c")
    done
    press "${chords[@]}"
}

# openprefs — open our preferences window inside the headless shell.
# GNOME starts it via D-Bus activation, so the bus needs the display name.
openprefs() {
    local wd
    wd="$(ev 'GLib.getenv("WAYLAND_DISPLAY")' | sed -E "s/.*'\"(.*)\"'.*/\1/")"
    # The real runtime dir only while the app starts (it needs the display
    # socket there); then back to the keyring-safe value (see startkeyring).
    dbus-update-activation-environment WAYLAND_DISPLAY="$wd" \
        XDG_RUNTIME_DIR="$XDG_RUNTIME_DIR" \
        XDG_DATA_HOME="$XDG_DATA_HOME" XDG_CONFIG_HOME="$XDG_CONFIG_HOME"
    gnome-extensions prefs "$U"
    sleep 3
    dbus-update-activation-environment XDG_RUNTIME_DIR="$KEYRING_RUN"
}

# click X Y — left click at screen coordinates (as in a screenshot).
click() {
    ev "(async () => {
        const Clutter = imports.gi.Clutter;
        const wait = ms => new Promise(r => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => { r(); return GLib.SOURCE_REMOVE; }));
        const p = globalThis.__clipboardPanelTestPointer;
        if (!p) throw new Error('no test pointer; run inputdevices first');
        p.notify_absolute_motion(GLib.get_monotonic_time(), $1, $2);
        await wait(150);
        p.notify_button(GLib.get_monotonic_time(), Clutter.BUTTON_PRIMARY, Clutter.ButtonState.PRESSED);
        await wait(80);
        p.notify_button(GLib.get_monotonic_time(), Clutter.BUTTON_PRIMARY, Clutter.ButtonState.RELEASED);
        await wait(500);
        return 'ok';
    })()"
}

# scroll X Y STEPS — mouse wheel at X,Y (positive STEPS = down).
scroll() {
    ev "(async () => {
        const Clutter = imports.gi.Clutter;
        const wait = ms => new Promise(r => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => { r(); return GLib.SOURCE_REMOVE; }));
        const p = globalThis.__clipboardPanelTestPointer;
        p.notify_absolute_motion(GLib.get_monotonic_time(), $1, $2);
        await wait(150);
        const dir = $3 > 0 ? Clutter.ScrollDirection.DOWN : Clutter.ScrollDirection.UP;
        for (let i = 0; i < Math.abs($3); i++) {
            p.notify_discrete_scroll(GLib.get_monotonic_time(), dir, Clutter.ScrollSource.WHEEL);
            await wait(60);
        }
        await wait(400);
        return 'ok';
    })()"
}

# clickactor 'JS expression giving a Shell actor' — click its centre.
clickactor() {
    local pos
    pos="$(ev "(() => { const a = $1; const [x, y] = a.get_transformed_position(); return Math.round(x + a.width / 2) + ' ' + Math.round(y + a.height / 2); })()" |
        sed -E "s/^\(true, '\"(.*)\"'\)$/\1/")"
    # shellcheck disable=SC2086
    click $pos
}

# closeprefs — end the preferences process that owns the window in the
# HEADLESS shell (PID as reported by that compositor), so the next openprefs
# loads fresh code (GJS caches imported modules).
closeprefs() {
    local pid
    pid="$(ev 'global.display.list_all_windows().find(w => w.get_wm_class() === "org.gnome.Shell.Extensions")?.get_pid() ?? 0' \
        | sed -E "s/.*'([0-9]+)'.*/\1/")"
    if [ -n "$pid" ] && [ "$pid" != 0 ]; then
        kill "$pid" && echo "closed prefs process $pid"
        sleep 1
    fi
}

# inputdevices — create ONE virtual keyboard and ONE virtual pointer in the
# headless shell and keep them for its whole life. The headless shell has no
# real input devices, so if test devices came and went, apps would see the
# keyboard/mouse disappear and lose focus. start.sh calls this once.
inputdevices() {
    ev "(() => {
        const Clutter = imports.gi.Clutter;
        const seat = Clutter.get_default_backend().get_default_seat();
        globalThis.__clipboardPanelTestKeyboard ??= seat.create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
        globalThis.__clipboardPanelTestPointer ??= seat.create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);
        return 'ok';
    })()"
}
