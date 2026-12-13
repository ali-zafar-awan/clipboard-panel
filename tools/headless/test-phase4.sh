#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-2.0-or-later
#
# tools/headless/test-phase4.sh — automated Phase 4 checks (Super+V takeover)
# in the headless sandbox. Starts it, runs everything, stops it.
#
#     bash tools/headless/test-phase4.sh
#
# Exit code 0 = all passed. Screenshots go to $XDG_RUNTIME_DIR/clipboard-panel-shots/.

set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SHOTS="${XDG_RUNTIME_DIR:-/tmp}/clipboard-panel-shots"
mkdir -p "$SHOTS"

bash "$HERE/start.sh" || exit 1
# shellcheck source=env.sh
source "$HERE/env.sh"
trap 'bash "$HERE/stop.sh" >/dev/null' EXIT

FAIL=0
expect() { # expect NAME ACTUAL EXPECTED
    if [ "$2" == "$3" ]; then echo "PASS  $1"; else echo "FAIL  $1"; echo "        expected: $3"; echo "        actual:   $2"; FAIL=1; fi
}
tray()  { gsettings get org.gnome.shell.keybindings toggle-message-tray; }
dread() { dconf read /org/gnome/shell/keybindings/toggle-message-tray; }
flag()  { gsettings --schemadir "$S" get $X message-tray-binding-saved; }
saved() { gsettings --schemadir "$S" get $X saved-message-tray-binding; }
DEFAULT="['<Super>v', '<Super>m']"
TAKEN="['<Super>m']"

expect_taken() {
    expect "$1: GNOME list without <Super>v" "$(tray)" "$TAKEN"
    expect "$1: backup flag set" "$(flag)" "true"
    expect "$1: backup holds the original" "$(saved)" "$DEFAULT"
}
expect_restored() {
    expect "$1: GNOME list restored" "$(tray)" "$DEFAULT"
    expect "$1: key reset to default (dconf empty)" "$(dread)" ""
    expect "$1: backup flag cleared" "$(flag)" "false"
    expect "$1: backup emptied" "$(saved)" "@as []"
}

echo "== Settings takeover"
expect_taken "A enabled"
gnome-extensions disable $U; sleep 1
expect_restored "B disabled"
for n in 1 2 3; do
    gnome-extensions enable $U; sleep 1; expect_taken "C$n enabled"
    gnome-extensions disable $U; sleep 1; expect_restored "C$n disabled"
done
gnome-extensions enable $U; sleep 1
expect "registered with NORMAL|OVERVIEW|POPUP" "$(ev 'Main.wm._allowedKeybindings["toggle-shortcut"]')" "(true, '131')"

gsettings --schemadir "$S" set $X toggle-shortcut "['<Super><Shift>v']"; sleep 1
expect "D shortcut changed: <Super>v given back" "$(tray)" "$DEFAULT"
gsettings --schemadir "$S" reset $X toggle-shortcut; sleep 1
expect "D shortcut reset: <Super>v taken again" "$(tray)" "$TAKEN"

echo "== Keys (virtual keyboard inside the headless shell)"
result="$(ev "const SHOTS='$SHOTS'; $(cat "$HERE/keys-phase4.js")")"
echo "$result" | grep -q "^(true," || { echo "FAIL  keys script: $result"; FAIL=1; }
# The script returns a JSON object of name -> boolean; every value must be true.
for pair in $(echo "$result" | grep -o '"[A-Za-z0-9_]*":\(true\|false\)'); do
    name="${pair%%:*}"; value="${pair##*:}"
    expect "${name//\"/}" "$value" "true"
done

echo "== Crash simulation"
pid="$(shellpid)"
kill -9 "$pid"; sleep 2
expect "G shell killed (no disable)" "$(shellpid)" ""
expect_taken "G after crash"
startshell; waitshell; inputdevices >/dev/null; sleep 1
expect_taken "G after restart (backup reused, not overwritten)"
gnome-extensions disable $U; sleep 1
expect_restored "G disable after crash"

echo "== Log"
expect "no JS ERROR in shell log" "$(grep -c 'JS ERROR' "$SB/shell.log")" "0"
expect "no 'could not register' warning" "$(grep -c 'could not register' "$SB/shell.log")" "0"

echo
[ $FAIL -eq 0 ] && echo "ALL PASSED. Screenshots: $SHOTS" || echo "SOME CHECKS FAILED (log: $SB/shell.log)"
exit $FAIL
