#!/usr/bin/env node
// Accuracy of the model's body positions against JPL Horizons (issue #24).
//
//   node scripts/verify-accuracy.mjs   (part of `npm test`; also runs before `npm run build`,
//                                       so CI and Netlify builds fail when it fails)
//
// Reference values: test/fixtures/horizons-accuracy-reference.json, written by
// `node scripts/fetch-horizons.mjs --accuracy`. The fixture stores the retrieval date and the exact
// Horizons query URL of every reference; the test itself runs offline.
//
// What is compared
//   The model's position of each planet and of the Moon at a UTC simulation instant, evaluated
//   the way the app places bodies: UTC -> TDB with the model's time scale (src/astra.js), then the
//   body's ephemeris at that TDB instant (UpdateBodyPositions in src/model_constructor.js), and
//   for the Moon's heliocentric position, Earth + Moon (src/illumination.mjs). Horizons evaluates
//   the same UTC instants (TIME_TYPE=UT) with its own UTC -> TDB conversion.
//   Frame: ecliptic of J2000.0 (ICRF); geometric positions (no light-time or aberration); au.
//   Origin: Sun center (500@10) for the planets, Earth center (500@399) for the Moon, and the Sun
//   center for the Moon's heliocentric position. Dates: 11 UTC instants from 2000-01-01 to
//   2030-12-31 inside the data coverage, both ends of coverage and both sides of a leap second.
//
// Tolerances are per comparison (TOLERANCE_KM below; also in SOLAR-SYSTEM-MODEL.md, "Verified position
// accuracy"). The use case is visual placement of bodies and of the Sun direction in the
// interactive model; they are not eclipse-, occultation- or navigation-grade claims.

import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEphemerides, SAMPLE_MODE } from '../src/ephemeris.mjs';
import { heliocentricState } from '../src/illumination.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURE = join(ROOT, 'test', 'fixtures', 'horizons-accuracy-reference.json');
const readJson = async (p) => JSON.parse(await readFile(p, 'utf8'));
// From the Horizons output footer: "1 au= 149597870.700 km".
const AU_KM = 149597870.7;

// Maximum position error (km) per comparison, at every reference date. These are the claims the
// gate makes; each is about 1.5 to 2 times the largest error measured at these dates and at the
// 42 off-grid TDB instants of scripts/verify-ephemeris.mjs (data retrieved 2026-12-10), so a
// regression in the data, interpolation, frame or time scale fails while the current model passes.
// A 1 s time-scale error alone moves Earth about 30 km along its orbit.
//   Bodies placed at their body center (Mercury, Venus, Earth, Mars, Moon) and giant-planet
//   barycenters (the point the scene places): cubic Hermite interpolation of the tabulated
//   Horizons states plus the model's UTC -> TDB conversion. All are within 100 km, the
//   visual-placement bound of the Moon (about 0.015 degrees as seen from Earth).
//   Giant-planet body centers: the scene places the system barycenter, not the planet. The bound
//   covers the unmodelled center offset and the difference between Horizons' satellite ephemeris
//   for the planet (e.g. ura184 for Uranus) and DE441 for its barycenter, as measured; it is a
//   stated approximation, not interpolation error. The breakdown is printed below.
const TOLERANCE_KM = {
  Mercury: 25,
  Venus: 75,
  Earth: 30,
  Moon: 100,
  'Moon (heliocentric)': 100,
  Mars: 50,
  'Jupiter barycenter': 20,
  'Saturn barycenter': 20,
  'Uranus barycenter': 20,
  'Neptune barycenter': 20,
  'Jupiter center': 300,
  'Saturn center': 400,
  'Uranus center': 2500,
  'Neptune center': 600,
};
// UTC -> TDB at the same instants against Horizons TDB-UT.
const TIME_TOLERANCE_S = 1e-3;

