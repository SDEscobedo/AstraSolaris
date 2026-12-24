// Saturn's shadow on its rings and the rings' shadow on Saturn (issue #192).
//
// Model (stated in the Scientific skin and docs/lighting.md, "Saturn's ring shadows"):
// - Saturn's shadow on the rings: seen from each point of the ring, the fraction of the Sun's disk
//   that Saturn hides, with the overlap formula of the eclipse shadows (sunCover in
//   src/eclipse.mjs). Umbra and penumbra come from the Sun's finite size.
// - Saturn is the sphere the model draws, with the volumetric mean radius from Horizons
//   (src/body-radii.mjs), not the flattened planet. Its shadow is therefore the shadow of that
//   sphere: at the rings it is narrower than the real shadow by up to about the difference between
//   the equatorial and mean radii (60,268 - 58,232 = 2,036 km).
// - The rings' shadow on Saturn: from each point of Saturn's surface, the line toward the Sun's
//   center meets the ring plane (Saturn's equator, IAU rotation model, src/orientation.mjs) at some
//   distance from Saturn's center; the direct sunlight is multiplied by the transparency of the drawn
//   ring image at that distance (1 - alpha). The image is radially symmetric. It is a display aid
//   with no recorded source (issue #179), so this shadow follows the drawn ring, not measured
//   optical depths.
// - Geometric positions at the simulation instant (no light time or aberration), uniform solar disk.
// The same formulas run in the shaders of the ring and of Saturn (src/model_constructor.js).
//
// Pure data and arithmetic: no DOM, shared by the app and the Node checks.
import { sunCover } from './eclipse.mjs';
import { MEAN_RADII, GIANT_RADII } from './body-radii.mjs';

/** Radius of the drawn Saturn sphere, km (Horizons volumetric mean radius). */
export const SATURN_RADIUS_KM = GIANT_RADII.Saturn.km;
/** Radius of the Sun, km (Horizons). */
export const SUN_RADIUS_KM = MEAN_RADII.Sun.km;
/**
 * Outer radius of the drawn ring disk, in drawn Saturn radii (CreateRing in
 * src/model_constructor.js). The ring image fills that disk: image radius 0.5 (from the centre to the
 * edge of the square) is this radius.
 */
export const RING_OUTER_SATURN_RADII = 2.326;
export const RING_OUTER_KM = RING_OUTER_SATURN_RADII * SATURN_RADIUS_KM;

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => Math.sqrt(dot(a, a));
const ORIGIN = Object.freeze([0, 0, 0]);

/**
 * Fraction of the direct sunlight that reaches a point of the rings (0 in the umbra, 1 outside the
 * shadow). `point` and `sun` are in km, relative to Saturn's center, in any one frame.
 */
export function sunlightOnRing(point, sun, sunRadius = SUN_RADIUS_KM, saturnRadius = SATURN_RADIUS_KM) {
  return 1 - sunCover(point, sun, sunRadius, ORIGIN, saturnRadius).fraction;
}

/**
 * Distance from Saturn's center (km) at which the line from `point` toward the Sun's center crosses
 * the ring plane (through Saturn's center, unit normal `pole`), or null when the line does not
 * reach the plane on the Sun's side (the point is on the lit face, or the Sun is in the plane).
 */
export function ringCrossingRadius(point, sun, pole) {
  const dir = [sun[0] - point[0], sun[1] - point[1], sun[2] - point[2]];
  const den = dot(dir, pole);
  if (Math.abs(den) < 1e-12 * norm(dir)) return null;
  const t = -dot(point, pole) / den;
  if (t <= 0) return null;
  return norm([point[0] + t * dir[0], point[1] + t * dir[1], point[2] + t * dir[2]]);
}

/**
 * Fraction of the direct sunlight that reaches a point of Saturn through the rings. `alphaAt(u)`
 * returns the ring image's opacity (0-1) at image radius u (0 at the centre, 0.5 at the outer edge
 * of the drawn disk).
 */
export function sunlightThroughRings(point, sun, pole, alphaAt, ringOuterKm = RING_OUTER_KM) {
  const r = ringCrossingRadius(point, sun, pole);
  if (r === null || r >= ringOuterKm) return 1;
  return 1 - alphaAt(0.5 * r / ringOuterKm);
}

/**
 * Elevation of the Sun's center above the ring plane, degrees, seen from Saturn's center: positive
 * when the Sun is north of the plane (the north face of the rings is lit). `sun` relative to
 * Saturn's center and `pole` (Saturn's north pole) in one frame.
 */
export function sunElevationDeg(sun, pole) {
  return Math.asin(Math.max(-1, Math.min(1, dot(sun, pole) / (norm(sun) * norm(pole))))) * 180 / Math.PI;
}

/**
 * Planetocentric latitude (deg) of the point with planetodetic latitude `latDeg` on an oblate
 * spheroid with equatorial radius a and polar radius c: tan(planetocentric) = (c/a)^2 tan(planetodetic).
 */
export function planetocentricLatitudeDeg(latDeg, a, c) {
  const k = (c / a) * (c / a);
  return Math.atan(k * Math.tan(latDeg * Math.PI / 180)) * 180 / Math.PI;
}

/** English line for the Scientific skin (scientific readouts stay in English). */
export function describeSaturnRings(elevationDeg) {
  if (elevationDeg === null || elevationDeg === undefined || !isFinite(elevationDeg)) {
    return "Saturn's rings: shadows not computed (Saturn's position or orientation unavailable).";
  }
  const face = Math.abs(elevationDeg) < 0.005 ? 'edge-on to the Sun' : (elevationDeg > 0 ? 'north face lit' : 'south face lit');
  return "Saturn's rings: the Sun is " + Math.abs(elevationDeg).toFixed(2) + '° ' + (elevationDeg >= 0 ? 'north' : 'south')
    + ' of the ring plane (' + face + "). Saturn's shadow on the rings and the rings' shadow on Saturn are drawn: Saturn as a sphere with its mean radius, the rings' opacity from the drawn ring image (not measured), geometric positions.";
}
