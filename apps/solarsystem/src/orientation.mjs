// Body orientation from the IAU rotation models (issue #116).
//
// data/orientation/iau-rotation.json holds, for each drawn body that has one, the IAU WGCCRE model
// of its north pole (right ascension and declination in the ICRF) and prime meridian angle W, as
// compiled by NAIF in pck00011.tpc (scripts/fetch-orientation.mjs). This module evaluates them at a
// TDB instant and turns them into the rotation of a body's mesh in the scene.
//
// Browser-bundled: no optional chaining or nullish coalescing, no globals at import time.

const DEG = Math.PI / 180;
export const J2000_JD_TDB = 2451545.0;
// Obliquity of the ecliptic of J2000.0 that Horizons uses to rotate the ICRF to the ecliptic frame
// of the ephemerides (https://ssd.jpl.nasa.gov/horizons/manual.html, data/horizons/poles.json).
export const ECLIPTIC_OBLIQUITY_ARCSEC = 84381.448;

function poly(c, x) {
  let s = 0, p = 1;
  for (let i = 0; i < c.length; i++) { s += c[i] * p; p *= x; }
  return s;
}

/**
 * Pole right ascension and declination and prime meridian angle W of `body` (an entry of
 * iau-rotation.json) at `jdTdb`, in degrees. `systems` is the file's systems object.
 */
export function rotationAngles(body, systems, jdTdb) {
  const d = jdTdb - (body.epochJdTdb !== undefined ? body.epochJdTdb : J2000_JD_TDB);
  const T = d / 36525;
  let ra = poly(body.poleRa, T), dec = poly(body.poleDec, T), w = poly(body.pm, d);
  if (body.system !== undefined) {
    const angles = systems[String(body.system)].angles;
    for (let k = 0; k < angles.length; k++) {
      const a = poly(angles[k], T) * DEG;
      if (body.nutPrecRa[k]) ra += body.nutPrecRa[k] * Math.sin(a);
      if (body.nutPrecDec[k]) dec += body.nutPrecDec[k] * Math.cos(a);
      if (body.nutPrecPm[k]) w += body.nutPrecPm[k] * Math.sin(a);
    }
  }
  return { ra, dec, w: ((w % 360) + 360) % 360 };
}

/**
 * Body-fixed axes in ICRF coordinates, as columns of a 3x3 matrix (rows of numbers): z along the
 * pole, x on the prime meridian, y = z cross x (NAIF PCK Required Reading; Archinal et al. 2018).
 */
export function bodyToIcrfMatrix(ra, dec, w) {
  const a = ra * DEG, d = dec * DEG, W = w * DEG;
  const z = [Math.cos(d) * Math.cos(a), Math.cos(d) * Math.sin(a), Math.sin(d)];
  const n = [-Math.sin(a), Math.cos(a), 0];                      // node: ICRF z cross pole
  const m = [z[1] * n[2] - z[2] * n[1], z[2] * n[0] - z[0] * n[2], z[0] * n[1] - z[1] * n[0]];
  const c = Math.cos(W), s = Math.sin(W);
  const x = [n[0] * c + m[0] * s, n[1] * c + m[1] * s, n[2] * c + m[2] * s];
  const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
  return [[x[0], y[0], z[0]], [x[1], y[1], z[1]], [x[2], y[2], z[2]]];
}

/** ICRF vector to the ecliptic of J2000.0 (rotation about the ICRF x axis by the obliquity). */
export function icrfToEcliptic(v, obliquityArcsec) {
  const e = (obliquityArcsec !== undefined ? obliquityArcsec : ECLIPTIC_OBLIQUITY_ARCSEC) / 3600 * DEG;
  const ce = Math.cos(e), se = Math.sin(e);
  return [v[0], ce * v[1] + se * v[2], -se * v[1] + ce * v[2]];
}

const ARCSEC = DEG / 3600;
const rotX = (v, a) => { const c = Math.cos(a), s = Math.sin(a); return [v[0], c * v[1] + s * v[2], -s * v[1] + c * v[2]]; };
const rotY = (v, a) => { const c = Math.cos(a), s = Math.sin(a); return [c * v[0] - s * v[2], v[1], s * v[0] + c * v[2]]; };
const rotZ = (v, a) => { const c = Math.cos(a), s = Math.sin(a); return [c * v[0] + s * v[1], -s * v[0] + c * v[1], v[2]]; };

