// SPDX-License-Identifier: GPL-2.0-or-later
//
// Unit tests for historyStore.js (FR-2, FR-6, FR-12 store side, SEC-6, SEC-9).

import {filterItems, HistoryStore, ItemKind} from '../historyStore.js';
import {test, assert, assertEqual, assertThrows} from './harness.js';

// A controllable clock: tests move time forward explicitly.
function makeClock(start = 1_000_000) {
    let t = start;
    return {now: () => t, advance: ms => {
        t += ms;
    }};
}

const texts = store => store.items.map(i => i.text);

test('store: new items are added newest first', () => {
    const store = new HistoryStore();
    store.addText('alpha');
    store.addText('beta');
    store.addText('gamma');
    assertEqual(texts(store), ['gamma', 'beta', 'alpha']);
});

test('store: item has the documented shape', () => {
    const clock = makeClock();
    const store = new HistoryStore({now: clock.now});
    const item = store.addText('alpha');
    assertEqual(Object.keys(item).sort(), ['createdAt', 'id', 'kind', 'pinned', 'text']);
    assertEqual(item.kind, ItemKind.TEXT);
    assertEqual(item.createdAt, 1_000_000);
    assertEqual(item.pinned, false);
});

test('store: rejects empty, whitespace-only and non-string input', () => {
    const store = new HistoryStore();
    assertEqual(store.addText(''), null);
    assertEqual(store.addText('  \n\t '), null);
    assertEqual(store.addText(null), null);
    assertEqual(store.addText(42), null);
    assertEqual(store.length, 0);
});

test('store: keeps text exactly (no trimming or normalising)', () => {
    const store = new HistoryStore();
    const original = '  line one\r\nline two\t ';
    store.addText(original);
    assertEqual(store.items[0].text, original);
});

test('store: dedupe moves existing text to the top, keeps id, refreshes time', () => {
    const clock = makeClock();
    const store = new HistoryStore({now: clock.now});
    const first = store.addText('alpha');
    store.addText('beta');
    clock.advance(5000);
    const again = store.addText('alpha');
    assertEqual(texts(store), ['alpha', 'beta']);
    assertEqual(again.id, first.id);
    assertEqual(again.createdAt, 1_005_000);
});

test('store: dedupe keeps the pin state', () => {
    const store = new HistoryStore();
    const item = store.addText('alpha');
    store.setPinned(item.id, true);
    store.addText('beta');
    store.addText('alpha');
    assertEqual(store.items[0].pinned, true);
});

test('store: dedupe is exact (case and whitespace matter)', () => {
    const store = new HistoryStore();
    store.addText('alpha');
    store.addText('Alpha');
    store.addText('alpha ');
    assertEqual(store.length, 3);
});

test('store: max items evicts the oldest unpinned item', () => {
    const store = new HistoryStore({maxItems: 3});
    ['a', 'b', 'c', 'd'].forEach(t => store.addText(t));
    assertEqual(texts(store), ['d', 'c', 'b']);
});

test('store: pinned items are never evicted', () => {
    const store = new HistoryStore({maxItems: 3});
    const a = store.addText('a');
    store.setPinned(a.id, true);
    ['b', 'c', 'd', 'e'].forEach(t => store.addText(t));
    assertEqual(texts(store), ['e', 'd', 'a']);
});

test('store: when every slot is pinned, new text is rejected', () => {
    const store = new HistoryStore({maxItems: 2});
    for (const t of ['a', 'b'])
        store.setPinned(store.addText(t).id, true);
    assertEqual(store.addText('c'), null);
    assertEqual(texts(store), ['b', 'a']);
});

test('store: setMaxItems trims immediately and clamps to 1..200', () => {
    const store = new HistoryStore({maxItems: 10});
    ['a', 'b', 'c', 'd', 'e'].forEach(t => store.addText(t));
    store.setMaxItems(2);
    assertEqual(texts(store), ['e', 'd']);
    store.setMaxItems(0);
    assertEqual(store.maxItems, 1);
    store.setMaxItems(10_000);
    assertEqual(store.maxItems, 200);
    store.setMaxItems('nonsense');
    assertEqual(store.maxItems, 25);
});

test('store: remove deletes one item by id', () => {
    const store = new HistoryStore();
    const a = store.addText('a');
    store.addText('b');
    assertEqual(store.remove(a.id), true);
    assertEqual(store.remove(a.id), false);
    assertEqual(texts(store), ['b']);
});

