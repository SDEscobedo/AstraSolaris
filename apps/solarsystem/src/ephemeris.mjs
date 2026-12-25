// Ephemeris evaluation for the Solar System model.
//
// Pure functions and classes with no Three.js dependency, shared by the browser bundle
// (src/model_constructor.js) and the Node test (scripts/verify-ephemeris.mjs).
//
// Data: data/horizons/*.json, retrieved from JPL Horizons by scripts/fetch-horizons.mjs.
// See data/horizons/PROVENANCE.md for queries, frames, origins, units and coverage.
//
// Conventions
//   - Time argument: Julian Date in TDB (the Horizons tables' time scale).
//   - Positions in au, velocities in au/d, ecliptic of J2000.0 (Horizons REF_PLANE=ECLIPTIC,
//     REF_SYSTEM=ICRF). Moons in moons.json have elements relative to the parent's body equator
//     of date; they are rotated to the ecliptic with the parent's pole from poles.json (#87).
//   - toScene() maps these axes to the Three.js scene, where Y is up (ecliptic north).

const DAY_MS = 86400000;

// Calendar anchor taken from the Horizons tables: their first sample is
// "2451544.500000000, A.D. 2000-Jan-01 00:00:00.0000" (see data/horizons/earth.json, header and query).
export const REF_JD = 2451544.5;
const REF_UNIX_MS = Date.UTC(2000, 0, 1);
// J2000.0 is 2000-Jan-01 12:00 TDB, half a day after the anchor above (the LSK's
// "seconds past J2000" uses this epoch).
const J2000_JD = REF_JD + 0.5;

export const SAMPLE_MODE = {
  TABULATED: 'tabulated', // interpolated between Horizons samples inside the declared coverage
  EXTRAPOLATED: 'extrapolated', // two-body propagation from the nearest boundary state (approximate)
  APPROXIMATE: 'approximate', // two-body orbit from Horizons elements at one epoch (approximate)
  VALIDATED: 'validated', // the same orbit inside its validation window (issue #87, moon-validation.json)
};

/** Fixed rotation from ecliptic J2000 (x, y, z) to scene axes: X = -x, Y = z, Z = y (det = +1). */
export function toScene(v) {
  return [-v[0], v[2], v[1]];
}

/** Julian Date (UTC-based, ignoring leap seconds as JavaScript time does) for a Unix ms timestamp. */
export function unixMsToJd(ms) {
  return REF_JD + (ms - REF_UNIX_MS) / DAY_MS;
}

export function jdToUnixMs(jd) {
  return REF_UNIX_MS + (jd - REF_JD) * DAY_MS;
}

/**
 * UTC -> TDB conversion built from the NAIF leapseconds kernel values in data/horizons/time-scale.json.
 * TDB = UTC + (TAI - UTC) + (TT - TAI) + (TDB - TT).
 */
export function createTimeScale(ts) {
  const leaps = ts.leapSeconds.map((l) => ({ ms: Date.parse(l.utc), dAT: l.taiMinusUtc })).sort((a, b) => a.ms - b.ms);
  const { K, EB, M0, M1 } = ts.tdbMinusTt;
  return {
    source: ts.url,
    lastLeapSecond: ts.leapSeconds[ts.leapSeconds.length - 1],
    /** @returns {{jdTdb:number, jdUtc:number, taiMinusUtc:number, tdbMinusUtc:number, beforeLeapTable:boolean}} */
    fromUnixMs(ms) {
      let dAT = leaps[0].dAT;
      for (const l of leaps) if (ms >= l.ms) dAT = l.dAT;
      const beforeLeapTable = ms < leaps[0].ms;
      const ttMinusUtc = dAT + ts.ttMinusTai;
      const jdUtc = unixMsToJd(ms);
      const jdTt = jdUtc + ttMinusUtc / 86400;
      const t = (jdTt - J2000_JD) * 86400;
      const M = M0 + M1 * t;
      const tdbMinusTt = K * Math.sin(M + EB * Math.sin(M));
      const tdbMinusUtc = ttMinusUtc + tdbMinusTt;
      return { jdTdb: jdUtc + tdbMinusUtc / 86400, jdUtc, taiMinusUtc: dAT, tdbMinusUtc, beforeLeapTable };
    },
  };
}

/**
 * UTC instant (ms since 1970, JavaScript time) of a TDB Julian Date, with a createTimeScale()
 * conversion. Inverts fromUnixMs(): TDB - UTC changes by milliseconds per day at most, so three
 * passes converge. Leap seconds themselves cannot be represented in JavaScript time.
 */
