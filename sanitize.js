// SPDX-License-Identifier: GPL-2.0-or-later
//
// sanitize.js — make untrusted clipboard text safe to *show*, and errors
// safe to *log*.
//
// The stored text is never changed: copying an item back gives you exactly
// what you copied. Only the one-line preview in the UI goes through here.
//
// Why bother? Copied text is attacker-controlled. Even though the UI sets
// it as plain text (never Pango markup), raw text can still mislead:
//   * bidi overrides (U+202E) make "txt.exe" display as "exe.txt"
//   * control characters and huge whitespace runs break the layout
//   * a 100 KB single line is slow to lay out
//
// Pure JavaScript, no GNOME imports: unit-tested in tests/sanitize.test.js.

/** Default preview length, in Unicode code points. */
export const DEFAULT_DISPLAY_CHARS = 200;

// Bidirectional controls (can reorder how text *looks*) and invisible
// characters (can hide content). U+200D (zero-width joiner) is kept because
// emoji sequences like 👩‍💻 need it.
const BIDI_AND_INVISIBLE =
    /[؜​‎‏‪-‮⁠⁦-⁩﻿]/g;

// C0 and C1 control characters, except tab/newline/CR which the whitespace
// collapse below handles.
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g;

// Any run of whitespace (includes newlines, tabs, U+2028/2029, NBSP).
const WHITESPACE_RUN = /\s+/g;

// Half of a surrogate pair without its partner (left over if a string was
// cut in the middle of an emoji). Invalid on its own, so we drop it.
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

/**
 * Turn arbitrary text into a short, single-line, plain preview.
 *
 * @param {string} text - untrusted clipboard text
 * @param {number} [maxChars] - maximum code points in the result
 * @returns {string} preview (may be '' if nothing printable remains)
 */
export function toDisplayText(text, maxChars = DEFAULT_DISPLAY_CHARS) {
    if (typeof text !== 'string' || !(maxChars >= 1))
        return '';

    // Bound the work: never process more than a few times what we'll show.
    const workLimit = maxChars * 8;
    let truncated = text.length > workLimit;
    let s = truncated ? text.slice(0, workLimit) : text;

    s = s
        .replace(LONE_SURROGATE, '')
        .replace(BIDI_AND_INVISIBLE, '')
        .replace(CONTROL_CHARS, ' ')
        .replace(WHITESPACE_RUN, ' ')
        .trim();

    // Array.from splits by code point, so an emoji is never cut in half.
    const chars = Array.from(s);
    if (chars.length > maxChars) {
        chars.length = maxChars - 1;
        truncated = true;
    }

    const result = chars.join('').trimEnd();
    return truncated ? `${result}…` : result;
}

/**
 * Describe an error for the log WITHOUT its message. Error messages can
 * echo data (in theory, clipboard content), so we only log the kind of
 * error.
 *
 * @param {unknown} error
 * @returns {string} e.g. "GLib.Error code 15" or "TypeError"
 */
export function describeError(error) {
    if (error && typeof error === 'object') {
        // GLib.Error (GError) from a GNOME API call.
        if ('domain' in error && typeof error.code === 'number')
            return `GLib.Error code ${error.code}`;
        if (typeof error.name === 'string')
            return error.name;
    }
    return 'unknown error';
}
