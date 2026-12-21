#!/usr/bin/env node
// Check the closest approach of an imported trajectory (issue #72, src/closest-approach.mjs,
// docs/trajectory-import.md "Closest approach").
//
//   node scripts/verify-closest-approach.mjs   (part of pnpm test)
//
// Validated event: the Juno (NAIF -61) Earth flyby of 2013-10-09. Fixtures in
// test/fixtures/trajectory/closest-approach/ (retrieved with curl on 2026-12-12; queries, published
// values and sources in juno-earth-flyby-2013-event.json):
//   - juno-ecliptic-earth-km-tdb-1min.txt  Horizons, Earth-centered, every minute 18:20-20:20 TDB,
//     converted to test/fixtures/trajectory/juno-earth-flyby-2013-1min.csv (astra-trajectory/1)
//   - juno-ecliptic-earth-km-tdb-1s.txt    Horizons, Earth-centered, every second 19:15-19:30 TDB
//   - physical-<id>.txt                    Horizons physical data (mean radii, src/body-radii.mjs)
//   - pds-imaging-juno-mission.html         the NASA page with the published time and altitude
//
//   1. Fixtures and provenance: the trajectory file is the converter output of the stored
//      response, the bundled copy equals it, the published quote is on the stored page, and each
//      mean radius is the value printed by Horizons.
//   2. Reference: the closest approach computed directly from the 1-second Horizons table.
//   3. The app's path (parse -> transform -> closest approach) on the 1-minute file against (a) the
//      1-second reference and (b) the published time and altitude, each with its tolerance.
//   4. Other samplings and origins of the same flyby, with their measured deviations.
//   5. The method on synthetic trajectories with an exact answer, boundaries and refusals.
//   6. Documentation.

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEphemerides, jdToUnixMs } from '../src/ephemeris.mjs';
import { parseTrajectory } from '../src/trajectory.mjs';
import { prepareTrajectory, AU_KM, OBLIQUITY_ARCSEC } from '../src/trajectory-transform.mjs';
import { closestApproach, closestApproachBodies, describeClosestApproach, TIME_TOLERANCE_S, GRID_PER_INTERVAL } from '../src/closest-approach.mjs';
import { MEAN_RADII, radiusQuery } from '../src/body-radii.mjs';
import { horizonsToTrajectory } from './horizons-to-trajectory.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const FIX = join(ROOT, 'test', 'fixtures', 'trajectory');
const CA = join(FIX, 'closest-approach');
const read = (p) => readFile(p, 'utf8');

// Tolerances. Reasons in docs/trajectory-import.md, "Closest approach", and below.
const TOL = {
  // (a) 1-minute file through the app vs the 1-second Horizons reference. Cubic Hermite with a
  // 1-minute step: the #70 checks measured 52 m at a 2-minute step, which scales with h^4 to about
  // 3 m, which is a fraction of a millisecond along the 14.9 km/s track. 10 m is about 3 x the
  // measured 3.2 m, 10 ms about 10 x the measured 1 ms, and 100 mm/s about 3 x the measured
  // 33 mm/s. UTC adds the model's TDB - UTC, within 1 ms of Horizons (scripts/verify-accuracy.mjs).
  refTimeS: 0.01, refDistanceKm: 0.01, refSpeedKmS: 1e-4,
  // (b) Published: "about 559 km at 19:21 UT" (NASA PDS Imaging Node).
  //   Time: a minute that may be rounded (19:20:30 to 19:21:30) or truncated (19:21:00 to
  //   19:22:00); the check accepts the union of both readings.
  //   Altitude: 0.5 km for rounding to 1 km, plus the spread of plausible reference surfaces,
  //   which the page does not state: from Earth's mean radius (6371.01 km, used by the model) to
  //   its equatorial radius (6378.137 km), 7.127 km. Total 7.6 km.
  pubEarliestUtc: '2013-10-09T19:20:30Z', pubLatestUtc: '2013-10-09T19:22:00Z', pubAltitudeKm: 7.6,
  // Bundled 10-minute example vs the reference: about 2 x the measured 4.0 s, 10.8 km, 0.072 km/s.
  // These are the interpolation errors of 10-minute samples at a 15 km/s flyby (the #70 checks
  // measured 10.7 km and 21.2 km of position error on the intervals around closest approach).
  coarseTimeS: 8, coarseDistanceKm: 22, coarseSpeedKmS: 0.15,
  // 1-minute positions only (cubic Lagrange): about 3 x the measured 5.7 ms and 28 m.
  lagrangeTimeS: 0.02, lagrangeDistanceKm: 0.1,
  // Heliocentric 1-minute file vs the model's Earth: the model's Earth error enters. 30 km is the
  // Earth tolerance of scripts/verify-accuracy.mjs; along the 14.9 km/s track that is 2 s.
  helioTimeS: 2.5, helioDistanceKm: 30,
  // Barycentric 1-minute file vs the same file built from the heliocentric one: only the model's
  // Sun-from-barycenter table error (0.64 m measured at these instants in
  // scripts/verify-trajectory-transform.mjs) and the averaging of the offset (0.2 m spread) remain.
  baryDistanceKm: 0.005,
  // Synthetic straight lines: cubic Hermite and Lagrange reproduce linear motion exactly, so only
  // the search tolerance (1 ms) and rounding remain.
  exactTimeS: 2 * TIME_TOLERANCE_S, exactDistanceKm: 1e-6,
};

