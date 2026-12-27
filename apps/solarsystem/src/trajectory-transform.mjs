// Trajectory import, step 2 (issue #70): place a parsed trajectory in the model's frame,
// origin, unit and time scale, and evaluate it at any simulation instant inside its samples.
//
// Pure functions with no DOM, Three.js or Node dependency, like src/trajectory.mjs (#69) and
// src/ephemeris.mjs. Specification and validation: docs/trajectory-import.md, "Transformation
// into the model frame"; checks: scripts/verify-trajectory-transform.mjs (part of pnpm test).
//
// Model conventions (src/ephemeris.mjs, data/horizons/PROVENANCE.md)
//   Frame   ecliptic of J2000.0 as Horizons defines it (REF_PLANE=ECLIPTIC, REF_SYSTEM=ICRF)
//   Origin  the Sun's center (the scene origin; planets are tabulated from 500@10)
//   Unit    au (positions), au/d (velocities)
//   Time    Julian Date in TDB; the UTC simulation clock is converted with createTimeScale()
//
// Nothing is extrapolated: outside the first and last sample, the position is unavailable.

/**
 * Kilometres per astronomical unit, as stated in the Horizons output:
 * "Symbol meaning [1 au= 149597870.700 km, 1 day= 86400.0 s]" in
 * test/fixtures/trajectory/horizons/juno-icrf-sun-au-tdb.txt (Horizons API response retrieved
 * 2026-12-12; query in queries.json), the value used in SOLAR-SYSTEM-MODEL.md.
 */
export const AU_KM = 149597870.7;
/** Seconds per day in the same Horizons output ("1 day= 86400.0 s"). */
export const DAY_S = 86400;

/**
 * Obliquity of the model's ecliptic frame relative to the ICRF X-Y plane, in arcseconds.
 * From the Horizons footer of every ecliptic vector table: "Ecliptic at the standard reference
 * epoch ... X-Y plane: adopted Earth orbital plane at the reference epoch. Note: IAU76 obliquity
 * of 84381.448 arcseconds wrt ICRF X-Y plane. X-axis: ICRF", for example
 * test/fixtures/trajectory/horizons/juno-ecliptic-sun-km-tdb.txt, retrieved 2026-12-12 from
 * https://ssd.jpl.nasa.gov/api/horizons.api (exact query in queries.json). The model's
 * ephemerides (data/horizons) are in this frame. The checks read the value from the stored
 * response and compare it with this constant.
 */
export const OBLIQUITY_ARCSEC = 84381.448;
const EPS = (OBLIQUITY_ARCSEC / 3600) * (Math.PI / 180);
const COS_EPS = Math.cos(EPS);
const SIN_EPS = Math.sin(EPS);

/**
 * Two times closer than this are the same instant (8.64e-5 s). Horizons prints Julian Dates to
 * 1e-9 d, and a JD near 2.46e6 is stored in a double to about 4.7e-10 d.
 */
export const SAMPLE_MATCH_DAYS = 1e-9;

export const TRAJECTORY_MODE = {
  SAMPLE: 'sample', // a sample instant: the stated value, transformed
  INTERPOLATED: 'interpolated', // between two samples, by the method in `interpolation`
  OUT_OF_RANGE: 'out-of-range', // before the first or after the last sample: unavailable
};

export const INTERPOLATION = {
  HERMITE: 'cubic-hermite', // positions and velocities given
  LAGRANGE: 'cubic-lagrange', // positions only: cubic through the four nearest samples
  NONE: 'none', // a single sample: only that instant is available
};

/** Rotate a vector from ICRF (equatorial) axes to the model's ecliptic J2000 axes (about ICRF X). */
export function icrfToEcliptic(v) {
  return [v[0], COS_EPS * v[1] + SIN_EPS * v[2], -SIN_EPS * v[1] + COS_EPS * v[2]];
}

// Origins that the model can place in its heliocentric frame: NAIF ID -> how.
//   10   the scene origin itself
//   399  the model's Earth ephemeris (tabulated Horizons states of 399 from 500@10)
//   0    the model's table of the Sun about the Solar System barycenter (Horizons 10 from 500@0,
//        eph.origins[0], issue #82), subtracted: scene position = sample - (Sun from SSB)
const SUN = 10;
const SSB = 0;
const ORIGIN_BODIES = { 399: 'Earth' };

const scaleVec = (a, s) => [a[0] * s, a[1] * s, a[2] * s];

