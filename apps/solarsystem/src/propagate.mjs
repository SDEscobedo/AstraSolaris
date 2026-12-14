// Propagated trajectories, step 2 (issue #85): two-body Keplerian propagation of an
// astra-elements/1 set (docs/elements-import.md) to positions and velocities.
//
// Pure functions with no DOM, Three.js or Node dependency, like src/elements.mjs (#84) and
// src/trajectory.mjs (#69), so the same code runs in the browser and in the checks. Browser
// bundles are built with Rollup 2 and terser 4, so this file avoids `?.` and `??`.
//
// Model: the object moves on the fixed ellipse given by the osculating elements around a point
// mass with the file's GM (GM_SOURCE). No planetary perturbations, no relativistic terms, no
// non-gravitational forces. The result is the shape parseTrajectory() returns (heliocentric,
// ECLIPJ2000, TDB, km and km/s, with velocities), so prepareTrajectory() places it in the model
// like an imported file; every sample is marked `propagated: true` and the metadata carries the
// model, its assumptions and the validity range measured against JPL Horizons (VALIDITY).

/** Kepler's equation E - e sin E = M is solved by Newton's method until |dE| <= this (rad). */
export const KEPLER_TOLERANCE_RAD = 1e-14;
/** Newton iterations before the solver gives up (it converges in under 10 for 0 <= e < 1). */
export const KEPLER_MAX_ITERATIONS = 50;

export const PROPAGATION_MODEL = 'two-body Keplerian';
export const PROPAGATION_ASSUMPTIONS =
  'point-mass central body with the given GM; no planetary perturbations, relativistic terms or non-gravitational forces';

/**
 * Validity range measured for issue #85 against JPL Horizons (scripts/verify-propagation.mjs,
 * docs/elements-import.md, "Two-body propagation"). Within `withinDays` of the elements' epoch
 * the measured position error stayed below `toleranceKm`; within `displayDays` it stayed below
 * `displayToleranceKm`. Outside `displayDays` the propagated positions are a display aid only.
 * Measured for one main-belt-crossing near-Earth asteroid (101955 Bennu, elements of
 * 2021-01-01 TDB); the error of another object depends on its planetary encounters.
 */
export const VALIDITY = {
  withinDays: 30,
  toleranceKm: 1000,
  displayDays: 100,
  displayToleranceKm: 10000,
  measuredFor: '101955 Bennu, osculating elements of 2021-01-01 TDB (JPL Horizons, ORX_merged_DE424)',
};

const DAY_S = 86400;
const AU_KM = 149597870.7;
const DEG = Math.PI / 180;
const TWO_PI = 2 * Math.PI;

function fail(code, message) {
  return { metadata: null, samples: [], warnings: [], errors: [{ code, message }] };
}

/**
 * Solve Kepler's equation for the eccentric anomaly.
 * @param {number} m  mean anomaly (rad)
 * @param {number} e  eccentricity, 0 <= e < 1
 * @returns {{E:number, iterations:number, converged:boolean}}
 */
export function solveKepler(m, e) {
  // Reduce M to (-pi, pi]; E differs from M by at most e, so it stays in the same turn.
  let mr = m - TWO_PI * Math.floor((m + Math.PI) / TWO_PI);
  if (mr <= -Math.PI) mr += TWO_PI;
  let E = e < 0.8 ? mr : (mr >= 0 ? Math.PI : -Math.PI);
  for (let i = 1; i <= KEPLER_MAX_ITERATIONS; i++) {
    const f = E - e * Math.sin(E) - mr;
    const d = f / (1 - e * Math.cos(E));
    E -= d;
    if (Math.abs(d) <= KEPLER_TOLERANCE_RAD) return { E: E + (m - mr), iterations: i, converged: true };
  }
  return { E: E + (m - mr), iterations: KEPLER_MAX_ITERATIONS, converged: false };
}

/**
 * Elements (in km, km^3/s^2, radians) to the state at mean anomaly m.
 * @returns {{r:number[], v:number[], E:number}|null} km and km/s, ecliptic J2000; null if Kepler fails
 */
