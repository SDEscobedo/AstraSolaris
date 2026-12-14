// Trajectory import, step 4 (issue #72): closest approach of an imported trajectory to a body.
//
// Pure functions with no DOM, Three.js or Node dependency, like src/trajectory.mjs (#69) and
// src/trajectory-transform.mjs (#70), so the app and scripts/verify-closest-approach.mjs (part of
// pnpm test) run the same code. Specification and validation: docs/trajectory-import.md,
// "Closest approach".
//
// Method
//   1. Search: the distance between the trajectory (prepareTrajectory().at()) and the body's
//      center (the model ephemeris, at the same TDB instant) is evaluated at every sample and at
//      evenly spaced instants inside each sample interval (GRID_PER_INTERVAL per interval).
//   2. Refinement: golden-section search for the minimum of that distance on the trajectory's
//      own interpolant, between the grid points on either side of the smallest one, until the
//      bracket is shorter than TIME_TOLERANCE_S.
//   The result is the closest approach of the interpolated trajectory. The numerical tolerance is
//   TIME_TOLERANCE_S in time; the distance near a minimum changes with the square of the time
//   offset, so its numerical error is below a millimetre at flyby speeds. Interpolation error with
//   respect to the real trajectory is a property of the file's sampling and is not included; it is
//   measured for the validated event in the documentation.
//   Nothing is extrapolated. When the smallest distance is at the first or last sample, the result
//   is flagged: the real closest approach may lie outside the file.

import { AU_KM, DAY_S, INTERPOLATION, TRAJECTORY_MODE } from './trajectory-transform.mjs';
import { tdbJdToUtcMs, jdToUnixMs } from './ephemeris.mjs';
import { MEAN_RADII } from './body-radii.mjs';

/** Grid instants per sample interval in the search (the sample itself and 15 inside the interval). */
export const GRID_PER_INTERVAL = 16;
/** Most distance evaluations in the search; a very long file gets fewer grid points per interval. */
const MAX_GRID = 100000;
/** Width of the final refinement bracket, in seconds (the numerical time tolerance). */
export const TIME_TOLERANCE_S = 1e-3;

export const METHOD_TEXT = `distance from the body center searched at every sample and ${GRID_PER_INTERVAL - 1} evenly spaced instants inside each sample interval, then refined by golden-section search on the trajectory's interpolant to ${TIME_TOLERANCE_S * 1000} ms (numerical tolerance; the interpolation error of the file's sampling is not included)`;

const SUN_NAIF = 10;
const GOLDEN = (Math.sqrt(5) - 1) / 2;

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => Math.sqrt(dot(a, a));

function refuse(code, message) {
  return { ok: false, error: { code, message } };
}

/** "Earth (399)" -> 399 */
function naifOf(text) {
  const m = /\((-?\d+)\)\s*$/.exec(String(text || ''));
  return m ? Number(m[1]) : null;
}

/** Bodies whose center the model places from a tabulated ephemeris (the bodies `closest` accepts). */
export function closestApproachBodies(eph) {
  return ['Sun'].concat(Object.keys(eph.bodies).filter((n) => resolveBody(eph, n).ok));
}

/**
 * The model position of a body's center, as `closest` uses it.
 * @returns {{ok:true, name, naifId, at(jd):{r,v}, covers(jd):boolean, coverText, source, radius}
 *          | {ok:false, error:{code, message}}}
 */
