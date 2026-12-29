// Issue #116. Checks of the body orientations from the IAU rotation models.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseKernel } from './pck-kernel.mjs';
import { createTimeScale, poleAt, tdbJdToUtcMs, unixMsToJd } from '../src/ephemeris.mjs';
import { rotationAngles, bodyToIcrfMatrix, icrfToEcliptic, meshRotation, subPointIcrf, earthToIcrfMatrix } from '../src/orientation.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const readJson = async (p) => JSON.parse(await readFile(join(ROOT, p), 'utf8'));
let failures = 0;
async function check(name, fn) {
  try { await fn(); console.log('  ok   ' + name); } catch (err) { failures++; console.error('  FAIL ' + name + '\n       ' + err.message); }
}
const DEG = Math.PI / 180;
const unitRaDec = (ra, dec) => [Math.cos(dec * DEG) * Math.cos(ra * DEG), Math.cos(dec * DEG) * Math.sin(ra * DEG), Math.sin(dec * DEG)];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const angleDeg = (a, b) => Math.acos(Math.max(-1, Math.min(1, dot(a, b) / Math.sqrt(dot(a, a) * dot(b, b))))) / DEG;
const toScene = (v) => [-v[0], v[2], v[1]];
const mul = (m, v) => [0, 1, 2].map((i) => m[i][0] * v[0] + m[i][1] * v[1] + m[i][2] * v[2]);

const rot = await readJson('data/orientation/iau-rotation.json');
const timeScale = createTimeScale(await readJson('data/horizons/time-scale.json'));
const kernelText = await readFile(join(ROOT, rot.kernel), 'utf8');
const kernel = parseKernel(kernelText);

console.log('IAU rotation models (issue #116)');

await check('data/orientation/iau-rotation.json holds the kernel\'s values for every body and phase angle', () => {
  assert.equal(createHash('sha256').update(kernelText).digest('hex'), rot.sha256, 'kernel fixture differs from the one the JSON was built from');
  const names = Object.keys(rot.bodies);
  assert.ok(names.length >= 50, `${names.length} bodies`);
  for (const name of names) {
    const b = rot.bodies[name], k = (s) => kernel['BODY' + b.naif + '_' + s];
    assert.deepEqual(b.poleRa, k('POLE_RA'), name + ' POLE_RA');
    assert.deepEqual(b.poleDec, k('POLE_DEC'), name + ' POLE_DEC');
    assert.deepEqual(b.pm, k('PM'), name + ' PM');
    if (b.system !== undefined) {
      assert.deepEqual(b.nutPrecRa, k('NUT_PREC_RA') || [], name + ' NUT_PREC_RA');
      assert.deepEqual(b.nutPrecDec, k('NUT_PREC_DEC') || [], name + ' NUT_PREC_DEC');
      assert.deepEqual(b.nutPrecPm, k('NUT_PREC_PM') || [], name + ' NUT_PREC_PM');
    } else {
      assert.equal(k('NUT_PREC_RA'), undefined, name + ' has phase terms in the kernel');
    }
  }
  for (const [sys, s] of Object.entries(rot.systems)) {
    assert.deepEqual(s.angles.flat(), kernel['BODY' + sys + '_NUT_PREC_ANGLES'], 'system ' + sys);
    assert.equal(s.angles[0].length, s.degree + 1, 'system ' + sys + ' degree');
  }
  console.log(`       ${names.length} bodies; Mars phase angles are quadratic (degree ${rot.systems['4'].degree})`);
});

