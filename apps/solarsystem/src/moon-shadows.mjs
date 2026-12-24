// Shadows of Saturn's moons on Saturn (issue #202).
//
// Model (stated in the Scientific skin and docs/lighting.md, "Shadows of Saturn's moons"):
// - From each point of Saturn's surface, the fraction of the Sun's disk that each moon hides, with the
//   overlap formula of the eclipse shadows (sunCover in src/eclipse.mjs). Umbra and penumbra come from
//   the Sun's finite size. Only the direct sunlight is scaled.
// - Saturn and the moons are spheres with the mean radii of src/body-radii.mjs.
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
    const r = st.r.map((v) => v * AU_KM), radius = drawnRadiusKm(name);
    moons.push({ name: name, r: r, radius: radius, mode: st.mode, reaches: moonShadowReaches(sun, r, radius) });
  }
  return { sun: sun, moons: moons };
}

/** English line for the Scientific skin (scientific readouts stay in English). */
export function describeMoonShadows(state) {
  if (!state) return "Moon shadows on Saturn: not computed (Saturn's position unavailable).";
  const on = state.moons.filter((m) => m.reaches).map((m) => m.name + ' (' + m.mode + ' position)');
  return 'Moon shadows on Saturn (' + SATURN_SHADOW_MOONS.join(', ') + ' only): ' + (on.length ? on.join(', ') : 'none now')
    + '. Spheres with mean radii, geometric positions, uniform solar disk; shadow times are not claimed.';
}