test('store: clear keeps pinned items by default', () => {
    const store = new HistoryStore();
    const a = store.addText('a');
    store.addText('b');
    store.setPinned(a.id, true);
    store.clear();
    assertEqual(texts(store), ['a']);
});

test('store: clear({keepPinned: false}) removes everything', () => {
    const store = new HistoryStore();
    store.setPinned(store.addText('a').id, true);
    store.addText('b');
    store.clear({keepPinned: false});
    assertEqual(store.length, 0);
});

test('store: setPinned returns false for unknown ids', () => {
    const store = new HistoryStore();
    assertEqual(store.setPinned(999, true), false);
});

test('store: removeOlderThan expires old unpinned items only', () => {
    const clock = makeClock();
    const store = new HistoryStore({now: clock.now});
    const old = store.addText('old');
    store.addText('old-unpinned');
    store.setPinned(old.id, true);
    clock.advance(10 * 60_000);
    store.addText('new');
    clock.advance(1000);

    const removed = store.removeOlderThan(5 * 60_000);
    assertEqual(removed, 1);
    assertEqual(texts(store), ['new', 'old']);
});

test('store: removeOlderThan(0) disables expiry', () => {
    const clock = makeClock();
    const store = new HistoryStore({now: clock.now});
    store.addText('a');
    clock.advance(1e9);
    assertEqual(store.removeOlderThan(0), 0);
    assertEqual(store.removeOlderThan(-5), 0);
    assertEqual(store.length, 1);
});

test('store: items are frozen and the list is a copy', () => {
    const store = new HistoryStore();
    store.addText('a');
    const list = store.items;
    list.push({text: 'injected'});
    assertEqual(store.length, 1);
    assertThrows(() => {
        'use strict';
        store.items[0].text = 'changed';
    }, 'item should be frozen');
    assertEqual(store.items[0].text, 'a');
});

test('store: listeners fire on change, not on no-op', () => {
    const store = new HistoryStore();
    let calls = 0;
    store.connectChanged(() => calls++);
    const a = store.addText('a');   // change
    store.addText('');              // rejected: no change
    store.setPinned(a.id, false);   // already unpinned: no change
    store.remove(12345);            // unknown: no change
    store.clear();                  // removes 'a': change
    store.clear();                  // empty already: no change
    assertEqual(calls, 2);
});

test('store: disconnectChanged stops notifications', () => {
    const store = new HistoryStore();
    let calls = 0;
    const id = store.connectChanged(() => calls++);
    store.addText('a');
    store.disconnectChanged(id);
    store.addText('b');
    assertEqual(calls, 1);
});

test('store: a throwing listener does not stop other listeners', () => {
    const store = new HistoryStore();
    let reached = false;
    store.connectChanged(() => {
        throw new TypeError('listener bug (expected in this test)');
    });
    store.connectChanged(() => {
        reached = true;
    });
    store.addText('a');
    assert(reached, 'second listener should still run');
});

test('store: destroy drops items and listeners', () => {
    const store = new HistoryStore();
    let calls = 0;
    store.connectChanged(() => calls++);
    store.addText('a');
    store.destroy();
    assertEqual(store.length, 0);
    assertEqual(calls, 1);
});

test('store: ids are never reused', () => {
    const store = new HistoryStore();
    const a = store.addText('a');
    store.remove(a.id);
    const b = store.addText('b');
    assert(b.id !== a.id, 'new item got a reused id');
});

test('store: importItems merges saved items, newest first', () => {
    const clock = makeClock(10_000);
    const store = new HistoryStore({now: clock.now});
    store.addText('copied now');
    const added = store.importItems([
        {text: 'saved new', createdAt: 9_000, pinned: false},
        {text: 'saved old', createdAt: 1_000, pinned: true},
    ]);
    assertEqual(added, 2);
    assertEqual(texts(store), ['copied now', 'saved new', 'saved old']);
    assert(store.items[2].pinned, 'pin kept');
});

test('store: importItems keeps this session\'s copy, adds only the pin', () => {
    const clock = makeClock(10_000);
    const store = new HistoryStore({now: clock.now});
    const live = store.addText('same');
    assertEqual(store.importItems([{text: 'same', createdAt: 1, pinned: true}]), 0);
    assertEqual(store.length, 1);
    assertEqual(store.items[0].id, live.id);
    assertEqual(store.items[0].createdAt, 10_000);
    assert(store.items[0].pinned, 'saved pin applied');
});

