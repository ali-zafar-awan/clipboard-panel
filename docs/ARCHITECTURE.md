# Architecture — Clipboard Panel

How the code is organised and why. For UI and per-module behaviour see
[DESIGN.md](DESIGN.md); for requirements see [SRS.md](SRS.md).

## 1. Big picture

GNOME Shell is a JavaScript program. Our extension is a set of ES modules
that the Shell loads into its own process. Only the compositor (Mutter, which
lives in that same process) can see every app's clipboard on Wayland, which
is why this cannot be a separate app.

```
┌──────────────────────── GNOME Shell process ───────────────────────────┐
│                                                                         │
│  Mutter: Meta.Selection ──"owner-changed"──► ClipboardMonitor            │
│                                                  │ filters, size-capped  │
│                                                  ▼ read                  │
│                                            HistoryStore (memory)         │
│                                         onChanged │        │             │
│                                                   ▼        ▼             │
│  dateMenu (clock) ◄── adds column ── ClipboardSection    Storage ──► libsecret
│        ▲                                   │ copy back                 (keyring)
│        │ open + focus                      ▼                             │
│  Keybinding (Super+V) ◄─ GSettings     St.Clipboard                      │
└─────────────────────────────────────────────────────────────────────────┘
        prefs.js runs in a SEPARATE process (GTK4/Adw) and only talks to
        the extension through GSettings.
```

## 2. Files and responsibilities

| File | Responsibility | GNOME imports? | Phase |
|---|---|---|---|
| `metadata.json` | Identity, `shell-version`, `settings-schema` | n/a | 1 |
| `extension.js` | **Lifecycle only.** Builds modules in `enable()`, destroys them in reverse order in `disable()`, wires settings to modules | Shell | 1+ |
| `mimeTypes.js` | Sensitive-hint detection, choose a text MIME type | **none (pure)** | 2 |
| `sanitize.js` | One-line safe preview text; error description without message | **none (pure)** | 2 |
| `historyStore.js` | In-memory list: add/dedupe/pin/remove/clear/max/expiry, change listeners | **none (pure)** | 2 |
| `accelerators.js` | Compare shortcut strings (aliases, case, modifier order); remove ours from a list; find conflicts | **none (pure)** | 4–5 |
| `historyCodec.js` | History ⇄ saved JSON: save limits (25 items, 256 KiB), strict validation on load | **none (pure)** | 6 |
| `images.js` | PNG header check (size limits before decoding), image row label | **none (pure)** | 7 |
| `clipboardMonitor.js` | Listens to `Meta.Selection`, applies filters, reads text with a byte cap | Shell | 2 |
| `ui/clipboardSection.js` | The third column: header, private toggle, Clear all, list, empty state, keyboard handling | Shell | 3 |
| `ui/clipboardItem.js` | One row: preview label or thumbnail, pin, delete; Ctrl+P, type-to-search | Shell | 3, 7 |
| `ui/thumbnails.js` | `ThumbnailCache`: async PNG decode (GdkPixbuf/glycin) → `St.ImageContent`, cached by hash | Shell | 7 |
| `keybinding.js` | `ShortcutTakeover`: crash-safe takeover of Super+V from `toggle-message-tray`; registers our binding; calls back `onActivate` | Shell | 4 |
| `prefs.js` | Entry: builds the preferences window from the pages below | GTK/Adw only | 5 |
| `prefs/generalPage.js` | Shortcut row, private mode, limits | GTK/Adw only | 5 |
| `prefs/privacyPage.js` | Ignored applications, automatic deletion, saved history | GTK/Adw only | 5–6 |
| `prefs/shortcutDialog.js` | "Press the new shortcut" dialog, conflict check, shortcut inhibiting | GTK/Adw/Gdk only | 5 |
| `prefs/appChooserDialog.js` | Searchable installed-apps picker | GTK/Adw only | 5 |
| `expiry.js` | Once-a-minute expiry timer (only when `expiry-minutes` > 0); `run()` on demand | GLib | 6 |
| `storage.js` | `HistoryStorage`: keyring load/merge, debounced save, delete when turned off, last save on disable. Imports libsecret only once `persist-history` is on | GLib/Gio, Secret (dynamic import) | 6 |
| `stylesheet.css` | Sizes/spacing only; colours come from the theme | n/a | 3 |
| `schemas/*.gschema.xml` | All settings | n/a | 1 |
| `tests/` | Unit tests for pure modules (`gjs -m tests/run.js`) | none | 2 |
| `tools/nested-session.sh` | Isolated devkit session for manual testing | n/a | 1 |

