#!/usr/bin/env node
// Check the positions of the moons on two-body element orbits against JPL Horizons (issue #87).
//
//   node scripts/verify-moons.mjs           (part of pnpm test)
//   node scripts/verify-moons.mjs --write   rewrite data/horizons/moon-validation.json
//
// Phobos, Deimos, the Galilean moons, Mimas, Enceladus and Tethys have Horizons osculating
// elements relative to their parent's body equator of date (moons.json). The model rotates them
// to the ecliptic of J2000.0 with the parent's pole (poles.json). This script compares the model
// with Horizons positions of each moon relative to its parent, ecliptic of J2000.0, km:
//
//   1. Before/after table at 14 instants from 2000 to 2031 (test/fixtures/horizons-moon-reference.json):
//      "before" is the placement used until #87 (body-equator elements in a frame tilted like the
//      parent's displayed spin axis), "after" is the model now. Errors in km and as a fraction of
//      the moon's distance from its parent.
//   2. Validation window: around the elements epoch, the contiguous span of the Horizons positions
//      every 33 h within 400 days (test/fixtures/horizons-moon-dense.json) where the error is at
//      most TOLERANCE of the distance. The windows in data/horizons/moon-validation.json must be
//      exactly the ones computed here, and the model must label a moon 'validated' only inside it.
//   3. Every element moon has a pole and is in the ecliptic frame; at the elements epoch the
//      error is below the tolerance for every moon and smaller than before.
//
// Both fixtures and poles.json are written by `node scripts/fetch-horizons.mjs --poles`, which
// records the Horizons queries and the retrieval date.

import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEphemerides, ElementsEphemeris, SAMPLE_MODE, toScene, poleSceneAxis } from '../src/ephemeris.mjs';
import { moonProvenanceLines, replaceMoonSection, currentMoonSection } from './moon-provenance.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const readJson = async (p) => JSON.parse(await readFile(p, 'utf8'));
const AU_KM = 149597870.7; // km per au, as in the Horizons tables' header (data/horizons/*.json)
const TOLERANCE = 0.01; // 1 % of the moon's distance from its parent
const VALIDATION_FILE = join(ROOT, 'data', 'horizons', 'moon-validation.json');
const PROVENANCE_FILE = join(ROOT, 'data', 'horizons', 'PROVENANCE.md');
const FIT_HALF_SPAN_DAYS = 182.5; // scripts/fetch-horizons.mjs MOON_FIT
const WRITE = process.argv.includes('--write');

const eph = await loadEphemerides((f) => readJson(join(ROOT, 'data', 'horizons', f)));
const reference = await readJson(join(ROOT, 'test', 'fixtures', 'horizons-moon-reference.json'));
const dense = await readJson(join(ROOT, 'test', 'fixtures', 'horizons-moon-dense.json'));

// Displayed spin-axis tilt of each parent (data/planets_run.csv, column Obliquity, degrees), used
// by the placement before #87.
const csv = (await readFile(join(ROOT, 'data', 'planets_run.csv'), 'utf8')).trim().split(/\r?\n/);
const cols = csv[0].split(',');
const displayTilt = Object.fromEntries(csv.slice(1).map((r) => r.split(',')).map((c) => [c[0], Number(c[cols.indexOf('Obliquity')])]));

let failures = 0;
function check(label, fn) {
  try { fn(); console.log(`  ok   ${label}`); } catch (e) { failures++; console.log(`  FAIL ${label}\n       ${e.message}`); }
}

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const norm = (a) => Math.hypot(a[0], a[1], a[2]);
const afterKm = (name, jd) => eph.bodies[name].stateAt(jd).r.map((x) => x * AU_KM);

/** Placement before #87: body-equator elements in a scene frame rotated about scene X by the display tilt. */
function beforeKm(name, jd) {
  const body = eph.bodies[name];
  const plain = new ElementsEphemeris(body.data);
  const s = toScene(plain.stateAt(jd).r);
  const t = (displayTilt[body.pole.parent] > 0 ? displayTilt[body.pole.parent] : 0) * Math.PI / 180;
  const w = [s[0], s[1] * Math.cos(t) - s[2] * Math.sin(t), s[1] * Math.sin(t) + s[2] * Math.cos(t)];
  return [-w[0], w[2], w[1]].map((x) => x * AU_KM); // scene axes back to ecliptic (inverse of toScene)
}

const elementEntries = eph.moonsMeta.moons.filter((m) => eph.bodies[m.name] instanceof ElementsEphemeris);
const elementMoons = elementEntries.map((m) => m.name);
const fmtKm = (x) => Math.round(x).toLocaleString('en-US');
/** Calendar date of a JD on the TDB scale (whole days in the fixtures), for the table. */
const tdbDate = (jd) => new Date((jd - 2440587.5) * 86400000).toISOString().slice(0, 16).replace('T', ' ') + ' TDB';
const pct = (f) => (f * 100).toFixed(f < 0.001 ? 4 : 2) + ' %';

