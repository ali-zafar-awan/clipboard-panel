# Design — Clipboard Panel

Detailed behaviour of each part, the UI, and the reasoning behind choices.
Structure lives in [ARCHITECTURE.md](ARCHITECTURE.md); requirements in
[SRS.md](SRS.md).

## 1. UI design (Phase 3)

### Layout (D-1: third column)

```
┌───────────────────── date menu (opens from clock or Super+V) ─────────────────────┐
│ Notifications          │  Saturday, December 13 │  Clipboard        [👁] [Clear all] │
│ ┌────────────────────┐ │  ┌──────────────────┐  │ ┌────────────────────────────────┐ │
│ │ …                  │ │  │   calendar       │  │ │ git commit -m "fix: dedupe…"  ✕│ │
│ │                    │ │  │                  │  │ ├────────────────────────────────┤ │
│ │                    │ │  └──────────────────┘  │ │ https://gjs.guide/extensions/ ✕│ │
│ │                    │ │  Events / Clocks /     │ ├────────────────────────────────┤ │
│ │                    │ │  Weather cards         │ │ Hello world                   ✕│ │
│ └────────────────────┘ │                        │ └────────────────────────────────┘ │
└───────────────────────────────────────────────────────────────────────────────────┘
```

- Column width ~360 px; the list scrolls (`St.ScrollView`) with the menu's
  maximum height.
- **Header:** title "Clipboard"; a private-mode toggle (icon
  `view-conceal-symbolic` when on, `view-reveal-symbolic` when off; tooltip
  text explains); "Clear all" button (disabled when nothing to clear).
- **Row:** one `St.Button` (focusable) holding a single-line `St.Label`
  (`toDisplayText`, ellipsized at the end) and a small delete button
  (`edit-delete-symbolic` / `window-close-symbolic`). Pin button added in
  Phase 7.
- **Empty states:** "Nothing copied yet"; when private mode is on:
  "Private mode is on — copies aren't recorded".
- **Native look (NFR-4):** reuse GNOME style classes where they fit
  (e.g. the message-list/"events" button look) and only add our own classes
  for sizing: `.clipboard-panel-column`, `.clipboard-panel-item`, etc.
  No hard-coded colours.

### Keyboard map (FR-7, FR-8)

| Key | Where | Action |
|---|---|---|
| Super + V | anywhere | Toggle date menu; when opening, focus first clipboard row |
| Up / Down | list | Move focus between rows (wraps to header at top) |
| Enter / Space | row | Copy item to clipboard, close menu |
| Delete | row | Remove item, focus moves to the next row |
| Escape | menu | Close menu (GNOME's PopupMenu default) |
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

```
enable():
  ours  = settings['toggle-shortcut']
  if not settings['message-tray-binding-saved']:      # crash safety:
      settings['saved-message-tray-binding'] = shell['toggle-message-tray']
      settings['message-tray-binding-saved'] = true   # backup BEFORE change
  original = settings['saved-message-tray-binding']
  shell['toggle-message-tray'] = original minus ours  (case-insensitive compare)
  Main.wm.addKeybinding('toggle-shortcut', settings, NONE, NORMAL|OVERVIEW, toggle)
  on changed::toggle-shortcut → recompute from `original`, re-register

disable():
  Main.wm.removeKeybinding('toggle-shortcut')
  shell['toggle-message-tray'] = settings['saved-message-tray-binding']
  settings['message-tray-binding-saved'] = false
  settings['saved-message-tray-binding'] = []
```
If the Shell crashes while enabled, the flag stays `true`, so the next
`enable()` reuses the true original instead of backing up the modified
value. Manual fallback: `gsettings reset org.gnome.shell.keybindings toggle-message-tray`.

`toggle` handler: if the date menu is open → close; else open it and focus
the first row (or the header if the list is empty).

### 2.5 Preferences (Phase 5)

`Adw.PreferencesWindow` with pages/groups:
- **General:** shortcut row (custom capture dialog with
  `Gtk.EventControllerKey`, shows `Gtk.ShortcutLabel`; Backspace = disable,
  Escape = cancel), private mode switch.
- **Privacy:** ignored apps list (add via app chooser / text entry of
  desktop ID, remove button), expiry (`Adw.SpinRow` minutes, 0 = off),
  clear on lock.
- **Limits:** max items, max text KiB, images switch + max image KiB (Phase 7).
- **Storage:** persist switch (with a clear warning text), pinned-only
  switch, "Delete saved history now" button.
All bound with `settings.bind(...)`, so no manual sync code.

### 2.6 Expiry (Phase 6)

`expiry.js`: when `expiry-minutes > 0`, a `GLib.timeout_add_seconds(60)`
calls `store.removeOlderThan(minutes × 60 000)`; also runs once immediately
when the setting changes. Timer removed when set to 0 and on destroy.

### 2.7 Storage (Phase 6, D-3)

- libsecret schema `org.gnome.shell.extensions.clipboard-panel.History`,
  attribute `{kind: 'history'}`, label "Clipboard Panel history",
  default collection (login keyring).
- Created only when `persist-history` is on; turning it off **deletes** the
  secret (`password_clear`).
- Save: debounced 2 s after a store change; serialises JSON (see
  ARCHITECTURE §5); only pinned items when `persist-pinned-only`; caps:
  text items only, ≤ 25 items and ≤ 256 KiB total, else trim oldest.
- Load: async on enable; merged into the store (pinned preserved).
- Lock (`disable()` while `Main.sessionMode.isLocked`): if `clear-on-lock`,
  save a copy without unpinned items before teardown.
- Failure (no keyring, e.g. in the nested session, or locked keyring
  dismissed): log a code once, keep working memory-only, never crash.
- Honest limits: the keyring protects data on disk (stolen disk, backups);
  it does **not** protect against malware running as you while you're
  logged in. That malware could read the clipboard directly anyway.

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
