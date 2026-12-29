// The Earth's shape: a spheroid with the equatorial and polar radii of JPL Horizons (docs/lighting.md, "The Earth's shape").
// Pure functions, no three.js. Lengths in km from the Earth's center, in the Earth's own axes (y to the north pole, x to
// longitude 0). Latitudes are geodetic, as on every map: the angle of the vertical, not of the way to the center.
//
// "Round" places: the Earth squeezed along its axes into the sphere of its mean radius. Straight lines stay straight and
// what touches the surface still touches it, so the air, the horizon and what the Earth hides are worked out there, with
// the formulas of a sphere. Lengths and heights change by less than 0.4 %.
import { EARTH_AXES, MEAN_RADII } from './body-radii.mjs';

const A = EARTH_AXES.equatorialKm, B = EARTH_AXES.polarKm, R = MEAN_RADII.Earth.km, RAD = Math.PI / 180;
/** Square of the eccentricity of a meridian. */
export const EARTH_E2 = 1 - (B / A) ** 2;
/** Factors that make a place round. */
export const TO_ROUND = [R / A, R / B, R / A];
/** Largest radius of curvature, at the poles: no arc of a degree is longer than on a sphere of this radius. */
export const LARGEST_CURVE_KM = A * A / B;

/** Radius of curvature across the meridian: the way along the vertical from the surface to the axis. */
export const acrossKm = (sine) => A / Math.sqrt(1 - EARTH_E2 * sine * sine);

/** Lengths of a degree of longitude and of latitude at a latitude. */
export function kmPerDegree(lat) {
  const s = Math.sin(lat * RAD), n = acrossKm(s);
  return [RAD * n * Math.cos(lat * RAD), RAD * n * (1 - EARTH_E2) / (1 - EARTH_E2 * s * s)];
}

/** The place `high` km above the surface where the vertical is the unit vector `up`. */
export function placeOver(up, high = 0) {
  const n = acrossKm(up[1]);
  return [(n + high) * up[0], (n * (1 - EARTH_E2) + high) * up[1], (n + high) * up[2]];
}

/** The place at a latitude and longitude, degrees. */
export function placeAt(lat, lon, high = 0) {
  const c = Math.cos(lat * RAD);
  return placeOver([c * Math.cos(lon * RAD), Math.sin(lat * RAD), -c * Math.sin(lon * RAD)], high);
}

/** The vertical and the height above the surface of a place: { up, high }. */
export function verticalAt([x, y, z]) {
  const flat = Math.hypot(x, z);
  // Repeated until the vertical through the place meets the surface below it; each step divides the error by 150 or more.
  let lat = Math.atan2(y, flat * (1 - EARTH_E2)), s = 0, c = 1;
  for (let i = 0; i < 8; i++) {
    s = Math.sin(lat);
    lat = Math.atan2(y + EARTH_E2 * acrossKm(s) * s, flat);
  }
  s = Math.sin(lat); c = Math.cos(lat);
  return { up: flat > 0 ? [c * x / flat, s, c * z / flat] : [0, Math.sign(y), 0], high: flat * c + y * s - A * Math.sqrt(1 - EARTH_E2 * s * s) };
}

/** The round place of a vector in the Earth's own axes. */
export const toRound = (v) => v.map((x, i) => x * TO_ROUND[i]);

/** The same in any other axes, where `pole` is the unit vector to the north pole. */
export function roundAlong(v, pole) {
  const h = (TO_ROUND[1] - TO_ROUND[0]) * (v[0] * pole[0] + v[1] * pole[1] + v[2] * pole[2]);
  return v.map((x, i) => x * TO_ROUND[0] + h * pole[i]);
}

/**
 * Turns the points of a sphere, in place, into the surface `high` km up. A point goes where the vertical is its own
 * direction, so that the rows of a map, evenly spaced in latitude, stay at their latitudes, and its normal stays right.
 * radius: the sphere's, which stands for the mean radius.
 */
export function shapeEarth(positions, radius, high = 0) {
  for (let i = 0; i < positions.length; i += 3) {
    const r = Math.hypot(positions[i], positions[i + 1], positions[i + 2]);
    const p = placeOver([positions[i] / r, positions[i + 1] / r, positions[i + 2] / r], high);
    for (let k = 0; k < 3; k++) positions[i + k] = p[k] * radius / R;
  }
}

/** The vertical and the height of a place in any axes, where `pole` is the unit vector to the north pole: { up, high }. */
export function verticalAlong(v, pole) {
  const y = v[0] * pole[0] + v[1] * pole[1] + v[2] * pole[2], out = v.map((x, i) => x - y * pole[i]), flat = Math.hypot(out[0], out[1], out[2]);
  const { up, high } = verticalAt([flat, y, 0]);
  return { up: out.map((x, i) => (flat > 0 ? x / flat * up[0] : 0) + pole[i] * up[1]), high };
}
