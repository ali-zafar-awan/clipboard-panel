// SPDX-License-Identifier: GPL-2.0-or-later
//
// prefs/shortcutDialog.js — "press the new shortcut" dialog (FR-9).
//
//   Press a combination   → saved and closed (if nothing else uses it)
//   Already used by GNOME → warning + "Set Anyway" (or press another)
//   Backspace             → shortcut disabled
//   Escape                → cancelled, nothing changes
//
// GTK/Adw only (runs in the preferences process, see prefs.js).
//
// Concept — "inhibiting system shortcuts": GNOME Shell normally grabs key
// combinations such as Super+V before any app sees them. To let the user
// press them here, the dialog asks the compositor to pass ALL keys to this
// window while it's open (Gdk.Toplevel.inhibit_system_shortcuts). The first
// time, GNOME asks the user to allow that. Released again on close.

import Adw from 'gi://Adw';
import Gdk from 'gi://Gdk';
import Gio from 'gi://Gio';
import GObject from 'gi://GObject';
import Gtk from 'gi://Gtk';

import {findConflicts} from '../accelerators.js';

const DEFAULT_HINT = 'Press Escape to cancel, or Backspace to disable the shortcut.';

// GNOME's shortcut lists that could clash with ours (read-only here).
const SYSTEM_SCHEMAS = [
    'org.gnome.shell.keybindings',
    'org.gnome.desktop.wm.keybindings',
    'org.gnome.mutter.keybindings',
    'org.gnome.mutter.wayland.keybindings',
    'org.gnome.settings-daemon.plugins.media-keys',
];
// Not a conflict: the extension takes our shortcut out of this one itself.
const IGNORED_KEYS = new Set(['org.gnome.shell.keybindings toggle-message-tray']);
const CUSTOM_SCHEMA = 'org.gnome.settings-daemon.plugins.media-keys.custom-keybinding';

/**
 * Every shortcut GNOME (and the user's custom shortcuts) currently use.
 * Missing schemas are skipped, so this works on any distribution.
 *
 * @returns {{label: string, accels: string[]}[]}
 */
function systemBindings() {
    const source = Gio.SettingsSchemaSource.get_default();
    const bindings = [];

    for (const id of SYSTEM_SCHEMAS) {
        const schema = source.lookup(id, true);
        if (!schema)
            continue;
        const settings = new Gio.Settings({settings_schema: schema});
        for (const key of schema.list_keys()) {
            if (IGNORED_KEYS.has(`${id} ${key}`))
                continue;
            const info = schema.get_key(key);
            if (info.get_value_type().dup_string() !== 'as')
                continue; // not a shortcut list
            bindings.push({label: info.get_summary() || key, accels: settings.get_strv(key)});
        }

        // Custom shortcuts from Settings → Keyboard live in separate,
        // "relocatable" settings objects listed by path.
        if (id.endsWith('media-keys') && source.lookup(CUSTOM_SCHEMA, true)) {
            for (const path of settings.get_strv('custom-keybindings')) {
                const custom = new Gio.Settings({schema_id: CUSTOM_SCHEMA, path});
                bindings.push({
                    label: custom.get_string('name') || 'Custom shortcut',
                    accels: [custom.get_string('binding')],
                });
            }
        }
    }
    return bindings;
}

