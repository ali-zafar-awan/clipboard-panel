// SPDX-License-Identifier: GPL-2.0-or-later
//
// prefs/generalPage.js — "General" page: shortcut, recording, limits.
//
// GTK/Adw only (runs in the preferences process, see prefs.js).
//
// Concept: Gio.Settings.bind(key, widget, property, flags) keeps a widget
// property and a setting in sync both ways, so a switch or spin button needs
// no code of its own. The shortcut row can't be bound like that (a list of
// strings vs. a label), so it listens for "changed::toggle-shortcut".

import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GObject from 'gi://GObject';
import Gtk from 'gi://Gtk';

import {sameStringList} from '../accelerators.js';
import {ShortcutDialog} from './shortcutDialog.js';

const SHORTCUT_KEY = 'toggle-shortcut';

export const GeneralPage = GObject.registerClass({
    GTypeName: 'ClipboardPanelGeneralPage',
}, class GeneralPage extends Adw.PreferencesPage {
    /** @param {Gio.Settings} settings */
    constructor(settings) {
        super({
            title: 'General',
            icon_name: 'preferences-system-symbolic',
        });
        this._settings = settings;

        this.add(this._buildShortcutGroup());
        this.add(this._buildRecordingGroup());
        this.add(this._buildLimitsGroup());
        this.add(this._buildImagesGroup());

        this._shortcutChangedId = settings.connect(`changed::${SHORTCUT_KEY}`,
            () => this._syncShortcut());
        this.connect('destroy', () => settings.disconnect(this._shortcutChangedId));
        this._syncShortcut();
    }

    _buildShortcutGroup() {
        const group = new Adw.PreferencesGroup({title: 'Keyboard'});

        this._shortcutRow = new Adw.ActionRow({
            title: 'Open clipboard history',
            subtitle: 'Opens the date menu with the newest item selected',
            activatable: true,
        });
        this._shortcutLabel = new Adw.ShortcutLabel({
            disabled_text: 'Disabled',
            valign: Gtk.Align.CENTER,
        });
        this._resetButton = new Gtk.Button({
            icon_name: 'edit-undo-symbolic',
            tooltip_text: 'Reset to Super+V',
            valign: Gtk.Align.CENTER,
            css_classes: ['flat'],
        });
        this._resetButton.connect('clicked', () => this._settings.reset(SHORTCUT_KEY));
        this._shortcutRow.add_suffix(this._shortcutLabel);
        this._shortcutRow.add_suffix(this._resetButton);
        this._shortcutRow.connect('activated', () => {
            const dialog = new ShortcutDialog({
                onChosen: accels => this._setShortcut(accels),
            });
            dialog.present(this);
        });
        group.add(this._shortcutRow);

        return group;
    }

    _buildRecordingGroup() {
        const group = new Adw.PreferencesGroup({
            title: 'Recording',
            description: 'History is kept in memory only and is cleared when the screen locks. ' +
                'Copies that password managers mark as sensitive are never recorded.',
        });

        const privateRow = new Adw.SwitchRow({
            title: 'Private mode',
            subtitle: 'Pause recording. Also available in the clipboard panel.',
        });
        this._settings.bind('private-mode', privateRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        group.add(privateRow);

        return group;
    }

    _buildLimitsGroup() {
        const group = new Adw.PreferencesGroup({title: 'Limits'});

        // The ranges match the schema, so the spin buttons can never write a
        // value GSettings would reject.
        const maxItems = Adw.SpinRow.new_with_range(1, 200, 1);
        maxItems.set({
            title: 'Maximum items',
            subtitle: 'When full, the oldest unpinned item is removed',
        });
        this._settings.bind('max-items', maxItems, 'value', Gio.SettingsBindFlags.DEFAULT);
        group.add(maxItems);

        const maxText = Adw.SpinRow.new_with_range(1, 1024, 10);
        maxText.set({
            title: 'Maximum text size (KiB)',
            subtitle: 'Larger copies are not recorded at all',
        });
        this._settings.bind('max-text-kib', maxText, 'value', Gio.SettingsBindFlags.DEFAULT);
        group.add(maxText);

        return group;
    }

    _buildImagesGroup() {
        const group = new Adw.PreferencesGroup({
            title: 'Images',
            description: 'PNG images only (screenshots, images copied from a browser). ' +
                'Kept in memory, never saved to the keyring. Turning this off also ' +
                'removes the images already recorded.',
        });

        const enabled = new Adw.SwitchRow({title: 'Record images'});
        this._settings.bind('images-enabled', enabled, 'active', Gio.SettingsBindFlags.DEFAULT);
        group.add(enabled);

        const maxImage = Adw.SpinRow.new_with_range(64, 8192, 64); // schema range
        maxImage.set({
            title: 'Maximum image size (KiB)',
            subtitle: 'Larger images are not recorded at all',
        });
        this._settings.bind('max-image-kib', maxImage, 'value', Gio.SettingsBindFlags.DEFAULT);
        this._settings.bind('images-enabled', maxImage, 'sensitive', Gio.SettingsBindFlags.GET);
        group.add(maxImage);

        return group;
    }

    _defaultShortcut() {
        return this._settings.get_default_value(SHORTCUT_KEY).deepUnpack();
    }

    /** @param {string[]} accels - [] disables the shortcut */
    _setShortcut(accels) {
        // Choosing the default again resets the key instead of storing a
        // copy, so the setting stays "unchanged" (and the reset button hides).
        if (sameStringList(accels, this._defaultShortcut()))
            this._settings.reset(SHORTCUT_KEY);
        else
            this._settings.set_strv(SHORTCUT_KEY, accels);
    }

    _syncShortcut() {
        // The key is a list; the editor always writes one accelerator (or none).
        const current = this._settings.get_strv(SHORTCUT_KEY);
        this._shortcutLabel.accelerator = current[0] ?? '';
        // Show "reset" only when it would change something.
        this._resetButton.visible = !sameStringList(current, this._defaultShortcut());
    }
});
