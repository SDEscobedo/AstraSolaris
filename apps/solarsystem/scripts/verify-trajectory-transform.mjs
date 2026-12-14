#!/usr/bin/env node
// Check the transformation of imported trajectories into the model frame (issue #70,
// src/trajectory-transform.mjs, docs/trajectory-import.md "Transformation into the model frame").
//
//   node scripts/verify-trajectory-transform.mjs   (part of pnpm test)
//
// Fixtures: verbatim JPL Horizons API responses for Juno (NAIF -61) over its Earth flyby,
// 2013-10-09 18:20 to 20:20, in test/fixtures/trajectory/horizons/ (query URLs and retrieval date
// in queries.json). The same spacecraft over the same interval in five combinations of frame,
// origin, unit and time scale, a heliocentric ecliptic reference at the same instants, and the
// same reference every minute for the off-sample (interpolation) errors.
//
//   1. Constants: the obliquity and the au used by the transform are the values printed in the
//      stored Horizons responses.
//   2. Sample instants: every combination, transformed, agrees with the heliocentric ecliptic
//      Horizons reference and with the others; the only difference left is the model's Earth
//      ephemeris error, measured directly.
//   3. Time scale: UTC samples converted with the model's time scale land on the Horizons TDB
//      trajectory.
//   4. Off-sample instants: interpolation errors against Horizons every minute, per method.
//   5. Modes and boundaries: sample, interpolated and out-of-range; nothing is extrapolated.
//   6. Barycentric files (ORIGIN: 0, issue #82): the model's Sun-from-barycenter table against
//      Horizons, and Juno given from the barycenter against the heliocentric Horizons tables.
//   7. Origins and times the model cannot evaluate are refused with a specific error.
//   8. Documentation and portability.

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEphemerides } from '../src/ephemeris.mjs';
import { parseTrajectory } from '../src/trajectory.mjs';
import {
  prepareTrajectory, icrfToEcliptic, AU_KM, DAY_S, OBLIQUITY_ARCSEC, TRAJECTORY_MODE, INTERPOLATION, SAMPLE_MATCH_DAYS,
} from '../src/trajectory-transform.mjs';
import { horizonsToTrajectory } from './horizons-to-trajectory.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const HZ = join(ROOT, 'test', 'fixtures', 'trajectory', 'horizons');
const read = (p) => readFile(p, 'utf8');
const readJson = async (p) => JSON.parse(await read(p));

// Tolerances (km). See docs/trajectory-import.md, "Tolerances", for the reasoning.
//   EXACT        same Horizons state in another frame or unit: printed precision is 16
//                significant digits (about 1e-8 km at 1 au); 1 m still catches an obliquity
//                error of about 2 micro-arcseconds or a wrong au.
//   EARTH        the model's Earth ephemeris tolerance in scripts/verify-accuracy.mjs (30 km),
//                which is what a geocentric sample inherits when it is moved to the Sun's center.
//   TIME_SCALE   1 ms of TDB − UTC error (the verify-accuracy bound) at Juno's 40 km/s, plus the
//                1-minute reference's own interpolation error.
//   HERMITE_10   cubic Hermite between the 10-minute samples; about 2 × the 21.2 km measured at
//                the flyby (2026-12-12 data).
//   LAGRANGE_10  cubic Lagrange (positions only) between the 10-minute samples; about 2 × 105 km.
//   HERMITE_2    cubic Hermite between 2-minute samples (every other row of the 1-minute table).
//   SSB_TABLE    the model's 10-day table of the Sun about the Solar System barycenter (issue #82),
//                cubic Hermite, against Horizons: 36.1 m measured off-grid against the 1-day
//                Horizons table over 2000-2031 (2026-12-14 data), so about 3 x. A barycentric
//                sample moved to the Sun's center inherits this error.
const TOL = { EXACT: 1e-3, EARTH: 30, TIME_SCALE: 0.1, HERMITE_10: 40, LAGRANGE_10: 200, HERMITE_2: 0.1, SSB_TABLE: 0.1 };

const manifest = await readJson(join(HZ, 'queries.json'));
const eph = await loadEphemerides((f) => readJson(join(ROOT, 'data', 'horizons', f)));
const responses = {};
for (const f of manifest.files) responses[f.file] = await read(join(HZ, f.file));
const docText = await read(join(ROOT, 'docs', 'trajectory-import.md'));
const moduleSource = await read(join(ROOT, 'src', 'trajectory-transform.mjs'));