function stateFromAnomaly(k, m) {
  const sol = solveKepler(m, k.e);
  if (!sol.converged) return null;
  const E = sol.E;
  const cosE = Math.cos(E), sinE = Math.sin(E);
  const rad = k.a * (1 - k.e * cosE);
  // Perifocal frame: x toward perihelion, y 90 degrees ahead in the direction of motion.
  const xp = k.a * (cosE - k.e);
  const yp = k.b * sinE;
  const f = Math.sqrt(k.gm * k.a) / rad;
  const vxp = -f * sinE;
  const vyp = f * k.sq * cosE;
  const p = k.P, q = k.Q;
  return {
    r: [p[0] * xp + q[0] * yp, p[1] * xp + q[1] * yp, p[2] * xp + q[2] * yp],
    v: [p[0] * vxp + q[0] * vyp, p[1] * vxp + q[1] * vyp, p[2] * vxp + q[2] * vyp],
    E,
  };
}

/**
 * Constants of the orbit from a parseElements() result's `elements`, in km, s and rad.
 * @returns {{e, a, b, sq, gm, n, m0, epochJdTdb, P, Q, periodDays}}
 */
export function orbitConstants(el) {
  const distKm = el.distanceUnit === 'au' ? AU_KM : 1;
  const e = el.ec;
  const a = el.a * distKm;
  const gm = el.gm.kmS;
  const i = el.inc * DEG, om = el.om * DEG, w = el.w * DEG;
  const cO = Math.cos(om), sO = Math.sin(om), ci = Math.cos(i), si = Math.sin(i), cw = Math.cos(w), sw = Math.sin(w);
  // Unit vectors toward perihelion (P) and 90 degrees ahead in the orbit plane (Q), ecliptic J2000.
  const P = [cO * cw - sO * sw * ci, sO * cw + cO * sw * ci, sw * si];
  const Q = [-cO * sw - sO * cw * ci, -sO * sw + cO * cw * ci, cw * si];
  const sq = Math.sqrt(1 - e * e);
  const n = Math.sqrt(gm / (a * a * a)); // rad/s
  return {
    e, a, b: a * sq, sq, gm, n, m0: el.ma * DEG, epochJdTdb: el.epochJdTdb, P, Q,
    periodDays: TWO_PI / n / DAY_S,
  };
}

/**
 * State at one TDB instant, without the trajectory wrapper.
 * @param {object} el  parseElements(...).elements
 * @param {number} jdTdb
 * @returns {{r:number[], v:number[]}|null}  km and km/s, heliocentric ecliptic J2000
 */
export function stateAt(el, jdTdb) {
  const k = orbitConstants(el);
  const s = stateFromAnomaly(k, k.m0 + k.n * (jdTdb - k.epochJdTdb) * DAY_S);
  return s ? { r: s.r, v: s.v } : null;
}

/**
 * Propagate an osculating element set to a list of TDB instants.
 *
 * @param {{ok:boolean, elements:object, metadata:object}|object} input  parseElements() result
 *   (or its `elements`, with `metadata` omitted)
 * @param {number[]} tdbJdList  Julian Dates in TDB, strictly increasing
 * @returns {{metadata:object|null, samples:object[], warnings:object[], errors:object[]}}
 *   Same shape as parseTrajectory(): samples are `{line: null, timeText, time: {scale: 'TDB', jd},
 *   position: [km], velocity: [km/s], propagated: true}`; metadata states ORIGIN 10, TDB, JD,
 *   ECLIPJ2000, km and km/s, and `propagation` gives the model, GM and its source, the Kepler
 *   tolerance and the validity range. Errors: invalid-elements, unsupported-orbit, no-times,
 *   invalid-time, non-monotonic-times, kepler-not-converged.
 */
