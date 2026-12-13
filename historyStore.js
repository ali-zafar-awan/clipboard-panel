// SPDX-License-Identifier: GPL-2.0-or-later
//
// historyStore.js — the clipboard history, in memory.
//
// Responsibilities: add (with dedupe), pin, delete, clear, max size, and
// age-based expiry. It knows nothing about GNOME, the clipboard or the UI:
// other modules call it, and it tells listeners "something changed".
//
// Pure JavaScript, no GNOME imports: unit-tested in
// tests/historyStore.test.js.
//
// Design notes:
//   * Order is newest first (index 0 = most recently copied).
//   * Items are frozen objects. To change one (e.g. pin it) we replace it
//     with a new frozen object, so the UI can never mutate history by
//     accident.
//   * The size limit counts ALL items. When over the limit, the oldest
//     *unpinned* item is evicted. Pinned items are never evicted, so if
//     every slot is pinned, new copies are not recorded.
//   * '#name' fields are JavaScript private fields: code outside this
//     class cannot touch them.

import {describeError} from './sanitize.js';

export const ItemKind = Object.freeze({
    TEXT: 'text',
});

const MIN_ITEMS = 1;
const MAX_ITEMS = 200; // matches the schema's range for max-items

/**
 * @typedef {object} HistoryItem
 * @property {number} id - unique within this store, never reused
 * @property {string} kind - one of ItemKind
 * @property {string} text - the exact copied text
 * @property {number} createdAt - ms since epoch of the most recent copy
 * @property {boolean} pinned - pinned items never expire or get evicted
 */

export class HistoryStore {
    /** @type {HistoryItem[]} newest first */
    #items = [];
    #nextId = 1;
    #maxItems;
    #now;
    /** @type {Map<number, Function>} */
    #listeners = new Map();
    #nextListenerId = 1;

    /**
     * @param {object} [options]
     * @param {number} [options.maxItems] - 1..200, default 25
     * @param {() => number} [options.now] - clock, replaceable in tests
     */
    constructor({maxItems = 25, now = () => Date.now()} = {}) {
        this.#maxItems = clampMaxItems(maxItems);
        this.#now = now;
    }

    /** @returns {HistoryItem[]} a copy of the list, newest first */
    get items() {
        return this.#items.slice();
    }

    /** @returns {number} */
    get length() {
        return this.#items.length;
    }

    /** @returns {number} */
    get maxItems() {
        return this.#maxItems;
    }

    /**
     * @param {number} id
     * @returns {HistoryItem|null}
     */
    getById(id) {
        return this.#items.find(item => item.id === id) ?? null;
    }

    /**
     * Record copied text. Copying something already in the history moves it
     * to the top (keeping its id and pin) instead of adding a duplicate.
     *
     * @param {string} text
     * @returns {HistoryItem|null} the stored item, or null if it was rejected
     *   (empty, or no room because every slot is pinned)
     */
    addText(text) {
        if (typeof text !== 'string' || text.trim() === '')
            return null;

        const now = this.#now();
        const index = this.#items.findIndex(
            item => item.kind === ItemKind.TEXT && item.text === text);

        let item;
        if (index >= 0) {
            // Dedupe: same content -> move to top with a fresh timestamp.
            const [existing] = this.#items.splice(index, 1);
            item = Object.freeze({...existing, createdAt: now});
        } else {
            item = Object.freeze({
                id: this.#nextId++,
                kind: ItemKind.TEXT,
                text,
                createdAt: now,
                pinned: false,
            });
        }

        this.#items.unshift(item);
        this.#trim();
        this.#emitChanged();

