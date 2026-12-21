#!/usr/bin/env node
// Check the interface-mode helpers used by the Solar System page (issue #25).
//
//   node scripts/verify-mode.mjs   (part of pnpm test)

import assert from 'node:assert/strict';
import { parseUtc } from '../src/utc.mjs';
import { bodyFromSearch } from '../src/bibliography.mjs';
import { readFileSync } from 'node:fs';
import { MODES, DEFAULT_MODE, normalizeMode, modeFromSearch, urlWithMode, sceneLink } from '../src/mode.mjs';

const checks = [
    ['scene link round-trips mode, time and body', () => {
        const page = 'https://example.org/app/solarsystem.html?mode=normal&x=1#bibliography';
        const t = Date.UTC(2031, 2, 4, 5, 6, 7);
        const url = new URL(sceneLink(page, { mode: 'scientific', simTimeMs: t, body: 'Mars' }));
        assert.equal(url.origin + url.pathname, 'https://example.org/app/solarsystem.html');
        assert.equal(url.hash, '');
        assert.equal(url.searchParams.get('date'), '2031-03-04T05:06:07Z');
        assert.equal(modeFromSearch(url.search), 'scientific');
        assert.equal(parseUtc(url.searchParams.get('date')), t);
        assert.equal(bodyFromSearch(url.search), 'Mars');
        const ms = new URL(sceneLink(page, { mode: 'normal', simTimeMs: t + 250, body: 'Alpha Centauri' }));
        assert.equal(parseUtc(ms.searchParams.get('date')), t + 250);
        assert.equal(bodyFromSearch(ms.search), 'Alpha Centauri');
        assert.equal(modeFromSearch(ms.search), 'normal');
        const none = new URL(sceneLink(page, { mode: 'normal', simTimeMs: t, body: null }));
        assert.equal(none.searchParams.has('body'), false);
        assert.equal(bodyFromSearch(none.search), null);
    }],
    ['scene link keeps the interface language (issue #108)', () => {
        const t = Date.UTC(2031, 2, 4, 5, 6, 7);
        const es = new URL(sceneLink('https://example.org/app/solarsystem.html?lang=es&x=1', { mode: 'normal', simTimeMs: t, body: 'Mars' }));
        assert.equal(es.searchParams.get('lang'), 'es');
        assert.equal(es.searchParams.has('x'), false);
        const plain = new URL(sceneLink('https://example.org/app/solarsystem.html?lang=fr', { mode: 'normal', simTimeMs: t }));
        assert.equal(plain.searchParams.has('lang'), false);
    }],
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
    ['skin-specific rows are not shown by the flex rule (issue #65)', () => {
        const css = readFileSync(new URL('../app/solarsystem.html', import.meta.url), 'utf8')
            .replace(/\/\*[\s\S]*?\*\//g, '');
        // Specificity as [ids, classes/attributes/pseudo-classes, elements].
        const spec = (sel) => [
            (sel.match(/#[\w-]+/g) || []).length,
            (sel.match(/\.[\w-]+|\[[^\]]+\]|:not\(/g) || []).length,
            (sel.match(/(?:^|[\s>+~])[a-z][\w-]*/gi) || []).length,
        ];
        const cmp = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
        const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].flatMap(([, sels, body]) =>
            sels.split(',').map((s) => ({ sel: s.replace(/\/\*[\s\S]*?\*\//g, '').trim(), body })));
        const display = (re) => rules.filter((r) => re.test(r.sel) && /display\s*:/.test(r.body));
        for (const [mode, cls] of [['normal', 'sci-only'], ['scientific', 'normal-only']]) {
            const shown = display(/^#sim_panel \.sim-controls$/);
            const hide = display(new RegExp(`^html\\[data-mode="${mode}"\\].*\\.sim-controls\\.${cls}$`));
            assert.ok(shown.length && hide.length, `rules for ${cls} rows in ${mode} mode exist`);
            for (const s of shown) for (const h of hide) {
                assert.ok(cmp(spec(h.sel), spec(s.sel)) > 0, `"${h.sel}" must outrank "${s.sel}"`);
                assert.match(h.body, /display\s*:\s*none/);
            }
        }
    }],
];

let failures = 0;
for (const [name, fn] of checks) {
    try { fn(); console.log(`  ok   ${name}`); }
    catch (e) { failures++; console.log(`  FAIL ${name}: ${e.message}`); }
}
console.log(failures ? `${failures} mode check(s) failed` : 'Mode checks passed');
process.exit(failures ? 1 : 0);
