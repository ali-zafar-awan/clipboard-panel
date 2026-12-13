// SPDX-License-Identifier: GPL-2.0-or-later
//
// extension.js — lifecycle only.
//
// GNOME Shell imports this file and creates ONE instance of the default
// export. It then calls:
//   enable()  — when the extension is turned on (login, unlock, toggled on)
//   disable() — when it is turned off (lock screen, logout, toggled off,
//               uninstall)
//
// Rule we follow everywhere: disable() must undo *everything* enable() did,
// in reverse order, and drop every reference so nothing leaks. enable() and
// disable() can run many times in one session (every lock/unlock cycle).
//
// Because GNOME disables extensions on the lock screen, disable() destroying
// the store is what makes history "wipe on lock" (decision D-2). If saving
// to the keyring is on (off by default), the saved copy is updated first.
//
// This file only builds modules and connects them; the real work happens in
// the modules themselves. See docs/ARCHITECTURE.md §3 for the full order.

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {ClipboardMonitor} from './clipboardMonitor.js';
import {Expiry} from './expiry.js';
import {HistoryStore, ItemKind} from './historyStore.js';
import {ShortcutTakeover} from './keybinding.js';
import {HistoryStorage} from './storage.js';
import {ClipboardSection} from './ui/clipboardSection.js';

export default class ClipboardPanelExtension extends Extension {
    enable() {
        // 1. Settings. getSettings() with no argument uses "settings-schema"
        //    from metadata.json and finds the compiled schema in schemas/.
        this._settings = this.getSettings();

        // 2. In-memory history.
        this._store = new HistoryStore({
            maxItems: this._settings.get_int('max-items'),
        });

        // 3. Keep the store in sync with settings changed in prefs or via
        //    gsettings. "changed::<key>" fires only for that key.
        this._settingsHandlerIds = [
            this._settings.connect('changed::max-items',
                () => this._store.setMaxItems(this._settings.get_int('max-items'))),
            // Turning images off also forgets the images already recorded.
            this._settings.connect('changed::images-enabled', () => {
                if (!this._settings.get_boolean('images-enabled'))
                    this._store.removeKind(ItemKind.IMAGE);
            }),
        ];

        // 4. Expiry (SEC-6): drop unpinned items older than expiry-minutes.
        this._expiry = new Expiry({settings: this._settings, store: this._store});
        this._expiry.enable();

        // 5. Saved history (D-3, off by default). Loads asynchronously; saved
        //    items may be old, so expiry runs again once they're merged.
        this._storage = new HistoryStorage({
            settings: this._settings,
            store: this._store,
            onLoaded: () => this._expiry?.run(),
        });
        this._storage.enable();

        // 6. Clipboard monitor -> store.
        this._monitor = new ClipboardMonitor({
            settings: this._settings,
            onText: text => this._store.addText(text),
            onImage: image => this._store.addImage(image),
        });
        this._monitor.start();

        // 7. UI: the "Clipboard" column in the date menu. If GNOME's layout
        //    ever changes so we can't find where to put it, keep recording
        //    but skip the UI rather than break the Shell.
        this._section = new ClipboardSection({
            store: this._store,
            settings: this._settings,
        });
        if (!this._section.attach(Main.panel.statusArea.dateMenu)) {
            console.warn(`${this.metadata.uuid}: date menu layout not recognised; clipboard column not shown`);
            this._section.destroy();
            this._section = null;
        }

        // 8. Super+V (FR-8, FR-10). Takes our shortcut out of GNOME's
        //    toggle-message-tray (backed up first, crash-safe) and registers
        //    ours. Without our column, fall back to GNOME's own behaviour
        //    (open the date menu) so the shortcut never goes dead.
        this._shortcut = new ShortcutTakeover({
            settings: this._settings,
            onActivate: () => {
                if (this._section)
                    this._section.toggleMenu();
                else
                    Main.panel.toggleCalendar();
            },
        });
        this._shortcut.enable();
    }

    disable() {
        // Reverse order of enable().

        // 8. Shortcut: unregister ours, restore GNOME's toggle-message-tray.
        //    Runs on every lock too, so Super+V is GNOME's again while locked.
        this._shortcut?.destroy();
        this._shortcut = null;

        // 7. UI. destroy() also removes the column from the date menu and
        //    disconnects its store listener and settings binding.
        this._section?.destroy();
        this._section = null;

        // 6. Stop listening first, so nothing new arrives while tearing down.
        this._monitor?.destroy();
        this._monitor = null;

        // 5. Saved history: one last save (pinned only when the screen is
        //    locking and clear-on-lock is on), then stop.
        this._storage?.destroy({locking: Main.sessionMode.isLocked});
        this._storage = null;

        // 4. Expiry timer.
        this._expiry?.destroy();
        this._expiry = null;

        // 3. Settings handlers.
        for (const id of this._settingsHandlerIds ?? [])
            this._settings.disconnect(id);
        this._settingsHandlerIds = null;

        // 2. History: dropping it here is what wipes memory on lock.
        this._store?.destroy();
        this._store = null;

        // 1. Settings.
        this._settings = null;
    }
}
