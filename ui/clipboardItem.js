// SPDX-License-Identifier: GPL-2.0-or-later
//
// ui/clipboardItem.js — one row in the clipboard list.
//
// Modelled on GNOME's own notification rows (js/ui/messageList.js): the
// whole row is a focusable St.Button styled as a ".message" card, with
// small pin and delete buttons inside. Like notifications, those buttons
// are not in the keyboard focus chain; keyboard users press keys on the
// focused row instead:
//   Enter / Space        copy it again (St.Button "clicked")
//   Delete / Backspace   remove it
//   Ctrl + P             pin / unpin it (FR-12)
//   any letter, digit…   start searching (focus moves to the search box)
//
// Concept: GObject.registerClass turns a JS class into a real GObject type,
// which is needed to subclass St widgets and override "vfuncs" (virtual
// functions) such as vfunc_key_press_event. We give it an explicit
// GTypeName so it can never clash with another extension's class name.
//
// Security (SEC-10): text rows only ever show toDisplayText() output with
// markup off, so copied text can't style or spoof the UI. Image rows show
// a thumbnail and a label we build from numbers (imageLabel()).

import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import Pango from 'gi://Pango';
import St from 'gi://St';

import {ItemKind} from '../historyStore.js';
import {imageLabel} from '../images.js';
import {toDisplayText} from '../sanitize.js';

// Shown when an item has text but nothing printable (e.g. only zero-width
// characters).
const NO_VISIBLE_TEXT = '(no visible text)';

// Modifiers that make a key press a shortcut rather than typing.
const SHORTCUT_MODIFIERS = Clutter.ModifierType.CONTROL_MASK |
    Clutter.ModifierType.MOD1_MASK | Clutter.ModifierType.SUPER_MASK;

export const ClipboardItem = GObject.registerClass({
    GTypeName: 'ClipboardPanelItem',
}, class ClipboardItem extends St.Button {
    /**
     * @param {import('../historyStore.js').HistoryItem} item
     * @param {object} params
     * @param {() => void} params.onActivate - click / Enter / Space
     * @param {() => void} params.onDelete - delete button / Delete key
     * @param {() => void} params.onTogglePin - pin button / Ctrl+P
     * @param {(text: string) => void} params.onTypeAhead - a character was typed
     * @param {import('./thumbnails.js').ThumbnailCache} params.thumbnails
     */
    constructor(item, {onActivate, onDelete, onTogglePin, onTypeAhead, thumbnails}) {
        const isImage = item.kind === ItemKind.IMAGE;
        const description = isImage
            ? imageLabel(item)
            : toDisplayText(item.text) || NO_VISIBLE_TEXT;

        super({
            style_class: 'message clipboard-panel-item',
            can_focus: true,
            x_expand: true,
            accessible_name: item.pinned ? `Pinned: ${description}` : description,
        });

        this.itemId = item.id;
        this._onDelete = onDelete;
        this._onTogglePin = onTogglePin;
        this._onTypeAhead = onTypeAhead;
        this._destroyed = false;

        const box = new St.BoxLayout({
            style_class: 'clipboard-panel-item-box',
            x_expand: true,
        });
        this.set_child(box);

        const content = new St.BoxLayout({
            orientation: Clutter.Orientation.VERTICAL,
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        box.add_child(content);

        if (isImage)
            content.add_child(this._buildThumbnail(item, thumbnails));

        const label = new St.Label({
            style_class: isImage
                ? 'clipboard-panel-item-label clipboard-panel-image-label'
                : 'clipboard-panel-item-label',
            text: description,
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        // Plain text only, one line, "…" if it doesn't fit.
        label.clutter_text.use_markup = false;
        label.clutter_text.single_line_mode = true;
        label.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        content.add_child(label);

        const pinButton = new St.Button({
            style_class: 'button clipboard-panel-pin-button',
            icon_name: 'view-pin-symbolic',
            toggle_mode: true,
            checked: item.pinned,
            y_align: Clutter.ActorAlign.CENTER,
            accessible_name: item.pinned ? 'Unpin' : 'Pin',
        });
        // toggle_mode flips "checked" itself; the store is the source of
        // truth, and the list is rebuilt from it right after.
        pinButton.connect('clicked', () => this._onTogglePin?.());
        box.add_child(pinButton);

        const deleteButton = new St.Button({
            style_class: 'button clipboard-panel-delete-button',
            icon_name: 'window-close-symbolic',
            y_align: Clutter.ActorAlign.CENTER,
            accessible_name: 'Delete from clipboard history',
        });
        deleteButton.connect('clicked', () => this._onDelete?.());
        box.add_child(deleteButton);

        if (item.pinned)
            this.add_style_class_name('clipboard-panel-item-pinned');

        // St.Button emits "clicked" for mouse clicks AND for Enter/Space
        // while focused, so this one handler covers both.
        this.connect('clicked', () => onActivate());

        this.connect('destroy', () => {
            this._destroyed = true;
            this._onDelete = null;
            this._onTogglePin = null;
            this._onTypeAhead = null;
        });
    }

    _buildThumbnail(item, thumbnails) {
        // Shown at once with a generic icon; the preview replaces it when the
        // (asynchronous) decode is done.
        const frame = new St.Bin({
            style_class: 'clipboard-panel-thumbnail',
            x_align: Clutter.ActorAlign.START,
            child: new St.Icon({icon_name: 'image-x-generic-symbolic', icon_size: 32}),
        });
        thumbnails.get(item, ({width, height, content}) => {
            // The row may have been destroyed (list rebuilt) meanwhile.
            if (this._destroyed)
                return;
            frame.child = new St.Widget({content, width, height});
        });
        return frame;
    }

    vfunc_key_press_event(event) {
        const key = event.get_key_symbol();
        const state = event.get_state();

        if (key === Clutter.KEY_Delete ||
            key === Clutter.KEY_KP_Delete ||
            key === Clutter.KEY_BackSpace) {
            this._onDelete?.();
            return Clutter.EVENT_STOP;
        }

        if ((state & Clutter.ModifierType.CONTROL_MASK) &&
            (key === Clutter.KEY_p || key === Clutter.KEY_P)) {
            this._onTogglePin?.();
            return Clutter.EVENT_STOP;
        }

        // Type to search: a printable character without Ctrl/Alt/Super.
        // Space is left alone: it activates the row, like on any button.
        const unicode = event.get_key_unicode();
        if (unicode && !(state & SHORTCUT_MODIFIERS) &&
            /^[^\p{C}\s]$/u.test(unicode)) {
            this._onTypeAhead?.(unicode);
            return Clutter.EVENT_STOP;
        }

        return super.vfunc_key_press_event(event);
    }
});
