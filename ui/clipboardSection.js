// SPDX-License-Identifier: GPL-2.0-or-later
//
// ui/clipboardSection.js — the "Clipboard" column in the date menu (D-1).
//
//   ┌ Clipboard                     [👁] ┐   header: title, private-mode toggle
//   │ Recording paused                   │   (only while private mode is on)
//   │ [🔍 Search clipboard            ]  │   search (FR-13), hidden when empty
//   │ ┌───────────────────────────────┐  │
//   │ │ newest item              📌 ✕ │  │   scrollable list of ClipboardItem
//   │ │ [thumbnail] Image · 4×3 · 1KiB│  │   (images: FR-14)
//   │ └───────────────────────────────┘  │
//   │ [Clear]                            │   controls (like GNOME's "Clear")
//   └────────────────────────────────────┘
//
// Native look (NFR-4): the column reuses GNOME's own style classes from the
// notification list ("message-list", "message-list-placeholder",
// "message-list-controls", "message-list-clear-button"), so colours,
// borders and fonts always follow the current theme (light/dark/high
// contrast). stylesheet.css only adjusts width and spacing.
//
// Keyboard (FR-7): the date menu already moves focus with the arrow keys
// (PanelMenu calls global.focus_manager.navigate_from_event), so Up/Down
// between our focusable rows works without extra code. Enter/Space activate
// a row, Delete/Backspace remove it, Ctrl+P pins it, typing starts a search
// (see clipboardItem.js). In the search box, Down or Enter goes to the
// first result; the ⌫ icon clears it. Escape always closes the menu: GNOME's
// PopupMenuManager catches it before any widget inside the menu sees it,
// and the search is reset whenever the menu closes.
//
// No monkey-patching (CON-6): we only add our own actor to GNOME's
// container in attach(). Destroying the actor removes it again.

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GObject from 'gi://GObject';
import St from 'gi://St';

import {ensureActorVisibleInScrollView} from 'resource:///org/gnome/shell/misc/animationUtils.js';

import {filterItems, ItemKind} from '../historyStore.js';
import {ClipboardItem} from './clipboardItem.js';
import {ThumbnailCache} from './thumbnails.js';