await check('the formulas give the kernel\'s worked values: Earth at J2000.0, Jupiter, the Moon\'s quadratic W, Mars\' periodic pole terms', () => {
  const earth = rotationAngles(rot.bodies.Earth, rot.systems, 2451545.0);
  assert.ok(Math.abs(earth.ra) < 1e-12 && Math.abs(earth.dec - 90) < 1e-12 && Math.abs(earth.w - 190.147) < 1e-9, `Earth ${earth.ra} ${earth.dec} ${earth.w}`);
  // Jupiter, 2015 IAU model as printed in the kernel's comments, one Julian century after J2000.0.
  const T = 1, d = 36525, J = (a, b) => (a + b * T) * DEG;
  const jup = rotationAngles(rot.bodies.Jupiter, rot.systems, 2451545.0 + d);
  const ra = 268.056595 - 0.006499 * T + 0.000117 * Math.sin(J(99.360714, 4850.4046)) + 0.000938 * Math.sin(J(175.895369, 1191.9605))
    + 0.001432 * Math.sin(J(300.323162, 262.5475)) + 0.000030 * Math.sin(J(114.012305, 6070.2476)) + 0.002150 * Math.sin(J(49.511251, 64.3000));
  const dec = 64.495303 + 0.002413 * T + 0.000050 * Math.cos(J(99.360714, 4850.4046)) + 0.000404 * Math.cos(J(175.895369, 1191.9605))
    + 0.000617 * Math.cos(J(300.323162, 262.5475)) - 0.000013 * Math.cos(J(114.012305, 6070.2476)) + 0.000926 * Math.cos(J(49.511251, 64.3000));
  assert.ok(Math.abs(jup.ra - ra) < 1e-9 && Math.abs(jup.dec - dec) < 1e-9, `Jupiter ${jup.ra} ${jup.dec}`);
  const w = ((284.95 + 870.536 * d) % 360 + 360) % 360;
  assert.ok(Math.abs(jup.w - w) < 1e-6, `Jupiter W ${jup.w} vs ${w}`);
  const moon = rotationAngles(rot.bodies.Moon, rot.systems, 2451545.0 + 10000);
  const moonPoly = rotationAngles(Object.assign({}, rot.bodies.Moon, { pm: rot.bodies.Moon.pm.slice(0, 2) }), rot.systems, 2451545.0 + 10000);
  assert.ok(Math.abs(((moon.w - moonPoly.w + 540) % 360) - 180 - (-1.4e-12 * 1e8)) < 1e-9, 'Moon d^2 term');
  const mars = rotationAngles(rot.bodies.Mars, rot.systems, 2451545.0);
  assert.ok(Math.abs(mars.ra - 317.6809) < 1e-4 && Math.abs(mars.dec - 52.8864) < 1e-4, `Mars pole at J2000.0 ${mars.ra} ${mars.dec}`);
});

await check('sub-observer points agree with JPL Horizons (15 bodies seen from Earth, Earth seen from the Sun; 2005 and 2026)', async () => {
  const fx = await readJson('test/fixtures/orientation/horizons-subobserver.json');
  let worstLon = 0, worstLat = 0, worstName = '', earthLon = 0;
  for (const [name, f] of Object.entries(fx.bodies)) {
    const west = /West-longitude positive/.test(f.targetFrame);
    const radii = /: ([\d.]+), ([\d.]+), ([\d.]+) km/.exec(f.targetRadii);
    const a = Number(radii[1]), c = Number(radii[3]);
    // The Moon: Horizons uses the DE441 mean-Earth frame, which the IAU model approximates. Earth:
    // Horizons uses the high-precision ITRF93 frame, and the model the sidereal time and the pole of
    // date (earthToIcrfMatrix), with UTC for UT1: at most 0.9 s, 0.004 degrees.
    const tol = name === 'Earth' ? 0.004 : name === 'Moon' ? 0.01 : 0.005;
    for (const s of f.samples) {
      // Orientation at the time the light left the body; direction from the body to Earth's center.
      const jd = s.jdTdb - s.lightTimeS / 86400, r = rotationAngles(rot.bodies[name], rot.systems, jd), to = [-s.r[0], -s.r[1], -s.r[2]];
      let p = subPointIcrf(r, to);
      if (name === 'Earth') {
        const m = earthToIcrfMatrix(jd, unixMsToJd(tdbJdToUtcMs(timeScale, jd))), b = [0, 1, 2].map((j) => m[0][j] * to[0] + m[1][j] * to[1] + m[2][j] * to[2]);
        p = { lon: (Math.atan2(b[1], b[0]) / DEG + 360) % 360, lat: Math.asin(b[2] / Math.hypot(...b)) / DEG };
      }
      const lon = west ? (360 - p.lon) % 360 : p.lon;
      const dLon = ((lon - s.subLonDeg + 540) % 360) - 180;
      assert.ok(Math.abs(dLon) <= tol, `${name} ${s.date}: longitude ${lon.toFixed(4)}, Horizons ${s.subLonDeg}`);
      if (name === 'Earth') earthLon = Math.max(earthLon, Math.abs(dLon));
      else if (Math.abs(dLon) > worstLon) { worstLon = Math.abs(dLon); worstName = name; }
      // Horizons gives planetodetic latitude. For Phobos, a triaxial body, it does not follow the
      // oblate-spheroid formula below, so only its longitude is compared.
      if (name === 'Phobos') continue;
      const lat = Math.atan(Math.tan(p.lat * DEG) * (a / c) * (a / c)) / DEG;
      assert.ok(Math.abs(lat - s.subLatDeg) <= tol, `${name} ${s.date}: latitude ${lat.toFixed(4)}, Horizons ${s.subLatDeg}`);
      if (name !== 'Earth') worstLat = Math.max(worstLat, Math.abs(lat - s.subLatDeg));
    }
  }
  console.log(`       largest differences: longitude ${worstLon.toFixed(4)} deg (${worstName}), latitude ${worstLat.toFixed(4)} deg; Earth longitude ${earthLon.toFixed(4)} deg`);
});

