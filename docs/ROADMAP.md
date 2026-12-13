# Roadmap — Clipboard Panel

**This is the project's status board. Read it first in every session.**
Update the checkboxes as work is done and verified; never tick a box that
wasn't actually checked.

Legend: `[x]` done and verified · `[~]` done, not yet verified by the user ·
`[ ]` not done

## Current status

| | |
|---|---|
| **Current phase** | All phases (1–7) done. Headless tests green; user's real-desktop checklist passed 2026-12-13 (screen lock not testable: LightDM, see below) |
| **Next action** | v0.1.0 released on GitHub. Later: code walk-through, then EGO upload. New releases: docs/RELEASING.md |
| **Waiting on user** | Nothing. Optional: real lock/unlock (D-2) if the user ever switches to GDM (this machine uses LightDM; GNOME Shell 50 locks only under GDM, Super+L does nothing with or without the extension). Lock clearing is covered by the headless tests |
| Last updated | 2026-12-13 |

## Phase overview

| Phase | Goal | Status |
|---|---|---|
| 1 | Skeleton: loads and unloads cleanly | Done (lock test deferred) |
| 2 | Clipboard monitoring + in-memory history | Done |
| 3 | UI: third column in the date menu | Done |
| 4 | Super + V keybinding (crash-safe takeover) | Done and verified (real session 2026-12-13) |
| 5 | Preferences window (GTK4 + Adw) | Done and verified (real session 2026-12-13) |
| 6 | Security features + optional keyring persistence | Done and verified (real session 2026-12-13) |
| 7 | Nice to have: pin UI, search, images | Done and verified (real session 2026-12-13) |
| R | Release: EGO review readiness | GitHub v0.1.0 released; EGO pending |

Every phase ends with: complete files (no placeholders), exact commands to
install/compile/test/view logs, a short explanation of new GNOME concepts,
and this file updated.

---

## Phase 1 — Skeleton

Deliverables
- [x] `metadata.json` (UUID, `shell-version: ["50"]`, `settings-schema`)
- [x] `extension.js` with `enable()` / `disable()`
- [x] `schemas/org.gnome.shell.extensions.clipboard-panel.gschema.xml` (all 13 keys)
- [x] `LICENSE` (GPL-2), `README.md`
- [x] `tools/nested-session.sh` (devkit + private bus + throwaway dconf)

Checklist
- [x] Schema compiles with `glib-compile-schemas --strict schemas/`
- [x] `metadata.json` is valid JSON
- [x] `bash -n tools/nested-session.sh` passes
- [x] `mutter-dev-bin` installed; folder linked into `~/.local/share/gnome-shell/extensions/` (2026-12-13)
- [x] Nested session: log shows `…: enabled`, no `JS ERROR` (2 runs, 2026-12-13)
- [x] Fixed: devkit window failed from VS Code's snap terminal (`GDK_BACKEND=x11`); script now unsets it
- [x] `gnome-extensions info` (in `[nested]` prompt) reports **ACTIVE**
- [x] 3× disable/enable cycles: matching log lines, no errors (headless, 2026-12-13)
- [ ] Lock → `disabled`; unlock → `enabled` (confirms D-2). **Deferred to the real session**: locking doesn't work in the nested session (no GDM/AccountsService), and Super+L locks the REAL screen. Note: GNOME itself empties the clipboard on lock (screenShield.js `lock()`).

## Phase 2 — Clipboard monitoring + in-memory history

Deliverables
- [x] `mimeTypes.js`: sensitive hint check, text MIME choice
- [x] `sanitize.js`: `toDisplayText`, `describeError`
- [x] `historyStore.js`: add/dedupe/pin/remove/clear/max/expiry/listeners
- [x] `clipboardMonitor.js`: `owner-changed`, filter pipeline, size-capped `transfer_async`, timeout
- [x] `tests/harness.js`, `tests/run.js`, `tests/historyStore.test.js`, `tests/sanitize.test.js`, `tests/mimeTypes.test.js`
- [x] `extension.js` wires store + monitor (+ `changed::max-items`) and tears them down in reverse
- [x] README updated (status, files, tests, Looking Glass inspection)