const event = JSON.parse(await read(join(CA, 'juno-earth-flyby-2013-event.json')));
const eph = await loadEphemerides(async (f) => JSON.parse(await read(join(ROOT, 'data', 'horizons', f))));
const hzFile = (name) => event.horizons.files.find((f) => f.file === name);
const MIN_FILE = 'juno-ecliptic-earth-km-tdb-1min.txt', SEC_FILE = 'juno-ecliptic-earth-km-tdb-1s.txt';
const minResponse = await read(join(CA, MIN_FILE));
const secResponse = await read(join(CA, SEC_FILE));
const csv1min = await read(join(FIX, 'juno-earth-flyby-2013-1min.csv'));
const csv10min = await read(join(FIX, 'juno-earth-flyby-2013.csv'));
const docText = await read(join(ROOT, 'docs', 'trajectory-import.md'));

let failures = 0;
async function check(label, fn) {
  try { await fn(); console.log(`  ok   ${label}`); } catch (e) { failures++; console.log(`  FAIL ${label}\n       ${e.message}`); }
}
/** "2013-10-09T19:22:32.0353" (UTC-like calendar text, any number of decimals) -> ms since 1970. */
const textMs = (t) => Date.parse(t.slice(0, 19) + 'Z') + Number('0' + t.slice(19)) * 1000;
const info = (text) => console.log(`       ${text}`);
const f3 = (x) => x.toFixed(3);
const iso = (ms) => new Date(ms).toISOString();

/** The app's path: text -> parseTrajectory -> prepareTrajectory -> closestApproach. */
function appClosest(text, body = 'Earth') {
  const parsed = parseTrajectory(text);
  assert.deepEqual(parsed.errors, [], JSON.stringify(parsed.errors));
  const { trajectory, errors } = prepareTrajectory(parsed, eph);
  assert.deepEqual(errors, [], JSON.stringify(errors));
  const c = closestApproach(trajectory, eph, body);
  return { trajectory, ...c };
}

// ---------------------------------------------------------------------------------------------
console.log('1. Fixtures and provenance');

await check('the Horizons responses are Earth-centered geometric Juno states in the ecliptic, TDB', () => {
  for (const text of [minResponse, secResponse]) {
    assert.match(text, /Target body name: Juno \(spacecraft\) \(-61\)\s+\{source: Juno_merged\}/);
    assert.match(text, /Center body name: Earth \(399\)/);
    assert.match(text, /Center-site name: BODY CENTER/);
    assert.match(text, /Output type\s+: GEOMETRIC cartesian states/);
    assert.match(text, /Reference frame : Ecliptic of J2000\.0/);
    assert.match(text, /Output units\s+: KM-S/);
    assert.match(text, /JDTDB/);
    assert.match(text, /Ephemeris \/ API_USER \w{3} Dec 12 [\d:]+ 2026/);
    assert.match(text, new RegExp(`IAU76 obliquity of ${OBLIQUITY_ARCSEC} arcseconds`));
  }
  assert.match(secResponse, /Step-size\s+: 900 steps/);
  assert.match(secResponse, /delta-T/);
});

