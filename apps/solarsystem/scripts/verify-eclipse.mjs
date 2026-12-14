// Checks the eclipse shadows (issue #117): the overlap and shadow geometry on hand-made cases, the
// model's Sun and Moon angular sizes and separation against JPL Horizons at six new and full moons
// (test/fixtures/eclipse-reference.json, written by scripts/fetch-eclipse.mjs), the shadow the model
// finds at those instants, and that the shader uses the same formulas.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEphemerides } from '../src/ephemeris.mjs';
import {
  circleOverlapArea, sunCover, deepestShadowPoint, shadowKind, eclipseBodies, eclipseState, describeEclipse, shaderInputs, ECLIPSE_PAIRS,
} from '../src/eclipse.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const readJson = async (p) => JSON.parse(await readFile(p, 'utf8'));
let failures = 0;
async function check(name, fn) {
  try { await fn(); console.log(`  ok   ${name}`); }
  catch (error) { failures++; console.error(`  FAIL ${name}\n       ${error.message}`); }
}
const close = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} vs ${b} (tolerance ${tol})`);
const ARCSEC = Math.PI / 180 / 3600;

console.log('Eclipse shadows');

await check('circle overlap: apart, one inside the other, and two equal circles one radius apart', () => {
  assert.equal(circleOverlapArea(1, 1, 2.5), 0);
  close(circleOverlapArea(1, 0.3, 0.5), Math.PI * 0.09, 1e-15, 'inside');
  // Two unit circles at distance 1: 2 acos(1/2) - (1/2) sqrt(3).
  close(circleOverlapArea(1, 1, 1), 2 * Math.acos(0.5) - Math.sqrt(3) / 2, 1e-12, 'lens');
  close(circleOverlapArea(2, 1, 1e-9), Math.PI, 1e-12, 'concentric');
});

await check('sun cover: centered larger occluder is total, smaller is annular, offset is partial, behind is none', () => {
  const sun = [1e8, 0, 0], sunR = 1e6, point = [0, 0, 0];
  const total = sunCover(point, sun, sunR, [1e5, 0, 0], 1.1e3);
  assert.equal(total.fraction, 1); assert.equal(shadowKind(total), 'umbra');
  const annular = sunCover(point, sun, sunR, [1e5, 0, 0], 0.9e3);
  close(annular.fraction, 0.81, 1e-3, 'annular fraction'); assert.equal(shadowKind(annular), 'antumbra');
  const partial = sunCover(point, sun, sunR, [1e5, 1.5e3, 0], 1e3);
  assert.ok(partial.fraction > 0 && partial.fraction < 1); assert.equal(shadowKind(partial), 'penumbra');
  assert.equal(sunCover(point, sun, sunR, [-1e5, 0, 0], 1e3).fraction, 0);
  assert.equal(shadowKind(sunCover(point, sun, sunR, [1e5, 3e3, 0], 1e3)), 'none');
});

await check('deepest shadow point: on the shadow axis when it hits the sphere, else the nearest point', () => {
  const sun = [-1e8, 0, 0];
  const hit = deepestShadowPoint([1e5, 0, 0], 10, sun, [0, 0, 0]);
  assert.deepEqual(hit.map((v) => Math.round(v * 1e6) / 1e6), [1e5 - 10, 0, 0]);
  const miss = deepestShadowPoint([1e5, 20, 0], 10, sun, [0, 0, 0]);
  close(miss[1], 10, 1e-9, 'nearest y'); close(miss[0], 1e5, 1e-9, 'nearest x');
  assert.equal(deepestShadowPoint([-1e5, 0, 0], 10, sun, [0, 0, 0]), null);
});

const eph = await loadEphemerides((f) => readJson(join(ROOT, 'data', 'horizons', f)));
const ref = await readJson(join(ROOT, 'test', 'fixtures', 'eclipse-reference.json'));
const jdTdbFromUt = (jdUt) => eph.timeScale.fromUnixMs((jdUt - 2440587.5) * 86400000).jdTdb;
const angle = (a, b) => {
  const c = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  return Math.atan2(Math.hypot(c[0], c[1], c[2]), a[0] * b[0] + a[1] * b[1] + a[2] * b[2]);
};

// Horizons values are apparent (light time, aberration of about 20.5" for the Sun); the model is
// geometric. The tolerances cover that difference and Horizons' own radii for the disks.
const SEP_TOL_ARCSEC = 40, DIAM_TOL = 0.005;
const rows = [];
await check('Sun and Moon seen from Earth’s center match Horizons at the six instants', () => {
  assert.equal(ref.events.length, 6);
  assert.ok(ref.moon.query.startsWith('https://ssd.jpl.nasa.gov/api/horizons.api?') && ref.sun.query.includes('QUANTITIES=%2713%27'));
  for (const e of ref.events) {
    const b = eclipseBodies(eph, jdTdbFromUt(e.jdUt));
    const toMoon = b.Moon.r.map((v, i) => v - b.Earth.r[i]), toSun = b.Sun.r.map((v, i) => v - b.Earth.r[i]);
    const sep = angle(toMoon, toSun) / ARCSEC;
    const horizonsSep = e.sotDeg * 3600;
    const sunDiam = 2 * Math.asin(b.Sun.radius / Math.hypot(...toSun)) / ARCSEC;
    const moonDiam = 2 * Math.asin(b.Moon.radius / Math.hypot(...toMoon)) / ARCSEC;
    close(sep, horizonsSep, SEP_TOL_ARCSEC, `${e.utRow} Moon-Sun separation (arcsec)`);
    close(sunDiam / e.sunAngDiamArcsec, 1, DIAM_TOL, `${e.utRow} Sun diameter ratio`);
    close(moonDiam / e.moonAngDiamArcsec, 1, DIAM_TOL, `${e.utRow} Moon diameter ratio`);
    rows.push(`       ${e.utRow} UT  separation ${sep.toFixed(1)}" (Horizons ${horizonsSep.toFixed(1)}")`);
  }
});
console.log(rows.join('\n'));

await check('at those instants the model puts the Moon’s shadow on Earth or Earth’s shadow on the Moon', () => {
  for (const e of ref.events) {
    const states = eclipseState(eph, jdTdbFromUt(e.jdUt));
    const s = states.find((x) => x.pair.kind === e.kind);
    assert.ok(s.kind !== 'none', `${e.utRow}: no ${e.kind} shadow`);
    assert.ok(s.cover.fraction > 0.5, `${e.utRow}: ${s.cover.fraction}`);
    const other = states.find((x) => x.pair.kind !== e.kind);
    assert.equal(other.kind, 'none', `${e.utRow}: both kinds of eclipse at once`);
    assert.match(describeEclipse(states), e.kind === 'solar' ? /Solar eclipse: the Moon’s/ : /Lunar eclipse: the Moon is in Earth’s/);
  }
  // A quarter moon a week later: no eclipse of either kind.
  const quiet = eclipseState(eph, jdTdbFromUt(ref.events[0].jdUt + 7.4));
  assert.deepEqual(quiet.map((s) => s.kind), ['none', 'none']);
});

await check('shader inputs are relative to the receiver, and the shader uses the same formulas', async () => {
  const b = eclipseBodies(eph, jdTdbFromUt(ref.events[0].jdUt));
  const id = (v) => v;
  const inp = shaderInputs(b, ECLIPSE_PAIRS[0], id);
  close(inp.occluder[0], b.Moon.r[0] - b.Earth.r[0], 1e-6, 'occluder x');
  close(inp.sun[1], -b.Earth.r[1], 1e-6, 'sun y');
  assert.equal(inp.receiverRadius, b.Earth.radius);
  const src = await readFile(join(ROOT, 'src', 'model_constructor.js'), 'utf8');
  for (const line of [
    'float k = ( - d + r1 + r2 ) * ( d + r1 - r2 ) * ( d - r1 + r2 ) * ( d + r1 + r2 );',
    'float sep = atan( length( cross( toSun, toOcc ) ), dot( toSun, toOcc ) );',
    'return 1.0 - min( 1.0, eclOverlap( aSun, aOcc, sep ) / ( PI * aSun * aSun ) );',
    'reflectedLight.directDiffuse *= eclLight;',
    'u.eclKmPerUnit.value = AU_KM / SceneUA;',
  ]) assert.ok(src.includes(line), line);
});

if (failures) { console.error(`${failures} eclipse check(s) failed`); process.exit(1); }
