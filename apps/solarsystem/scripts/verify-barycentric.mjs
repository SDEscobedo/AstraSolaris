#!/usr/bin/env node
// Check how Pluto and Charon are drawn about their common barycenter (issue #166, src/barycentric.mjs).
//
//   pnpm test   (node scripts/verify-barycentric.mjs)
//
// Reference values: Horizons states of Pluto (999) and of the Pluto system barycenter (9), both
// relative to the Sun's center (500@10), at off-grid TDB instants, in
// test/fixtures/horizons-reference-states.json (written by scripts/fetch-horizons.mjs; queries
// stored there). Frame ecliptic of J2000.0, units au.
//
// Checks
//   1. The offset of Pluto from the barycenter (difference of the two tables) matches the same
//      difference of the Horizons reference states within 20 km (the two tables are each within
//      100 km; verify-ephemeris reports about 5 km for Pluto and 10 km for the barycenter).
//   2. Pluto's drawn position (barycenter table plus offset) is Pluto's own table.
//   3. Charon about the barycenter lies opposite Pluto, within 2 degrees, inside Charon's
//      validation window.
//   4. The orbit paths about the barycenter close within 1 % of their size, and outside the
//      coverage of the tables Pluto's path collapses to the barycenter.

import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEphemerides } from '../src/ephemeris.mjs';
import { BARYCENTRIC_SYSTEMS, barycenterOffset, systemPaths, add3, sub3 } from '../src/barycentric.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const readJson = async (p) => JSON.parse(await readFile(p, 'utf8'));
const AU_KM = 149597870.7; // from the Horizons footer: "1 au= 149597870.700 km"
const norm = (a) => Math.hypot(a[0], a[1], a[2]);
const km = (a) => norm(a) * AU_KM;
const angleDeg = (a, b) => Math.acos(Math.max(-1, Math.min(1, (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (norm(a) * norm(b))))) * 180 / Math.PI;

let failures = 0;
const check = (ok, msg) => { if (!ok) failures++; console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${msg}`); };

const eph = await loadEphemerides((f) => readJson(join(ROOT, 'data', 'horizons', f)));
const ref = await readJson(join(ROOT, 'test', 'fixtures', 'horizons-reference-states.json'));
const cfg = BARYCENTRIC_SYSTEMS.Pluto;

console.log('1. Pluto offset from the Pluto system barycenter vs Horizons');
const pluto = ref.bodies.Pluto.inside;
const bary = ref.bodies[cfg.barycenter].inside;
let worst = 0, minOff = Infinity, maxOff = 0;
for (const p of pluto) {
  const b = bary.find((s) => Math.abs(s.jdTdb - p.jdTdb) < 1e-6);
  if (!b) { check(false, `no barycenter reference at JD ${p.jdTdb}`); continue; }
  const expected = sub3(p.state.slice(0, 3), b.state.slice(0, 3));
  const model = barycenterOffset(eph, 'Pluto', p.jdTdb);
  if (model === null) { check(false, `no offset at JD ${p.jdTdb}`); continue; }
  worst = Math.max(worst, km(sub3(model, expected)));
  minOff = Math.min(minOff, km(expected)); maxOff = Math.max(maxOff, km(expected));
}
check(worst < 20, `max ${worst.toFixed(1)} km over ${pluto.length} instants (Horizons offset ${minOff.toFixed(0)} to ${maxOff.toFixed(0)} km)`);

console.log('2. Pluto drawn at its own center');
const jd = 2461406.5; // 2027-01-01 TDB, the epoch of the moon elements
const drawn = add3(eph.bodies[cfg.barycenter].stateAt(jd).r, barycenterOffset(eph, 'Pluto', jd));
check(km(sub3(drawn, eph.bodies.Pluto.stateAt(jd).r)) < 1e-6, 'barycenter table plus offset equals the Pluto table');

console.log('3. Charon opposite Pluto about the barycenter');
const win = eph.moonValidation.moons.Charon;
let worstAngle = 0, ratio = [Infinity, 0];
for (let t = win.startJdTdb; t <= win.stopJdTdb; t += 0.37) {
  const off = barycenterOffset(eph, 'Pluto', t);
  const charon = add3(eph.bodies.Charon.stateAt(t).r, off);
  worstAngle = Math.max(worstAngle, 180 - angleDeg(off, charon));
  const q = norm(off) / norm(charon);
  ratio = [Math.min(ratio[0], q), Math.max(ratio[1], q)];
}
check(worstAngle < 2, `max ${worstAngle.toFixed(2)} degrees from opposite, JD ${win.startJdTdb} to ${win.stopJdTdb} (distance ratio Pluto/Charon ${ratio[0].toFixed(3)} to ${ratio[1].toFixed(3)})`);

console.log('4. Orbit paths about the barycenter');
const paths = systemPaths(eph, 'Pluto', jd, 360);
check(paths !== null && paths.inside, `inside coverage, period ${paths.period.toFixed(4)} d`);
const close = (pts) => km(sub3(pts[0], pts[pts.length - 1])) / Math.max(...pts.map(km));
check(close(paths.body) < 0.01, `Pluto path closes within ${(100 * close(paths.body)).toFixed(2)} % of its size`);
check(close(paths.moons.Charon) < 0.01, `Charon path closes within ${(100 * close(paths.moons.Charon)).toFixed(2)} % of its size`);
const outside = systemPaths(eph, 'Pluto', 2464328.5, 360); // 2035-01-01 TDB, after the coverage
check(outside !== null && !outside.inside && outside.body.every((p) => norm(p) === 0), 'outside coverage, Pluto path collapses to the barycenter');

if (failures) { console.log(`\n${failures} barycentric check(s) failed`); process.exit(1); }
console.log('\nbarycentric checks passed');