await check('the 1-minute fixture is the converter output of the stored response, and the bundled copy equals it', async () => {
  const converted = horizonsToTrajectory(minResponse, { query: hzFile(MIN_FILE).query, retrieved: event.retrieved });
  assert.equal(csv1min, converted);
  assert.equal(await read(join(ROOT, 'data', 'trajectories', 'juno-earth-flyby-2013-1min.csv')), csv1min);
});

await check('the published quote is on the stored NASA page', async () => {
  const pub = event.published.find((p) => p.use === 'reference');
  const page = (await read(join(CA, pub.file))).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
  assert.ok(page.includes(pub.quote), 'quote not found in ' + pub.file);
  assert.ok(pub.quote.includes(`about ${pub.altitudeKm} km at ${pub.timeUtc.slice(11)} UT`));
});

await check('each mean radius is the value printed in the stored Horizons physical data', async () => {
  for (const [name, r] of Object.entries(MEAN_RADII)) {
    const text = await read(join(CA, `physical-${r.naifId}.txt`));
    assert.ok(text.includes(r.printed), `${name}: "${r.printed}" not in physical-${r.naifId}.txt`);
    const m = /=\s*([\d.]+)(?:\+-([\d.]+))?$/.exec(r.printed);
    assert.equal(Number(m[1]), r.km, name);
    assert.equal(m[2] === undefined ? null : Number(m[2]), r.uncertaintyKm, name);
    assert.ok(radiusQuery(r.naifId).startsWith('https://ssd.jpl.nasa.gov/api/horizons.api?'));
    // Only bodies the closest approach can use carry a radius.
    assert.ok(closestApproachBodies(eph).includes(name), name);
  }
  assert.equal(hzFile('physical-399.txt').query, radiusQuery(399));
});

// ---------------------------------------------------------------------------------------------
console.log('2. Reference: closest approach from the 1-second Horizons table');

const rows = secResponse.split('$$SOE')[1].split('$$EOE')[0].trim().split('\n').map((l) => l.split(',').map((s) => s.trim()));
const R = rows.map((f) => ({ jd: Number(f[0]), cal: f[1], tdbMinusUt: Number(f[2]), r: f.slice(3, 6).map(Number), v: f.slice(6, 9).map(Number) }));
const len = (a) => Math.hypot(a[0], a[1], a[2]);
let k = 0;
R.forEach((x, i) => { if (len(x.r) < len(R[k].r)) k = i; });
const d3 = [len(R[k - 1].r), len(R[k].r), len(R[k + 1].r)];
const curv = d3[0] - 2 * d3[1] + d3[2];
const offS = (d3[0] - d3[2]) / (2 * curv);                   // rows are 1 s apart
const ref = {
  jdTdb: R[k].jd + offS / 86400,
  distanceKm: d3[1] - (d3[0] - d3[2]) ** 2 / (8 * curv),
  speedKmS: len(R[k].v) + (len(R[k + 1].v) - len(R[k].v)) * offS,
  tdbMinusUt: R[k].tdbMinusUt,
};
ref.utcMs = jdToUnixMs(ref.jdTdb) - ref.tdbMinusUt * 1000;
const rr = R.map((x) => (x.r[0] * x.v[0] + x.r[1] * x.v[1] + x.r[2] * x.v[2]) / len(x.r));

await check('the minimum is inside the table, and the parabola and the range-rate zero agree within 1 ms', () => {
  assert.equal(R.length, 901);
  assert.ok(k > 0 && k < R.length - 1);
  const i = rr[k] <= 0 ? k : k - 1;
  assert.ok(rr[i] <= 0 && rr[i + 1] > 0);
  const zeroS = i - k + -rr[i] / (rr[i + 1] - rr[i]);
  assert.ok(Math.abs(zeroS - offS) < 1e-3, `${zeroS} vs ${offS}`);
  info(`Horizons: ${R[k].cal} TDB row + ${offS.toFixed(4)} s; distance ${ref.distanceKm.toFixed(5)} km; speed ${ref.speedKmS.toFixed(5)} km/s; TDB - UT ${ref.tdbMinusUt} s`);
});