let failures = 0;
function check(label, fn) {
  try { fn(); console.log(`  ok   ${label}`); } catch (e) { failures++; console.log(`  FAIL ${label}\n       ${e.message}`); }
}
const info = (text) => console.log(`       ${text}`);
/** Rows of a Horizons $$SOE block as numbers (km, and km/s where given), read without the converter. */
function horizonsRows(text) {
  const lines = text.split(/\r?\n/);
  return lines.slice(lines.indexOf('$$SOE') + 1, lines.indexOf('$$EOE')).map((l) => {
    const f = l.split(',').map((x) => x.trim());
    return { jd: Number(f[0]), values: f.slice(2).filter((x) => x !== '').map(Number) };
  });
}
const km = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) * AU_KM;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const fmt = (x, d = 3) => x.toFixed(d);

/** Horizons response -> Astra trajectory text -> parsed (the import path of a user's file). */
const trajectoryText = (file) => horizonsToTrajectory(responses[`juno-${file}.txt`], { query: manifest.files.find((f) => f.file === `juno-${file}.txt`).query, retrieved: manifest.retrieved });
function parsed(file) {
  const r = parseTrajectory(trajectoryText(file));
  assert.deepEqual(r.errors, [], `${file}: ${JSON.stringify(r.errors)}`);
  return r;
}
function prepare(p) {
  const { trajectory, errors } = prepareTrajectory(p, eph);
  assert.deepEqual(errors, [], JSON.stringify(errors));
  return trajectory;
}
/** Drop the velocity columns and VELOCITY_UNITS from a trajectory text (positions-only variant). */
function positionsOnly(text) {
  const lines = text.trimEnd().split('\n').filter((l) => !l.startsWith('# VELOCITY_UNITS:'));
  const h = lines.findIndex((l) => l.startsWith('time,'));
  return [...lines.slice(0, h), ...lines.slice(h).map((l) => l.split(',').slice(0, 4).join(','))].join('\n') + '\n';
}
/** Keep every n-th data row of a trajectory text. */
function everyNth(text, n) {
  const lines = text.trimEnd().split('\n');
  const h = lines.findIndex((l) => l.startsWith('time,'));
  return [...lines.slice(0, h + 1), ...lines.slice(h + 1).filter((_, i) => i % n === 0)].join('\n') + '\n';
}

// Heliocentric ecliptic Horizons references (ORIGIN 10 and ECLIPJ2000 are the model's frame;
// only the km -> au scaling is applied).
const ref = prepare(parsed('ecliptic-sun-km-tdb'));
const refUtc = prepare(parsed('ecliptic-sun-km-utc'));
const ref1 = prepare(parsed('ecliptic-sun-km-tdb-1min'));
const earth = eph.bodies.Earth;

const combos = {
  'heliocentric ICRF, au, TDB': { file: 'icrf-sun-au-tdb', ref, geocentric: false },
  'geocentric ecliptic, km, TDB': { file: 'ecliptic-earth-km-tdb', ref, geocentric: true },
  'geocentric ecliptic, au, TDB': { file: 'ecliptic-earth-au-tdb', ref, geocentric: true },
  'geocentric ICRF, km, TDB': { file: 'icrf-earth-km-tdb', ref, geocentric: true },
  'geocentric ecliptic, km, UTC': { file: 'ecliptic-earth-km-utc', ref: refUtc, geocentric: true },
};
for (const c of Object.values(combos)) { c.parsed = parsed(c.file); c.traj = prepare(c.parsed); }

