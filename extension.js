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
// Phase 1: this only proves the extension loads and unloads cleanly.
// Later phases construct the modules here and destroy them in disable().

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

export default class ClipboardPanelExtension extends Extension {
    enable() {
        // getSettings() with no argument uses "settings-schema" from
        // metadata.json and finds the compiled schema in our schemas/ folder.
        this._settings = this.getSettings();

        // Lifecycle messages only — never clipboard content. These two lines
        // are for Phase 1 testing and will be removed before release.
        console.log(`${this.metadata.uuid}: enabled`);
    }

    disable() {
        // Drop the reference so the settings object can be garbage-collected.
        this._settings = null;

        console.log(`${this.metadata.uuid}: disabled`);
    }
}