await check('the stored Horizons-derived closest approach is the one recomputed here', () => {
  const h = event.horizonsClosestApproach;
  assert.ok(Math.abs(h.jdTdb - ref.jdTdb) < 1e-9, 'jdTdb');
  assert.ok(Math.abs(h.distanceKm - ref.distanceKm) < 1e-5, 'distanceKm');
  assert.ok(Math.abs(h.altitudeAboveMeanRadiusKm - (ref.distanceKm - MEAN_RADII.Earth.km)) < 1e-5, 'altitude');
  assert.ok(Math.abs(h.speedKmS - ref.speedKmS) < 1e-5, 'speedKmS');
  assert.equal(h.tdbMinusUtS, ref.tdbMinusUt);
  assert.ok(Math.abs(textMs(h.tdb) - jdToUnixMs(ref.jdTdb)) < 0.1, 'tdb text');
  assert.ok(Math.abs(textMs(h.utc) - ref.utcMs) < 0.1, 'utc text');
});

await check("the model's TDB - UTC at the event matches Horizons TDB - UT within 1 ms", () => {
  const model = eph.timeScale.fromUnixMs(ref.utcMs).tdbMinusUtc;
  assert.ok(Math.abs(model - ref.tdbMinusUt) < 1e-3, `${model} vs ${ref.tdbMinusUt}`);
  info(`model ${model.toFixed(6)} s, Horizons ${ref.tdbMinusUt} s`);
});

// ---------------------------------------------------------------------------------------------
console.log('3. The app path on the 1-minute file: (a) against the reference, (b) against the published values');

const app = appClosest(csv1min);
const a = app.result;

await check('(a) time, distance, altitude and speed agree with the 1-second Horizons reference', () => {
  assert.equal(app.ok, true);
  const dt = (a.jdTdb - ref.jdTdb) * 86400, dUtc = (a.utcMs - ref.utcMs) / 1000;
  const dd = a.distanceKm - ref.distanceKm, dv = a.speedKmS - ref.speedKmS;
  info(`app: ${iso(jdToUnixMs(a.jdTdb)).replace('Z', ' TDB')} = ${iso(a.utcMs).replace('Z', ' UTC')}, ${a.distanceKm.toFixed(5)} km, altitude ${a.altitudeKm.toFixed(3)} km, ${a.speedKmS.toFixed(5)} km/s`);
  info(`deviation: TDB ${(dt * 1000).toFixed(2)} ms, UTC ${(dUtc * 1000).toFixed(2)} ms, distance ${(dd * 1000).toFixed(2)} m, speed ${(dv * 1e6).toFixed(1)} mm/s`);
  assert.ok(Math.abs(dt) <= TOL.refTimeS, `TDB ${dt} s`);
  assert.ok(Math.abs(dUtc) <= TOL.refTimeS, `UTC ${dUtc} s`);
  assert.ok(Math.abs(dd) <= TOL.refDistanceKm, `distance ${dd} km`);
  assert.ok(Math.abs(a.altitudeKm - (ref.distanceKm - 6371.01)) <= TOL.refDistanceKm, 'altitude');
  assert.ok(Math.abs(dv) <= TOL.refSpeedKmS, `speed ${dv} km/s`);
  assert.equal(a.radius.km, 6371.01);
  assert.equal(a.mode, 'interpolated');
  assert.equal(a.interpolation, 'cubic-hermite');
  assert.equal(a.atBoundary, false);
  assert.equal(a.localMinima, 1);
  assert.equal(a.sameOrigin, true);
  assert.ok(Math.abs(a.rangeRateKmS) < 1e-4, 'range rate is zero at the minimum');
});

