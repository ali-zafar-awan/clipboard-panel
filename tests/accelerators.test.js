// SPDX-License-Identifier: GPL-2.0-or-later
//
// Unit tests for accelerators.js (FR-10: free only our shortcut).

import {findConflicts, normalizeAccelerator, sameStringList, withoutAccelerators} from '../accelerators.js';
import {test, assertEqual} from './harness.js';

test('accel: case and alias spellings normalise to the same value', () => {
    const expected = '<super>v';
    assertEqual(normalizeAccelerator('<Super>v'), expected);
    assertEqual(normalizeAccelerator('<super>V'), expected);
    assertEqual(normalizeAccelerator('<Mod4>v'), expected);
    assertEqual(normalizeAccelerator('  <Super>v  '), expected);
});

test('accel: modifier order and Ctrl/Primary aliases do not matter', () => {
    assertEqual(normalizeAccelerator('<Ctrl><Shift>c'), normalizeAccelerator('<Shift><Primary>c'));
    assertEqual(normalizeAccelerator('<Control><Alt>t'), normalizeAccelerator('<Mod1><Ctl>t'));
});

test('accel: different shortcuts stay different', () => {
    const v = normalizeAccelerator('<Super>v');
    assertEqual(v === normalizeAccelerator('<Super>m'), false);
    assertEqual(v === normalizeAccelerator('<Super><Shift>v'), false);
    assertEqual(v === normalizeAccelerator('v'), false);
});

test('accel: unusable input normalises to null', () => {
    assertEqual(normalizeAccelerator(''), null);
    assertEqual(normalizeAccelerator('<Super>'), null);
    assertEqual(normalizeAccelerator(null), null);
    assertEqual(normalizeAccelerator(42), null);
});

test('accel: removes our shortcut from GNOME\'s list, keeps the rest as written', () => {
    assertEqual(withoutAccelerators(['<Super>v', '<Super>m'], ['<Super>v']), ['<Super>m']);
    assertEqual(withoutAccelerators(['<Super>V', '<Super>m'], ['<super>v']), ['<Super>m']);
    assertEqual(withoutAccelerators(['<Mod4>v', '<Super>m'], ['<Super>v']), ['<Super>m']);
});

test('accel: nothing to remove leaves the list unchanged', () => {
    assertEqual(withoutAccelerators(['<Super>v', '<Super>m'], []), ['<Super>v', '<Super>m']);
    assertEqual(withoutAccelerators(['<Super>v', '<Super>m'], ['<Super>c']), ['<Super>v', '<Super>m']);
    assertEqual(withoutAccelerators(['<Super>m'], null), ['<Super>m']);
});

test('accel: several of ours, and an empty GNOME list', () => {
    assertEqual(withoutAccelerators(['<Super>v', '<Super>m', '<Alt>c'], ['<Super>v', '<Alt>c']), ['<Super>m']);
    assertEqual(withoutAccelerators([], ['<Super>v']), []);
});

test('accel: odd entries in GNOME\'s list are kept, non-strings dropped', () => {
    assertEqual(withoutAccelerators(['', '<Super>v', 'disabled'], ['<Super>v']), ['', 'disabled']);
    assertEqual(withoutAccelerators(['<Super>m', 7, null], ['<Super>v']), ['<Super>m']);
    assertEqual(withoutAccelerators(null, ['<Super>v']), []);
});

test('accel: sameStringList compares exactly', () => {
    assertEqual(sameStringList(['<Super>v', '<Super>m'], ['<Super>v', '<Super>m']), true);
    assertEqual(sameStringList(['<Super>m', '<Super>v'], ['<Super>v', '<Super>m']), false);
    assertEqual(sameStringList(['<Super>v'], ['<super>v']), false);
    assertEqual(sameStringList([], []), true);
    assertEqual(sameStringList(null, []), false);
});

const SYSTEM = [
    {label: 'Switch applications', accels: ['<Super>Tab', '<Alt>Tab']},
    {label: 'Lock screen', accels: ['<Super>l']},
    {label: 'Show the notification list', accels: ['<Super>v', '<Super>m']},
    {label: 'Lock screen', accels: ['<Mod4>L']}, // same label twice
    {label: 'Empty', accels: []},
];

test('accel: findConflicts finds a binding however it is spelled', () => {
    assertEqual(findConflicts('<Super>Tab', SYSTEM), ['Switch applications']);
    assertEqual(findConflicts('<super>TAB', SYSTEM), ['Switch applications']);
    assertEqual(findConflicts('<Super>l', SYSTEM), ['Lock screen']); // de-duplicated
});

test('accel: findConflicts returns nothing for a free shortcut', () => {
    assertEqual(findConflicts('<Super><Shift>v', SYSTEM), []);
    assertEqual(findConflicts('<Super>v', []), []);
});

test('accel: findConflicts tolerates bad input', () => {
    assertEqual(findConflicts('', SYSTEM), []);
    assertEqual(findConflicts(null, SYSTEM), []);
    assertEqual(findConflicts('<Super>l', null), []);
    assertEqual(findConflicts('<Super>l', [null, {label: 5, accels: ['<Super>l']}, {label: 'x'}]), []);
});
