// Geometry of the classical orbital elements for the Gallery page Orbital Elements (issue #112).
// Pure arithmetic, shared by the page (src/orbital_elements.js) and its check
// (scripts/verify-orbit-geometry.mjs).
//
// Reference frame: x toward the reference direction (for heliocentric ecliptic elements, the vernal
// equinox), z perpendicular to the reference plane, y completing a right-handed set. Angles in
// degrees, distances in the units of a. Definitions as in the JPL Solar System Dynamics glossary
// (https://ssd.jpl.nasa.gov/glossary/): inclination i, longitude of the ascending node Ω (in the
// reference plane, from the x axis to the ascending node), argument of periapsis ω (in the orbit
// plane, from the ascending node to periapsis) and true anomaly ν (in the orbit plane, from
// periapsis to the body).

const RAD = Math.PI / 180;

/** Unit vector toward the ascending node. */
export function nodeDirection(el) {
  const O = el.Omega * RAD;
  return [Math.cos(O), Math.sin(O), 0];
}

/** Unit normal of the orbit plane (direction of the orbital angular momentum). */
export function orbitNormal(el) {
  const O = el.Omega * RAD, i = el.i * RAD;
  return [Math.sin(i) * Math.sin(O), -Math.sin(i) * Math.cos(O), Math.cos(i)];
}

/**
 * Unit vector in the orbit plane at angle u from the ascending node, measured in the direction of
 * motion (the argument of latitude u = ω + ν gives the body's direction).
 */
export function orbitPlaneDirection(el, uDeg) {
  const O = el.Omega * RAD, i = el.i * RAD, u = uDeg * RAD;
  const cu = Math.cos(u), su = Math.sin(u), cO = Math.cos(O), sO = Math.sin(O), ci = Math.cos(i);
  return [cO * cu - sO * su * ci, sO * cu + cO * su * ci, su * Math.sin(i)];
}

/** Distance from the focus at true anomaly ν: r = a (1 − e²) / (1 + e cos ν). */
export function radiusAt(el, nuDeg) {
  return el.a * (1 - el.e * el.e) / (1 + el.e * Math.cos(nuDeg * RAD));
}

/** Position of the body at true anomaly ν (defaults to el.nu). */
export function positionAt(el, nuDeg) {
  const nu = nuDeg === undefined ? el.nu : nuDeg;
  const r = radiusAt(el, nu);
  const d = orbitPlaneDirection(el, el.omega + nu);
  return [r * d[0], r * d[1], r * d[2]];
}

/** Points along the whole orbit, from periapsis, n + 1 points (the last equals the first). */
export function orbitPoints(el, n) {
  const points = [];
  for (let k = 0; k <= n; k++) points.push(positionAt(el, 360 * k / n));
  return points;
}

/**
 * Arc of radius rho from direction a to direction b (both unit, b = a rotated by angle about the
 * unit axis), n + 1 points. Used to draw the angle an element measures.
 */
export function arcPoints(axis, from, angleDeg, rho, n) {
  // Rodrigues' rotation of `from` about `axis`.
  const points = [];
  for (let k = 0; k <= n; k++) {
    const t = angleDeg * RAD * k / n, c = Math.cos(t), s = Math.sin(t);
    const dot = axis[0] * from[0] + axis[1] * from[1] + axis[2] * from[2];
    const cross = [axis[1] * from[2] - axis[2] * from[1], axis[2] * from[0] - axis[0] * from[2], axis[0] * from[1] - axis[1] * from[0]];
    points.push([0, 1, 2].map(function (j) { return rho * (from[j] * c + cross[j] * s + axis[j] * dot * (1 - c)); }));
  }
  return points;
}

/** The arc that shows what an element measures, or null (for a and e, which are lengths). */
export function elementArc(el, name, rho, n) {
  const z = [0, 0, 1];
  if (name === 'Omega') return arcPoints(z, [1, 0, 0], el.Omega, rho, n);
  if (name === 'i') {
    const node = nodeDirection(el);
    const m = [-node[1], node[0], 0];               // in the reference plane, 90° ahead of the node
    return arcPoints(node, m, el.i, rho, n);
  }
  if (name === 'omega') return arcPoints(orbitNormal(el), nodeDirection(el), el.omega, rho, n);
  if (name === 'nu') return arcPoints(orbitNormal(el), orbitPlaneDirection(el, el.omega), el.nu, rho, n);
  return null;
}

/** True anomaly (degrees, 0 to 360) from mean anomaly M (degrees) by Kepler's equation M = E − e sin E. */
export function trueFromMean(MDeg, e) {
  const M = ((MDeg % 360) + 360) % 360 * RAD;
  let E = e < 0.8 ? M : Math.PI;
  for (let k = 0; k < 50; k++) {
    const dE = (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
    E -= dE;
    if (Math.abs(dE) < 1e-14) break;
  }
  const nu = 2 * Math.atan2(Math.sqrt(1 + e) * Math.sin(E / 2), Math.sqrt(1 - e) * Math.cos(E / 2));
  return ((nu / RAD) % 360 + 360) % 360;
}

/** Mean anomaly (degrees, 0 to 360) from true anomaly. */
export function meanFromTrue(nuDeg, e) {
  const nu = nuDeg * RAD;
  const E = 2 * Math.atan2(Math.sqrt(1 - e) * Math.sin(nu / 2), Math.sqrt(1 + e) * Math.cos(nu / 2));
  const M = E - e * Math.sin(E);
  return ((M / RAD) % 360 + 360) % 360;
}
