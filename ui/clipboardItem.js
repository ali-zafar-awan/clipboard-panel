// SPDX-License-Identifier: GPL-2.0-or-later
//
// ui/clipboardItem.js — one row in the clipboard list.
//
// Modelled on GNOME's own notification rows (js/ui/messageList.js): the
// whole row is a focusable St.Button styled as a ".message" card, with a
// small delete button inside. Like notifications, the delete button is not
// in the keyboard focus chain; keyboard users press Delete/Backspace on the
// focused row instead.
//
// Concept: GObject.registerClass turns a JS class into a real GObject type,
// which is needed to subclass St widgets and override "vfuncs" (virtual
// functions) such as vfunc_key_press_event. We give it an explicit
// GTypeName so it can never clash with another extension's class name.
//
// Security (SEC-10): the label only ever receives toDisplayText() output
// and markup is explicitly off, so copied text can't style or spoof the UI.

import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import Pango from 'gi://Pango';
import St from 'gi://St';

import {toDisplayText} from '../sanitize.js';

// Shown when an item has text but nothing printable (e.g. only zero-width
// characters).
const NO_VISIBLE_TEXT = '(no visible text)';

export const ClipboardItem = GObject.registerClass({
    GTypeName: 'ClipboardPanelItem',
}, class ClipboardItem extends St.Button {
    /**
     * @param {import('../historyStore.js').HistoryItem} item
     * @param {object} callbacks
     * @param {() => void} callbacks.onActivate - click / Enter / Space
     * @param {() => void} callbacks.onDelete - delete button / Delete key
     */
    constructor(item, {onActivate, onDelete}) {
        const preview = toDisplayText(item.text) || NO_VISIBLE_TEXT;

        super({
            style_class: 'message clipboard-panel-item',
            can_focus: true,
            x_expand: true,
            accessible_name: preview,
        });

        this.itemId = item.id;
        this._onDelete = onDelete;

        const box = new St.BoxLayout({
            style_class: 'clipboard-panel-item-box',
            x_expand: true,
        });
        this.set_child(box);

        const label = new St.Label({
            style_class: 'clipboard-panel-item-label',
            text: preview,
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        // Plain text only, one line, "…" if it doesn't fit.
        label.clutter_text.use_markup = false;
        label.clutter_text.single_line_mode = true;
        label.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        box.add_child(label);

        const deleteButton = new St.Button({
            style_class: 'button clipboard-panel-delete-button',
            icon_name: 'window-close-symbolic',
            y_align: Clutter.ActorAlign.CENTER,
            accessible_name: 'Delete from clipboard history',
        });
        deleteButton.connect('clicked', () => this._onDelete?.());
        box.add_child(deleteButton);

        // St.Button emits "clicked" for mouse clicks AND for Enter/Space
        // while focused, so this one handler covers both.
        this.connect('clicked', () => onActivate());

        this.connect('destroy', () => {
            this._onDelete = null;
        });
    }

    vfunc_key_press_event(event) {
        const key = event.get_key_symbol();
        if (key === Clutter.KEY_Delete ||
            key === Clutter.KEY_KP_Delete ||
            key === Clutter.KEY_BackSpace) {
            this._onDelete?.();
            return Clutter.EVENT_STOP;
        }
        return super.vfunc_key_press_event(event);
    }
});
