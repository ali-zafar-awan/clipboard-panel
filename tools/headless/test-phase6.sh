#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-2.0-or-later
#
# tools/headless/test-phase6.sh — automated Phase 6 checks (expiry, saved
# history in the keyring, lock behaviour, prefs rows, security greps) in the
# headless sandbox. Starts it, runs everything, stops it.
#
#     bash tools/headless/test-phase6.sh      (takes about 2 minutes)
#
# The sandbox has its OWN keyring daemon (start.sh); your real keyring is
# never touched. Locking is simulated exactly like GNOME does it: the session
# mode "unlock-dialog" is pushed (extensions get disabled) and popped again.
# Exit code 0 = all passed. Screenshots: $XDG_RUNTIME_DIR/clipboard-panel-shots/phase6-*.png

set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT="$(cd "$HERE/../.." && pwd)"

bash "$HERE/start.sh" >/dev/null || exit 1
# shellcheck source=env.sh
source "$HERE/env.sh"
trap 'bash "$HERE/stop.sh" >/dev/null' EXIT

FAIL=0
expect() { # expect NAME ACTUAL EXPECTED
    if [ "$2" == "$3" ]; then echo "PASS  $1"; else echo "FAIL  $1"; echo "        expected: $3"; echo "        actual:   $2"; FAIL=1; fi
}
G()      { gsettings --schemadir "$S" "$@"; }
evalue() { ev "$1" | sed -E "s/^\(true, '(.*)'\)$/\1/"; }
STATE="Main.extensionManager.lookup('$U')"
EXT="$STATE.stateObj"

copy()   { ev "imports.gi.St.Clipboard.get_default().set_text(imports.gi.St.ClipboardType.CLIPBOARD, '$1')" >/dev/null; sleep 0.6; }
# History as text, pinned items marked with *:  two,one*
items()  { evalue "($EXT?._store?.items ?? []).map(i => i.text + (i.pinned ? '*' : '')).join()" | sed -E 's/^"(.*)"$/\1/'; }
pin()    { ev "{ const s = $EXT._store; s.setPinned(s.items.find(i => i.text === '$1').id, true); }" >/dev/null; }
# Saved copy in the keyring, same format; "none" if there is no item.
saved()  {
    secret lookup | python3 -c '
import json, sys
raw = json.loads(sys.stdin.read())
if raw is None: print("none"); sys.exit()
try: data = json.loads(raw)
except ValueError: print("invalid"); sys.exit()
print(",".join(i["text"] + ("*" if i["pinned"] else "") for i in data["items"]))'
}
state()  { evalue "$STATE.state"; }   # 1 = enabled, 2 = disabled
lock()   { ev "Main.sessionMode.pushMode('unlock-dialog')" >/dev/null; sleep 1.5; }
unlock() { ev "Main.sessionMode.popMode('unlock-dialog')" >/dev/null; sleep 2; }
disable_ext() { ev "Main.extensionManager.disableExtension('$U')" >/dev/null; sleep 1.5; }
enable_ext()  { ev "Main.extensionManager.enableExtension('$U')" >/dev/null; sleep 2; }
# import_old TEXT SECONDS_AGO [true] — put an item with an old timestamp in the history
import_old() { ev "$EXT._store.importItems([{text: '$1', createdAt: Date.now() - $2 * 1000, pinned: ${3:-false}}])" >/dev/null; }
wipe()   { ev "$EXT._store.clear({keepPinned: false})" >/dev/null; }
SAVE_WAIT=3   # saves happen 2 s after the last change

echo "== Defaults (SEC-1)"
expect "persist-history is off by default" "$(G get $X persist-history)" "false"
copy default-1
sleep $SAVE_WAIT
expect "  nothing is saved in the keyring while off" "$(saved)" "none"
wipe