### Dependency rules

```
extension.js ──► clipboardMonitor.js ──► mimeTypes.js, sanitize.js
            ──► historyStore.js ───────► sanitize.js
            (clipboardMonitor.js also ──► images.js)
            ──► ui/clipboardSection.js ─► ui/clipboardItem.js ─► sanitize.js, images.js
                                      └─► ui/thumbnails.js, historyStore.js (filterItems)
            ──► keybinding.js ─────────► accelerators.js
            ──► expiry.js
            ──► storage.js ────────────► historyCodec.js, sanitize.js
```

- Arrows point one way only; no module imports `extension.js`.
- Pure modules never import `gi://` or `resource://` modules, so they run
  under plain `gjs` for unit tests.
- Modules never reach into each other's internals; they get what they need
  through constructor parameters (dependency injection), e.g.
  `new ClipboardMonitor({settings, onText})`.
- `prefs.js` and `prefs/*` never import Shell-side modules (EGO rule: no
  St/Clutter/Meta/Shell in prefs). They may import **pure** modules
  (`accelerators.js`), which have no GNOME imports at all.

```
prefs.js ──► prefs/generalPage.js ──► prefs/shortcutDialog.js ──► accelerators.js
         │                        └─► accelerators.js
         └─► prefs/privacyPage.js ──► prefs/appChooserDialog.js
```

## 3. Lifecycle

`enable()` builds in this order; `disable()` tears down in exactly the reverse
order. Every module exposes `destroy()` that disconnects its own signals,
removes its timers and actors, and drops references.

| Order | enable() | disable() (reverse) |
|---|---|---|
| 1 | `settings = getSettings()` | `settings = null` |
| 2 | `store = new HistoryStore(...)` | `store.destroy()` (this is the wipe on lock) |
| 3 | settings → store wiring (`changed::max-items`) | disconnect settings handlers |
| 4 | `expiry = new Expiry(...)`; `enable()` | `expiry.destroy()` (removes timer) |
| 5 | `storage = new HistoryStorage({..., onLoaded: expiry.run})`; `enable()` (async load if on) | `storage.destroy({locking: Main.sessionMode.isLocked})`: last save (pinned only if locking + `clear-on-lock`), cancel pending load |
| 6 | `monitor = new ClipboardMonitor(...)`; `start()` | `monitor.destroy()` (cancels read + timeout) |
| 7 | `section = new ClipboardSection(...)`, inserted into date menu | `section.destroy()` (removes column) |
| 8 | `shortcut = new ShortcutTakeover({settings, onActivate})`; `enable()` | `shortcut.destroy()` (unregisters, restores `toggle-message-tray`) |

The monitor is stopped before storage saves, so nothing new arrives during
the last save; storage is destroyed before the store, so it can still read it.

GNOME calls `disable()` on lock, logout, toggle-off and uninstall, so this
cycle can run many times in one session (NFR-1).

## 4. GNOME APIs we depend on (verified on GNOME 50.1 / Mutter 18)