test('store: importItems clamps future timestamps and skips bad entries', () => {
    const clock = makeClock(10_000);
    const store = new HistoryStore({now: clock.now});
    store.importItems([
        {text: 'future', createdAt: 99_999},
        {text: '', createdAt: 1}, {text: 7, createdAt: 1}, {text: 'no time'}, null,
    ]);
    assertEqual(texts(store), ['future']);
    assertEqual(store.items[0].createdAt, 10_000);
    assertEqual(store.importItems('not a list'), 0);
});

test('store: importItems respects maxItems and notifies once', () => {
    const store = new HistoryStore({maxItems: 2});
    let calls = 0;
    store.connectChanged(() => calls++);
    store.importItems([
        {text: 'a', createdAt: 3}, {text: 'b', createdAt: 2}, {text: 'c', createdAt: 1, pinned: true},
    ]);
    assertEqual(texts(store), ['a', 'c']); // oldest unpinned evicted
    assertEqual(calls, 1);
    store.importItems([]);
    assertEqual(calls, 1); // nothing changed, no notification
});

const img = (hash, size = 100, extra = {}) =>
    ({data: {fake: hash}, mimeType: 'image/png', hash, width: 4, height: 3, size, ...extra});

test('store: addImage stores an image item', () => {
    const store = new HistoryStore();
    const item = store.addImage(img('h1'));
    assertEqual(item.kind, ItemKind.IMAGE);
    assertEqual([item.width, item.height, item.size, item.pinned], [4, 3, 100, false]);
    assertEqual(store.items[0].data, item.data);
});

test('store: the same image copied again moves to the top (dedupe by hash)', () => {
    const store = new HistoryStore();
    const first = store.addImage(img('h1'));
    store.addText('text');
    const again = store.addImage(img('h1'));
    assertEqual(store.length, 2);
    assertEqual(again.id, first.id);
    assertEqual(store.items[0].id, first.id);
});

test('store: addImage rejects incomplete input', () => {
    const store = new HistoryStore();
    assertEqual(store.addImage(img('')), null);
    assertEqual(store.addImage(img('h', 0)), null);
    assertEqual(store.addImage(img('h', 10, {width: 0})), null);
    assertEqual(store.addImage(img('h', 10, {data: null})), null);
    assertEqual(store.addImage(), null);
    assertEqual(store.length, 0);
});

test('store: image memory budget evicts the oldest unpinned images', () => {
    const store = new HistoryStore({maxImageBytes: 250});
    store.addImage(img('a'));
    store.addText('text survives');
    store.addImage(img('b'));
    store.addImage(img('c')); // 300 bytes > 250: 'a' goes
    assertEqual(store.items.map(i => i.hash ?? i.text), ['c', 'b', 'text survives']);
});

test('store: pinned images are never evicted; a new image that cannot fit is refused', () => {
    const store = new HistoryStore({maxImageBytes: 150});
    const big = store.addImage(img('pinned', 100));
    store.setPinned(big.id, true);
    assertEqual(store.addImage(img('new', 100)), null);
    assertEqual(store.items.map(i => i.hash), ['pinned']);
});

test('store: removeKind removes all images, pinned too, and keeps text', () => {
    const store = new HistoryStore();
    store.addText('t');
    const a = store.addImage(img('a'));
    store.setPinned(a.id, true);
    store.addImage(img('b'));
    assertEqual(store.removeKind(ItemKind.IMAGE), 2);
    assertEqual(texts(store), ['t']);
    assertEqual(store.removeKind(ItemKind.IMAGE), 0);
});

test('search: empty query matches everything (copy, same order)', () => {
    const store = new HistoryStore();
    store.addText('a');
    store.addImage(img('i'));
    const all = store.items;
    const result = filterItems(all, '   ');
    assertEqual(result.map(i => i.id), all.map(i => i.id));
    assert(result !== all, 'returns a new array');
});

test('search: every word must appear, case-insensitive; images never match text', () => {
    const store = new HistoryStore();
    store.addText('Git commit -m "Fix bug"');
    store.addText('git push origin main');
    store.addText('Ünïcode Straße');
    store.addImage(img('i'));
    const items = store.items;
    assertEqual(filterItems(items, 'GIT').length, 2);
    assertEqual(filterItems(items, 'git fix').map(i => i.text), ['Git commit -m "Fix bug"']);
    assertEqual(filterItems(items, 'straße ünï').map(i => i.text), ['Ünïcode Straße']);
    assertEqual(filterItems(items, 'nothing'), []);
    assertEqual(filterItems(items, 'image'), []);
});