export function resolveBody(eph, requested) {
  const want = String(requested || '').trim().toLowerCase();
  const names = ['Sun'].concat(Object.keys(eph.bodies));
  const name = names.find((n) => n.toLowerCase() === want);
  if (!name) return refuse('unknown-body', `Unknown body "${requested}".`);
  const radius = MEAN_RADII[name] || null;
  if (name === 'Sun') {
    return { ok: true, name, naifId: SUN_NAIF, at: () => ({ r: [0, 0, 0], v: [0, 0, 0] }), covers: () => true,
      coverText: 'any date', source: 'scene origin (Sun center)', radius };
  }
  const body = eph.bodies[name];
  const d = body.data || {};
  if (!body.covers || !d.target || typeof body.coverStart !== 'number') {
    return refuse('approximate-body', `${name}'s model position is an approximate two-body orbit at every date, not a tabulated ephemeris, so a closest approach to it would not be meaningful.`);
  }
  if (d.point !== 'body center') {
    return refuse('barycenter-body', `The model places ${name} at its ${d.point || 'system barycenter'} (${d.target.name}), not at the planet's center, so the distance from its center is not available.`);
  }
  const centerId = naifOf(d.center && d.center.name);
  const own = (jd) => { const s = body.stateAt(jd); return { r: s.r, v: s.v }; };
  let at, covers, source = `${d.target.name} from ${d.center.name}, ${d.target.source}, ${d.interpolation || 'tabulated'}`;
  if (centerId === SUN_NAIF) {
    at = own;
    covers = (jd) => body.covers(jd);
  } else {
    // Tabulated relative to another body (the Moon from the Earth): add that body's heliocentric center.
    const parentName = Object.keys(eph.bodies).find((n) => {
      const pd = eph.bodies[n].data;
      return pd && pd.target && naifOf(pd.target.name) === centerId && pd.point === 'body center' && naifOf(pd.center && pd.center.name) === SUN_NAIF;
    });
    if (!parentName) return refuse('unsupported-body', `${name} is tabulated relative to ${d.center && d.center.name}, which the model cannot place relative to the Sun.`);
    const parent = eph.bodies[parentName];
    at = (jd) => { const a = own(jd), p = parent.stateAt(jd); return { r: add(a.r, p.r), v: add(a.v, p.v) }; };
    covers = (jd) => body.covers(jd) && parent.covers(jd);
    source += ` plus ${parent.data.target.name} from ${parent.data.center.name}, ${parent.data.target.source}`;
  }
  return { ok: true, name, naifId: naifOf(d.target.name), at, covers, coverText: `JD ${body.coverStart} to ${body.coverStop} TDB`, source, radius };
}

/**
 * Closest approach of a prepared trajectory to a body's center over the trajectory's samples.
 *
 * @param {object} trajectory  prepareTrajectory().trajectory
 * @param {{bodies:object, timeScale:object}} eph  loadEphemerides() result
 * @param {string} bodyName    a body in the model (case-insensitive), see closestApproachBodies()
 * @returns {{ok:true, result:object} | {ok:false, error:{code:string, message:string}}}
 *   result: { body, naifId, jdTdb, utcMs, tdbMinusUtc, distanceKm, altitudeKm, radius, speedKmS,
 *             rangeRateKmS, mode, sample, between, interpolation, atBoundary, localMinima,
 *             sameOrigin, bodySource, originSource, gridPerInterval, timeToleranceS, method }
 */