| API | Signature (from the typelib) | Used for |
|---|---|---|
| `global.display.get_selection()` | → `Meta.Selection` | clipboard owner tracking |
| `Meta.Selection` signal `owner-changed` | `(selection, selectionType, newOwner)` | change events |
| `Meta.Selection.get_mimetypes(type)` | → `string[]` | sensitivity + format choice |
| `Meta.Selection.transfer_async(type, mimetype, size, output, cancellable, callback)` | `size` = max bytes | size-capped read |
| `Meta.Selection.transfer_finish(result)` | | |
| `St.Clipboard.get_default().set_text(type, text)` | | copy back (Phase 3) |
| `St.Clipboard.set_content(type, mimetype, bytes)` | | images (Phase 7) |
| `Main.sessionMode.isLocked` | boolean | lock guard |
| `Shell.WindowTracker.get_default().get_window_app(win)` | → `Shell.App` | ignored apps |
| `Main.wm.addKeybinding(name, settings, flags, modes, handler)` → `Meta.KeyBindingAction` (`NONE` = failed) / `removeKeybinding(name)` | | shortcut (Phase 4) |
| `Meta.KeyBindingFlags.IGNORE_AUTOREPEAT`; `Shell.ActionMode.NORMAL \| OVERVIEW \| POPUP` | same flags/modes as GNOME's `toggle-message-tray` (windowManager.js) | shortcut (Phase 4) |
| `Gio.Settings.get_default_value(key)` / `reset(key)` | | restore GNOME's key to "default" state (Phase 4) |
| `PopupMenu.toggle()`, `.isOpen`; indicator `.mapped`, `.reactive` | same guards as `Panel._toggleMenu` | Super+V toggle (Phase 4) |
| `Main.panel.toggleCalendar()` | public | shortcut fallback when the column isn't attached |
| `ExtensionPreferences.fillPreferencesWindow(window)` (window = `Adw.PreferencesWindow`) | `resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js` | prefs entry (Phase 5) |
| `Adw.ShortcutLabel{accelerator, disabled_text}`, `Adw.Dialog.present(parent)/close()`, `Adw.SpinRow.new_with_range`, `Adw.SwitchRow`, `Adw.ButtonContent` | Adw 1.9 (`Gtk.ShortcutLabel`, `Gtk.AppChooserDialog` are deprecated) | prefs (Phase 5) |
| `Gdk.Toplevel.inhibit_system_shortcuts(event)` / `restore_system_shortcuts()` | GTK 4.22 | shortcut capture (Phase 5) |
| `Gtk.accelerator_valid/name`, `Gtk.accelerator_get_default_mod_mask`, `Gdk.keyval_to_lower` | | shortcut capture (Phase 5) |
| `Gio.SettingsSchemaSource.lookup`, `SettingsSchema.list_keys/get_key`, `SettingsSchemaKey.get_value_type/get_summary` | | conflict check (Phase 5) |
| `Gio.AppInfo.get_all()`, `should_show()`, `get_id/get_display_name/get_icon` | (`Gio.DesktopAppInfo` moved to `GioUnix`; not used) | app chooser (Phase 5) |
| `Secret.Service.open(Secret.Service.$gtype, null, OPEN_SESSION)` — a **private** connection, not the shared `Secret.Service.get()` | libsecret 0.21 (`gi://Secret`, imported dynamically) | storage (Phase 6): a shared connection keeps a dead session after a keyring daemon restart ("The session wrapping the secret does not exist"), so ours is dropped after a failure and retried once |
| `service.search(schema, attrs, ALL \| LOAD_SECRETS)`, `item.get_locked()`, `item.get_secret().get_text()` | | load **without** an unlock prompt; locked = failure, never "empty" |
| `service.store(schema, attrs, Secret.COLLECTION_DEFAULT, label, Secret.Value.new(json, -1, 'text/plain'))`, `service.clear(schema, attrs)` | | save / delete |
| `St.Clipboard.set_content(CLIPBOARD, mimetype, GLib.Bytes)` | St | copy an image back (Phase 7). **Not** `get_content()` from JS: crashes the Shell (GBytes ownership) |
| `GdkPixbuf.Pixbuf.new_from_stream_at_scale_async` / `new_from_stream_finish`, `add_alpha`, `read_pixel_bytes` | gdk-pixbuf 2.44 (PNG decoded by glycin, sandboxed) | thumbnails (Phase 7) |
| `St.ImageContent.new_with_preferred_size`, `set_bytes(coglContext, bytes, Cogl.PixelFormat.RGBA_8888, w, h, rowstride)`, `global.stage.context.get_backend().get_cogl_context()` | as in `screenshot.js` | thumbnails (Phase 7) |
| `St.Entry{primary_icon, secondary_icon}`, `secondary-icon-clicked`, `clutter_text` `text-changed` / `key-press-event` | | search box (Phase 7) |
| `PopupMenu` `open-state-changed` | | reset search on close (Phase 7) |
| `GLib.compute_checksum_for_bytes(SHA256, bytes)`, `GLib.Bytes.new_from_bytes(bytes, 0, 24)` | | image dedupe key, header check without copying the image |
| `Main.sessionMode.pushMode('unlock-dialog')` / `popMode` | what `screenShield.js` does on lock/unlock | headless tests simulate a lock exactly like GNOME |
| `Main.extensionManager.lookup(uuid).stateObj` | extension instance | debugging in Looking Glass |

