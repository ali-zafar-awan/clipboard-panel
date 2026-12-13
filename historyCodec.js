// SPDX-License-Identifier: GPL-2.0-or-later
//
// historyCodec.js — turn the history into the text we save in the keyring,
// and back (D-3, DESIGN §2.7, ARCHITECTURE §5).
//
//   { "version": 1, "items": [ { "text": "…", "createdAt": 1765640000000, "pinned": true } ] }
//
// Saving has its own, smaller limits than memory: at most 25 items and
// 256 KiB in total. Pinned items are chosen first; then the newest. An item
// too big to fit is skipped rather than cut, because a saved copy must be
// exactly what was copied.
//
// Loading treats the saved text as untrusted: anything that isn't exactly
// the expected shape is ignored, never "repaired".
//
// Pure JavaScript, no GNOME imports: unit-tested in tests/historyCodec.test.js.

export const SAVE_FORMAT_VERSION = 1;
export const MAX_SAVED_ITEMS = 25;
export const MAX_SAVED_BYTES = 256 * 1024;

const encoder = new TextEncoder();
const byteLength = text => encoder.encode(text).length;

/**
 * @param {unknown} items - store.items (newest first)
 * @param {object} [options]
 * @param {boolean} [options.pinnedOnly] - save only pinned items (default true)
 * @param {number} [options.maxItems]
 * @param {number} [options.maxBytes] - for the whole JSON text, UTF-8
 * @returns {string} JSON text
 */
export function encodeHistory(items, {
    pinnedOnly = true,
    maxItems = MAX_SAVED_ITEMS,
    maxBytes = MAX_SAVED_BYTES,
} = {}) {
    const candidates = (Array.isArray(items) ? items : []).filter(item =>
        item?.kind === 'text' && typeof item.text === 'string' &&
        Number.isFinite(item.createdAt) && (!pinnedOnly || item.pinned === true));

    // Pinned first (they matter most), each group newest first.
    const ordered = [
        ...candidates.filter(item => item.pinned === true),
        ...candidates.filter(item => item.pinned !== true),
    ];

    const chosen = [];
    let size = byteLength(JSON.stringify({version: SAVE_FORMAT_VERSION, items: []}));
    for (const item of ordered) {
        if (chosen.length >= maxItems)
            break;
        const entry = {text: item.text, createdAt: item.createdAt, pinned: item.pinned === true};
        const entrySize = byteLength(JSON.stringify(entry)) + 1; // + comma
        if (size + entrySize > maxBytes)
            continue; // too big: skip it, smaller older items may still fit
        chosen.push(entry);
        size += entrySize;
    }

    chosen.sort((a, b) => b.createdAt - a.createdAt);
    return JSON.stringify({version: SAVE_FORMAT_VERSION, items: chosen});
}

/**
 * @param {unknown} json - text read from the keyring
 * @param {object} [options]
 * @param {number} [options.maxItems]
 * @param {number} [options.maxBytes]
 * @returns {{text: string, createdAt: number, pinned: boolean}[]} [] if invalid
 */
export function decodeHistory(json, {
    maxItems = MAX_SAVED_ITEMS,
    maxBytes = MAX_SAVED_BYTES,
} = {}) {
    // Cheap size check before parsing: a JS string never has more UTF-16
    // units than its UTF-8 bytes, so length > maxBytes means too big.
    if (typeof json !== 'string' || json.length > maxBytes)
        return [];

    let data;
    try {
        data = JSON.parse(json);
    } catch {
        return [];
    }
    if (data?.version !== SAVE_FORMAT_VERSION || !Array.isArray(data.items))
        return [];

    const items = [];
    for (const entry of data.items) {
        if (items.length >= maxItems)
            break;
        if (typeof entry?.text !== 'string' || entry.text.trim() === '')
            continue;
        if (!Number.isFinite(entry.createdAt) || entry.createdAt <= 0)
            continue;
        if (entry.pinned !== undefined && typeof entry.pinned !== 'boolean')
            continue;
        items.push({text: entry.text, createdAt: entry.createdAt, pinned: entry.pinned === true});
    }
    return items;
}