export function closestApproach(trajectory, eph, bodyName) {
  if (!trajectory || !trajectory.samples || !trajectory.samples.length || typeof trajectory.at !== 'function') {
    return refuse('no-trajectory', 'No imported trajectory to analyze.');
  }
  const body = resolveBody(eph, bodyName);
  if (!body.ok) {
    if (body.error.code === 'unknown-body') body.error.message += ` Bodies with a tabulated center in the model: ${closestApproachBodies(eph).join(', ')}.`;
    return body;
  }
  const t0 = trajectory.startJdTdb, t1 = trajectory.stopJdTdb;
  if (!body.covers(t0) || !body.covers(t1)) {
    return refuse('body-outside-coverage', `The trajectory spans TDB JD ${t0} to ${t1}, but the model's ${body.name} ephemeris covers only ${body.coverText}; outside it ${body.name}'s position is an approximate extrapolation, so no closest approach is computed.`);
  }

  const distance = (jd) => {
    const p = trajectory.at(jd);
    return p.r ? norm(sub(p.r, body.at(jd).r)) : Infinity;
  };

  // 1. Search on the samples and inside each interval.
  const times = trajectory.samples.map((s) => s.jdTdb);
  const intervals = times.length - 1;
  const perInterval = intervals > 0 ? Math.max(1, Math.min(GRID_PER_INTERVAL, Math.floor(MAX_GRID / intervals))) : 1;
  const grid = [];
  for (let i = 0; i < intervals; i++) {
    for (let k = 0; k < perInterval; k++) grid.push(k === 0 ? times[i] : times[i] + (times[i + 1] - times[i]) * k / perInterval);
  }
  grid.push(times[times.length - 1]);
  const dist = grid.map(distance);
  let j = 0;
  for (let k = 1; k < dist.length; k++) if (dist[k] < dist[j]) j = k;
  let localMinima = 0;
  for (let k = 0; k < dist.length; k++) {
    const left = k === 0 ? Infinity : dist[k - 1], right = k === dist.length - 1 ? Infinity : dist[k + 1];
    if (dist[k] < left && dist[k] <= right) localMinima++;
  }

  // 2. Golden-section refinement between the neighbouring grid points.
  let best = grid[j], bestD = dist[j];
  if (grid.length > 1) {
    let lo = grid[Math.max(0, j - 1)], hi = grid[Math.min(grid.length - 1, j + 1)];
    const tol = TIME_TOLERANCE_S / DAY_S;
    let x1 = hi - GOLDEN * (hi - lo), x2 = lo + GOLDEN * (hi - lo);
    let d1 = distance(x1), d2 = distance(x2);
    for (let it = 0; it < 200 && hi - lo > tol; it++) {
      if (d1 <= d2) { hi = x2; x2 = x1; d2 = d1; x1 = hi - GOLDEN * (hi - lo); d1 = distance(x1); }
      else { lo = x1; x1 = x2; d1 = d2; x2 = lo + GOLDEN * (hi - lo); d2 = distance(x2); }
    }
    const mid = (lo + hi) / 2, dm = distance(mid);
    if (dm < bestD) { best = mid; bestD = dm; }
  }
  // A minimum at either end of the samples stays at that sample.
  const atBoundary = (best - t0) * DAY_S <= TIME_TOLERANCE_S || (t1 - best) * DAY_S <= TIME_TOLERANCE_S;
  if (atBoundary) best = (best - t0) < (t1 - best) ? t0 : t1;

  const state = trajectory.stateAt ? trajectory.stateAt(best) : Object.assign(trajectory.at(best), { v: null });
  const b = body.at(best);
  const rel = sub(state.r, b.r);
  const distanceKm = norm(rel) * AU_KM;
  const relV = state.v ? sub(state.v, b.v) : null;
  const kmS = AU_KM / DAY_S;
  const ts = eph.timeScale;
  const utcMs = ts ? tdbJdToUtcMs(ts, best) : NaN;
  const m = trajectory.metadata || {};

  return {
    ok: true,
    result: {
      body: body.name,
      naifId: body.naifId,
      jdTdb: best,
      utcMs,
      tdbMinusUtc: ts ? ts.fromUnixMs(utcMs).tdbMinusUtc : NaN,
      distanceKm,
      radius: body.radius,
      altitudeKm: body.radius ? distanceKm - body.radius.km : null,
      speedKmS: relV ? norm(relV) * kmS : null,
      rangeRateKmS: relV ? dot(rel, relV) / norm(rel) * kmS : null,
      mode: state.mode,
      sample: state.mode === TRAJECTORY_MODE.SAMPLE ? state.sample : null,
      between: state.mode === TRAJECTORY_MODE.INTERPOLATED ? state.between : null,
      interpolation: trajectory.interpolation,
      atBoundary: atBoundary && times.length > 1,
      localMinima,
      sameOrigin: m.origin === body.naifId,
      bodySource: body.source,
      originSource: trajectory.originSource,
      gridPerInterval: perInterval,
      timeToleranceS: TIME_TOLERANCE_S,
      method: trajectory.samples.length === 1 ? 'single sample: its distance only' : METHOD_TEXT,
      startJdTdb: t0,
      stopJdTdb: t1,
    },
  };
}

/** "2013-10-09 19:22:32.091 TDB" for a TDB Julian Date, or "... UTC" for a UTC instant in ms. */
export function formatInstant(value, scale) {
  const ms = scale === 'TDB' ? jdToUnixMs(value) : value;
  const d = new Date(Math.round(ms));
  return isNaN(d.getTime()) ? String(value) + ' ' + scale : d.toISOString().replace('T', ' ').replace('Z', ' ' + scale);
}

