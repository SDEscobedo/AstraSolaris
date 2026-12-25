// Position of the International Space Station (issue #211).
//
// The orbit comes from the public mean elements (two-line element set, TLE) of the U.S. Space Force,
// as CelesTrak distributes them, and is propagated with SGP4, the model those elements are made for
// (Vallado et al. 2006, "Revisiting Spacetrack Report #3", AIAA 2006-6753), in the satellite.js library.
// SGP4 gives positions in the TEME frame (true equator, mean equinox of date). They are turned here to
// the ecliptic of J2000.0 of the model's ephemerides with the IAU 1976 precession and the four largest
// terms of the IAU 1980 nutation (Seidelmann 1992, Explanatory Supplement, 3.21 and 3.22), which leaves
// about 0.3 arcsec, 10 m at the station.
//
// The station's orbit changes with drag and with engine burns, so the elements are only good near their
// epoch. Outside MAX_AGE_DAYS nothing is shown (scripts/verify-station.mjs measures the error).
//
// Browser-bundled: no optional chaining or nullish coalescing, no globals at import time.
import { EARTH_RADIUS_KM, moonlight } from './atmosphere.mjs';
import { FULL_MOON_LIGHT } from './photometry.mjs';
import { twoline2satrec, sgp4, gstime, eciToGeodetic } from 'satellite.js';
import { ECLIPTIC_OBLIQUITY_ARCSEC, icrfToEcliptic } from './orientation.mjs';

const ARCSEC = Math.PI / 180 / 3600;
const DEG = Math.PI / 180;
const DAY_MS = 86400000;

export const STATION_NAME = 'ISS';
/** Catalog number of the station's first module, Zarya. */
export const STATION_CATALOG_NUMBER = 25544;
/** CelesTrak, readable from any page (Access-Control-Allow-Origin: *). */
export const ELEMENTS_URL = 'https://celestrak.org/NORAD/elements/gp.php?CATNR=25544&FORMAT=TLE';
/** CelesTrak looks for new elements every 2 hours and asks not to download more often. */
export const ELEMENTS_REFRESH_MS = 2 * 3600000;
/** Farthest from the epoch of the elements that the station is shown (days). */
export const MAX_AGE_DAYS = 7;

/** Checksum of a TLE line: digits plus one for each minus sign, modulo 10. */
function checksum(line) {
  let s = 0;
  for (let i = 0; i < 68; i++) {
    const c = line.charAt(i);
    if (c >= '0' && c <= '9') s += Number(c);
    else if (c === '-') s += 1;
  }
  return s % 10;
}

/**
 * Reads the station's TLE. Returns { satrec, epochMs, lines } or null when the text is not a valid
 * element set of the station (an error page, another object, a damaged line).
 */
export function parseElements(text) {
  if (typeof text !== 'string') return null;
  const lines = text.split(/\r\n|\n|\r/).map((l) => l.trim()).filter((l) => /^[12] /.test(l));
  if (lines.length !== 2 || lines[0].charAt(0) !== '1' || lines[1].charAt(0) !== '2') return null;
  for (const l of lines) {
    if (l.length !== 69 || checksum(l) !== Number(l.charAt(68)) || Number(l.slice(2, 7)) !== STATION_CATALOG_NUMBER) return null;
  }
  const satrec = twoline2satrec(lines[0], lines[1]);
  if (satrec.error) return null;
  const yy = Number(lines[0].slice(18, 20));
  const epochMs = Date.UTC(yy < 57 ? 2000 + yy : 1900 + yy, 0, 1) + (Number(lines[0].slice(20, 32)) - 1) * DAY_MS;
  return Number.isFinite(epochMs) ? { satrec, epochMs, lines } : null;
}

const rotX = (v, a) => { const c = Math.cos(a), s = Math.sin(a); return [v[0], c * v[1] + s * v[2], -s * v[1] + c * v[2]]; };
const rotY = (v, a) => { const c = Math.cos(a), s = Math.sin(a); return [c * v[0] - s * v[2], v[1], s * v[0] + c * v[2]]; };
const rotZ = (v, a) => { const c = Math.cos(a), s = Math.sin(a); return [c * v[0] + s * v[1], -s * v[0] + c * v[1], v[2]]; };

