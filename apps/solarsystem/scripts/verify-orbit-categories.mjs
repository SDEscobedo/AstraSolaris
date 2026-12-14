#!/usr/bin/env node
// Check the categories of the orbit lines and the lines shown when the page opens (issue #182).
//
//   node scripts/verify-orbit-categories.mjs   (part of pnpm test)
//
//   1. Each category is derived again from its source: planets and moons from the model's tables
//      (drawn rows), dwarf planets from JPL's dwarf planet table (fixture written by
//      scripts/fetch-orbit-categories.mjs), comets and asteroids from the stored Horizons answers.
//   2. Every orbit line the scene draws is in exactly one category, and no category lists a body
//      the scene does not draw.
//   3. Only planet and moon orbits are visible when the scene is built.
//   4. Each `show|hide <category> orbits` command changes only the lines of its category, and
//      `show orbits` and `hide orbits` change all of them.

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { ORBIT_CATEGORIES, ORBIT_CATEGORY_KEYS, ORBIT_BODIES, DEFAULT_VISIBLE_CATEGORIES,
    orbitCategory, orbitVisibleByDefault, categoryFromWord } from '../src/orbit-categories.mjs';
import { createController, orbitCategoryCommand, COMMANDS } from '../src/commands.mjs';
import { isMarkerBody } from '../src/body-radii.mjs';
import { BARYCENTRIC_SYSTEMS } from '../src/barycentric.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCES = JSON.parse(await readFile(join(ROOT, 'test', 'fixtures', 'orbit-categories', 'jpl-sources.json'), 'utf8'));
const MANIFEST = JSON.parse(await readFile(join(ROOT, 'data', 'horizons', 'manifest.json'), 'utf8'));

let failures = 0;
async function check(label, fn) {
    try { await fn(); console.log(`  ok   ${label}`); } catch (e) { failures++; console.log(`  FAIL ${label}\n       ${e.message}`); }
}

// Same rule as model_constructor.js: a row is drawn when its relative equatorial radius is
// positive, or (planet tables only) when it is a marker body (issue #128).
async function drawn(file, markers) {
    const [head, ...lines] = (await readFile(join(ROOT, 'data', file), 'utf8')).trim().split(/\r?\n/);
    const r = head.split(',').indexOf('Relative_Ecuatorial_Radius');
    return lines.map((l) => l.split(',')).filter((c) => Number(c[r]) > 0 || (markers && isMarkerBody(c[0]))).map((c) => c[0]);
}
const planets = await drawn('planets_run.csv', true);
const moons = await drawn('moons_run.csv', false);
const small = await drawn('dwarf_planets_run.csv', true);
const barycenterLabels = Object.values(BARYCENTRIC_SYSTEMS).map((s) => s.label);

async function horizonsHeader(name) {
    const entry = MANIFEST.tabulated.find((t) => t.name === name);
    assert.ok(entry, `${name} has no stored Horizons table`);
    return JSON.parse(await readFile(join(ROOT, 'data', 'horizons', entry.file), 'utf8')).header;
}

console.log('1. Categories from their sources');
await check('planet: the rows of data/planets_run.csv', () => {
    assert.deepEqual(ORBIT_CATEGORIES.planet, planets);
});
await check('moon: the drawn rows of data/moons_run.csv', () => {
    assert.deepEqual(ORBIT_CATEGORIES.moon, moons);
});
await check('dwarf planet: the bodies of JPL\'s dwarf planet table, and the Pluto-Charon barycenter\'s orbit', () => {
    assert.equal(SOURCES.dwarfPlanets.source, 'https://ssd.jpl.nasa.gov/planets/phys_par.html');
    assert.ok(SOURCES.dwarfPlanets.bodies.length > 0);
    for (const body of SOURCES.dwarfPlanets.bodies) assert.ok(small.includes(body), `${body} is in JPL's table but not drawn`);
    const expected = SOURCES.dwarfPlanets.bodies.slice();
    // The barycenter line is Pluto's system orbit around the Sun (src/barycentric.mjs).
    for (const [body, cfg] of Object.entries(BARYCENTRIC_SYSTEMS)) if (expected.includes(body)) expected.push(cfg.label);
    assert.deepEqual([...ORBIT_CATEGORIES['dwarf planet']].sort(), expected.sort());
});
await check('comet: every small body whose Horizons answer prints a comet\'s physical data, and no other', async () => {
    const comets = [];
    for (const body of small) if (/Comet physical/.test(await horizonsHeader(body))) comets.push(body);
    assert.deepEqual(ORBIT_CATEGORIES.comet, comets);
});
await check('asteroid: every other small body, each a minor planet in its Horizons answer', async () => {
    const dwarfs = SOURCES.dwarfPlanets.bodies;
    const rest = small.filter((b) => !dwarfs.includes(b) && !ORBIT_CATEGORIES.comet.includes(b));
    assert.deepEqual(ORBIT_CATEGORIES.asteroid, rest);
    // JPL uses "asteroid" for every minor planet, trans-Neptunian objects included.
    assert.equal(SOURCES.minorPlanet.source, 'https://ssd.jpl.nasa.gov/glossary/mp.html');
    assert.ok(SOURCES.minorPlanet.sentences.some((s) => /Asteroids and trans-Neptunian objects are considered minor planets/.test(s)));
    assert.ok(SOURCES.minorPlanet.sentences.some((s) => /asteroid.{1,3} to imply .{1,3}minor planet/.test(s)));
    for (const body of rest) {
        const header = await horizonsHeader(body);
        // A numbered minor planet: "Asteroid physical" data, or (Bennu's OSIRIS-REx table, which
        // prints none) a target name that starts with its minor planet number.
        assert.ok(/Asteroid physical/.test(header) || /Target body name: \d+ /.test(header), `${body} is not a minor planet in its Horizons answer`);
        assert.ok(!/Comet physical/.test(header), `${body} is a comet`);
    }
});

