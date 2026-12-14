#!/usr/bin/env node
// Checks for the two-body propagator (issue #85, src/propagate.mjs, docs/elements-import.md,
// "Two-body propagation").
//
//   node scripts/verify-propagation.mjs
//
// 1. Against JPL Horizons: the osculating elements of 101955 Bennu at 2021-01-01 TDB
//    (test/fixtures/elements/) are propagated to the instants of the Horizons state vectors in
//    test/fixtures/propagation/ (retrieved 2026-12-14, query in queries.json). The deviation
//    table is printed and must match the one in the docs; the validity range in VALIDITY must
//    hold for every measured offset. At the epoch the state equals the Horizons vector.
// 2. Unit checks on synthetic orbits: Kepler's equation, return after one period, conservation
//    of energy and angular momentum, agreement of the au and km element files.
// 3. The result is accepted by prepareTrajectory() and stays marked as propagated.
// 4. Refusals, documentation and browser portability.

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseElements } from '../src/elements.mjs';
import {
  propagateElements, solveKepler, stateAt, orbitConstants, VALIDITY, KEPLER_TOLERANCE_RAD, PROPAGATION_MODEL,
} from '../src/propagate.mjs';
import { prepareTrajectory, TRAJECTORY_MODE, INTERPOLATION, AU_KM, DAY_S } from '../src/trajectory-transform.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const FIX = join(ROOT, 'test', 'fixtures', 'propagation');
const read = (p) => readFile(p, 'utf8');
const manifest = JSON.parse(await read(join(FIX, 'queries.json')));
const docText = await read(join(ROOT, 'docs', 'elements-import.md'));
const source = await read(join(ROOT, 'src', 'propagate.mjs'));

/** Tolerances of the checks (the measured values are printed). */
const TOL = {
  epochPositionKm: 1e-3, // 1 m: the elements and vectors are printed to 16 significant digits
  epochVelocityKmS: 1e-9, // 1 micrometre per second
  keplerResidualRad: 1e-13,
  periodRelative: 1e-10, // return after one period, relative to the semi-major axis
  conservedRelative: 1e-12, // energy and angular momentum over 10 periods
  auKmPositionKm: 1e-3, // au and km element files give the same positions within 1 m
  hermiteKm: 1, // prepareTrajectory's cubic Hermite between 1-day propagated samples
};

let failures = 0;
function check(label, fn) {
  try { fn(); console.log(`  ok   ${label}`); } catch (e) { failures++; console.log(`  FAIL ${label}\n       ${e.message}`); }
}
const info = (t) => console.log(`       ${t}`);
const sub = (a, b) => a.map((x, k) => x - b[k]);
const norm = (a) => Math.hypot(a[0], a[1], a[2]);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** Rows of a Horizons vector table: {jd, r, v} in km and km/s. */
function horizonsVectors(text) {
  const body = text.split('$$SOE')[1].split('$$EOE')[0].trim().split(/\r?\n/);
  return body.map((l) => {
    const f = l.split(',').map((c) => c.trim());
    return { jd: Number(f[0]), r: f.slice(2, 5).map(Number), v: f.slice(5, 8).map(Number) };
  });
}

/** Row of the deviation table as it appears in the docs. */
function tableRow(offset, dKm, dvMs) {
  const km = dKm >= 1000 ? String(Math.round(dKm)) : dKm >= 1 ? dKm.toFixed(1) : dKm.toPrecision(3);
  const sign = offset > 0 ? '+' : '';
  return `| ${sign}${offset} | ${km} | ${dvMs.toPrecision(3)} |`;
}

console.log('1. Bennu elements propagated and compared with JPL Horizons state vectors');
const fix = manifest.files[0];
const vectorsText = await read(join(FIX, fix.file));
const rows = horizonsVectors(vectorsText);
const jds = rows.map((r) => r.jd);
const parsed = {};
for (const f of fix.elements) parsed[f] = parseElements(await read(join(FIX, f)));
const auFile = fix.elements.find((f) => !/-km\./.test(f));
const kmFile = fix.elements.find((f) => /-km\./.test(f));
const results = {};
for (const f of fix.elements) results[f] = propagateElements(parsed[f], jds);

const deviations = rows.map((h, i) => {
  const s = results[auFile].samples[i];
  return { offset: Math.round(h.jd - fix.epochJdTdb), dKm: norm(sub(s.position, h.r)), dvMs: norm(sub(s.velocity, h.v)) * 1000 };
});

