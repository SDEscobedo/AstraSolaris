// Eclipse geometry for the Solar System model (issue #117): how much of the Sun's disk a body hides
// as seen from a point, and whether the Moon's shadow is on Earth or Earth's shadow on the Moon.
//
// Model (stated in the Scientific skin and docs/lighting.md):
// - The Sun, Earth and the Moon are spheres with the JPL Horizons mean radii in src/body-radii.mjs.
// - Positions are the model's geometric positions at the simulation instant (no light time or
//   aberration), from the same Horizons tables that place the bodies.
// - The covered part of the Sun's disk is the overlap of two uniformly bright circles of the bodies'
//   angular radii (no limb darkening), computed in the small-angle plane.
// - Earth's atmosphere is ignored: no refraction into Earth's shadow and no enlargement of it, so a
//   totally eclipsed Moon is drawn black, not red.
// The same formulas run in the shader that darkens the surfaces (src/model_constructor.js).
//
// Pure data and arithmetic: no imports beyond the model's own modules, no DOM.
import { MEAN_RADII } from './body-radii.mjs';
import { heliocentricState } from './illumination.mjs';

export const AU_KM = 149597870.7; // IAU 2012 Resolution B2, as in the Horizons output header.

/** Receivers and the body whose shadow they can show. */
export const ECLIPSE_PAIRS = [
  { receiver: 'Earth', occluder: 'Moon', kind: 'solar' },
  { receiver: 'Moon', occluder: 'Earth', kind: 'lunar' },
];

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => Math.sqrt(dot(a, a));

/** Area of the overlap of two circles of radii r1 and r2 whose centers are d apart. */
export function circleOverlapArea(r1, r2, d) {
  if (d >= r1 + r2) return 0;
  const rMin = Math.min(r1, r2), rMax = Math.max(r1, r2);
  if (d <= rMax - rMin) return Math.PI * rMin * rMin;
  const c1 = Math.max(-1, Math.min(1, (d * d + r1 * r1 - r2 * r2) / (2 * d * r1)));
  const c2 = Math.max(-1, Math.min(1, (d * d + r2 * r2 - r1 * r1) / (2 * d * r2)));
  const k = (-d + r1 + r2) * (d + r1 - r2) * (d - r1 + r2) * (d + r1 + r2);
  return r1 * r1 * Math.acos(c1) + r2 * r2 * Math.acos(c2) - 0.5 * Math.sqrt(Math.max(0, k));
}

/**
 * Seen from `point`, the Sun's and the occluder's angular radii, their angular separation (rad),
 * and the fraction of the Sun's disk the occluder hides. Vectors in km in any one frame.
 */
export function sunCover(point, sun, sunRadius, occluder, occluderRadius) {
  const toSun = sub(sun, point), toOcc = sub(occluder, point);
  const ds = norm(toSun), dOcc = norm(toOcc);
  const aSun = Math.asin(Math.min(1, sunRadius / ds));
  const aOcc = Math.asin(Math.min(1, occluderRadius / dOcc));
  // atan2 of |cross| and dot keeps small separations accurate.
  const separation = Math.atan2(norm(cross(toSun, toOcc)), dot(toSun, toOcc));
  const fraction = dOcc >= ds ? 0 : Math.min(1, circleOverlapArea(aSun, aOcc, separation) / (Math.PI * aSun * aSun));
  return { aSun: aSun, aOcc: aOcc, separation: separation, fraction: fraction };
}

/**
 * The point of a receiving sphere where the occluder hides most of the Sun: where the line from the
 * Sun's center through the occluder's center meets the sphere, or, if it misses, the point of the
 * sphere nearest that line. Returns null when the receiver is on the Sun's side of the occluder.
 */
export function deepestShadowPoint(receiver, receiverRadius, sun, occluder) {
  const u = sub(occluder, sun);
  const axis = scale(u, 1 / norm(u));
  const t = dot(sub(receiver, occluder), axis);
  if (t <= 0) return null;
  const nearest = add(occluder, scale(axis, t)); // point of the axis nearest the receiver's center
  const off = sub(nearest, receiver);
  const miss = norm(off);
  if (miss < receiverRadius) {
    return sub(nearest, scale(axis, Math.sqrt(receiverRadius * receiverRadius - miss * miss)));
  }
  return add(receiver, scale(off, receiverRadius / miss));
}

