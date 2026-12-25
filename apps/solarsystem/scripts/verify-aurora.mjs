#!/usr/bin/env node
// Earth's auroras (issue #221: src/aurora.mjs, data/aurora/, scripts/build-aurora-data.mjs).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as A from '../src/aurora.mjs';
import { readIgrf, field, dipoleAxes, magneticDirection, direction } from './build-aurora-data.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..'), DEG = Math.PI / 180;
const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const magnetic = JSON.parse(read('data/aurora/magnetic.json')), kp = JSON.parse(read('data/aurora/kp.json')), igrfText = read('test/fixtures/aurora/igrf14coeffs.txt');
let failed = 0;
function check(name, fn) {
  try { const note = fn(); console.log('  ok   ' + name + (note ? ': ' + note : '')); } catch (e) { failed++; console.log('  FAIL ' + name + ': ' + e.message); }
}
const angle = (a, b) => Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]))) / DEG;
const latitude = (v) => Math.asin(v[2]) / DEG, longitude = (v) => (Math.atan2(v[1], v[0]) / DEG + 360) % 360;

check('the magnetic field is the slope of its potential', () => {
  const igrf = readIgrf(igrfText, 2025), p = [3100, -4200, 4600], h = 1;
  // Free of sources and of currents: divergence and curl are zero.
  const d = [0, 1, 2].map((i) => { const a = [...p], b = [...p]; a[i] += h; b[i] -= h; const x = field(igrf, a), y = field(igrf, b); return x.map((v, k) => (v - y[k]) / (2 * h)); });
  assert.ok(Math.abs(d[0][0] + d[1][1] + d[2][2]) < 1e-4, 'divergence');
  assert.ok(Math.abs(d[0][1] - d[1][0]) + Math.abs(d[0][2] - d[2][0]) + Math.abs(d[1][2] - d[2][1]) < 1e-4, 'curl');
});

// Corrected geomagnetic coordinates that the IMAGE magnetometer network prints for its stations
// (https://space.fmi.fi/image/www/index.php?page=stations, read 2026-12-25). The page gives no epoch; they
// fit the field of 2000 (0.07 degrees of latitude) and drift away from it in later years.
const STATIONS = [['Nord', 81.6, 343.33, 81.02, 104.82], ['Longyearbyen', 78.2, 15.82, 75.12, 113], ['Bear Island', 74.5, 19.2, 71.45, 108.07], ['Tromso', 69.66, 18.94, 66.64, 102.9],
  ['Kulusuk', 65.57, 322.83, 69.07, 54.34], ['Kiruna', 67.84, 20.42, 64.69, 102.64], ['Sodankyla', 67.37, 26.63, 63.92, 107.26]];
check('magnetic coordinates agree with published ones', () => {
  const igrf = readIgrf(igrfText, 2000), axes = dipoleAxes(igrf); let worst = [0, 0];
  for (const [name, lat, lon, mlat, mlon] of STATIONS) {
    const v = magneticDirection(igrf, axes, lat, lon), d = [Math.abs(latitude(v) - mlat), Math.abs(longitude(v) - mlon)];
    assert.ok(d[0] < 0.15 && d[1] < 1.2, name + ' ' + d); worst = worst.map((w, i) => Math.max(w, d[i]));
  }
  return 'within ' + worst.map((w) => w.toFixed(2)).join(' and ') + ' degrees for ' + STATIONS.length + ' stations';
});

check('the stored coordinates are those of the field, and can be inverted', () => {
  const igrf = readIgrf(igrfText, 2025), axes = dipoleAxes(igrf); let worst = 0, back = 0;
  for (const [lat, lon] of [[62.5, -114.5], [67.3, 23.1], [71.2, 151.7], [-66.6, 140.2], [-77.8, 166.7], [-52.3, 101.9]]) {
    worst = Math.max(worst, angle(A.toMagnetic(magnetic, direction(lat, lon)), magneticDirection(igrf, axes, lat, lon)));
    back = Math.max(back, angle(A.toGeographic(magnetic, A.toMagnetic(magnetic, direction(lat, lon))), direction(lat, lon)));
  }
  assert.ok(worst < 0.35, 'interpolated ' + worst); assert.ok(back < 0.001, 'inverse ' + back);
  return 'between stored places within ' + worst.toFixed(2) + ' degrees';
});

check('total power of an oval is that of its model', () => {
  const R = 6481.2e3, out = [];
  for (const k of [1, 2, 3, 5, 7, 9]) {
    let P = 0;
    for (let h = 0; h < 48; h++) { const q = A.auroralFlux(k, h / 2); for (let x = 0.25; x < 60; x += 0.5) P += q(x) * 1e-12 * R * R * Math.sin(x * DEG) * 0.5 * DEG * 2 * Math.PI / 48; }
    assert.ok(Math.abs(P / A.auroralPower(k) - 1) < 0.08, 'Kp ' + k + ': ' + P); out.push(Math.round(P));
  }
  return out.join(', ') + ' GW for Kp 1, 2, 3, 5, 7, 9';
});

