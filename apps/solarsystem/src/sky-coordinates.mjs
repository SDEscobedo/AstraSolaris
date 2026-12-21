// Coordinates of the Celestial Sphere page (issue #113): where a catalogue star stands in the sky
// of a place on Earth at a given time.
//
// Method. The star catalogue gives directions in the ICRF (equinox J2000). Earth's orientation in
// the ICRF comes from the IAU rotation model that the Solar System model already uses
// (data/orientation/iau-rotation.json: pole right ascension and declination and prime meridian
// angle W of Earth, IAU WGCCRE 2009 report as compiled by NAIF in pck00011.tpc). That model turns
// an ICRF direction into Earth-fixed axes; the place's geodetic latitude and longitude then give
// its east, north and up directions. Its linear pole motion carries the precession of Earth's axis,
// so no separate precession formula is needed, and W carries Earth's rotation, so no separate
// sidereal-time formula is needed either.
//
// Approximations (stated in the page's panel and in docs/sky.md):
// - The IAU model for Earth is a low-accuracy model: it has no nutation or polar motion and its
//   pole moves linearly. scripts/verify-sky.mjs measures it against JPL Horizons.
// - No aberration of light and no atmospheric refraction: positions are "airless". The comparison
//   with Horizons, whose airless positions include aberration, measures what that leaves out.
// - Proper motion is applied linearly from epoch 2000.0; parallax and radial velocity are ignored.
//
// Browser-bundled: no optional chaining or nullish coalescing, no globals at import time.

import { rotationAngles, bodyToIcrfMatrix, ECLIPTIC_OBLIQUITY_ARCSEC } from './orientation.mjs';

const DEG = Math.PI / 180;
export const JULIAN_YEAR_DAYS = 365.25;
export const J2000_JD = 2451545.0;

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const n = Math.sqrt(dot(a, a)); return [a[0] / n, a[1] / n, a[2] / n]; };
const apply = (m, v) => [
  m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2],
  m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2],
  m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2],
];

/** Unit vector of a right ascension and declination (degrees) in the frame they are given in. */
export function raDecToVector(raDeg, decDeg) {
  const a = raDeg * DEG, d = decDeg * DEG;
  return [Math.cos(d) * Math.cos(a), Math.cos(d) * Math.sin(a), Math.sin(d)];
}

/** Right ascension (0-360) and declination of a vector, in degrees. */
export function vectorToRaDec(v) {
  const u = unit(v);
  const ra = Math.atan2(u[1], u[0]) / DEG;
  return { ra: (ra + 360) % 360, dec: Math.asin(Math.max(-1, Math.min(1, u[2]))) / DEG };
}

/**
 * ICRF direction of a catalogue star `years` Julian years after epoch 2000.0, with its proper
 * motion applied linearly. pmRa is the motion along the sky in the direction of right ascension
 * (arcseconds per year, that is the RA rate times cos(Dec)) and pmDec in declination.
 */
export function starDirection(raDeg, decDeg, pmRa, pmDec, years) {
  const dec = decDeg + pmDec * years / 3600;
  const c = Math.cos(decDeg * DEG);
  const ra = c > 1e-9 ? raDeg + pmRa * years / 3600 / c : raDeg;
  return raDecToVector(ra, Math.max(-90, Math.min(90, dec)));
}

/** Julian years from epoch 2000.0 (J2000.0, TDB) to `jdTdb`. */
export function yearsSinceJ2000(jdTdb) {
  return (jdTdb - J2000_JD) / JULIAN_YEAR_DAYS;
}

/**
 * Directions east, north and up (zenith) of a place, as ICRF unit vectors, at a TDB Julian Date.
 * `rotation` is the parsed iau-rotation.json. Latitude is geodetic (the up direction is the normal
 * of the reference ellipsoid), longitude is east-positive, both in degrees.
 */
export function localAxes(rotation, jdTdb, latDeg, lonDeg) {
  const r = rotationAngles(rotation.bodies.Earth, rotation.systems, jdTdb);
  const m = bodyToIcrfMatrix(r.ra, r.dec, r.w);
  const p = latDeg * DEG, l = lonDeg * DEG;
  const up = apply(m, [Math.cos(p) * Math.cos(l), Math.cos(p) * Math.sin(l), Math.sin(p)]);
  const east = apply(m, [-Math.sin(l), Math.cos(l), 0]);
  const north = apply(m, [-Math.sin(p) * Math.cos(l), -Math.sin(p) * Math.sin(l), Math.cos(p)]);
  const pole = apply(m, [0, 0, 1]);
  return { east, north, up, pole };
}

/**
 * Azimuth (degrees from north through east, 0-360) and altitude (degrees above the horizon) of an
 * ICRF direction, for the axes of localAxes().
 */
export function altAz(dir, axes) {
  const u = unit(dir);
  const alt = Math.asin(Math.max(-1, Math.min(1, dot(u, axes.up)))) / DEG;
  let az = Math.atan2(dot(u, axes.east), dot(u, axes.north)) / DEG;
  if (az < 0) az += 360;
  return { alt, az };
}

/** ICRF unit vector of an azimuth and altitude (degrees), for the axes of localAxes(). */
export function altAzToVector(azDeg, altDeg, axes) {
  const a = azDeg * DEG, h = altDeg * DEG;
  const n = Math.cos(h) * Math.cos(a), e = Math.cos(h) * Math.sin(a), z = Math.sin(h);
  return [0, 1, 2].map((k) => n * axes.north[k] + e * axes.east[k] + z * axes.up[k]);
}

/**
 * Local sidereal time in hours (0-24): the angle, along the equator of date and eastward, from the
 * vernal equinox to the place's meridian. The equator of date is the one of the IAU Earth model,
 * and the equinox is taken where it crosses the ecliptic of J2000.0 (the ecliptic itself moves by
 * less than an arcminute per century). Without nutation, this is a mean sidereal time.
 */
export function localSiderealTime(axes, obliquityArcsec) {
  const e = (obliquityArcsec !== undefined ? obliquityArcsec : ECLIPTIC_OBLIQUITY_ARCSEC) / 3600 * DEG;
  const eclipticPole = [0, -Math.sin(e), Math.cos(e)];
  const z = axes.pole;
  const equinox = unit(cross(z, eclipticPole));
  const u = axes.up;
  const k = dot(u, z);
  const meridian = unit([u[0] - k * z[0], u[1] - k * z[1], u[2] - k * z[2]]);
  const angle = Math.atan2(dot(cross(equinox, meridian), z), dot(equinox, meridian)) / DEG;
  return ((angle + 360) % 360) / 15;
}
