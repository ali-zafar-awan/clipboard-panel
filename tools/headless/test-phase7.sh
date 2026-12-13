#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-2.0-or-later
#
# tools/headless/test-phase7.sh — automated Phase 7 checks (pin, search,
# images) in the headless sandbox. Starts it, runs everything, stops it.
#
#     bash tools/headless/test-phase7.sh
#
# Everything is driven like a user would: Super+V, keys and mouse clicks
# from the virtual keyboard/pointer inside the headless shell; copies are
# made with St.Clipboard (text) / St.Clipboard.set_content (PNG images).
# Exit code 0 = all passed. Screenshots: $XDG_RUNTIME_DIR/clipboard-panel-shots/phase7-*.png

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
G()      { gsettings --schemadir "$S" "$@"; }
evalue() { ev "$1" | sed -E "s/^\(true, '(.*)'\)$/\1/; s/^\"(.*)\"$/\1/"; }
EXT="Main.extensionManager.lookup('$U').stateObj"
SEC="$EXT._section"
MENU="Main.panel.statusArea.dateMenu.menu"

copy()    { ev "imports.gi.St.Clipboard.get_default().set_text(imports.gi.St.ClipboardType.CLIPBOARD, '$1')" >/dev/null; sleep 0.6; }
copyimg() { ev "(() => { const [, d] = GLib.file_get_contents('$1'); imports.gi.St.Clipboard.get_default().set_content(imports.gi.St.ClipboardType.CLIPBOARD, 'image/png', GLib.Bytes.new(d)); return 'ok'; })()" >/dev/null; sleep 0.8; }
# History, newest first: text as-is, images as WxH, pinned marked with *
items()   { evalue "$EXT._store.items.map(i => (i.kind === 'image' ? i.width + 'x' + i.height : i.text) + (i.pinned ? '*' : '')).join()"; }
rows()    { evalue "$SEC._list.get_children().map(r => r.accessible_name).join('|')"; }
focus()   { evalue "(() => { const f = global.stage.get_key_focus(); const s = $SEC; return f === s._searchEntry.clutter_text ? 'search' : s._list.get_children().includes(f) ? 'row' + s._list.get_children().indexOf(f) : 'other'; })()"; }
isopen()  { evalue "$MENU.isOpen"; }
query()   { evalue "$SEC.query"; }
openmenu() { [ "$(isopen)" == "true" ] || { press Super_L+v >/dev/null; sleep 1; }; }
closemenu() { [ "$(isopen)" == "false" ] || { press Escape >/dev/null; sleep 0.5; }; }
wipe()    { ev "$EXT._store.clear({keepPinned: false})" >/dev/null; }
# Read the clipboard the way an app pasting does (through Mutter's
# Meta.Selection), and return its SHA-256. (St.Clipboard.get_content() is NOT
# used: from JavaScript its callback gets a GBytes it doesn't own, which
# crashes GNOME Shell. Apps never use that path.)
PASTE_HASH="(await (async () => {
    const Meta = imports.gi.Meta;
    const out = Gio.MemoryOutputStream.new_resizable();
    await new Promise((r, j) => global.display.get_selection().transfer_async(Meta.SelectionType.SELECTION_CLIPBOARD,
        'image/png', -1, out, null, (sel, res) => { try { sel.transfer_finish(res); r(); } catch (e) { j(e); } }));
    out.close(null);
    return GLib.compute_checksum_for_bytes(GLib.ChecksumType.SHA256, out.steal_as_bytes());
})())"
savedtexts() { secret lookup | python3 -c 'import json,sys; print(",".join(i["text"] for i in json.loads(json.loads(sys.stdin.read()))["items"]))'; }

# Test images, made here so the script has no binary files.
IMG="$SB/images"; mkdir -p "$IMG"
python3 - "$IMG" <<'PY'
import struct, sys, zlib
d = sys.argv[1]
def chunk(t, data): return struct.pack('>I', len(data)) + t + data + struct.pack('>I', zlib.crc32(t + data) & 0xffffffff)
def png(w, h, name, seed):
    raw = bytearray()
    for y in range(h):
        raw.append(0)
        for x in range(w):
            raw += bytes((((x + seed) * 255) // w % 256, (y * 255) // h, (x * y + seed) % 256))
    open(f'{d}/{name}', 'wb').write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0))
                                   + chunk(b'IDAT', zlib.compress(bytes(raw))) + chunk(b'IEND', b''))