Checklist
- [x] `gjs -m tests/run.js` passes: 46/46 (2026-12-13)
- [x] Syntax check of Shell-side modules passes (`node --check` on `.mjs` copies)
- [x] No `console.*` call anywhere prints clipboard text (grep review: 4 calls, all UUID / `describeError` / stack only)
- [x] No forbidden APIs (`eval`, `new Function`, subprocess, network, `ByteArray`, `Lang`)
- [x] Nested: extension loads with Phase 2 code, no `JS ERROR`
- [ ] Nested: copy text 3× (from an app started at the `[nested]` prompt with `WAYLAND_DISPLAY=wayland-1`; Alt+F2/Looking Glass is caught by the REAL desktop) → Looking Glass
      `Main.extensionManager.lookup('clipboard-panel@ali-zafar-awan.github.io').stateObj._store.items.map(i => i.text)`
      shows them newest first
- [x] Nested: copying the same text again moves it to the top (no duplicate)
- [x] Nested: copy > 100 KiB (200 KiB file) → not recorded, no error
- [x] Nested: private mode on → copies not recorded (tested via the header toggle)
- [x] Nested: change `max-items` to 3 → only the 3 newest kept
- [ ] Nested: 3× disable/enable → no errors; history empty after re-enable
- [x] Sensitive hint: unit-tested (`tests/mimeTypes.test.js`)
- [ ] Optional: real KeePassXC copy is not recorded

## Phase 3 — UI in the date menu

Deliverables
- [x] `ui/clipboardSection.js`, `ui/clipboardItem.js`, `stylesheet.css`
- [x] Column inserted into `calendarArea`; removed and destroyed on disable
- [x] Header: title, status line, private-mode toggle; "Clear" at the bottom (GNOME layout)
- [x] Rows: sanitized preview, delete button; empty states
- [x] Click/Enter copies back (`St.Clipboard.set_text`) and closes the menu
- [x] Keyboard: Up/Down (GNOME focus navigation), Enter/Space, Delete/Backspace, Escape
- [x] `extension.js`: section created after the monitor, destroyed first; layout-not-found fallback

Checklist
- [x] Syntax check passes; 46/46 unit tests still pass
- [x] All widget properties/functions used exist in GNOME 50 typelibs (22/22 checked)
- [x] Nested: no `JS ERROR` on enable; no "layout not recognised" warning (column attached)
- [x] Opening from the clock shows the column (FR-1), native look in dark mode (screenshot 2026-12-13 17:58)
- [x] Real app copies are recorded (devkit forwarded host clipboard; nested gnome-text-editor copies)
- [x] Fixed: private-mode button icon too large; `icon-size: 16px` (confirmed after disable/enable reloaded the stylesheet)
- [x] Keyboard: arrows move between rows, Delete removes and focus moves on, Enter copies and closes, Escape closes (FR-7)
- [x] Header 👁 toggle pauses recording and shows "Recording paused" (SEC-8)
- [x] Private-mode toggle in the header changes `private-mode` (and vice versa via gsettings): header → recording paused verified by user (Phase 3); gsettings → header button verified headless (test-phase5, 2026-12-13)
- [x] Copy back works: clicked `Hello world` row, Ctrl+V in nested editor pasted it (FR-3)
- [x] Copy back of multi-line text (~5 KB, 4 lines) pastes all lines exactly
- [x] Copy-back is re-recorded and moves the item to the top (dedupe, FR-6)
- [x] Delete one (button and Delete key) / Clear all (FR-4, FR-5); pinned-keeping is unit-tested, UI comes in Phase 7
- [x] Malicious-text test: `<b>bold?</b>` and `&amp;` literal, U+202E stripped (not reversed), multi-line 5 KB item on one line with "…" (SEC-10, screenshots 2026-12-13)
- [ ] Emoji preview check (optional)
- [x] Matches GNOME's own columns in the Yaru theme (Ubuntu's shell stays dark even with color-scheme=default); high contrast not checked
- [ ] Column missing-parent fallback doesn't crash (simulate in Looking Glass)
- [x] disable/enable (menu closed) → column removed and re-added empty, no errors (1 cycle, 18:12)
- [x] disable while the menu is open → menu closes, column removed, no modal grab left, no errors (headless test H, 2026-12-13)

## Phase 4 — Super + V keybinding

