#!/usr/bin/env node
// Check the ephemeris data and evaluation code against reference values from JPL Horizons.
//
//   pnpm test   (node scripts/verify-ephemeris.mjs)
//
// Reference values: test/fixtures/horizons-reference-states.json, written by
// `node scripts/fetch-horizons.mjs --validation` (queries stored in the fixture).
// Frame: ecliptic of J2000.0 (ICRF); origin as in each data file; time scale TDB; units au, au/d.
//
// Checks
//   1. Interpolated positions at off-grid instants inside 2000-01-01..2031-01-01 TDB are within
//      the per-body tolerance below.
//   2. A date inside coverage (2026-12-10) is served from tabulated data; dates outside are
//      flagged as extrapolated, and their deviation from Horizons is reported (no tolerance:
//      the model labels them approximate).
//   3. Osculating elements computed from the first tabulated state match the Horizons ELEMENTS
//      row for the same instant (validates the conversion and the stored GM).
//   4. UTC -> TDB matches Horizons TDB-UT within 1 ms.
//   5. The closest approach of Apophis to Earth on 2029-04-13, from the model's Apophis table (with
//      its 1-hour segment, issue #133) and Earth table, matches Horizons geocentric states
//      (test/fixtures/flyby/) within 20 km and 2 minutes.

import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEphemerides, elementsFromState, SAMPLE_MODE, TabulatedEphemeris } from '../src/ephemeris.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const readJson = async (p) => JSON.parse(await readFile(p, 'utf8'));
const AU_KM = 149597870.7; // from the Horizons footer: "1 au= 149597870.700 km"

// Interpolation tolerance inside coverage. Use case: visual placement of bodies and of the
// Sun direction in the interactive model (100 km is under 0.03 degrees of the Moon's direction
// from Earth). It is not an eclipse- or occultation-grade tolerance.
const TOLERANCE_KM = 100;

// Bodies the scene places at a system barycenter (used only to label the informational report).
// Pluto is drawn at its own center (999) since issue #140.
const BARYCENTER_BODIES = new Set(['Jupiter', 'Saturn', 'Uranus', 'Neptune']);

let failures = 0;
const fail = (msg) => { failures++; console.log(`  FAIL ${msg}`); };
const km = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) * AU_KM;
const jdIso = (jd) => new Date((jd - 2440587.5) * 86400000).toISOString().slice(0, 16);
const angleDiff = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

const eph = await loadEphemerides((f) => readJson(join(ROOT, 'data', 'horizons', f)));
const ref = await readJson(join(ROOT, 'test', 'fixtures', 'horizons-reference-states.json'));
const { coverage } = eph.manifest;
console.log(`Coverage ${coverage.start} .. ${coverage.stop} TDB (JD ${coverage.startJdTdb} .. ${coverage.stopJdTdb})`);