console.log('1. Constants from the Horizons responses (retrieved ' + manifest.retrieved + ')');
check(`obliquity ${OBLIQUITY_ARCSEC}" is the value in the footer of every ecliptic response`, () => {
  const ecliptic = Object.entries(responses).filter(([, t]) => t.includes('Reference frame : Ecliptic of J2000.0'));
  assert.ok(ecliptic.length >= 5, `only ${ecliptic.length} ecliptic responses`);
  for (const [file, t] of ecliptic) {
    const m = /IAU76 obliquity of ([\d.]+) arcseconds wrt ICRF X-Y plane/.exec(t);
    assert.ok(m, `${file}: obliquity note not found`);
    assert.equal(Number(m[1]), OBLIQUITY_ARCSEC, file);
    assert.match(t, /X-axis\s*: ICRF/, `${file}: X axis is not stated as ICRF`);
  }
});
check(`1 au = ${AU_KM} km and 1 day = ${DAY_S} s are the values in every au response`, () => {
  const au = Object.entries(responses).filter(([, t]) => t.includes('Output units    : AU-D'));
  assert.ok(au.length >= 2);
  for (const [file, t] of au) {
    const m = /\[1 au=\s*([\d.]+) km, 1 day=\s*([\d.]+) s\]/.exec(t);
    assert.ok(m, `${file}: au definition not found`);
    assert.deepEqual([Number(m[1]), Number(m[2])], [AU_KM, DAY_S], file);
  }
});
check('the rotation is proper and maps the ICRF pole to the ecliptic pole tilt', () => {
  const [x, y, z] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map(icrfToEcliptic);
  assert.deepEqual(x, [1, 0, 0]);
  const det = x[0] * (y[1] * z[2] - y[2] * z[1]) - x[1] * (y[0] * z[2] - y[2] * z[0]) + x[2] * (y[0] * z[1] - y[1] * z[0]);
  assert.ok(Math.abs(det - 1) < 1e-15, `det ${det}`);
  assert.ok(Math.abs(Math.acos(z[2]) * (180 / Math.PI) * 3600 - OBLIQUITY_ARCSEC) < 1e-6);
});

console.log('\n2. Sample instants: every combination against the heliocentric ecliptic Horizons reference');
/** Horizons' own Earth (399 from 500@10) at each sample: heliocentric minus geocentric Juno. */
const horizonsEarth = (c) => c.traj.samples.map((s, i) => sub(c.ref.samples[i].r, s.r));
let earthWorst = 0;
for (const [label, c] of Object.entries(combos)) {
  check(`${label}: ${c.traj.samples.length} samples, each in mode "sample", within ${c.geocentric ? TOL.EARTH + ' km' : '1 m'} of Horizons`, () => {
    assert.equal(c.traj.samples.length, 13);
    let worst = 0;
    c.traj.samples.forEach((s, i) => {
      const e = c.traj.at(s.jdTdb);
      assert.equal(e.mode, TRAJECTORY_MODE.SAMPLE);
      assert.equal(e.sample, i);
      assert.ok(Math.abs(s.jdTdb - c.ref.samples[i].jdTdb) <= SAMPLE_MATCH_DAYS, `sample ${i} is not at the reference instant`);
      worst = Math.max(worst, km(e.r, c.ref.at(c.ref.samples[i].jdTdb).r));
    });
    assert.ok(worst <= (c.geocentric ? TOL.EARTH : TOL.EXACT), `largest difference ${worst} km`);
    info(`largest difference ${c.geocentric ? fmt(worst) + ' km' : fmt(worst * 1e6) + ' mm'}`);
  });
  if (c.geocentric) {
    check(`${label}: the difference is the model's Earth error (model Earth − Horizons Earth) within 1 m`, () => {
      const hzEarth = horizonsEarth(c);
      let worst = 0;
      c.traj.samples.forEach((s, i) => {
        const modelEarth = earth.stateAt(s.jdTdb).r;
        const diff = sub(c.traj.at(s.jdTdb).r, c.ref.samples[i].r);
        worst = Math.max(worst, km(diff, sub(modelEarth, hzEarth[i])));
        earthWorst = Math.max(earthWorst, km(modelEarth, hzEarth[i]));
      });
      assert.ok(worst <= TOL.EXACT, `${worst} km`);
    });
  }
}
info(`model Earth error at these instants (4-day DE441 table, cubic Hermite): up to ${fmt(earthWorst)} km`);
check('combinations with the same origin agree with each other within 1 m', () => {
  const groups = [['heliocentric ICRF, au, TDB'], ['geocentric ecliptic, km, TDB', 'geocentric ecliptic, au, TDB', 'geocentric ICRF, km, TDB']];
  const helio = [ref, combos['heliocentric ICRF, au, TDB'].traj];
  const geo = groups[1].map((l) => combos[l].traj);
  for (const set of [helio, geo]) {
    for (const t of set.slice(1)) t.samples.forEach((s, i) => assert.ok(km(t.at(s.jdTdb).r, set[0].at(set[0].samples[i].jdTdb).r) <= TOL.EXACT));
  }
});
check('relative to the model\'s Earth, a geocentric file keeps its Horizons geometry exactly (within 1 m)', () => {
  for (const l of ['geocentric ecliptic, km, TDB', 'geocentric ICRF, km, TDB', 'geocentric ecliptic, km, UTC']) {
    const c = combos[l];
    const hzGeo = c.parsed.metadata.frame === 'ICRF' ? (s) => icrfToEcliptic(s.position) : (s) => s.position;
    c.traj.samples.forEach((s, i) => {
      const rel = sub(c.traj.at(s.jdTdb).r, earth.stateAt(s.jdTdb).r);
      const h = hzGeo(c.parsed.samples[i]).map((v) => v / (c.parsed.metadata.positionUnit === 'km' ? AU_KM : 1));
      assert.ok(km(rel, h) <= TOL.EXACT, `${l} sample ${i}: ${km(rel, h)} km`);
    });
  }
  const geo = combos['geocentric ecliptic, km, TDB'].parsed.samples;
  let worst = 0;
  ref.samples.forEach((s, i) => {
    worst = Math.max(worst, km(sub(ref.at(s.jdTdb).r, earth.stateAt(s.jdTdb).r), geo[i].position.map((v) => v / AU_KM)));
  });
  info(`a heliocentric file seen from the model's Earth is off by the Earth error instead (up to ${fmt(worst)} km here)`);
});