// 1. Before/after table
console.log('Moon positions relative to the parent, model minus Horizons (ecliptic of J2000.0):');
console.log('  moon       date               distance km   before km (fraction)        after km (fraction)');
const atEpoch = {};
for (const ref of reference.references) {
  if (!elementMoons.includes(ref.name)) continue;
  const epoch = eph.bodies[ref.name].epoch;
  for (const s of ref.states) {
    const want = s.state.slice(0, 3);
    const R = norm(want);
    const b = dist(beforeKm(ref.name, s.jdTdb), want);
    const a = dist(afterKm(ref.name, s.jdTdb), want);
    if (s.jdTdb === epoch) atEpoch[ref.name] = { before: b / R, after: a / R };
    console.log(`  ${ref.name.padEnd(10)} ${tdbDate(s.jdTdb).padEnd(18)} ${fmtKm(R).padStart(10)}   ${fmtKm(b).padStart(9)} (${pct(b / R).padStart(9)})   ${fmtKm(a).padStart(9)} (${pct(a / R).padStart(9)})`);
  }
}

// 2. Validation windows from the dense positions
function windowOf(moon) {
  const body = eph.bodies[moon.name];
  const rows = moon.rows.map(([jd, x, y, z]) => {
    const want = [x, y, z];
    const e = dist(afterKm(moon.name, jd), want);
    return { jd, e, f: e / norm(want) };
  });
  let i0 = 0;
  rows.forEach((r, i) => { if (Math.abs(r.jd - body.epoch) < Math.abs(rows[i0].jd - body.epoch)) i0 = i; });
  if (rows[i0].f > TOLERANCE) return null;
  let lo = i0, hi = i0;
  while (lo > 0 && rows[lo - 1].f <= TOLERANCE) lo--;
  while (hi < rows.length - 1 && rows[hi + 1].f <= TOLERANCE) hi++;
  const inside = rows.slice(lo, hi + 1);
  return {
    startJdTdb: rows[lo].jd,
    stopJdTdb: rows[hi].jd,
    limitedBySamples: { start: lo === 0, stop: hi === rows.length - 1 },
    maxErrorKm: Math.round(Math.max(...inside.map((r) => r.e))),
    maxErrorFraction: Number(Math.max(...inside.map((r) => r.f)).toPrecision(3)),
    samples: inside.length,
  };
}

const computed = {};
for (const moon of dense.moons) {
  if (elementMoons.includes(moon.name)) computed[moon.name] = windowOf(moon);
}

const validation = {
  kind: 'moon-validation-windows',
  generator: 'node scripts/verify-moons.mjs --write',
  issue: 87,
  tolerance: { fractionOfDistance: TOLERANCE, text: 'position error at most 1 % of the moon\'s distance from its parent' },
  method: 'Model position (Horizons osculating elements at one epoch, two-body propagation, rotated from the parent\'s body equator of date to the ecliptic of J2000.0 with the parent\'s pole in poles.json) compared with Horizons geometric positions relative to the parent\'s body center, ecliptic of J2000.0, every 33 h within 400 days of the elements epoch. The window is the contiguous run of samples around the epoch within the tolerance; dates outside it are labelled approximate. A window that reaches the end of the samples (limitedBySamples) may extend further but was not checked there.',
  reference: { file: 'test/fixtures/horizons-moon-dense.json', retrieved: dense.retrieved, step: '33 h', halfSpanDays: 400 },
  moons: {},
};
for (const [name, w] of Object.entries(computed)) if (w) validation.moons[name] = w;

const provenanceLines = moonProvenanceLines({
  moons: eph.moonsMeta.moons, poles: eph.poles, validation, epochJd: eph.moonsMeta.moons[0].epochJdTdb, fitHalfSpanDays: FIT_HALF_SPAN_DAYS,
});
if (WRITE) {
  await writeFile(VALIDATION_FILE, JSON.stringify(validation, null, 2) + '\n');
  await writeFile(PROVENANCE_FILE, replaceMoonSection(await readFile(PROVENANCE_FILE, 'utf8'), provenanceLines));
  console.log(`Wrote ${VALIDATION_FILE} and the moon section of ${PROVENANCE_FILE}`);
}

