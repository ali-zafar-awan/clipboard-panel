# Changelog

Versions follow [Semantic Versioning](https://semver.org): 0.x while the
extension is new; 1.0.0 once it is stable and on extensions.gnome.org.

## 0.1.0 (2026-12-13)

First public release. GNOME Shell 50.

- Clipboard history as a third column in the date and notification panel.
- Super + V opens it (Super + M still opens notifications); the shortcut
  can be changed or turned off.
- Keyboard: arrows, Enter to copy, Delete to remove, Ctrl + P to pin,
  type to search.
- Pinned items survive Clear and automatic deletion (and locking/log-out
  when saving in the keyring is on).
- Optional PNG images with thumbnails (off by default).
- Privacy: in memory only by default, cleared on lock, sensitive copies
  from password managers ignored, private mode, ignored apps, automatic
  deletion, optional saving in the GNOME Keyring.