/** UTC `date` argument of the closest approach, to the second (what the `date` command accepts). */
export function closestDateArgument(result) {
  return new Date(Math.round(result.utcMs / 1000) * 1000).toISOString().replace(/\.000Z$/, '');
}

const INTERP = {
  [INTERPOLATION.HERMITE]: 'cubic Hermite (positions and velocities)',
  [INTERPOLATION.LAGRANGE]: 'cubic Lagrange through four samples (positions only)',
  [INTERPOLATION.NONE]: 'none (one sample)',
};

const km = (x, d = 3) => x.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }).replace(/,/g, ' ');

/**
 * Text lines for the terminal and the Scientific panel. Both show the same values.
 * @param {object} result       closestApproach().result
 * @param {object} trajectory   the prepared trajectory (sample line numbers)
 * @param {string} label        "Juno (spacecraft) · imported"
 */
export function describeClosestApproach(result, trajectory, label) {
  const r = result;
  const n = trajectory.samples.length;
  // A path propagated from orbital elements (issue #86) has computed points, not file lines.
  const propagated = trajectory.propagated === true;
  const sampleText = (i) => propagated ? `propagated point ${i + 1} of ${n}` : `sample ${i + 1} of ${n} (line ${trajectory.samples[i].line})`;
  const where = r.mode === TRAJECTORY_MODE.SAMPLE ? `at ${sampleText(r.sample)}, ${propagated ? 'a two-body state' : 'the value in the file'}`
    : `interpolated between ${sampleText(r.between[0])} and ${propagated ? 'point' : 'sample'} ${r.between[1] + 1}`;
  const lines = [
    `Closest approach of ${label} to ${r.body} (center), within its ${propagated ? 'validity range' : 'samples'} ${formatInstant(r.startJdTdb, 'TDB')} to ${formatInstant(r.stopJdTdb, 'TDB')}:`,
    `Time: ${formatInstant(r.jdTdb, 'TDB')} = ${formatInstant(r.utcMs, 'UTC')} (TDB − UTC ${r.tdbMinusUtc.toFixed(3)} s; JD ${r.jdTdb.toFixed(8)} TDB)`,
    `Distance from ${r.body}'s center: ${km(r.distanceKm)} km` + (r.radius
      ? ` · altitude above the mean radius (${String(r.radius.km)} km, JPL Horizons): ${km(r.altitudeKm)} km`
      : ` · altitude not available (no cited mean radius for ${r.body} in the model)`),
    r.speedKmS !== null ? `Relative speed: ${r.speedKmS.toFixed(4)} km/s (range rate ${r.rangeRateKmS.toExponential(1)} km/s)`
      : 'Relative speed: not available (the file has no velocities)',
    `Interpolation: ${INTERP[r.interpolation]}, ${where}.`,
    r.sameOrigin ? `Relative position: the file's own ${r.body}-centered samples (the model's ${r.body} ephemeris cancels).`
      : `Relative position: file placed with the ${r.originSource}; ${r.body} from the ${r.bodySource}. Both model ephemeris errors are included.`,
    `Method: ${r.method}. Frame ecliptic J2000, geometric states, TDB.`,
  ];
  if (propagated) {
    const v = trajectory.propagation && trajectory.propagation.validity;
    lines.push('Positions propagated from orbital elements with a two-body model, not a tabulated trajectory'
      + (v ? `: measured error under ${v.toleranceKm} km within ${v.withinDays} days of the epoch and under ${v.displayToleranceKm} km within ${v.displayDays} days, for ${v.measuredFor}.` : '.'));
  }
  if (r.atBoundary) lines.push(propagated
    ? `At the ${r.jdTdb === r.startJdTdb ? 'start' : 'end'} of the validity range: the distance is still decreasing there, so the real closest approach may be outside it.`
    : `At the ${r.jdTdb === r.startJdTdb ? 'first' : 'last'} sample: the distance is still decreasing there, so the real closest approach may be outside the file.`);
  if (r.localMinima > 1) lines.push(`${r.localMinima} local minima of the distance within the ${propagated ? 'validity range' : 'samples'}; the smallest is given.`);
  return lines;
}