// ES2019 forms of `obj?.[key] ?? fallback`: the model bundle is built with Rollup 2 and terser 4,
// which do not accept `?.` or `??`.
const isNil = (v) => v === null || v === undefined;
const prop = (obj, key, fallback) => (isNil(obj) || isNil(obj[key]) ? fallback : obj[key]);

function fail(code, message) {
  return { trajectory: null, errors: [{ code, message }] };
}

/**
 * Prepare a parsed trajectory (parseTrajectory() result) for evaluation in the model.
 *
 * Each sample is converted once: time to TDB with the model's time scale, position (and
 * velocity) to au (au/d) and to ecliptic J2000 axes. Positions stay relative to the stated
 * origin; the origin's model position is added when the trajectory is evaluated, at the same
 * TDB instant as the bodies.
 *
 * @param {{metadata:object, samples:object[], errors:object[]}} parsed  parseTrajectory() result
 * @param {{bodies:object, timeScale:object}} eph  loadEphemerides() result
 * @returns {{trajectory: object|null, errors: {code:string, message:string}[]}}
 */
export function prepareTrajectory(parsed, eph) {
  if (!parsed || !Array.isArray(parsed.errors) || parsed.errors.length || !parsed.samples || !parsed.samples.length) {
    return fail('invalid-trajectory', 'The trajectory file has errors or no samples; fix the file before it can be placed in the model.');
  }
  const m = parsed.metadata;

  // Units
  const posScale = { km: 1 / AU_KM, au: 1 }[m.positionUnit];
  if (posScale === undefined) return fail('unsupported-unit', `Position unit "${m.positionUnit}" cannot be converted to au.`);
  let velScale = null;
  if (m.hasVelocity) {
    velScale = { 'km/s': DAY_S / AU_KM, 'km/d': 1 / AU_KM, 'au/d': 1 }[m.velocityUnit];
    if (velScale === undefined) return fail('unsupported-unit', `Velocity unit "${m.velocityUnit}" cannot be converted to au/d.`);
  }

  // Frame
  const rotate = { ECLIPJ2000: (v) => v.slice(), ICRF: icrfToEcliptic }[m.frame];
  if (!rotate) return fail('unsupported-frame', `Reference frame "${m.frame}" cannot be transformed to the model's ecliptic J2000 frame.`);

  // Time scale
  let toTdb;
  if (m.timeScale === 'TDB') toTdb = (t) => t.jd;
  else if (m.timeScale === 'UTC') {
    for (const s of parsed.samples) {
      if (eph.timeScale.fromUnixMs(s.time.unixMs).beforeLeapTable) {
        return fail('time-scale-unavailable', `The UTC time ${s.timeText} (line ${s.line}) is before 1972-01-01, the start of the model's leap-second table, so it cannot be converted to TDB. Give such samples in TDB.`);
      }
    }
    toTdb = (t) => eph.timeScale.fromUnixMs(t.unixMs).jdTdb;
  } else return fail('unsupported-time-scale', `Time scale "${m.timeScale}" cannot be converted to TDB.`);

  const samples = parsed.samples.map((s) => ({
    line: s.line,
    timeText: s.timeText,
    jdTdb: toTdb(s.time),
    r: rotate(scaleVec(s.position, posScale)),
    v: s.velocity ? rotate(scaleVec(s.velocity, velScale)) : null,
    // Samples from src/propagate.mjs (#85) are model output, not values from a file.
    propagated: s.propagated === true,
  }));
  for (let i = 1; i < samples.length; i++) {
    if (!(samples[i].jdTdb - samples[i - 1].jdTdb > SAMPLE_MATCH_DAYS)) {
      return fail('non-monotonic-tdb', `Samples on lines ${samples[i - 1].line} and ${samples[i].line} are not in increasing TDB order after conversion.`);
    }
  }
  const startJdTdb = samples[0].jdTdb;
  const stopJdTdb = samples[samples.length - 1].jdTdb;

  // Origin
  let originAt;
  let originVelocityAt;
  let originSource;
  if (m.origin === SUN) {
    originAt = () => [0, 0, 0];
    originVelocityAt = () => [0, 0, 0];
    originSource = 'scene origin (Sun center)';
  } else if (ORIGIN_BODIES[m.origin]) {
    const name = ORIGIN_BODIES[m.origin];
    const body = eph.bodies[name];
    if (!body || !body.covers || !body.data || !/\(10\)/.test(prop(body.data.center, 'name', '')) || body.data.point !== 'body center') {
      return fail('unsupported-origin', `The model has no heliocentric ephemeris of the ${m.originName} (NAIF ${m.origin}), so the trajectory cannot be placed in the scene.`);
    }
    if (!body.covers(startJdTdb) || !body.covers(stopJdTdb)) {
      return fail('origin-outside-coverage', `The samples span TDB JD ${startJdTdb} to ${stopJdTdb}, but the model's ${name} ephemeris covers only JD ${body.coverStart} to ${body.coverStop} TDB. Outside that range the model's ${name} position is an unvalidated extrapolation, so ${m.originName}-relative samples cannot be placed there. Give the samples relative to the Sun center (ORIGIN: 10).`);
    }
    originAt = (jd) => body.stateAt(jd).r;
    originVelocityAt = (jd) => body.stateAt(jd).v;
    originSource = `model ${name} ephemeris (${prop(body.data.target, 'source', 'JPL Horizons')}, ${prop(body.data.target, 'name', name)} from ${body.data.center.name})`;
  } else if (m.origin === SSB) {
    const table = eph.origins ? eph.origins[SSB] : null;
    if (!table || !table.covers || !table.data || !/\(0\)/.test(prop(table.data.center, 'name', '')) || !/\(10\)/.test(prop(table.data.target, 'name', '')) || table.data.point !== 'body center') {
      return fail('unsupported-origin', 'The trajectory is relative to the Solar System barycenter (ORIGIN: 0), but the loaded model data have no table of the Sun about the barycenter, so they cannot shift the samples to the scene\'s Sun-centered frame. Give the samples relative to the Sun center (ORIGIN: 10) or the Earth center (ORIGIN: 399).');
    }
    if (!table.covers(startJdTdb) || !table.covers(stopJdTdb)) {
      return fail('origin-outside-coverage', `The samples span TDB JD ${startJdTdb} to ${stopJdTdb}, but the model's table of the Sun about the Solar System barycenter covers only JD ${table.coverStart} to ${table.coverStop} TDB, and it is never extrapolated. Give the samples relative to the Sun center (ORIGIN: 10).`);
    }
    const neg = (a) => [-a[0], -a[1], -a[2]];
    originAt = (jd) => neg(table.stateAt(jd).r);
    originVelocityAt = (jd) => neg(table.stateAt(jd).v);
    originSource = `model table of the Sun about the Solar System barycenter (${prop(table.data.target, 'source', 'JPL Horizons')}, ${prop(table.data.target, 'name', 'Sun (10)')} from ${table.data.center.name}, ${table.step}-day steps, cubic Hermite), subtracted`;
  } else {
    return fail('unsupported-origin', `The model cannot evaluate origin NAIF ${m.origin}.`);
  }

  const interpolation = samples.length === 1 ? INTERPOLATION.NONE : m.hasVelocity ? INTERPOLATION.HERMITE : INTERPOLATION.LAGRANGE;
  const times = samples.map((s) => s.jdTdb);

  /** Index of the last sample at or before jd (startJdTdb <= jd <= stopJdTdb). */
  function bracket(jd) {
    let lo = 0, hi = samples.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (times[mid] <= jd) lo = mid; else hi = mid;
    }
    return lo;
  }

  function interpolateRelative(jd, i) {
    const a = samples[i], b = samples[i + 1];
    if (interpolation === INTERPOLATION.HERMITE) {
      const h = b.jdTdb - a.jdTdb;
      const s = (jd - a.jdTdb) / h;
      const s2 = s * s, s3 = s2 * s;
      const h00 = 2 * s3 - 3 * s2 + 1, h10 = s3 - 2 * s2 + s, h01 = -2 * s3 + 3 * s2, h11 = s3 - s2;
      return [0, 1, 2].map((k) => h00 * a.r[k] + h10 * h * a.v[k] + h01 * b.r[k] + h11 * h * b.v[k]);
    }
    // Lagrange through up to four samples around [i, i+1], kept inside the table.
    const n = samples.length;
    const lo = Math.max(0, Math.min(i - 1, n - 4));
    const hi = Math.min(n - 1, lo + 3);
    const r = [0, 0, 0];
    for (let j = lo; j <= hi; j++) {
      let w = 1;
      for (let k = lo; k <= hi; k++) if (k !== j) w *= (jd - times[k]) / (times[j] - times[k]);
      for (let c = 0; c < 3; c++) r[c] += w * samples[j].r[c];
    }
    return r;
  }

  /**
   * Position at a TDB instant, in au, ecliptic J2000, relative to the Sun's center (the scene
   * origin), with the origin body evaluated at the same instant.
   * @param {number} jdTdb  Julian Date in TDB
   * @returns {{r:number[]|null, mode:string, jdTdb:number, sample?:number, between?:number[]}}
   *   r        null when mode is 'out-of-range'
   *   sample   index of the sample (mode 'sample')
   *   between  indices of the two samples interpolated between (mode 'interpolated')
   */
  function at(jdTdb) {
    if (!Number.isFinite(jdTdb) || jdTdb < startJdTdb - SAMPLE_MATCH_DAYS || jdTdb > stopJdTdb + SAMPLE_MATCH_DAYS) {
      return { r: null, mode: TRAJECTORY_MODE.OUT_OF_RANGE, jdTdb };
    }
    const i = bracket(jdTdb);
    const near = [i, i + 1].filter((k) => k < samples.length && Math.abs(times[k] - jdTdb) <= SAMPLE_MATCH_DAYS);
    const add = (rel) => {
      const o = originAt(jdTdb);
      return [rel[0] + o[0], rel[1] + o[1], rel[2] + o[2]];
    };
    if (near.length) {
      const k = near[0];
      return { r: add(samples[k].r), mode: TRAJECTORY_MODE.SAMPLE, jdTdb, sample: k };
    }
    if (interpolation === INTERPOLATION.NONE) return { r: null, mode: TRAJECTORY_MODE.OUT_OF_RANGE, jdTdb };
    return { r: add(interpolateRelative(jdTdb, i)), mode: TRAJECTORY_MODE.INTERPOLATED, jdTdb, between: [i, i + 1] };
  }

  /** Time derivative of the cubic Hermite interpolant on interval i, in au/d, relative to the origin. */
  function hermiteVelocity(jd, i) {
    const a = samples[i], b = samples[i + 1];
    const h = b.jdTdb - a.jdTdb;
    const s = (jd - a.jdTdb) / h;
    const s2 = s * s;
    const d00 = 6 * s2 - 6 * s, d10 = 3 * s2 - 4 * s + 1, d01 = -6 * s2 + 6 * s, d11 = 3 * s2 - 2 * s;
    return [0, 1, 2].map((k) => (d00 * a.r[k] + d10 * h * a.v[k] + d01 * b.r[k] + d11 * h * b.v[k]) / h);
  }

  /**
   * Position and velocity at a TDB instant (issue #72, closest approach), in the frame and origin
   * of at(). The velocity is the time derivative of the cubic Hermite interpolant (at a sample:
   * the stated velocity), plus the origin body's model velocity. It is null when the file has no
   * velocities: a positions-only file has no stated velocity, and the slope of its Lagrange
   * interpolant can jump at a sample.
   * @param {number} jdTdb  Julian Date in TDB
   * @returns {{r:number[]|null, v:number[]|null, mode:string, jdTdb:number, sample?:number, between?:number[]}}
   */
  function stateAt(jdTdb) {
    const p = at(jdTdb);
    let v = null;
    if (p.r && interpolation === INTERPOLATION.HERMITE) {
      const rel = p.mode === TRAJECTORY_MODE.SAMPLE ? samples[p.sample].v : hermiteVelocity(jdTdb, p.between[0]);
      const o = originVelocityAt(jdTdb);
      v = [rel[0] + o[0], rel[1] + o[1], rel[2] + o[2]];
    }
    return Object.assign(p, { v });
  }

  const trajectory = {
    metadata: m,
    samples,
    startJdTdb,
    stopJdTdb,
    interpolation,
    frame: 'ECLIPJ2000',
    origin: SUN,
    unit: 'au',
    timeScale: 'TDB',
    originSource,
    originAt,
    /** True for a trajectory generated by src/propagate.mjs; `propagation` then states its model. */
    propagated: m.propagated === true,
    propagation: m.propagation || null,
    at,
    stateAt,
    /** Position at a UTC simulation instant (ms since 1970, JavaScript time), converted to TDB like the bodies. */
    atUnixMs(ms) {
      return at(eph.timeScale.fromUnixMs(ms).jdTdb);
    },
  };
  return { trajectory, errors: [] };
}