png(320, 160, 'wide.png', 1)
png(100, 300, 'tall.png', 2)
png(400, 300, 'big.png', 3)  # > 64 KiB
# A "decompression bomb": the header says 20000 x 20000, the data is tiny.
open(f'{d}/bomb.png', 'wb').write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', 20000, 20000, 8, 2, 0, 0, 0))
                                  + chunk(b'IDAT', zlib.compress(b'\0' * 1000)) + chunk(b'IEND', b''))
open(f'{d}/garbage.png', 'wb').write(b'this is not an image at all' * 10)
PY

echo "== Pin (FR-12)"
copy alpha; copy beta; copy gamma
openmenu
expect "Super+V focuses the newest row" "$(focus)" "row0"
press Control_L+p >/dev/null; sleep 0.3
expect "Ctrl+P pins the focused row" "$(items)" "gamma*,beta,alpha"
expect "  row says it is pinned (screen readers)" "$(rows)" "Pinned: gamma|beta|alpha"
expect "  focus stays on that row" "$(focus)" "row0"
press Control_L+p >/dev/null; sleep 0.3
expect "Ctrl+P again unpins" "$(items)" "gamma,beta,alpha"
# Row layout: button > box > [content, pin button, delete button]
clickactor "$SEC._list.get_child_at_index(1).get_child().get_child_at_index(1)" >/dev/null
expect "clicking the pin button pins that row" "$(items)" "gamma,beta*,alpha"
shot phase7-pinned >/dev/null
clickactor "$SEC._clearButton" >/dev/null
expect "Clear keeps pinned items" "$(items)" "beta*"
G set $X persist-history true; sleep 3.5
expect "the pinned item is what the keyring saves (pinned-only default)" "$(savedtexts)" "beta"
G set $X persist-history false; sleep 1
closemenu; wipe

echo "== Search (FR-13)"
copy "git push origin main"; copy "Some Notes"; copy "git commit -m fix"
openmenu
press g i t >/dev/null
expect "typing on a row starts a search" "$(query)" "git"
expect "  focus moved to the search box" "$(focus)" "search"
expect "  only matches are listed" "$(rows)" "git commit -m fix|git push origin main"
press space C O M >/dev/null
expect "every word must match, case-insensitive" "$(rows)" "git commit -m fix"
expect "  Clear is hidden while searching" "$(evalue "$SEC._clearButton.visible")" "false"
press Down >/dev/null
expect "Down goes to the first result" "$(focus)" "row0"
press Return >/dev/null; sleep 0.8
expect "Enter copies it and closes the menu" "$(isopen)" "false"
expect "  copied item moved to the top" "$(items)" "git commit -m fix,Some Notes,git push origin main"
expect "  search reset when the menu closed" "[$(query)]" "[]"
openmenu
press z z z >/dev/null
expect "no matches: placeholder shown" "$(evalue "$SEC._placeholder.visible + ' ' + $SEC._placeholderLabel.text")" "true No matches"
shot phase7-nomatch >/dev/null
clickactor "$SEC._searchEntry.secondary_icon" >/dev/null
expect "clear icon empties the search, menu stays open" "[$(query)] $(isopen) $(rows | tr '|' '\n' | wc -l)" "[] true 3"
press n o t >/dev/null; press Escape >/dev/null; sleep 0.5
expect "Escape closes the menu (GNOME's behaviour) and resets the search" "$(isopen) [$(query)]" "false []"
wipe

echo "== Images (FR-14, SEC-9)"
copyimg "$IMG/wide.png"
expect "images off (default): not recorded" "[$(items)]" "[]"
G set $X images-enabled true; sleep 0.3
copyimg "$IMG/wide.png"; copy "text between"; copyimg "$IMG/tall.png"
expect "images on: recorded with their size" "$(items)" "100x300,text between,320x160"
copyimg "$IMG/wide.png"
expect "same image again: moved to the top, no duplicate" "$(items)" "320x160,100x300,text between"
copyimg "$IMG/bomb.png"; copyimg "$IMG/garbage.png"
expect "header says 20000x20000 (bomb) / not a PNG: not recorded" "$(items)" "320x160,100x300,text between"
G set $X max-image-kib 64; sleep 0.3
copyimg "$IMG/big.png"
expect "larger than max-image-kib: not recorded" "$(items)" "320x160,100x300,text between"
G reset $X max-image-kib
G set $X private-mode true; sleep 0.3; copyimg "$IMG/big.png"; G set $X private-mode false; sleep 0.3
expect "private mode: images not recorded either" "$(items)" "320x160,100x300,text between"
openmenu; sleep 1.5
expect "thumbnails decoded, aspect ratio kept" \
    "$(evalue "$SEC._list.get_children().filter(r => r.accessible_name.startsWith('Image')).map(r => { const t = r.get_child().get_child_at_index(0).get_child_at_index(0).child; return t.content ? Math.round(t.width) + 'x' + Math.round(t.height) : 'icon'; }).join()")" "160x80,27x80"
