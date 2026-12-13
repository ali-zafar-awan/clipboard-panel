// SPDX-License-Identifier: GPL-2.0-or-later
//
// expiry.js — delete unpinned items older than `expiry-minutes` (SEC-6).
//
// While expiry is on (> 0), a timer checks once a minute. It also checks
// right away when the setting changes, and when saved history has just been
// loaded (run()). So an item can live at most one minute past its limit.
// Pinned items never expire: historyStore.removeOlderThan() keeps them.

import GLib from 'gi://GLib';

const KEY = 'expiry-minutes';
const CHECK_INTERVAL_SECONDS = 60;

export class Expiry {
    /**
     * @param {object} params
     * @param {import('gi://Gio').default.Settings} params.settings
     * @param {import('./historyStore.js').HistoryStore} params.store
     */
    constructor({settings, store}) {
        this._settings = settings;
        this._store = store;
        this._timerId = 0;
        this._changedId = 0;
    }

    enable() {
        this._changedId = this._settings.connect(`changed::${KEY}`, () => this._restart());
        this._restart();
    }

    /** Remove expired items now. */
    run() {
        const minutes = this._settings.get_int(KEY);
        if (minutes > 0)
            this._store.removeOlderThan(minutes * 60 * 1000);
    }

    _restart() {
        this._stopTimer();
        this.run();
        if (this._settings.get_int(KEY) > 0) {
            this._timerId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT,
                CHECK_INTERVAL_SECONDS, () => {
                    this.run();
                    return GLib.SOURCE_CONTINUE;
                });
        }
    }

    _stopTimer() {
        if (this._timerId) {
            GLib.Source.remove(this._timerId);
            this._timerId = 0;
        }
    }

    destroy() {
        this._stopTimer();
        if (this._changedId) {
            this._settings.disconnect(this._changedId);
            this._changedId = 0;
        }
        this._settings = null;
        this._store = null;
    }
}
