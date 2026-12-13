# Clipboard Panel

A private clipboard history for GNOME Shell, built into the date/notification
panel. Press **Super + V** (or click the clock) to see what you copied
recently; click an item to copy it again.

> **Status:** all phases (1–7) done; next is the release checklist. Press
> **Super + V** (or click the clock): a "Clipboard" column shows your recent
> copies with the newest one focused. Press Enter (or click) to copy it
> again; Ctrl+P (or the pin button) pins it; just start typing to search.
> Images (PNG, off by default) appear as thumbnails. Super + M still opens
> notifications. Settings: `gnome-extensions prefs clipboard-panel@ali-zafar-awan.github.io`
> (or the Extensions app): shortcut, private mode, limits, ignored apps,
> automatic deletion, and optional saving in the GNOME keyring.

- UUID: `clipboard-panel@ali-zafar-awan.github.io`
- Supports: GNOME Shell 50 (ES-module extension format)
- License: GPL-2.0-or-later

## Documentation

| Document | What's in it |
|---|---|
| [docs/ROADMAP.md](docs/ROADMAP.md) | Current status, phases, and a checklist to verify after each phase |
| [docs/SRS.md](docs/SRS.md) | Requirements (functional, security, non-functional) and decisions made |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Modules, dependencies, lifecycle, GNOME APIs used |
| [docs/DESIGN.md](docs/DESIGN.md) | UI, keyboard map, per-module behaviour, design decision log |

## Privacy at a glance

- History lives **in memory only** by default and is wiped when the screen
  locks (GNOME disables extensions on the lock screen).
- Nothing is ever recorded while the screen is locked.
- Content flagged by password managers (`x-kde-passwordManagerHint`) is
  never recorded.
- No network access, no subprocesses, no logging of clipboard content.
- Optional automatic deletion of items older than N minutes.
- Saving history (to the GNOME Keyring) is opt-in and off by default. When
  on, it is encrypted with your login password; turning it off deletes it.
  The extension never asks you to unlock the keyring: if it's locked, it
  simply doesn't save.
- Images are off by default; when on: PNG only, size checked before
  decoding, decoded in GNOME's sandboxed image loader, at most 32 MiB in
  memory, never saved.

### Security checklist (verified by `tools/headless/test-phase6.sh`)

| Promise | How it's kept |
|---|---|
| Memory only by default | `persist-history` defaults to off; libsecret isn't even loaded |
| Wiped on lock | GNOME disables extensions on lock; `disable()` destroys the history |
| Saved copy encrypted at rest | One item in the login keyring; never a file (no file-writing code at all) |
| Saved copy deleted when you turn saving off | `password clear` on switch-off, queued after any pending save |
| Locking also trims the saved copy | `clear-on-lock` (default on) keeps only pinned items |
| Never records sensitive copies | Password-manager hint checked before reading; ignored apps |
| Never logs content | Only fixed messages + error kind (`describeError`); grep-checked |
| No network, subprocesses, `eval` | grep-checked in every module |
| Saved data is untrusted | Validated on load; anything unexpected is dropped |
| Honest limit | The keyring protects the copy on disk, not against programs running as you |

## Files

