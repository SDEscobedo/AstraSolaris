// Checks the shadows of Saturn's moons on Saturn (issue #202): the shadow geometry on hand-made cases,
// the place of each moon's shadow on Saturn against JPL Horizons vectors
// (test/fixtures/moon-shadows-reference.json, written by scripts/fetch-moon-shadows.mjs), dates when a
// shadow misses Saturn, and that the shader uses the same formulas.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEphemerides } from '../src/ephemeris.mjs';
import { AU_KM, sunCover, deepestShadowPoint } from '../src/eclipse.mjs';
import { drawnRadiusKm } from '../src/body-radii.mjs';
import { SATURN_RADIUS_KM, SUN_RADIUS_KM } from '../src/saturn-shadow.mjs';
import { TITAN_HAZE, hazeOpticalDepth, hazeEffectiveHeightKm, shadowRadiusKm, SATURN_SHADOW_MOONS, moonCover, sunlightPastMoons, moonShadowReaches, saturnMoonShadows, describeMoonShadows } from '../src/moon-shadows.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const readJson = async (p) => JSON.parse(await readFile(join(ROOT, p), 'utf8'));
let failures = 0;
async function check(name, fn) {
  try { await fn(); console.log(`  ok   ${name}`); }
  catch (error) { failures++; console.error(`  FAIL ${name}\n       ${error.message}`); }
}
const close = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} vs ${b}`);
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
console.log("Shadows of Saturn's moons on Saturn (issue #202)");

const R = SATURN_RADIUS_KM, D = 9.5 * AU_KM;
const sun = [D, 0, 0];
const titan = drawnRadiusKm('Titan'), aTitan = 1.2e6;

await check('umbra under the moon, half light at its edge, full light outside, none from a moon behind', () => {
  const moon = [aTitan, 0, 0];
  const at = (y) => { const p = [Math.sqrt(R * R - y * y), y, 0]; return sunlightPastMoons(p, sun, [{ r: moon, radius: titan }]); };
  assert.equal(at(0), 0, 'center of the shadow');
  const penumbra = (aTitan - R) * SUN_RADIUS_KM / D;
  assert.equal(at(titan - 1.05 * penumbra), 0, 'inside the umbra');
  close(at(titan), 0.5, 0.06, 'geometric edge');
  assert.equal(at(titan + 1.05 * penumbra), 1, 'outside the penumbra');
  assert.equal(moonCover([R, 0, 0], sun, [-aTitan, 0, 0], titan), 0, 'moon on the far side of Saturn');
});

await check('same fraction as the eclipse formula (sunCover), so the quick rejection drops nothing', () => {
  const moon = [aTitan, 0, 0];
  let covered = 0;
  for (let y = -6000; y <= 6000; y += 25) {
    const p = [Math.sqrt(R * R - y * y), y, 0];
    const f = sunCover(p, sun, SUN_RADIUS_KM, moon, titan).fraction;
    close(moonCover(p, sun, moon, titan), f, 1e-6, 'y = ' + y);
    if (f > 0) covered++;
  }
  assert.ok(covered > 100, covered + ' samples in shadow');
});

await check('a shadow smaller than a pixel is spread over the pixel with the same total light removed', () => {
  const r = 500, moon = [3e5, 0, 0];
  const total = (pixelKm) => { // integral of the covered fraction over the plane across the sunlight
    let s = 0;
    for (let y = 5; y < 6000; y += 10) s += moonCover([0, y, 0], sun, moon, r, { pixelKm }) * 2 * Math.PI * y * 10;
    return s;
  };
  close(total(0) / (Math.PI * r * r), 1, 0.01, 'exact shadow: the moon\'s disk');
  close(total(4000) / (Math.PI * r * r), 1, 0.01, 'spread shadow: the same');
  assert.ok(moonCover([0, 0, 0], sun, moon, r, { pixelKm: 4000 }) < 0.1, 'faint at its center');
  assert.equal(moonCover([0, 0, 0], sun, moon, r, { pixelKm: 50 }), 1, 'a small pixel changes nothing');
});

await check('two moons add up to at most the whole disk', () => {
  const m = { r: [aTitan, 0, 0], radius: titan }, n = { r: [5e5, 0, 0], radius: 700 };
  assert.equal(sunlightPastMoons([R, 0, 0], sun, [m, n]), 0);
  assert.equal(sunlightPastMoons([R, 0, 0], sun, []), 1, 'no moons');
});

await check('moonShadowReaches agrees with the shadow on the sphere at the limb', () => {
  const penumbra = titan + aTitan * (SUN_RADIUS_KM + titan) / D;
  assert.equal(moonShadowReaches(sun, [aTitan, R + penumbra - 60, 0], titan), true);
  assert.equal(moonShadowReaches(sun, [aTitan, R + penumbra + 60, 0], titan), false);
  assert.equal(moonShadowReaches(sun, [-aTitan, 0, 0], titan), false);
});

await check("Titan's shadow includes its haze (Robinson et al. 2014); the other moons cast their mean radius", () => {
  // Equation 3 of the paper with the exact Bessel function K1, as K1(x) e^x = integral of
  // e^(-x (cosh y - 1)) cosh y dy, against the large-argument form the module uses.
  const h = TITAN_HAZE, b = h.surfaceRadiusKm + 370, x = b / h.scaleHeightKm;
  let k = 0;
  for (let y = 0.0005; y < 3; y += 0.001) k += Math.exp(-x * (Math.cosh(y) - 1)) * Math.cosh(y) * 0.001;
  const exact = 2 * h.tau0 * Math.pow(h.wavelengthUm / h.referenceUm, h.exponent) * x * k * Math.exp(-(b - h.surfaceRadiusKm - h.z0Km) / h.scaleHeightKm);
  close(hazeOpticalDepth(b) / exact, 1, 0.01, 'optical depth');
  close(hazeEffectiveHeightKm(), 371, 2, 'effective height at 0.55 um');
  close(hazeEffectiveHeightKm({ ...h, tau0: 0 }), 0, 1e-9, 'no haze');
  assert.ok(hazeEffectiveHeightKm({ ...h, wavelengthUm: 0.9 }) < hazeEffectiveHeightKm() - 30, 'lower in the infrared');
  close(shadowRadiusKm('Titan') / drawnRadiusKm('Titan'), 1.144, 0.002, 'width');
  for (const name of ['Rhea', 'Dione', 'Tethys']) assert.equal(shadowRadiusKm(name), drawnRadiusKm(name));
});

const eph = await loadEphemerides((f) => readJson(join('data', 'horizons', f)));
const ref = await readJson('test/fixtures/moon-shadows-reference.json');
// Tolerance of a shadow's place on Saturn, km: about 1.3 times the largest difference measured with the
// data retrieved on 2026-12-24. Passages with the axis beyond 0.9 of Saturn's radius fall on the limb,
// where a small offset moves the shadow far over the surface; for those the moon's position is checked.
const TOLERANCE_KM = { Titan: 1750, Rhea: 950, Dione: 550, Tethys: 4100 };

for (const name of SATURN_SHADOW_MOONS) {
  await check(`${name}: the shadow falls where Horizons puts it, and misses Saturn when Horizons does`, () => {
    const set = ref.moons[name];
    assert.ok(set.hits.length >= 8 && set.misses.length >= 3, 'passages');
    let worst = 0, limb = 0;
    for (const p of set.hits) {
      const s = saturnMoonShadows(eph, p.jdTdb), m = s.moons.find((x) => x.name === name);
      assert.ok(m.reaches, p.date + ': no shadow in the model');
      if (p.axisMissKm > 0.9 * R) {
        const d = distance(p.moon, m.r);
        limb = Math.max(limb, d);
        assert.ok(d <= TOLERANCE_KM[name], `${p.date}: moon ${d.toFixed(0)} km away`);
        continue;
      }
      const h = deepestShadowPoint([0, 0, 0], R, p.sun, p.moon), q = deepestShadowPoint([0, 0, 0], R, s.sun, m.r);
      const d = distance(h, q);
      worst = Math.max(worst, d);
      assert.ok(d <= TOLERANCE_KM[name], `${p.date}: shadow ${d.toFixed(0)} km away`);
      assert.equal(sunlightPastMoons(q, s.sun, [m]), 0, p.date + ': umbra at the center of the shadow');
    }
    for (const p of set.misses) {
      const m = saturnMoonShadows(eph, p.jdTdb).moons.find((x) => x.name === name);
      assert.equal(m.reaches, false, p.date + ': shadow in the model, none in Horizons');
    }
    console.log(`       ${set.hits.length} passages ${set.hits[0].date.slice(0, 11)} to ${set.hits.at(-1).date.slice(0, 11)}: largest difference ${worst.toFixed(0)} km on Saturn`
      + (limb ? `, ${limb.toFixed(0)} km in the moon's position at the limb` : '') + `; ${set.misses.length} misses`);
  });
}