// Starkov's ovals (coefficients of Tables 1 and 2 of Sigernes et al. 2011, doi:10.1051/swsc/2011003, from
// the authors' copy https://aurora.unis.no/doc/Sigernes_Oval.pdf, read 2026-12-25): rows b0 to b3, columns A0 A1 A2 A3 a1 a2 a3.
const POLEWARD = [[-0.07, -10.06, -4.44, -3.77, -6.61, 6.37, -4.48], [24.54, 19.83, 7.47, 7.9, 10.17, -1.1, 10.16], [-12.53, -9.33, -3.01, -4.73, -5.8, 0.34, -5.87], [2.15, 1.24, 0.25, 0.91, 1.19, -0.38, 0.98]];
const DIFFUSE = [[3.44, -2.41, -0.74, -2.12, -1.68, 8.69, 8.61], [29.77, 7.89, 3.94, 3.24, -2.48, -20.73, -5.34], [-16.38, -4.32, -3.09, -1.67, 1.58, 13.03, -1.36], [3.35, 0.87, 0.72, 0.31, -0.28, -2.14, 0.76]];
function starkov(table, k, t) {
  const L = Math.log10(18 - 12.3 * k + 27.2 * k * k - 2 * k ** 3), c = table[0].map((_, i) => table.reduce((s, r, n) => s + r[i] * L ** n, 0));
  return c[0] + c[1] * Math.cos(15 * DEG * (t + c[4])) + c[2] * Math.cos(15 * DEG * (2 * t + c[5])) + c[3] * Math.cos(15 * DEG * (3 * t + c[6]));
}
check('at night the brightest line is inside the oval of an independent model', () => {
  const out = [];
  for (const k of [1, 2, 3, 4, 5, 6]) {
    const { line } = A.buildOvalTables(k), W = A.FLUX_SIZE[0];
    for (const t of [20, 22, 0, 2, 4]) {
      const x = line[4 * Math.floor(t / 24 * W)], a = starkov(POLEWARD, k, t), b = starkov(DIFFUSE, k, t);
      assert.ok(x > a - 1 && x < b + 1, `Kp ${k}, ${t} h: ${x.toFixed(1)}, Starkov ${a.toFixed(1)} to ${b.toFixed(1)}`);
      if (t === 0) out.push(x.toFixed(0) + ' (' + a.toFixed(0) + '-' + b.toFixed(0) + ')');
    }
  }
  return 'colatitude at midnight, Kp 1 to 6: ' + out.join(', ');
});

check('real brightness', () => {
  assert.ok(Math.abs(A.AURORA_LIGHT / 5.8e-9 - 1) < 0.05, String(A.AURORA_LIGHT));
  assert.equal(A.auroraShows(15, 1), false, 'strongest oval, exposure for sunlit ground'); assert.equal(A.auroraShows(3, 5e5), true, 'quiet oval, night exposure');
  assert.match(A.describeAurora(kp, 0, false), /not visible/); assert.doesNotMatch(A.describeAurora(kp, 0, true), /not visible/);
  return 'an aurora of 1 mW/m2 is ' + A.AURORA_LIGHT.toExponential(1) + ' of a sunlit white surface';
});

check('activity by date', () => {
  const at = (s) => A.kpAt(kp, Date.parse(s));
  // Rows of the GFZ file: the storms of 2024-05-11 and 1989-03-13, and the first interval.
  assert.equal(at('2024-05-11T01:00Z'), 9); assert.equal(at('1989-03-13T22:00Z'), 9);
  assert.equal(kp.first, '1932-01-01'); assert.equal(at('1931-12-31T23:00Z'), null); assert.equal(at('2031-01-01T00:00Z'), null);
  assert.equal(Date.parse(kp.first) + (kp.kp.length - 1) * 3 * 3600000, Date.parse(kp.lastInterval));
  assert.match(kp.kp, /^[A-\\.]+$/);
  assert.equal(A.smoothKp(kp, Date.parse('2024-05-11T01:30Z')), 9);
  assert.equal(A.smoothKp(kp, Date.parse('2031-01-01T00:00Z')), A.TYPICAL_KP);
  const values = [...kp.kp].filter((c) => c !== '.').map((c) => (c.charCodeAt(0) - 65) / 3).sort((a, b) => a - b);
  assert.equal(values[values.length >> 1], A.TYPICAL_KP, 'median of the record');
  assert.deepEqual([4.667, 5, 5.333, 0, 9].map(A.kpName), ['5-', '5o', '5+', '0o', '9o']);
  assert.match(A.describeAurora(kp, Date.parse('2024-05-11T01:00Z')), /Kp 9o of 9/); assert.match(A.describeAurora(null, 0), /no measured activity/);
});

check('the oval stays turned to the Sun', () => {
  for (const lon of [0, 90, 200]) {
    const noon = A.noonLongitude(magnetic, direction(10, lon)), m = A.toMagnetic(magnetic, direction(10, lon));
    assert.ok(Math.abs(Math.sin((Math.atan2(m[1], m[0]) - noon) / 2)) < 0.12, 'longitude ' + lon);
  }
});

console.log(failed ? `\n${failed} check(s) failed` : '\nAuroras: all checks passed.');
process.exit(failed ? 1 : 0);
