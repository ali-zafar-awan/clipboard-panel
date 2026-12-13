// SPDX-License-Identifier: GPL-2.0-or-later
//
// mimeTypes.js — decide, from the MIME types a clipboard owner offers:
//   1. whether the content is marked "sensitive" (don't record it),
//   2. which text format to request, and
//   3. which image format to request (only if images are enabled).
//
// Concept: a clipboard owner doesn't hand over data up front. It advertises
// a list of formats (MIME types) and sends bytes only when someone asks for
// one. So we can make these decisions before reading a single byte.
//
// Pure JavaScript, no GNOME imports, so it is unit-tested with plain gjs
// (tests/mimeTypes.test.js).

/**
 * Formats that mean "this is a secret, don't keep it". Their *presence* is
 * enough; we never read their value.
 *
 * x-kde-passwordManagerHint is the de-facto Linux convention, set by
 * KeePassXC, KDE apps and others. Add more here if you find apps that use
 * a different marker. Compared case-insensitively.
 */
export const SENSITIVE_MIME_TYPES = Object.freeze([
    'x-kde-passwordManagerHint',
]);

/**
 * Text formats we accept, most preferred first. All are UTF-8 on Linux.
 * (Legacy X11 'STRING'/'TEXT' are Latin-1 or locale-dependent, so we skip
 * them rather than risk decoding garbage.)
 */
export const TEXT_MIME_TYPES = Object.freeze([
    'text/plain;charset=utf-8',
    'UTF8_STRING',
    'text/plain',
]);

/**
 * Image formats we record (FR-14). PNG only: it is what screenshots and
 * browsers offer, and its size can be checked from the header (images.js)
 * before anything is decoded.
 */
export const IMAGE_MIME_TYPES = Object.freeze([
    'image/png',
]);

const SENSITIVE_LOWER = new Set(SENSITIVE_MIME_TYPES.map(t => t.toLowerCase()));

/**
 * @param {string[]|null} offered - formats advertised by the clipboard owner
 * @returns {boolean} true if any format marks the content as sensitive
 */
export function hasSensitiveHint(offered) {
    if (!Array.isArray(offered))
        return false;
    return offered.some(t => typeof t === 'string' && SENSITIVE_LOWER.has(t.toLowerCase()));
}

/**
 * @param {string[]|null} offered - formats advertised by the clipboard owner
 * @returns {string|null} the offered format string to request, or null if
 *   no supported text format is available
 */
export function pickTextMimetype(offered) {
    if (!Array.isArray(offered))
        return null;

    // Map lower-case -> the exact string the owner offered, because the
    // request must use the owner's spelling (e.g. "charset=UTF-8").
    const byLower = new Map();
    for (const t of offered) {
        if (typeof t === 'string' && !byLower.has(t.toLowerCase()))
            byLower.set(t.toLowerCase(), t);
    }

    for (const wanted of TEXT_MIME_TYPES) {
        const match = byLower.get(wanted.toLowerCase());
        if (match)
            return match;
    }
    return null;
}

/**
 * @param {string[]|null} offered - formats advertised by the clipboard owner
 * @returns {string|null} the offered image format string to request, or null
 */
export function pickImageMimetype(offered) {
    if (!Array.isArray(offered))
        return null;
    const wanted = new Set(IMAGE_MIME_TYPES);
    return offered.find(t => typeof t === 'string' && wanted.has(t.toLowerCase())) ?? null;
}