expect "  rows are labelled with size, not content" "$(rows | sed -E 's/ · [0-9]+ KiB//g')" "Image · 320 × 160|Image · 100 × 300|text between"
shot phase7-images >/dev/null
press Down >/dev/null; press Return >/dev/null; sleep 1
expect "Enter on an image row puts that image back on the clipboard" \
    "$(evalue "(async () => $PASTE_HASH === $EXT._store.items[0].hash && $EXT._store.items[0].height === 300)()")" "true"
expect "  and it moved to the top (dedupe)" "$(items)" "100x300,320x160,text between"
openmenu; press Control_L+p >/dev/null; closemenu
expect "  images can be pinned" "$(items)" "100x300*,320x160,text between"
G set $X persist-pinned-only false; G set $X persist-history true; sleep 3.5
expect "images are never saved to the keyring" "$(savedtexts)" "text between"
G set $X persist-history false; G reset $X persist-pinned-only; sleep 1
G set $X images-enabled false; sleep 0.3
expect "turning images off removes all images, pinned too" "$(items)" "text between"
wipe

echo "== Preferences: Images group"
# Positions after scrolling to the end of the General page (1280x800 screen).
PREFS_SWITCH_X=868; PREFS_SWITCH_Y=630   # "Record images"
PREFS_PLUS_X=874;   PREFS_PLUS_Y=685     # "Maximum image size" +
openprefs
scroll 640 500 10 >/dev/null
shot phase7-prefs >/dev/null
click "$PREFS_SWITCH_X" "$PREFS_SWITCH_Y" >/dev/null
expect "prefs: 'Record images' switch turns images on" "$(G get $X images-enabled)" "true"
sleep 1   # the size row becomes sensitive when prefs hears the change
click "$PREFS_PLUS_X" "$PREFS_PLUS_Y" >/dev/null
expect "  size spin row (+64 KiB)" "$(G get $X max-image-kib)" "2112"
shot phase7-prefs-on >/dev/null
click "$PREFS_SWITCH_X" "$PREFS_SWITCH_Y" >/dev/null
expect "  switch turns them off again" "$(G get $X images-enabled)" "false"
G reset $X max-image-kib
closeprefs >/dev/null 2>&1

echo "== Teardown with images and an open menu"
G set $X images-enabled true; sleep 0.3; copyimg "$IMG/wide.png"; copy "x"
openmenu; press g >/dev/null
ev "Main.extensionManager.disableExtension('$U')" >/dev/null; sleep 1
expect "disable while searching: menu closed" "$(isopen)" "false"
ev "Main.extensionManager.enableExtension('$U')" >/dev/null; sleep 1
expect "  enable again: history empty (wiped)" "[$(items)]" "[]"
for _ in 1 2 3; do
    ev "Main.extensionManager.disableExtension('$U')" >/dev/null
    ev "Main.extensionManager.enableExtension('$U')" >/dev/null
done
sleep 1; copyimg "$IMG/tall.png"
expect "  after 3 more cycles: still records images" "$(items)" "100x300"

echo "== Logs"
expect "shell: no JS ERROR" "$(grep -c 'JS ERROR' "$SB/shell.log")" "0"
expect "shell: no warnings from the extension" "$(grep -c 'clipboard-panel:' "$SB/shell.log")" "0"
expect "prefs: no JS ERROR / CRITICAL" "$(grep -cE 'JS ERROR|Gtk-CRITICAL|Adw-CRITICAL' "$SB/bus.log")" "0"

echo
[ $FAIL -eq 0 ] && echo "ALL PASSED. Screenshots: $SHOTS/phase7-*.png" || echo "SOME CHECKS FAILED (logs: $SB/bus.log, $SB/shell.log)"
exit $FAIL