console.log('\n3. Time scale: UTC samples converted with the model\'s time scale (src/ephemeris.mjs createTimeScale)');
check(`Horizons UTC states land on the Horizons TDB trajectory (1-minute table) within ${TOL.TIME_SCALE * 1e3} m`, () => {
  let worst = 0, worstDt = 0, n = 0;
  for (const s of refUtc.samples) {
    const e = ref1.at(s.jdTdb);
    // UTC instants fall between the TDB minutes; the last one is after the end of the TDB table.
    if (e.mode === TRAJECTORY_MODE.OUT_OF_RANGE) continue;
    assert.equal(e.mode, TRAJECTORY_MODE.INTERPOLATED);
    n++;
    const d = sub(s.r, e.r);
    const v = s.v;
    const along = (d[0] * v[0] + d[1] * v[1] + d[2] * v[2]) / (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]) * DAY_S; // s
    worst = Math.max(worst, km(s.r, e.r));
    worstDt = Math.max(worstDt, Math.abs(along));
  }
  assert.equal(n, refUtc.samples.length - 1);
  assert.ok(worst <= TOL.TIME_SCALE, `${worst} km`);
  info(`${n} instants, largest difference ${fmt(worst * 1e3, 1)} m, equivalent to ${fmt(worstDt * 1e3, 2)} ms along the track (TDB − UTC = ${fmt(eph.timeScale.fromUnixMs(Date.UTC(2013, 9, 9, 18, 20)).tdbMinusUtc, 4)} s)`);
});
check('UTC sample times are read in TDB: atUnixMs at a sample instant returns that sample', () => {
  const c = combos['geocentric ecliptic, km, UTC'];
  c.parsed.samples.forEach((s, i) => {
    const e = c.traj.atUnixMs(s.time.unixMs);
    assert.equal(e.mode, TRAJECTORY_MODE.SAMPLE);
    assert.equal(e.sample, i);
  });
});

