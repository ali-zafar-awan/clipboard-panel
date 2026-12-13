// SPDX-License-Identifier: GPL-2.0-or-later
//
// Unit tests for mimeTypes.js (SEC-3).

import {hasSensitiveHint, pickTextMimetype} from '../mimeTypes.js';
import {test, assertEqual} from './harness.js';

// What KeePassXC offers when you copy a password (simplified).
const KEEPASSXC = ['text/plain', 'text/plain;charset=utf-8', 'x-kde-passwordManagerHint'];
// What a browser typically offers when you copy text from a web page.
const BROWSER = ['text/html', 'text/plain;charset=utf-8', 'text/plain', 'UTF8_STRING', 'STRING'];

test('mime: password-manager hint is detected', () => {
    assertEqual(hasSensitiveHint(KEEPASSXC), true);
});

test('mime: hint detection is case-insensitive', () => {
    assertEqual(hasSensitiveHint(['text/plain', 'X-KDE-PASSWORDMANAGERHINT']), true);
});

test('mime: ordinary copies are not sensitive', () => {
    assertEqual(hasSensitiveHint(BROWSER), false);
    assertEqual(hasSensitiveHint([]), false);
});

test('mime: bad input is treated as not sensitive and no text', () => {
    assertEqual(hasSensitiveHint(null), false);
    assertEqual(hasSensitiveHint([null, 5]), false);
    assertEqual(pickTextMimetype(null), null);
    assertEqual(pickTextMimetype([undefined]), null);
});

test('mime: prefers explicit UTF-8 text', () => {
    assertEqual(pickTextMimetype(BROWSER), 'text/plain;charset=utf-8');
});

test('mime: falls back to UTF8_STRING, then text/plain', () => {
    assertEqual(pickTextMimetype(['STRING', 'UTF8_STRING']), 'UTF8_STRING');
    assertEqual(pickTextMimetype(['text/plain', 'STRING']), 'text/plain');
});

test('mime: returns the owner\'s exact spelling', () => {
    assertEqual(pickTextMimetype(['text/plain;charset=UTF-8']), 'text/plain;charset=UTF-8');
});

test('mime: images-only or legacy-only offers give no text type', () => {
    assertEqual(pickTextMimetype(['image/png', 'image/jpeg']), null);
    assertEqual(pickTextMimetype(['STRING', 'TEXT']), null);
});