check('the fixture is the stored Horizons response for the stated query (Bennu, Sun center, ecliptic J2000, TDB, km-s, geometric)', () => {
  assert.match(vectorsText, /Target body name: 101955 Bennu \(1999 RQ36\) \(2101955\)\s+\{source: ORX_merged_DE424\}/);
  assert.match(vectorsText, /Center body name: Sun \(10\)/);
  assert.match(vectorsText, /Reference frame : Ecliptic of J2000\.0/);
  assert.match(vectorsText, /Output units\s+: KM-S/);
  assert.match(vectorsText, /\bTDB\b/);
  assert.ok(/VEC_CORR=%27NONE%27/.test(fix.query) && /CENTER=%27500%4010%27/.test(fix.query) && /REF_PLANE=%27ECLIPTIC%27/.test(fix.query));
  assert.deepEqual(rows.map((r) => Math.round(r.jd - fix.epochJdTdb)), fix.offsetsDays);
  for (const f of fix.elements) assert.ok(parsed[f].ok, `${f} parses`);
  assert.match(parsed[auFile].metadata.source.text, /ORX_merged_DE424/);
});

check('both element files propagate without errors; samples are heliocentric, TDB, km and km/s, marked propagated', () => {
  for (const f of fix.elements) {
    const r = results[f];
    assert.deepEqual(r.errors, []);
    assert.equal(r.samples.length, rows.length);
    assert.ok(r.samples.every((s) => s.propagated === true && s.time.scale === 'TDB' && s.line === null && s.velocity));
    const m = r.metadata;
    assert.equal(m.origin, 10); assert.equal(m.timeScale, 'TDB'); assert.equal(m.frame, 'ECLIPJ2000');
    assert.equal(m.positionUnit, 'km'); assert.equal(m.velocityUnit, 'km/s'); assert.equal(m.propagated, true);
    assert.equal(m.propagation.model, `${PROPAGATION_MODEL}, GM from ${parsed[f].elements.gm.source}, no perturbations`);
  }
});

check(`the au and km element files give the same states (within ${TOL.auKmPositionKm * 1000} m)`, () => {
  let worst = 0;
  results[auFile].samples.forEach((s, i) => { worst = Math.max(worst, norm(sub(s.position, results[kmFile].samples[i].position))); });
  info(`largest difference ${(worst * 1000).toExponential(2)} m`);
  assert.ok(worst <= TOL.auKmPositionKm);
});

check(`at the epoch the state equals the Horizons vector (within ${TOL.epochPositionKm * 1000} m and ${TOL.epochVelocityKmS * 1e9} um/s)`, () => {
  const i = rows.findIndex((r) => r.jd === fix.epochJdTdb);
  const s = results[auFile].samples[i];
  const dr = norm(sub(s.position, rows[i].r)), dv = norm(sub(s.velocity, rows[i].v));
  info(`position ${(dr * 1000).toExponential(2)} m, velocity ${(dv * 1e9).toExponential(2)} um/s`);
  assert.ok(dr <= TOL.epochPositionKm && dv <= TOL.epochVelocityKmS);
});

check('deviation table (two-body minus Horizons), printed and identical to the docs', () => {
  info('| Days from epoch | Position (km) | Velocity (m/s) |');
  info('| --- | --- | --- |');
  const missing = [];
  for (const d of deviations) {
    const line = tableRow(d.offset, d.dKm, d.dvMs);
    info(line);
    if (!docText.includes(line)) missing.push(line);
  }
  assert.deepEqual(missing, [], 'rows missing from docs/elements-import.md');
});

check(`validity range: below ${VALIDITY.toleranceKm} km within ${VALIDITY.withinDays} days, below ${VALIDITY.displayToleranceKm} km within ${VALIDITY.displayDays} days`, () => {
  for (const d of deviations) {
    const a = Math.abs(d.offset);
    if (a <= VALIDITY.withinDays) assert.ok(d.dKm <= VALIDITY.toleranceKm, `${d.offset} d: ${d.dKm} km`);
    if (a <= VALIDITY.displayDays) assert.ok(d.dKm <= VALIDITY.displayToleranceKm, `${d.offset} d: ${d.dKm} km`);
  }
  // The range is the widest measured window that meets each limit, so the next offset out fails it.
  const firstOver = (limit) => Math.min(...deviations.filter((d) => d.dKm > limit).map((d) => Math.abs(d.offset)));
  assert.ok(firstOver(VALIDITY.toleranceKm) > VALIDITY.withinDays && firstOver(VALIDITY.toleranceKm) <= VALIDITY.displayDays);
  assert.ok(firstOver(VALIDITY.displayToleranceKm) > VALIDITY.displayDays);
  info(`first measured offset over ${VALIDITY.toleranceKm} km: ${firstOver(VALIDITY.toleranceKm)} d; over ${VALIDITY.displayToleranceKm} km: ${firstOver(VALIDITY.displayToleranceKm)} d`);
});