console.log('\n4. Off-sample instants: interpolation against Horizons every minute (108 instants between samples)');
function offSample(traj, label, tol) {
  check(`${label}: within ${tol} km`, () => {
    let worst = 0, at = null, n = 0;
    for (const s of ref1.samples) {
      const e = traj.at(s.jdTdb);
      if (e.mode !== TRAJECTORY_MODE.INTERPOLATED) continue;
      n++;
      const d = km(e.r, s.r);
      if (d > worst) { worst = d; at = s.timeText; }
    }
    assert.ok(n > 0, 'no interpolated instants');
    assert.ok(worst <= tol, `largest error ${worst} km at JD ${at} TDB`);
    info(`${n} instants, largest error ${fmt(worst)} km at JD ${at} TDB (${traj.interpolation})`);
  });
}
offSample(ref, 'heliocentric ecliptic, positions and velocities every 10 min', TOL.HERMITE_10);
offSample(combos['heliocentric ICRF, au, TDB'].traj, 'heliocentric ICRF, positions and velocities every 10 min', TOL.HERMITE_10);
offSample(combos['geocentric ICRF, km, TDB'].traj, 'geocentric ICRF every 10 min (interpolation plus Earth error)', TOL.HERMITE_10 + TOL.EARTH);
offSample(combos['geocentric ecliptic, km, TDB'].traj, 'geocentric ecliptic every 10 min (interpolation plus Earth error)', TOL.HERMITE_10 + TOL.EARTH);
const posOnly = prepare(parseTrajectory(positionsOnly(trajectoryText('ecliptic-sun-km-tdb'))));
check('a positions-only file uses cubic Lagrange interpolation', () => assert.equal(posOnly.interpolation, INTERPOLATION.LAGRANGE));
offSample(posOnly, 'heliocentric ecliptic, positions only every 10 min', TOL.LAGRANGE_10);
const twoMin = prepare(parseTrajectory(everyNth(trajectoryText('ecliptic-sun-km-tdb-1min'), 2)));
offSample(twoMin, 'heliocentric ecliptic, positions and velocities every 2 min (odd minutes)', TOL.HERMITE_2);
check('error profile around closest approach (10-minute samples)', () => {
  const rows = [];
  for (const s of ref1.samples) {
    const e = ref.at(s.jdTdb);
    if (e.mode !== TRAJECTORY_MODE.INTERPOLATED || Math.round((s.jdTdb - ref1.samples[0].jdTdb) * 1440) % 10 !== 5) continue;
    const geo = sub(s.r, earth.stateAt(s.jdTdb).r);
    rows.push(`JD ${s.timeText}: ${fmt(km(e.r, s.r), 2).padStart(6)} km Hermite, ${fmt(km(posOnly.at(s.jdTdb).r, s.r), 2).padStart(6)} km Lagrange, Earth distance ${Math.round(Math.hypot(...geo) * AU_KM)} km`);
  }
  rows.forEach((r) => info(r));
});

console.log('\n5. Modes and sample boundaries');
check('the first and last samples are available; one second outside them is not (no extrapolation)', () => {
  for (const t of [ref, posOnly, combos['geocentric ICRF, km, TDB'].traj]) {
    assert.equal(t.at(t.startJdTdb).mode, TRAJECTORY_MODE.SAMPLE);
    assert.equal(t.at(t.stopJdTdb).mode, TRAJECTORY_MODE.SAMPLE);
    for (const jd of [t.startJdTdb - 1 / DAY_S, t.stopJdTdb + 1 / DAY_S, t.startJdTdb - 1000, NaN, Infinity]) {
      const e = t.at(jd);
      assert.equal(e.mode, TRAJECTORY_MODE.OUT_OF_RANGE, `JD ${jd}`);
      assert.equal(e.r, null);
    }
  }
});
check('between two samples: mode "interpolated" with the indices of the bracketing samples', () => {
  const jd = (ref.samples[3].jdTdb + ref.samples[4].jdTdb) / 2;
  const e = ref.at(jd);
  assert.equal(e.mode, TRAJECTORY_MODE.INTERPOLATED);
  assert.deepEqual(e.between, [3, 4]);
});
check('interpolation is continuous at the samples (1 µs away: within 1 m of the sample)', () => {
  for (const t of [ref, posOnly]) {
    for (const s of t.samples.slice(1, -1)) {
      for (const d of [-1e-6, 1e-6]) {
        const e = t.at(s.jdTdb + d / DAY_S);
        assert.ok(km(e.r, s.r) <= TOL.EXACT, `${t.interpolation}: ${km(e.r, s.r)} km`);
      }
    }
  }
});
check('a single sample is available only at its own instant', () => {
  const one = prepare(parseTrajectory(everyNth(trajectoryText('ecliptic-sun-km-tdb'), 100)));
  assert.equal(one.interpolation, INTERPOLATION.NONE);
  assert.equal(one.at(one.startJdTdb).mode, TRAJECTORY_MODE.SAMPLE);
  assert.equal(one.at(one.startJdTdb + 1 / 1440).mode, TRAJECTORY_MODE.OUT_OF_RANGE);
});
check('the result states the model frame, origin, unit and time scale', () => {
  assert.deepEqual([ref.frame, ref.origin, ref.unit, ref.timeScale], ['ECLIPJ2000', 10, 'au', 'TDB']);
  assert.match(combos['geocentric ICRF, km, TDB'].traj.originSource, /Earth.*DE441/);
});