        // #trim() may have evicted the new item if every other slot is pinned.
        return this.#items.includes(item) ? item : null;
    }

    /**
     * @param {number} id
     * @returns {boolean} true if an item was removed
     */
    remove(id) {
        const index = this.#items.findIndex(item => item.id === id);
        if (index < 0)
            return false;
        this.#items.splice(index, 1);
        this.#emitChanged();
        return true;
    }

    /**
     * @param {number} id
     * @param {boolean} pinned
     * @returns {boolean} true if the item exists
     */
    setPinned(id, pinned) {
        const index = this.#items.findIndex(item => item.id === id);
        if (index < 0)
            return false;
        if (this.#items[index].pinned === Boolean(pinned))
            return true;
        this.#items[index] = Object.freeze({...this.#items[index], pinned: Boolean(pinned)});
        this.#emitChanged();
        return true;
    }

    /**
     * Remove items. By default pinned items survive ("Clear all" in the UI,
     * like Windows' Win+V).
     *
     * @param {object} [options]
     * @param {boolean} [options.keepPinned]
     */
    clear({keepPinned = true} = {}) {
        const before = this.#items.length;
        this.#items = keepPinned ? this.#items.filter(item => item.pinned) : [];
        if (this.#items.length !== before)
            this.#emitChanged();
    }

    /**
     * Change the size limit, evicting oldest unpinned items if needed.
     *
     * @param {number} maxItems
     */
    setMaxItems(maxItems) {
        this.#maxItems = clampMaxItems(maxItems);
        const before = this.#items.length;
        this.#trim();
        if (this.#items.length !== before)
            this.#emitChanged();
    }

    /**
     * Expire unpinned items whose last copy is older than maxAgeMs.
     *
     * @param {number} maxAgeMs - 0 or less disables expiry
     * @returns {number} how many items were removed
     */
    removeOlderThan(maxAgeMs) {
        if (!(maxAgeMs > 0))
            return 0;
        const cutoff = this.#now() - maxAgeMs;
        const before = this.#items.length;
        this.#items = this.#items.filter(item => item.pinned || item.createdAt >= cutoff);
        const removed = before - this.#items.length;
        if (removed > 0)
            this.#emitChanged();
        return removed;
    }

    /**
     * Add saved items (loaded from the keyring) to the history.
     *
     * Copies made in this session win: if a saved text is already in the
     * list, only its pin is added. Saved timestamps are kept (but never in
     * the future), the list is re-sorted newest first, and the size limit
     * applies as usual. Invalid entries are skipped.
     *
     * @param {unknown} saved - [{text, createdAt, pinned}, …]
     * @returns {number} how many new items were added (before trimming)
     */
    importItems(saved) {
        if (!Array.isArray(saved))
            return 0;

        const now = this.#now();
        let added = 0;
        let changed = false;
        for (const entry of saved) {
            if (typeof entry?.text !== 'string' || entry.text.trim() === '' ||
                !Number.isFinite(entry.createdAt))
                continue;
            const pinned = entry.pinned === true;

            const index = this.#items.findIndex(
                item => item.kind === ItemKind.TEXT && item.text === entry.text);
            if (index >= 0) {
                if (pinned && !this.#items[index].pinned) {
                    this.#items[index] = Object.freeze({...this.#items[index], pinned: true});
                    changed = true;
                }
                continue;
            }

            this.#items.push(Object.freeze({
                id: this.#nextId++,
                kind: ItemKind.TEXT,
                text: entry.text,
                createdAt: Math.min(entry.createdAt, now),
                pinned,
            }));
            added++;
            changed = true;
        }

        if (!changed)
            return 0;
        // Array.prototype.sort is stable: equal timestamps keep their order.
        this.#items.sort((a, b) => b.createdAt - a.createdAt);
        this.#trim();
        this.#emitChanged();
        return added;
    }

    /**
     * Subscribe to changes. The callback gets no arguments; read `items`.
     *
     * @param {() => void} callback
     * @returns {number} id to pass to disconnectChanged()
     */
    connectChanged(callback) {
        const id = this.#nextListenerId++;
        this.#listeners.set(id, callback);
        return id;
    }

    /** @param {number} id */
    disconnectChanged(id) {
        this.#listeners.delete(id);
    }

    /** Drop all items and listeners. The store must not be used afterwards. */
    destroy() {
        this.#items = [];
        this.#listeners.clear();
    }

    // Evict oldest unpinned items until we're within the limit.
    #trim() {
        for (let i = this.#items.length - 1; i >= 0 && this.#items.length > this.#maxItems; i--) {
            if (!this.#items[i].pinned)
                this.#items.splice(i, 1);
        }
    }

    #emitChanged() {
        // Copy first: a listener may disconnect itself while we iterate.
        for (const callback of [...this.#listeners.values()]) {
            try {
                callback();
            } catch (e) {
                // One broken listener must not stop the others. Log the kind
                // of error and where it happened, never the message.
                console.warn(`clipboard-panel: history listener failed (${describeError(e)})\n${e?.stack ?? ''}`);
            }
        }
    }
}

function clampMaxItems(value) {
    const n = Math.trunc(Number(value));
    if (!Number.isFinite(n))
        return 25;
    return Math.min(MAX_ITEMS, Math.max(MIN_ITEMS, n));
}