export const ClipboardSection = GObject.registerClass({
    GTypeName: 'ClipboardPanelSection',
}, class ClipboardSection extends St.Widget {
    /**
     * @param {object} params
     * @param {import('../historyStore.js').HistoryStore} params.store
     * @param {Gio.Settings} params.settings
     */
    constructor({store, settings}) {
        super({
            style_class: 'message-list clipboard-panel-column',
            layout_manager: new Clutter.BinLayout(),
            x_expand: false,
            y_expand: true,
        });

        this._store = store;
        this._settings = settings;
        this._dateMenu = null;
        this._menu = null;
        this._menuOpenStateId = 0;
        this._query = '';
        this._thumbnails = new ThumbnailCache();

        this._buildPlaceholder();

        const box = new St.BoxLayout({
            orientation: Clutter.Orientation.VERTICAL,
            x_expand: true,
            y_expand: true,
        });
        this.add_child(box);

        box.add_child(this._buildHeader());
        box.add_child(this._buildSearch());

        this._list = new St.BoxLayout({
            style_class: 'clipboard-panel-list',
            orientation: Clutter.Orientation.VERTICAL,
            x_expand: true,
        });
        this._scrollView = new St.ScrollView({
            style_class: 'clipboard-panel-scroll vfade',
            overlay_scrollbars: true,
            hscrollbar_policy: St.PolicyType.NEVER,
            x_expand: true,
            y_expand: true,
            child: this._list,
        });
        box.add_child(this._scrollView);

        box.add_child(this._buildControls());

        // Two-way binding: toggling the button writes the setting, and
        // changing the setting elsewhere (prefs, gsettings) moves the button.
        this._settings.bind('private-mode', this._privateButton, 'checked',
            Gio.SettingsBindFlags.DEFAULT);
        this._privateButton.connect('notify::checked', () => this._syncPrivateMode());

        this._storeChangedId = this._store.connectChanged(() => this._rebuild());

        this.connect('destroy', () => this._onDestroy());

        this._syncPrivateMode();
        this._rebuild();
    }

    /**
     * Put this column into the date menu, to the right of the calendar.
     *
     * @param {object} dateMenu - Main.panel.statusArea.dateMenu
     * @returns {boolean} false if GNOME's layout isn't what we expect, in
     *   which case nothing was changed
     */
    attach(dateMenu) {
        // PRIVATE FIELD (see docs/ARCHITECTURE.md §4): GNOME doesn't expose
        // the box that holds the date menu's columns, so we find it as the
        // parent of the notification list. Read-only; we only add our actor.
        const calendarArea = dateMenu?._messageList?.get_parent?.();
        if (!(calendarArea instanceof St.BoxLayout))
            return false;

        calendarArea.add_child(this);
        this._dateMenu = dateMenu;
        this._menu = dateMenu.menu;
        // A search is for one look at the menu: start fresh next time.
        this._menuOpenStateId = this._menu.connect('open-state-changed', (_menu, isOpen) => {
            if (!isOpen)
                this._searchEntry.set_text('');
        });
        return true;
    }

    /**
     * Open the date menu with the newest item focused, or close it if it's
     * open (FR-8). Called by the keyboard shortcut. Mirrors GNOME's own
     * Panel.toggleCalendar(), but puts focus in our column instead of on
     * the first focusable widget of the menu.
     */
    toggleMenu() {
        const indicator = this._dateMenu;
        // Same guards as GNOME: the clock may be hidden or insensitive in
        // some session modes, and then its menu must not open.
        if (!indicator?.mapped || !indicator.reactive)
            return;

        this._menu.toggle();
        if (this._menu.isOpen)
            this.focusFirstItem();
    }

    /** Give keyboard focus to the newest item (or the header if empty). */
    focusFirstItem() {
        const first = this._list.get_first_child();
        (first ?? this._privateButton).grab_key_focus();
    }

    /** @returns {string} the current search text (for tests) */
    get query() {
        return this._query;
    }

    // --- Building -----------------------------------------------------------

    _buildPlaceholder() {
        this._placeholder = new St.BoxLayout({
            style_class: 'message-list-placeholder',
            orientation: Clutter.Orientation.VERTICAL,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._placeholder.add_child(new St.Icon({icon_name: 'edit-paste-symbolic'}));
        this._placeholderLabel = new St.Label({x_align: Clutter.ActorAlign.CENTER});
        this._placeholder.add_child(this._placeholderLabel);
        this.add_child(this._placeholder);
    }

    _buildHeader() {
        const header = new St.BoxLayout({style_class: 'clipboard-panel-header'});

        const titles = new St.BoxLayout({
            orientation: Clutter.Orientation.VERTICAL,
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        titles.add_child(new St.Label({
            style_class: 'clipboard-panel-title',
            text: 'Clipboard',
        }));
        this._statusLabel = new St.Label({
            style_class: 'clipboard-panel-status',
            text: 'Recording paused',
        });
        titles.add_child(this._statusLabel);
        header.add_child(titles);

        this._privateButton = new St.Button({
            style_class: 'button clipboard-panel-private-button',
            toggle_mode: true,
            can_focus: true,
            y_align: Clutter.ActorAlign.CENTER,
            accessible_name: 'Private mode',
        });
        header.add_child(this._privateButton);

        return header;
    }

    _buildSearch() {
        this._searchEntry = new St.Entry({
            style_class: 'search-entry clipboard-panel-search',
            hint_text: 'Search clipboard',
            can_focus: true,
            x_expand: true,
            primary_icon: new St.Icon({
                style_class: 'search-entry-icon',
                icon_name: 'edit-find-symbolic',
            }),
            accessible_name: 'Search clipboard history',
        });
        // "Clear" icon at the end of the box, shown only when there's text
        // (like GNOME's own search entries).
        const clearIcon = new St.Icon({
            style_class: 'search-entry-icon',
            icon_name: 'edit-clear-symbolic',
        });
        this._searchEntry.connect('secondary-icon-clicked', () => {
            this._searchEntry.set_text('');
            this._searchEntry.grab_key_focus();
        });

        const text = this._searchEntry.clutter_text;
        text.connect('text-changed', () => {
            this._query = text.get_text();
            this._searchEntry.secondary_icon = this._query ? clearIcon : null;
            this._rebuild();
        });
        text.connect('key-press-event', (_actor, event) => {
            const key = event.get_key_symbol();
            if (key === Clutter.KEY_Down || key === Clutter.KEY_Return || key === Clutter.KEY_KP_Enter) {
                // Down (or Enter) moves to the first result.
                this._list.get_first_child()?.grab_key_focus();
                return Clutter.EVENT_STOP;
            }
            return Clutter.EVENT_PROPAGATE;
        });
        return this._searchEntry;
    }

    // A row received a typed character: continue typing in the search box.
    _typeAhead(character) {
        const text = this._searchEntry.clutter_text;
        this._searchEntry.grab_key_focus();
        text.insert_text(character, text.get_text().length);
        text.set_cursor_position(-1);
    }

    _buildControls() {
        const controls = new St.BoxLayout({style_class: 'message-list-controls'});

        this._clearButton = new St.Button({
            style_class: 'message-list-clear-button button',
            label: 'Clear',
            can_focus: true,
            x_expand: true,
            x_align: Clutter.ActorAlign.START,
            accessible_name: 'Clear clipboard history',
        });
        // "Clear all" keeps pinned items, like Windows' Win+V (FR-5).
        this._clearButton.connect('clicked', () => this._store.clear());
        controls.add_child(this._clearButton);

        return controls;
    }

    // --- Updating -----------------------------------------------------------

    _syncPrivateMode() {
        const isPrivate = this._privateButton.checked;
        this._privateButton.icon_name = isPrivate
            ? 'view-conceal-symbolic'
            : 'view-reveal-symbolic';
        this._statusLabel.visible = isPrivate;
        this._syncPlaceholderLabel();
    }

    _syncPlaceholderLabel() {
        if (this._store?.length > 0)
            this._placeholderLabel.text = 'No matches';
        else if (this._privateButton.checked)
            this._placeholderLabel.text = 'Private mode is on';
        else
            this._placeholderLabel.text = 'No clipboard history';
    }

    // Recreate all rows from the store. At most 200 small actors, so a full
    // rebuild is simpler and safer than patching rows in place.
    _rebuild() {
        // Remember which row had keyboard focus, so deleting with the
        // keyboard leaves focus on the next row instead of losing it.
        const rows = this._list.get_children();
        const focusedIndex = rows.indexOf(global.stage.get_key_focus());

        this._list.destroy_all_children();

        const all = this._store.items;
        // Thumbnails of images that left the history are dropped.
        this._thumbnails.retain(new Set(
            all.filter(item => item.kind === ItemKind.IMAGE).map(item => item.hash)));

        const items = filterItems(all, this._query);
        for (const item of items) {
            const id = item.id; // capture the id, not the (replaceable) item
            const row = new ClipboardItem(item, {
                onActivate: () => this._activate(id),
                onDelete: () => this._store.remove(id),
                onTogglePin: () => this._togglePin(id),
                onTypeAhead: character => this._typeAhead(character),
                thumbnails: this._thumbnails,
            });
            row.connect('key-focus-in',
                () => ensureActorVisibleInScrollView(this._scrollView, row));
            this._list.add_child(row);
        }

        const searching = this._query.trim() !== '';
        this._placeholder.visible = items.length === 0;
        this._syncPlaceholderLabel();
        // The search box only makes sense with something to search; keep it
        // while searching so the text can be corrected.
        this._searchEntry.visible = all.length > 0 || searching;
        // "Clear" removes ALL unpinned items, not just the matches; hide it
        // while searching so that's never ambiguous.
        this._clearButton.visible = all.length > 0 && !searching;
        this._clearButton.reactive = all.some(item => !item.pinned);

        if (focusedIndex >= 0) {
            const next = this._list.get_child_at_index(Math.min(focusedIndex, items.length - 1));
            (next ?? this._privateButton).grab_key_focus();
        }
    }

    _togglePin(id) {
        const item = this._store.getById(id);
        if (item)
            this._store.setPinned(id, !item.pinned);
    }

    // Copy an item back to the clipboard (FR-3) and close the menu, so the
    // user can paste right away. The monitor then sees this copy and the
    // store moves the item to the top (dedupe), like any other copy.
    _activate(id) {
        const item = this._store.getById(id);
        if (!item)
            return;
        const clipboard = St.Clipboard.get_default();
        if (item.kind === ItemKind.IMAGE)
            clipboard.set_content(St.ClipboardType.CLIPBOARD, item.mimeType, item.data);
        else
            clipboard.set_text(St.ClipboardType.CLIPBOARD, item.text);
        this._menu?.close();
    }

    _onDestroy() {
        // Disconnect first: closing the menu below would otherwise clear the
        // search and rebuild the list while we're being torn down.
        if (this._menuOpenStateId)
            this._menu.disconnect(this._menuOpenStateId);
        this._menuOpenStateId = 0;

        // If the user is in our column when the extension is disabled, close
        // the menu rather than leave keyboard focus on a destroyed actor.
        if (this._menu?.isOpen && this.contains(global.stage.get_key_focus()))
            this._menu.close();

        Gio.Settings.unbind(this._privateButton, 'checked');
        this._store.disconnectChanged(this._storeChangedId);
        this._thumbnails.destroy();
        this._thumbnails = null;

        this._store = null;
        this._settings = null;
        this._dateMenu = null;
        this._menu = null;
    }
});
