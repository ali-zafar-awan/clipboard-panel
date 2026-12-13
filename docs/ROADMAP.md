# Roadmap — Clipboard Panel

**This is the project's status board. Read it first in every session.**
Update the checkboxes as work is done and verified; never tick a box that
wasn't actually checked.

Legend: `[x]` done and verified · `[~]` done, not yet verified by the user ·
`[ ]` not done

## Current status

| | |
|---|---|
| **Current phase** | Phase 2: code complete, waiting for the user's nested-session test |
| **Next action** | After the user reports Phase 1 + Phase 2 nested results (and any fixes), start Phase 3 (UI) |
| **Waiting on user** | Phase 1 and Phase 2 nested-session checklists below |
| Last updated | 2026-12-13 |

## Phase overview

| Phase | Goal | Status |
|---|---|---|
| 1 | Skeleton: loads and unloads cleanly | Code done; awaiting user test |
| 2 | Clipboard monitoring + in-memory history | Code done; awaiting user test |
| 3 | UI: third column in the date menu | Not started |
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
- [ ] User installed `mutter-dev-bin` and linked the folder into `~/.local/share/gnome-shell/extensions/`
- [ ] Nested session: log shows `…: enabled`, no `JS ERROR`
- [ ] `gnome-extensions info` (in `[nested]` prompt) reports **ACTIVE**
- [ ] 3× disable/enable cycles: matching log lines, no errors
- [ ] Super+L lock → `disabled`; unlock → `enabled` (confirms D-2 wipe-on-lock)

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
- [ ] Nested: extension loads with Phase 2 code, no `JS ERROR`
- [ ] Nested: copy text 3× (Looking Glass `St.Clipboard…set_text`, or an app) → Looking Glass
      `Main.extensionManager.lookup('clipboard-panel@ali-zafar-awan.github.io').stateObj._store.items.map(i => i.text)`
      shows them newest first
- [ ] Nested: copying the same text again moves it to the top (no duplicate)
- [ ] Nested: copy > 100 KiB → not recorded, no error
- [ ] Nested: `private-mode` true (`gsettings set …` in `[nested]` prompt) → copies not recorded
- [ ] Nested: change `max-items` to 3 → list trims to 3
- [ ] Nested: 3× disable/enable → no errors; history empty after re-enable
- [x] Sensitive hint: unit-tested (`tests/mimeTypes.test.js`)
- [ ] Optional: real KeePassXC copy is not recorded

## Phase 3 — UI in the date menu

Deliverables
- [ ] `ui/clipboardSection.js`, `ui/clipboardItem.js`, `stylesheet.css`
- [ ] Column inserted into `calendarArea`; removed and destroyed on disable
- [ ] Header: title, private-mode toggle, Clear all
- [ ] Rows: sanitized preview, delete button; empty states
- [ ] Click/Enter copies back (`St.Clipboard.set_text`) and closes the menu
- [ ] Keyboard: Up/Down, Enter, Delete, Escape

Checklist
- [ ] Opening from the clock shows the column (FR-1)
- [ ] Copy back works and pastes the exact original text (FR-3), including multi-line text
- [ ] Delete one / Clear all (keeps pinned) (FR-4, FR-5)
- [ ] Malicious-text test: `<b>bold</b>`, `&amp;`, U+202E text, 10 000-char line, emoji → shown literally, one line, truncated (SEC-10)
- [ ] Light, dark and high-contrast themes look native (NFR-4)
- [ ] Column missing-parent fallback doesn't crash (simulate in Looking Glass)
- [ ] 3× disable/enable with the menu open and closed → no leftover column, no errors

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