Deliverables
- [x] `keybinding.js` (`ShortcutTakeover`) with crash-safe backup/restore (DESIGN §2.4)
- [x] `accelerators.js` (pure) + `tests/accelerators.test.js` (9 tests)
- [x] `ClipboardSection.toggleMenu()` (open + focus newest row / close)
- [x] `extension.js` step 6 (after the section; destroyed first); fallback `Main.panel.toggleCalendar()`
- [x] README (status, files, recovery), ARCHITECTURE, DESIGN §2.4 + DD-10…12, project notes (pure-module list)
- [x] `tools/headless/` automated test harness + `test-phase4.sh` (64 checks)

Checklist — verified 2026-12-13 by `bash tools/headless/test-phase4.sh` (64 checks; re-run green after the Phase 5 harness changes)
(headless GNOME Shell 50.1, private bus, throwaway dconf; keys sent by a
Clutter virtual keyboard *inside* that shell, so real Super+V/Super+M were
exercised without touching the desktop). All 64 checks PASS.
- [x] `gjs -m tests/run.js` passes: 55/55
- [x] Syntax check passes (`node --check` on `.mjs` copies of the 4 changed modules)
- [x] Enums/methods exist in GNOME 50 typelibs: `Meta.KeyBindingFlags.IGNORE_AUTOREPEAT`, `Meta.KeyBindingAction.NONE`, `Shell.ActionMode.POPUP/NORMAL/OVERVIEW`, `Gio.Settings.get_default_value/reset`, `Meta.Display.add_keybinding`
- [x] No `JS ERROR` / no "could not register the keyboard shortcut"; binding allowed in modes 131 (NORMAL|OVERVIEW|POPUP)
- [x] Before enable: `toggle-message-tray` = `['<Super>v', '<Super>m']` (default, dconf empty)
- [x] Enabled: `toggle-message-tray` = `['<Super>m']`; backup = original; flag `true`
- [x] Disabled: list back to default and `dconf read` empty (reset, FR-10); flag `false`, backup `[]`
- [x] 3× disable/enable: same values each time, no errors
- [x] Shortcut changed to `<Super><Shift>v` while enabled: `<Super>v` given back to GNOME; new keys open/close with focus; Super+V then behaves as GNOME's (FR-9 groundwork)
- [x] Super+V opens the menu with the newest row focused; Down moves; Enter copies, closes, item moves to top; Super+V again closes (FR-8, FR-7, FR-3). Screenshot `phase4-menu-open.png`
- [x] Super+M still opens the menu, with GNOME's focus (not ours); Escape closes
- [x] Empty history: Super+V focuses the 👁 button (screenshot `phase4-menu-empty.png`)
- [x] Crash simulation: `kill -9` the shell → flag/backup intact; restart → backup reused (not overwritten with `['<Super>m']`); disable restores the default exactly
- [x] Real session: Super+V/Super+M on the real desktop; after disable, `dconf read /org/gnome/shell/keybindings/toggle-message-tray` is empty (deferred to final real-session test)

## Phase 5 — Preferences window

Deliverables
- [x] `prefs.js` + `prefs/generalPage.js`, `prefs/privacyPage.js`, `prefs/shortcutDialog.js`, `prefs/appChooserDialog.js` (DESIGN §2.5)
- [x] `findConflicts()` in `accelerators.js` + 3 unit tests (58/58)
- [x] `tools/headless`: persistent virtual keyboard/pointer (`inputdevices`), `press`, `press_text`, `click`, `shot`, `openprefs`, `closeprefs`; `test-phase5.sh` (31 checks)
- [x] Docs: DESIGN §2.5 + DD-13…17, ARCHITECTURE (prefs files, APIs), SRS FR-11 note, README, project notes