echo "== Expiry (SEC-6)"
import_old old-unpinned 600; import_old old-pinned 600 true; copy fresh
G set $X expiry-minutes 5; sleep 0.5
expect "setting expiry removes old unpinned items at once, keeps pinned" "$(items)" "fresh,old-pinned*"
G set $X expiry-minutes 1; sleep 0.5
import_old aging 45
echo "      (waiting 65 s for the once-a-minute check)"
sleep 65
expect "  timer removes items as they get too old" "$(items)" "old-pinned*"
G set $X expiry-minutes 0; import_old ancient 99999; sleep 0.5
expect "  expiry 0 = never" "$(items)" "old-pinned*,ancient"
wipe

echo "== Saving in the keyring (D-3)"
G set $X persist-pinned-only false
G set $X persist-history true; sleep 1
copy one; copy two; pin one; sleep $SAVE_WAIT
expect "on: history saved (2 s after the last change)" "$(saved)" "two,one*"
G set $X persist-pinned-only true; sleep $SAVE_WAIT
expect "  pinned-only saves only pinned items" "$(saved)" "one*"
G set $X persist-pinned-only false; sleep $SAVE_WAIT
expect "  back to all items" "$(saved)" "two,one*"

echo "== Lock / unlock (D-2, SEC-7)"
lock
expect "locked: extension disabled" "$(state)" "2"
expect "  clear-on-lock: saved copy keeps only pinned" "$(saved)" "one*"
unlock
expect "unlock: pinned item restored, still pinned" "$(items)" "one*"
G set $X clear-on-lock false
copy three; sleep $SAVE_WAIT
lock
expect "clear-on-lock off: saved copy keeps everything" "$(saved)" "three,one*"
unlock
expect "  and it all comes back after unlock" "$(items)" "three,one*"
G set $X clear-on-lock true

echo "== Restart (logout/login)"
disable_ext; enable_ext
expect "disable/enable (not a lock) keeps everything" "$(items)" "three,one*"
kill "$(shellpid)"; sleep 2; startshell; waitshell; inputdevices >/dev/null; sleep 2
expect "whole shell restarted: history restored from the keyring" "$(items)" "three,one*"

echo "== Untrusted saved data"
disable_ext
now=$(date +%s%3N)
secret store "{\"version\":1,\"items\":[{\"text\":\"keep\",\"createdAt\":$((now - 7200000)),\"pinned\":true},{\"text\":\"stale\",\"createdAt\":$((now - 7200000)),\"pinned\":false},{\"text\":\"ok\",\"createdAt\":$now}]}" >/dev/null
G set $X expiry-minutes 5
enable_ext
expect "expiry also applies to loaded items" "$(items)" "ok,keep*"
G set $X expiry-minutes 0
disable_ext
secret store 'garbage{"version":' >/dev/null
enable_ext
expect "corrupt saved copy: extension still enabled" "$(state)" "1"
expect "  nothing loaded from it" "$(items)" ""
copy after-garbage; sleep $SAVE_WAIT
expect "  and it is replaced by a valid copy" "$(saved)" "after-garbage"

echo "== Keyring daemon restarted while saving is on"
restartkeyring
copy after-daemon-restart; sleep $SAVE_WAIT
expect "save recovers with a fresh keyring session" "$(saved)" "after-daemon-restart,after-garbage"
expect "  without any warning" "$(grep -c 'clipboard-panel: keyring' "$SB/shell.log")" "0"

echo "== Turning it off (SEC-1)"
G set $X persist-history false; sleep 1.5
expect "off: saved copy deleted from the keyring" "$(saved)" "none"
copy while-off; sleep $SAVE_WAIT
expect "  and nothing is saved afterwards" "$(saved)" "none"
wipe

