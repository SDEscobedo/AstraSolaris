// Saturn's shadow on its rings and the rings' shadow on Saturn (issue #192).
//
// Model (stated in the Scientific skin and docs/lighting.md, "Saturn's ring shadows"):
// - Saturn's shadow on the rings: seen from each point of the ring, the fraction of the Sun's disk
//   that Saturn hides, with the overlap formula of the eclipse shadows (sunCover in
//   src/eclipse.mjs). Umbra and penumbra come from the Sun's finite size.
// - Saturn is the flattened planet the model draws (issue #204): a spheroid with the equatorial and
//   polar radii from Horizons (SATURN_AXES in src/body-radii.mjs). Stretching space along the pole by
//   their ratio turns it into a sphere of the equatorial radius, and straight lines stay straight, so
//   the sphere's formula applies there. The Sun's disk is taken as round in the stretched space too,
//   which changes only the width of the penumbra, by at most that ratio (11 %).
// - The rings' shadow on Saturn: from each point of Saturn's surface, the line toward the Sun's
//   center meets the ring plane (Saturn's equator, IAU rotation model, src/orientation.mjs) at some
//   distance from Saturn's center; the direct sunlight is multiplied by the transparency of the drawn
//   ring image at that distance: exp(-tau / mu0), with the normal optical depth tau read from the
//   image's opacity (alpha = 1 - exp(-tau)). The image is radially symmetric. It is a display aid
//   with no recorded source (issue #179), so this shadow follows the drawn ring, not measured
//   optical depths.
// - Ring brightness: single-scattering lit and unlit faces (ringBrightness), plus sunlight reflected by
//   Saturn's lit disk (saturnshineBrightness); edge smoothing where the
//   penumbra is narrower than a screen pixel (edgeLight).
// - Geometric positions at the simulation instant (no light time or aberration), uniform solar disk.
// The same formulas run in the shaders of the ring and of Saturn (src/model_constructor.js).
//
// Pure data and arithmetic: no DOM, shared by the app and the Node checks.
import { sunCover } from './eclipse.mjs';
import { MEAN_RADII, GIANT_RADII, SATURN_AXES } from './body-radii.mjs';
import { RING_TAU, RING_TAU_START_KM, RING_TAU_STEP_KM } from './saturn-ring-opacity.mjs';

/** Saturn's volumetric mean radius, km (Horizons): the unit of the ring image's size, and Saturnshine's disk. */
export const SATURN_RADIUS_KM = GIANT_RADII.Saturn.km;
/** Equatorial and polar radius of the drawn Saturn, km, and their ratio. */
export const SATURN_EQUATOR_KM = SATURN_AXES.equatorialKm;
export const SATURN_POLE_KM = SATURN_AXES.polarKm;
export const SATURN_STRETCH = SATURN_EQUATOR_KM / SATURN_POLE_KM;
/** Radius of the Sun, km (Horizons). */
export const SUN_RADIUS_KM = MEAN_RADII.Sun.km;
/**
 * Outer radius of the drawn ring disk, in mean Saturn radii (CreateRing in
 * src/model_constructor.js). The ring image fills that disk: image radius 0.5 (from the centre to the
 * edge of the square) is this radius.
 */
export const RING_OUTER_SATURN_RADII = 2.326;
export const RING_OUTER_KM = RING_OUTER_SATURN_RADII * SATURN_RADIUS_KM;

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => Math.sqrt(dot(a, a));
const ORIGIN = Object.freeze([0, 0, 0]);

/** Vector v stretched by k along the unit vector `pole`. */
export function stretchAlong(v, pole, k = SATURN_STRETCH) {
  const h = (k - 1) * dot(v, pole);
  return [v[0] + h * pole[0], v[1] + h * pole[1], v[2] + h * pole[2]];
}

/**
 * Fraction of the direct sunlight that reaches a point of the rings (0 in the umbra, 1 outside the
 * shadow). `point` and `sun` are in km, relative to Saturn's center, and `pole` is Saturn's unit pole,
 * in any one frame. Saturn is a spheroid: a sphere in the space stretched along the pole.
 */