export function tdbJdToUtcMs(timeScale, jd) {
  const tdbMs = jdToUnixMs(jd);
  let utc = tdbMs;
  for (let k = 0; k < 3; k++) utc = tdbMs - timeScale.fromUnixMs(utc).tdbMinusUtc * 1000;
  return utc;
}

// ---------------------------------------------------------------------------------------------
// Vector helpers

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => Math.sqrt(dot(a, a));
const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const unit = (a) => scale(a, 1 / norm(a));
const RAD = Math.PI / 180;

// ---------------------------------------------------------------------------------------------
// Two-body (Kepler) orbits, elliptic only.

/**
 * Osculating ellipse from a state vector. Returns the perifocal basis (P toward periapsis,
 * Q along motion, W orbit normal) rather than angles, so it is robust for small e and i.
 */
export function elementsFromState(r, v, mu) {
  const rn = norm(r);
  const h = cross(r, v);
  const eVec = scale(add(scale(r, dot(v, v) - mu / rn), scale(v, -dot(r, v))), 1 / mu);
  const e = norm(eVec);
  const a = 1 / (2 / rn - dot(v, v) / mu);
  if (!(a > 0) || e >= 1) throw new Error('Non-elliptic state');
  const W = unit(h);
  const P = e > 1e-10 ? scale(eVec, 1 / e) : unit(r);
  const Q = cross(W, P);
  // Eccentric and mean anomaly of the current position.
  const cosE = (1 - rn / a) / (e || 1);
  const sinE = dot(r, v) / (e * Math.sqrt(mu * a) || 1);
  const E = e > 1e-10 ? Math.atan2(sinE, cosE) : Math.atan2(dot(r, Q), dot(r, P));
  const M = E - e * Math.sin(E);
  const n = Math.sqrt(mu / (a * a * a));
  // Classical angles (degrees) in the frame of the input vectors, for display and checks.
  const k = [0, 0, 1];
  const nodeVec = cross(k, W);
  const nn = norm(nodeVec);
  const node = nn > 1e-12 ? scale(nodeVec, 1 / nn) : [1, 0, 0];
  const inc = Math.acos(Math.max(-1, Math.min(1, W[2]))) / RAD;
  const om = (Math.atan2(node[1], node[0]) / RAD + 360) % 360;
  const w = (Math.atan2(dot(cross(node, P), W), dot(node, P)) / RAD + 360) % 360;
  const nu = Math.atan2(Math.sqrt(1 - e * e) * Math.sin(E), Math.cos(E) - e) / RAD;
  return { a, e, P, Q, W, M, E, n, mu, node, i: inc, om, w, nu: (nu + 360) % 360 };
}

/** Elements from classical angles in degrees (Horizons ELEMENTS output). */
export function elementsFromAngles({ A, EC, IN, OM, W, MA }, nDegPerDay) {
  const i = IN * RAD, O = OM * RAD, w = W * RAD;
  const cO = Math.cos(O), sO = Math.sin(O), ci = Math.cos(i), si = Math.sin(i), cw = Math.cos(w), sw = Math.sin(w);
  const P = [cO * cw - sO * sw * ci, sO * cw + cO * sw * ci, sw * si];
  const Q = [-cO * sw - sO * cw * ci, -sO * sw + cO * cw * ci, cw * si];
  const Wv = [sO * si, -cO * si, ci];
  return { a: A, e: EC, P, Q, W: Wv, M: MA * RAD, n: nDegPerDay * RAD, node: [cO, sO, 0], i: IN, om: OM, w: W };
}

