# Clipboard Panel

A private clipboard history for GNOME Shell, built into the date/notification
panel. Press **Super + V** (or click the clock) to see what you copied
recently; click an item to copy it again.

> **Status:** Phase 3 of 6. Click the clock: a "Clipboard" column shows
> your recent copies. Click one (or press Enter) to copy it again. The
> Super + V shortcut arrives in Phase 4.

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
- Saving history (to the GNOME Keyring) is opt-in and off by default.

## Files

| File | Responsibility |
|---|---|
| `metadata.json` | Extension identity and supported GNOME versions |
| `extension.js` | Lifecycle only: build modules in `enable()`, tear down in `disable()` |
| `clipboardMonitor.js` | Watches the clipboard (event-driven), filters, reads text with a size cap |
| `historyStore.js` | In-memory history: dedupe, pin, delete, clear, max size, expiry |
| `mimeTypes.js` | Detects password-manager hints; picks the text format |
| `sanitize.js` | Safe one-line previews; error descriptions without content |
| `ui/clipboardSection.js` | The "Clipboard" column in the date menu |
| `ui/clipboardItem.js` | One row: preview text and delete button |
| `stylesheet.css` | Sizes and spacing only; colours come from the theme |
| `schemas/*.gschema.xml` | Every setting, with types, ranges and defaults |
| `tests/` | Unit tests for the pure modules |
| `tools/nested-session.sh` | Development helper: safe nested GNOME Shell |

More modules arrive in later phases (keybinding, prefs, storage).

## Unit tests

The history, sanitizing and MIME logic have no GNOME dependencies, so they
run in a normal terminal:

```bash
gjs -m tests/run.js
```

One `Gjs-Console-WARNING … history listener failed (TypeError)` line is
expected: a test checks that a broken listener is logged *without* its
message.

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
```

Then log out and back in (Ctrl+Alt+F1 or F2 returns to the graphical login).