await check('a sphere mesh shows the body: the texture\'s longitude and latitude land on the body-fixed direction', () => {
  for (const name of ['Earth', 'Mars', 'Venus', 'Jupiter', 'Moon']) {
    const jd = 2458849.5 + 123.456;
    const R = meshRotation(rot.bodies[name], rot.systems, jd);
    // Orthonormal and right-handed.
    const c = (j) => [R[0][j], R[1][j], R[2][j]];
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) assert.ok(Math.abs(dot(c(i), c(j)) - (i === j ? 1 : 0)) < 1e-12);
    const x = c(0), y = c(1), z = c(2);
    assert.ok(Math.abs(dot([x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]], z) - 1) < 1e-12, name + ' handedness');
    const ang = rotationAngles(rot.bodies[name], rot.systems, jd);
    const B = bodyToIcrfMatrix(ang.ra, ang.dec, ang.w);
    for (const [lonE, lat] of [[0, 0], [90, 0], [-120, 35], [200, -60], [10, 89]]) {
      // three.js SphereGeometry vertex for texture coordinates (u, 1 - v): u = (lon + 180)/360 for
      // an equirectangular map with east longitude increasing to the right, v from the north pole.
      const u = (lonE + 180) / 360, v = (90 - lat) / 180;
      const local = [-Math.cos(2 * Math.PI * u) * Math.sin(Math.PI * v), Math.cos(Math.PI * v), Math.sin(2 * Math.PI * u) * Math.sin(Math.PI * v)];
      const scene = mul(R, local);
      const bodyDir = [Math.cos(lat * DEG) * Math.cos(lonE * DEG), Math.cos(lat * DEG) * Math.sin(lonE * DEG), Math.sin(lat * DEG)];
      const want = toScene(icrfToEcliptic(mul(B, bodyDir)));
      assert.ok(angleDeg(scene, want) < 1e-9, `${name} lon ${lonE} lat ${lat}: ${angleDeg(scene, want)} deg`);
    }
  }
});

await check('the poles used for the moons\' orbits (#87) are the kernel\'s polynomial poles; the drawn axes add the periodic terms', async () => {
  const poles = await readJson('data/horizons/poles.json');
  const notes = [];
  for (const p of poles.parents) {
    const b = rot.bodies[p.parent];
    // Horizons' "body equator and node of date" frame, fitted from moon states in #87: the
    // kernel's polynomial pole without the periodic (nutation precession) terms.
    assert.ok(Math.abs(p.fit.ra0Deg - b.poleRa[0]) < 1e-6 && Math.abs(p.fit.dec0Deg - b.poleDec[0]) < 1e-6, p.parent + ' pole at J2000.0');
    assert.ok(Math.abs(p.fit.raRateDegPerDay * 36525 - b.poleRa[1]) < 1e-5 && Math.abs(p.fit.decRateDegPerDay * 36525 - b.poleDec[1]) < 1e-5, p.parent + ' pole rate');
    let most = 0;
    for (let jd = 2451545; jd <= 2462867; jd += 500) {
      const a = poleAt(p.fit, jd), r = rotationAngles(b, rot.systems, jd);
      most = Math.max(most, angleDeg(unitRaDec(a.ra, a.dec), unitRaDec(r.ra, r.dec)));
    }
    notes.push(`${p.parent} ${most < 0.1 ? (most * 3600).toFixed(1) + '"' : most.toFixed(2) + ' deg'}`);
  }
  console.log('       largest angle between the two poles, 2000-2031: ' + notes.join(', '));
});

if (failures) { console.error(`${failures} orientation check(s) failed`); process.exit(1); }
console.log('Orientation checks passed');