console.log('2. Every orbit line in one category');
await check('every drawn orbit line is in exactly one category, and every listed body is drawn', () => {
    const lines = [...planets, ...moons, ...small, ...barycenterLabels];
    assert.equal(new Set(ORBIT_BODIES).size, ORBIT_BODIES.length, 'a body is in two categories');
    assert.deepEqual([...ORBIT_BODIES].sort(), [...lines].sort());
    for (const body of lines) assert.ok(orbitCategory(body) !== null, body);
    assert.equal(orbitCategory('Sun'), null);
});

console.log('3. Lines shown when the page opens');
await check('only planet and moon orbits are visible by default', async () => {
    assert.deepEqual(DEFAULT_VISIBLE_CATEGORIES, ['planet', 'moon']);
    for (const body of ORBIT_BODIES) {
        assert.equal(orbitVisibleByDefault(body), ['planet', 'moon'].includes(orbitCategory(body)), body);
    }
    // The scene builder sets each orbit line's visibility from it, for both kinds of line.
    const source = await readFile(join(ROOT, 'src', 'model_constructor.js'), 'utf8');
    assert.match(source, /oscul\.visible = orbitVisibleByDefault\(barycentric \? barycentric\.label : Name\);/);
    assert.match(source, /bodyPath\.visible = orbitVisibleByDefault\(Name\);/);
});

console.log('4. Commands');
function scene() {
    const s = new THREE.Scene();
    for (const body of ORBIT_BODIES) {
        const o = new THREE.Object3D();
        o.name = 'OrbitOf' + body;
        o.visible = orbitVisibleByDefault(body);
        s.add(o);
    }
    const controller = createController({ scene: s, camera: new THREE.PerspectiveCamera(), cameraControls: {}, escala: 5,
        follow() {}, followed() { return null; }, mode: { get: () => 'normal', set: () => 'normal' },
        clock: { now: () => 0, set() {}, parse: Date.parse, describe: (ms) => new Date(ms).toISOString() } });
    const visible = () => ORBIT_BODIES.filter((b) => s.getObjectByName('OrbitOf' + b).visible);
    return { controller, visible };
}
await check('each category command changes only the lines of its category', () => {
    for (const key of ORBIT_CATEGORY_KEYS) {
        for (const word of [key, key + 's']) {
            const t = scene();
            const before = t.visible();
            assert.equal(t.controller.execute('show ' + word + ' orbits'), '\r\n ' + key + ' orbits shown');
            assert.deepEqual(t.visible(), [...new Set([...before, ...ORBIT_CATEGORIES[key]])].filter((b) => ORBIT_BODIES.includes(b))
                .sort((a, b) => ORBIT_BODIES.indexOf(a) - ORBIT_BODIES.indexOf(b)));
            assert.equal(t.controller.execute('hide ' + word + ' orbits'), '\r\n ' + key + ' orbits hidden');
            assert.deepEqual(t.visible(), before.filter((b) => !ORBIT_CATEGORIES[key].includes(b)));
        }
    }
});
await check('show orbits and hide orbits change every line', () => {
    const t = scene();
    t.controller.execute('show orbits');
    assert.deepEqual(t.visible(), ORBIT_BODIES);
    t.controller.execute('hide orbits');
    assert.deepEqual(t.visible(), []);
});
await check('the category forms are terminal commands, and other words are not categories', () => {
    for (const key of ORBIT_CATEGORY_KEYS) {
        assert.ok(COMMANDS.includes('hide ' + key + ' orbits') && COMMANDS.includes('show ' + key + ' orbits'), key);
    }
    for (const line of ['hide orbits', 'hide star orbits', 'hide planet orbit', 'Hide planet orbits', 'hide planet  orbits', 'show moon orbits ']) {
        assert.equal(orbitCategoryCommand(line), null, line);
    }
    assert.equal(categoryFromWord('dwarf planets'), 'dwarf planet');
    assert.equal(categoryFromWord('dwarfs'), null);
});

console.log(failures ? `${failures} orbit category check(s) failed` : 'Orbit category checks passed');
process.exit(failures ? 1 : 0);
