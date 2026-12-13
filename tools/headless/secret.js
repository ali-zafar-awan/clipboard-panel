// SPDX-License-Identifier: GPL-2.0-or-later
//
// tools/headless/secret.js — inspect the extension's keyring item from a
// terminal (test helper; the real session has no `secret-tool` installed).
//
//     gjs -m tools/headless/secret.js lookup   # prints the stored JSON, or "null"
//     gjs -m tools/headless/secret.js clear    # deletes it, prints true/false
//     gjs -m tools/headless/secret.js store '{"version":1,"items":[]}'
//
// Talks to whatever secret service is on $DBUS_SESSION_BUS_ADDRESS: after
// `source tools/headless/env.sh` that is the sandbox's own keyring.
// Prints stored JSON because these are TEST strings in a throwaway keyring;
// never use this on real data you don't want on screen.

import GLib from 'gi://GLib';
import Secret from 'gi://Secret';
import System from 'system';

// Must match storage.js.
const schema = new Secret.Schema('org.gnome.shell.extensions.clipboard-panel.History',
    Secret.SchemaFlags.NONE, {kind: Secret.SchemaAttributeType.STRING});
const attributes = {kind: 'history'};

const [command, value] = ARGV;
const loop = new GLib.MainLoop(null, false);
let exitCode = 0;
const done = (out, code = 0) => {
    print(out);
    exitCode = code;
    loop.quit();
};
const finish = fn => (_source, result) => {
    try {
        done(JSON.stringify(fn(result)));
    } catch (e) {
        done(`ERROR ${e.message}`, 1);
    }
};

if (command === 'lookup') {
    Secret.password_lookup(schema, attributes, null,
        finish(r => Secret.password_lookup_finish(r)));
} else if (command === 'clear') {
    Secret.password_clear(schema, attributes, null,
        finish(r => Secret.password_clear_finish(r)));
} else if (command === 'store') {
    Secret.password_store(schema, attributes, Secret.COLLECTION_DEFAULT,
        'Clipboard Panel history', value ?? '', null,
        finish(r => Secret.password_store_finish(r)));
} else {
    print('usage: lookup | clear | store JSON');
    System.exit(2);
}
loop.run();
System.exit(exitCode);