| File | Responsibility |
|---|---|
| `metadata.json` | Extension identity and supported GNOME versions |
| `extension.js` | Lifecycle only: build modules in `enable()`, tear down in `disable()` |
| `clipboardMonitor.js` | Watches the clipboard (event-driven), filters, reads text with a size cap |
| `historyStore.js` | In-memory history: dedupe, pin, delete, clear, max size, expiry, merge saved items |
| `historyCodec.js` | History ⇄ saved JSON, with limits and strict checks |
| `images.js` | Checks a PNG's size from its header before anything decodes it |
| `expiry.js` | Deletes items older than `expiry-minutes` (checked once a minute) |
| `storage.js` | Optional saved copy in the GNOME login keyring (libsecret) |
| `mimeTypes.js` | Detects password-manager hints; picks the text format |
| `sanitize.js` | Safe one-line previews; error descriptions without content |
| `accelerators.js` | Compares shortcut strings (`<Super>v` = `<super>V` = `<Mod4>v`) |
| `keybinding.js` | Super+V: crash-safe takeover from GNOME's `toggle-message-tray` |
| `prefs.js` | Preferences window (separate GTK4 process) |
| `prefs/*.js` | Preferences pages and dialogs: shortcut editor, ignored apps, expiry, saved history |
| `ui/clipboardSection.js` | The "Clipboard" column in the date menu |
| `ui/clipboardItem.js` | One row: preview text or thumbnail, pin and delete buttons |
| `ui/thumbnails.js` | Image previews (decoded in GNOME's sandboxed image loader), cached |
| `stylesheet.css` | Sizes and spacing only; colours come from the theme |
| `schemas/*.gschema.xml` | Every setting, with types, ranges and defaults |
| `tests/` | Unit tests for the pure modules |
| `tools/nested-session.sh` | Development helper: safe nested GNOME Shell (window) |
| `tools/headless/` | Development helper: scripted tests in a headless, isolated GNOME Shell |

More modules arrive in Phase 6 (expiry, storage).

## Unit tests

The history, sanitizing, MIME and shortcut-comparison logic have no GNOME
dependencies, so they run in a normal terminal:

```bash
gjs -m tests/run.js
```

One `Gjs-Console-WARNING … history listener failed (TypeError)` line is
expected: a test checks that a broken listener is logged *without* its
message.

## Install the release zip

> **Warning:** if the development link (below) exists, remove the LINK first
> with `unlink`. `gnome-extensions install --force` over a link deletes the
> files the link points to, i.e. this whole project folder, `.git` included
> (tested 2026-12-13 with dummy files).

```bash
bash tools/pack.sh      # builds dist/clipboard-panel@ali-zafar-awan.github.io.shell-extension.zip
unlink ~/.local/share/gnome-shell/extensions/clipboard-panel@ali-zafar-awan.github.io   # only if the dev link exists; removes the link, not the project
gnome-extensions install dist/clipboard-panel@ali-zafar-awan.github.io.shell-extension.zip
```

Then log out and back in, and run
`gnome-extensions enable clipboard-panel@ali-zafar-awan.github.io`.
`install` puts a real copy in your home folder (it also compiles the
schema), so the extension no longer depends on the project drive being
mounted. To update it later: `bash tools/pack.sh`, then
`gnome-extensions install --force dist/…zip` (safe once it is a real copy,
not a link), then log out and back in. To go back to the development link, run the
`ln -sfn` command below again. The zip holds only runtime files (no tests,
tools or docs).

## Install for development

The source folder is linked into GNOME's extension directory, so edits take
effect the next time GNOME Shell starts (a nested session or a re-login).

```bash
# 1. Link the source folder (the link's name must equal the UUID)
mkdir -p ~/.local/share/gnome-shell/extensions
ln -sfn /run/media/ali-zafar-awan/Data/Clipboard \
  ~/.local/share/gnome-shell/extensions/clipboard-panel@ali-zafar-awan.github.io

# 2. Compile the settings schema (repeat after every schema edit)
glib-compile-schemas /run/media/ali-zafar-awan/Data/Clipboard/schemas/
```

## Automated tests in a headless shell

No window, no effect on your desktop. Starts an isolated GNOME Shell in
memory, runs the checks (real key presses and clicks from a virtual
keyboard/mouse inside that shell, a simulated crash, the preferences
window) and prints PASS/FAIL:

```bash
bash tools/headless/test-phase4.sh   # Super+V takeover, menu keys, crash recovery
bash tools/headless/test-phase5.sh   # preferences window, shortcut editor, ignored apps
bash tools/headless/test-phase6.sh   # expiry, keyring saving, lock/unlock, security greps (~2 min)
bash tools/headless/test-phase7.sh   # pin, search, images
```

The sandbox starts its **own** throwaway keyring daemon (password
`sandbox-only-password`, files deleted by `stop.sh`); your real keyring is
never used. `secret lookup` (after `source tools/headless/env.sh`) shows
the sandbox's saved copy.

Screenshots of the menu are saved to `$XDG_RUNTIME_DIR/clipboard-panel-shots/`.
For poking around by hand: `bash tools/headless/start.sh`, then
`source tools/headless/env.sh` and use `check` or `ev 'JavaScript'`;
`bash tools/headless/stop.sh` when done. The sandbox uses a test-only helper
extension (`tools/headless/unsafe-helper@test.local`) that turns on GNOME's
"unsafe mode"; it is never installed in your real session.

## Test safely in a nested session

```bash
sudo apt install mutter-dev-bin      # one time: the devkit viewer
bash tools/nested-session.sh         # opens GNOME Shell in a window
```

The nested shell uses a private D-Bus session and a throwaway settings
database, so nothing it does can affect your real desktop.

> **Use GNOME Terminal (Ctrl + Alt + T), not VS Code's terminal.** VS Code
> installed as a snap changes the environment of its terminal:
> `GDK_BACKEND=x11` stops the devkit window from opening, and
> `GSETTINGS_BACKEND=keyfile` makes **every `gsettings` command typed there
> read/write a private file instead of your real settings**. The script
> cleans these variables itself, but other commands in this README
> (especially Recovery) only work from a normal terminal.

Wayland can't reload GNOME Shell in place, so to pick up code changes, type
`exit` and run the script again.

### Inspecting the history with Looking Glass

Looking Glass is GNOME Shell's built-in JavaScript console. In the nested
window press **Alt + F2**, type `lg`, press Enter, and use the *Evaluator*
tab:

```js
// Put text on the clipboard (as if an app copied it)
St.Clipboard.get_default().set_text(St.ClipboardType.CLIPBOARD, 'hello')

// Show what the extension recorded, newest first
Main.extensionManager.lookup('clipboard-panel@ali-zafar-awan.github.io').stateObj._store.items.map(i => i.text)
```

Press Escape to close Looking Glass. Settings can be changed from the
`[nested]` prompt, for example:

```bash
gsettings --schemadir ~/.local/share/gnome-shell/extensions/clipboard-panel@ali-zafar-awan.github.io/schemas \
  set org.gnome.shell.extensions.clipboard-panel private-mode true
```

## Logs

- Nested session: `tail -f "$XDG_RUNTIME_DIR/clipboard-panel-nested.log"`
- Real session: `journalctl -f -o cat /usr/bin/gnome-shell`

## Recovery

If the extension ever misbehaves in your real session (run these in GNOME
Terminal or a TTY, **not** VS Code's terminal; see the note above):

```bash
# From a terminal, or a TTY (Ctrl+Alt+F3, log in):
gnome-extensions disable clipboard-panel@ali-zafar-awan.github.io

# If GNOME Shell itself won't start, turn off ALL user extensions:
gsettings set org.gnome.shell disable-user-extensions true

# Restore GNOME's original Super+V / Super+M behaviour if it was lost:
gsettings reset org.gnome.shell.keybindings toggle-message-tray
# ...and clear the extension's backup of it, so it doesn't restore an old value:
gsettings --schemadir ~/.local/share/gnome-shell/extensions/clipboard-panel@ali-zafar-awan.github.io/schemas \
  reset org.gnome.shell.extensions.clipboard-panel message-tray-binding-saved
```

Delete a saved history copy by hand (if saving was on): open **Passwords
and Keys** (Seahorse), *Login* keyring, delete "Clipboard Panel history".
Or turn "Save history in the keyring" off in the settings, which deletes it.

While the extension is enabled, GNOME's `toggle-message-tray` is
intentionally missing `<Super>v` (it's ours). It is put back on disable,
which also happens on every screen lock.

Then log out and back in (Ctrl+Alt+F1 or F2 returns to the graphical login).
