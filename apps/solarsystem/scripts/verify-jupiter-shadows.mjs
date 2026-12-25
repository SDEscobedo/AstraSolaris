import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { loadEphemerides } from '../src/ephemeris.mjs';
import { circleOverlapArea } from '../src/eclipse.mjs';
import { SUN_RADIUS_KM, stretchAlong } from '../src/saturn-shadow.mjs';
import {
  JUPITER_SHADOW_AXES as axes, JUPITER_SHADOW_MOONS, JUPITER_STRETCH, jovianEclipseLight, jupiterMoonShadows,
  jupiterShadowReaches, moonCover, moonShadowReaches, shadowAxisOnPlanet,
  sunlightPastJupiter, sunlightPastMoons, sunlightOnJupiter, shadowRadiusKm,
} from '../src/moon-shadows.mjs';

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');
const fixture = JSON.parse(await read('../test/fixtures/jupiter-shadows-reference.json'));
const eph = await loadEphemerides(async (file) => JSON.parse(await read('../data/horizons/' + file)));
let maxSurfaceError = 0, maxMoonError = 0;
for (const event of fixture.events) {
  const { sun, pole, moons } = jupiterMoonShadows(eph, event.jdTdb);
  const referenceSun = event.vectors.Sun;
  for (const { name, r, radius, reaches, eclipsed } of moons) {
    const referenceMoon = event.vectors[name];
    const error = Math.hypot(...r.map((v, i) => v - referenceMoon[i]));
    assert.ok(error < 7, event.utc + ' ' + name + ' position error ' + error);
    maxMoonError = Math.max(maxMoonError, error);
    if (event.transits.includes(name)) {
      const expected = shadowAxisOnPlanet(referenceSun, referenceMoon, pole, axes).point;
      const actual = shadowAxisOnPlanet(sun, r, pole, axes).point;
      assert.ok(expected && actual && reaches, event.utc + ' transit ' + name);
      const surfaceError = Math.hypot(...actual.map((v, i) => v - expected[i]));
      maxSurfaceError = Math.max(maxSurfaceError, surfaceError);
      assert.ok(surfaceError < 2, event.utc + ' surface displacement ' + surfaceError);
      console.log(event.utc, name, 'axis offset',
        shadowAxisOnPlanet(sun, r, pole, axes).offset.toFixed(3),
        'north km', actual.reduce((v, x, i) => v + x * pole[i], 0).toFixed(0));
    }
    if (event.partial === name) {
      const modelLight = sunlightPastJupiter(r, sun, pole);
      const referenceLight = sunlightPastJupiter(referenceMoon, referenceSun, pole);
      assert.ok(eclipsed && modelLight > 0.48 && modelLight < 0.52 && Math.abs(modelLight - referenceLight) < 0.01);
      console.log(event.utc, name, 'center sunlight fraction', modelLight.toFixed(3), 'Horizons geometry', referenceLight.toFixed(3));
    }
    if (event.eclipses.includes(name)) {
      assert.ok(eclipsed && !reaches, event.utc + ' eclipse ' + name);
      assert.equal(sunlightPastJupiter(referenceMoon, referenceSun, pole), 0);
      assert.equal(sunlightPastJupiter(r, sun, pole), 0);
    }
  }
}
console.log('Largest displacement from Horizons (km): moon', maxMoonError.toFixed(1), 'transit axis on Jupiter', maxSurfaceError.toFixed(1));

const pole = [0, 0, 1], sun = [720e6, 0, 0]; // Synthetic geometry, km
const point = [axes.equator, 0, 0];
for (const [i, name] of JUPITER_SHADOW_MOONS.entries()) {
  const radius = shadowRadiusKm(name);
  const distance = 300000 * (i + 1);
  const x = point[0] + distance;
  const spread = distance * SUN_RADIUS_KM / (sun[0] - point[0]);
  assert.equal(moonCover(point, sun, [x, radius - spread - 1, 0], radius), 1);
  assert.ok(moonCover(point, sun, [x, radius - spread + 1, 0], radius) < 1);
  assert.ok(moonCover(point, sun, [x, radius + spread - 1, 0], radius) > 0);
  assert.equal(moonCover(point, sun, [x, radius + spread + 1, 0], radius), 0);
  assert.equal(moonCover(point, sun, [0, 0, 0], radius), 0);
}
const first = { r: [500000, 1800, 0], radius: 1820 };
const second = { r: [750000, -1900, 0], radius: 1820 };
assert.ok(sunlightPastMoons(point, sun, [first, second]) < sunlightPastMoons(point, sun, [first]));
assert.equal(sunlightPastMoons(point, sun, [first, second]), sunlightPastMoons(point, sun, [second, first]));
const behind = [-700000, 0, axes.polar];
const low = [behind[0], 0, behind[2] - 1500], high = [behind[0], 0, behind[2] + 1500];
assert.ok(jupiterShadowReaches(sun, behind, 1500, pole));
assert.equal(sunlightPastJupiter(low, sun, pole), 0);
assert.equal(sunlightPastJupiter(high, sun, pole), 1);
const partial = sunlightPastJupiter(behind, sun, pole);
assert.ok(partial > 0 && partial < 1);
assert.equal(partial, sunlightPastJupiter(behind.map((v) => -v), sun.map((v) => -v), pole));
assert.equal(sunlightPastJupiter([-700000, axes.polar + 1500, 0], sun, pole), 0);
assert.equal(sunlightPastJupiter([700000, 0, 0], sun, pole), 1);
assert.equal(sunlightOnJupiter([-axes.equator, 0, 0], sun, pole, [first]), 1);
assert.equal(sunlightOnJupiter(point, sun, pole, [first, second]), sunlightPastMoons(point, sun, [first, second]));
assert.equal(moonShadowReaches(sun, [-500000, 0, 0], 1820, pole, axes), false);
const shader = await read('../src/model_constructor.js');
for (const formula of [
  'p += msStretch * dot( p, msPole ) * msPole',
  'JUPITER_STRETCH - 1',
  'u.msMoon.value[0].set(_msMoon.x, _msMoon.y, _msMoon.z, JUPITER_SHADOW_AXES.equator)',
  'if ( msCount < 0.5 ) return 1.0',
  'reflectedLight.directDiffuse *= msLight',
]) assert.ok(shader.includes(formula), formula);
console.log('Jupiter shadow geometry checks passed');

