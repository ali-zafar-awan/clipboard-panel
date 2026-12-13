// SPDX-License-Identifier: GPL-2.0-or-later
//
// storage.js — optional saved history in the GNOME login keyring
// (D-3, SEC-1, SEC-2, SEC-7; DESIGN §2.7).
//
// OFF by default. While `persist-history` is off this module never even
// loads libsecret, and there is nothing on disk. When it is on:
//   * enable():  load the saved copy (async) and merge it into the history.
//   * changes:   save again 2 s after the history last changed.
//   * turn off:  delete the saved copy from the keyring.
//   * disable(): save one last time. When the screen is locking and
//                `clear-on-lock` is on, only pinned items are kept.
//
// The keyring encrypts the copy on disk with your login password, so a
// stolen disk or a backup doesn't reveal it. It does NOT protect against
// programs running as you while you're logged in (they could read the
// clipboard itself anyway).
//
// The extension never asks to unlock the keyring (GNOME unlocks the login
// keyring when you log in). Failure (no keyring daemon, keyring locked) is
// logged once, without details, and the extension keeps working in memory.
// After a failure nothing is saved, so a half-loaded history can never
// overwrite the good saved copy. Turning the setting off and on retries.
//
// Keyring calls run one at a time (a queue), so "save" then "delete" can
// never finish in the wrong order and leave a copy behind.

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {decodeHistory, encodeHistory} from './historyCodec.js';
import {describeError} from './sanitize.js';

const SAVE_DELAY_MS = 2000;
const SCHEMA_NAME = 'org.gnome.shell.extensions.clipboard-panel.History';
const ATTRIBUTES = {kind: 'history'};
const LABEL = 'Clipboard Panel history';

// libsecret, imported the first time persistence is used.
let Secret = null;
let secretSchema = null;

// Our OWN connection to the keyring (not libsecret's shared one). It keeps
// an encryption session with the keyring daemon; if the daemon restarts,
// that session is gone and every call fails ("the session wrapping the
// secret does not exist"). So after any failure we drop it, and the next
// attempt opens a fresh one. Kept across lock/unlock (it holds no history),
// so we don't leave a new session behind in the daemon on every unlock.
let service = null;

// Turn a libsecret "start(…, callback) + finish(result)" pair into a Promise.
function call(start, finish) {
    return new Promise((resolve, reject) => {
        start((_source, result) => {
            try {
                resolve(finish(result));
            } catch (e) {
                reject(e);
            }
        });
    });
}

async function keyring(cancellable) {
    if (!Secret) {
        Secret = (await import('gi://Secret')).default;
        secretSchema = new Secret.Schema(SCHEMA_NAME, Secret.SchemaFlags.NONE,
            {kind: Secret.SchemaAttributeType.STRING});
    }
    service ??= await call(
        cb => Secret.Service.open(Secret.Service.$gtype, null,
            Secret.ServiceFlags.OPEN_SESSION, cancellable, cb),
        result => Secret.Service.open_finish(result));
    return service;
}

// Run fn(service). If a connection we opened EARLIER fails, its session
// may be stale (keyring daemon restarted): retry once with a fresh one.
async function withKeyring(cancellable, fn) {
    const reused = service !== null;
    try {
        return await fn(await keyring(cancellable));
    } catch (e) {
        if (!reused || e instanceof KeyringLockedError || cancellable?.is_cancelled())
            throw e;
        service = null;
        return fn(await keyring(cancellable));
    }
}

class KeyringLockedError extends Error {
    constructor() {
        super('keyring locked');
        this.name = 'KeyringLockedError';
    }
}

// Read the saved copy WITHOUT ever showing an unlock prompt: search with
// ALL (locked items too) but without UNLOCK. A locked item is a failure,
// not "nothing saved": treating it as empty and saving later would replace
// the real saved copy with this session's items only.
function lookup(cancellable) {
    return withKeyring(cancellable, async svc => {
        const items = await call(
            cb => svc.search(secretSchema, ATTRIBUTES,
                Secret.SearchFlags.ALL | Secret.SearchFlags.LOAD_SECRETS, cancellable, cb),
            result => svc.search_finish(result));
        if (items.length === 0)
            return null;
        if (items.some(item => item.get_locked()))
            throw new KeyringLockedError();
        return items[0].get_secret()?.get_text() ?? null;
    });
}

function store(json) {
    return withKeyring(null, svc => call(
        cb => svc.store(secretSchema, ATTRIBUTES, Secret.COLLECTION_DEFAULT, LABEL,
            Secret.Value.new(json, -1, 'text/plain'), null, cb),
        result => svc.store_finish(result)));
}

