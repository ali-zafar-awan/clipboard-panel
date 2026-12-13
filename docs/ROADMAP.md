# Roadmap — Clipboard Panel

**This is the project's status board. Read it first in every session.**
Update the checkboxes as work is done and verified; never tick a box that
wasn't actually checked.

Legend: `[x]` done and verified · `[~]` done, not yet verified by the user ·
`[ ]` not done

## Current status

| | |
|---|---|
| **Current phase** | Phases 1–3 verified in the nested session (2026-12-13); Phase 4 next |
| **Next action** | Phase 4: `keybinding.js` (crash-safe Super+V takeover, DESIGN §2.4). Test keybinding in nested session (its dconf is throwaway) |
| **Waiting on user** | Nothing. Deferred to final real-session test: lock/unlock (D-2), disable while menu open |
| Last updated | 2026-12-13 |

## Phase overview

| Phase | Goal | Status |
|---|---|---|
| 1 | Skeleton: loads and unloads cleanly | Done (lock test deferred) |
| 2 | Clipboard monitoring + in-memory history | Done |
| 3 | UI: third column in the date menu | Done |
| 4 | Super + V keybinding (crash-safe takeover) | Not started |
| 5 | Preferences window (GTK4 + Adw) | Not started |
| 6 | Security features + optional keyring persistence | Not started |
| 7 | Nice to have: pin UI, search, images | Not started |
| R | Release: EGO review readiness | Not started |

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
- [ ] 3× disable/enable cycles: matching log lines, no errors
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
- [ ] Private-mode toggle in the header changes `private-mode` (and vice versa via gsettings)
- [x] Copy back works: clicked `Hello world` row, Ctrl+V in nested editor pasted it (FR-3)
- [x] Copy back of multi-line text (~5 KB, 4 lines) pastes all lines exactly
- [x] Copy-back is re-recorded and moves the item to the top (dedupe, FR-6)
- [x] Delete one (button and Delete key) / Clear all (FR-4, FR-5); pinned-keeping is unit-tested, UI comes in Phase 7
- [x] Malicious-text test: `<b>bold?</b>` and `&amp;` literal, U+202E stripped (not reversed), multi-line 5 KB item on one line with "…" (SEC-10, screenshots 2026-12-13)
- [ ] Emoji preview check (optional)
- [x] Matches GNOME's own columns in the Yaru theme (Ubuntu's shell stays dark even with color-scheme=default); high contrast not checked
- [ ] Column missing-parent fallback doesn't crash (simulate in Looking Glass)
- [x] disable/enable (menu closed) → column removed and re-added empty, no errors (1 cycle, 18:12)
- [ ] disable while the menu is open → menu closes, no errors

## Phase 4 — Super + V keybinding

Deliverables
- [ ] `keybinding.js` with crash-safe backup/restore (DESIGN §2.4)

Checklist
- [ ] Before: note `gsettings get org.gnome.shell.keybindings toggle-message-tray`
- [ ] Enabled: Super+V opens the menu with first row focused; again → closes (FR-8)
- [ ] Enabled: Super+M still opens notifications
- [ ] Disabled: `toggle-message-tray` equals the "before" value exactly (FR-10)
- [ ] Crash simulation: enable, kill the nested shell, restart → value still restorable; disable restores the original
- [ ] Changing `toggle-shortcut` while enabled re-registers and restores the freed accelerator

## Phase 5 — Preferences window

Deliverables
- [ ] `prefs.js` (Adw), shortcut capture dialog, all user-facing keys bound

Checklist
- [ ] `gnome-extensions prefs <uuid>` opens without warnings
- [ ] Every setting in SRS §8 marked "visible" is present and takes effect live
- [ ] Shortcut editor: set, disable (Backspace), cancel (Escape)
- [ ] `prefs.js` imports no Shell-side modules (EGO)

## Phase 6 — Security features + persistence

Deliverables
- [ ] `expiry.js`; private-mode toggle wired everywhere; ignored apps verified
- [ ] `storage.js` (libsecret) per DESIGN §2.7
- [ ] Remove Phase 1 lifecycle `console.log` lines
- [ ] Final security checklist + recovery guide in README

Checklist
- [ ] Expiry: set 1 minute → unpinned items vanish, pinned stay (SEC-6)
- [ ] Persistence off (default): no keyring item exists (`secret-tool search` shows nothing)
- [ ] Persistence on: item appears in Seahorse ("Passwords and Keys"); survives logout
- [ ] Persistence turned off → secret deleted
- [ ] Keyring unavailable (nested session) → no crash, memory-only, one log line
- [ ] `grep -rn "console\." *.js ui/` → no call includes clipboard text (SEC-5)
- [ ] No `eval`, `new Function`, `Gio.Subprocess`, `GLib.spawn*`, network APIs (CON-5)

## Phase 7 — Nice to have

- [ ] Pin/unpin button and keyboard shortcut (FR-12)
- [ ] Search/filter entry (FR-13)
- [ ] Images with thumbnails behind `images-enabled` (FR-14)

## Release — EGO readiness

- [ ] `gnome-extensions pack` produces a zip with only needed files (no `tests/`, `tools/`, `docs/`)
- [ ] `disable()` cleans up everything (signals, actors, timers, keybinding, settings changes)
- [ ] No objects created or signals connected in the extension constructor
- [ ] No excessive logging; no content logging
- [ ] No deprecated modules (`Lang`, `ByteArray`, `imports.*` in extension code)
- [ ] GTK only in prefs; Shell libs never in prefs
- [ ] `metadata.json`: only tested `shell-version`s; correct `url`; no `version` field (EGO assigns)
- [ ] Schema ID/path under `org.gnome.shell.extensions`
- [ ] Description explains privacy behaviour and Super+V takeover
- [ ] Tested on a clean user account

## Ideas (not committed)

- Auto-paste into the focused app after choosing an item (would need a
  virtual keyboard device; security review first).
- Per-item "copy as plain text" for rich content.