check('instants beyond the display range carry an outside-validity warning; inside it, none', () => {
  assert.deepEqual(results[auFile].warnings.map((w) => w.code), ['outside-validity']);
  const near = propagateElements(parsed[auFile], jds.filter((jd) => Math.abs(jd - fix.epochJdTdb) <= VALIDITY.displayDays));
  assert.deepEqual(near.warnings, []);
  assert.equal(near.metadata.propagation.maxOffsetDays, VALIDITY.displayDays);
});

console.log('\n2. Unit checks on synthetic orbits');
const GM_SUN = parsed[kmFile].elements.gm.kmS;
function synthetic(ec, overrides = {}) {
  return {
    epochJdTdb: 2451545.0, ec, a: 1.5e8, inc: 23.4, om: 75, w: 130, ma: 10,
    distanceUnit: 'km', angleUnit: 'deg', gm: { kmS: GM_SUN, source: 'synthetic test' }, center: 10, frame: 'ECLIPJ2000',
    ...overrides,
  };
}

check(`Kepler's equation is solved to ${TOL.keplerResidualRad} rad for e from 0 to 0.99 and M around the whole orbit`, () => {
  let worst = 0, maxIter = 0;
  for (const e of [0, 0.01, 0.2, 0.5, 0.8, 0.9, 0.95, 0.99]) {
    for (let m = -7; m <= 7; m += 0.05) {
      const s = solveKepler(m, e);
      assert.ok(s.converged, `e ${e}, M ${m}`);
      worst = Math.max(worst, Math.abs(s.E - e * Math.sin(s.E) - m));
      maxIter = Math.max(maxIter, s.iterations);
    }
  }
  info(`largest residual ${worst.toExponential(2)} rad, at most ${maxIter} Newton steps (stop at |dE| <= ${KEPLER_TOLERANCE_RAD})`);
  assert.ok(worst <= TOL.keplerResidualRad);
});

for (const ec of [0, 0.2036, 0.9]) {
  check(`e = ${ec}: back at the start after one period, energy and angular momentum conserved over 10 periods`, () => {
    const el = synthetic(ec);
    const k = orbitConstants(el);
    const s0 = stateAt(el, el.epochJdTdb);
    const s1 = stateAt(el, el.epochJdTdb + k.periodDays);
    const back = norm(sub(s1.r, s0.r)) / k.a;
    const energy = (s) => (norm(s.v) ** 2) / 2 - GM_SUN / norm(s.r);
    const h0 = cross(s0.r, s0.v), e0 = -GM_SUN / (2 * k.a);
    let worstE = 0, worstH = 0;
    for (let t = 0; t <= 10 * k.periodDays; t += k.periodDays / 37) {
      const s = stateAt(el, el.epochJdTdb + t);
      worstE = Math.max(worstE, Math.abs(energy(s) - e0) / Math.abs(e0));
      worstH = Math.max(worstH, norm(sub(cross(s.r, s.v), h0)) / norm(h0));
    }
    info(`return ${back.toExponential(2)} a; energy ${worstE.toExponential(2)}; angular momentum ${worstH.toExponential(2)} (relative)`);
    assert.ok(back <= TOL.periodRelative && worstE <= TOL.conservedRelative && worstH <= TOL.conservedRelative);
    if (ec === 0) assert.ok(Math.abs(norm(s0.r) - k.a) / k.a < 1e-14, 'circular radius equals a');
  });
}

check('perihelion lies in the direction set by the node, inclination and argument of perihelion, at distance QR', () => {
  const el = synthetic(0.3, { ma: 0 });
  const r = stateAt(el, el.epochJdTdb).r;
  const d = 180 / Math.PI;
  assert.ok(Math.abs(norm(r) - el.a * 0.7) / el.a < 1e-14);
  // Latitude of perihelion: sin(beta) = sin(w) sin(i); the ascending node is where z turns positive.
  assert.ok(Math.abs(Math.asin(r[2] / norm(r)) * d - Math.asin(Math.sin(el.w / d) * Math.sin(el.inc / d)) * d) < 1e-10);
  const node = stateAt(synthetic(0, { ma: -130, w: 130 }), 2451545.0).r; // true anomaly = -w: at the node
  assert.ok(Math.abs(node[2]) / el.a < 1e-14 && Math.abs(Math.atan2(node[1], node[0]) * d - 75) < 1e-10);
});