export function propagateElements(input, tdbJdList) {
  const el = input && input.elements ? input.elements : input;
  const meta = input && input.metadata ? input.metadata : null;
  if ((input && input.ok === false) || !el || !Number.isFinite(el.ec) || !Number.isFinite(el.a) || !el.gm || !Number.isFinite(el.gm.kmS)) {
    return fail('invalid-elements', 'The element set has errors or is missing values; fix it (docs/elements-import.md) before it can be propagated.');
  }
  if (!(el.ec >= 0 && el.ec < 1 && el.a > 0 && el.gm.kmS > 0)) {
    return fail('unsupported-orbit', `Only elliptic orbits (0 <= EC < 1, A > 0) with a positive GM can be propagated; got EC ${el.ec}, A ${el.a}.`);
  }
  if (el.center !== 10 || el.frame !== 'ECLIPJ2000') {
    return fail('unsupported-orbit', 'Only heliocentric elements (CENTER 10) in ECLIPJ2000 can be propagated.');
  }
  if (!Array.isArray(tdbJdList) || !tdbJdList.length) return fail('no-times', 'No TDB instants were given to propagate to.');
  for (let i = 0; i < tdbJdList.length; i++) {
    if (!Number.isFinite(tdbJdList[i])) return fail('invalid-time', `Instant ${i + 1} (${tdbJdList[i]}) is not a finite Julian Date.`);
    if (i > 0 && !(tdbJdList[i] > tdbJdList[i - 1])) {
      return fail('non-monotonic-times', `Instants ${i} and ${i + 1} (JD ${tdbJdList[i - 1]} and ${tdbJdList[i]} TDB) are not in increasing order.`);
    }
  }

  const k = orbitConstants(el);
  const samples = [];
  for (const jd of tdbJdList) {
    const s = stateFromAnomaly(k, k.m0 + k.n * (jd - k.epochJdTdb) * DAY_S);
    if (!s) return fail('kepler-not-converged', `Kepler's equation did not converge at JD ${jd} TDB (EC ${el.ec}).`);
    samples.push({ line: null, timeText: `JD ${jd} TDB`, time: { scale: 'TDB', jd }, position: s.r, velocity: s.v, propagated: true });
  }

  const gmSource = el.gm.source || (meta && meta.gm ? meta.gm.source : null);
  const objectName = meta && meta.object ? meta.object.name : null;
  const objectId = meta && meta.object ? meta.object.id : null;
  const span = [tdbJdList[0] - el.epochJdTdb, tdbJdList[tdbJdList.length - 1] - el.epochJdTdb];
  const maxOffset = Math.max(Math.abs(span[0]), Math.abs(span[1]));
  const warnings = [];
  if (maxOffset > VALIDITY.displayDays) {
    warnings.push({
      code: 'outside-validity',
      message: `Instants reach ${Math.round(maxOffset * 10) / 10} days from the elements' epoch; beyond ${VALIDITY.displayDays} days the two-body positions are a display aid only (measured error above ${VALIDITY.displayToleranceKm} km).`,
    });
  }

  const metadata = {
    format: 'astra-elements', version: 1,
    timeScale: 'TDB', timeFormat: 'JD',
    positionUnit: 'km', velocityUnit: 'km/s', hasVelocity: true,
    frame: 'ECLIPJ2000', frameName: 'Ecliptic and mean equinox of J2000.0',
    origin: 10, originName: 'Sun center',
    correction: 'NONE',
    object: { name: objectName, id: objectId },
    source: meta && meta.source ? { text: meta.source.text, url: meta.source.url, retrieved: meta.source.retrieved } : { text: null, url: null, retrieved: null },
    comments: [],
    extensions: {},
    fields: {},
    propagated: true,
    propagation: {
      model: `${PROPAGATION_MODEL}, GM from ${gmSource || 'an unstated source'}, no perturbations`,
      assumptions: PROPAGATION_ASSUMPTIONS,
      gmKm3S2: el.gm.kmS,
      gmSource,
      epochJdTdb: el.epochJdTdb,
      periodDays: k.periodDays,
      keplerToleranceRad: KEPLER_TOLERANCE_RAD,
      validity: VALIDITY,
      maxOffsetDays: maxOffset,
    },
  };
  return { metadata, samples, warnings, errors: [] };
}
