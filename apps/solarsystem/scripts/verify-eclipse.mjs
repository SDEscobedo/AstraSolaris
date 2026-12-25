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
  EARTH_SHADOW_RADIUS_KM, UMBRA_MAGNITUDES, umbraMagnitudes, umbraShown, eclipseExposure, moonShade,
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
    'vec3 eclTint = eclColor( eclLight );', 'reflectedLight.directDiffuse *= eclTint;',
    'vec3 shown = pow( vec3( 10.0 ), - 0.2 * ( lost - ',
    'shown = mix( vec3( 1.0 ), shown / over, 1.0 / ( over * over ) );',
    'u.eclKmPerUnit.value = AU_KM / SceneUA;',
  ]) assert.ok(src.includes(line), line);
});

// Issue #216: the light that Earth's air bends into its umbra.
const SUN_R = 695700, EARTH_R = 6371.0084, MOON_R = 1737.4; // km, src/body-radii.mjs
await check('light in the umbra follows Mallama (2022), table B-1, within 0.08 magnitudes', async () => {
  const table = await readJson(join(ROOT, 'test', 'fixtures', 'umbra-brightness.json'));
  // The table's geometry: the penumbra, 2 Rsun d / au wide, is as wide as the Moon.
  const width = 2 * MOON_R, ratio = width / (2 * SUN_R), umbra = EARTH_R - (SUN_R - EARTH_R) * ratio, edge = width / (width + umbra);
  let worst = 0, n = 0;
  for (const [position, blue, green, red] of table.rows) {
    if (position < edge) continue;
    umbraMagnitudes((1 - position) / (1 - edge)).forEach((m, i) => { worst = Math.max(worst, Math.abs(m - [red, green, blue][i])); });
    n++;
  }
  assert.equal(n, 29);
  assert.ok(worst < 0.08, `${worst}`);
  assert.ok(UMBRA_MAGNITUDES.every((c) => c.length === 5));
});

await check('colors shown agree with NASA’s photographs of 2025-03-14', () => {
  // Medians along the shadow's gradient, linear light over that of the full Moon (0.68) in the same
  // series: GRC-2025-C-01611 (06:29:54 UTC), -01612 (07:06:49) and -01613 (07:20:07). x in umbral radii.
  const photo = [
    [0.28, 0.150, 0.013, 0.002], [0.41, 0.171, 0.024, 0.003], [0.53, 0.205, 0.045, 0.010], [0.68, 0.258, 0.098, 0.047], [0.80, 0.434, 0.262, 0.202], [0.93, 0.815, 0.807, 0.839],
    [0.17, 0.165, 0.020, 0.006], [0.31, 0.242, 0.042, 0.009], [0.42, 0.309, 0.068, 0.015], [0.58, 0.361, 0.130, 0.047], [0.69, 0.509, 0.262, 0.136], [0.83, 0.687, 0.578, 0.497],
    [0.22, 0.242, 0.032, 0.006], [0.36, 0.371, 0.072, 0.011], [0.47, 0.503, 0.133, 0.022], [0.63, 0.509, 0.223, 0.082], [0.74, 0.644, 0.429, 0.270], [0.88, 0.730, 0.708, 0.708],
  ];
  const screen = (v) => (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055); // sRGB, 0 to 1
  const errors = [0, 1, 2].map((c) => photo.map((p) => screen(umbraShown(p[0])[c]) - screen(Math.min(1, p[c + 1] / 0.68))));
  const mean = errors.map((e) => e.reduce((a, b) => a + b, 0) / e.length);
  const spread = errors.map((e) => Math.sqrt(e.reduce((a, b) => a + b * b, 0) / e.length));
  console.log(`       model minus photographs, screen values 0 to 1 (red, green, blue): mean ${mean.map((v) => v.toFixed(2)).join(', ')}; rms ${spread.map((v) => v.toFixed(2)).join(', ')}`);
  assert.ok(mean.every((v) => Math.abs(v) < 0.1) && spread.every((v) => v < 0.15), `${mean} / ${spread}`);
});

