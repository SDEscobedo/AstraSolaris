#!/usr/bin/env node
// Check the data-coverage disclosure of the simulation panel and the terminal `date` command
// (issue #45), with the checked-in Horizons data.
//
//   node scripts/verify-position-sources.mjs   (part of pnpm test)
//
//   1. Inside coverage, bodies from the Horizons tables and the moons on an approximate orbit are
//      listed separately and the approximate moons are named in every text; the panel is not
//      shown as fully covered.
//   2. Outside coverage, the tabulated bodies are named as extrapolated and the moons stay
//      approximate.
//   3. Only tabulated bodies inside coverage gives the "covered" state; bodies without data are
//      named in the panel and counted in the terminal line.
//   4. The origin stated for every moon is the point its parent is drawn at in the scene
//      (issue #46): a system barycenter for Jupiter and Saturn, the body center for Earth and Mars.
//
// The body list is derived from the model tables the same way the scene creates bodies
// (rows with a positive equatorial radius), so a new body cannot be left out of the check.

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEphemerides, unixMsToJd } from '../src/ephemeris.mjs';
import { positionSources, describePositionSources, sceneOrigin } from '../src/position-sources.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const readJson = async (p) => JSON.parse(await readFile(p, 'utf8'));
const eph = await loadEphemerides((f) => readJson(join(ROOT, 'data', 'horizons', f)));

async function sceneBodies(file) {
  const [head, ...rows] = (await readFile(join(ROOT, 'data', file), 'utf8')).trim().split(/\r?\n/);
  const cols = head.split(',');
  const r = cols.indexOf('Relative_Ecuatorial_Radius');
  return rows.map((row) => row.split(',')).filter((c) => Number(c[r]) > 0).map((c) => c[0]);
}
const names = [
  ...await sceneBodies('planets_run.csv'), ...await sceneBodies('dwarf_planets_run.csv'), ...await sceneBodies('moons_run.csv'),
];
const elementMoons = eph.moonsMeta.moons.map((m) => m.name);
const tabulated = eph.manifest.tabulated.map((t) => t.name);
const jdOf = (iso) => eph.timeScale.fromUnixMs(Date.parse(iso)).jdTdb;

let failures = 0;
function check(label, fn) {
  try { fn(); console.log(`  ok   ${label}`); } catch (e) { failures++; console.log(`  FAIL ${label}\n       ${e.message}`); }
}

console.log(`Scene bodies (${names.length}): ${names.join(', ')}`);

