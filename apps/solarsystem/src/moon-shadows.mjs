// Shadows of Saturn's moons on Saturn (issue #202).
//
// Model (stated in the Scientific skin and docs/lighting.md, "Shadows of Saturn's moons"):
// - From each point of Saturn's surface, the fraction of the Sun's disk that each moon hides, with the
//   overlap formula of the eclipse shadows (sunCover in src/eclipse.mjs). Umbra and penumbra come from
//   the Sun's finite size. Only the direct sunlight is scaled.
// - Saturn and the moons are spheres with the mean radii of src/body-radii.mjs. Titan's radius is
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
import { drawnRadiusKm } from './body-radii.mjs';
import { heliocentricState } from './illumination.mjs';
import { SATURN_RADIUS_KM, SUN_RADIUS_KM } from './saturn-shadow.mjs';

/** Moons whose shadow on Saturn is drawn. The shader's array has this length. */
export const SATURN_SHADOW_MOONS = Object.freeze(['Titan', 'Rhea', 'Dione', 'Tethys']);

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

/** Does any part of the moon's shadow, penumbra included, fall on Saturn's sphere? */
export function moonShadowReaches(sun, moon, moonRadius, saturnRadius = SATURN_RADIUS_KM, sunRadius = SUN_RADIUS_KM) {
  const ds = norm(sun);
  const dir = sun.map((v) => v / ds);
  const along = dot(moon, dir);
  if (along <= 0) return false;
  const penumbra = moonRadius + (along + saturnRadius) * (sunRadius + moonRadius) / (ds - along);
  return norm(cross(moon, dir)) < saturnRadius + penumbra;
}

/**
 * The Sun and the shadow-casting moons relative to Saturn's center at jdTdb (km, ecliptic J2000,
 * geometric): { sun, moons: [{ name, r, radius, mode, reaches }] }. Null without Saturn's position;
 * a moon with no position is left out.
 */
export function saturnMoonShadows(eph, jdTdb) {
  const saturn = heliocentricState(eph, 'Saturn', jdTdb);
  if (!saturn || saturn.parentOnly) return null;
  const sun = saturn.r.map((v) => -v * AU_KM);
  const moons = [];
  for (const name of SATURN_SHADOW_MOONS) {
    const body = eph.bodies[name];
    if (!body) continue;
    const st = body.stateAt(jdTdb); // relative to Saturn's center (500@699)
    const r = st.r.map((v) => v * AU_KM), radius = shadowRadiusKm(name);
    moons.push({ name: name, r: r, radius: radius, mode: st.mode, reaches: moonShadowReaches(sun, r, radius) });
  }
  return { sun: sun, moons: moons };
}

/** English line for the Scientific skin (scientific readouts stay in English). */
export function describeMoonShadows(state) {
  if (!state) return "Moon shadows on Saturn: not computed (Saturn's position unavailable).";
  const on = state.moons.filter((m) => m.reaches).map((m) => m.name + ' (' + m.mode + ' position)');
  return 'Moon shadows on Saturn (' + SATURN_SHADOW_MOONS.join(', ') + ' only): ' + (on.length ? on.join(', ') : 'none now')
    + '. Spheres with mean radii (Titan with its haze), geometric positions, uniform solar disk; shadow times are not claimed.';
}