console.log('\n3. The model accepts a propagated trajectory like an imported one');
const EPH = { bodies: {}, timeScale: null };
const daily = [];
for (let d = -10; d <= 10; d++) daily.push(fix.epochJdTdb + d);
const dailyResult = propagateElements(parsed[auFile], daily);
const prepared = prepareTrajectory(dailyResult, EPH);

check('prepareTrajectory() takes the result: Sun-centered, cubic Hermite, samples and trajectory marked propagated', () => {
  assert.deepEqual(prepared.errors, []);
  const t = prepared.trajectory;
  assert.equal(t.interpolation, INTERPOLATION.HERMITE);
  assert.equal(t.propagated, true);
  assert.ok(t.samples.every((s) => s.propagated === true));
  assert.match(t.propagation.model, /two-body Keplerian/);
  const p = t.at(fix.epochJdTdb);
  assert.equal(p.mode, TRAJECTORY_MODE.SAMPLE);
  assert.ok(norm(sub(p.r.map((x) => x * AU_KM), dailyResult.samples[10].position)) < 1e-6);
});

check(`between daily samples the model's cubic Hermite stays within ${TOL.hermiteKm} km of the propagator`, () => {
  let worst = 0;
  for (let t = daily[0]; t <= daily[daily.length - 1]; t += 0.125) {
    const p = prepared.trajectory.at(t);
    worst = Math.max(worst, norm(sub(p.r.map((x) => x * AU_KM), stateAt(parsed[auFile].elements, t).r)));
  }
  info(`largest difference ${(worst * 1000).toFixed(1)} m`);
  assert.ok(worst <= TOL.hermiteKm);
});

check('imported trajectories are not marked propagated', () => {
  const t = prepareTrajectory({ metadata: { positionUnit: 'km', frame: 'ECLIPJ2000', timeScale: 'TDB', origin: 10, hasVelocity: false }, samples: [{ line: 7, timeText: 'x', time: { scale: 'TDB', jd: 2451545 }, position: [AU_KM, 0, 0], velocity: null }], errors: [] }, EPH);
  assert.equal(t.trajectory.propagated, false);
  assert.equal(t.trajectory.samples[0].propagated, false);
  assert.equal(t.trajectory.propagation, null);
});

console.log('\n4. Refusals, documentation and portability');
const refusals = [
  ['invalid-elements', parseElements('not an element file'), [2451545]],
  ['unsupported-orbit', synthetic(1.2), [2451545]],
  ['unsupported-orbit', synthetic(0.1, { center: 399 }), [2451545]],
  ['no-times', synthetic(0.1), []],
  ['invalid-time', synthetic(0.1), [2451545, NaN]],
  ['non-monotonic-times', synthetic(0.1), [2451546, 2451545]],
];
for (const [code, input, times] of refusals) {
  check(`refusal: ${code}`, () => {
    const r = propagateElements(input, times);
    assert.equal(r.metadata, null);
    assert.deepEqual(r.samples, []);
    assert.deepEqual(r.errors.map((e) => e.code), [code]);
    assert.ok(docText.includes(`\`${code}\``), 'documented');
  });
}

check('the docs state the model, the Kepler tolerance, the validity range and the Horizons query', () => {
  assert.ok(docText.includes('## Two-body propagation'));
  assert.ok(docText.includes(fix.query), 'query URL');
  assert.ok(docText.includes(`${KEPLER_TOLERANCE_RAD}`) || docText.includes('10⁻¹⁴'), 'Kepler tolerance');
  for (const v of [VALIDITY.withinDays, VALIDITY.displayDays]) assert.ok(docText.includes(`${v} days`), `${v} days`);
  assert.ok(docText.includes('display aid'));
  assert.ok(docText.includes('outside-validity'));
});

check('the propagator runs in a browser: no imports, no Node or DOM globals, no ES2020 syntax', () => {
  const code = source.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.ok(!/^import /m.test(code));
  assert.ok(!/\b(?:process|require|Buffer|window|document|globalThis)\b/.test(code));
  assert.ok(!/\?\.|\?\?/.test(code), 'optional chaining or nullish coalescing');
  assert.equal(DAY_S, 86400);
});

console.log(failures ? `\n${failures} check(s) failed` : '\nAll propagation checks passed');
process.exit(failures ? 1 : 0);