await check('the umbra appears only near totality, and nothing changes outside eclipses', () => {
  const at = (utc) => eclipseExposure(eclipseBodies(eph, eph.timeScale.fromUnixMs(Date.parse(utc)).jdTdb)), normal = { sunlit: 1, umbra: 0 };
  assert.deepEqual(at('2025-03-14T06:58:00Z'), { sunlit: 5, umbra: 1 }, 'totality');
  for (const utc of ['2025-03-14T05:59:36Z', '2025-03-14T07:54:53Z']) { // GRC-2025-C-01610 and -01614
    const e = at(utc);
    assert.ok(e.umbra < 0.01 && e.sunlit > 1 && e.sunlit < 5, `${utc}: umbra black, crescent bright, as photographed`);
  }
  const late = at('2025-03-14T06:22:00Z').umbra;
  assert.ok(late > 0.05 && late < 1, 'last minutes before totality');
  const partial = at('2028-01-12T04:13:00Z');
  assert.ok(partial.umbra === 0 && partial.sunlit < 1.05, 'small partial eclipse');
  assert.deepEqual(at('2025-04-01T00:00:00Z'), normal);
  const b = eclipseBodies(eph, eph.timeScale.fromUnixMs(Date.parse('2027-08-02T10:07:00Z')).jdTdb), id = (v) => v;
  const solar = shaderInputs(b, ECLIPSE_PAIRS[0], id), lunar = shaderInputs(b, ECLIPSE_PAIRS[1], id);
  assert.deepEqual(solar.exposure, normal); assert.equal(solar.occluderRadius, b.Moon.radius);
  assert.deepEqual(lunar.exposure, normal); assert.equal(lunar.occluderRadius, EARTH_SHADOW_RADIUS_KM); assert.equal(lunar.bodyRadius, b.Earth.radius);
});

await check('the Moon follows the lunar-Lambert law: an even disk when full, a dark terminator', () => {
  for (const mu of [1, 0.7, 0.3, 0.05]) assert.ok(Math.abs(moonShade(mu, mu, 0) - 1) < 1e-12, 'full Moon at ' + mu);
  assert.equal(moonShade(0, 0.5, 90), 0); assert.equal(moonShade(-0.2, 0.5, 90), 0);
  // ISIS normalizes at 30 degrees of phase, Sun at 30 degrees and seen from above: 2 L cos30/(1 + cos30) + (1 - L) cos30.
  const l = 1 - 0.019 * 30 + 0.000242 * 900 - 0.00000146 * 27000, c = Math.cos(Math.PI / 6);
  assert.ok(Math.abs(moonShade(c, 1, 30) - (2 * l * c / (1 + c) + (1 - l) * c)) < 1e-12);
  for (let a = 0; a <= 180; a++) assert.ok(moonShade(0.5, 0.5, a) > 0 && moonShade(0.5, 0.5, a) <= 1, 'phase ' + a);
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
  const TIME_TOL_S = 20, GAMMA_TOL = 0.0015, MAG_TOL = 0.005;
  for (const kind of ['solar', 'lunar']) {
    const rows = cat[kind].rows;
    await check(`${kind}: ${rows.length} eclipses: greatest eclipse within ${TIME_TOL_S} s after the aberration lag, gamma within ${GAMMA_TOL}, and the catalogue's type`, () => {
      let worstT = 0, worstG = 0, lagMin = Infinity, lagMax = 0;
      let worstM = 0;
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
        assert.ok(expected.includes(state.kind), `${row.date}: type ${row.type}, model ${state.kind}`);
        if (kind === 'lunar') {
          // Magnitudes: the part of the Moon's diameter inside each shadow at greatest eclipse. They
          // test the size of the enlarged shadow (issue #216).
          const [penumbral, umbral] = row.line.split(/\s+/).slice(11, 13).map(Number), b = eclipseBodies(eph, g.jd);
          const ax = v3.sub(b.Earth.r, b.Sun.r), D = len(ax), along = v3.dot(v3.sub(b.Moon.r, b.Earth.r), unit(ax));
          const at = (sign) => (EARTH_SHADOW_RADIUS_KM + sign * (b.Sun.radius + sign * EARTH_SHADOW_RADIUS_KM) * along / D + b.Moon.radius - g.d) / (2 * b.Moon.radius);
          for (const [mine, theirs] of [[at(1), penumbral], [at(-1), umbral]]) {
            worstM = Math.max(worstM, Math.abs(mine - theirs));
            assert.ok(Math.abs(mine - theirs) <= MAG_TOL, `${row.date}: magnitude ${mine.toFixed(4)}, catalogue ${theirs}`);
          }
        }
      }
      console.log(`       largest time difference ${worstT.toFixed(1)} s (aberration lag ${lagMin.toFixed(0)} to ${lagMax.toFixed(0)} s), largest gamma difference ${worstG.toFixed(5)}`);
      if (kind === 'lunar') console.log(`       largest difference of the umbral and penumbral magnitudes ${worstM.toFixed(4)}`);
    });
  }
}

if (failures) { console.error(`${failures} eclipse check(s) failed`); process.exit(1); }