console.log('\n6. Barycentric files (ORIGIN: 0): the Sun is taken from the model\'s Sun-from-barycenter table');
const sunSsb = eph.origins[0];
const originRef = await readJson(join(ROOT, 'test', 'fixtures', 'horizons-origin-reference.json'));
const sunSsbRef = originRef.references.find((r) => r.origin === 0);
check('the table is Horizons Sun (10) from the Solar System barycenter (500@0), ecliptic J2000, TDB, and is not a scene body', () => {
  assert.ok(sunSsb, 'eph.origins[0] is missing');
  assert.match(sunSsb.data.target.name, /^Sun \(10\)/);
  assert.match(sunSsb.data.center.name, /Solar System Barycenter \(0\)/);
  assert.equal(sunSsb.data.frame, 'Ecliptic of J2000.0');
  assert.equal(sunSsb.data.timeScale, 'TDB');
  assert.ok(!Object.values(eph.bodies).includes(sunSsb) && !('Sun from SSB' in eph.bodies));
  assert.equal(sunSsbRef.frame, 'Ecliptic of J2000.0');
});
check(`the table covers the model's declared coverage and is never extrapolated`, () => {
  assert.equal(sunSsb.coverStart, eph.manifest.coverage.startJdTdb);
  assert.equal(sunSsb.coverStop, eph.manifest.coverage.stopJdTdb);
  assert.throws(() => sunSsb.stateAt(sunSsb.coverStart - 1), /never extrapolated/);
  assert.throws(() => sunSsb.stateAt(sunSsb.coverStop + 1), /never extrapolated/);
});
check(`Sun from the barycenter, interpolated by the model, is within ${TOL.SSB_TABLE * 1e3} m of Horizons at both ends of the coverage and at off-grid instants`, () => {
  let worst = 0, at = null;
  for (const s of sunSsbRef.states) {
    const d = km(sunSsb.stateAt(s.jdTdb).r, s.state.slice(0, 3));
    if (d > worst) { worst = d; at = s.jdTdb; }
  }
  assert.ok(sunSsbRef.states.some((s) => s.jdTdb === eph.manifest.coverage.startJdTdb) && sunSsbRef.states.some((s) => s.jdTdb === eph.manifest.coverage.stopJdTdb), 'both ends are referenced');
  assert.ok(worst <= TOL.SSB_TABLE, `${worst} km at JD ${at}`);
  info(`${sunSsbRef.states.length} instants, largest difference ${fmt(worst * 1e3, 2)} m at JD ${at} TDB (step ${sunSsb.step} d)`);
});
const ssbPos = prepare(parsed('ecliptic-ssb-km-tdb-positions'));
const ssb1 = prepare(parseTrajectory(horizonsToTrajectory(responses['juno-ecliptic-ssb-km-tdb-1min.txt'], { query: manifest.files.find((f) => f.file === 'juno-ecliptic-ssb-km-tdb-1min.txt').query, retrieved: '2026-12-14' })));
check('a barycentric file is accepted; the result is in the Sun-centered scene frame and names the table it used', () => {
  for (const t of [ssbPos, ssb1]) {
    assert.deepEqual([t.frame, t.origin, t.unit, t.timeScale], ['ECLIPJ2000', 10, 'au', 'TDB']);
    assert.equal(t.metadata.origin, 0);
    assert.match(t.originSource, /Sun about the Solar System barycenter.*DE441.*subtracted/);
  }
  assert.equal(ssbPos.interpolation, INTERPOLATION.LAGRANGE);
  assert.equal(ssb1.interpolation, INTERPOLATION.HERMITE);
});
// Horizons gives the heliocentric and geocentric Juno files relative to the Sun and Earth of the
// Juno trajectory kernel ({source: Juno_merged} in their headers) and the barycentric files
// relative to the DE441 barycenter. The two Suns differ, so a barycentric file moved to the
// Sun is checked against Horizons' DE441 Sun at the same instants (sun-ecliptic-ssb-km-tdb.txt,
// listed under "references" in queries.json), and its difference to the heliocentric file is
// reported, not used as an error.
const sunRef = manifest.references.find((f) => f.file === 'sun-ecliptic-ssb-km-tdb.txt');
const sunRows = horizonsRows(await read(join(HZ, sunRef.file)));
const jdMatch = (a, b) => Math.abs(a - b) <= SAMPLE_MATCH_DAYS;
const ssbRowsPos = horizonsRows(responses['juno-ecliptic-ssb-km-tdb-positions.txt']);
const ssbRows1 = horizonsRows(responses['juno-ecliptic-ssb-km-tdb-1min.txt']);
check('the Sun reference is Horizons Sun (10) from the Solar System barycenter, DE441, at the 13 flyby instants', () => {
  const text = responses['juno-ecliptic-ssb-km-tdb-positions.txt'];
  assert.match(text, /Center body name: Solar System Barycenter \(0\)\s+\{source: DE441\}/);
  assert.equal(sunRows.length, 13);
  sunRows.forEach((row, i) => assert.ok(jdMatch(row.jd, ssbRowsPos[i].jd)));
});
check(`at the samples, Juno from the barycenter moved to the Sun equals Horizons (Juno - Sun, both from the DE441 barycenter) within ${TOL.SSB_TABLE * 1e3} m (10-minute positions and 1-minute states)`, () => {
  let worst = 0, n = 0;
  const expectAt = (row, sun) => [0, 1, 2].map((k) => (row.values[k] - sun.values[k]) / AU_KM);
  for (const sun of sunRows) {
    const p = ssbRowsPos.find((r) => jdMatch(r.jd, sun.jd));
    const q = ssbRows1.find((r) => jdMatch(r.jd, sun.jd));
    worst = Math.max(worst, km(ssbPos.at(p.jd).r, expectAt(p, sun)), km(ssb1.at(q.jd).r, expectAt(q, sun)));
    n += 2;
  }
  assert.ok(worst <= TOL.SSB_TABLE, `${worst} km`);
  info(`${n} samples, largest difference ${fmt(worst * 1e3, 2)} m (the Sun-from-barycenter table error at these instants)`);
});
check('the shifted velocity equals Horizons (Juno - Sun, DE441) within 1 mm/s (1-minute states)', () => {
  let worst = 0;
  for (const sun of sunRows) {
    const q = ssbRows1.find((r) => jdMatch(r.jd, sun.jd));
    const v = ssb1.stateAt(q.jd).v.map((x) => x * AU_KM / DAY_S);
    worst = Math.max(worst, Math.hypot(...[0, 1, 2].map((k) => v[k] - (q.values[3 + k] - sun.values[3 + k]))));
  }
  assert.ok(worst <= 1e-6, `${worst} km/s`);
  info(`largest difference ${fmt(worst * 1e6, 4)} mm/s`);
});
check('against the heliocentric Horizons file the result differs by one constant vector, the offset between the Sun of the Juno kernel and the DE441 Sun (reported, not an error)', () => {
  const diffs = ssb1.samples.map((s, i) => {
    assert.ok(jdMatch(s.jdTdb, ref1.samples[i].jdTdb));
    return [0, 1, 2].map((k) => (ssb1.at(s.jdTdb).r[k] - ref1.samples[i].r[k]) * AU_KM);
  });
  const spread = Math.max(...diffs.map((d) => Math.hypot(...[0, 1, 2].map((k) => d[k] - diffs[0][k]))));
  assert.ok(spread <= TOL.SSB_TABLE, `the offset changes by ${spread} km over the flyby`);
  info(`offset ${fmt(Math.hypot(...diffs[0]), 1)} km (${diffs[0].map((x) => fmt(x, 1)).join(', ')} km), constant within ${fmt(spread * 1e3, 2)} m over the two hours`);
});
check(`off-sample: barycentric positions every 10 min (cubic Lagrange) against the barycentric 1-minute states moved to the Sun, within ${TOL.LAGRANGE_10} km`, () => {
  let worst = 0, n = 0;
  for (const s of ssb1.samples) {
    const a = ssbPos.at(s.jdTdb);
    if (a.mode !== TRAJECTORY_MODE.INTERPOLATED) continue;
    n++;
    worst = Math.max(worst, km(a.r, ssb1.at(s.jdTdb).r));
  }
  assert.ok(n > 100 && worst <= TOL.LAGRANGE_10, `${n} instants, ${worst} km`);
  info(`${n} instants, largest difference ${fmt(worst)} km (the same interpolation error as the heliocentric positions-only file)`);
});