await check('readout: moons with a shadow on Saturn and their position status, or none', () => {
  const hit = ref.moons.Titan.hits[4], miss = ref.moons.Titan.misses[0];
  assert.match(describeMoonShadows(saturnMoonShadows(eph, hit.jdTdb)), /only\): .*Titan \(approximate position\)/);
  assert.doesNotMatch(describeMoonShadows(saturnMoonShadows(eph, miss.jdTdb)), /Titan \(/);
  assert.match(describeMoonShadows({ sun: sun, moons: [] }), /none now/);
  assert.match(describeMoonShadows(null), /not computed/);
});

await check('the shader uses the same formulas, on the material of the rings\' shadow', async () => {
  const src = await readFile(join(ROOT, 'src', 'model_constructor.js'), 'utf8');
  for (const line of [
    'float pixel = max( length( dFdx( q ) ), length( dFdy( q ) ) );',
    'if ( float( i ) >= msCount ) break;',
    'float along = dot( toMoon, dir );',
    'float aSun = max( ssSunRadius / ds, 0.5 * pixel / along );',
    'float miss = length( cross( toMoon, dir ) );',
    'if ( miss >= ( msMoon[ i ].w + along * aSun ) * 1.001 ) continue;',
    'float aMoon = asin( min( 1.0, msMoon[ i ].w / length( toMoon ) ) );',
    'covered += min( 1.0, ssOverlap( aSun, aMoon, atan( miss, along ) ) / ( PI * aSun * aSun ) );',
    'return 1.0 - min( 1.0, covered );',
    'float ssRingLight = ssSunlightThroughRings() * msSunlightPastMoons();',
    'UpdateSaturnMoonShadows(sim.jdTdb, scene);',
  ]) assert.ok(src.includes(line), 'missing in model_constructor.js: ' + line);
});

if (failures) { console.error(`${failures} moon shadow check(s) failed`); process.exit(1); }
console.log('All moon shadow checks passed');
