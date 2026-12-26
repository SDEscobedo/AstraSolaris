// Shadows between planets and moons (issues #202 and #230).
//
// Model (stated in the Scientific skin and docs/lighting.md, "Shadows of Saturn's moons"):
// - From each point of Saturn's surface, the fraction of the Sun's disk that each moon hides, with the
//   overlap formula of the eclipse shadows (sunCover in src/eclipse.mjs). Umbra and penumbra come from
//   the Sun's finite size. Only the direct sunlight is scaled.
// - Saturn is the flattened planet the model draws (issue #204, SATURN_AXES in src/body-radii.mjs); the
//   moons are spheres with the mean radii of src/body-radii.mjs. Titan's radius is
//   increased by the effective height of its haze in visible light (TITAN_HAZE below).
// - Geometric positions at the simulation instant (no light time or aberration), uniform solar disk.
//   The moons follow the model's two-body orbits, so a shadow is only as well placed as its moon:
//   'validated' inside the moon's window in data/horizons/moon-validation.json, 'approximate' outside.
// - If two moons hid the Sun from one point, their covered parts would be added (at most the whole disk).
// - Where the penumbra is narrower than a screen pixel, the Sun's angular radius is widened to half a
//   pixel, so that a small shadow fades instead of flickering.
// The same formulas run in Saturn's shader (src/model_constructor.js).
//
// Pure data and arithmetic: no DOM, shared by the app and the Node checks.
import { AU_KM, circleOverlapArea } from './eclipse.mjs';
import { drawnRadiusKm, JUPITER_AXES, MOON_AXES } from './body-radii.mjs';
import { heliocentricState } from './illumination.mjs';
import { toScene, poleSceneAxis } from './ephemeris.mjs';
import { SATURN_EQUATOR_KM, SATURN_POLE_KM, SUN_RADIUS_KM, stretchAlong } from './saturn-shadow.mjs';

/** Moons whose shadow on Saturn is drawn. The shader's array has this length. */
export const SATURN_SHADOW_MOONS = Object.freeze(['Titan', 'Rhea', 'Dione', 'Tethys']);
export const JUPITER_SHADOW_MOONS = Object.freeze(['Io', 'Europa', 'Ganymede', 'Callisto']);
export const JUPITER_SHADOW_AXES = Object.freeze({ equator: JUPITER_AXES.equatorialKm, polar: JUPITER_AXES.polarKm });
export const JUPITER_STRETCH = JUPITER_SHADOW_AXES.equator / JUPITER_SHADOW_AXES.polar;


/**
 * Titan's haze stops grazing sunlight far above the surface, so its shadow is wider than its solid body.
 * Haze law fitted to Cassini/VIMS solar occultations (0.88-5 um) by Robinson et al. 2014, "Titan solar
 * occultation observations reveal transit spectra of a hazy world", PNAS 111, 9042,
 * https://arxiv.org/abs/1406.3314 (read 2026-12-24), characteristic spectrum: vertical optical depth
 * tau0 = 0.8 +- 0.4 at altitude z0 = 200 km and 0.5 um, scale height 55 +- 8 km, wavelength exponent
 * -1.9 +- 0.2. Used here at 0.55 um, shorter than the fitted wavelengths.
 */
export const TITAN_HAZE = Object.freeze({ tau0: 0.8, z0Km: 200, scaleHeightKm: 55, exponent: -1.9, referenceUm: 0.5, wavelengthUm: 0.55, surfaceRadiusKm: 2575 });

/** Optical depth of the haze along a ray with impact parameter b (km): the paper's equation 3 for large b / H. */
export function hazeOpticalDepth(b, h = TITAN_HAZE) {
  return h.tau0 * Math.pow(h.wavelengthUm / h.referenceUm, h.exponent) * Math.sqrt(2 * Math.PI * b / h.scaleHeightKm)
    * Math.exp(-(b - h.surfaceRadiusKm - h.z0Km) / h.scaleHeightKm);
}

