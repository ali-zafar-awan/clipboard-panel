// SPDX-License-Identifier: GPL-2.0-or-later
//
// harness.js — a tiny test runner, so we need no external test framework
// (CON-5: no external dependencies). Test files call test(); run.js calls
// run() once every test file has been imported.

import System from 'system';

const tests = [];

/**
 * Register a test.
 *
 * @param {string} name
 * @param {() => void} fn - throws to fail
 */
export function test(name, fn) {
    tests.push({name, fn});
}

/**
 * @param {unknown} condition
 * @param {string} [message]
 */
export function assert(condition, message = 'assertion failed') {
    if (!condition)
        throw new Error(message);
}

/**
 * Deep equality via JSON, which is enough for our plain data.
 *
 * @param {unknown} actual
 * @param {unknown} expected
 * @param {string} [message]
 */
export function assertEqual(actual, expected, message = 'values differ') {
    const a = JSON.stringify(actual);
    const e = JSON.stringify(expected);
    if (a !== e)
        throw new Error(`${message}\n       expected: ${e}\n       actual:   ${a}`);
}

/**
 * @param {() => void} fn
 * @param {string} [message]
 */
export function assertThrows(fn, message = 'expected an exception') {
    try {
        fn();
    } catch {
        return;
    }
    throw new Error(message);
}

/** Run every registered test, print a summary, exit 1 on any failure. */
export function run() {
    let failed = 0;
    for (const {name, fn} of tests) {
        try {
            fn();
            print(`ok    ${name}`);
        } catch (e) {
            failed++;
            print(`FAIL  ${name}\n       ${e.message}`);
        }
    }
    print(`\n${tests.length - failed}/${tests.length} tests passed`);
    System.exit(failed > 0 ? 1 : 0);
}
