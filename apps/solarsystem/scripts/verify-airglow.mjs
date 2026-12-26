import assert from 'node:assert/strict';
import { DataUtils } from 'three';
import { readFileSync } from 'node:fs';
import { AIRGLOW, AIRGLOW_BOUND, AIRGLOW_TABLE_WIDTH, PALACE_RED, redMonth, redFactor, airglowColumn, airglowDensity, airglowReflection, buildAirglowTable, AIRGLOW_GLSL } from '../src/airglow.mjs';
import { EARTH_RADIUS_KM as R, AIR_TOP_RADIUS_KM, buildTransmittanceTable, extinction, lookupTransmittance, toScreen, transmittanceToTop, LAMP_SAT_RGB, LAMP_GROUND_GAIN, cityHazeFraction, RAYLEIGH_PER_KM, AIR_GLSL } from '../src/atmosphere.mjs';
import { BODY_ALBEDO } from '../src/body-albedo.mjs';
import { dayExposure, fromEV, rayleighLuminance, WHITE_CD, LAMP_MAP_LIGHT } from '../src/photometry.mjs';

const luma = [0.2126, 0.7152, 0.0722];
const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
const fixture = JSON.parse(readFileSync(new URL('../test/fixtures/airglow-palace.json', import.meta.url)));
let vertical = 0, float = 0, sourceY = 0, sourceV = 0, modelV = 0;
const zenith = transmittanceToTop(R, 1);
for (const [i, layer] of AIRGLOW.entries()) {
  const xyz = [0, 1, 2].map(c => fixture.free[i].reduce((s, photons, j) =>
    s + photons * rayleighLuminance(360 + j, fixture.cmf[j][c]), 0));
  xyz.forEach((x, j) => assert.ok(Math.abs(x - layer.xyz[j]) < 1e-12));
  assert.ok(Math.abs(fixture.free[i].reduce((a, b) => a + b) / layer.rayleighs - 1) < 1e-6);
  for (const start of [-R - 500, R]) {
    vertical = Math.max(vertical, Math.abs(airglowColumn(layer, 0, start, Math.fround) - 1));
  }
  assert.equal(airglowColumn(layer, 0, -R), 0);
  for (let h = layer.low - 1; h <= layer.high + 1; h += 0.25) {
    for (const start of [-3000, -300, 0, 100]) {
      const value = airglowColumn(layer, h, start);
      const rounded = airglowColumn(layer, h, start, Math.fround);
      assert.ok(Number.isFinite(rounded));
      float = Math.max(float, Math.abs(value - rounded));
    }
  }
  for (let j = 0; j < fixture.v.length; j++) {
    const power = rayleighLuminance(360 + j, 1) / 683;
    sourceY += fixture.ground[i][j] * power * 683 * fixture.cmf[j][1];
    sourceV += fixture.ground[i][j] * power * fixture.v[j];
    modelV += fixture.free[i][j] * power * fixture.v[j] * zenith[1];
  }
}
assert.ok(vertical < 0.01 && float < 0.02);
const modelY = AIRGLOW.reduce((s, layer) => s + dot(layer.rgb.map((c, i) => c * zenith[i]), luma) * WHITE_CD, 0);
// Johnson V proxy: green-channel clear-air attenuation, with the ESO Vega V flux zero point.
const vZero = fixture.v.reduce((a, b) => a + b) * 3.60994e-11 * 206264.806 ** 2;
assert.ok(Math.abs(modelY / sourceY - 1) < 0.15);
assert.ok(Math.abs(-2.5 * Math.log10(modelV / sourceV)) < 0.2);

const air = buildTransmittanceTable();
const table = buildAirglowTable(air).map(x => {
  const bits = DataUtils.toHalfFloat(x), exponent = (bits >> 10) & 31;
  return (bits & 32768 ? -1 : 1) * (exponent ? 1 + (bits & 1023) / 1024 : (bits & 1023) / 1024) *
    2 ** (Math.max(1, exponent) - 15);
});
function tableLight(h) {
  const impact = R + h;
  const index = 256 + 2 * (h + 64), i = Math.floor(index), f = index - i;
  const tr = lookupTransmittance(air, impact, 0);
  const at = (row, c) => {
    const j = (row * AIRGLOW_TABLE_WIDTH + i) * 4 + c;
    return ((1 - f) * table[j] + f * table[j + 4]) / 1e8;
  };
  return tr.map((t, c) => Math.max(0, at(0, c) + at(2, c) + t * t * (at(1, c) + at(3, c))));
}
function reference(impact, start, end, dx, highFactors = [1, 1]) {
  const through = [1, 1, 1], sum = [0, 0, 0];
  for (let a = start; a < end; a += dx) {
    const step = Math.min(dx, end - a), r = Math.hypot(impact, a + step / 2);
    const transmission = extinction(r - R).map(e => Math.exp(-e * step / 2));
    const em = [0, 0, 0];
    for (const layer of AIRGLOW) {
      if (r < layer.low || r > layer.high) continue;
      const density = airglowDensity(layer, r - R) * (layer.height < 200 ? 1 : highFactors[a >= 0 ? 1 : 0]);
      for (let c = 0; c < 3; c++) em[c] += layer.rgb[c] * density;
    }
    for (let c = 0; c < 3; c++) {
      sum[c] += through[c] * transmission[c] * em[c] * step;
      through[c] *= transmission[c] ** 2;
    }
  }
  return sum.map(c => Math.max(0, c));
}
let peak = 0, peakH = 0, error = 0, darkH = 0, dark = Infinity, jump = 0, last = null;
for (let h = 0; h <= 110; h += 0.25) {
  const impact = R + h, actual = tableLight(h), expected = reference(impact, -3000, 3000, 0.5);
  const y = dot(actual, luma);
  if (y > peak) { peak = y; peakH = h; }
  if (h <= 20 && y < dark) { dark = y; darkH = h; }
  for (let i = 0; i < 3; i++) error = Math.max(error, Math.abs(expected[i] - actual[i]));
  if (last) jump = Math.max(jump, Math.abs(y - last));
  last = y;
}
assert.ok(error / peak < 0.03, error / peak);
assert.ok(peakH > 75 && peakH < 100 && darkH < 10 && dark < 0.3 * peak);
assert.ok(jump / peak < 0.05);