// Round each arithmetic operation and transcendental result, including the GLSL PI literal.
const f = Math.fround;
const add = (a, b) => f(a + b), sub = (a, b) => f(a - b);
const mul = (a, b) => f(a * b), div = (a, b) => f(a / b);
const sqrt = (a) => f(Math.sqrt(a)), acos = (a) => f(Math.acos(a));
const asin = (a) => f(Math.asin(a));
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

function shaderLight(aSun, radius, miss, along) {
  const distance = sqrt(add(mul(miss, miss), mul(along, along)));
  const tangent = sqrt(mul(sub(distance, radius), add(distance, radius)));
  const delta = asin(clamp(div(mul(sub(miss, radius), add(miss, radius)),
    add(mul(miss, tangent), mul(along, radius))), -1, 1));
  if (delta <= -aSun) return 0;
  if (delta >= aSun) return 1;
  const aOcc = asin(div(radius, distance));
  const separation = add(aOcc, delta);
  const x = clamp(div(add(mul(delta, add(separation, aOcc)), mul(aSun, aSun)), mul(mul(2, separation), aSun)), -1, 1);
  const y = sqrt(Math.max(0, sub(1, mul(x, x))));
  const q = div(mul(y, aSun), aOcc);
  const cap = mul(mul(mul(y, y), q), add(div(2, 3), div(mul(q, q), 5)));
  return clamp(sub(1, div(add(sub(acos(x), mul(x, y)), cap), f(Math.PI))), 0, 1);
}

function legacyLight(r1, radius, miss, along) {
  const r2 = asin(div(radius, sqrt(add(mul(miss, miss), mul(along, along)))));
  const d = f(Math.atan2(miss, along));
  if (d >= add(r1, r2)) return 1;
  if (d <= sub(r2, r1)) return 0;
  const square = (v) => mul(v, v);
  const c1 = clamp(div(sub(add(square(d), square(r1)), square(r2)), mul(mul(2, d), r1)), -1, 1);
  const c2 = clamp(div(sub(add(square(d), square(r2)), square(r1)), mul(mul(2, d), r2)), -1, 1);
  const k = mul(mul(mul(add(add(-d, r1), r2), sub(add(d, r1), r2)), add(sub(d, r1), r2)), add(add(d, r1), r2));
  const area = sub(add(mul(square(r1), acos(c1)), mul(square(r2), acos(c2))), mul(0.5, sqrt(Math.max(0, k))));
  return sub(1, Math.min(1, div(area, mul(mul(f(Math.PI), r1), r1))));
}

assert.ok(shader.includes('return jovianEclipseLight( ssSunRadius / ds, msMoon[ i ].w, miss, along )'));
assert.ok(shader.includes('( miss - radius ) * ( miss + radius ) / ( miss * tangent + along * radius )'));
assert.ok(shader.includes('float cap = y * y * q * ( 2.0 / 3.0 + q * q / 5.0 );'));
for (const name of JUPITER_SHADOW_MOONS) {
  const event = fixture.events.find((e) => e.eclipses.includes(name));
  const state = jupiterMoonShadows(eph, event.jdTdb);
  const position = stretchAlong(event.vectors[name], state.pole, JUPITER_STRETCH);
  const sunPosition = stretchAlong(event.vectors.Sun, state.pole, JUPITER_STRETCH);
  const distance = Math.hypot(...position);
  const aSun = SUN_RADIUS_KM / Math.hypot(...sunPosition.map((v, i) => v - position[i]));
  const radius = axes.equator;
  const aOcc = Math.asin(radius / distance);
  let previous = 0, oldPrevious = 0, worst = 0, approximation = 0, oldWorst = 0, reversals = 0;
  for (let i = 0; i <= 4096; i++) {
    const separation = aOcc + (i / 2048 - 1) * aSun * 1.01;
    const miss = distance * Math.sin(separation), along = distance * Math.cos(separation);
    const exact = 1 - circleOverlapArea(aSun, aOcc, separation) / (Math.PI * aSun * aSun);
    const actual = shaderLight(f(aSun), f(radius), f(miss), f(along));
    const old = legacyLight(f(aSun), f(radius), f(miss), f(along));
    assert.ok(Number.isFinite(actual) && actual >= previous, name + ' monotonic float32 penumbra at ' + i);
    worst = Math.max(worst, Math.abs(actual - exact));
    approximation = Math.max(approximation, Math.abs(jovianEclipseLight(aSun, radius, miss, along) - exact));
    oldWorst = Math.max(oldWorst, Math.abs(old - exact));
    if (old < oldPrevious) reversals++;
    previous = actual;
    oldPrevious = old;
  }
  assert.equal(previous, 1);
  assert.ok(worst < 0.00005 && approximation < 0.000001, name + ' penumbra accuracy');
  assert.ok(reversals > 0 && oldWorst > 0.00005, name + ' legacy float32 regression reproduced');
  console.log(name, 'float32 maximum error', worst.toExponential(3), 'float64 approximation', approximation.toExponential(3),
    'legacy float32 error', oldWorst.toExponential(3), 'legacy reversals', reversals);
}