/** TEME of date to the ecliptic of J2000.0. `jdTt` may be TDB: the difference does not matter here. */
export function temeToEcliptic(v, jdTt) {
  const T = (jdTt - 2451545) / 36525;
  // Nutation: node of the Moon's orbit, mean longitudes of the Sun and the Moon.
  const node = (125.04452 - 1934.136261 * T) * DEG, L = (280.4665 + 36000.7698 * T) * DEG, Lm = (218.3165 + 481267.8813 * T) * DEG;
  const dpsi = (-17.20 * Math.sin(node) - 1.32 * Math.sin(2 * L) - 0.23 * Math.sin(2 * Lm) + 0.21 * Math.sin(2 * node)) * ARCSEC;
  const deps = (9.20 * Math.cos(node) + 0.57 * Math.cos(2 * L) + 0.10 * Math.cos(2 * Lm) - 0.09 * Math.cos(2 * node)) * ARCSEC;
  const eps = (84381.448 - 46.8150 * T) * ARCSEC;
  // TEME to true equator and equinox: the equation of the equinoxes.
  let r = rotZ(v, -dpsi * Math.cos(eps));
  // True to mean equator and equinox of date.
  r = rotX(rotZ(rotX(r, eps + deps), dpsi), -eps);
  // Precession from date to J2000.0.
  const zeta = (2306.2181 * T + 0.30188 * T * T + 0.017998 * T * T * T) * ARCSEC;
  const z = (2306.2181 * T + 1.09468 * T * T + 0.018203 * T * T * T) * ARCSEC;
  const theta = (2004.3109 * T - 0.42665 * T * T - 0.041833 * T * T * T) * ARCSEC;
  r = rotZ(rotY(rotZ(r, z), -theta), zeta);
  return icrfToEcliptic(r, ECLIPTIC_OBLIQUITY_ARCSEC);
}

/**
 * Station at a UTC instant, relative to Earth's center: { r (km), v (km/s), ageDays }, ecliptic of
 * J2000.0; or null when the instant is more than `maxAgeDays` from the epoch or SGP4 fails.
 */