echo "== Keyring locked (failure path)"
secret store '{"version":1,"items":[{"text":"precious","createdAt":5,"pinned":true}]}' >/dev/null
secret lock >/dev/null
G set $X persist-history true; sleep 1
copy during-locked; sleep $SAVE_WAIT
expect "no unlock prompt from the extension" "$(evalue 'Main.modalCount')" "0"
expect "  one warning, no details" "$(grep -c 'clipboard-panel: keyring load failed, history kept in memory only (KeyringLockedError)' "$SB/shell.log")" "1"
expect "  still recording in memory" "$(items)" "during-locked"
restartkeyring   # "unlock": a fresh daemon started with the sandbox password
expect "  saved copy NOT overwritten" "$(saved)" "precious*"
G set $X persist-history false; sleep 1.5
expect "  turning off still deletes it" "$(saved)" "none"
wipe

echo "== Preferences rows"
for key in persist-history persist-pinned-only clear-on-lock expiry-minutes; do G reset $X $key; done
openprefs
click 700 118 >/dev/null; sleep 1          # Privacy tab
shot phase6-prefs-off >/dev/null
click 868 606 >/dev/null                   # "Save history in the keyring"
expect "switch turns saving on" "$(G get $X persist-history)" "true"
sleep 1   # the detail rows become sensitive when prefs hears the change
click 868 661 >/dev/null                   # "Save only pinned items"
expect "  pinned-only switch" "$(G get $X persist-pinned-only)" "false"
click 868 716 >/dev/null                   # "Keep only pinned items when locking"
expect "  clear-on-lock switch" "$(G get $X clear-on-lock)" "false"
click 874 408 >/dev/null; click 874 408 >/dev/null   # expiry "+"
expect "expiry spin row" "$(G get $X expiry-minutes)" "2"
shot phase6-prefs-on >/dev/null
copy from-prefs-test; sleep $SAVE_WAIT
got="$(saved)"
expect "  extension saves while prefs are open" "$got" "from-prefs-test"
[ "$got" == "from-prefs-test" ] || {
    echo "        storage: $(evalue "JSON.stringify({loaded: $EXT._storage._loaded, failed: $EXT._storage._failed, items: $EXT._store.items.map(i => i.text)})")"
    grep 'clipboard-panel' "$SB/shell.log" | sed 's/^/        log: /'
}
click 868 606 >/dev/null; sleep 1.5
expect "switch off deletes the saved copy" "$(saved)" "none"
shot phase6-prefs-final >/dev/null

echo "== Security greps (SEC-5, CON-5, SEC-13)"
cd "$PROJECT" || exit 1
SRC=$(ls ./*.js ui/*.js prefs/*.js)
# Every value logged must be describeError(), a stack, our UUID, or
# storage.js's `what` (always one of the fixed words load/save/delete).
# shellcheck disable=SC2086
expect "no console call logs anything but error kinds" \
    "$(grep -nP 'console\.\w+\(.*\$\{(?!describeError\(|e\?\.stack|this\.metadata\.uuid|what\})' $SRC | wc -l)" "0"
# shellcheck disable=SC2086
expect "no console.log left (lifecycle logs removed)" "$(grep -c 'console\.log' $SRC | grep -vc ':0$')" "0"
# shellcheck disable=SC2086
expect "no eval / new Function / subprocess / network APIs" \
    "$(grep -nE 'eval\(|new Function|Gio\.Subprocess|GLib\.spawn|Soup|SocketClient|gi://Soup' $SRC | wc -l)" "0"
# shellcheck disable=SC2086
expect "no file writes (keyring only)" \
    "$(grep -nE 'replace_contents|file_set_contents|\.create\(|\.replace\(null' $SRC | wc -l)" "0"

echo "== Logs"
expect "shell: no JS ERROR" "$(grep -c 'JS ERROR' "$SB/shell.log")" "0"
expect "prefs: no JS ERROR / CRITICAL" "$(grep -cE 'JS ERROR|Gtk-CRITICAL|Adw-CRITICAL' "$SB/bus.log")" "0"

echo
[ $FAIL -eq 0 ] && echo "ALL PASSED. Screenshots: $SHOTS/phase6-*.png" || echo "SOME CHECKS FAILED (logs: $SB/bus.log, $SB/shell.log)"
exit $FAIL