await check('(b) the time and altitude agree with the published NASA values', () => {
  const pub = event.published.find((p) => p.use === 'reference');
  const lo = Date.parse(TOL.pubEarliestUtc), hi = Date.parse(TOL.pubLatestUtc);
  const vsMinute = (a.utcMs - Date.parse(pub.timeUtc + 'Z')) / 1000;
  const dAlt = a.altitudeKm - pub.altitudeKm;
  info(`published "${pub.quote}"`);
  info(`model ${iso(a.utcMs)}: ${vsMinute.toFixed(1)} s after ${pub.timeUtc} UTC; altitude ${f3(a.altitudeKm)} km above the mean radius, ${dAlt >= 0 ? '+' : ''}${f3(dAlt)} km from ${pub.altitudeKm} km`);
  assert.ok(a.utcMs >= lo && a.utcMs < hi, `UTC ${iso(a.utcMs)} outside ${TOL.pubEarliestUtc} to ${TOL.pubLatestUtc}`);
  assert.ok(Math.abs(dAlt) <= TOL.pubAltitudeKm, `altitude ${dAlt} km`);
});

await check('reference surfaces and the other agency figures, for the deviation report', async () => {
  const phys = await read(join(CA, 'physical-399.txt'));
  const eq = Number(/Equ\. radius, km\s*=\s*([\d.]+)/.exec(phys)[1]);
  const flat = /Flattening\s*=\s*1\/([\d.]+)/.exec(phys)[1];
  const f = 1 / Number(flat);
  // Sub-spacecraft geocentric latitude on the J2000 equator (precession since 2000 neglected:
  // it changes the ellipsoid radius here by metres). Rotate the ecliptic position to the ICRF.
  const s = app.trajectory.stateAt(a.jdTdb), e = eph.bodies.Earth.stateAt(a.jdTdb);
  const rel = [0, 1, 2].map((i) => (s.r[i] - e.r[i]) * AU_KM);
  const eps = OBLIQUITY_ARCSEC / 3600 * Math.PI / 180;
  const lat = Math.asin((Math.sin(eps) * rel[1] + Math.cos(eps) * rel[2]) / len(rel));
  const b = eq * (1 - f);
  const ellipsoid = eq * b / Math.hypot(b * Math.cos(lat), eq * Math.sin(lat));
  assert.ok(Math.abs(eq - MEAN_RADII.Earth.km - 7.127) < 1e-3, 'the altitude tolerance uses this spread');
  info(`altitude above: mean radius ${f3(a.altitudeKm)} km; ellipsoid (a = ${eq} km, f = 1/${flat}) at geocentric latitude ${(lat * 180 / Math.PI).toFixed(2)} deg ${f3(a.distanceKm - ellipsoid)} km; equatorial radius ${f3(a.distanceKm - eq)} km`);
  for (const p of event.published.filter((x) => x.use !== 'reference')) {
    info(`${p.use}: ${p.title}: ${p.altitudeKm} km (${(p.altitudeKm - a.altitudeKm).toFixed(1)} km from the model)`);
  }
  const unused = event.published.find((p) => p.use === 'not used');
  assert.ok(Math.abs(unused.altitudeKm - a.altitudeKm) > 50, 'the unused figure is the one that disagrees');
});

await check('the readout gives the same values, with the interpolation used', () => {
  const lines = describeClosestApproach(a, app.trajectory, 'Juno (spacecraft) · imported');
  const text = lines.join('\n');
  assert.match(text, /^Closest approach of Juno \(spacecraft\) · imported to Earth \(center\), within its samples 2013-10-09 18:20:00\.000 TDB to 2013-10-09 20:20:00\.000 TDB:/);
  assert.match(text, /Time: 2013-10-09 19:22:32\.03\d TDB = 2013-10-09 19:21:24\.85\d UTC \(TDB − UTC 67\.182 s; JD 2456575\.307315\d\d TDB\)/);
  assert.match(text, /Distance from Earth's center: 6 932\.48\d km · altitude above the mean radius \(6371\.01 km, JPL Horizons\): 561\.47\d km/);
  assert.match(text, /Relative speed: 14\.930\d km\/s/);
  assert.match(text, /Interpolation: cubic Hermite \(positions and velocities\), interpolated between sample 63 of 121 \(line 78\) and sample 64\./);
  assert.match(text, /the file's own Earth-centered samples \(the model's Earth ephemeris cancels\)/);
  assert.match(text, new RegExp(`Method: .*${GRID_PER_INTERVAL - 1} evenly spaced instants.*golden-section.*1 ms`));
});