export function stationState(elements, utcMs, maxAgeDays = MAX_AGE_DAYS) {
  if (!elements || !Number.isFinite(utcMs)) return null;
  const ageDays = (utcMs - elements.epochMs) / DAY_MS;
  if (Math.abs(ageDays) > maxAgeDays) return null;
  const s = sgp4(elements.satrec, ageDays * 1440);
  if (!s || !s.position || !s.velocity) return null;
  const jd = 2440587.5 + utcMs / DAY_MS + 69.184 / 86400;
  const p = s.position, v = s.velocity;
  return { r: temeToEcliptic([p.x, p.y, p.z], jd), v: temeToEcliptic([v.x, v.y, v.z], jd), ageDays, teme: p };
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a) => { const n = Math.sqrt(dot(a, a)); return [a[0] / n, a[1] / n, a[2] / n]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** Point of Earth below the station (degrees, WGS 72 ellipsoid as SGP4) and height above it (km). */
export function subStationPoint(state, utcMs) {
  const g = eciToGeodetic(state.teme, gstime(2440587.5 + utcMs / DAY_MS));
  return { lat: g.latitude / DEG, lon: ((g.longitude / DEG + 540) % 360) - 180, heightKm: g.height };
}

/**
 * Axes of the station's 3D model, as unit vectors in the frame of `state`: forward (its flight
 * direction, level), down (to Earth's center) and port (left). The station flies this way, the same
 * side always to Earth, within a few degrees; visiting ships and maneuvers can change it.
 */
export function stationAxes(state) {
  const down = unit(state.r.map((x) => -x));
  const along = dot(state.v, down);
  const forward = unit(state.v.map((x, i) => x - along * down[i]));
  return [forward, down, cross(forward, down)];
}

/**
 * Angles (radians) that turn the solar arrays to the Sun. `sun`: direction to the Sun along the
 * model's axes (forward, down, port).
 *   alpha  turn of both outer trusses about the port axis, which makes the wings' masts
 *          perpendicular to the Sun, with the trusses' radiators on the side away from it
 *   beta   then the turn of each wing about its mast: on the port side, where the model has the cells
 *          facing starboard, and on the starboard side, where they face port
 */
export function arrayAngles(sun) {
  const [x, y, z] = unit(sun), across = Math.sqrt(x * x + y * y);
  return { alpha: Math.atan2(x, -y), beta: { PORT: Math.atan2(-across, -z), STBD: Math.atan2(across, z) } };
}

/** Turn of a wing about its mast (the x axis) that brings its cells nearest to the Sun, without the truss's turn. */
export function wingAngle(sun, side) {
  return side === 'PORT' ? Math.atan2(sun[1], -sun[2]) : Math.atan2(-sun[1], sun[2]);
}

export const TRRJ_LIMIT = 105 * Math.PI / 180;

/** Follow the Sun's line in the radiator plane, with a continuous return across the travel seam. */
export function radiatorAngle(sun, bishopPresent) {
  const [x, y, z] = unit(sun), projection = Math.hypot(x, y);
  if (!projection) return 0;
  const angle = Math.atan2(x < 0 ? -y : y, Math.abs(x));
  // Keep the moving assembly on the aft side of its pivot. Fade through neutral
  // around the seam, and when the sunlight is nearly parallel to the joint.
  const blend = Math.min(1, Math.abs(x) / Math.sin(TRRJ_LIMIT - Math.PI / 2));
  const gamma = angle * blend * blend * (3 - 2 * blend);
  // The port beam approaches Bishop at about +39.5° in the reduced IGOAL geometry.
  const limit = bishopPresent ? 38 * Math.PI / 180 : TRRJ_LIMIT;
  return Math.min(limit, gamma);
}

/** Whether a sphere at the origin stands between two points. */
export function earthHides(from, to, radius) {
  const d = to.map((x, i) => x - from[i]), n = dot(d, d);
  const t = Math.max(0, Math.min(1, -dot(from, d) / n));
  const p = from.map((x, i) => x + t * d[i]);
  return dot(p, p) < radius * radius;
}

/** Direct lunar illumination relative to sunlight at 1 au. Vectors are Earth-centered kilometers. */
export function stationMoonlight(at, moon, sun, eclipseTransmission) {
  if (earthHides(at, moon, EARTH_RADIUS_KM)) return 0;
  const observer = at.map((v, i) => v - moon[i]);
  const source = sun.map((v, i) => v - moon[i]);
  const phase = Math.acos(Math.max(-1, Math.min(1, dot(unit(observer), unit(source)))));
  return FULL_MOON_LIGHT * eclipseTransmission * moonlight(phase * 180 / Math.PI, Math.hypot(...observer));
}

/**
 * Light that Earth's day side sends up to the station, relative to sunlight: about a quarter with the
 * Sun overhead (albedo 0.3, Earth filling 0.88 of the hemisphere below), nothing once the ground in
 * view is dark. `at` and `sun`: from Earth's center, any one frame.
 */
export function earthshine(at, sun) {
  const c = dot(unit(at), unit(sun));
  return 0.3 * 0.88 * Math.max(0, (c + 0.2) / 1.2);
}

const PAST_TEXT = 'Past orbit: SGP4 elements fitted to the trajectory of JPL Horizons (-125544), within 2 km of it; that comes from tracking and is a few kilometers from the truth. Modules, truss and solar arrays as they were on this date; visiting ships are not drawn, the old arrays of Zarya are drawn folded, and the attitude is assumed level.';

/** English line for the Scientific skin. `sunlight`: part of the Sun's light that reaches the station. */
export function describeStation(elements, state, utcMs, sunlight) {
  const source = 'Orbit: SGP4 from the Space Force elements distributed by CelesTrak (catalog number ' + STATION_CATALOG_NUMBER + ')';
  if (!elements || !state) return 'ISS: no position at this time. ' + source + ', within ' + MAX_AGE_DAYS + ' days of their epoch, and from JPL Horizons for past dates since its launch on 1998-11-20.';
  const p = subStationPoint(state, utcMs), n = Math.sqrt(dot(state.v, state.v)), age = Math.abs(state.ageDays);
  return 'ISS: ' + p.heightKm.toFixed(0) + ' km above ' + Math.abs(p.lat).toFixed(1) + '° ' + (p.lat < 0 ? 'S' : 'N') + ', ' + Math.abs(p.lon).toFixed(1) + '° ' + (p.lon < 0 ? 'W' : 'E')
    + ', ' + n.toFixed(2) + ' km/s relative to the center of Earth, ' + (sunlight > 0.99 ? 'in sunlight' : sunlight < 0.01 ? "in Earth's shadow" : "at the edge of Earth's shadow")
    + '. ' + (elements.past ? PAST_TEXT : source + ', epoch ' + new Date(elements.epochMs).toISOString().slice(0, 16).replace('T', ' ') + ' UTC, ' + age.toFixed(1) + ' days ' + (state.ageDays < 0 ? 'after' : 'before')
    + ' this time. Error about ' + (age < 1 ? '1 km' : age < 3 ? '2 km' : '7 km') + ', more after an engine burn.');
}