console.log('\n7. Origins and times the model cannot evaluate are refused');
function expectRefusal(label, p, code) {
  check(`${label} -> ${code}`, () => {
    const r = prepareTrajectory(p, eph);
    assert.equal(r.trajectory, null);
    assert.equal(r.errors.length, 1);
    assert.equal(r.errors[0].code, code, JSON.stringify(r.errors));
    assert.ok(r.errors[0].message.length > 20);
  });
}
check('Solar System barycenter origin (ORIGIN: 0) without the model\'s Sun-from-barycenter table -> unsupported-origin', () => {
  const r = prepareTrajectory(parsed('ecliptic-ssb-km-tdb-positions'), { ...eph, origins: {} });
  assert.equal(r.trajectory, null);
  assert.equal(r.errors[0].code, 'unsupported-origin');
});
const shiftedSsb = (days) => { const p = parsed('ecliptic-ssb-km-tdb-positions'); p.samples = p.samples.map((s) => ({ ...s, time: { scale: 'TDB', jd: s.time.jd + days } })); return p; };
expectRefusal('barycentric samples after the Sun-from-barycenter table coverage (2031)', shiftedSsb(7000), 'origin-outside-coverage');
expectRefusal('barycentric samples before the Sun-from-barycenter table coverage (2000)', shiftedSsb(-6000), 'origin-outside-coverage');
const shifted = (days) => { const p = parsed('ecliptic-earth-km-tdb'); p.samples = p.samples.map((s) => ({ ...s, time: { scale: 'TDB', jd: s.time.jd + days } })); return p; };
expectRefusal('Earth-centered samples after the model\'s Earth coverage (2031)', shifted(7000), 'origin-outside-coverage');
expectRefusal('Earth-centered samples before the model\'s Earth coverage (2000)', shifted(-6000), 'origin-outside-coverage');
check('Sun-centered samples outside the body coverage are accepted (no model ephemeris is needed)', () => {
  const p = parsed('ecliptic-sun-km-tdb');
  p.samples = p.samples.map((s) => ({ ...s, time: { scale: 'TDB', jd: s.time.jd + 7000 } }));
  assert.deepEqual(prepareTrajectory(p, eph).errors, []);
});
const early = parsed('ecliptic-earth-km-utc');
early.samples = early.samples.map((s) => ({ ...s, time: { scale: 'UTC', unixMs: s.time.unixMs - Date.UTC(2013, 0, 1) } }));
expectRefusal('UTC samples before the leap-second table (1972)', early, 'time-scale-unavailable');
const bad = parseTrajectory(trajectoryText('ecliptic-sun-km-tdb').replace('# CORRECTION: NONE', '# CORRECTION: LT'));
expectRefusal('a file with parse errors', bad, 'invalid-trajectory');
check('the parsed input is not modified', () => {
  const p = parsed('icrf-earth-km-tdb');
  const copy = structuredClone(p);
  prepareTrajectory(p, eph);
  assert.deepEqual(p, copy);
});

console.log('\n8. Documentation and portability');
check('every refusal code is documented', () => {
  const codes = [...new Set([...moduleSource.matchAll(/fail\('([a-z-]+)'/g)].map((m) => m[1]))];
  assert.ok(codes.length >= 6);
  const missing = codes.filter((c) => !docText.includes(`| \`${c}\` |`));
  assert.deepEqual(missing, [], `not in docs/trajectory-import.md: ${missing.join(', ')}`);
});
check('the documented tolerances are the ones checked here', () => {
  for (const [k, v] of Object.entries(TOL)) if (k !== 'EXACT') assert.ok(docText.includes(`${v * (v < 1 ? 1000 : 1)} ${v < 1 ? 'm' : 'km'}`), `${k} = ${v} km not in the doc`);
});
check('the module runs in a browser: no imports, no Node or DOM globals', () => {
  assert.deepEqual([...moduleSource.matchAll(/^import .*$/gm)], []);
  assert.ok(!/\b(?:require\(|process\.|document\.|window\.)/.test(moduleSource));
});

console.log(failures ? `\n${failures} check(s) failed` : '\nAll trajectory transform checks passed');
process.exit(failures ? 1 : 0);
