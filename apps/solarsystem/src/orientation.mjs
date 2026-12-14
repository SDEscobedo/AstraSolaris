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
  const m = bodyToIcrfMatrix(r.ra, r.dec, r.w);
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
