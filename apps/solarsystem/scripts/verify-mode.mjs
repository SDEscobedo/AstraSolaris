#!/usr/bin/env node
// Check the interface-mode helpers used by the Solar System page (issue #25).
//
//   node scripts/verify-mode.mjs   (part of pnpm test)

import assert from 'node:assert/strict';
import { MODES, DEFAULT_MODE, normalizeMode, modeFromSearch, urlWithMode } from '../src/mode.mjs';

const checks = [
    ['two modes, Normal by default', () => {
        assert.deepEqual(MODES, ['normal', 'scientific']);
        assert.equal(DEFAULT_MODE, 'normal');
    }],
    ['opening mode from the query string', () => {
        assert.equal(modeFromSearch(''), 'normal');
        assert.equal(modeFromSearch('?mode=scientific'), 'scientific');
        assert.equal(modeFromSearch('?mode=normal'), 'normal');
        assert.equal(modeFromSearch('?date=2030-06-01&mode=Scientific'), 'scientific');
        assert.equal(modeFromSearch('?mode=expert'), 'normal');
        assert.equal(modeFromSearch('?mode='), 'normal');
    }],
    ['mode names are normalized', () => {
        assert.equal(normalizeMode(' SCIENTIFIC '), 'scientific');
        assert.equal(normalizeMode('sci'), null);
        assert.equal(normalizeMode(undefined), null);
    }],
    ['switching rewrites only the mode parameter', () => {
        assert.equal(urlWithMode('https://example.org/app/solarsystem', 'scientific'),
            'https://example.org/app/solarsystem?mode=scientific');
        assert.equal(urlWithMode('https://example.org/app/solarsystem?date=2030-06-01&mode=scientific#x', 'normal'),
            'https://example.org/app/solarsystem?date=2030-06-01&mode=normal#x');
    }],
];

let failures = 0;
for (const [name, fn] of checks) {
    try { fn(); console.log(`  ok   ${name}`); }
    catch (e) { failures++; console.log(`  FAIL ${name}: ${e.message}`); }
}
console.log(failures ? `${failures} mode check(s) failed` : 'Mode checks passed');
process.exit(failures ? 1 : 0);