console.log('\n1. Inside coverage (2026-12-10 00:00 UTC)');
const inside = describePositionSources(eph, names, jdOf('2026-12-10T00:00:00Z'));
check('moons on an element orbit are approximate, not tabulated', () => {
  const s = inside.sources;
  assert.ok(elementMoons.length > 0);
  for (const m of elementMoons.filter((n) => names.includes(n))) {
    assert.ok(s.approximate.includes(m), `${m} not approximate`);
    assert.ok(!s.tabulated.includes(m), `${m} listed as tabulated`);
  }
  assert.deepEqual(s.extrapolated, []);
  assert.deepEqual(s.missing, []);
  assert.deepEqual([...s.tabulated].sort(), names.filter((n) => tabulated.includes(n)).sort());
});
check("panel state is 'mixed', not 'covered'", () => assert.equal(inside.state, 'mixed'));
for (const [key, text] of Object.entries({ status: inside.status, brief: inside.brief, 'date line': inside.line })) {
  check(`${key} names every approximate moon`, () => {
    for (const m of inside.sources.approximate) assert.ok(text.includes(m), `${m} missing from: ${text}`);
    assert.match(text, /[Aa]pproximate|APPROXIMATE/);
  });
}
check('Horizons-table clause names only tabulated bodies', () => {
  const clause = inside.line.slice(0, inside.line.indexOf('APPROXIMATE'));
  assert.match(clause, /^Positions from JPL Horizons tables \(DE441, mar099, JPL#48, JPL#36, covered 2000-01-01 to 2031-01-01 TDB\): /);
  for (const m of inside.sources.approximate) assert.ok(!clause.includes(m), `${m} in the tables clause`);
  for (const b of inside.sources.tabulated) assert.ok(clause.includes(b), `${b} not in the tables clause`);
});
console.log('   status: ' + inside.status);
console.log('   brief:  ' + inside.brief);
console.log('   date:   ' + inside.line);

console.log('\n2. Outside coverage (2035-01-01 00:00 UTC)');
const after = describePositionSources(eph, names, jdOf('2035-01-01T00:00:00Z'));
check("state 'approximate'; tabulated bodies extrapolated from the stop boundary", () => {
  assert.equal(after.state, 'approximate');
  assert.deepEqual(after.sources.tabulated, []);
  assert.deepEqual([...after.sources.extrapolated].sort(), names.filter((n) => tabulated.includes(n)).sort());
  assert.match(after.status, /^Outside data coverage \(2000-01-01 to 2031-01-01 TDB\)\. APPROXIMATE \(two-body extrapolation from the Horizons state at 2031-01-01,/);
  assert.match(after.line, /^OUTSIDE DATA COVERAGE/);
});
check('moons stay approximate and named', () => {
  assert.deepEqual(after.sources.approximate, inside.sources.approximate);
  for (const t of [after.status, after.brief, after.line]) for (const m of after.sources.approximate) assert.ok(t.includes(m));
});
const before = describePositionSources(eph, names, unixMsToJd(Date.parse('1990-01-01T00:00:00Z')));
check('before coverage: extrapolated from the start boundary', () => {
  assert.equal(before.state, 'approximate');
  assert.match(before.status, /Horizons state at 2000-01-01,/);
});

console.log('\n3. Fully covered and missing bodies');
check("only tabulated bodies inside coverage: state 'covered', no approximation claimed", () => {
  const d = describePositionSources(eph, ['Earth', 'Moon', 'Mars'], jdOf('2026-12-10T00:00:00Z'));
  assert.equal(d.state, 'covered');
  assert.equal(d.brief, 'Positions from NASA JPL Horizons data.');
  assert.doesNotMatch(d.status + d.line, /APPROXIMATE/);
});
check('bodies without data are named in the panel and counted in the date line', () => {
  const d = describePositionSources(eph, ['Earth', 'Titan', 'Rhea'], jdOf('2026-12-10T00:00:00Z'));
  assert.equal(d.state, 'mixed');
  assert.deepEqual(positionSources(eph, ['Earth', 'Titan', 'Rhea'], 0).missing, ['Titan', 'Rhea']);
  assert.match(d.status, /No ephemeris data \(hidden\): Titan, Rhea\.$/);
  assert.match(d.brief, /No position data for: Titan, Rhea \(hidden\)\.$/);
  assert.match(d.line, /2 bodies without ephemeris data hidden\.$/);
});

console.log('\n4. Origin of each moon in the scene');
// The scene attaches each moon to its parent's system object (the "Moon of" column of
// moons_run.csv) and places that object at the point the parent's table describes (its Horizons
// target: body center or system barycenter). The stated origin has to be that point.
const moonParents = await (async () => {
  const [head, ...rows] = (await readFile(join(ROOT, 'data', 'moons_run.csv'), 'utf8')).trim().split(/\r?\n/);
  const cols = head.split(',');
  const r = cols.indexOf('Relative_Ecuatorial_Radius'), of = cols.indexOf('Moon of');
  return rows.map((row) => row.split(',')).filter((c) => Number(c[r]) > 0 && eph.bodies[c[0]]).map((c) => [c[0], c[of]]);
})();
check('every moon with data is checked, including the Galilean and Saturnian moons', () => {
  const checked = moonParents.map(([m]) => m);
  for (const m of ['Moon', 'Phobos', 'Deimos', 'Io', 'Europa', 'Ganymede', 'Callisto', 'Mimas', 'Enceladus', 'Tethys'])
    assert.ok(checked.includes(m), `${m} not checked`);
});
for (const [moon, parent] of moonParents) {
  const o = sceneOrigin(eph, moon);
  const drawnAt = eph.bodies[parent].data.target.name;
  check(`${moon.padEnd(9)} origin ${o.origin}${o.barycentric ? ' (data: ' + o.dataOrigin + ')' : ''}`, () => {
    assert.equal(o.origin, drawnAt, `${parent} is drawn at ${drawnAt}`);
    assert.equal(o.dataOrigin, eph.bodies[moon].data.center.name);
    assert.equal(o.barycentric, o.origin !== o.dataOrigin);
  });
}
check('planets keep the Sun center as origin', () => {
  for (const n of ['Earth', 'Mars', 'Jupiter', 'Saturn', 'Pluto']) {
    const o = sceneOrigin(eph, n);
    assert.equal(o.origin, 'Sun (10)');
    assert.equal(o.barycentric, false);
  }
});

console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
