// SPDX-License-Identifier: GPL-2.0-or-later
//
// Unit tests for sanitize.js (SEC-5, SEC-10).

import {toDisplayText, describeError, DEFAULT_DISPLAY_CHARS} from '../sanitize.js';
import {test, assert, assertEqual} from './harness.js';

const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

test('sanitize: collapses newlines, tabs and runs of spaces to one line', () => {
    assertEqual(toDisplayText('  one\n\ntwo\t\tthree   four \r\n'), 'one two three four');
});

test('sanitize: removes bidi overrides that could spoof the display', () => {
    // "invoice‮txt.exe" would display as "invoiceexe.txt" without this.
    assertEqual(toDisplayText('invoice‮txt.exe'), 'invoicetxt.exe');
    assertEqual(toDisplayText('a⁦b⁩c‏d'), 'abcd');
});

test('sanitize: removes invisible characters but keeps the emoji ZWJ', () => {
    assertEqual(toDisplayText('pass​word﻿'), 'password');
    const coder = '👩‍💻';
    assertEqual(toDisplayText(coder), coder);
});

test('sanitize: replaces control characters with spaces', () => {
    assertEqual(toDisplayText('a\u0000b\u0007c\u001Bd\u0085e'), 'a b c d e');
});

test('sanitize: markup is left as literal text (never interpreted)', () => {
    // The UI sets this as plain text, so it must reach the label unchanged.
    assertEqual(toDisplayText('<b>bold</b> &amp; <span foreground="red">x</span>'),
        '<b>bold</b> &amp; <span foreground="red">x</span>');
});

test('sanitize: short text is unchanged and has no ellipsis', () => {
    assertEqual(toDisplayText('hello'), 'hello');
});

test('sanitize: truncates long text to maxChars with an ellipsis', () => {
    const out = toDisplayText('x'.repeat(500), 10);
    assertEqual(out, `${'x'.repeat(9)}…`);
    assertEqual(Array.from(out).length, 10);
});

test('sanitize: default limit is 200 code points', () => {
    const out = toDisplayText('y'.repeat(1000));
    assertEqual(Array.from(out).length, DEFAULT_DISPLAY_CHARS);
});

test('sanitize: never splits an emoji (surrogate pair)', () => {
    const out = toDisplayText('😀'.repeat(300), 50);
    assertEqual(Array.from(out).length, 50);
    assert(!LONE_SURROGATE.test(out), 'output contains a lone surrogate');
    assert(out.endsWith('…'), 'should end with an ellipsis');
});

test('sanitize: removes lone surrogates from input', () => {
    assertEqual(toDisplayText('a\uD800b\uDC00c'), 'abc');
});

test('sanitize: huge input is bounded and marked truncated', () => {
    const out = toDisplayText(`${' '.repeat(5000)}${'z'.repeat(1_000_000)}`, 20);
    // The first 160 units are spaces -> nothing printable within the work
    // limit, but the text was cut, so we still show the ellipsis.
    assertEqual(out, '…');
    const out2 = toDisplayText('z'.repeat(1_000_000), 20);
    assertEqual(Array.from(out2).length, 20);
});

test('sanitize: whitespace-only or invalid input gives an empty string', () => {
    assertEqual(toDisplayText('   \n\t'), '');
    assertEqual(toDisplayText(null), '');
    assertEqual(toDisplayText(undefined), '');
    assertEqual(toDisplayText(123), '');
    assertEqual(toDisplayText('abc', 0), '');
});

test('describeError: never includes the error message', () => {
    const secret = 'hunter2-SECRET';
    const out = describeError(new TypeError(`failed on ${secret}`));
    assertEqual(out, 'TypeError');
    assert(!out.includes(secret), 'message leaked');
});

test('describeError: GLib-style errors show only the code', () => {
    const fakeGError = {domain: 42, code: 15, message: 'contains clipboard text'};
    assertEqual(describeError(fakeGError), 'GLib.Error code 15');
});

test('describeError: odd values do not throw', () => {
    assertEqual(describeError(null), 'unknown error');
    assertEqual(describeError('a string'), 'unknown error');
    assertEqual(describeError({}), 'unknown error');
});
