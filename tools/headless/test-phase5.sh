#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-2.0-or-later
#
# tools/headless/test-phase5.sh — automated Phase 5 checks (preferences
# window) in the headless sandbox. Starts it, runs everything, stops it.
#
#     bash tools/headless/test-phase5.sh
#
# The preferences window is a separate GTK4 process; it is driven only like a
# user would: keyboard (and screenshots). Results are read back from GSettings
# and from the Shell (Eval). Exit code 0 = all passed.
# Screenshots go to $XDG_RUNTIME_DIR/clipboard-panel-shots/phase5-*.png.

set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

bash "$HERE/start.sh" >/dev/null || exit 1
# shellcheck source=env.sh
source "$HERE/env.sh"
trap 'bash "$HERE/stop.sh" >/dev/null' EXIT

FAIL=0
expect() { # expect NAME ACTUAL EXPECTED
    if [ "$2" == "$3" ]; then echo "PASS  $1"; else echo "FAIL  $1"; echo "        expected: $3"; echo "        actual:   $2"; FAIL=1; fi
}
get()   { gsettings --schemadir "$S" get $X "$1"; }
uservalue() { dconf read "/org/gnome/shell/extensions/clipboard-panel/$1"; }
evalue() { ev "$1" | sed -E "s/^\(true, '(.*)'\)$/\1/"; }
menu_open() { evalue 'Main.panel.statusArea.dateMenu.menu.isOpen'; }
tray()  { gsettings get org.gnome.shell.keybindings toggle-message-tray; }
STATE='Main.extensionManager.lookup("clipboard-panel@ali-zafar-awan.github.io").stateObj'

# Answer GNOME's "Allow inhibiting shortcuts" prompt if it is showing.
allow_if_asked() {
    sleep 0.8
    if [ "$(evalue 'Main.modalCount')" == "1" ]; then
        press Return >/dev/null   # "Allow" is the default button
        sleep 0.5
        echo "      (GNOME asked to allow shortcut inhibiting: allowed)"
    fi
}
# Keyboard path: clicking the empty area at the bottom of the window resets
# focus to the window; then Tab visits General's rows in order
# (private mode, shortcut row via Shift+Tab, …).
focus_window() { click 640 690 >/dev/null; }
focus_shortcut_row() { focus_window; press Tab Shift_L+Tab >/dev/null; }
open_editor() { focus_shortcut_row; press Return >/dev/null; allow_if_asked; }

openprefs
expect "prefs window opened" \
    "$(evalue 'global.display.list_all_windows().filter(w => w.get_wm_class() === "org.gnome.Shell.Extensions").length')" "1"
expect "prefs process logged no JS ERROR" "$(grep -c 'JS ERROR' "$SB/bus.log")" "0"
shot phase5-general >/dev/null

echo "== Shortcut editor"
open_editor
shot phase5-editor >/dev/null
press Super_L+Shift_L+v >/dev/null; sleep 0.5
expect "Super+Shift+V saved" "$(get toggle-shortcut)" "['<Shift><Super>v']"
expect "  extension gave Super+V back to GNOME" "$(tray)" "['<Super>v', '<Super>m']"

# Super+V is grabbed by the Shell right now (GNOME's message tray has it):
# capturing it proves the dialog really inhibits system shortcuts.
open_editor
press Super_L+v >/dev/null; sleep 0.5
expect "Super+V captured although the Shell owns it" "$(get toggle-shortcut)" "['<Super>v']"
expect "  date menu did NOT open (shortcuts inhibited)" "$(menu_open)" "false"
expect "  choosing the default resets the key (no stored copy)" "$(uservalue toggle-shortcut)" ""
expect "  extension took Super+V again" "$(tray)" "['<Super>m']"
shot phase5-default >/dev/null

open_editor
press Super_L+l >/dev/null; sleep 0.5
shot phase5-conflict >/dev/null
expect "Super+L (lock screen) not saved: conflict warning shown" "$(get toggle-shortcut)" "['<Super>v']"
press Escape >/dev/null; sleep 0.5
expect "  Escape cancels, setting unchanged" "$(get toggle-shortcut)" "['<Super>v']"

# Mouse path: clicking the row opens the editor too.
click 560 232 >/dev/null; allow_if_asked
press Super_L+l Return >/dev/null; sleep 0.5
expect "conflict accepted with Enter (= Set Anyway); editor opened by click" "$(get toggle-shortcut)" "['<Super>l']"
gsettings --schemadir "$S" reset $X toggle-shortcut; sleep 0.3

open_editor
press a >/dev/null; sleep 0.3
shot phase5-plain-key >/dev/null
expect "plain letter refused" "$(get toggle-shortcut)" "['<Super>v']"
press BackSpace >/dev/null; sleep 0.5
expect "Backspace disables the shortcut" "$(get toggle-shortcut)" "@as []"
expect "  extension gave Super+V back to GNOME" "$(tray)" "['<Super>v', '<Super>m']"
shot phase5-disabled >/dev/null

