# Clipboard Panel

Clipboard history for GNOME Shell, in a column of the date and notification
panel. Press **Super + V**, pick something you copied earlier, press
**Enter**, and it is on the clipboard again.

![Clipboard Panel next to the calendar](screenshot.png)

- **Works with:** GNOME Shell 50 (Wayland)
- **Latest version:** see [Releases](../../releases)
- **Licence:** GPL-2.0-or-later

## Features

- Opens with **Super + V** (or click the clock). The newest item is selected.
- Keyboard first: arrows to move, **Enter** to copy, **Delete** to remove,
  **Ctrl + P** to pin, just start typing to **search**.
- **Pin** items you need often: pinned items survive "Clear" and automatic
  deletion. With "Save history" on, they also survive locking the screen
  and logging out.
- **Images** (optional, off by default): PNG images, such as screenshots,
  appear as thumbnails.
- Looks like the rest of GNOME and follows your light/dark style and
  accent colour.

## Privacy

This extension reads the clipboard every time it changes; that is how a
clipboard history works. What it does with it:

- History is kept **in memory only** by default and is **cleared when the
  screen locks**, pinned items included (GNOME turns extensions off while
  the screen is locked). Only if you turn on "Save history" are pinned
  items kept.
- **Nothing is sent anywhere.** No network access, no telemetry.
- Copies that password managers mark as **sensitive are never recorded**.
- **Private mode** (the eye button) pauses recording.
- **Ignored apps:** copies made in apps you choose are never recorded.
- **Automatic deletion** of items older than N minutes (optional).
- **Saving history** across log-outs is optional and **off by default**.
  When on, it is stored in the GNOME Keyring (encrypted with your login
  password), never in a plain file. Turning it off deletes the saved copy.
  The extension never asks you to unlock the keyring.
- Images are never saved, only kept in memory.

## Install

1. Download `clipboard-panel@ali-zafar-awan.github.io.shell-extension.zip`
   from the latest [release](../../releases).
2. In a terminal, in the folder where you downloaded it:
   ```bash
   gnome-extensions install --force clipboard-panel@ali-zafar-awan.github.io.shell-extension.zip
   ```
3. **Log out and log back in** (on Wayland, GNOME Shell only finds new
   extensions when it starts).
4. Enable it:
   ```bash
   gnome-extensions enable clipboard-panel@ali-zafar-awan.github.io
   ```
   (or use the **Extensions** app).
5. Copy something, then press **Super + V**.

### Update

Download the new zip and repeat steps 2 and 3. Your settings are kept.

## Settings

Open them from the **Extensions** app, or:

```bash
gnome-extensions prefs clipboard-panel@ali-zafar-awan.github.io
```

| Setting | Default |
|---|---|
| Shortcut | Super + V (can be changed or turned off) |
| Private mode | Off |
| Ignored apps | None |
| Items kept | 25 (1 to 200) |
| Largest text recorded | 100 KiB per item |
| Record images | Off |
| Largest image recorded | 2048 KiB per image |
| Delete items older than | Never (or 1 minute to 30 days) |
| Save history in the keyring | Off |
| Save only pinned items | On |
| Keep only pinned items when locking (in the saved copy) | On |

## About Super + V and Super + M

GNOME normally uses both **Super + V** and **Super + M** to show the
notification list. While this extension is on, it takes **Super + V** for
the clipboard history; **Super + M** still opens notifications. When the
extension is turned off or removed, GNOME gets Super + V back. If you
change the shortcut in the settings, Super + V goes back to GNOME at once.

## Uninstall

```bash
gnome-extensions uninstall clipboard-panel@ali-zafar-awan.github.io
```

Turn off "Save history" in the settings first if you used it, so the
saved copy is deleted from the keyring. (You can also delete the item
"Clipboard Panel history" in the **Passwords and Keys** app.)

If Super + V ever stays assigned to nothing (for example after a crash
during an update), give it back to GNOME with:

```bash
gsettings reset org.gnome.shell.keybindings toggle-message-tray
```

## Known limitations

- Only text and PNG images are recorded (no files, no rich text).
- Screen locking needs GNOME's own login screen (GDM). On systems with
  another login manager, GNOME cannot lock the screen at all; this is not
  caused by the extension.

## Reporting a problem

Open an [issue](../../issues). Please include your GNOME version
(`gnome-shell --version`) and any lines printed by:

```bash
journalctl -b -o cat /usr/bin/gnome-shell | grep -i clipboard-panel
```

The extension never writes what you copied to the log, so this output is
safe to share.

## Licence

GPL-2.0-or-later. The release zip contains the complete source code of the
extension (GNOME extensions are plain JavaScript); see `LICENSE`.