/** Kind of shadow at a point from sunCover: 'umbra', 'antumbra', 'penumbra' or 'none'. */
export function shadowKind(c) {
  if (c.fraction <= 0) return 'none';
  if (c.aOcc >= c.aSun && c.separation <= c.aOcc - c.aSun) return 'umbra';
  if (c.aOcc < c.aSun && c.separation <= c.aSun - c.aOcc) return 'antumbra';
  return 'penumbra';
}

/**
 * Heliocentric positions in km (ecliptic J2000, geometric) of the Sun, Earth and the Moon at jdTdb
 * from the loaded ephemerides, with their status modes. Null if a body is missing.
 */
export function eclipseBodies(eph, jdTdb) {
  const out = { Sun: { r: [0, 0, 0], radius: MEAN_RADII.Sun.km, modes: [] } };
  for (const name of ['Earth', 'Moon']) {
    const h = heliocentricState(eph, name, jdTdb);
    if (!h || h.parentOnly) return null;
    out[name] = { r: scale(h.r, AU_KM), radius: MEAN_RADII[name].km, modes: h.modes };
  }
  return out;
}

/**
 * Shadow state of each pair at jdTdb: the deepest point's cover and kind. For the solar pair the
 * shadow is the Moon's on Earth, for the lunar pair Earth's on the Moon.
 */
export function eclipseState(eph, jdTdb) {
  const b = eclipseBodies(eph, jdTdb);
  if (!b) return null;
  return ECLIPSE_PAIRS.map(function (pair) {
    const rec = b[pair.receiver], occ = b[pair.occluder];
    const p = deepestShadowPoint(rec.r, rec.radius, b.Sun.r, occ.r);
    const cover = p ? sunCover(p, b.Sun.r, b.Sun.radius, occ.r, occ.radius) : { aSun: 0, aOcc: 0, separation: 0, fraction: 0 };
    return { pair: pair, point: p, cover: cover, kind: shadowKind(cover), modes: rec.modes.concat(occ.modes) };
  });
}

/** English line for the Scientific skin (scientific readouts stay in English). */
export function describeEclipse(states) {
  if (!states) return 'Eclipses: not computed (Earth or Moon position unavailable).';
  const parts = states.map(function (s) {
    const pct = (100 * s.cover.fraction).toFixed(1) + ' %';
    if (s.pair.kind === 'solar') {
      if (s.kind === 'none') return 'Solar eclipse: none (the Moon’s shadow misses Earth)';
      const name = { umbra: 'umbra (total)', antumbra: 'antumbra (annular)', penumbra: 'penumbra (partial)' }[s.kind];
      return 'Solar eclipse: the Moon’s ' + name + ' is on Earth, up to ' + pct + ' of the Sun hidden';
    }
    if (s.kind === 'none') return 'Lunar eclipse: none (Earth’s shadow misses the Moon)';
    return 'Lunar eclipse: the Moon is in Earth’s ' + (s.kind === 'umbra' ? 'umbra' : 'penumbra') + ', up to ' + pct + ' of the Sun hidden';
  });
  return parts.join('. ') + '. Spheres with mean radii, geometric positions, uniform solar disk, no atmosphere: shadows are drawn, but eclipse times are not claimed.';
}

/**
 * Inputs for the shader of one receiving body, in scene axes (toScene) and km, relative to the
 * receiver's center: the Sun and the occluder. Null when positions are missing.
 */
export function shaderInputs(bodies, pair, toScene) {
  const rec = bodies[pair.receiver], occ = bodies[pair.occluder];
  return {
    sun: toScene(sub(bodies.Sun.r, rec.r)),
    sunRadius: bodies.Sun.radius,
    occluder: toScene(sub(occ.r, rec.r)),
    occluderRadius: occ.radius,
    receiverRadius: rec.radius,
  };
}