/**
 * TEME of date (z along the Earth's pole of date, the axes of SGP4) to the axes of J2000.0: IAU 1976 precession and the
 * main terms of nutation. `jdTt` may be TDB: the difference does not matter here.
 */
export function temeToIcrf(v, jdTt) {
  const T = (jdTt - J2000_JD_TDB) / 36525;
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
  return rotZ(rotY(rotZ(r, z), -theta), zeta);
}

/** The same to the ecliptic of J2000.0. */
export function temeToEcliptic(v, jdTt) {
  return icrfToEcliptic(temeToIcrf(v, jdTt), ECLIPTIC_OBLIQUITY_ARCSEC);
}

/**
 * The Earth's own axes in ICRF coordinates, like bodyToIcrfMatrix, with the Earth's true rotation: Greenwich mean sidereal
 * time (IAU 1982) about the pole of date. The IAU body model that turns the other bodies is a rough one for the Earth,
 * 0.09 degrees off in 2026 (9 km at the equator). jdUtc stands for UT1, which is within 0.9 s of it since 1972 (0.4 km).
 */
export function earthToIcrfMatrix(jdTdb, jdUtc) {
  const T = (jdUtc - J2000_JD_TDB) / 36525;
  const turn = (67310.54841 + (876600 * 3600 + 8640184.812866) * T + 0.093104 * T * T - 6.2e-6 * T * T * T) % 86400 / 240 * DEG;
  const [x, y, z] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((axis) => temeToIcrf(rotZ(axis, -turn), jdTdb));
  return [0, 1, 2].map((i) => [x[i], y[i], z[i]]);
}

/** Ecliptic J2000.0 vector to scene axes (same mapping as toScene in src/ephemeris.mjs). */
function eclipticToScene(v) {
  return [-v[0], v[2], v[1]];
}

const col = (m, j) => [m[0][j], m[1][j], m[2][j]];

/**
 * Rotation (3x3, rows) that takes a sphere mesh's local axes to scene axes so that the mesh shows
 * the body's orientation. A three.js SphereGeometry puts texture column u = 0.5 (longitude 0 of an
 * equirectangular map centred on the prime meridian) on local +x, the north pole on local +y and
 * east longitude 90 degrees (u = 0.75) on local -z. So local +x is the body's x axis, local +y its
 * z axis (north pole) and local -z its y axis.
 */
export function meshRotation(body, systems, jdTdb, obliquityArcsec) {
  const r = rotationAngles(body, systems, jdTdb);
  return sceneRows(bodyToIcrfMatrix(r.ra, r.dec, r.w), obliquityArcsec);
}

/** The same for the Earth, with its true rotation. */
export function earthMeshRotation(jdTdb, jdUtc, obliquityArcsec) {
  return sceneRows(earthToIcrfMatrix(jdTdb, jdUtc), obliquityArcsec);
}

function sceneRows(m, obliquityArcsec) {
  const X = eclipticToScene(icrfToEcliptic(col(m, 0), obliquityArcsec));
  const Y = eclipticToScene(icrfToEcliptic(col(m, 1), obliquityArcsec));
  const Z = eclipticToScene(icrfToEcliptic(col(m, 2), obliquityArcsec));
  // Columns: images of local +x (body x), local +y (body z) and local +z (minus body y).
  return [
    [X[0], Z[0], -Y[0]],
    [X[1], Z[1], -Y[1]],
    [X[2], Z[2], -Y[2]],
  ];
}

/**
 * Planetocentric longitude (east, degrees 0-360) and latitude of the point below a direction `dir`
 * given in ICRF coordinates, on a body with angles `r` (from rotationAngles).
 */
export function subPointIcrf(r, dir) {
  const m = bodyToIcrfMatrix(r.ra, r.dec, r.w);
  const n = Math.sqrt(dir[0] * dir[0] + dir[1] * dir[1] + dir[2] * dir[2]);
  const b = [0, 1, 2].map((j) => (m[0][j] * dir[0] + m[1][j] * dir[1] + m[2][j] * dir[2]) / n);
  const lon = Math.atan2(b[1], b[0]) / DEG;
  return { lon: (lon + 360) % 360, lat: Math.asin(b[2]) / DEG };
}