open_editor
press Super_L+Alt_L+c >/dev/null; sleep 0.5
expect "Super+Alt+C saved" "$(get toggle-shortcut)" "['<Alt><Super>c']"
shot phase5-custom >/dev/null
# The reset button sits right of the shortcut label: Tab from the row.
focus_shortcut_row; press Tab Return >/dev/null; sleep 0.5
expect "reset button restores the default" "$(get toggle-shortcut)" "['<Super>v']"
expect "  and leaves no stored value" "$(uservalue toggle-shortcut)" ""

echo "== Live settings (bound both ways)"
gsettings --schemadir "$S" set $X private-mode true; sleep 0.5
expect "private-mode set elsewhere -> panel toggle follows" "$(evalue "$STATE._section._privateButton.checked")" "true"
shot phase5-private-from-gsettings >/dev/null
gsettings --schemadir "$S" reset $X private-mode; sleep 0.3
focus_window; press Tab Return >/dev/null; sleep 0.5
expect "Private mode switch (keyboard) writes the setting" "$(get private-mode)" "true"
press Return >/dev/null; sleep 0.3
expect "  and back" "$(get private-mode)" "false"

# Spin rows: the "+" / "−" buttons (coordinates from phase5-general.png).
click 874 506 >/dev/null; click 874 506 >/dev/null; sleep 0.5
expect "Maximum items: + twice -> 27" "$(get max-items)" "27"
expect "  store limit follows live" "$(evalue "$STATE._store.maxItems")" "27"
click 834 561 >/dev/null; sleep 0.5
expect "Maximum text size: − once (step 10) -> 90" "$(get max-text-kib)" "90"
shot phase5-spins >/dev/null
gsettings --schemadir "$S" set $X max-items 300 2>/dev/null
expect "out-of-range value rejected by the schema" "$(get max-items)" "27"
gsettings --schemadir "$S" reset $X max-items
gsettings --schemadir "$S" reset $X max-text-kib

echo "== Privacy page"
click 700 118 >/dev/null; sleep 0.5   # "Privacy" tab
shot phase5-privacy-empty >/dev/null
gsettings --schemadir "$S" set $X ignored-apps "['org.gnome.TextEditor.desktop', 'no.such.App.desktop']"; sleep 0.8
shot phase5-privacy-list >/dev/null
expect "ignored list set elsewhere is stored (rows: see screenshot)" "$(get ignored-apps)" "['org.gnome.TextEditor.desktop', 'no.such.App.desktop']"

click 873 346 >/dev/null; sleep 0.5   # trash button of the 2nd row
expect "remove button deletes that app only" "$(get ignored-apps)" "['org.gnome.TextEditor.desktop']"

# Add… → chooser → search → Enter picks the first match. The sandbox's
# prefs window belongs to the app that started the test (VS Code when run
# from VS Code), so ignoring THAT app must stop recording while it's focused.
APP="$(evalue 'imports.gi.Shell.WindowTracker.get_default().get_window_app(global.display.focus_window)?.get_id()' | tr -d '"')"
echo "      (focused app in the sandbox: $APP)"
click 862 208 >/dev/null; sleep 0.8
shot phase5-chooser >/dev/null
press_text "${APP%.desktop}" >/dev/null; sleep 0.5
shot phase5-chooser-search >/dev/null
press Return >/dev/null; sleep 0.8
expect "chooser added the searched app" "$(get ignored-apps)" "['org.gnome.TextEditor.desktop', '$APP']"
shot phase5-privacy-added >/dev/null

copy_count() { # copy a test string while the prefs window is focused
    evalue "(async () => {
        const St = imports.gi.St;
        St.Clipboard.get_default().set_text(St.ClipboardType.CLIPBOARD, '$1');
        await new Promise(r => GLib.timeout_add(GLib.PRIORITY_DEFAULT, 600, () => { r(); return GLib.SOURCE_REMOVE; }));
        return $STATE._store.items.filter(i => i.text === '$1').length;
    })()"
}
expect "copy while an ignored app is focused is NOT recorded (SEC-4)" "$(copy_count ignored-test-1)" "0"
gsettings --schemadir "$S" set $X ignored-apps "['org.gnome.TextEditor.desktop']"; sleep 0.5
expect "  after removing it, copies are recorded again" "$(copy_count ignored-test-2)" "1"
gsettings --schemadir "$S" reset $X ignored-apps; sleep 0.5
shot phase5-privacy-empty-again >/dev/null

echo "== Logs"
expect "prefs process: no JS ERROR / CRITICAL" \
    "$(grep -cE 'JS ERROR|Gtk-CRITICAL|Adw-CRITICAL' "$SB/bus.log")" "0"
expect "shell: no JS ERROR" "$(grep -c 'JS ERROR' "$SB/shell.log")" "0"

echo
[ $FAIL -eq 0 ] && echo "ALL PASSED. Screenshots: $SHOTS/phase5-*.png" || echo "SOME CHECKS FAILED (logs: $SB/bus.log, $SB/shell.log)"
exit $FAIL