/**
 * Height above the surface of the opaque sphere that would stop as much sunlight as the body and its
 * haze (the paper's effective transit height, equation 2): R_eff^2 = R^2 + integral of (1 - e^-tau) 2 b db.
 */
export function hazeEffectiveHeightKm(h = TITAN_HAZE) {
  let s = h.surfaceRadiusKm * h.surfaceRadiusKm;
  for (let z = 0.5; z < 1500; z++) {
    const b = h.surfaceRadiusKm + z;
    s += (1 - Math.exp(-hazeOpticalDepth(b, h))) * 2 * b;
  }
  return Math.sqrt(s) - h.surfaceRadiusKm;
}
const TITAN_HAZE_KM = hazeEffectiveHeightKm();

/** Radius (km) of the sphere that casts a moon's shadow: the mean radius, plus the haze for Titan. */
export function shadowRadiusKm(name) {
  return drawnRadiusKm(name) + (name === 'Titan' ? TITAN_HAZE_KM : 0);
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => Math.sqrt(dot(a, a));

/**
 * Fraction of the Sun's disk that one moon hides from `point`. Vectors in km relative to Saturn's
 * center, in any one frame. A point farther from the shadow's axis than the penumbra's edge is
 * rejected before the overlap formula. `pixelKm` is the width of a screen pixel across the sunlight.
 */
export function moonCover(point, sun, moon, moonRadius, { pixelKm = 0, sunRadius = SUN_RADIUS_KM } = {}) {
  const toSun = sub(sun, point), toMoon = sub(moon, point);
  const ds = norm(toSun);
  const dir = toSun.map((v) => v / ds);
  const along = dot(toMoon, dir);
  if (along <= 0) return 0;
  const aSun = Math.max(sunRadius / ds, 0.5 * pixelKm / along);
  const miss = norm(cross(toMoon, dir));
  if (miss >= (moonRadius + along * aSun) * 1.001) return 0;
  const aMoon = Math.asin(Math.min(1, moonRadius / norm(toMoon)));
  const separation = Math.atan2(miss, along);
  return Math.min(1, circleOverlapArea(aSun, aMoon, separation) / (Math.PI * aSun * aSun));
}

/** Fraction of the direct sunlight that the moons ([{ r, radius }], km) leave at a point of Saturn. */
export function sunlightPastMoons(point, sun, moons, options) {
  let covered = 0;
  for (const m of moons) covered += moonCover(point, sun, m.r, m.radius, options);
  return 1 - Math.min(1, covered);
}

/** Distance of the point (x, y) from the ellipse with semi-axes a and b; 0 inside it. */
export function distanceFromEllipse(x, y, a, b) {
  const px = Math.abs(x), py = Math.abs(y);
  if ((px / a) ** 2 + (py / b) ** 2 <= 1) return 0;
  // Nearest point (a c, b s), by steps along the ellipse's local circle of curvature.
  let c = Math.SQRT1_2, s = Math.SQRT1_2;
  for (let i = 0; i < 6; i++) {
    const ex = (a * a - b * b) * c ** 3 / a, ey = (b * b - a * a) * s ** 3 / b; // center of curvature
    const r = Math.hypot(a * c - ex, b * s - ey), q = Math.hypot(px - ex, py - ey);
    c = Math.max(0, Math.min(1, ((px - ex) * r / q + ex) / a));
    s = Math.max(0, Math.min(1, ((py - ey) * r / q + ey) / b));
    const n = Math.hypot(c, s);
    c /= n; s /= n;
  }
  return Math.hypot(px - a * c, py - b * s);
}

/**
 * Does any part of the moon's shadow, penumbra included, fall on Saturn? Seen along the sunlight, Saturn
 * is an ellipse: the equatorial radius across its pole and, along the projected pole, the half-height
 * sqrt(polar^2 cos^2 B + equatorial^2 sin^2 B), with B the Sun's elevation above the equator.
 */
export function moonShadowReaches(sun, moon, moonRadius, pole, { equator = SATURN_EQUATOR_KM, polar = SATURN_POLE_KM, sunRadius = SUN_RADIUS_KM } = {}) {
  const ds = norm(sun);
  const dir = sun.map((v) => v / ds);
  const along = dot(moon, dir);
  if (along <= 0) return false;
  const penumbra = moonRadius + (along + equator) * (sunRadius + moonRadius) / (ds - along);
  const sinB = dot(pole, dir), cosB = Math.sqrt(Math.max(0, 1 - sinB * sinB));
  const across = norm(cross(moon, dir));
  // Offset of the shadow's axis along the projected pole; the rest is across it.
  const up = cosB > 1e-9 ? (dot(moon, pole) - along * sinB) / cosB : 0;
  const side = Math.sqrt(Math.max(0, across * across - up * up));
  return distanceFromEllipse(side, up, equator, Math.hypot(polar * cosB, equator * sinB)) < penumbra;
}

/**
 * Where the axis of a moon's shadow meets the drawn Saturn (km, on the Sun's side), or null when it
 * misses, and how far out it passes: 0 at the center of Saturn's disk seen from the Sun, 1 at its limb.
 */
export function shadowAxisOnSaturn(sun, moon, pole) {
  return shadowAxisOnPlanet(sun, moon, pole);
}

export function shadowAxisOnPlanet(sun, moon, pole, { equator = SATURN_EQUATOR_KM, polar = SATURN_POLE_KM } = {}) {
  const stretch = equator / polar;
  const s = stretchAlong(sun, pole, stretch), m = stretchAlong(moon, pole, stretch);
  const u = sub(s, m), d = norm(u), dir = u.map((v) => v / d);
  const along = dot(m, dir);
  const near = m.map((v, i) => v - along * dir[i]);
  const offset = norm(near) / equator;
  if (along <= 0 || offset > 1) return { point: null, offset: offset };
  const h = equator * Math.sqrt(1 - offset * offset);
  return { point: stretchAlong(near.map((v, i) => v + h * dir[i]), pole, 1 / stretch), offset: offset };
}

/** Saturn's unit north pole at jdTdb, ecliptic J2000, from data/horizons/poles.json; null without it. */
export function saturnPole(eph, jdTdb) {
  return planetPole(eph, jdTdb, 'Saturn');
}

export function planetPole(eph, jdTdb, planet) {
  const entry = eph.poles && eph.poles.parents.find((p) => p.parent === planet);
  // toScene is its own inverse, so it also takes the scene axis back to the ecliptic.
  return entry ? toScene(poleSceneAxis(entry, eph.poles.ecliptic.obliquityArcsec, jdTdb)) : null;
}

/**
 * The Sun and the shadow-casting moons relative to Saturn's center at jdTdb (km, ecliptic J2000,
 * geometric): { sun, pole, moons: [{ name, r, radius, mode, reaches }] }. Null without Saturn's position or pole;
 * a moon with no position is left out.
 */
export function saturnMoonShadows(eph, jdTdb) {
  return planetMoonShadows(eph, jdTdb, 'Saturn', SATURN_SHADOW_MOONS);
}

export function jupiterMoonShadows(eph, jdTdb) {
  return planetMoonShadows(eph, jdTdb, 'Jupiter', JUPITER_SHADOW_MOONS, JUPITER_SHADOW_AXES);
}

function planetMoonShadows(eph, jdTdb, planet, names, axes) {
  const state = heliocentricState(eph, planet, jdTdb);
  const pole = planetPole(eph, jdTdb, planet);
  if (!state || state.parentOnly || !pole) return null;
  const sun = state.r.map((v) => -v * AU_KM);
  const moons = [];
  for (const name of names) {
    const body = eph.bodies[name];
    if (!body) continue;
    const st = body.stateAt(jdTdb); // relative to the planet's center (500@699)
    const r = st.r.map((v) => v * AU_KM), radius = shadowRadiusKm(name);
    moons.push({ name: name, r: r, radius: radius, mode: st.mode, reaches: moonShadowReaches(sun, r, radius, pole, axes),
      eclipsed: planet === 'Jupiter' && jupiterShadowReaches(sun, r, MOON_AXES[name] ? MOON_AXES[name][0] : radius, pole) });
  }
  return { sun: sun, pole: pole, moons: moons };
}

/** English line for the Scientific skin (scientific readouts stay in English). */
export function describeMoonShadows(state) {
  if (!state) return "Moon shadows on Saturn: not computed (Saturn's position unavailable).";
  const on = state.moons.filter((m) => m.reaches).map((m) => m.name + ' (' + m.mode + ' position)');
  return 'Moon shadows on Saturn (' + SATURN_SHADOW_MOONS.join(', ') + ' only): ' + (on.length ? on.join(', ') : 'none now')
    + '. Saturn as a spheroid, moons as spheres with mean radii (Titan with its haze), geometric positions, uniform solar disk; shadow times are not claimed.';
}


/** Conservative sphere bound in stretched space, including the entire moon and penumbra. */
export function jupiterShadowReaches(sun, moon, radius, pole) {
  const s = stretchAlong(sun, pole, JUPITER_STRETCH);
  const m = stretchAlong(moon, pole, JUPITER_STRETCH);
  const ds = norm(s), dir = s.map((v) => v / ds);
  const depth = -dot(m, dir);
  const bound = radius * JUPITER_STRETCH;
  if (depth + bound <= 0) return false;
  const slope = (SUN_RADIUS_KM + JUPITER_SHADOW_AXES.equator) / ds;
  return norm(cross(m, dir)) < JUPITER_SHADOW_AXES.equator + (depth + bound) * slope + bound;
}

/**
 * Sunlight past a large spherical occluder. miss and along are perpendicular and parallel
 * distances to its center from the ray toward the Sun. Used only for the Jovian eclipses.
 */
export function jovianEclipseLight(aSun, radius, miss, along) {
  if (along <= 0) return 1;
  const distance = Math.sqrt(miss * miss + along * along);
  const tangent = Math.sqrt((distance - radius) * (distance + radius));
  // Rationalize sin(separation - aOcc) so the only subtraction is the limb miss in km.
  const delta = Math.asin(Math.max(-1, Math.min(1, (miss - radius) * (miss + radius) / (miss * tangent + along * radius))));
  if (delta <= -aSun) return 0;
  if (delta >= aSun) return 1;
  const aOcc = Math.asin(radius / distance);
  const separation = aOcc + delta;
  const x = Math.max(-1, Math.min(1, (delta * (separation + aOcc) + aSun * aSun) / (2 * separation * aSun)));
  const y = Math.sqrt(Math.max(0, 1 - x * x));
  // Large-circle cap series through the fifth power of its half chord, in solar-radius units.
  const q = y * aSun / aOcc;
  const cap = y * y * q * (2 / 3 + q * q / 5);
  return Math.max(0, Math.min(1, 1 - (Math.acos(x) - x * y + cap) / Math.PI));
}

/** As for Saturn's ring shadow, take the Sun as round in the stretched frame. */
export function sunlightPastJupiter(point, sun, pole) {
  const p = stretchAlong(point, pole, JUPITER_STRETCH);
  const toSun = sub(stretchAlong(sun, pole, JUPITER_STRETCH), p);
  const distance = norm(toSun);
  const dir = toSun.map((v) => v / distance);
  return jovianEclipseLight(SUN_RADIUS_KM / distance, JUPITER_SHADOW_AXES.equator,
    norm(cross(p, dir)), -dot(p, dir));
}

/** Direct-light multiplier from the moons, bypassed on Jupiter's night side. */
export function sunlightOnJupiter(point, sun, pole, moons, options) {
  const normal = stretchAlong(point, pole, JUPITER_STRETCH * JUPITER_STRETCH);
  return dot(normal, sub(sun, point)) <= 0 ? 1 : sunlightPastMoons(point, sun, moons, options);
}
