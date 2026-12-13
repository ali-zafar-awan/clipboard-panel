// SPDX-License-Identifier: GPL-2.0-or-later
//
// prefs/appChooserDialog.js — searchable list of installed applications.
//
// GTK/Adw only (runs in the preferences process, see prefs.js).
// GTK's own Gtk.AppChooserDialog is deprecated in GTK 4.22, so this is a
// small replacement: a search entry and a list, click (or Enter) to choose.
//
// App names come from other programs' .desktop files: shown as plain text
// (use_markup: false), never as markup.

import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GObject from 'gi://GObject';
import Gtk from 'gi://Gtk';

/**
 * A 32 px icon for an app, or a generic one if it has none / isn't installed.
 *
 * @param {Gio.AppInfo|null} app
 * @returns {Gtk.Image}
 */
export function appIcon(app) {
    const gicon = app?.get_icon() ?? null;
    return gicon
        ? new Gtk.Image({gicon, pixel_size: 32})
        : new Gtk.Image({icon_name: 'application-x-executable-symbolic', pixel_size: 32});
}

export const AppChooserDialog = GObject.registerClass({
    GTypeName: 'ClipboardPanelAppChooserDialog',
}, class AppChooserDialog extends Adw.Dialog {
    /**
     * @param {object} params
     * @param {string[]} params.exclude - desktop IDs already in the list
     * @param {(id: string) => void} params.onChosen
     */
    constructor({exclude, onChosen}) {
        super({
            title: 'Add Application',
            content_width: 380,
            content_height: 560,
        });
        this._onChosen = onChosen;
        this._query = '';

        this._search = new Gtk.SearchEntry({
            placeholder_text: 'Search applications',
            hexpand: true,
        });
        const searchBox = new Gtk.Box({
            margin_top: 6,
            margin_bottom: 6,
            margin_start: 12,
            margin_end: 12,
        });
        searchBox.append(this._search);

        this._list = new Gtk.ListBox({
            selection_mode: Gtk.SelectionMode.NONE,
            css_classes: ['boxed-list'],
            margin_top: 6,
            margin_bottom: 12,
            margin_start: 12,
            margin_end: 12,
            valign: Gtk.Align.START,
        });
        this._list.set_placeholder(new Gtk.Label({
            label: 'No applications found',
            css_classes: ['dim-label'],
            margin_top: 24,
            margin_bottom: 24,
        }));

        const apps = Gio.AppInfo.get_all()
            .filter(app => app.should_show() && app.get_id() && !exclude.includes(app.get_id()))
            .sort((a, b) => a.get_display_name().localeCompare(b.get_display_name()));
        for (const app of apps)
            this._list.append(this._buildRow(app));

        this._list.set_filter_func(row => row._searchText.includes(this._query));
        this._list.connect('row-activated', (_list, row) => this._choose(row._appId));
        this._search.connect('search-changed', () => {
            this._query = this._search.text.trim().toLowerCase();
            this._list.invalidate_filter();
        });
        // Enter in the search field picks the first match.
        this._search.connect('activate', () => {
            const first = this._firstVisibleRow();
            if (first)
                this._choose(first._appId);
        });

        const toolbar = new Adw.ToolbarView({
            content: new Gtk.ScrolledWindow({
                hscrollbar_policy: Gtk.PolicyType.NEVER,
                vexpand: true,
                child: this._list,
            }),
        });
        toolbar.add_top_bar(new Adw.HeaderBar());
        toolbar.add_top_bar(searchBox);
        this.set_child(toolbar);
        this.set_focus(this._search);
    }

    /** @param {Gio.AppInfo} app */
    _buildRow(app) {
        const row = new Adw.ActionRow({
            title: app.get_display_name(),
            subtitle: app.get_id(),
            use_markup: false,
            activatable: true,
        });
        row.add_prefix(appIcon(app));
        row._appId = app.get_id();
        row._searchText = `${app.get_display_name()} ${app.get_id()}`.toLowerCase();
        return row;
    }

    _firstVisibleRow() {
        for (let row = this._list.get_first_child(); row; row = row.get_next_sibling()) {
            if (row instanceof Gtk.ListBoxRow && row.get_child_visible())
                return row;
        }
        return null;
    }

    _choose(id) {
        this._onChosen(id);
        this.close();
    }
});