const reflect = airglowReflection(), check = [0, 0, 0];
for (let i = 0; i < 128; i++) {
  const mu = (i + 0.5) / 128;
  const rgb = reference(R * Math.sqrt(1 - mu * mu), R * mu, R * mu + 3000, 1);
  for (let c = 0; c < 3; c++) check[c] += rgb[c] * 2 * mu / 128;
}
assert.ok(Math.abs(dot(reflect, luma) / dot(check, luma) - 1) < 0.02);

const ground = LAMP_SAT_RGB.map((c, i) => c * LAMP_GROUND_GAIN[i]);
const fromCity = trans => ground.map((c, i) => c * (trans[i] + cityHazeFraction(trans[i], RAYLEIGH_PER_KM[i])));
const radians = Math.PI / 180;
const edge = (70.17 - 56.28) * radians;
const orbit = R * Math.sin(70.17 * radians) / Math.sin(56.28 * radians);
const received = [0, 0, 0];
for (let k = 0; k < 256; k++) {
  const psi = edge * (k + 0.5) / 256, vertical = orbit * Math.cos(psi) - R;
  const mu = vertical / Math.hypot(vertical, orbit * Math.sin(psi));
  fromCity(lookupTransmittance(air, R, mu)).forEach((c, i) => { received[i] += c / 256; });
}
received.forEach((c, i) => assert.ok(Math.abs(c / LAMP_SAT_RGB[i] - 1) < 0.02));
assert.ok(Math.abs(dot(LAMP_SAT_RGB, luma) * 400 / WHITE_CD - LAMP_MAP_LIGHT) < 1e-9);
let prev = [1, 1, 1];
for (let i = 0; i <= 90; i++) {
  const trans = lookupTransmittance(air, R, Math.cos(i * radians));
  trans.forEach((t, c) => {
    assert.ok(t <= prev[c] + 1e-8);
    const haze = cityHazeFraction(t, RAYLEIGH_PER_KM[c]);
    assert.ok(haze >= 0 && haze <= 0.5 * (1 - t));
  });
  prev = trans;
}
assert.ok(prev[0] < 0.04 && prev[2] < prev[1] && prev[1] < prev[0]);
assert.ok(fromCity(prev).every((c, i) => c > 0 && c < LAMP_SAT_RGB[i]));
assert.ok(AIR_GLSL.includes('( cities + moon + glow ) * through + airCityHaze( p, through )'));
console.log(`VIIRS swath error ${received.map((c, i) => (100 * (c / LAMP_SAT_RGB[i] - 1)).toFixed(3)).join('/')}%; city limb direct ${prev.map(t => t.toExponential(2)).join('/')}`);
const lamp = ground.map(c => c * 400 / WHITE_CD);
const exposure = dayExposure({ forward: [1, 0, 0], angle: 0.5 }, [
  { r: [1e-5, 0, 0], radius: 4.26e-5, sun: 1.02, reflectance: 1.5 * BODY_ALBEDO.Earth.albedo }
]);
const daylight = 255 * toScreen([exposure * (AIRGLOW_BOUND + Math.max(...reflect) + lamp[0])])[0];
assert.ok(daylight < 0.5);
const screen = h => toScreen(tableLight(h).map(c => c * fromEV(-2.5))).map(c => Math.round(255 * c)).join('/');
console.log(`Vertical ${(vertical * 100).toFixed(3)}%; float32 max column delta ${float.toFixed(4)}; limb ${(100 * error / peak).toFixed(2)}% of peak`);
console.log(`Zenith model ${modelY.toExponential(3)} cd/m², V ${(-2.5 * Math.log10(modelV / vZero)).toFixed(2)}; PALACE ${sourceY.toExponential(3)} cd/m², V ${(-2.5 * Math.log10(sourceV / vZero)).toFixed(2)} mag/arcsec²`);
console.log(`Peak ${peakH} km ${screen(peakH)}; 30 km lower ${screen(peakH - 30)}; dark strip ${darkH} km ${screen(darkH)}; reflection ${(dot(reflect, luma) * WHITE_CD).toExponential(3)} cd/m²; day ${daylight.toFixed(3)} code`);

