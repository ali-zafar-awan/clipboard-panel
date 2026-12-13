// SPDX-License-Identifier: GPL-2.0-or-later
//
// TEST-ONLY. Linked into the throwaway sandbox by tools/headless/start.sh.
// GNOME only answers org.gnome.Shell.Eval in "unsafe mode"; this turns it on
// so scripts can run JavaScript in the headless shell. Never install this in
// your real session: unsafe mode lets any app on the bus control the Shell.

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

export default class UnsafeHelper extends Extension {
    enable() {
        global.context.unsafe_mode = true;
    }

    disable() {
        global.context.unsafe_mode = false;
    }
}
