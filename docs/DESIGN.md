# Design — Clipboard Panel

Detailed behaviour of each part, the UI, and the reasoning behind choices.
Structure lives in [ARCHITECTURE.md](ARCHITECTURE.md); requirements in
[SRS.md](SRS.md).

## 1. UI design (Phase 3)

### Layout (D-1: third column)

```
┌───────────────────── date menu (opens from clock or Super+V) ──────────────────┐
│ Notifications          │  Saturday, December 13 │ Clipboard                [👁] │
│ ┌────────────────────┐ │  ┌──────────────────┐  │ Recording paused  (private)  │
│ │ …                  │ │  │   calendar       │  │ ┌──────────────────────────┐ │
│ │                    │ │  │                  │  │ │ git commit -m "fix: de… ✕│ │
│ │                    │ │  └──────────────────┘  │ └──────────────────────────┘ │
│ │                    │ │  Events / Clocks /     │ ┌──────────────────────────┐ │
│ │                    │ │  Weather cards         │ │ Hello world             ✕│ │
│ └────────────────────┘ │                        │ └──────────────────────────┘ │
│ [Clear]                │                        │ [Clear]                      │
└────────────────────────────────────────────────────────────────────────────────┘
```

As built in Phase 3 (`ui/clipboardSection.js`, `ui/clipboardItem.js`):

- **Column:** `St.Widget` with a `BinLayout` (placeholder layered under the
  content, exactly like GNOME's `CalendarMessageList`), style classes
  `message-list clipboard-panel-column`, width 24em, separator moved to its
  left edge. The list scrolls (`St.ScrollView`, overlay scrollbars, `vfade`).
- **Header:** bold title "Clipboard"; status line "Recording paused" shown
  only in private mode; a round toggle button (`toggle_mode`) bound two-way
  to `private-mode` with `settings.bind()`. Icon `view-reveal-symbolic`
  (recording) / `view-conceal-symbolic` (private).
- **Row (`ClipboardItem`):** a focusable `St.Button` with GNOME's `message`
  class (the notification card look), containing a one-line `St.Label`
  (`toDisplayText`, markup off, single-line, ellipsized) and a round
  delete button (`window-close-symbolic`). As in GNOME's notifications, the
  delete button is not in the keyboard focus chain; Delete/Backspace on the
  row removes it. Phase 7 added a pin toggle (`view-pin-symbolic`, also
  not in the focus chain; Ctrl+P on the row). Unpinned pins are dimmed;
  pinned ones use the theme's accent colour (`-st-accent-color`). Pinned
  rows keep their place (order is always newest copy first).
- **Search (Phase 7):** `St.Entry` with GNOME's `search-entry` class between
  header and list, "Search clipboard"; hidden while the history is empty.
  A clear icon (`edit-clear-symbolic`) appears when there is text. Filter
  (`filterItems`, pure): every word must appear, case-insensitive; images
  only match an empty search. "No matches" placeholder; "Clear" is hidden
  while searching (it would clear everything, not just the matches). The
  search resets when the menu closes.
- **Image rows (Phase 7):** thumbnail (≤ 240×80 logical px, aspect kept)
  above a small label "Image · W × H · N KiB". See §2.8.
- **Controls:** "Clear" at the bottom, same classes and position as
  GNOME's notification "Clear"; hidden when the list is empty, insensitive
  when only pinned items remain.
- **Empty states (placeholder, `message-list-placeholder` with
  `edit-paste-symbolic`):** "No clipboard history", or "Private mode is on".
- **Native look (NFR-4):** colours/borders/hover/focus all come from
  GNOME's own classes (`message-list`, `message`, `button`,
  `message-list-controls`, `message-list-clear-button`,
  `message-list-placeholder`). `stylesheet.css` sets only sizes/spacing.
- **Rebuild strategy:** on every store change all rows are recreated (≤200
  small actors). The focused row index is remembered so focus moves to the
  next row after a keyboard delete.

### Keyboard map (FR-7, FR-8)

