// SPDX-License-Identifier: GPL-2.0-or-later
//
// accelerators.js — compare keyboard shortcut strings ("accelerators").
//
// Concept: GNOME stores shortcuts as strings like "<Super>v" or
// "<Primary><Shift>c". The same shortcut can be written several ways:
//   "<Super>v" == "<super>V" == "<Mod4>v"
//   "<Ctrl><Shift>c" == "<Shift><Primary>c"
// When we take Super+V away from GNOME's toggle-message-tray list (FR-10),
// we must recognise our shortcut however it is spelled there, or GNOME and
// we would both grab the same keys.
//
// Pure JavaScript, no GNOME imports, so it is unit-tested with plain gjs
// (tests/accelerators.test.js).

// Modifier spellings GTK/Mutter accept, mapped to one canonical name.
const MODIFIER_ALIASES = Object.freeze({
    ctrl: 'control',
    ctl: 'control',
    control: 'control',
    primary: 'control',
    shift: 'shift',
    shft: 'shift',
    alt: 'alt',
    mod1: 'alt',
    super: 'super',
    mod4: 'super',
});

/**
 * Canonical form of an accelerator, for comparison only (never shown or
 * stored). Modifiers are lower-cased, de-aliased, de-duplicated and sorted;
 * the key name is lower-cased.
 *
 * @param {unknown} accel - e.g. "<Super>v"
 * @returns {string|null} null if it isn't a usable accelerator string
 */
export function normalizeAccelerator(accel) {
    if (typeof accel !== 'string')
        return null;

    const modifiers = new Set();
    const key = accel.trim().replace(/<([^<>]+)>/g, (_match, name) => {
        const lower = name.trim().toLowerCase();
        modifiers.add(MODIFIER_ALIASES[lower] ?? lower);
        return '';
    }).trim().toLowerCase();

    if (key === '')
        return null; // modifiers only, or empty: not a real shortcut

    const mods = [...modifiers].sort().map(m => `<${m}>`).join('');
    return `${mods}${key}`;
}

/**
 * Return `list` without any entry that means the same shortcut as one in
 * `remove`. Entries are returned exactly as written (not normalised), so
 * GNOME's own spelling is preserved. Order is kept.
 *
 * @param {unknown} list - e.g. GNOME's toggle-message-tray value
 * @param {unknown} remove - e.g. our toggle-shortcut value
 * @returns {string[]}
 */
export function withoutAccelerators(list, remove) {
    if (!Array.isArray(list))
        return [];

    const removeSet = new Set(
        (Array.isArray(remove) ? remove : [])
            .map(normalizeAccelerator)
            .filter(a => a !== null));

    return list.filter(accel => {
        if (typeof accel !== 'string')
            return false;
        const normal = normalizeAccelerator(accel);
        return normal === null || !removeSet.has(normal);
    });
}

/**
 * True if both lists hold exactly the same strings in the same order.
 * Used to decide whether a saved value equals GNOME's default.
 *
 * @param {unknown} a
 * @param {unknown} b
 * @returns {boolean}
 */
export function sameStringList(a, b) {
    return Array.isArray(a) && Array.isArray(b) &&
        a.length === b.length && a.every((value, i) => value === b[i]);
}