export const ShortcutDialog = GObject.registerClass({
    GTypeName: 'ClipboardPanelShortcutDialog',
}, class ShortcutDialog extends Adw.Dialog {
    /**
     * @param {object} params
     * @param {(accels: string[]) => void} params.onChosen - [] means disabled
     */
    constructor({onChosen}) {
        super({
            title: 'Set Shortcut',
            content_width: 420,
        });
        this._onChosen = onChosen;
        this._pending = null;
        this._inhibitedSurface = null;

        const content = new Gtk.Box({
            orientation: Gtk.Orientation.VERTICAL,
            spacing: 18,
            margin_top: 12,
            margin_bottom: 30,
            margin_start: 30,
            margin_end: 30,
        });
        content.append(new Gtk.Label({
            label: 'Press the new shortcut',
            css_classes: ['title-2'],
            wrap: true,
        }));
        this._preview = new Adw.ShortcutLabel({
            halign: Gtk.Align.CENTER,
            visible: false,
        });
        content.append(this._preview);
        // Status line (conflict / invalid key); hidden until needed.
        this._message = new Gtk.Label({
            justify: Gtk.Justification.CENTER,
            wrap: true,
            visible: false,
        });
        content.append(this._message);
        this._setAnyway = new Gtk.Button({
            label: 'Set Anyway',
            halign: Gtk.Align.CENTER,
            css_classes: ['pill', 'destructive-action'],
            visible: false,
        });
        this._setAnyway.connect('clicked', () => this._choose(this._pending));
        content.append(this._setAnyway);
        // Always visible, so the way out is never hidden by a message.
        content.append(new Gtk.Label({
            label: DEFAULT_HINT,
            css_classes: ['dim-label'],
            justify: Gtk.Justification.CENTER,
            wrap: true,
        }));

        const toolbar = new Adw.ToolbarView({content});
        toolbar.add_top_bar(new Adw.HeaderBar());
        this.set_child(toolbar);

        // The key listener goes on the dialog itself, in the CAPTURE phase:
        // it sees each key before any child widget, and before the dialog's
        // own Escape handling. (libadwaita delivers keys straight to an open
        // dialog, not through the window's controllers, so this is the only
        // place that reliably sees them; verified in the headless tests.)
        const keys = new Gtk.EventControllerKey({
            propagation_phase: Gtk.PropagationPhase.CAPTURE,
        });
        keys.connect('key-pressed', (_c, keyval, keycode, state) =>
            this._onKeyPressed(keyval, state));
        this.add_controller(keys);

        this.connect('map', () => this._inhibitSystemShortcuts());
        this.connect('closed', () => this._restoreSystemShortcuts());
    }

    _onKeyPressed(keyval, state) {
        // Only real modifiers count (not Caps Lock / Num Lock).
        const mask = state & Gtk.accelerator_get_default_mod_mask();
        let key = Gdk.keyval_to_lower(keyval);
        if (key === Gdk.KEY_ISO_Left_Tab)
            key = Gdk.KEY_Tab; // Shift+Tab arrives as ISO_Left_Tab

        if (mask === 0) {
            switch (key) {
            case Gdk.KEY_Escape:
                this.close();
                return Gdk.EVENT_STOP;
            case Gdk.KEY_BackSpace:
                this._choose(null);
                return Gdk.EVENT_STOP;
            case Gdk.KEY_Return:
            case Gdk.KEY_KP_Enter:
                if (this._pending)
                    this._choose(this._pending);
                return Gdk.EVENT_STOP;
            }
        }

        // A modifier on its own (Super being held, …): wait for the real key.
        if (!Gtk.accelerator_valid(key, mask))
            return Gdk.EVENT_STOP;

        // Plain letters (or Shift+letter) would break typing everywhere.
        const hasRealModifier = (mask & ~Gdk.ModifierType.SHIFT_MASK) !== 0;
        const isFunctionKey = key >= Gdk.KEY_F1 && key <= Gdk.KEY_F35;
        if (!hasRealModifier && !isFunctionKey) {
            this._message.css_classes = [];
            this._showMessage('Include Super, Ctrl or Alt in the shortcut.');
            return Gdk.EVENT_STOP;
        }

        const accel = Gtk.accelerator_name(key, mask);
        const conflicts = findConflicts(accel, systemBindings());
        if (conflicts.length === 0) {
            this._choose(accel);
            return Gdk.EVENT_STOP;
        }

        this._pending = accel;
        this._preview.accelerator = accel;
        this._message.css_classes = ['warning'];
        this._preview.visible = true;
        this._setAnyway.visible = true;
        this._showMessage(`Already used by GNOME for “${conflicts.join('”, “')}”. ` +
            'Press another shortcut, or set it anyway.');
        return Gdk.EVENT_STOP;
    }

    _showMessage(text) {
        this._message.label = text;
        this._message.visible = true;
    }

    /** @param {string|null} accel - null disables the shortcut */
    _choose(accel) {
        this._onChosen(accel ? [accel] : []);
        this.close();
    }

    _inhibitSystemShortcuts() {
        // The dialog lives inside the preferences window, so it's that
        // window's surface (a Gdk.Toplevel) that asks the compositor.
        const surface = this.get_root()?.get_surface();
        if (!(surface instanceof Gdk.Toplevel))
            return;
        surface.inhibit_system_shortcuts(null);
        this._inhibitedSurface = surface;
    }

    _restoreSystemShortcuts() {
        this._inhibitedSurface?.restore_system_shortcuts();
        this._inhibitedSurface = null;
    }
});
