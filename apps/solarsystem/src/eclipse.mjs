// Eclipse geometry for the Solar System model (issue #117): how much of the Sun's disk a body hides
// as seen from a point, and whether the Moon's shadow is on Earth or Earth's shadow on the Moon.
//
// Model (stated in the Scientific skin and docs/lighting.md):
// - The Sun, Earth and the Moon are spheres with the JPL Horizons mean radii in src/body-radii.mjs.
// - Positions are the model's geometric positions at the simulation instant (no light time or
//   aberration), from the same Horizons tables that place the bodies.
// - The covered part of the Sun's disk is the overlap of two uniformly bright circles of the bodies'
//   angular radii (no limb darkening), computed in the small-angle plane.
// - Earth's shadow is enlarged by its air as in NASA's eclipse catalogues (Danjon's method), and the
//   part of the Moon in the umbra is lit by the sunlight that the air bends into it (issue #216).
// The same formulas run in the shader that darkens the surfaces (src/model_constructor.js).
//
// Pure data and arithmetic: no imports beyond the model's own modules, no DOM.
import { MEAN_RADII } from './body-radii.mjs';
import { heliocentricState } from './illumination.mjs';

export const AU_KM = 149597870.7; // IAU 2012 Resolution B2, as in the Horizons output header.

/**
 * Radius (km) of the Earth that casts the shadow on the Moon: 1.01 equatorial radii. Danjon's opaque
 * layer of air of 75 km adds 1/85, and the flattening at latitude 45 degrees takes 1/594 away.
 * https://eclipse.gsfc.nasa.gov/LEcat5/shadow.html (read 2026-12-25); equatorial radius of Horizons.
 */
export const EARTH_SHADOW_RADIUS_KM = 1.01 * 6378.137;

/**
 * Light that Earth's air bends into the umbra, in magnitudes lost for red, green and blue: polynomials
 * in x, the distance from the shadow's axis over the radius of the geometric umbra. They follow table
 * B-1 of Mallama (2022), https://arxiv.org/abs/2112.08966 (read 2026-12-25; bands R, V and B, clear
 * air without ozone) within 0.08 magnitudes (scripts/verify-eclipse.mjs).
 */
export const UMBRA_MAGNITUDES = [
  [11.004, 0.401, -9.436, 8.919, -4.588],
  [15.446, -0.879, -18.674, 20.210, -9.358],
  [22.316, -5.540, -25.086, 28.169, -12.607],
];
/**
 * Display aid: the umbra is some 300 to 25,000 times fainter than the full Moon in red light, and far more
 * in blue. It is shown as the square root of its light, times the exposure at which 8 magnitudes lost
 * look like the full Moon; both were chosen on NASA's photographs of 2025-03-14 (docs/lighting.md).
 */
export const UMBRA_WHITE_MAGNITUDE = 8.0;
/**
 * Display aids, as a camera does: the sunlit part is brightened so that its best-lit point looks like the
 * full Moon, up to this many times; the umbra shows once no point of the Moon sees more than this part of
 * the Sun.
 */
export const SUNLIT_EXPOSURE = 5, UMBRA_START = 0.25;

/**
 * The Moon's shading (issue #216): the lunar-Lambert law of McEwen (1991, Icarus 92, 298-311), with the
 * coefficients of USGS ISIS, LunarLambertMcEwen.cpp (read 2026-12-25). mu0 and mu are the cosines of the
 * angles of the Sun and the viewer to the surface, phase the Sun-surface-viewer angle in degrees.
 * 1 for the whole disk of a full Moon; the weight of the lunar part is kept at 0 or more (it would fall
 * below at phases over 100 degrees).
 */
export const MOON_PHASE = [1, -0.019, 0.000242, -0.00000146];
export function moonShade(mu0, mu, phase) {
  if (mu0 <= 0) return 0;
  const l = Math.max(0, MOON_PHASE.reduceRight((sum, k) => sum * phase + k, 0));
  return 2 * l * mu0 / (mu0 + Math.max(mu, 0)) + (1 - l) * mu0;
}

/** Magnitudes lost [red, green, blue] at x umbral radii from the shadow's axis (x up to 1). */
export function umbraMagnitudes(x) {
  const t = Math.min(1, Math.max(0, x));
  return UMBRA_MAGNITUDES.map((c) => c.reduceRight((sum, k) => sum * t + k, 0));
}
/**
 * Light shown there, 1 for the full Moon: linear [red, green, blue]. Near the umbra's edge, brighter than
 * that, it turns white as an overexposed photograph does.
 */
export function umbraShown(x) {
  const light = umbraMagnitudes(x).map((m) => Math.pow(10, -0.2 * (m - UMBRA_WHITE_MAGNITUDE)));
  const over = Math.max(1, light[0], light[1], light[2]), color = 1 / (over * over);
  return light.map((v) => 1 - color + color * v / over);
}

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

/** Radius (km) that the occluder of a pair casts its shadow with. */
function shadowRadius(pair, occluder) {
  return pair.kind === 'lunar' ? EARTH_SHADOW_RADIUS_KM : occluder.radius;
}

/**
 * How the Moon is exposed in Earth's shadow, by the sunlight left at its point farthest from the shadow's
 * axis: `sunlit` multiplies direct sunlight, and `umbra` (0 to 1, in totality) the light in the umbra, which
 * is black in a camera set for the sunlit part and turns red as the last direct sunlight goes.
 */
export function eclipseExposure(bodies) {
  const moon = bodies.Moon, earth = bodies.Earth, sun = bodies.Sun;
  const u = sub(earth.r, sun.r), axis = scale(u, 1 / norm(u)), rel = sub(moon.r, earth.r), t = dot(rel, axis);
  if (t <= 0) return { sunlit: 1, umbra: 0 };
  const off = sub(rel, scale(axis, t)), miss = norm(off);
  if (miss > 1e5) return { sunlit: 1, umbra: 0 };
  const out = miss > 1e-6 ? scale(off, 1 / miss) : scale(cross(axis, [0, 0, 1]), 1 / norm(cross(axis, [0, 0, 1])));
  const light = 1 - sunCover(add(moon.r, scale(out, moon.radius)), sun.r, sun.radius, earth.r, EARTH_SHADOW_RADIUS_KM).fraction;
  const x = Math.min(1, light / UMBRA_START);
  return { sunlit: Math.min(SUNLIT_EXPOSURE, 1 / Math.max(light, 1e-6)), umbra: Math.pow(1 - x * x * (3 - 2 * x), 3) };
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
    const cover = p ? sunCover(p, b.Sun.r, b.Sun.radius, occ.r, shadowRadius(pair, occ)) : { aSun: 0, aOcc: 0, separation: 0, fraction: 0 };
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
  return parts.join('. ') + '. Spheres with mean radii, geometric positions, uniform solar disk; Earth’s shadow enlarged by its air (Danjon), and the light in its umbra brightened for display: shadows are drawn, but eclipse times are not claimed.';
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
    occluderRadius: shadowRadius(pair, occ),
    bodyRadius: occ.radius,
    exposure: pair.kind === 'lunar' ? eclipseExposure(bodies) : { sunlit: 1, umbra: 0 },
    receiverRadius: rec.radius,
  };
}