// Without it, graphics cards may scale the table in 16 bits and lose the light (seen on an RTX 3060).
assert.ok(AIRGLOW_GLSL.includes('uniform highp sampler2D agColumns'), 'the table is read in high precision');

for (const [m, row] of PALACE_RED.entries()) {
  const mean = row.reduce((a, b) => a + b) / 12;
  for (let i = 0; i < 12; i++) {
    assert.ok(Math.abs(redFactor(m, i - 5.5) * mean - row[i]) < 1e-12);
    const texel = ((4 + m) * AIRGLOW_TABLE_WIDTH + i) * 4;
    assert.ok(Math.abs(table[texel] - row[i] / mean) < 0.003);
  }
  let integral = 0;
  for (let i = 0; i < 1200; i++) integral += redFactor(m + 0.37, -6 + (i + 0.5) / 100) / 1200;
  assert.ok(Math.abs(integral - 1) < 1e-12);
  for (const boundary of [-12, -6, 0, 6, 12]) {
    assert.ok(Math.abs(redFactor(m, boundary - 1e-6) - redFactor(m, boundary + 1e-6)) < 1e-5);
  }
}
const newYear = Date.UTC(2012, 0, 1);
assert.ok(Math.abs(redFactor(redMonth(newYear - 1), 0) - redFactor(redMonth(newYear + 1), 0)) < 1e-7);

// Use the NASA nadir-to-photo-center bearing and the reported old sRGB code.
// The estimate uses mean solar time (UTC plus longitude) along both halves.
const rad = Math.PI / 180;
const unit = (lat, lon) => [Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)];
for (const [label, date, lat, lon, centerLat, centerLon, alt, cityLat, cityLon, p99] of [
  ['Spain', '2011-12-04T00:13:44Z', 36.6, -13.9, 40.5, -5, 382, 40.42, -3.70, [146, 69.5]],
  ['USA', '2012-01-29T05:37:28Z', 26.1, -85.5, 33.5, -85, 378, 33.75, -84.39, [224, 128.7]]
]) {
  const ms = Date.parse(date), camera = unit(lat * rad, lon * rad), center = unit(centerLat * rad, centerLon * rad);
  const along = center.map((x, i) => x - dot(camera, center) * camera[i]);
  const look = along.map(x => x / Math.hypot(...along));
  function limb(offset) {
    const tilt = Math.asin((R + peakH) / (R + alt)) + offset, impact = (R + alt) * Math.sin(tilt);
    const d = look.map((x, i) => x * Math.sin(tilt) - camera[i] * Math.cos(tilt));
    const start = -(R + alt) * Math.cos(tilt);
    const tangent = camera.map((x, i) => x * (R + alt) - d[i] * start);
    const roots = Math.sqrt(Math.max(0, (R + 250) ** 2 - impact ** 2));
    const factors = [-roots, roots].map(x => {
      const p = tangent.map((v, i) => v + d[i] * Math.max(start, x));
      const hours = (ms / 3600000) % 24 + Math.atan2(p[1], p[0]) / rad / 15;
      return redFactor(redMonth(ms), hours);
    });
    return { impact, start, factors };
  }
  const { impact, start, factors } = limb(4 * rad);
  const line = limb(0);
  const lineY = WHITE_CD * dot(reference(line.impact, line.start, 3000, 0.5, line.factors), luma);
  const city = unit(cityLat * rad, cityLon * rad);
  const view = camera.map((x, i) => x * (R + alt) - city[i] * R);
  const mu = dot(view, city) / Math.hypot(...view);
  const trans = transmittanceToTop(R, mu);
  const viewY = dot(fromCity(trans), luma);
  const ratios = p99.map(v => v * viewY / lineY);
  console.log(`${label}: limb ${lineY.toPrecision(3)} cd/m², city zenith ${(Math.acos(mu) / rad).toFixed(1)}°, air factor ${(viewY / 0.003121467965).toFixed(3)}, local P99/limb ${ratios.map(v => v.toFixed(1)).join('/')}`);
  const old = ((16 / 255 + 0.055) / 1.055) ** 2.4;
  const high = AIRGLOW.filter(layer => layer.height >= 200);
  const far = high.reduce((sum, layer) => sum + layer.rgb[0] * airglowColumn(layer, impact, 0), 0);
  const whole = high.reduce((sum, layer) => sum + layer.rgb[0] * airglowColumn(layer, impact, start), 0);
  const factor = (factors[0] * (whole - far) + factors[1] * far) / whole;
  console.log(`${label}: near/far factors ${factors.map(x => x.toFixed(2)).join('/')}, weighted ${factor.toFixed(2)}, adjusted red code ${(255 * toScreen([old * factor])[0]).toFixed(1)}`);
}
