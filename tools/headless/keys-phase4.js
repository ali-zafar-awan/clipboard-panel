// SPDX-License-Identifier: GPL-2.0-or-later
//
// Evaluated INSIDE the headless shell by test-phase4.sh (org.gnome.Shell.Eval).
// In scope there: Main, GLib, Gio, Shell (shellDBus.js imports) and SHOTS.
// Returns {checkName: boolean}; every value must be true.
// Uses only test strings (alpha, beta, …), never real clipboard content.

(async () => {
    const Clutter = imports.gi.Clutter;
    const St = imports.gi.St;
    const UUID = 'clipboard-panel@ali-zafar-awan.github.io';

    const wait = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
        resolve();
        return GLib.SOURCE_REMOVE;
    }));
    // A virtual keyboard in THIS (headless) compositor: key presses go through
    // Mutter's real keybinding handling, and never reach the real desktop.
    const kb = Clutter.get_default_backend().get_default_seat()
        .create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
    const press = async (...keys) => {
        for (const k of keys)
            kb.notify_keyval(GLib.get_monotonic_time(), k, Clutter.KeyState.PRESSED);
        for (const k of [...keys].reverse())
            kb.notify_keyval(GLib.get_monotonic_time(), k, Clutter.KeyState.RELEASED);
        await wait(400);
    };
    const copy = async text => {
        St.Clipboard.get_default().set_text(St.ClipboardType.CLIPBOARD, text);
        await wait(400);
    };
    const shoot = async name => {
        const file = Gio.File.new_for_path(`${SHOTS}/${name}.png`);
        const stream = file.replace(null, false, Gio.FileCreateFlags.NONE, null);
        await new Shell.Screenshot().screenshot(false, stream);
        stream.close(null);
    };

    const ext = Main.extensionManager.lookup(UUID).stateObj;
    const sec = ext._section;
    const menu = Main.panel.statusArea.dateMenu.menu;
    const focused = () => global.stage.get_key_focus();
    const rowIndex = () => sec._list.get_children().indexOf(focused());
    const texts = () => ext._store.items.map(i => i.text).join(',');
    const r = {};

    ext._store.clear({keepPinned: false});
    for (const s of ['alpha', 'beta', 'gamma'])
        await copy(s);
    r.history_recorded_newest_first = texts() === 'gamma,beta,alpha';

    // FR-8: Super+V opens with the newest row focused.
    await press(Clutter.KEY_Super_L, Clutter.KEY_v);
    r.E_superV_opens_menu = menu.isOpen;
    r.E_newest_row_focused = rowIndex() === 0;
    await shoot('phase4-menu-open');

    // FR-7 + FR-3: Down, Enter copies 'beta', closes, moves it to the top.
    await press(Clutter.KEY_Down);
    r.E_down_moves_to_row_1 = rowIndex() === 1;
    await press(Clutter.KEY_Return);
    r.E_enter_closes_menu = !menu.isOpen;
    await wait(400);
    r.E_enter_copied_and_moved_to_top = texts() === 'beta,gamma,alpha';

    // FR-8: pressing again closes.
    await press(Clutter.KEY_Super_L, Clutter.KEY_v);
    await press(Clutter.KEY_Super_L, Clutter.KEY_v);
    r.E_superV_again_closes = !menu.isOpen;

    // FR-10: Super+M is still GNOME's (opens the menu, focus not in our list).
    await press(Clutter.KEY_Super_L, Clutter.KEY_m);
    r.M_superM_still_opens = menu.isOpen;
    r.M_superM_is_gnomes_not_ours = !sec._list.contains(focused());
    await press(Clutter.KEY_Escape);
    r.M_escape_closes = !menu.isOpen;

    // Changed shortcut works; Super+V falls back to GNOME.
    ext._settings.set_strv('toggle-shortcut', ['<Super><Shift>v']);
    await wait(500);
    await press(Clutter.KEY_Super_L, Clutter.KEY_Shift_L, Clutter.KEY_v);
    r.D_new_shortcut_opens_with_focus = menu.isOpen && rowIndex() === 0;
    await press(Clutter.KEY_Super_L, Clutter.KEY_Shift_L, Clutter.KEY_v);
    r.D_new_shortcut_closes = !menu.isOpen;
    await press(Clutter.KEY_Super_L, Clutter.KEY_v);
    r.D_superV_back_to_gnome = menu.isOpen && !sec._list.contains(focused());
    await press(Clutter.KEY_Escape);
    ext._settings.reset('toggle-shortcut');
    await wait(500);

    // Empty history: focus goes to the private-mode button.
    ext._store.clear({keepPinned: false});
    await press(Clutter.KEY_Super_L, Clutter.KEY_v);
    r.F_empty_opens = menu.isOpen;
    r.F_empty_focuses_private_button = focused() === sec._privateButton;
    await shoot('phase4-menu-empty');
    await press(Clutter.KEY_Escape);
    r.F_escape_closes = !menu.isOpen;

    // Phase 3 deferred item: disable while the menu is open.
    await copy('delta');
    await press(Clutter.KEY_Super_L, Clutter.KEY_v);
    const area = Main.panel.statusArea.dateMenu._messageList.get_parent();
    const columnsBefore = area.get_n_children();
    await Main.extensionManager.disableExtension(UUID);
    await wait(500);
    r.H_disable_while_open_closes_menu = !menu.isOpen;
    r.H_column_removed = area.get_n_children() === columnsBefore - 1;
    r.H_no_modal_grab_left = Main.modalCount === 0;
    await press(Clutter.KEY_Super_L, Clutter.KEY_v);
    r.H_superV_is_gnomes_after_disable = menu.isOpen;
    await press(Clutter.KEY_Escape);
    await Main.extensionManager.enableExtension(UUID);
    await wait(500);

    return r;
})()
