// SPDX-License-Identifier: GPL-2.0-or-later
//
// prefs/privacyPage.js — "Privacy" page: ignored applications (SEC-4).
//
// GTK/Adw only (runs in the preferences process, see prefs.js).
//
// The "ignored-apps" key holds desktop file IDs such as
// "org.keepassxc.KeePassXC.desktop". The extension checks the focused app's
// ID at copy time (see clipboardMonitor.js), so changes apply immediately.
//
// App names come from other programs' .desktop files: they are shown as
// plain text (use_markup: false), never as markup.

import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GObject from 'gi://GObject';
import Gtk from 'gi://Gtk';

import {AppChooserDialog, appIcon} from './appChooserDialog.js';

const IGNORED_KEY = 'ignored-apps';

export const PrivacyPage = GObject.registerClass({
    GTypeName: 'ClipboardPanelPrivacyPage',
}, class PrivacyPage extends Adw.PreferencesPage {
    /** @param {Gio.Settings} settings */
    constructor(settings) {
        super({
            title: 'Privacy',
            icon_name: 'security-high-symbolic',
        });
        this._settings = settings;
        this._rows = [];

        const addButton = new Gtk.Button({
            child: new Adw.ButtonContent({icon_name: 'list-add-symbolic', label: 'Add…'}),
            valign: Gtk.Align.CENTER,
            css_classes: ['flat'],
            tooltip_text: 'Add an application',
        });
        addButton.connect('clicked', () => this._openChooser());

        this._group = new Adw.PreferencesGroup({
            title: 'Ignored Applications',
            description: 'Nothing is recorded while one of these applications is focused. ' +
                'Password managers that mark copies as sensitive (such as KeePassXC) ' +
                'are skipped automatically.',
            header_suffix: addButton,
        });
        this.add(this._group);

        this._emptyRow = new Adw.ActionRow({
            title: 'No ignored applications',
            css_classes: ['dim-label'],
        });

        this._changedId = settings.connect(`changed::${IGNORED_KEY}`, () => this._rebuild());
        this.connect('destroy', () => settings.disconnect(this._changedId));
        this._rebuild();
    }

    _rebuild() {
        for (const row of this._rows)
            this._group.remove(row);
        this._rows = [];

        const ids = this._settings.get_strv(IGNORED_KEY);
        const apps = new Map(Gio.AppInfo.get_all().map(app => [app.get_id(), app]));

        for (const id of ids)
            this._addRow(this._buildAppRow(id, apps.get(id) ?? null));
        if (ids.length === 0)
            this._addRow(this._emptyRow);
    }

    _addRow(row) {
        this._group.add(row);
        this._rows.push(row);
    }

    /**
     * @param {string} id - desktop file ID
     * @param {Gio.AppInfo|null} app - null if not installed (any more)
     */
    _buildAppRow(id, app) {
        const row = new Adw.ActionRow({
            title: app?.get_display_name() ?? id,
            subtitle: app ? id : 'Not installed',
            use_markup: false,
        });
        row.add_prefix(appIcon(app));

        const remove = new Gtk.Button({
            icon_name: 'user-trash-symbolic',
            tooltip_text: 'Remove',
            valign: Gtk.Align.CENTER,
            css_classes: ['flat'],
        });
        remove.connect('clicked', () => {
            const kept = this._settings.get_strv(IGNORED_KEY).filter(x => x !== id);
            this._settings.set_strv(IGNORED_KEY, kept);
        });
        row.add_suffix(remove);
        return row;
    }

    _openChooser() {
        const current = this._settings.get_strv(IGNORED_KEY);
        const dialog = new AppChooserDialog({
            exclude: current,
            onChosen: id => {
                const latest = this._settings.get_strv(IGNORED_KEY);
                if (!latest.includes(id))
                    this._settings.set_strv(IGNORED_KEY, [...latest, id]);
            },
        });
        dialog.present(this);
    }
});
