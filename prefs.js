// SPDX-License-Identifier: GPL-2.0-or-later
//
// prefs.js — the preferences window (FR-9, FR-11).
//
// Concept: preferences do NOT run inside GNOME Shell. GNOME starts a
// separate GTK4 program (org.gnome.Shell.Extensions) that loads this file
// and calls fillPreferencesWindow() with an empty Adw.PreferencesWindow.
// That's why this side uses GTK/libadwaita and must never import St, Clutter,
// Meta, Shell or any of our Shell-side modules (CON-8, EGO rule).
//
// The two processes only talk through GSettings: a switch here writes a key,
// and the extension (listening for "changed::<key>") reacts immediately.
// So every control takes effect live, with no "Apply" button.
//
// Settings that later phases wire up (expiry, clear on lock, keyring storage,
// images) get their rows in those phases, so no control here ever does
// nothing.

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {GeneralPage} from './prefs/generalPage.js';
import {PrivacyPage} from './prefs/privacyPage.js';

export default class ClipboardPanelPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();

        // Keep the settings object alive as long as the window: bindings
        // alone don't guarantee it isn't garbage-collected.
        window._settings = settings;

        window.set_default_size(640, 640);
        window.add(new GeneralPage(settings));
        window.add(new PrivacyPage(settings));
    }
}