### GNOME internals we touch (keep this list short)

| Internal | Why | Risk control |
|---|---|---|
| `Main.panel.statusArea.dateMenu._messageList.get_parent()` → the `calendarArea` `St.BoxLayout` | Insert our column next to GNOME's columns | Read-only access to a private field; we only `add_child`/`remove_child` our own actor. If it's missing (GNOME changed), log once and skip the UI instead of crashing. |
| `org.gnome.shell.keybindings toggle-message-tray` | Free Super+V | Backed up in our own schema before changing; restored on disable (FR-10) |

No GNOME function is replaced (no monkey-patching).

Date menu layout in GNOME 50 (from `js/ui/dateMenu.js`):
```
menu.box
└─ bin
   └─ hbox  name="calendarArea"
      ├─ _messageList   (notifications)
      ├─ vbox           (date, calendar, scroll: events / world clocks / weather)
      └─ [our column]   ← added by ClipboardSection
```

## 5. Data model

```js
// HistoryItem (frozen object, newest first in store.items)
{ id: 1, kind: 'text', text: '<exact copied text>', createdAt: 1765640000000, pinned: false }
```
- `id`: integer, unique per store, never reused (UI keys rows by it).
- `createdAt`: ms since epoch of the most recent copy (dedupe refreshes it).

Persisted form (Phase 6, inside the keyring secret, JSON):
```json
{ "version": 1, "items": [ { "text": "…", "createdAt": 1765640000000, "pinned": true } ] }
```
IDs are not persisted; they're reassigned on load.

## 6. Testing architecture

| Level | What | How |
|---|---|---|
| Unit | `historyStore`, `sanitize`, `mimeTypes`, `accelerators` | `gjs -m tests/run.js` (no Shell needed) |
| Integration (automated) | keybinding, UI keyboard flow, enable/disable, crash recovery (`test-phase4.sh`); preferences window driven by keyboard/mouse (`test-phase5.sh`); expiry, keyring storage, lock/unlock, locked keyring, daemon restart, security greps (`test-phase6.sh`, own throwaway keyring daemon); pin, search, images incl. decompression bomb and copy-back (`test-phase7.sh`) | `bash tools/headless/test-phaseN.sh`: headless Shell, private bus, throwaway dconf, test-only `unsafe-helper` extension so `org.gnome.Shell.Eval` works; keys via a Clutter virtual keyboard inside that shell; screenshots via `Shell.Screenshot` |
| Integration (manual) | look and feel, real apps | `bash tools/nested-session.sh` (devkit + throwaway dconf), Looking Glass (`Alt+F2`, `lg`) |
| Real session | final check | after nested checks pass; watch `journalctl -f -o cat /usr/bin/gnome-shell` |