function clear() {
    return withKeyring(null, svc => call(
        cb => svc.clear(secretSchema, ATTRIBUTES, null, cb),
        result => svc.clear_finish(result)));
}

export class HistoryStorage {
    /**
     * @param {object} params
     * @param {import('gi://Gio').default.Settings} params.settings
     * @param {import('./historyStore.js').HistoryStore} params.store
     * @param {() => void} [params.onLoaded] - after saved items were merged
     */
    constructor({settings, store: historyStore, onLoaded = () => {}}) {
        this._settings = settings;
        this._store = historyStore;
        this._onLoaded = onLoaded;

        this._loaded = false;      // saved copy merged (or there was none)
        this._failed = false;      // keyring failed: memory only until retried
        this._lastSaved = null;    // JSON last written, to skip identical saves
        this._saveTimerId = 0;
        this._cancellable = null;  // cancels a pending LOAD on disable
        this._queue = Promise.resolve();
        this._settingsIds = [];
        this._storeId = 0;
    }

    enable() {
        this._settingsIds = [
            this._settings.connect('changed::persist-history', () => this._onPersistChanged()),
            this._settings.connect('changed::persist-pinned-only', () => this._scheduleSave()),
        ];
        this._storeId = this._store.connectChanged(() => this._scheduleSave());
        if (this._enabled)
            this._load();
    }

    get _enabled() {
        return this._settings.get_boolean('persist-history');
    }

    _onPersistChanged() {
        this._cancelPending();
        this._failed = false;
        this._loaded = false;
        this._lastSaved = null;

        if (this._enabled) {
            this._load();
        } else {
            // SEC-1: turning persistence off deletes the saved copy.
            this._enqueue(() => clear(), 'delete');
        }
    }

    _load() {
        this._cancellable = new Gio.Cancellable();
        const cancellable = this._cancellable;
        this._enqueue(async () => {
            const json = await lookup(cancellable);
            if (cancellable.is_cancelled())
                return;
            this._loaded = true;
            this._lastSaved = json ?? null;
            this._store.importItems(decodeHistory(json));
            this._onLoaded();
            // Save the merged result (copies made before loading finished).
            this._scheduleSave();
        }, 'load');
    }

    _scheduleSave() {
        if (!this._enabled || !this._loaded || this._failed)
            return;
        if (this._saveTimerId)
            GLib.Source.remove(this._saveTimerId);
        this._saveTimerId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, SAVE_DELAY_MS, () => {
            this._saveTimerId = 0;
            this._save(this._store.items);
            return GLib.SOURCE_REMOVE;
        });
    }

    _save(items) {
        const json = encodeHistory(items, {
            pinnedOnly: this._settings.get_boolean('persist-pinned-only'),
        });
        if (json === this._lastSaved)
            return;
        this._lastSaved = json;
        this._enqueue(() => store(json), 'save');
    }

    // Run keyring operations one after another; log a failure once.
    _enqueue(operation, what) {
        this._queue = this._queue.then(operation).catch(e => {
            // Only we cancel (a load, on disable or when turned off): not an error.
            if (e instanceof GLib.Error && e.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                return;
            service = null; // next attempt starts a fresh keyring session
            if (!this._failed) {
                console.warn(`clipboard-panel: keyring ${what} failed, history kept in memory only (${describeError(e)})`);
                this._failed = true;
            }
            this._loaded = false;
        });
    }

    _cancelPending() {
        if (this._saveTimerId) {
            GLib.Source.remove(this._saveTimerId);
            this._saveTimerId = 0;
        }
        this._cancellable?.cancel();
        this._cancellable = null;
    }

    /**
     * Save one last time and stop.
     *
     * @param {object} [options]
     * @param {boolean} [options.locking] - the screen is locking
     */
    destroy({locking = false} = {}) {
        // Read everything needed for the final save before disconnecting.
        const finalSave = this._enabled && this._loaded && !this._failed;
        let items = this._store.items;
        if (locking && this._settings.get_boolean('clear-on-lock'))
            items = items.filter(item => item.pinned); // SEC-7

        for (const id of this._settingsIds)
            this._settings.disconnect(id);
        this._settingsIds = [];
        this._store.disconnectChanged(this._storeId);
        this._cancelPending();

        if (finalSave)
            this._save(items); // queued; finishes after we're gone

        this._onLoaded = () => {};
        this._settings = null;
        this._store = null;
    }
}
