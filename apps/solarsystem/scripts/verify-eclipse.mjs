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

// Issue #176. NASA's eclipse catalogues for 2001-2030 (test/fixtures/eclipse-catalogue.json, written
// by scripts/fetch-eclipse-catalogue.mjs; "Eclipse Predictions by Fred Espenak (NASA's GSFC)").
// For each eclipse the model's greatest eclipse is the instant when the shadow axis passes closest
// to Earth's center (solar: the line from the Sun through the Moon; lunar: the Moon's center from
// the line from the Sun through Earth), and gamma is that distance in Earth equatorial radii.
// The catalogue uses apparent positions; the model's are geometric. Seen from Earth the Sun is
// displaced by aberration, Earth's speed over the speed of light, so the catalogue's greatest
// eclipse comes earlier by that angle over the Moon's angular speed relative to the Sun's
// direction (about 40 s). The check computes that lag from the model's own Earth velocity and
// Moon motion and compares the rest.
console.log('\nNASA eclipse catalogue, 2001-2030 (issue #176)');
{
  const cat = await readJson(join(ROOT, 'test/fixtures/eclipse-catalogue.json'));
  const earthText = await readFile(join(ROOT, 'test/fixtures/trajectory/closest-approach/physical-399.txt'), 'utf8');
  const R_EQ = Number(/Equ\. radius, km\s*=\s*([\d.]+)/.exec(earthText)[1]); // 6378.137 km, Horizons
  const C_KM_S = 299792.458; // speed of light, exact by the SI definition of the metre
  const MONTHS = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };
  const tdJd = (row) => {
    const [y, mo, d] = row.date.split(' '), [h, mi, se] = row.greatestTd.split(':').map(Number);
    return Date.UTC(Number(y), MONTHS[mo], Number(d), h, mi, se) / 86400000 + 2440587.5; // TD, taken as TDB (they differ by under 2 ms)
  };
  const v3 = { sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2] };
  const len = (a) => Math.sqrt(v3.dot(a, a));
  const unit = (a) => { const n = len(a); return [a[0] / n, a[1] / n, a[2] / n]; };
  // Distance (km) of `point` from the line through `from` and `through`.
  const offAxis = (point, from, through) => {
    const ax = unit(v3.sub(through, from)), w = v3.sub(point, through), t = v3.dot(w, ax);
    return len(v3.sub(w, [ax[0] * t, ax[1] * t, ax[2] * t]));
  };
  const axisDistance = (kind, jd) => {
    const b = eclipseBodies(eph, jd);
    return kind === 'solar' ? offAxis(b.Earth.r, b.Sun.r, b.Moon.r) : offAxis(b.Moon.r, b.Sun.r, b.Earth.r);
  };
  const greatest = (kind, jd0) => {
    let best = { d: Infinity, jd: jd0 };
    for (let k = -120; k <= 120; k++) { const jd = jd0 + k / 1440, d = axisDistance(kind, jd); if (d < best.d) best = { d, jd }; }
    const c = best.jd;
    for (let k = -60; k <= 60; k++) { const jd = c + k / 86400, d = axisDistance(kind, jd); if (d < best.d) best = { d, jd }; }
    return best;
  };
  // Seconds by which aberration of the Sun makes the catalogue's greatest eclipse earlier.
  const aberrationLag = (kind, jd) => {
    const h = 1 / 1440, b0 = eclipseBodies(eph, jd - h), b1 = eclipseBodies(eph, jd + h);
    const vEarth = len(v3.sub(b1.Earth.r, b0.Earth.r)) / (2 * h * 86400);
    const dirs = (b) => [unit(v3.sub(b.Sun.r, b.Earth.r)), unit(v3.sub(b.Moon.r, b.Earth.r))];
    const [s0, m0] = dirs(b0), [s1, m1] = dirs(b1);
    const ds = v3.sub(s1, s0), dm = v3.sub(m1, m0);
    const rel = len(kind === 'solar' ? v3.sub(dm, ds) : [dm[0] + ds[0], dm[1] + ds[1], dm[2] + ds[2]]) / (2 * h * 86400);
    return (vEarth / C_KM_S) / rel;
  };
  // Shadow kinds that match the catalogue's type (first letter). H (hybrid) is total along part of
  // its path and annular along the rest.
  const MATCH = { solar: { T: ['umbra'], A: ['antumbra'], H: ['umbra', 'antumbra'], P: ['penumbra'] }, lunar: { T: ['umbra'], P: ['umbra'], N: ['penumbra'] } };
  // Lunar eclipses where the catalogue's enlarged shadow (Danjon's method) reaches the Moon and the
  // model's geometric shadow does not: an umbral magnitude of 0.0148 (2013 Apr 25) and penumbral
  // magnitudes of 0.0157 and 0.0014 (2013 May 25, 2027 Jul 18), as printed in the catalogue rows.
  const ENLARGED_SHADOW = { '2013 Apr 25': 'penumbra', '2013 May 25': 'none', '2027 Jul 18': 'none' };
  const TIME_TOL_S = 20, GAMMA_TOL = 0.0015;
  for (const kind of ['solar', 'lunar']) {
    const rows = cat[kind].rows;
    await check(`${kind}: ${rows.length} eclipses: greatest eclipse within ${TIME_TOL_S} s after the aberration lag, gamma within ${GAMMA_TOL}, and the catalogue's type`, () => {
      let worstT = 0, worstG = 0, lagMin = Infinity, lagMax = 0;
      const typeNotes = [];
      for (const row of rows) {
        const jd = tdJd(row), g = greatest(kind, jd);
        const lag = aberrationLag(kind, g.jd);
        lagMin = Math.min(lagMin, lag); lagMax = Math.max(lagMax, lag);
        const dt = (g.jd - jd) * 86400 - lag, dg = g.d / R_EQ - Math.abs(row.gamma);
        worstT = Math.max(worstT, Math.abs(dt)); worstG = Math.max(worstG, Math.abs(dg));
        assert.ok(Math.abs(dt) <= TIME_TOL_S, `${row.date}: greatest eclipse ${dt.toFixed(1)} s from the catalogue after a ${lag.toFixed(1)} s aberration lag`);
        assert.ok(Math.abs(dg) <= GAMMA_TOL, `${row.date}: gamma ${(g.d / R_EQ).toFixed(4)}, catalogue ${row.gamma}`);
        const state = eclipseState(eph, g.jd).find((x) => x.pair.kind === kind);
        const expected = MATCH[kind][row.type[0]];
        assert.ok(expected, `${row.date}: unknown type ${row.type}`);
        if (kind === 'lunar' && ENLARGED_SHADOW[row.date] !== undefined) {
          assert.equal(state.kind, ENLARGED_SHADOW[row.date], `${row.date}: ${state.kind}`);
          typeNotes.push(`${row.date} ${row.type}: ${state.kind}`);
        } else {
          assert.ok(expected.includes(state.kind), `${row.date}: type ${row.type}, model ${state.kind}`);
        }
      }
      console.log(`       largest time difference ${worstT.toFixed(1)} s (aberration lag ${lagMin.toFixed(0)} to ${lagMax.toFixed(0)} s), largest gamma difference ${worstG.toFixed(5)}`);
      if (typeNotes.length) console.log(`       enlarged-shadow cases (catalogue type: model): ${typeNotes.join('; ')}`);
    });
  }
}

if (failures) { console.error(`${failures} eclipse check(s) failed`); process.exit(1); }
