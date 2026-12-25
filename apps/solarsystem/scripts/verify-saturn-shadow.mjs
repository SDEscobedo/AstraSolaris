// Checks Saturn's ring shadows (issue #192): the shadow geometry on hand-made cases, the model's Sun
// elevation above Saturn's ring plane against JPL Horizons (sub-solar latitude on Saturn,
// test/fixtures/saturn-rings-reference.json, written by scripts/fetch-saturn-rings.mjs), the two
// ring-plane crossings of 2009 and 2025, the measured optical-depth table the rings' shadow on Saturn
// uses (Voyager 2 PPS, test/fixtures/saturn-rings/ps1p01-km050.csv), and that the shaders use the same
// formulas.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEphemerides, toScene } from '../src/ephemeris.mjs';
import { heliocentricState } from '../src/illumination.mjs';
import { meshRotation } from '../src/orientation.mjs';
import { sunCover } from '../src/eclipse.mjs';
import { GIANT_RADII, SATURN_AXES } from '../src/body-radii.mjs';
import {
  SATURN_RADIUS_KM, SATURN_EQUATOR_KM, SATURN_POLE_KM, SATURN_STRETCH, SUN_RADIUS_KM, RING_OUTER_SATURN_RADII, RING_OUTER_KM,
  sunlightOnRing, ringCrossingRadius, sunlightThroughRings, sunElevationDeg, ringOpticalDepth, ringBrightness, edgeLight, RING_TAU_MAX,
  ringOpticalDepthAt, RING_TAU_INNER_KM, RING_TAU_OUTER_KM, ringShadowPenumbraKm, RING_SHADOW_TAPS,
  SATURN_GEOMETRIC_ALBEDO, lambertPhase, saturnshineFlux, saturnshineIncidence, saturnshineBrightness, planetocentricLatitudeDeg, describeSaturnRings,
} from '../src/saturn-shadow.mjs';
import { RING_TAU, RING_TAU_START_KM, RING_TAU_STEP_KM } from '../src/saturn-ring-opacity.mjs';
import { buildModule, parseProfile, FIXTURE } from './build-saturn-ring-opacity.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const readJson = async (p) => JSON.parse(await readFile(join(ROOT, p), 'utf8'));
let failures = 0;
async function check(name, fn) {
  try { await fn(); console.log(`  ok   ${name}`); }
  catch (error) { failures++; console.error(`  FAIL ${name}\n       ${error.message}`); }
}
const close = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} vs ${b} (tolerance ${tol})`);
const AU_KM = 149597870.7;

console.log("Saturn's ring shadows (issue #192)");

await check('drawn Saturn: Horizons equatorial and polar radii, the volume of the mean radius, short axis on the pole', async () => {
  const phys = await readFile(join(ROOT, SATURN_AXES.fixture), 'utf8');
  for (const line of SATURN_AXES.printed) assert.ok(phys.includes(line), 'not in the Horizons response: ' + line);
  assert.equal(SATURN_EQUATOR_KM, 60268); assert.equal(SATURN_POLE_KM, 54364);
  close(SATURN_STRETCH, 60268 / 54364, 1e-15, 'stretch');
  close(Math.cbrt(SATURN_EQUATOR_KM ** 2 * SATURN_POLE_KM), SATURN_RADIUS_KM, 1, 'equal-volume radius');
  const src = await readFile(join(ROOT, 'src', 'model_constructor.js'), 'utf8');
  assert.ok(src.includes('geometryPlanet.scale(SATURN_EQUATOR_KM / SATURN_RADIUS_KM, SATURN_POLE_KM / SATURN_RADIUS_KM, SATURN_EQUATOR_KM / SATURN_RADIUS_KM);'), 'mesh');
});

/** Fraction of the Sun's disk seen from p, by tracing rays to points of the disk past a spheroid of pole +z. */
function tracedSunlight(p, sun, a, c) {
  const d = Math.hypot(sun[0] - p[0], sun[1] - p[1], sun[2] - p[2]);
  const u = sun.map((v, i) => (v - p[i]) / d);
  const e = Math.hypot(u[0], u[1]), e1 = [-u[1] / e, u[0] / e, 0];
  const e2 = [u[1] * e1[2] - u[2] * e1[1], u[2] * e1[0] - u[0] * e1[2], u[0] * e1[1] - u[1] * e1[0]];
  let seen = 0, n = 0;
  for (let i = -40; i <= 40; i++) for (let j = -40; j <= 40; j++) {
    if (i * i + j * j > 1600) continue;
    n++;
    const v = [0, 1, 2].map((k) => sun[k] + SUN_RADIUS_KM * (i * e1[k] + j * e2[k]) / 40 - p[k]);
    const A = (v[0] ** 2 + v[1] ** 2) / a ** 2 + v[2] ** 2 / c ** 2;
    const B = (p[0] * v[0] + p[1] * v[1]) / a ** 2 + p[2] * v[2] / c ** 2;
    const C = (p[0] ** 2 + p[1] ** 2) / a ** 2 + p[2] ** 2 / c ** 2 - 1;
    if (B * B - A * C <= 0 || B >= 0) seen++;
  }
  return seen / n;
}

await check('the flattened Saturn\'s shadow on the rings agrees with rays traced past the spheroid', () => {
  const pole = [0, 0, 1], D = 9.5 * AU_KM;
  let partial = 0, worst = 0;
  for (const deg of [2, 10, 26.7]) {
    const b = deg * Math.PI / 180, s = [D * Math.cos(b), 0, D * Math.sin(b)];
    for (const r of [80000, 110000, 136000]) {
      // Find the shadow's edge going round the ring, then sample across it.
      let lo = Math.PI / 2, hi = Math.PI;
      const at = (t) => [r * Math.cos(t), r * Math.sin(t), 0];
      if (sunlightOnRing(at(hi), s, pole) > 0) continue;   // the shadow ends inside this radius
      for (let i = 0; i < 50; i++) { const m = (lo + hi) / 2; if (sunlightOnRing(at(m), s, pole) > 0.5) lo = m; else hi = m; }
      for (let k = -4; k <= 4; k++) {
        const p = at(lo + k * 30 / r), f = sunlightOnRing(p, s, pole), t = tracedSunlight(p, s, SATURN_EQUATOR_KM, SATURN_POLE_KM);
        worst = Math.max(worst, Math.abs(f - t));
        if (t > 0 && t < 1) partial++;
      }
    }
  }
  console.log(`       ${partial} points in the penumbra, largest difference ${(100 * worst).toFixed(1)} % of the sunlight`);
  assert.ok(partial >= 15, partial + ' points in the penumbra');
  assert.ok(worst < 0.05, 'difference ' + worst);
  // With equal radii it is the sphere's formula.
  const R = SATURN_RADIUS_KM, s = [D * Math.cos(0.2), 0, D * Math.sin(0.2)];
  for (let y = R - 300; y <= R + 300; y += 50) {
    const p = [-90000, y, 0];
    close(sunlightOnRing(p, s, pole, { equator: R, polar: R }), 1 - sunCover(p, s, SUN_RADIUS_KM, [0, 0, 0], R).fraction, 1e-12, 'sphere');
  }
});

await check('the ring edge is 2.326 mean radii, as drawn, and keeps its size in km', async () => {
  assert.equal(SATURN_RADIUS_KM, GIANT_RADII.Saturn.km);
  assert.equal(SATURN_RADIUS_KM, 58232);
  assert.equal(SUN_RADIUS_KM, 695700);
  close(RING_OUTER_KM, 2.326 * 58232, 1e-6, 'ring outer km');
  const src = await readFile(join(ROOT, 'src', 'model_constructor.js'), 'utf8');
  assert.ok(src.includes('CylinderBufferGeometry((RING_OUTER_SATURN_RADII * SaturnScale),(RING_OUTER_SATURN_RADII * SaturnScale)'), 'ring geometry uses RING_OUTER_SATURN_RADII');
  assert.equal(RING_OUTER_SATURN_RADII, 2.326);
});

// Sun 9.5 au away along +x, tilted 20 degrees above the ring plane (normal +z).
const D = 9.5 * AU_KM, B = 20 * Math.PI / 180;
const sun = [D * Math.cos(B), 0, D * Math.sin(B)];
const pole = [0, 0, 1];

await check("Saturn's shadow on the rings: none on the day side, full behind Saturn, a penumbra of the Sun's width at its edge", () => {
  const r = 100000;
  assert.equal(sunlightOnRing([r, 0, 0], sun, pole), 1, 'sunward ring point');
  assert.equal(sunlightOnRing([0, r, 0], sun, pole), 1, 'side point outside the shadow');
  assert.equal(sunlightOnRing([-r, 0, 0], sun, pole), 0, 'ring point behind Saturn');
  // Across the shadow, its edge is where the line to the Sun grazes Saturn's limb, smeared by the
  // penumbra: the Sun's angular radius times the distance behind Saturn. With the Sun in the ring
  // plane and the line from the point to the Sun's center tangent to Saturn, the point is on that edge.
  const sun0 = [D, SATURN_EQUATOR_KM, 0];
  const penumbraHalf = r * SUN_RADIUS_KM / D;
  close(sunlightOnRing([-r, SATURN_EQUATOR_KM, 0], sun0, pole), 0.5, 0.02, 'light at the geometric edge');
  assert.ok(sunlightOnRing([-r, SATURN_EQUATOR_KM - 2 * penumbraHalf, 0], sun0, pole) < 0.01, 'inside: umbra');
  assert.ok(sunlightOnRing([-r, SATURN_EQUATOR_KM + 2 * penumbraHalf, 0], sun0, pole) > 0.99, 'outside: full light');
});

await check('shadow length on the rings grows as the Sun nears the ring plane', () => {
  // Along the anti-solar line in the ring plane, the shadow ends where the line to the Sun passes
  // Saturn's limb: r sin(B) = the half-height of Saturn's disk seen from the Sun.
  for (const deg of [5, 15, 26.7]) {
    const b = deg * Math.PI / 180, s = [D * Math.cos(b), 0, D * Math.sin(b)];
    const end = Math.hypot(SATURN_POLE_KM * Math.cos(b), SATURN_EQUATOR_KM * Math.sin(b)) / Math.sin(b);
    assert.ok(sunlightOnRing([-(end * 0.98), 0, 0], s, pole) < 0.01, `${deg} deg: shadowed before the end`);
    assert.ok(sunlightOnRing([-(end * 1.02), 0, 0], s, pole) > 0.99, `${deg} deg: lit after the end`);
  }
});

await check("rings' shadow on Saturn: crossing radius, lit face, and slant transparency of the rings", () => {
  // A point on Saturn's southern (unlit-face) hemisphere: the line to the Sun crosses the ring plane.
  const lat = -10 * Math.PI / 180;
  const p = [SATURN_RADIUS_KM * Math.cos(lat), 0, SATURN_RADIUS_KM * Math.sin(lat)];
  const r = ringCrossingRadius(p, sun, pole);
  const dir = [sun[0] - p[0], sun[1] - p[1], sun[2] - p[2]];
  const t = -p[2] / dir[2];
  close(r, Math.hypot(p[0] + t * dir[0], p[1] + t * dir[1]), 1e-6, 'radius');
  close(r, SATURN_RADIUS_KM * Math.cos(lat) - p[2] / Math.tan(B), 5, 'radius with the Sun at infinity');
  // Northern points lie on the lit side of the plane: no crossing toward the Sun.
  assert.equal(ringCrossingRadius([0, 0, SATURN_RADIUS_KM], sun, pole), null);
  assert.equal(ringCrossingRadius([1, 0, 0], [D, 0, 0], pole), null, 'Sun in the plane');
  // Normal transparency 0.2 = exp(-tau) in a band of radii; at incidence mu0 the sunlight passes
  // exp(-tau/mu0) = 0.2^(1/mu0).
  const opaqueBand = (rKm) => (rKm > r - 1000 && rKm < r + 1000 ? -Math.log(0.2) : 0);
  const mu0 = Math.abs(dir[2]) / Math.hypot(dir[0], dir[1], dir[2]);
  close(sunlightThroughRings(p, sun, pole, opaqueBand), Math.pow(0.2, 1 / mu0), 1e-9, 'slant transparency');
  assert.equal(sunlightThroughRings(p, sun, pole, () => 0), 1, 'no ring material');
  assert.equal(sunlightThroughRings([0, 0, SATURN_RADIUS_KM], sun, pole, () => 1), 1, 'lit face');
  close(sunlightThroughRings(p, sun, pole, () => 99), Math.exp(-RING_TAU_MAX / mu0), 1e-12, 'opaque rings are capped at RING_TAU_MAX');
  // A crossing beyond the measured rings passes no ring material.
  const grazing = [SATURN_RADIUS_KM, 0, -1];
  const sunLow = [D, 0, D * Math.tan(1e-6)];
  assert.ok(ringCrossingRadius(grazing, sunLow, pole) > RING_TAU_OUTER_KM);
  assert.equal(sunlightThroughRings(grazing, sunLow, pole), 1, 'beyond the ring edge');
});

await check("rings' shadow edge on Saturn: soft over the Sun's disk projected on the rings, or one pixel when wider", () => {
  const pole = [0, 0, 1];
  const D = 1.4e9;
  const B = 10 * Math.PI / 180;            // Sun 10 deg above the ring plane, toward +x
  const sun = [D * Math.cos(B), 0, D * Math.sin(B)];
  const lat = -20 * Math.PI / 180;
  // On the sub-solar meridian the radial direction points toward the Sun's azimuth: half-width
  // t aSun / mu0. Across it (a point rotated 90 deg about the pole) the half-width is t aSun.
  const p = [SATURN_RADIUS_KM * Math.cos(lat), 0, SATURN_RADIUS_KM * Math.sin(lat)];
  const dir = [sun[0] - p[0], sun[1] - p[1], sun[2] - p[2]];
  const d = Math.hypot(...dir), mu0 = dir[2] / d, t = -p[2] / mu0;
  close(ringShadowPenumbraKm(p, sun, pole), t * (SUN_RADIUS_KM / d) / mu0, 1e-6, 'along the Sun azimuth');
  assert.ok(ringShadowPenumbraKm(p, sun, pole) > 20 && ringShadowPenumbraKm(p, sun, pole) < 2000, 'tens to hundreds of km');
  assert.equal(ringShadowPenumbraKm([0, 0, SATURN_RADIUS_KM], sun, pole), 0, 'lit face');
  assert.deepEqual([...RING_SHADOW_TAPS], [-0.8, -0.4, 0, 0.4, 0.8]);
  // A sharp edge of optical depth at the crossing radius: the transmission is the mean of the five
  // samples, so it goes from full shadow to full light over the filter width instead of stepping.
  const r = ringCrossingRadius(p, sun, pole);
  const w = ringShadowPenumbraKm(p, sun, pole);
  const edgeAt = (e) => (rKm) => (rKm < e ? 2 : 0);
  const dark = Math.exp(-2 / mu0);
  close(sunlightThroughRings(p, sun, pole, edgeAt(r)), (2 * dark + 3) / 5, 1e-9, 'at the edge');
  close(sunlightThroughRings(p, sun, pole, edgeAt(r - w)), 1, 1e-12, 'beyond the penumbra: lit');
  close(sunlightThroughRings(p, sun, pole, edgeAt(r + w)), dark, 1e-12, 'inside: full shadow');
  // Uniform rings are unchanged by the filter.
  close(sunlightThroughRings(p, sun, pole, () => 0.7), Math.exp(-0.7 / mu0), 1e-12, 'uniform');
  // A pixel wider than the penumbra widens the filter to half a pixel each side.
  const wide = (x) => sunlightThroughRings(p, sun, pole, edgeAt(r + x), { pixelKm: 4000 });
  close(wide(0), (2 * dark + 3) / 5, 1e-9, 'pixel filter at the edge');
  close(wide(-1000), (1 * dark + 4) / 5 , 1e-9, 'pixel filter: one sample of five in shadow at -1000 km');
  close(wide(2100), dark, 1e-12, 'pixel filter: beyond half a pixel, full shadow');
});

await check('measured optical depth (Voyager 2 PPS): the table is built from the fixture, and its rings match the NASA fact sheet', async () => {
  // src/saturn-ring-opacity.mjs is exactly the script's output for the stored fixture.
  assert.equal(await readFile(join(ROOT, 'src', 'saturn-ring-opacity.mjs'), 'utf8'), await buildModule(), 'run scripts/build-saturn-ring-opacity.mjs');
  // The fixture holds the PDS rows verbatim: count and checksum stated in its header.
  const rows = parseProfile(await readFile(FIXTURE, 'utf8'));
  assert.equal(rows.length, 1301);
  assert.equal(rows.reduce((s, [, tau]) => s + Math.round(tau * 10000), 0), 16916792);
  rows.forEach(([radius], i) => assert.equal(radius, 73000 + 50 * i));
  assert.equal(RING_TAU.length, 256);
  assert.equal(RING_TAU_START_KM, 74000);
  assert.equal(RING_TAU_STEP_KM, 250);
  assert.equal(RING_TAU_INNER_KM, 74000);
  assert.equal(RING_TAU_OUTER_KM, 138000);
  // NASA Saturnian Rings Fact Sheet (nssdc.gsfc.nasa.gov/planetary/factsheet/satringfact.html, read
  // 2026-12-24): C ring 74 658-91 975 km, optical depth 0.05-0.35; B ring 91 975-117 507 km, 0.4-2.5;
  // Cassini division 0-0.1; A ring 122 340-136 780 km, 0.4-1.0. Bin means (250 km) at the centres:
  const mean = (a, b) => { let s = 0, n = 0; for (let x = a; x < b; x += 50) { s += ringOpticalDepthAt(x); n++; } return s / n; };
  const c = mean(75000, 91500), bRing = mean(92500, 117000), cd = mean(118000, 120000), aRing = mean(123000, 136500);
  assert.ok(c > 0.05 && c < 0.35, 'C ring ' + c);
  assert.ok(bRing > 0.4 && bRing < RING_TAU_MAX, 'B ring ' + bRing);
  assert.ok(cd < 0.1, 'Cassini division ' + cd);
  assert.ok(aRing > 0.4 && aRing < 1, 'A ring ' + aRing);
  // Edges: the optical depth crosses 0.4 within one bin of the fact sheet's B ring inner edge and A
  // ring outer edge, and is about 0 beyond the A ring.
  const crossing = (from, to, step) => { for (let x = from; step > 0 ? x < to : x > to; x += step) if (ringOpticalDepthAt(x) >= 0.4) return x; return NaN; };
  close(crossing(90000, 95000, 10), 91975, 300, 'B ring inner edge');
  close(crossing(138000, 130000, -10), 136780, 300, 'A ring outer edge');
  assert.ok(ringOpticalDepthAt(137700) < 0.02 && ringOpticalDepthAt(73000) === 0, 'empty beyond the rings');
  // Interpolation runs between bin centres, as the shader's linearly filtered texture does.
  close(ringOpticalDepthAt(74000 + 250 * 100.5), RING_TAU[100], 1e-12, 'bin centre');
  close(ringOpticalDepthAt(74000 + 250 * 101), (RING_TAU[100] + RING_TAU[101]) / 2, 1e-12, 'between centres');
});

await check('ring optical depth from the image opacity, capped for opaque pixels', () => {
  close(ringOpticalDepth(0), 0, 1e-15, 'transparent');
  close(ringOpticalDepth(1 - Math.exp(-1.3)), 1.3, 1e-12, 'tau');
  assert.equal(ringOpticalDepth(1), RING_TAU_MAX);
  assert.equal(RING_TAU_MAX, 5);
});

await check('ring brightness: image as drawn at mu = mu0 = 0.5, dark at equinox, thick parts dark and thin parts lit from the unlit side', () => {
  for (const tau of [0.05, 0.5, 2]) close(ringBrightness(0.5, 0.5, true, tau), 1, 1e-12, 'reference geometry, tau ' + tau);
  assert.equal(ringBrightness(0.5, 0, true, 1), 0, 'Sun in the ring plane');
  assert.ok(ringBrightness(0.5, 0.01, true, 1) < 0.05, 'Sun 0.6 deg above the plane');
  // Lit face dims as the Sun gets lower.
  assert.ok(ringBrightness(0.5, 0.17, true, 1) < ringBrightness(0.5, 0.45, true, 1));
  // Unlit face: an opaque B-ring-like part is much darker than a thin C-ring-like part.
  const thick = ringBrightness(0.5, 0.45, false, 3), thin = ringBrightness(0.5, 0.45, false, 0.1);
  assert.ok(thick < 0.15, 'thick unlit ' + thick);
  assert.ok(thin > 3 * thick, 'thin unlit ' + thin);
  assert.ok(ringBrightness(0.5, 0.45, false, 1) < ringBrightness(0.5, 0.45, true, 1), 'unlit dimmer than lit');
  // Equal angles on opposite sides: the limit tau/mu exp(-tau/mu).
  close(ringBrightness(0.4, 0.4, false, 0.3), 0.3 / 0.4 * Math.exp(-0.3 / 0.4) / (0.5 * (1 - Math.exp(-1.2))), 1e-12, 'limit');
  close(ringBrightness(0.4, 0.40001, false, 0.3), ringBrightness(0.4, 0.4, false, 0.3), 1e-4, 'continuous at mu = mu0');
  assert.ok(ringBrightness(0.0001, 0.5, true, 0.01) <= 1.5, 'capped at grazing views');
});

await check("Saturnshine: albedo from Horizons, Lambert phase, inverse square, dark from the night side, visible at equinox", async () => {
  const phys = await readFile(join(ROOT, 'test', 'fixtures', 'trajectory', 'closest-approach', 'physical-699.txt'), 'utf8');
  assert.equal(Number(phys.match(/Geometric Albedo\s*=\s*([\d.]+)/)[1]), SATURN_GEOMETRIC_ALBEDO, 'albedo in the Horizons response');
  close(lambertPhase(0), 1, 1e-15, 'full'); close(lambertPhase(Math.PI), 0, 1e-15, 'new');
  close(lambertPhase(Math.PI / 2), 1 / Math.PI, 1e-15, 'quarter');
  const R = SATURN_RADIUS_KM, sunX = [9.5 * AU_KM, 0, 0];
  // Point between the Sun and Saturn sees the full lit disk; behind Saturn, the night side.
  close(saturnshineFlux([2 * R, 0, 0], sunX), 0.47 / 4, 1e-6, 'day side, d = 2R');
  close(saturnshineFlux([-2 * R, 0, 0], sunX), 0, 1e-12, 'night side');
  close(saturnshineFlux([0, 2 * R, 0], sunX), 0.47 / Math.PI / 4, 1e-6, 'quadrature');
  close(saturnshineIncidence([2 * R, 0, 0]), 4 * Math.asin(0.5) / (3 * Math.PI), 1e-15, 'incidence');
  // At equinox the direct term is zero, but Saturnshine keeps the day-side rings faintly lit.
  const b = saturnshineBrightness([1.5 * R, 0, 0], sunX, 0.5, 1);
  assert.ok(b > 0.05 && b < 0.3, 'equinox ring brightness from Saturnshine ' + b);
  assert.equal(ringBrightness(0.5, 0, true, 1), 0, 'direct term at equinox');
});

await check('shadow edge: exact penumbra when wider than a pixel, smooth step over one pixel when narrower', () => {
  const aSun = 5e-4;
  assert.equal(edgeLight(0.37, 1e-4, aSun, 1e-4), 0.37, 'penumbra resolved: exact value');
  const px = 4e-3;
  assert.equal(edgeLight(0, -px, aSun, px), 0);
  close(edgeLight(0.5, 0, aSun, px), 0.5, 1e-12, 'half light at the edge');
  assert.equal(edgeLight(1, px, aSun, px), 1);
  assert.ok(edgeLight(0, -px / 2, aSun, px) > 0 && edgeLight(1, px / 2, aSun, px) < 1, 'graded over the pixel');
});

await check('planetodetic to planetocentric latitude (Saturn radii from the Horizons header)', () => {
  close(planetocentricLatitudeDeg(0, 60268, 54364), 0, 1e-12, 'equator');
  close(planetocentricLatitudeDeg(90, 60268, 54364), 90, 1e-9, 'pole');
  const k = (54364 / 60268) ** 2;
  close(Math.tan(planetocentricLatitudeDeg(30, 60268, 54364) * Math.PI / 180), k * Math.tan(Math.PI / 6), 1e-12, '30 deg');
});

const eph = await loadEphemerides((f) => readJson(join('data', 'horizons', f)));
const rot = await readJson('data/orientation/iau-rotation.json');
const ref = await readJson('test/fixtures/saturn-rings-reference.json');
const radii = ref.tables.grid.header.find((l) => l.startsWith('Target radii')).match(/([\d.]+), ([\d.]+), ([\d.]+) km/);
const A = Number(radii[1]), C = Number(radii[3]);
const obliquity = eph.poles ? eph.poles.ecliptic.obliquityArcsec : undefined;

/** Sun elevation above the ring plane as the model draws it: scene positions and the body frame's +y. */
function modelElevation(jdTdb) {
  const h = heliocentricState(eph, 'Saturn', jdTdb);
  const sunFromSaturn = toScene(h.r.map((v) => -v));
  const R = meshRotation(rot.bodies.Saturn, rot.systems, jdTdb, obliquity);
  const ringNormal = [R[0][1], R[1][1], R[2][1]]; // image of the ring mesh's local +y
  return sunElevationDeg(sunFromSaturn, ringNormal);
}
const horizonsElevation = (row) => planetocentricLatitudeDeg(row.subLatDeg, A, C);

await check('Sun elevation above the ring plane matches Horizons within 0.05° from 2000 to 2031', () => {
  assert.equal(A, 60268); assert.equal(C, 54364);
  const rows = ref.tables.grid.rows;
  assert.ok(rows.length >= 90, rows.length + ' rows');
  let worst = 0;
  for (const row of rows) {
    const d = Math.abs(modelElevation(row.jdTt) - horizonsElevation(row));
    worst = Math.max(worst, d);
  }
  console.log(`       ${rows.length} dates, max difference ${worst.toFixed(4)}°`);
  assert.ok(worst <= 0.05, `max difference ${worst}°`);
});

/** First instant (JD, linear interpolation) where f changes sign in rows. */
function crossing(rows, f) {
  for (let i = 1; i < rows.length; i++) {
    const a = f(rows[i - 1]), b = f(rows[i]);
    if (a === 0) return rows[i - 1].jdTt;
    if (a * b < 0) return rows[i - 1].jdTt + (rows[i].jdTt - rows[i - 1].jdTt) * a / (a - b);
  }
  return null;
}

await check('the Sun crosses the ring plane (shadow on the rings shrinks to a line) within a day of Horizons, 2009 and 2025', () => {
  for (const name of ['equinox2009', 'equinox2025']) {
    const rows = ref.tables[name].rows;
    const h = crossing(rows, horizonsElevation);
    const m = crossing(rows, (row) => modelElevation(row.jdTt));
    assert.ok(h !== null && m !== null, name + ': no crossing');
    const date = new Date((h - 2440587.5) * 86400000).toISOString().slice(0, 16);
    console.log(`       ${name}: Horizons ${date} TT, model ${Math.abs((m - h) * 24).toFixed(1)} h ${m >= h ? 'later' : 'earlier'}`);
    close(m, h, 1, name + ' crossing (JD)');
  }
});

await check('readout: hemisphere and value, and unavailable data', () => {
  assert.match(describeSaturnRings(12.345), /12\.35° north of the ring plane \(north face lit\)/);
  assert.match(describeSaturnRings(-3.2), /3\.20° south of the ring plane \(south face lit\)/);
  assert.match(describeSaturnRings(null), /not computed/);
});

await check('the shaders use the same formulas and work in local frames', async () => {
  const src = await readFile(join(ROOT, 'src', 'model_constructor.js'), 'utf8');
  for (const line of [
    'toSun.y *= ssStretch; toOcc.y *= ssStretch;',
    'float aOcc = asin( min( 1.0, ssEquator / dOcc ) );',
    'float sep = atan( length( cross( toSun, toOcc ) ), dot( toSun, toOcc ) );',
    'float light = 1.0 - min( 1.0, ssOverlap( aSun, aOcc, sep ) / ( PI * aSun * aSun ) );',
    'float t = - dot( p, ssPole ) / ( den < 0.0 ? - mu : mu );',
    'float pixel = fwidth( r );',
    'float w = max( t * aSun * sqrt( cs * cs / ( mu * mu ) + 1.0 - cs * cs ), 0.5 * pixel );',
    'return 0.2 * ( ssRingTransmission( r - 0.8 * w, mu ) + ssRingTransmission( r - 0.4 * w, mu ) + ssRingTransmission( r, mu )',
    'material.extensions = { derivatives: true };   // fwidth for the shadow-edge filter (WebGL1)',
    "return exp( - min( 5.0, - log( 1.0 - clamp( a, 0.0, 0.999 ) ) ) / mu );",
    'float a = texture2D( ssRingTau, vec2( u, 0.5 ) ).r;',
    'bytes[k] = Math.round(255 * (1 - Math.exp(-Math.min(RING_TAU_MAX, tau))));',
    'vSsLocal = transformed;',
    'if ( w > aSun ) light = smoothstep( - w, w, g );',
    "if ( same ) return mu0 / ( mu + mu0 ) * ( 1.0 - exp( - tau * ( 1.0 / mu + 1.0 / mu0 ) ) );",
    'return mu0 / ( mu - mu0 ) * ( exp( - tau / mu ) - exp( - tau / mu0 ) );',
    'float ref = 0.5 * ( 1.0 - exp( - 4.0 * tau ) );',
    'material.extensions = { derivatives: true };',
    'diffuseColor.rgb *= ssLight * ( ssRingBrightness( diffuseColor.a ) * ssSunlightOnRing() + ssSaturnshine( diffuseColor.a ) );',
    'float phi = ( sin( ph ) + ( PI - ph ) * cos( ph ) ) / PI;',
    'float muS = 4.0 * asin( min( 1.0, q ) ) / ( 3.0 * PI );',
    'return flux * min( 1.5, ssScatter( mu, muS, tau, true ) / ref );',
    'reflectedLight.directDiffuse *= ssRingLight;',
    'UpdateSaturnRingShadows(scene, camera);',
  ]) assert.ok(src.includes(line), 'missing in model_constructor.js: ' + line);
});

if (failures) { console.error(`${failures} Saturn ring shadow check(s) failed`); process.exit(1); }
console.log("All Saturn ring shadow checks passed");
