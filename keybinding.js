// SPDX-License-Identifier: GPL-2.0-or-later
//
// keybinding.js — Super+V opens the clipboard history (FR-8, FR-9, FR-10).
//
// Concept: GNOME already uses Super+V. Its "toggle-message-tray" shortcut
// (schema org.gnome.shell.keybindings) is ['<Super>v', '<Super>m'] by
// default and opens the same date menu. Two bindings can't share one key
// combination, so while we're enabled we take our shortcut OUT of GNOME's
// list (Super+M keeps working) and register our own binding. On disable we
// put GNOME's value back exactly.
//
// Crash safety (DESIGN §2.4, DD-5): changing another schema's setting is a
// persistent change. If the Shell crashed while we were enabled and we only
// remembered the original in memory, Super+V would be lost from GNOME's
// list for good. So BEFORE changing anything we back up the original into
// our own schema and set a flag:
//
//   saved-message-tray-binding  = GNOME's original value
//   message-tray-binding-saved  = true      (written after the backup)
//
// While the flag is true the backup is the truth; the next enable() reuses
// it instead of backing up the already-modified value. disable() restores
// it and only then clears the flag. dconf applies writes in order, so a
// crash at any point leaves a restorable state.
//
// Manual recovery if all else fails:
//   gsettings reset org.gnome.shell.keybindings toggle-message-tray

import Gio from 'gi://Gio';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {sameStringList, withoutAccelerators} from './accelerators.js';

const SHELL_KEYBINDINGS_SCHEMA = 'org.gnome.shell.keybindings';
const TRAY_KEY = 'toggle-message-tray';   // GNOME's key (not ours)
const OUR_KEY = 'toggle-shortcut';        // our key, also our binding name
const SAVED_KEY = 'saved-message-tray-binding';
const FLAG_KEY = 'message-tray-binding-saved';

export class ShortcutTakeover {
    /**
     * Nothing happens until enable() (EGO rule: no side effects in
     * constructors that run outside enable()).
     *
     * @param {object} params
     * @param {Gio.Settings} params.settings - our extension's settings
     * @param {() => void} params.onActivate - called when the shortcut is pressed
     */
    constructor({settings, onActivate}) {
        this._settings = settings;
        this._onActivate = onActivate;
        this._shellSettings = null;
        this._changedId = 0;
        this._registered = false;
    }

    enable() {
        this._shellSettings = new Gio.Settings({schema_id: SHELL_KEYBINDINGS_SCHEMA});

        this._backupOriginal();
        this._freeOurAccelerators();
        this._register();

        // The user changed our shortcut (prefs or gsettings): give the old
        // one back to GNOME, take the new one, and re-register.
        this._changedId = this._settings.connect(`changed::${OUR_KEY}`, () => {
            this._unregister();
            this._freeOurAccelerators();
            this._register();
        });
    }

    destroy() {
        if (this._changedId) {
            this._settings.disconnect(this._changedId);
            this._changedId = 0;
        }

        // Remove ours first, so for a moment neither binding owns Super+V
        // rather than both.
        this._unregister();
        if (this._shellSettings)
            this._restoreOriginal();

        this._shellSettings = null;
        this._settings = null;
        this._onActivate = null;
    }

    // --- GNOME's toggle-message-tray -----------------------------------------

    /** Save GNOME's value, unless a backup from an earlier run still exists. */
    _backupOriginal() {
        if (this._settings.get_boolean(FLAG_KEY))
            return; // crashed last time: the backup holds the true original

        this._settings.set_strv(SAVED_KEY, this._shellSettings.get_strv(TRAY_KEY));
        this._settings.set_boolean(FLAG_KEY, true); // only after the backup
    }

    /** GNOME's list = original minus our accelerators (FR-10). */
    _freeOurAccelerators() {
        const original = this._settings.get_strv(SAVED_KEY);
        const ours = this._settings.get_strv(OUR_KEY);
        const wanted = withoutAccelerators(original, ours);

        // Avoid a needless dconf write (and a re-grab by Mutter).
        if (!sameStringList(wanted, this._shellSettings.get_strv(TRAY_KEY)))
            this._shellSettings.set_strv(TRAY_KEY, wanted);
    }

    /** Put GNOME's value back exactly, then forget the backup. */
    _restoreOriginal() {
        if (!this._settings.get_boolean(FLAG_KEY))
            return; // nothing was taken over

        const original = this._settings.get_strv(SAVED_KEY);
        const gnomeDefault = this._shellSettings.get_default_value(TRAY_KEY)?.deepUnpack();

        // If the original was GNOME's default, reset() instead of writing
        // the same list. Then the key follows the default again, so a future
        // GNOME/Ubuntu update that changes the default still applies.
        if (sameStringList(original, gnomeDefault))
            this._shellSettings.reset(TRAY_KEY);
        else
            this._shellSettings.set_strv(TRAY_KEY, original);

        // Clear the flag only after the restore (crash safety).
        this._settings.set_boolean(FLAG_KEY, false);
        this._settings.reset(SAVED_KEY);
    }

    // --- Our binding -------------------------------------------------------

    _register() {
        // Mutter reads the accelerators from our settings key itself, and
        // follows later changes to it.
        const action = Main.wm.addKeybinding(
            OUR_KEY,
            this._settings,
            Meta.KeyBindingFlags.IGNORE_AUTOREPEAT, // holding the keys = one press
            // Same modes as GNOME's toggle-message-tray. POPUP lets the
            // shortcut work while a menu is open, so pressing it again
            // closes the date menu (FR-8).
            Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW | Shell.ActionMode.POPUP,
            () => this._onActivate?.());

        this._registered = action !== Meta.KeyBindingAction.NONE;
        if (!this._registered)
            console.warn('clipboard-panel: could not register the keyboard shortcut');
    }

    _unregister() {
        if (!this._registered)
            return;
        Main.wm.removeKeybinding(OUR_KEY);
        this._registered = false;
    }
}