// The planets and the Moon must all be covered, at several dates, so the gate cannot shrink.
const REQUIRED = ['Mercury', 'Venus', 'Earth', 'Moon', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune'];
const MIN_DATES = 5;

let failures = 0;
const fail = (msg) => { failures++; console.log(`  FAIL ${msg}`); };
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const km = (a, b) => len(sub(a, b)) * AU_KM;

const eph = await loadEphemerides((f) => readJson(join(ROOT, 'data', 'horizons', f)));
const ref = await readJson(FIXTURE);
const { coverage } = eph.manifest;
console.log(`Reference: JPL Horizons API ${ref.apiVersion}, retrieved ${ref.retrieved} (queries in ${FIXTURE.slice(ROOT.length + 1)})`);
console.log(`Coverage ${coverage.start} .. ${coverage.stop} ${coverage.timeScale}; ${ref.instantsUtc.length} UTC instants ${ref.instantsUtc[0]} .. ${ref.instantsUtc.at(-1)}`);

/** Model position (au, ecliptic J2000) at a UTC instant, as the app evaluates it. */
function modelPosition(r, utc) {
  const t = eph.timeScale.fromUnixMs(Date.parse(utc));
  if (t.jdTdb < coverage.startJdTdb || t.jdTdb > coverage.stopJdTdb) fail(`${r.id} ${utc} is outside coverage`);
  if (r.heliocentric) {
    const h = heliocentricState(eph, r.body, t.jdTdb);
    if (h.modes.some((m) => m !== SAMPLE_MODE.TABULATED)) fail(`${r.id} ${utc} not from tabulated data (${h.modes})`);
    return h.r;
  }
  const body = eph.bodies[r.body];
  if (body.data.center.command !== r.center.command) fail(`${r.id}: model origin ${body.data.center.command}, reference ${r.center.command}`);
  const st = body.stateAt(t.jdTdb);
  if (st.mode !== SAMPLE_MODE.TABULATED) fail(`${r.id} ${utc} is ${st.mode}`);
  return st.r;
}

console.log('\nUTC -> TDB of the model vs Horizons TDB-UT');
let worstDt = 0, worstDtUtc = '';
for (const t of ref.tdbMinusUt.samples) {
  const d = Math.abs(eph.timeScale.fromUnixMs(Date.parse(t.utc)).tdbMinusUtc - t.tdbMinusUtSeconds);
  if (d > worstDt) { worstDt = d; worstDtUtc = t.utc; }
}
const timeOk = worstDt <= TIME_TOLERANCE_S && ref.tdbMinusUt.samples.length === ref.instantsUtc.length;
console.log(`  ${timeOk ? 'ok  ' : 'FAIL'} max ${(worstDt * 1000).toFixed(3)} ms (tol ${TIME_TOLERANCE_S * 1000} ms) at ${worstDtUtc}; ${ref.tdbMinusUt.samples.length} instants`);
if (!timeOk) failures++;

console.log('\nPosition error of the model against Horizons (km)');
const covered = new Set();
for (const r of ref.references) {
  const tol = TOLERANCE_KM[r.id];
  if (tol === undefined) { fail(`${r.id}: no tolerance defined`); continue; }
  if (!eph.bodies[r.body]) { fail(`${r.id}: body not in the model`); continue; }
  let worst = 0, worstUtc = '', sum = 0;
  for (const s of r.samples) {
    const d = km(modelPosition(r, s.utc), s.position);
    sum += d;
    if (d > worst) { worst = d; worstUtc = s.utc; }
  }
  const ok = worst <= tol && r.samples.length >= MIN_DATES;
  if (ok && r.point === eph.bodies[r.body].data.point && !r.heliocentric) covered.add(r.body);
  if (ok && r.heliocentric) covered.add(r.id);
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${r.id.padEnd(20)} max ${worst.toFixed(3).padStart(9)} km  mean ${(sum / r.samples.length).toFixed(3).padStart(9)} km  (tol ${tol} km) worst ${worstUtc}; ${r.samples.length} dates; ${r.target.name} from ${r.center.name}, ${r.target.source}`);
  if (!ok) failures++;
}
for (const b of [...REQUIRED, 'Moon (heliocentric)']) if (!covered.has(b)) fail(`${b}: no passing comparison at the point the model places`);
for (const id of Object.keys(TOLERANCE_KM)) if (!ref.references.some((r) => r.id === id)) fail(`${id}: tolerance without reference values`);

console.log('\n  Giant-planet body center vs the barycenter the scene places (informational, km)');
for (const o of ref.centerFromBarycenter || []) {
  const center = ref.references.find((r) => r.body === o.body && r.point === 'body center');
  const bary = ref.references.find((r) => r.body === o.body && r.point === 'system barycenter');
  let off = 0, mix = 0;
  for (const s of o.samples) {
    off = Math.max(off, len(s.position) * AU_KM);
    const c = center.samples.find((x) => x.utc === s.utc).position;
    const b = bary.samples.find((x) => x.utc === s.utc).position;
    // Center as Horizons gives it heliocentrically, minus (DE441 barycenter + satellite-ephemeris offset).
    mix = Math.max(mix, km(c, [b[0] + s.position[0], b[1] + s.position[1], b[2] + s.position[2]]));
  }
  console.log(`  ${o.body.padEnd(8)} center offset from barycenter (${o.target.source}) max ${off.toFixed(0).padStart(5)} km; ${o.target.source} vs ${bary.target.source} barycenter max ${mix.toFixed(0).padStart(5)} km`);
}

console.log(failures ? `\n${failures} check(s) failed` : '\nAll accuracy checks passed');
process.exit(failures ? 1 : 0);