console.log(`Validation windows (error at most ${TOLERANCE * 100} % of the distance, samples every 33 h within 400 d of the epoch):`);
for (const name of elementMoons) {
  const w = computed[name];
  const epoch = eph.bodies[name].epoch;
  if (!w) { console.log(`  ${name.padEnd(10)} none (error above the tolerance at the epoch)`); continue; }
  const edge = (lim) => (lim ? ' (end of samples)' : '');
  console.log(`  ${name.padEnd(10)} ${(w.startJdTdb - epoch).toFixed(1)}${edge(w.limitedBySamples.start)} to +${(w.stopJdTdb - epoch).toFixed(1)}${edge(w.limitedBySamples.stop)} days from the epoch; max ${fmtKm(w.maxErrorKm)} km (${pct(w.maxErrorFraction)})`);
}

// 3. Checks
check('every element moon has its parent\'s pole and is in the ecliptic frame', () => {
  for (const name of elementMoons) {
    const b = eph.bodies[name];
    assert.ok(b.pole, `${name} has no pole`);
    assert.equal(b.frame, 'ecliptic', `${name} frame`);
  }
});

check('every element moon has Horizons reference states and dense positions', () => {
  for (const name of elementMoons) {
    assert.ok(reference.references.some((r) => r.name === name), `${name} not in the reference fixture`);
    assert.ok(dense.moons.some((m) => m.name === name), `${name} not in the dense fixture`);
  }
});

check(`at the elements epoch every moon is within ${TOLERANCE * 100} % and closer than before`, () => {
  for (const name of elementMoons) {
    const e = atEpoch[name];
    assert.ok(e, `${name}: no reference state at the epoch`);
    assert.ok(e.after <= TOLERANCE, `${name}: ${pct(e.after)} at the epoch`);
    assert.ok(e.after < e.before, `${name}: after ${pct(e.after)} not below before ${pct(e.before)}`);
  }
});

check('the parent pole of each moon\'s elements (pole in scene axes) is the normal of its body-equator frame', () => {
  // The angle between a moon's orbit normal and its parent's pole must be the elements' inclination
  // to the body equator (IN). The drawn spin axes use the IAU model instead (issue #116).
  for (const name of elementMoons) {
    const b = eph.bodies[name];
    const axis = poleSceneAxis(b.pole, b.pole.obliquityArcsec, b.epoch);
    const W = toScene(b.elementsAt(b.epoch).W);
    const deg = Math.acos(Math.max(-1, Math.min(1, axis[0] * W[0] + axis[1] * W[1] + axis[2] * W[2]))) * 180 / Math.PI;
    assert.ok(Math.abs(deg - b.data.elements.IN) < 1e-6, `${name}: ${deg} deg vs IN ${b.data.elements.IN}`);
  }
});

const stored = WRITE ? validation : await readJson(VALIDATION_FILE);
check('moon-validation.json holds exactly the windows computed from the Horizons positions', () => {
  assert.equal(stored.tolerance.fractionOfDistance, TOLERANCE);
  assert.deepEqual(stored.moons, validation.moons);
});

const provenanceText = await readFile(PROVENANCE_FILE, 'utf8');
check('PROVENANCE.md states the poles, tolerance and windows of the data files', () => {
  assert.equal(currentMoonSection(provenanceText), provenanceLines.join('\n') + '\n');
});

check("the model labels a moon 'validated' only inside its window, 'approximate' outside", () => {
  for (const name of elementMoons) {
    const b = eph.bodies[name];
    const w = stored.moons[name];
    const mode = (jd) => b.stateAt(jd).mode;
    if (!w) { assert.equal(mode(b.epoch), SAMPLE_MODE.APPROXIMATE, name); continue; }
    assert.equal(mode(w.startJdTdb), SAMPLE_MODE.VALIDATED, `${name} at window start`);
    assert.equal(mode(w.stopJdTdb), SAMPLE_MODE.VALIDATED, `${name} at window stop`);
    assert.equal(mode(w.startJdTdb - 1e-6), SAMPLE_MODE.APPROXIMATE, `${name} before the window`);
    assert.equal(mode(w.stopJdTdb + 1e-6), SAMPLE_MODE.APPROXIMATE, `${name} after the window`);
  }
});

check('every dense sample inside a stored window is within the tolerance', () => {
  for (const moon of dense.moons) {
    const w = stored.moons[moon.name];
    if (!w) continue;
    for (const [jd, x, y, z] of moon.rows) {
      if (jd < w.startJdTdb || jd > w.stopJdTdb) continue;
      const want = [x, y, z];
      const f = dist(afterKm(moon.name, jd), want) / norm(want);
      assert.ok(f <= TOLERANCE, `${moon.name} at JD ${jd}: ${pct(f)}`);
    }
  }
});

if (failures) {
  console.log(`${failures} moon check(s) failed`);
  process.exit(1);
}
console.log('Moon checks passed');