console.log('\n1. Interpolation error inside coverage (km)');
for (const [name, r] of Object.entries(ref.bodies)) {
  const body = eph.bodies[name];
  let worst = 0, worstJd = 0;
  for (const s of r.inside) {
    const got = body.stateAt(s.jdTdb);
    if (got.mode !== SAMPLE_MODE.TABULATED) fail(`${name} at JD ${s.jdTdb} not tabulated`);
    const d = km(got.r, s.state);
    if (d > worst) { worst = d; worstJd = s.jdTdb; }
  }
  const tol = TOLERANCE_KM;
  const ok = worst <= tol;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name.padEnd(8)} max ${worst.toFixed(3).padStart(9)} km (tol ${tol}) at ${jdIso(worstJd)} TDB, step ${body.step} d, ${r.inside.length} instants`);
  if (!ok) failures++;
}

console.log('\n2. Coverage of today and labelled extrapolation outside coverage');
const today = eph.timeScale.fromUnixMs(Date.UTC(2026, 11, 10));
for (const [name, body] of Object.entries(eph.bodies)) {
  if (!(body instanceof TabulatedEphemeris)) continue;
  const m = body.stateAt(today.jdTdb).mode;
  if (m !== SAMPLE_MODE.TABULATED) fail(`${name} on 2026-12-10 is ${m}`);
}
console.log(`  2026-12-10 00:00 UTC = JD ${today.jdTdb.toFixed(6)} TDB: all tabulated bodies served from covered data`);
console.log('  Deviation of the two-body extrapolation from Horizons (informational):');
for (const [name, r] of Object.entries(ref.bodies)) {
  const parts = r.outside.map((s) => {
    const got = eph.bodies[name].stateAt(s.jdTdb);
    if (got.mode !== SAMPLE_MODE.EXTRAPOLATED) fail(`${name} at JD ${s.jdTdb} should be extrapolated, got ${got.mode}`);
    const d = km(got.r, s.state);
    return `${jdIso(s.jdTdb).slice(0, 10)}: ${d < 1e5 ? d.toFixed(0) : d.toExponential(2)} km`;
  });
  console.log(`  ${name.padEnd(8)} ${parts.join(' | ')}`);
}

// Informational only (no tolerance). Each figure is the distance between the Horizons body-center
// position and the position the scene uses for that body. For the giant planets the scene uses the
// system barycenter, so the figure is the planet's physical center-barycenter offset plus the
// difference between the two Horizons sources (satellite ephemeris vs DE441). It is not interpolation
// error. scripts/verify-accuracy.mjs prints that breakdown separately.
console.log('\n   Distance between the Horizons body-center position and the position the scene uses (informational)');
console.log('   Jupiter, Saturn, Uranus and Neptune: scene position = system barycenter, so each figure includes the center-barycenter offset (giant planets: plus the source difference; see verify-accuracy.mjs)');
for (const [name, r] of Object.entries(ref.bodies)) {
  if (!r.bodyCenter) continue;
  let worst = 0;
  for (const s of r.bodyCenter.states) worst = Math.max(worst, km(eph.bodies[name].stateAt(s.jdTdb).r, s.state));
  const scene = BARYCENTER_BODIES.has(name) ? 'system barycenter' : 'scene position';
  console.log(`  ${name.padEnd(8)} max ${worst.toFixed(0)} km between ${r.bodyCenter.name} and the ${scene}, over ${r.bodyCenter.states.length} instants`);
}

console.log('\n3. State -> osculating elements vs Horizons ELEMENTS');
for (const [name, body] of Object.entries(eph.bodies)) {
  const chk = body.data.elementsCheck;
  if (!chk) continue;
  const s = body.interpolate(chk.jdTdb);
  const el = elementsFromState(s.r, s.v, body.mu);
  const dA = Math.abs(el.a - chk.A) / chk.A;
  const dE = Math.abs(el.e - chk.EC);
  const dI = Math.abs(el.i - chk.IN);
  const dNu = angleDiff(el.nu, chk.TA);
  // Node and periapsis angles are ill-conditioned for near-zero inclination (Earth), so the
  // combined longitude of periapsis is compared there.
  const dVarpi = angleDiff(el.om + el.w, chk.OM + chk.W);
  const ok = dA < 1e-7 && dE < 1e-7 && dI < 1e-6 && dNu < 1e-4 && dVarpi < 1e-4;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name.padEnd(8)} da/a ${dA.toExponential(1)}  de ${dE.toExponential(1)}  di ${dI.toExponential(1)}°  dν ${dNu.toExponential(1)}°  dϖ ${dVarpi.toExponential(1)}°`);
  if (!ok) failures++;
}

console.log('\n4. UTC -> TDB vs Horizons TDB-UT');
for (const s of ref.tdbMinusUt.samples) {
  const got = eph.timeScale.fromUnixMs(Date.parse(s.utc)).tdbMinusUtc;
  const d = Math.abs(got - s.tdbMinusUtSeconds);
  const ok = d < 1e-3;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${s.utc.slice(0, 19)}  model ${got.toFixed(6)} s  Horizons ${s.tdbMinusUtSeconds.toFixed(6)} s  diff ${(d * 1000).toFixed(3)} ms`);
  if (!ok) failures++;
}

console.log('\n5. Apophis closest approach to Earth, 2029-04-13 (issue #133)');
{
  const text = await readFile(join(ROOT, 'test/fixtures/flyby/apophis-geocentric-2029.txt'), 'utf8');
  const rows = text.slice(text.indexOf('$$SOE') + 5, text.indexOf('$$EOE')).trim().split('\n').map((l) => l.split(',').map((x) => x.trim()));
  let ref5 = { d: Infinity, jd: 0 };
  for (const r of rows) {
    const d = Math.hypot(Number(r[2]), Number(r[3]), Number(r[4]));
    if (d < ref5.d) ref5 = { d, jd: Number(r[0]) };
  }
  let model5 = { d: Infinity, jd: 0 };
  const first = Number(rows[0][0]), last = Number(rows[rows.length - 1][0]);
  for (let i = 0; first + i / 1440 <= last + 1e-9; i++) {
    const jd = first + i / 1440;
    const d = km(eph.bodies.Apophis.stateAt(jd).r, eph.bodies.Earth.stateAt(jd).r);
    if (d < model5.d) model5 = { d, jd };
  }
  const minuteIso = (jd) => new Date(Math.round((jd - 2440587.5) * 1440) * 60000).toISOString().slice(0, 16);
  const dKm = Math.abs(model5.d - ref5.d), dMin = Math.abs(model5.jd - ref5.jd) * 1440;
  const ok = dKm < 20 && dMin < 2;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} model ${model5.d.toFixed(1)} km at ${minuteIso(model5.jd)} TDB, Horizons ${ref5.d.toFixed(1)} km at ${minuteIso(ref5.jd)} TDB (difference ${dKm.toFixed(1)} km, ${dMin.toFixed(0)} min)`);
  if (!ok) failures++;
}

console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
