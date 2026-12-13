// SPDX-License-Identifier: GPL-2.0-or-later
//
// Unit tests for historyCodec.js (D-3: what is saved in the keyring).

import {decodeHistory, encodeHistory, MAX_SAVED_ITEMS} from '../historyCodec.js';
import {test, assert, assertEqual} from './harness.js';

const item = (text, createdAt, pinned = false) =>
    Object.freeze({id: createdAt, kind: 'text', text, createdAt, pinned});

// Newest first, like store.items.
const ITEMS = [item('c', 300), item('b', 200, true), item('a', 100)];

test('codec: round trip keeps text, time and pin', () => {
    const json = encodeHistory(ITEMS, {pinnedOnly: false});
    assertEqual(decodeHistory(json), [
        {text: 'c', createdAt: 300, pinned: false},
        {text: 'b', createdAt: 200, pinned: true},
        {text: 'a', createdAt: 100, pinned: false},
    ]);
});

test('codec: pinnedOnly (the default) saves only pinned items', () => {
    assertEqual(decodeHistory(encodeHistory(ITEMS)), [{text: 'b', createdAt: 200, pinned: true}]);
    assertEqual(JSON.parse(encodeHistory([item('x', 1)])), {version: 1, items: []});
});

test('codec: no ids or other fields are saved', () => {
    const saved = JSON.parse(encodeHistory(ITEMS, {pinnedOnly: false}));
    assertEqual(Object.keys(saved), ['version', 'items']);
    assertEqual(Object.keys(saved.items[0]), ['text', 'createdAt', 'pinned']);
});

test('codec: item limit keeps pinned first, then newest', () => {
    const many = [];
    for (let i = 40; i > 0; i--)
        many.push(item(`t${i}`, i, i === 1)); // the OLDEST one is pinned
    const saved = decodeHistory(encodeHistory(many, {pinnedOnly: false}));
    assertEqual(saved.length, MAX_SAVED_ITEMS);
    assert(saved.some(e => e.text === 't1' && e.pinned), 'pinned item kept although oldest');
    assertEqual(saved[0].text, 't40'); // still newest first
});

test('codec: byte limit skips items that do not fit, keeps smaller older ones', () => {
    const big = 'x'.repeat(300);
    const items = [item(big, 3), item('small-1', 2), item('small-2', 1)];
    const saved = decodeHistory(encodeHistory(items, {pinnedOnly: false, maxBytes: 200}));
    assertEqual(saved.map(e => e.text), ['small-1', 'small-2']);
});

test('codec: multi-byte text is measured in UTF-8 bytes', () => {
    const emoji = '😀'.repeat(30); // 120 bytes in UTF-8, 60 UTF-16 units
    const json = encodeHistory([item(emoji, 1)], {pinnedOnly: false, maxBytes: 120});
    assertEqual(JSON.parse(json).items, []); // didn't fit
});

test('codec: decode rejects anything that is not the expected shape', () => {
    assertEqual(decodeHistory(null), []);
    assertEqual(decodeHistory('not json'), []);
    assertEqual(decodeHistory('{"version":2,"items":[]}'), []);
    assertEqual(decodeHistory('{"version":1,"items":{}}'), []);
    assertEqual(decodeHistory('{"version":1}'), []);
    assertEqual(decodeHistory('[]'), []);
});

test('codec: decode skips bad entries, keeps good ones', () => {
    const json = JSON.stringify({version: 1, items: [
        {text: 'ok', createdAt: 5, pinned: true},
        {text: '', createdAt: 5},
        {text: '   ', createdAt: 5},
        {text: 42, createdAt: 5},
        {text: 'no-time'},
        {text: 'bad-time', createdAt: 'yesterday'},
        {text: 'negative', createdAt: -1},
        {text: 'bad-pin', createdAt: 5, pinned: 'yes'},
        null,
        {text: 'no-pin-field', createdAt: 4},
    ]});
    assertEqual(decodeHistory(json), [
        {text: 'ok', createdAt: 5, pinned: true},
        {text: 'no-pin-field', createdAt: 4, pinned: false},
    ]);
});

test('codec: decode caps item count and refuses oversized text', () => {
    const items = [];
    for (let i = 0; i < 100; i++)
        items.push({text: `t${i}`, createdAt: 100 - i, pinned: false});
    assertEqual(decodeHistory(JSON.stringify({version: 1, items})).length, MAX_SAVED_ITEMS);
    assertEqual(decodeHistory(JSON.stringify({version: 1, items}), {maxBytes: 50}), []);
});

test('codec: encode ignores non-text and malformed items', () => {
    const json = encodeHistory([{kind: 'image', text: 'x', createdAt: 1}, {kind: 'text', text: 7, createdAt: 1}, null],
        {pinnedOnly: false});
    assertEqual(JSON.parse(json).items, []);
    assertEqual(JSON.parse(encodeHistory(null)).items, []);
});