function solveKepler(M, e) {
  M = ((M % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI) - Math.PI;
  let E = e < 0.8 ? M : Math.PI;
  for (let k = 0; k < 30; k++) {
    const d = (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
    E -= d;
    if (Math.abs(d) < 1e-14) break;
  }
  return E;
}

/** State on the ellipse `el` after `dt` days from the elements' epoch. */
export function propagate(el, dt) {
  const E = solveKepler(el.M + el.n * dt, el.e);
  const b = el.a * Math.sqrt(1 - el.e * el.e);
  const x = el.a * (Math.cos(E) - el.e), y = b * Math.sin(E);
  const f = (el.n * el.a) / (1 - el.e * Math.cos(E));
  const vx = -f * Math.sin(E), vy = f * Math.sqrt(1 - el.e * el.e) * Math.cos(E);
  return {
    r: add(scale(el.P, x), scale(el.Q, y)),
    v: add(scale(el.P, vx), scale(el.Q, vy)),
    E,
  };
}

/**
 * Closed polyline of the ellipse, starting at eccentric anomaly E0 so that the first vertex
 * is the body's current position. Returns a flat array of (x, y, z) in the elements' frame.
 */
export function orbitPolyline(el, count, E0 = 0) {
  const out = new Float64Array((count + 1) * 3);
  const b = el.a * Math.sqrt(1 - el.e * el.e);
  for (let k = 0; k <= count; k++) {
    const E = E0 + (2 * Math.PI * k) / count;
    const x = el.a * (Math.cos(E) - el.e), y = b * Math.sin(E);
    out[3 * k] = el.P[0] * x + el.Q[0] * y;
    out[3 * k + 1] = el.P[1] * x + el.Q[1] * y;
    out[3 * k + 2] = el.P[2] * x + el.Q[2] * y;
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Tabulated Horizons states

/** Cubic Hermite interpolation in a table of states [x,y,z,vx,vy,vz] spaced `h` days from `start`. */
export function hermite(start, h, states, jd) {
  const last = states.length - 1;
  let i = Math.floor((jd - start) / h);
  i = Math.max(0, Math.min(last - 1, i));
  const s = (jd - (start + i * h)) / h;
  const a = states[i], b = states[i + 1];
  const s2 = s * s, s3 = s2 * s;
  const h00 = 2 * s3 - 3 * s2 + 1, h10 = s3 - 2 * s2 + s, h01 = -2 * s3 + 3 * s2, h11 = s3 - s2;
  const d00 = 6 * s2 - 6 * s, d10 = 3 * s2 - 4 * s + 1, d01 = -6 * s2 + 6 * s, d11 = 3 * s2 - 2 * s;
  const r = [0, 0, 0], v = [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    r[k] = h00 * a[k] + h10 * h * a[k + 3] + h01 * b[k] + h11 * h * b[k + 3];
    v[k] = (d00 * a[k] + d10 * h * a[k + 3] + d01 * b[k] + d11 * h * b[k + 3]) / h;
  }
  return { r, v };
}

export class TabulatedEphemeris {
  /**
   * @param {object} data   parsed data/horizons/<body>.json
   * @param {{startJdTdb:number, stopJdTdb:number}} coverage  declared coverage (manifest.json)
   */
  constructor(data, coverage) {
    this.name = data.name;
    this.data = data;
    this.start = data.start;
    this.step = data.step;
    this.states = data.states;
    this.segments = data.segments || [];
    this.mu = data.gm ? data.gm.value : null; // origin tables (issue #82) have no GM
    this.coverStart = Math.max(coverage.startJdTdb, data.start);
    this.coverStop = Math.min(coverage.stopJdTdb, data.stop);
    this._boundary = {};
  }

  covers(jd) {
    return jd >= this.coverStart && jd <= this.coverStop;
  }

  /**
   * Cubic Hermite interpolation between the samples bracketing jd (inside the table). A table may
   * hold segments with a finer step (issue #133, Apophis at its 2029 Earth flyby): inside a
   * segment its samples are used, elsewhere the table's own.
   */
  interpolate(jd) {
    for (let k = 0; k < this.segments.length; k++) {
      const seg = this.segments[k];
      if (jd >= seg.start && jd <= seg.stop) return hermite(seg.start, seg.step, seg.states, jd);
    }
    return hermite(this.start, this.step, this.states, jd);
  }

  _boundaryElements(side) {
    if (!this._boundary[side]) {
      const jd = side === 'start' ? this.coverStart : this.coverStop;
      const { r, v } = this.interpolate(jd);
      this._boundary[side] = { jd, el: elementsFromState(r, v, this.mu) };
    }
    return this._boundary[side];
  }

  /** @returns {{r:number[], v:number[], mode:string, boundaryJd?:number}} */
  stateAt(jd) {
    if (this.covers(jd)) return Object.assign(this.interpolate(jd), { mode: SAMPLE_MODE.TABULATED });
    if (this.mu === null) throw new Error(`${this.name}: no state outside JD ${this.coverStart} to ${this.coverStop} TDB (this table is never extrapolated)`);
    const side = jd < this.coverStart ? 'start' : 'stop';
    const { jd: jb, el } = this._boundaryElements(side);
    const { r, v } = propagate(el, jd - jb);
    return { r, v, mode: SAMPLE_MODE.EXTRAPOLATED, boundaryJd: jb };
  }

  /** Osculating ellipse at jd (for orbit lines); E is the body's current eccentric anomaly. */
  elementsAt(jd) {
    const { r, v } = this.stateAt(jd);
    return elementsFromState(r, v, this.mu);
  }
}

// Four-node Hermite interpolation of position and velocity on a regular grid.
class GalileanEphemeris extends TabulatedEphemeris {
  constructor(data, coverage) {
    const bytes = atob(data.packedStates);
    const buffer = Uint8Array.from(bytes, (char) => char.charCodeAt(0));
    const view = new DataView(buffer.buffer);
    const states = new Float32Array(buffer.length / 4);
    for (let i = 0; i < states.length; i++) states[i] = view.getFloat32(i * 4, true);
    super(data, coverage);
    this.states = states;
  }

  interpolate(jd) {
    const t = (jd - this.start) / this.step;
    const first = Math.max(0, Math.min(Math.floor(t) - 1, this.states.length / 6 - 4));
    const u = t - first;
    const r = [0, 0, 0], v = [0, 0, 0];
    for (let i = 0; i < 4; i++) {
      // Lagrange cardinal polynomial and its derivative. Squaring gives
      // double zeros at the other nodes, so both adjacent pieces agree there.
      let l = 1, dl = 0, slope = 0;
      for (let j = 0; j < 4; j++) {
        if (i === j) continue;
        const factor = (u - j) / (i - j);
        dl = dl * factor + l / (i - j);
        l *= factor;
        slope += 1 / (i - j);
      }
      const delta = u - i;
      const square = l * l, derivative = 2 * l * dl;
      const scale = 1 - 2 * slope * delta;
      const offset = 6 * (first + i);
      for (let axis = 0; axis < 3; axis++) {
        const p = this.states[offset + axis];
        const m = this.states[offset + axis + 3] * this.step;
        const term = scale * p + delta * m;
        r[axis] += square * term;
        v[axis] += (derivative * term + square * (m - 2 * slope * p)) / this.step;
      }
    }
    return { r, v };
  }
}

// ---------------------------------------------------------------------------------------------
// Moons from Horizons osculating elements at one epoch, rotated with the parent's pole
// (validated inside a window checked against Horizons, approximate elsewhere; issue #87)

// ---------------------------------------------------------------------------------------------
// Parent pole orientation (issue #87, data/horizons/poles.json)

const DEG = Math.PI / 180;

/** Pole of a parent at jd (TDB): RA and Dec in degrees, ICRF, from the fitted straight line. */
export function poleAt(fit, jd) {
  const t = jd - fit.epochJdTdb;
  return { ra: fit.ra0Deg + fit.raRateDegPerDay * t, dec: fit.dec0Deg + fit.decRateDegPerDay * t };
}

/**
 * Rotation (rows) from the parent's "body equator and node of date" frame to the ecliptic of
 * J2000.0. Body frame (Horizons manual): z along the pole, x along the node of the body equator
 * on the ICRF equator (ICRF z cross pole), y = z cross x. ICRF to ecliptic: a rotation about the
 * ICRF x axis by the obliquity Horizons uses (poles.json, ecliptic.obliquityArcsec).
 */
export function bodyToEclipticMatrix(ra, dec, obliquityArcsec) {
  const a = ra * DEG, d = dec * DEG, e = (obliquityArcsec / 3600) * DEG;
  const z = [Math.cos(d) * Math.cos(a), Math.cos(d) * Math.sin(a), Math.sin(d)];
  const x = [-Math.sin(a), Math.cos(a), 0];
  const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
  const ce = Math.cos(e), se = Math.sin(e);
  const ecl = (v) => [v[0], ce * v[1] + se * v[2], -se * v[1] + ce * v[2]];
  const X = ecl(x), Y = ecl(y), Z = ecl(z);   // body axes in ecliptic coordinates (columns)
  return [[X[0], Y[0], Z[0]], [X[1], Y[1], Z[1]], [X[2], Y[2], Z[2]]];
}

/**
 * Direction of a parent's north pole in scene axes (unit vector), for orienting the displayed
 * spin axis (issue #87). `pole` is the parent's entry of poles.json, at jd (TDB).
 */
export function poleSceneAxis(pole, obliquityArcsec, jd) {
  const p = poleAt(pole.fit, jd);
  const m = bodyToEclipticMatrix(p.ra, p.dec, obliquityArcsec);
  return toScene([m[0][2], m[1][2], m[2][2]]);
}

const mul = (m, v) => [
  m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2],
  m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2],
  m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2],
];

export class ElementsEphemeris {
  /**
   * @param {object} moon   one entry of moons.json (elements relative to the parent's body equator)
   * @param {object} [pole] the parent's entry of poles.json and the obliquity: {fit, obliquityArcsec}.
   *   With it, states and elements are rotated to the ecliptic of J2000.0 like every other body;
   *   without it they stay in the body-equator frame (`frame` says which).
   * @param {object} [validation] the moon's entry of moon-validation.json: {startJdTdb, stopJdTdb}.
   *   Inside that window (and only with the pole) the mode is 'validated', elsewhere 'approximate'.
   */
  constructor(moon, pole, validation) {
    this.name = moon.name;
    this.data = moon;
    this.epoch = moon.epochJdTdb;
    this.el = elementsFromAngles(moon.elements, moon.meanLongitudeRate.value);
    this.pole = pole || null;
    this.frame = pole ? 'ecliptic' : 'body equator';
    this.validation = pole && validation ? validation : null;
  }

  /** 'validated' inside the moon's validation window, 'approximate' at every other date. */
  modeAt(jd) {
    const w = this.validation;
    return w && jd >= w.startJdTdb && jd <= w.stopJdTdb ? SAMPLE_MODE.VALIDATED : SAMPLE_MODE.APPROXIMATE;
  }

  covers() {
    return false;
  }

  /** Rotation from the body-equator frame to the ecliptic at jd, or null without pole data. */
  rotationAt(jd) {
    if (!this.pole) return null;
    const p = poleAt(this.pole.fit, jd);
    return bodyToEclipticMatrix(p.ra, p.dec, this.pole.obliquityArcsec);
  }

  stateAt(jd) {
    const { r, v } = propagate(this.el, jd - this.epoch);
    const m = this.rotationAt(jd);
    const mode = this.modeAt(jd);
    return m ? { r: mul(m, r), v: mul(m, v), mode: mode } : { r, v, mode: mode };
  }

  elementsAt(jd) {
    const s = propagate(this.el, jd - this.epoch);
    const m = this.rotationAt(jd);
    if (!m) return Object.assign({}, this.el, { E: s.E });
    return Object.assign({}, this.el, { E: s.E, P: mul(m, this.el.P), Q: mul(m, this.el.Q), W: mul(m, this.el.W), node: mul(m, this.el.node) });
  }
}

/**
 * Load the manifest and every data file. `fetchJson(path)` resolves paths relative to data/horizons/.
 *
 * `origins` maps a NAIF origin ID to a table of the scene origin (the Sun's center) about that
 * origin, for example origins[0] = Sun from the Solar System barycenter (issue #82). These tables
 * only shift imported trajectory samples; they are not scene bodies and are never extrapolated.
 */
export async function loadEphemerides(fetchJson) {
  const manifest = await fetchJson('manifest.json');
  const originList = manifest.origins || [];
  const [tables, moons, ts, originTables, poles, validation, galilean] = await Promise.all([
    Promise.all(manifest.tabulated.map((t) => fetchJson(t.file))),
    fetchJson(manifest.moons),
    fetchJson(manifest.timeScaleFile),
    Promise.all(originList.map((o) => fetchJson(o.file))),
    manifest.poles ? fetchJson(manifest.poles) : Promise.resolve(null),
    manifest.moonValidation ? fetchJson(manifest.moonValidation) : Promise.resolve(null),
    fetchJson('galilean.json'),
  ]);
  const bodies = {};
  tables.forEach((d) => { bodies[d.name] = new TabulatedEphemeris(d, manifest.coverage); });
  // Issue #87: each element moon is rotated to the ecliptic with its parent's pole (by NAIF ID of the center).
  const poleOf = (m) => {
    if (!poles) return null;
    const naif = Number(String(m.center && m.center.command || '').split('@')[1]);
    const p = poles.parents.find((q) => q.naif === naif);
    return p ? { parent: p.parent, fit: p.fit, obliquityArcsec: poles.ecliptic.obliquityArcsec } : null;
  };
  const windowOf = (m) => (validation && validation.moons[m.name]) || null;
  moons.moons.forEach((m) => { bodies[m.name] = galilean[m.name]
    ? new GalileanEphemeris(galilean[m.name], manifest.coverage)
    : new ElementsEphemeris(m, poleOf(m), windowOf(m)); });
  const origins = {};
  originTables.forEach((d, i) => { origins[originList[i].origin] = new TabulatedEphemeris(d, manifest.coverage); });
  return { manifest, bodies, origins, timeScale: createTimeScale(ts), moonsMeta: moons, poles, moonValidation: validation };
}
