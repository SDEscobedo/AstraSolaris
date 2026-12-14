// Checks the orbital-element geometry of the Gallery page Orbital Elements (issue #112) against
// cases worked by hand from the definitions in the JPL SSD glossary.
import assert from 'node:assert/strict';
import { positionAt, radiusAt, nodeDirection, orbitNormal, elementArc, trueFromMean, meanFromTrue, orbitPoints } from '../src/orbit-geometry.mjs';

let failures = 0;
function check(name, fn) {
  try { fn(); console.log(`  ok   ${name}`); }
  catch (error) { failures++; console.error(`  FAIL ${name}\n       ${error.message}`); }
}
const near = (a, b, tol = 1e-12) => {
  assert.equal(a.length, b.length);
  a.forEach((v, k) => assert.ok(Math.abs(v - b[k]) < tol, `${JSON.stringify(a)} vs ${JSON.stringify(b)}`));
};

console.log('Orbital element geometry (Gallery)');

check('all angles zero: periapsis on the reference direction at a(1 − e)', () => {
  near(positionAt({ a: 2, e: 0.5, i: 0, Omega: 0, omega: 0, nu: 0 }), [1, 0, 0]);
  near(positionAt({ a: 2, e: 0.5, i: 0, Omega: 0, omega: 0, nu: 180 }), [-3, 0, 0]);
  // ν = 90°: r = a(1 − e²) = 1.5, 90° ahead in the reference plane.
  near(positionAt({ a: 2, e: 0.5, i: 0, Omega: 0, omega: 0, nu: 90 }), [0, 1.5, 0]);
});

check('Ω turns the ascending node in the reference plane from the reference direction', () => {
  near(nodeDirection({ Omega: 90 }), [0, 1, 0]);
  // Body at the ascending node (ω = ν = 0), circular orbit of radius 1.
  near(positionAt({ a: 1, e: 0, i: 40, Omega: 90, omega: 0, nu: 0 }), [0, 1, 0]);
});

check('i tilts the orbit about the line of nodes; 90° ahead of the node the body is at height sin i', () => {
  near(positionAt({ a: 1, e: 0, i: 90, Omega: 0, omega: 90, nu: 0 }), [0, 0, 1]);
  const i = 30, p = positionAt({ a: 1, e: 0, i, Omega: 0, omega: 0, nu: 90 });
  near(p, [0, Math.cos(i * Math.PI / 180), Math.sin(i * Math.PI / 180)]);
  // Prograde orbit: the normal points to +z; i > 90° is retrograde.
  assert.ok(orbitNormal({ i: 10, Omega: 0 })[2] > 0);
  assert.ok(orbitNormal({ i: 170, Omega: 0 })[2] < 0);
});

check('ω moves periapsis along the orbit plane from the ascending node', () => {
  // Ω = 90°, i = 90°: the orbit plane is y–z; ω = 90° puts periapsis at +z.
  near(positionAt({ a: 1, e: 0.2, i: 90, Omega: 90, omega: 90, nu: 0 }), [0, 0, 0.8], 1e-12);
});

check('every orbit point is at the distance given by the conic equation', () => {
  const el = { a: 3, e: 0.7, i: 63.4, Omega: 120, omega: 270, nu: 0 };
  orbitPoints(el, 36).forEach((p, k) => {
    assert.ok(Math.abs(Math.hypot(p[0], p[1], p[2]) - radiusAt(el, k * 10)) < 1e-12);
  });
});

check('each angle arc ends where its definition says', () => {
  const el = { a: 1, e: 0, i: 50, Omega: 70, omega: 30, nu: 45 };
  const end = (arc) => arc[arc.length - 1];
  near(end(elementArc(el, 'Omega', 1, 20)), nodeDirection(el));
  near(end(elementArc(el, 'omega', 1, 20)), positionAt(el, 0));
  near(end(elementArc(el, 'nu', 1, 20)), positionAt(el));
  // The inclination arc ends in the orbit plane, perpendicular to the node line.
  const iEnd = end(elementArc(el, 'i', 1, 20));
  near(iEnd, positionAt(el, 90 - el.omega));
  assert.equal(elementArc(el, 'a', 1, 20), null);
});

check('Kepler: mean and true anomaly convert both ways and agree at the apsides', () => {
  for (const e of [0, 0.1, 0.5, 0.9, 0.97]) {
    assert.ok(Math.abs(trueFromMean(0, e)) < 1e-9);
    assert.ok(Math.abs(trueFromMean(180, e) - 180) < 1e-9);
    for (const nu of [10, 95, 200, 333]) assert.ok(Math.abs(trueFromMean(meanFromTrue(nu, e), e) - nu) < 1e-8, `e=${e} nu=${nu}`);
  }
  // Hand-checked: e = 0.5, E = 90° gives M = 90° − 0.5 rad = 61.3521°, ν = 2 atan(√3) = 120°.
  assert.ok(Math.abs(trueFromMean(90 - 0.5 * 180 / Math.PI, 0.5) - 120) < 1e-9);
});

if (failures) { console.error(`\n${failures} orbit geometry check(s) failed`); process.exit(1); }
console.log('\nOrbit geometry checks passed');