export function sunlightOnRing(point, sun, pole, { sunRadius = SUN_RADIUS_KM, equator = SATURN_EQUATOR_KM, polar = SATURN_POLE_KM } = {}) {
  const k = equator / polar;
  return 1 - sunCover(stretchAlong(point, pole, k), stretchAlong(sun, pole, k), sunRadius, ORIGIN, equator).fraction;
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
 * Normal optical depth of the ring at a point of the ring image with opacity `alpha`, taking the
 * image's opacity as the fraction of light the ring stops at normal incidence: alpha = 1 - exp(-tau).
 * Capped at RING_TAU_MAX (an opaque pixel would otherwise be infinitely thick).
 */
export const RING_TAU_MAX = 5;
export function ringOpticalDepth(alpha) {
  const a = Math.max(0, Math.min(0.999, alpha));
  return Math.min(RING_TAU_MAX, -Math.log(1 - a));
}

/** Inner and outer radius of the measured optical-depth table, km. */
export const RING_TAU_INNER_KM = RING_TAU_START_KM;
export const RING_TAU_OUTER_KM = RING_TAU_START_KM + RING_TAU.length * RING_TAU_STEP_KM;

/**
 * Normal optical depth of the rings at radius rKm, from the Voyager 2 PPS delta Sco occultation
 * profile in 250 km bins (src/saturn-ring-opacity.mjs), interpolated linearly between bin centres
 * as the shader's table is. 0 outside the table (74 000 to 138 000 km), where the rings are empty
 * at this precision.
 */
export function ringOpticalDepthAt(rKm) {
  if (!(rKm >= RING_TAU_INNER_KM && rKm < RING_TAU_OUTER_KM)) return 0;
  const x = (rKm - RING_TAU_START_KM) / RING_TAU_STEP_KM - 0.5;
  const k = Math.max(0, Math.min(RING_TAU.length - 1, Math.floor(x)));
  const k1 = Math.min(RING_TAU.length - 1, k + 1);
  const f = Math.max(0, Math.min(1, x - k));
  return RING_TAU[k] + f * (RING_TAU[k1] - RING_TAU[k]);
}

/**
 * Radial half-width, km, of the Sun's disk projected through `point` onto the ring plane: the
 * penumbra of the rings' shadow. Seen from the point, the Sun's disk (angular radius
 * aSun = sunRadiusKm / distance) projects onto the plane, at distance t along the ray, as an ellipse
 * of semi-axes t aSun / mu0 toward the Sun's azimuth and t aSun across it; the result is that
 * ellipse's extent along the radial direction at the crossing point. 0 when the ray misses the plane.
 */
export function ringShadowPenumbraKm(point, sun, pole, sunRadiusKm = SUN_RADIUS_KM) {
  const dir = [sun[0] - point[0], sun[1] - point[1], sun[2] - point[2]];
  const d = norm(dir), np = norm(pole);
  const u = dir.map((v) => v / d), n = pole.map((v) => v / np);
  const den = dot(u, n);
  if (Math.abs(den) < 1e-12) return 0;
  const t = -dot(point, n) / den;
  if (t <= 0) return 0;
  const c = [point[0] + t * u[0], point[1] + t * u[1], point[2] + t * u[2]];
  const s = [u[0] - den * n[0], u[1] - den * n[1], u[2] - den * n[2]];
  const r = norm(c), sl = norm(s);
  const cs = r > 0 && sl > 0 ? dot(c, s) / (r * sl) : 1;
  const mu = Math.abs(den);
  return t * (sunRadiusKm / d) * Math.sqrt(cs * cs / (mu * mu) + 1 - cs * cs);
}

/** Offsets, in filter half-widths, of the five equally weighted samples of the shadow-edge filter. */
export const RING_SHADOW_TAPS = Object.freeze([-0.8, -0.4, 0, 0.4, 0.8]);

/**
 * Fraction of the direct sunlight that reaches a point of Saturn through the rings. `tauAt(rKm)`
 * returns the rings' normal optical depth at radius rKm (by default the measured profile,
 * ringOpticalDepthAt). The sunlight crosses the ring at incidence mu0 = |cos(angle to the ring
 * normal)| and passes exp(-tau / mu0), with tau capped at RING_TAU_MAX. That transmission is
 * averaged over five radii across the Sun's disk projected onto the rings (ringShadowPenumbraKm),
 * or across `pixelKm` (the ring radius one screen pixel spans, in the shader) when that is wider,
 * so the shadow's edges are soft instead of stepped.
 */
export function sunlightThroughRings(point, sun, pole, tauAt = ringOpticalDepthAt, { pixelKm = 0, sunRadiusKm = SUN_RADIUS_KM } = {}) {
  const r = ringCrossingRadius(point, sun, pole);
  if (r === null) return 1;
  const dir = [sun[0] - point[0], sun[1] - point[1], sun[2] - point[2]];
  const mu0 = Math.abs(dot(dir, pole)) / (norm(dir) * norm(pole));
  const w = Math.max(ringShadowPenumbraKm(point, sun, pole, sunRadiusKm), 0.5 * pixelKm);
  let sum = 0;
  for (const x of RING_SHADOW_TAPS) {
    const tau = Math.min(RING_TAU_MAX, Math.max(0, tauAt(r + x * w)));
    sum += Math.exp(-tau / mu0);
  }
  return sum / RING_SHADOW_TAPS.length;
}

/**
 * Brightness of a point of the rings relative to the ring image (issue #192 follow-up), from the
 * single-scattering law for a layer of particles of normal optical depth tau lit at incidence mu0
 * and seen at emission mu (cosines of the angles to the ring normal), with isotropic scattering:
 *   lit face (Sun and viewer on the same side):  mu0 / (mu + mu0) * (1 - exp(-tau (1/mu + 1/mu0)))
 *   unlit face (opposite sides):                 mu0 / (mu - mu0) * (exp(-tau/mu) - exp(-tau/mu0))
 * (Chandrasekhar, Radiative Transfer, 1960, single-scattering terms of the diffuse reflection and
 * transmission of a plane-parallel layer.) The value is divided by the lit-face value at
 * mu = mu0 = 0.5, so the ring image is shown as it is at that geometry; thick parts are dark from
 * the unlit side and thin parts glow, and the rings go dark as the Sun reaches the ring plane.
 * Capped at RING_BRIGHTNESS_MAX for grazing views of thin parts.
 */
export const RING_MU_MIN = 0.01;
export const RING_BRIGHTNESS_MAX = 1.5;
function scatter(mu, mu0, tau, sameSide) {
  if (sameSide) return mu0 / (mu + mu0) * (1 - Math.exp(-tau * (1 / mu + 1 / mu0)));
  if (Math.abs(mu - mu0) < 1e-4) return tau / mu * Math.exp(-tau / mu);
  return mu0 / (mu - mu0) * (Math.exp(-tau / mu) - Math.exp(-tau / mu0));
}
export function ringBrightness(mu, mu0, sameSide, tau) {
  if (!(mu0 > 1e-6)) return 0;
  const m = Math.max(RING_MU_MIN, mu), t = Math.max(1e-4, tau);
  const ref = 0.5 * (1 - Math.exp(-4 * t));
  return Math.min(RING_BRIGHTNESS_MAX, scatter(m, mu0, t, sameSide) / ref);
}

/**
 * Saturn's geometric albedo, from the JPL Horizons physical-data block of Saturn (699), the same
 * response as SATURN_RADIUS_KM (test/fixtures/trajectory/closest-approach/physical-699.txt):
 * "Geometric Albedo      = 0.47".
 */
export const SATURN_GEOMETRIC_ALBEDO = 0.47;

/** Lambert-sphere phase law, 1 at full phase (alpha = 0) and 0 at alpha = pi. */
export function lambertPhase(alpha) {
  const a = Math.max(0, Math.min(Math.PI, alpha));
  return (Math.sin(a) + (Math.PI - a) * Math.cos(a)) / Math.PI;
}

/**
 * Saturnshine on a ring point, as a fraction of the direct sunlight at that point: Saturn's lit
 * disk seen from the point reflects sunlight with flux p * Phi(alpha) * (R / d)^2 times the Sun's
 * (p geometric albedo, Phi the Lambert phase law, alpha the Sun-Saturn-point angle, d the point's
 * distance from Saturn's center). `point` and `sun` in km relative to Saturn's center.
 */
export function saturnshineFlux(point, sun, albedo = SATURN_GEOMETRIC_ALBEDO, saturnRadius = SATURN_RADIUS_KM) {
  const d = norm(point);
  const alpha = Math.acos(Math.max(-1, Math.min(1, dot(point, sun) / (d * norm(sun)))));
  return albedo * lambertPhase(alpha) * (saturnRadius / d) * (saturnRadius / d);
}

/**
 * Effective incidence of Saturnshine on the ring: Saturn's center lies in the ring plane, so its
 * light reaches each face from the half of its disk on that side. The mean of |sin(elevation)| over
 * a half disk of angular radius a is 4 a / (3 pi); with a = asin(R / d), that is the cosine used.
 */
export function saturnshineIncidence(point, saturnRadius = SATURN_RADIUS_KM) {
  return 4 * Math.asin(Math.min(1, saturnRadius / norm(point))) / (3 * Math.PI);
}

/**
 * Ring brightness from Saturnshine, in the units of ringBrightness: the flux above times the
 * lit-face single-scattering law at incidence saturnshineIncidence (each face gets light from its
 * half of Saturn, so the face seen is always the lit one).
 */
export function saturnshineBrightness(point, sun, mu, tau) {
  return saturnshineFlux(point, sun) * ringBrightness(mu, saturnshineIncidence(point), true, tau);
}

/**
 * Light at a ring pixel near the edge of Saturn's shadow. `light` is the exact uncovered fraction
 * of the Sun (sunlightOnRing), g = separation - Saturn's angular radius seen from the point (the
 * edge is at g = 0), aSun the Sun's angular radius and `pixel` how much g changes across one screen
 * pixel (fwidth in the shader). Where the real penumbra is narrower than a pixel, the edge is drawn
 * as a smooth step over one pixel either side, so it does not alias; elsewhere the exact value.
 */
export function edgeLight(light, g, aSun, pixel) {
  if (!(pixel > aSun)) return light;
  const x = Math.max(0, Math.min(1, (g + pixel) / (2 * pixel)));
  return x * x * (3 - 2 * x);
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
    + ' of the ring plane (' + face + "). Saturn's shadow on the rings and the rings' shadow on Saturn are drawn, and the rings' brightness follows the Sun's angle and the face seen (single scattering): Saturn as a spheroid with its equatorial and polar radii, the rings' optical depth from the drawn ring image's opacity (not measured), geometric positions.";
}
