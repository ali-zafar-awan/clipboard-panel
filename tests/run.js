// SPDX-License-Identifier: GPL-2.0-or-later
//
// Run all unit tests for the pure modules (no GNOME Shell needed):
//
//     gjs -m tests/run.js
//
// Exit code 0 = all passed, 1 = something failed.

import './historyStore.test.js';
import './sanitize.test.js';
import './mimeTypes.test.js';
import './accelerators.test.js';
import './historyCodec.test.js';
import './images.test.js';

import {run} from './harness.js';

run();
