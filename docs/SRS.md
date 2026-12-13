# Software Requirements Specification — Clipboard Panel

| | |
|---|---|
| Product | Clipboard Panel (GNOME Shell extension) |
| UUID | `clipboard-panel@ali-zafar-awan.github.io` |
| Settings schema | `org.gnome.shell.extensions.clipboard-panel` |
| License | GPL-2.0-or-later |
| Document status | Living document: update when a requirement or decision changes |

Each requirement has an ID (e.g. `FR-3`) so code reviews, the roadmap
checklists and tests can refer to it.

---

## 1. Purpose and scope

Bring a Windows-style **Win + V clipboard history** to Ubuntu/GNOME, built
into GNOME's existing date/notification panel (the menu that opens from the
clock). It must look native, keep clipboard data private, and be clean
enough to pass extensions.gnome.org (EGO) review.

**In scope:** recording clipboard text (and, later, optionally images),
showing it in the date menu, copying items back, a keyboard shortcut,
preferences, privacy controls, optional encrypted persistence.

**Out of scope:** syncing between devices, cloud anything, a standalone
app or daemon, auto-typing/pasting into apps (may be revisited, see the
roadmap's "Ideas" list), the PRIMARY (middle-click) selection.

## 2. Definitions

| Term | Meaning |
|---|---|
| Shell | GNOME Shell, the desktop's compositor UI, written in GJS |
| GJS | GNOME's JavaScript runtime (SpiderMonkey + GObject bindings) |
| Mutter / Meta | GNOME's compositor library; `Meta.Selection` tracks clipboard owners |
| St | Shell Toolkit: the widget library used inside the Shell (not GTK) |
| Date menu | `Main.panel.statusArea.dateMenu`: the clock's drop-down panel |
| GSettings / dconf | Typed settings (schema) / the database that stores them |
| EGO | extensions.gnome.org, the official extension site and its review |
| Sensitive content | Clipboard data flagged by its owner as a secret (e.g. passwords) |
| devkit | GNOME 49+ way to run a nested Shell in a window for testing |

## 3. Environment and constraints

| ID | Constraint |
|---|---|
| CON-1 | Target: Ubuntu 26.04 LTS, **GNOME Shell 50.1**, GJS 1.88, Mutter 18 API. `metadata.json` declares only versions actually tested (`["50"]`). |
| CON-2 | ES-module extension format (GNOME 45+): `export default class … extends Extension`. |
| CON-3 | Must work on Wayland. GNOME 50 has no X11 session; code must still avoid X11-only APIs (Meta.Selection is display-server neutral). |
| CON-4 | Runs inside the Shell as an extension. No separate process, no polling. |
| CON-5 | No external dependencies, no network, no subprocesses, no `eval`/`new Function`/dynamic code. |
| CON-6 | No monkey-patching of GNOME internals unless unavoidable; if done, use a reversible injection and restore on disable. Reading a private field is allowed but must be commented. |
| CON-7 | Must follow the EGO review guidelines (see ROADMAP release checklist). |
| CON-8 | GTK/Adw only in `prefs.js`; St/Clutter/Meta/Shell only in Shell-side modules. Never mix. |

## 4. Decisions made with the user

These were asked and answered; don't change them without asking again.

| ID | Decision | Consequence |
|---|---|---|
| D-1 | **Third column** in the date menu (right of the calendar column) | Panel becomes ~360 px wider |
| D-2 | **Wipe on lock**: `session-modes` stays default `["user"]` | GNOME disables the extension when the screen locks → in-memory history is destroyed; nothing can run or record while locked |
| D-3 | **Persistence via GNOME Keyring (libsecret)**: history stored as one secret item | No home-made crypto; no history file on disk at all. Items get a lower cap when saved; images are never saved |
| D-4 | UUID `clipboard-panel@ali-zafar-awan.github.io` | Folder/symlink name must match |
| D-5 | **Keep Super+V as the default shortcut** (decided 2026-12-13, release), although EGO's review rules say an extension "MUST NOT ship with default keyboard shortcuts for interacting with clipboard data" | Accepted risk of EGO rejection. If rejected, the planned fallback: empty default + a one-click "Use Super+V" button in preferences (takeover logic unchanged). Licence: GPL-2.0-or-later (decided the same day) |

## 5. Functional requirements

### Must have

| ID | Requirement | Phase |
|---|---|---|
| FR-1 | The date menu shows a "Clipboard" section as a third column whenever it opens, whether from the clock or the shortcut. | 3 |
| FR-2 | The list shows recorded items newest first. | 2, 3 |
| FR-3 | Activating an item (click or Enter) puts its exact content back on the clipboard. | 3 |
| FR-4 | Each item can be deleted individually. | 3 |
| FR-5 | A "Clear all" button removes all unpinned items. | 3 |
| FR-6 | Copying content already in history moves it to the top (dedupe); it keeps its pin state. | 2 |
| FR-7 | Keyboard: Up/Down move between items, Enter copies, Delete removes, Escape closes the menu. | 3 |
| FR-8 | Super + V opens the date menu with keyboard focus on the first clipboard item; pressing it again closes the menu. | 4 |
| FR-9 | The shortcut is configurable in preferences. | 4, 5 |
| FR-10 | GNOME's `toggle-message-tray` binding loses only our accelerator while enabled, and is restored **exactly** on disable, even after a crash. Super + M keeps opening notifications. | 4 |
| FR-11 | A preferences window (GTK4 + libadwaita) exposes every user-facing setting. Each setting's row ships in the phase that makes it work (DD-13): Phase 5 shortcut, private mode, limits, ignored apps; Phase 6 expiry, clear on lock, storage; Phase 7 images. | 5–7 |

### Nice to have (only after all must-haves pass)

| ID | Requirement | Phase |
|---|---|---|
| FR-12 | Pin/unpin items; pinned items never expire and are never evicted. (Store support exists from Phase 2; UI in Phase 7.) | 7 |
| FR-13 | Search/filter box above the list. | 7 |
| FR-14 | Image items with thumbnails, behind `images-enabled` (off by default), limited by `max-image-kib`. | 7 |

## 6. Security and privacy requirements (highest priority)

| ID | Requirement | How it's met | Phase |
|---|---|---|---|
| SEC-1 | Private by default: memory only; persistence is opt-in (`persist-history` default `false`). | Schema default; `storage.js` doesn't load libsecret or touch the keyring unless on; turning it off deletes the saved copy | 1, 6 |
| SEC-2 | When persistence is on, data is encrypted at rest. | Stored as a libsecret item in the login keyring (D-3). The original spec's file storage (0700 dir / 0600 file / atomic write) is **not used**; the keyring daemon owns storage. If a file is ever added, those rules apply. | 6 |
| SEC-3 | Skip content marked sensitive (`x-kde-passwordManagerHint`, case-insensitive). Decided from MIME types **before** reading bytes. | `mimeTypes.js` | 2 |
| SEC-4 | Setting with apps to ignore (`ignored-apps`, desktop IDs). Best effort: uses the focused app at copy time (Wayland doesn't expose the copying client). | `clipboardMonitor.js` | 2 |
| SEC-5 | Never log clipboard content, in any mode. Errors are logged as kind/code only (`describeError`). | All modules | all |
| SEC-6 | Auto-expire unpinned items older than `expiry-minutes` (0 = off). | `historyStore.removeOlderThan` + timer | 6 |
| SEC-7 | Clear on lock: in-memory history always (D-2); `clear-on-lock` also applies to the saved copy. | Disable on lock | 2, 6 |
| SEC-8 | Private mode (`private-mode`) pauses recording; toggle in the section and in prefs. | Monitor check; UI toggle | 2, 3, 5 |
| SEC-9 | Limits: `max-items` (default 25, 1–200), `max-text-kib` (default 100), images off by default and `max-image-kib`. Oversized copies are dropped entirely, and memory use is bounded **while reading**. Images: PNG only, at most 16384 px per side / 64 MP (checked from the header before decoding), all images together ≤ 32 MiB. | `transfer_async` with size cap; `images.js`; store image budget | 2, 7 |
| SEC-10 | Safe display: plain text only (`St.Label` text, markup never enabled); previews collapse whitespace, strip control/bidi/invisible characters, truncate to 200 code points. | `sanitize.js` | 2, 3 |
| SEC-11 | Never record while locked. | Disabled on lock (D-2) + `Main.sessionMode.isLocked` check | 2 |
| SEC-12 | One-click "Clear all" and single delete. | FR-4, FR-5 | 3 |
| SEC-13 | Least privilege: only the behaviour listed in this SRS. No network, no subprocesses, no file access, no extra D-Bus. | Review | all |

## 7. Non-functional requirements

| ID | Requirement |
|---|---|
| NFR-1 | **Clean teardown:** `disable()` undoes everything `enable()` did: signals, actors, keybindings, timers, settings changes, references. Verified by repeated enable/disable cycles with no errors or leftovers. |
| NFR-2 | **Event-driven:** no polling of the clipboard. The only periodic timer is expiry (≤ once per minute, only when expiry is on). |
| NFR-3 | **Responsiveness:** no synchronous I/O on the Shell's main loop; clipboard reads are async with a 5 s timeout. |
| NFR-4 | **Native look:** use GNOME theme colours/classes; stylesheet only adds sizes and spacing; follows light/dark and high contrast. |
| NFR-5 | **Modularity:** one responsibility per file; pure logic (store, sanitize, mimeTypes) has no GNOME imports and is unit-tested with plain `gjs`. |
| NFR-6 | **Readability:** commented code with brief GNOME concept explanations (the author is a student). |
| NFR-7 | **Robustness:** a failing listener, a hung clipboard owner, invalid UTF-8 or a missing keyring must not break the Shell or the extension. |

## 8. Settings (GSettings keys)

| Key | Type | Default | Used by | Visible in prefs |
|---|---|---|---|---|
| `toggle-shortcut` | `as` | `['<Super>v']` | keybinding | yes |
| `saved-message-tray-binding` | `as` | `[]` | keybinding (crash-safe backup) | no |
| `message-tray-binding-saved` | `b` | `false` | keybinding | no |
| `private-mode` | `b` | `false` | monitor, UI | yes |
| `ignored-apps` | `as` | `[]` | monitor | yes |
| `max-items` | `i` 1–200 | `25` | store | yes |
| `max-text-kib` | `i` 1–1024 | `100` | monitor | yes |
| `images-enabled` | `b` | `false` | monitor (Phase 7) | yes |
| `max-image-kib` | `i` 64–8192 | `2048` | monitor (Phase 7) | yes |
| `expiry-minutes` | `i` 0–43200 | `0` | expiry timer | yes |
| `clear-on-lock` | `b` | `true` | storage | yes |
| `persist-history` | `b` | `false` | storage | yes |
| `persist-pinned-only` | `b` | `true` | storage | yes |