Checklist — verified 2026-12-13 by `bash tools/headless/test-phase5.sh`
(preferences opened via `gnome-extensions prefs` in the headless shell and
driven only by virtual keyboard/mouse; results read from GSettings/Shell).
All 31 checks PASS, two consecutive runs.
- [x] `gnome-extensions prefs <uuid>` opens; no JS ERROR / Gtk-CRITICAL / Adw-CRITICAL (only GNOME's own `Adw.PreferencesWindow::visible-page` slow-path warning)
- [x] Every setting that works so far is present and live: shortcut, private mode (two-way with the panel toggle), max items (store follows live), max text KiB, ignored apps. Later settings get rows in Phases 6/7 (DD-13)
- [x] Shortcut editor: set (Super+Shift+V, Super+Alt+C); capture Super+V while the Shell owns it (menu stays closed = shortcuts inhibited); conflict warning for Super+L ("Lock screen") + Enter/Set Anyway; Escape cancels; plain letter refused with hint; Backspace disables ("Disabled" shown); reset button; choosing the default leaves no stored value
- [x] Opening the editor by click and by keyboard both work
- [x] Extension reacts live: `toggle-message-tray` gets Super+V back / loses it as the shortcut changes
- [x] Ignored apps: list shows icon+name / "Not installed"; trash removes one; Add… chooser search + Enter adds; a copy made while the ignored app is focused is NOT recorded, and is recorded again after removal (SEC-4)
- [x] `prefs.js` / `prefs/*` import no Shell-side modules (grep: only Adw/Gtk/Gdk/Gio/GObject, the prefs base class, pure `accelerators.js`)
- [x] Phase 4 suite still 64/64; unit tests 58/58
- [x] Real session: open prefs from the Extensions app, change the shortcut (expect GNOME's one-time "Allow inhibiting shortcuts"), dark style looks right

## Phase 6 — Security features + persistence

Deliverables
- [x] `expiry.js` (SEC-6); private mode and ignored apps already verified in Phase 5 tests
- [x] `storage.js` (libsecret, private connection) + pure `historyCodec.js` + `historyStore.importItems()` per DESIGN §2.7
- [x] Prefs rows (Privacy page): expiry spin row (0 = never), save switch with honest description, pinned-only, keep-only-pinned-on-lock. No separate "Delete now" button: switching off deletes (DD-18)
- [x] Headless sandbox: own unlocked keyring daemon (`startkeyring`, `restartkeyring`, `keyringpid`, `secret`); real keyring untouched; lock simulated with session mode `unlock-dialog`
- [x] Phase 1 lifecycle `console.log` lines removed
- [x] Security checklist + recovery (delete saved copy) in README
- [x] Unit tests: 72/72 (+10 codec, +4 importItems)

Checklist — verified 2026-12-13 by `bash tools/headless/test-phase6.sh`
(40 checks, two consecutive runs; Phase 4 64/64 and Phase 5 31/31 re-run green)
- [x] Expiry: setting it removes old unpinned items at once, pinned stay; the once-a-minute timer removes items as they age; 0 = never; also applies to items loaded from the keyring (SEC-6)
- [x] Persistence off (default): no keyring item exists
- [x] Persistence on: saved 2 s after changes; pinned-only respected; survives disable/enable and a full shell restart (logout/login)
- [x] Lock: extension disabled, saved copy trimmed to pinned (clear-on-lock); unlock restores pinned with pin; clear-on-lock off keeps everything (SEC-7, D-2)
- [x] Persistence turned off → secret deleted, nothing saved afterwards
- [x] Keyring locked → no unlock prompt, one warning (error kind only), still recording in memory, real saved copy NOT overwritten
- [x] Keyring daemon restarted while on → next save recovers silently (fresh session)
- [x] Corrupt saved data → ignored, extension stays enabled, replaced by a valid copy
- [x] Prefs: rows work by mouse; detail rows greyed out while saving is off; extension follows live
- [x] `console.*` calls log only fixed text + error kind (SEC-5); no `console.log` left; no `eval`/`new Function`/subprocess/network/file writes (CON-5, SEC-13) — grep checks in the script
- [x] Real session: turn saving on → "Clipboard Panel history" visible in Seahorse → turn off → gone; restored after log out/in
- [ ] Real lock/unlock: not possible on this machine (LightDM; GNOME Shell 50 locks only under GDM). Covered by test-phase6 (simulated lock)

## Phase 7 — Nice to have

Deliverables
- [x] Pin/unpin button (accent colour when pinned) and Ctrl+P (FR-12)
- [x] Search entry: type-to-search from any row, clear icon, "No matches", reset on close (FR-13)
- [x] Images behind `images-enabled` (FR-14): `images.js` (pure PNG header check), monitor image path, store image items + 32 MiB budget, `ui/thumbnails.js`, copy back; prefs "Images" group (switch + max KiB)
- [x] Unit tests 85/85 (+13: images, image store, search)
- [x] `tools/headless`: `scroll`, `clickactor`; `test-phase7.sh` (42 checks)

Checklist — verified 2026-12-13 by `bash tools/headless/test-phase7.sh` (42 checks;
Phases 4–6 re-run green)
- [x] Pin: Ctrl+P pins/unpins the focused row (focus stays), pin button click pins, screen-reader name says "Pinned", Clear keeps pinned, the pinned item is what the keyring saves
- [x] Search: typing on a row starts it, every word must match (case-insensitive), Clear hidden while searching, Down → first result, Enter copies + closes, reset on close, "No matches", clear icon, Escape closes the menu
- [x] Images off by default; on: recorded with size; same image → moved to top; bomb header (20000×20000) and non-PNG refused; over max-image-kib refused; private mode respected
- [x] Thumbnails decoded with aspect ratio (160×80, 27×80); rows labelled with size only
- [x] Enter on an image row puts the identical bytes back on the clipboard (read back via Meta.Selection, as apps do)
- [x] Images can be pinned, are never saved to the keyring, and are all removed when images are turned off
- [x] Prefs "Images" group: switch and size row work by mouse
- [x] Disable while searching with images: menu closes; 4 enable/disable cycles; no JS ERROR, no extension warnings
- [x] Real session: copy a screenshot (Print → copy) and an image from Firefox; pin with the mouse; check the accent colour in light and dark style

## Release — EGO readiness

Decisions (2026-12-13, user): licence GPL-2.0-or-later; keep Super+V as the
default (D-5, accepted EGO risk); release on GitHub now, EGO later once the
user has studied the code and can explain it (EGO rule: "Extensions must not
be AI-generated"; AI as a learning aid is allowed, the developer must be able
to justify the code).

Deliverables
- [x] `LICENSE` fixed: the GitHub merge had committed conflict markers (GPL-2 + MIT); now the exact GPL-2 text
- [x] `metadata.json` description: declares clipboard access (EGO rule), the Super+V takeover, privacy defaults
- [x] `tools/pack.sh` → `dist/…shell-extension.zip` (26 files, runtime only); `.gitignore` = `dist/`
- [x] `tools/headless/start.sh`: `EXT_DIR=` loads an installed copy instead of the project folder

Checklist (rules read from gjs.guide review guidelines, 2026-12-13)
- [x] `gnome-extensions pack` produces a zip with only needed files (no `tests/`, `tools/`, `docs/`); all relative imports resolve inside it
- [x] `gnome-extensions install` of the zip works and compiles the schema
- [x] Headless suites pass against the INSTALLED zip (`EXT_DIR=…`): phase 4 64/64, 5 31/31, 6 40/40, 7 42/42; unit tests 85/85 (2026-12-13)
- [x] `disable()` cleans up everything (verified by enable/disable cycles in every suite)
- [x] No objects created or signals connected in the extension constructor (no constructor)
- [x] No excessive logging; no content logging (6 `console.warn`, fixed text + error kind)
- [x] No deprecated modules (`Lang`, `ByteArray`, `Mainloop`, `imports.*` in extension code)
- [x] GTK/Gdk/Adw only in prefs (GdkPixbuf is not Gdk); St/Meta/Clutter/Shell never in prefs
- [x] `metadata.json`: `shell-version: ["50"]` only; `url` = GitHub repo; no `version`, no `session-modes`, no `donations`
- [x] Schema ID/path under `org.gnome.shell.extensions`; XML file included
- [x] Description explains clipboard access, privacy behaviour and Super+V takeover
- [ ] Default shortcut rule: knowingly NOT followed (D-5)
- [x] User installed the zip on the real desktop (link removed); works after reboot (2026-12-13)
- [x] Public-facing files in `public/` (README with install/privacy/settings, CHANGELOG, screenshot); release steps in `docs/RELEASING.md`
- [x] One repo, two branches (docs/RELEASING.md): `dev` (everything, pushed since 2026-12-13), default `main` in worktree `../clipboard-panel-release` (README, CHANGELOG, screenshot, LICENSE)
- [x] Force-pushed `main`: GitHub shows only README, CHANGELOG, screenshot, LICENSE; one commit; only contributor is the user (2026-12-13)
- [x] GitHub release v0.1.0 with the zip (published 2026-12-13)
- [ ] User can explain every module (walk-through) before EGO upload
- [ ] Tested on a clean user account
- [ ] Upload to extensions.gnome.org (user's account)

## Ideas (not committed)

- Auto-paste into the focused app after choosing an item (would need a
  virtual keyboard device; security review first).
- Per-item "copy as plain text" for rich content.