// ---------------------------------------------------------------------------------------------
console.log('4. Other samplings and origins of the same flyby');

await check('the bundled 10-minute example: coarse sampling, within its own tolerance of the reference', () => {
  const c = appClosest(csv10min).result;
  const dt = (c.jdTdb - ref.jdTdb) * 86400, dd = c.distanceKm - ref.distanceKm, dv = c.speedKmS - ref.speedKmS;
  info(`10-minute samples: ${iso(c.utcMs)}, ${f3(c.distanceKm)} km (altitude ${f3(c.altitudeKm)} km); deviation ${dt.toFixed(2)} s, ${f3(dd)} km, ${dv.toFixed(4)} km/s`);
  assert.ok(Math.abs(dt) <= TOL.coarseTimeS && Math.abs(dd) <= TOL.coarseDistanceKm && Math.abs(dv) <= TOL.coarseSpeedKmS);
  assert.equal(c.mode, 'interpolated');
});

await check('the 1-minute file without velocities (cubic Lagrange): no speed, small deviation', () => {
  const noVel = csv1min.replace(/^# VELOCITY_UNITS: .*\n/m, '').replace(/^(time,x,y,z),vx,vy,vz$/m, '$1')
    .replace(/^([^#\n][^,\n]*,[^,\n]*,[^,\n]*,[^,\n]*),[^\n]*$/gm, '$1');
  const run = appClosest(noVel);
  const c = run.result;
  assert.equal(run.trajectory.interpolation, 'cubic-lagrange');
  assert.equal(c.speedKmS, null);
  const dt = (c.jdTdb - ref.jdTdb) * 86400, dd = c.distanceKm - ref.distanceKm;
  info(`positions only: deviation ${(dt * 1000).toFixed(1)} ms, ${(dd * 1000).toFixed(1)} m`);
  assert.ok(Math.abs(dt) <= TOL.lagrangeTimeS && Math.abs(dd) <= TOL.lagrangeDistanceKm);
  assert.match(describeClosestApproach(c, run.trajectory, 'x').join('\n'), /Relative speed: not available \(the file has no velocities\)/);
});

await check("a heliocentric 1-minute file: relative to the model's Earth, within the Earth tolerance", async () => {
  const resp = await read(join(FIX, 'horizons', 'juno-ecliptic-sun-km-tdb-1min.txt'));
  const run = appClosest(horizonsToTrajectory(resp, { query: 'see test/fixtures/trajectory/horizons/queries.json', retrieved: '2026-12-12' }));
  const c = run.result;
  const dt = (c.jdTdb - ref.jdTdb) * 86400, dd = c.distanceKm - ref.distanceKm;
  info(`Sun-centered samples vs the model's Earth: deviation ${dt.toFixed(2)} s, ${f3(dd)} km (the model's Earth ephemeris error)`);
  assert.ok(Math.abs(dt) <= TOL.helioTimeS && Math.abs(dd) <= TOL.helioDistanceKm);
  assert.equal(c.sameOrigin, false);
  assert.match(describeClosestApproach(c, run.trajectory, 'x').join('\n'), /Both model ephemeris errors are included/);
});

// Horizons gives the heliocentric and geocentric Juno files relative to the Sun and Earth of the
// Juno trajectory kernel ({source: Juno_merged}) and the barycentric file relative to the DE441
// barycenter. At this flyby the two Suns differ by a constant 116.9 km
// (scripts/verify-trajectory-transform.mjs, section 6), so the barycentric file, moved to the
// model's DE441 Sun, is that far from the kernel's planets. The check below shows that the
// difference to the reference is this source offset and nothing else: the heliocentric file
// shifted by the offset measured from the Horizons files gives the same closest approach.
await check("a barycentric 1-minute file (ORIGIN: 0): equals the heliocentric file shifted by Horizons' own Sun offset (Juno kernel vs DE441)", async () => {
  const rowsOf = (text) => { const l = text.split(/\r?\n/); return l.slice(l.indexOf('$$SOE') + 1, l.indexOf('$$EOE')).map((x) => x.split(',').map((y) => y.trim())); };
  const ssbText = await read(join(FIX, 'horizons', 'juno-ecliptic-ssb-km-tdb-1min.txt'));
  const helioText = await read(join(FIX, 'horizons', 'juno-ecliptic-sun-km-tdb-1min.txt'));
  const sunRows = rowsOf(await read(join(FIX, 'horizons', 'sun-ecliptic-ssb-km-tdb.txt')));
  const ssbRows = rowsOf(ssbText), helioRows = rowsOf(helioText);
  // Offset = (Juno - SSB) - (Sun - SSB, DE441) - (Juno - Sun, kernel), averaged over the 13 instants.
  const offset = [0, 0, 0];
  for (const sun of sunRows) {
    const i = ssbRows.findIndex((r) => Math.abs(Number(r[0]) - Number(sun[0])) < 1e-6);
    assert.ok(i >= 0 && Math.abs(Number(helioRows[i][0]) - Number(sun[0])) < 1e-6);
    for (let k = 0; k < 3; k++) offset[k] += (Number(ssbRows[i][2 + k]) - Number(sun[2 + k]) - Number(helioRows[i][2 + k])) / sunRows.length;
  }
  const shifted = horizonsToTrajectory(helioText, { query: 'see test/fixtures/trajectory/horizons/queries.json', retrieved: '2026-12-12' })
    .replace(/^(\d[^,\n]*),([^,\n]+),([^,\n]+),([^,\n]+)/gm, (_, t, x, y, z) => [t, ...[x, y, z].map((v, k) => (Number(v) + offset[k]).toPrecision(17))].join(','));
  const bary = appClosest(horizonsToTrajectory(ssbText, { query: 'see test/fixtures/trajectory/horizons/queries.json', retrieved: '2026-12-14' }));
  const expected = appClosest(shifted);
  const c = bary.result, e = expected.result;
  assert.equal(bary.trajectory.metadata.origin, 0);
  assert.equal(c.sameOrigin, false);
  const dtSelf = (c.jdTdb - e.jdTdb) * 86400, ddSelf = c.distanceKm - e.distanceKm;
  info(`against the shifted heliocentric file: ${(dtSelf * 1000).toFixed(2)} ms, ${(ddSelf * 1000).toFixed(2)} m (Sun offset ${len(offset).toFixed(1)} km)`);
  assert.ok(Math.abs(dtSelf) <= TOL.exactTimeS && Math.abs(ddSelf) <= TOL.baryDistanceKm);
  const dt = (c.jdTdb - ref.jdTdb) * 86400, dd = c.distanceKm - ref.distanceKm;
  info(`against the reference (Juno kernel's Earth): ${dt.toFixed(2)} s, ${f3(dd)} km, the Horizons source offset plus the model's Earth error (reported, not checked)`);
});

// ---------------------------------------------------------------------------------------------
console.log('5. Method: exact cases, boundaries and refusals');

/** A synthetic Sun-centered file: straight line r0 + v t (km, km/s), samples every stepS from jd0. */
function lineFile({ r0, v, jd0, stepS, count, velocities = true }) {
  const head = ['# FORMAT: astra-trajectory/1', '# OBJECT_NAME: Synthetic line', '# TIME_SCALE: TDB', '# TIME_FORMAT: JD',
    '# REFERENCE_FRAME: ECLIPJ2000', '# ORIGIN: 10', '# CORRECTION: NONE', '# POSITION_UNITS: km',
    ...(velocities ? ['# VELOCITY_UNITS: km/s'] : []), '# SOURCE: synthetic test data (scripts/verify-closest-approach.mjs)',
    velocities ? 'time,x,y,z,vx,vy,vz' : 'time,x,y,z'];
  const body = [];
  for (let i = 0; i < count; i++) {
    const t = i * stepS;
    const r = r0.map((x, c) => (x + v[c] * t).toPrecision(17));
    body.push([(jd0 + t / 86400).toPrecision(17), ...r, ...(velocities ? v.map(String) : [])].join(','));
  }
  return head.concat(body).join('\n') + '\n';
}
const line = { r0: [3e6, -4e6, 2e5], v: [-30, 45, 1], jd0: 2456575, stepS: 3600 };
const v2 = line.v.reduce((s, x) => s + x * x, 0);
const tStar = -line.r0.reduce((s, x, c) => s + x * line.v[c], 0) / v2;      // seconds
const dStar = len(line.r0.map((x, c) => x + line.v[c] * tStar));

for (const velocities of [true, false]) {
  await check(`a straight line past the Sun (${velocities ? 'cubic Hermite' : 'cubic Lagrange'}): the exact closest approach between samples`, () => {
    const run = appClosest(lineFile({ ...line, count: 40, velocities }), 'Sun');
    const c = run.result;
    const dt = (c.jdTdb - line.jd0) * 86400 - tStar;
    assert.ok(Math.abs(dt) <= TOL.exactTimeS, `time ${dt} s`);
    assert.ok(Math.abs(c.distanceKm - dStar) <= TOL.exactDistanceKm, `distance ${c.distanceKm - dStar} km`);
    assert.equal(c.mode, 'interpolated');
    if (velocities) assert.ok(Math.abs(c.speedKmS - Math.sqrt(v2)) < 1e-6, `speed ${c.speedKmS - Math.sqrt(v2)}`);
    assert.equal(c.altitudeKm, c.distanceKm - 695700);
  });
}

await check('a minimum at the end of the samples is flagged, not extrapolated', () => {
  const c = appClosest(lineFile({ ...line, count: 10 }), 'Sun').result;   // closest approach is after the last sample
  assert.ok(tStar > 9 * line.stepS);
  assert.equal(c.atBoundary, true);
  assert.equal(c.mode, 'sample');
  assert.equal(c.jdTdb, c.stopJdTdb);
  assert.match(describeClosestApproach(c, appClosest(lineFile({ ...line, count: 10 }), 'Sun').trajectory, 'x').join('\n'), /At the last sample: the distance is still decreasing there/);
});

await check('bodies the model cannot measure from are refused with a reason', () => {
  const t = (body) => appClosest(csv1min, body);
  assert.equal(t('Jupiter').error.code, 'barycenter-body');
  assert.equal(t('Phobos').error.code, 'approximate-body');
  assert.equal(t('Vulcan').error.code, 'unknown-body');
  assert.match(t('Vulcan').error.message, /Sun, Mercury, Venus, Earth, Moon, Mars, Ceres, Vesta/);
  assert.equal(t('earth').ok, true, 'case-insensitive');
  const moon = t('Moon').result;          // the Moon: tabulated from Earth, plus the model's Earth
  assert.equal(moon.atBoundary, true);
  assert.ok(moon.distanceKm > 3e5 && moon.distanceKm < 4.1e5);
  assert.equal(t('Ceres').result.altitudeKm, null, 'no cited radius: distance only');
  // Outside the body's ephemeris coverage (a Sun-centered file in 1990).
  assert.equal(appClosest(lineFile({ ...line, jd0: 2447893, count: 5 }), 'Earth').error.code, 'body-outside-coverage');
  assert.equal(closestApproach(null, eph, 'Earth').error.code, 'no-trajectory');
});

// ---------------------------------------------------------------------------------------------
console.log('6. Documentation');

await check('docs/trajectory-import.md documents the validated event, sources, method and tolerances', () => {
  for (const text of ['## Closest approach', 'pds-imaging.jpl.nasa.gov/portal/juno_mission.html', 'juno-earth-flyby-2013-event.json',
    'closest <body>', '7.6 km', '10 m', '19:20:30', '6371.01', 'golden-section', '500 kilometers']) {
    assert.ok(docText.includes(text), `missing "${text}"`);
  }
});

console.log(failures ? `${failures} closest-approach check(s) failed` : 'Closest-approach checks passed');
process.exit(failures ? 1 : 0);
