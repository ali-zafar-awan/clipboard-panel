# Clipboard Panel

A private clipboard history for GNOME Shell, built into the date/notification
panel. Press **Super + V** (or click the clock) to see what you copied
recently; click an item to copy it again.

> **Status:** Phase 1 of 6 (skeleton). The extension loads and unloads
> cleanly; it does not record anything yet.

- UUID: `clipboard-panel@ali-zafar-awan.github.io`
- Supports: GNOME Shell 50 (ES-module extension format)
- License: GPL-2.0-or-later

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
| `schemas/*.gschema.xml` | Every setting, with types, ranges and defaults |
| `tools/nested-session.sh` | Development helper: safe nested GNOME Shell |

More modules arrive in later phases (monitor, store, UI, keybinding, prefs,
storage).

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

Wayland can't reload GNOME Shell in place, so to pick up code changes, type
`exit` and run the script again.

## Logs

- Nested session: `tail -f "$XDG_RUNTIME_DIR/clipboard-panel-nested.log"`
- Real session: `journalctl -f -o cat /usr/bin/gnome-shell`

## Recovery

If the extension ever misbehaves in your real session:

```bash
# From a terminal, or a TTY (Ctrl+Alt+F3, log in):
gnome-extensions disable clipboard-panel@ali-zafar-awan.github.io

# If GNOME Shell itself won't start, turn off ALL user extensions:
gsettings set org.gnome.shell disable-user-extensions true

# Restore GNOME's original Super+V / Super+M behaviour if it was lost:
gsettings reset org.gnome.shell.keybindings toggle-message-tray
```

Then log out and back in (Ctrl+Alt+F1 or F2 returns to the graphical login).