| Key | Where | Action |
|---|---|---|
| Super + V | anywhere | Toggle date menu; when opening, focus first clipboard row |
| Up / Down | list | Move focus between rows (GNOME's `navigate_from_event`, no custom code) |
| Enter / Space | row | Copy item to clipboard, close menu |
| Delete / Backspace | row | Remove item, focus moves to the next row |
| Ctrl + P | row | Pin / unpin (Phase 7) |
| letters, digits, … | row | Start a search with that character (focus moves to the search box) |
| Down / Enter | search box | Go to the first result |
| Up | first row | Back to the search box |
| Escape | menu | Close menu (GNOME's PopupMenu default; it also resets the search). GNOME's `PopupMenuManager` catches Escape before any widget in the menu, so "Escape clears the search first" isn't possible without monkey-patching; the clear icon / Backspace do that |
| Tab | menu | Standard focus chain (header buttons ↔ list ↔ other columns) |

Copy-back behaviour: `St.Clipboard.set_text(CLIPBOARD, item.text)`. The
monitor then sees our own copy and the store moves the item to the top
(dedupe). No special "ignore self" logic needed.

## 2. Module designs

### 2.1 HistoryStore (Phase 2, pure)

- Newest first; items are frozen; updates replace objects.
- `addText(text)`: rejects non-strings and whitespace-only; dedupe by exact
  text → move to top, refresh `createdAt`, keep `id` and `pinned`.
- **Eviction:** after insert, remove the oldest *unpinned* items until
  `length <= maxItems`. If everything is pinned, the new item is the one
  evicted → `addText` returns `null`. Memory is always bounded by `maxItems`.
- `clear({keepPinned = true})`: "Clear all" keeps pins (like Windows).
- `removeOlderThan(ms)`: expires unpinned items only; `ms <= 0` = off.
- Listeners: `connectChanged(cb) → id`, `disconnectChanged(id)`; a throwing
  listener is logged (kind only) and doesn't stop the others. No event on
  no-op changes.
- Clock injected (`now`) for testable expiry.

### 2.2 ClipboardMonitor (Phase 2)

Filter pipeline: cheapest checks first, bytes last:

1. Selection type is `SELECTION_CLIPBOARD` (ignore PRIMARY/DND).
2. Cancel any read in flight (newer copy wins).
3. `source` is null (cleared) → stop.
4. `Main.sessionMode.isLocked` → stop (defence in depth for D-2).
5. `private-mode` → stop.
6. Focused app's desktop ID in `ignored-apps` → stop.
7. Offered MIME types contain a sensitive hint → stop.
8. Pick a text MIME type (`text/plain;charset=utf-8` > `UTF8_STRING` > `text/plain`); none → stop.
9. `transfer_async(…, maxBytes + 1, …)` into a `Gio.MemoryOutputStream`,
   with a `Gio.Cancellable` and a 5 s timeout.
10. Result: cancelled/failed → stop (log only non-cancel errors, as a code);
    size 0 or `> maxBytes` → drop; decode with `TextDecoder('utf-8', {fatal: true})`
    → invalid → drop; strip trailing NULs; whitespace-only → drop.
11. `onText(text)` → `store.addText`.

Why `transfer_async` instead of `St.Clipboard.get_text`: `get_text` reads
everything into memory first; `transfer_async` takes a byte limit (SEC-9).

Known limitation (SEC-4): ignored apps use the focused app at copy time,
because Wayland doesn't reveal which client set the selection.

### 2.3 sanitize (Phase 2, pure)

`toDisplayText(text, maxChars = 200)`:
1. Bound work: process at most `maxChars × 8` UTF-16 units.
2. Remove lone surrogates, bidi controls (U+061C, U+200E/F, U+202A–E,
   U+2066–9) and invisibles (U+200B, U+2060, U+FEFF). Keep U+200D (emoji ZWJ).
3. Replace C0/C1 controls with spaces; collapse all whitespace runs to one
   space; trim.
4. Truncate by **code points** (emoji never split), add `…` if anything was cut.

`describeError(e)` → `"GLib.Error code N"` / `"TypeError"` / `"unknown error"`;
never the message (SEC-5).

### 2.4 Keybinding takeover (Phase 4)

As built in `keybinding.js` (`ShortcutTakeover`) + `accelerators.js` (pure):

```
enable():
  if not ours['message-tray-binding-saved']:          # crash safety:
      ours['saved-message-tray-binding'] = shell['toggle-message-tray']
      ours['message-tray-binding-saved'] = true        # flag AFTER the backup
  original = ours['saved-message-tray-binding']
  shell['toggle-message-tray'] = withoutAccelerators(original, ours['toggle-shortcut'])
                                   # skipped if already equal (no needless write)
  Main.wm.addKeybinding('toggle-shortcut', ours, IGNORE_AUTOREPEAT,
                        NORMAL | OVERVIEW | POPUP, onActivate)
  on changed::toggle-shortcut → unregister, recompute from `original`, register

destroy():                                             # called from disable()
  disconnect; Main.wm.removeKeybinding('toggle-shortcut')
  if flag:
      if original == default of toggle-message-tray → shell.reset(key)
      else                                          → shell[key] = original
      ours['message-tray-binding-saved'] = false     # flag cleared AFTER restore
      ours.reset('saved-message-tray-binding')
```

- **Comparison** (`normalizeAccelerator`): modifiers lower-cased,
  de-aliased (`Ctrl/Ctl/Primary`→control, `Mod1`→alt, `Mod4`→super),
  de-duplicated, sorted; key lower-cased. So `<Mod4>V` in GNOME's list is
  recognised as our `<Super>v`. Entries GNOME keeps are written back exactly
  as they were.
- **Crash safety:** dconf applies writes in order, so a crash between any
  two writes leaves either "nothing changed yet" or "flag set + backup
  valid". The next `enable()` then reuses the backup instead of saving the
  already-modified value.
- **Restoring to "default" state:** if the original equals GNOME's default,
  the key is `reset()` rather than written. Otherwise a copy of today's
  default would be frozen in dconf and hide future GNOME/Ubuntu default
  changes.
- **Flags/modes:** same as GNOME's own `toggle-message-tray`
  (windowManager.js). `POPUP` is what lets a second Super+V *close* the
  menu while it is open; `IGNORE_AUTOREPEAT` stops a held key from
  flickering the menu.
- **Lock:** GNOME disables the extension on lock (D-2), so Super+V goes back
  to GNOME while locked and is taken again on unlock (two dconf writes per
  lock cycle, harmless).
- **Known limitation:** if the user edits `toggle-message-tray` themselves
  *while we are enabled*, disable restores the backed-up original and their
  edit is lost. Rare; documented rather than handled.
- **Not handled:** if the user sets our shortcut to one used by a different
  GNOME binding (not `toggle-message-tray`), Mutter decides which one wins.
  Phase 5's shortcut editor should warn about this.
- Manual fallback: `gsettings reset org.gnome.shell.keybindings toggle-message-tray`
  (see README "Recovery").

`onActivate` (in `extension.js`): `section.toggleMenu()`, or
`Main.panel.toggleCalendar()` if the column couldn't be attached (the
shortcut never goes dead). `ClipboardSection.toggleMenu()` mirrors GNOME's
`Panel._toggleMenu`: do nothing if the clock is not `mapped`/`reactive`
(session modes without it), `menu.toggle()`, and if it is now open,
`focusFirstItem()` (newest row, or the private-mode button if the list is
empty). Focusing a widget inside the open menu doesn't upset
`PopupMenuManager` (it only switches menus when focus moves into a
*different* menu).

### 2.5 Preferences (Phase 5)

As built: `prefs.js` (entry) + `prefs/generalPage.js`, `prefs/privacyPage.js`,
`prefs/shortcutDialog.js`, `prefs/appChooserDialog.js`. GNOME hands us an
`Adw.PreferencesWindow` (deprecated in Adw 1.9 but still what GNOME 50's
host uses); we add `Adw.PreferencesPage`s. Separate GTK4 process; talks to
the extension only through GSettings, so every control is live.

- **General**
  - *Keyboard:* "Open clipboard history" row (`Adw.ShortcutLabel`, shows
    "Disabled" for `[]`) + reset button (visible only when the value differs
    from the default). Activating the row opens the shortcut dialog.
  - *Recording:* private mode `Adw.SwitchRow` (bound) + a description of
    the privacy behaviour (memory only, cleared on lock, sensitive skipped).
  - *Limits:* `Adw.SpinRow`s for max items (1–200) and max text KiB
    (1–1024, step 10), ranges identical to the schema; bound.
- **Privacy:** ignored apps group with an "Add…" header button; one row per
  ID (app icon + name, ID as subtitle, or "Not installed"), trash button.
  Rebuilt on `changed::ignored-apps`.
- **Rows for later phases are added in those phases** (expiry, clear on
  lock, storage: Phase 6; images: Phase 7), so no control ever does nothing.

**Shortcut dialog** (`Adw.Dialog`):
- Key listener: `Gtk.EventControllerKey` on the **dialog itself**, CAPTURE
  phase. (libadwaita sends keys straight to an open dialog; a controller on
  the window never sees them: verified in headless tests.)
- Rules: Escape (no modifier) = cancel; Backspace = disable (`[]`);
  modifier-only presses are ignored; a key needs Super/Ctrl/Alt unless it
  is F1–F35; Shift+Tab is normalised to Tab; `Gtk.accelerator_name()`
  produces e.g. `<Shift><Super>v`.
- Conflicts: `findConflicts()` (pure, `accelerators.js`) against every
  `as` key of `org.gnome.shell.keybindings`, `org.gnome.desktop.wm.keybindings`,
  `org.gnome.mutter(.wayland).keybindings`, gsd `media-keys` and the user's
  custom shortcuts (`toggle-message-tray` excluded: we take it over). On a
  conflict the dialog shows the shortcut, "Already used by GNOME for
  “<summary>”" and **Set Anyway** (Enter also accepts).
- Choosing the default writes `reset()` (no stored copy).
- **Inhibiting system shortcuts:** on map the dialog calls
  `Gdk.Toplevel.inhibit_system_shortcuts()` on its window so keys the Shell
  owns (Super+V itself) reach it; restored on close. GNOME asks the user
  once ("Allow inhibiting shortcuts"); the answer is remembered in the
  permission store. Only GNOME Settings is pre-allowed.

**App chooser** (`Adw.Dialog`, replaces the deprecated
`Gtk.AppChooserDialog`): search entry + boxed list of
`Gio.AppInfo.get_all()` filtered by `should_show()` and not already
ignored, sorted by name; filter on name + ID; click or Enter (first match)
adds. App names/IDs are untrusted text: rows use `use_markup: false`.

### 2.6 Expiry (Phase 6)

`expiry.js`: when `expiry-minutes > 0`, a `GLib.timeout_add_seconds(60)`
calls `store.removeOlderThan(minutes × 60 000)`. It also runs at once when
the setting changes and when saved history has been loaded (old items may
come back from the keyring). Timer removed when set to 0 and on destroy.
So an item lives at most one minute past its limit. Pinned items never
expire. Prefs: "Delete items after (minutes)" spin row, 0 = never.

### 2.7 Storage (Phase 6, D-3)

As built (`storage.js` + pure `historyCodec.js`):
- libsecret schema `org.gnome.shell.extensions.clipboard-panel.History`,
  attribute `{kind: 'history'}`, label "Clipboard Panel history",
  default collection (login keyring). One item, JSON as in ARCHITECTURE §5.
- `persist-history` off (default): libsecret is not even imported. Turning
  it off **deletes** the item. Keyring calls run one at a time (a promise
  queue), so a save can never land after the delete.
- Load (async, on enable / when turned on): `search` with `ALL |
  LOAD_SECRETS` and **without** `UNLOCK`, so the extension never shows an
  unlock prompt. A locked item is an error, not "nothing saved" (otherwise
  the next save would replace the real copy). Saved items are validated
  (`decodeHistory`: anything unexpected is dropped) and merged with
  `store.importItems()` (this session's copies win; saved pins are kept).
- Save: 2 s after the last change (timer restarts on each change); skipped
  if the JSON is identical to the last one written. `persist-pinned-only`
  (default on) saves only pinned items. Caps: text only, ≤ 25 items, ≤ 256
  KiB; pinned first, then newest; an item too big is skipped, never cut.
- Nothing is saved until the load has finished, so a save can never
  overwrite the saved copy with a half-loaded history.
- Disable: one last save. When the screen is locking (`Main.sessionMode
  .isLocked`) and `clear-on-lock` is on (default), only pinned items are
  kept. A pending load is cancelled. Logout may not call `disable()`, so
  changes from the last 2 s before logging out can be lost.
- Failure (no keyring, keyring locked, daemon gone): one `console.warn`
  with the error kind only; memory-only until persistence is toggled or the
  next unlock. The connection is a private `Secret.Service.open()`; after a
  failure it is dropped, and an operation on a reused connection is retried
  once with a fresh one (keyring daemon restarts leave stale sessions).
- Honest limits: the keyring protects data on disk (stolen disk, backups);
  it does **not** protect against malware running as you while you're
  logged in. That malware could read the clipboard directly anyway.
- Prefs (Privacy page, "Saved History"): save switch, "Save only pinned
  items", "Keep only pinned items when locking" (the last two greyed out
  while saving is off). No separate "delete now" button: turning saving off
  deletes the copy (DD-18). Pinning itself has no UI until Phase 7, so with
  "only pinned" on, the saved copy stays empty until then.

### 2.8 Images (Phase 7, FR-14)

Off by default (`images-enabled`). Flow in `clipboardMonitor.js`:
1. Same checks as text first (lock, private mode, ignored app, sensitive
   hint). Text wins when both are offered.
2. Only `image/png` is requested (`pickImageMimetype`). PNG is what
   screenshots and browsers offer, and its size is in the first 24 bytes.
3. Read at most `max-image-kib` + 1 bytes (`transfer_async`), as for text.
4. `pngInfo()` (pure, `images.js`) checks signature + IHDR and rejects
   sides > 16384 or > 64 million pixels **before anything decodes it**
   (decompression bombs: a tiny file claiming 20000×20000).
5. SHA-256 of the bytes (`GLib.compute_checksum_for_bytes`) = dedupe key.
6. `store.addImage({data: GLib.Bytes, mimeType, hash, width, height, size})`.

Store: all images together ≤ 32 MiB (`DEFAULT_MAX_IMAGE_BYTES`); beyond
that the oldest unpinned images go; a new image that can't fit is refused.
Turning `images-enabled` off removes every image (pinned too). Images
expire like text. **Never saved** (historyCodec saves text only).

Thumbnails (`ui/thumbnails.js`): `GdkPixbuf.Pixbuf.new_from_stream_at_scale_async`
at 240×80 × scale factor, then `St.ImageContent.set_bytes` (same as GNOME's
screenshot notification; keeps the aspect ratio, unlike `St.Icon`). On
GNOME 50 gdk-pixbuf delegates PNG decoding to **glycin**, which runs in a
sandboxed process (bwrap + seccomp), so a malicious image can't take over
GNOME Shell. Cached by hash, dropped when the image leaves the history,
cancelled on destroy. A failed decode only logs the error kind and shows
a generic image icon.

Copy back: `St.Clipboard.set_content(CLIPBOARD, 'image/png', bytes)`.
(Never `St.Clipboard.get_content()` from JS: its callback receives a GBytes
it doesn't own and GNOME Shell crashes, found in the Phase 7 tests. The
monitor and tests read through `Meta.Selection.transfer_async`, as apps do.)

Prefs: General page, "Images" group: "Record images" switch and
"Maximum image size (KiB)" (64–8192, greyed out while off).

## 3. Design decision log

| # | Decision | Alternatives rejected | Why |
|---|---|---|---|
| DD-1 | Column added to the existing `calendarArea` box, no patching | Replace `DateMenuButton` methods; own popup | Least invasive (CON-6), looks native, trivially reversible |
| DD-2 | `transfer_async` with byte cap | `St.Clipboard.get_text` | Bounded memory (SEC-9) |
| DD-3 | Sensitive check from MIME list before reading | Read then inspect | Secret bytes never enter our process |
| DD-4 | Pure modules without GNOME imports | Everything Shell-side | Unit-testable with plain `gjs` (NFR-5) |
| DD-5 | Backup of `toggle-message-tray` in our own schema + flag | Keep only in memory | Survives crashes (FR-10) |
| DD-6 | Keyring secret instead of encrypted file | Custom AES in JS; plain 0600 file | No home-made crypto; GJS has no cipher API (D-3) |
| DD-7 | Wipe on lock via default session mode | `unlock-dialog` mode | Simplest and most private; no code runs while locked (D-2) |
| DD-8 | Dedupe by exact text | Normalised text | Copy-back must reproduce exactly what was copied |
| DD-9 | Store items frozen | Mutable objects | UI can't corrupt history by accident |
| DD-10 | Accelerator comparison in a pure module (`accelerators.js`) | Exact string compare inside `keybinding.js` | GNOME's list may spell Super+V differently; pure = unit-tested (NFR-5) |
| DD-11 | Restore with `reset()` when the original equals the default | Always `set_strv(original)` | Keeps the key "unset", so future default changes still apply |
| DD-12 | Shortcut modes `NORMAL \| OVERVIEW \| POPUP`, `IGNORE_AUTOREPEAT` | `NONE` / no POPUP (earlier draft) | Matches GNOME's own binding; POPUP needed for "press again closes" (FR-8) |
| DD-13 | Prefs show only settings that already work; later phases add their rows | All rows in Phase 5, some inert | A control that does nothing misleads the user |
| DD-14 | Shortcut dialog inhibits system shortcuts while open | Temporarily disabling our binding via a settings flag | Standard GNOME mechanism (Settings uses it); lets the user re-pick Super+V; no extra schema key |
| DD-15 | Warn on conflicts, allow "Set Anyway" | Refuse conflicting shortcuts | User may intend to replace a GNOME binding; we only inform |
| DD-16 | Own app chooser dialog | `Gtk.AppChooserDialog` | Deprecated in GTK 4.22; ours is ~150 lines and searchable |
| DD-17 | Key controller on the `Adw.Dialog`, not the window | Window-level controller | libadwaita routes keys directly to the open dialog |
| DD-18 | Switch off = delete the saved copy; no separate "Delete now" button | Extra button | One control, one meaning; fewer states to test |
| DD-19 | Never prompt to unlock the keyring; locked = memory-only | Let libsecret prompt | A surprise password dialog from the panel is confusing; GNOME unlocks the login keyring at login anyway |
| DD-20 | Private `Secret.Service.open()` connection, reset after failure + one retry | Shared `Secret.Service.get()` / `password_*` helpers | Shared connection keeps a dead session after a daemon restart, breaking every later save until the Shell restarts (found by test-phase6) |
| DD-21 | Saved items are validated, never repaired; corrupt data is ignored and replaced on the next save | Try to recover partial data | Keyring content is input like any other; simplest safe rule |
| DD-22 | Pin keeps the item's position; pinned shown by accent-coloured pin | Move pinned items to the top | Order stays "newest first" everywhere (keyboard muscle memory); Win+V does the same |
| DD-23 | Ctrl+P pins; plain letters start a search | Plain `P` pins | Typing anywhere in the list should search |
| DD-24 | Escape always closes the menu; clear icon clears the search | Escape clears the search first | GNOME's PopupMenuManager handles Escape in the capture phase; overriding it needs monkey-patching (CON-6) |
| DD-25 | Images: PNG only, header-checked size, 32 MiB total budget, never saved | All image types; decode to check | PNG size is readable without decoding; bounded memory; keyring stays small and text-only |
| DD-26 | Thumbnails via GdkPixbuf (glycin sandbox) + St.ImageContent, cached by hash | `St.Icon` + `Gio.BytesIcon` | St.Icon squashes images to squares; the cache avoids re-decoding on every list rebuild |
