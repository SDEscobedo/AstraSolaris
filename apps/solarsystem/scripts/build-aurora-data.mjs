#!/usr/bin/env node
// Data for Earth's auroras (issue #221).
//
//   node scripts/build-aurora-data.mjs --magnetic         data/aurora/magnetic.json
//   node scripts/build-aurora-data.mjs --kp [Kp file]     data/aurora/kp.json (downloads the file if not given)
//
// --magnetic: magnetic coordinates at 110 km. Each place gets the latitude at which a dipole field line
// that reaches the same height would come down, and the longitude of that highest point (quasi-dipole
// coordinates: Richmond 1995, J. Geomag. Geoelectr. 47, 191-212). Field lines are followed through the
// International Geomagnetic Reference Field, IGRF-14 (test/fixtures/aurora/igrf14coeffs.txt, from
// https://www.ngdc.noaa.gov/IAGA/vmod/coeffs/igrf14coeffs.txt, retrieved 2026-12-25), on a spherical Earth.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..'), OUT = join(ROOT, 'data', 'aurora');
const RE = 6371.2, BASE = 110, EPOCH = 2025, DEG = Math.PI / 180;
export const KP_URL = 'https://kp.gfz.de/app/files/Kp_ap_since_1932.txt';

/** Gauss coefficients of an epoch of the IGRF file: { g, h } indexed [n][m]. */
export function readIgrf(text, epoch) {
  const lines = text.split(/\r?\n/).filter((l) => l && l[0] !== '#'), column = lines[1].trim().split(/\s+/).indexOf(epoch.toFixed(1));
  if (column < 0) throw new Error('epoch ' + epoch + ' is not in the file');
  const g = [], h = [];
  for (const l of lines.slice(2)) {
    const c = l.trim().split(/\s+/), n = +c[1], m = +c[2];
    (g[n] = g[n] || [])[m] = g[n][m] || 0; (h[n] = h[n] || [])[m] = h[n][m] || 0;
    (c[0] === 'g' ? g : h)[n][m] = +c[column];
  }
  return { g, h };
}

/** Field (nT; x to longitude 0, z north) at a point in km from Earth's center. */
export function field({ g, h }, [x, y, z]) {
  const N = g.length - 1, r = Math.hypot(x, y, z), ct = z / r, st = Math.max(1e-9, Math.hypot(x, y) / r), ph = Math.atan2(y, x);
  const P = [[1]], D = [[0]];
  for (let n = 1; n <= N; n++) {
    P[n] = []; D[n] = [];
    for (let m = 0; m <= n; m++) {
      if (m === n) {
        const k = n === 1 ? 1 : Math.sqrt(1 - 1 / (2 * n));
        P[n][n] = k * st * P[n - 1][n - 1]; D[n][n] = k * (st * D[n - 1][n - 1] + ct * P[n - 1][n - 1]);
      } else {
        const a = (2 * n - 1) / Math.sqrt(n * n - m * m), b = Math.sqrt(((n - 1) ** 2 - m * m) / (n * n - m * m));
        P[n][m] = a * ct * P[n - 1][m] - (m <= n - 2 ? b * P[n - 2][m] : 0);
        D[n][m] = a * (ct * D[n - 1][m] - st * P[n - 1][m]) - (m <= n - 2 ? b * D[n - 2][m] : 0);
      }
    }
  }
  let br = 0, bt = 0, bp = 0;
  for (let n = 1; n <= N; n++) {
    const q = (RE / r) ** (n + 2);
    for (let m = 0; m <= n; m++) {
      const c = Math.cos(m * ph), s = Math.sin(m * ph), a = g[n][m] * c + h[n][m] * s;
      br += (n + 1) * q * a * P[n][m]; bt -= q * a * D[n][m]; bp -= q * m * (h[n][m] * c - g[n][m] * s) * P[n][m] / st;
    }
  }
  const cp = Math.cos(ph), sp = Math.sin(ph);
  return [(br * st + bt * ct) * cp - bp * sp, (br * st + bt * ct) * sp + bp * cp, br * ct - bt * st];
}

/** Rows of the rotation from geographic axes to the axes of the centred dipole (x in the plane of the poles). */
export function dipoleAxes({ g, h }) {
  const v = [-g[1][1], -h[1][1], -g[1][0]], l = Math.hypot(...v), Z = v.map((c) => c / l), s = Math.hypot(Z[0], Z[1]);
  const Y = [-Z[1] / s, Z[0] / s, 0], X = [Y[1] * Z[2] - Y[2] * Z[1], Y[2] * Z[0] - Y[0] * Z[2], Y[0] * Z[1] - Y[1] * Z[0]];
  return [X, Y, Z];
}
const turn = (M, v) => M.map((r) => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]);
export const direction = (lat, lon) => [Math.cos(lat * DEG) * Math.cos(lon * DEG), Math.cos(lat * DEG) * Math.sin(lon * DEG), Math.sin(lat * DEG)];

/** Magnetic direction (unit vector in dipole axes) of a geographic latitude and longitude at 110 km. */
export function magneticDirection(igrf, axes, lat, lon) {
  let p = direction(lat, lon).map((c) => c * (RE + BASE));
  const b0 = field(igrf, p), up = Math.sign(p[0] * b0[0] + p[1] * b0[1] + p[2] * b0[2]) || 1;
  const go = (q) => { const b = field(igrf, q), l = up * Math.hypot(...b); return b.map((c) => c / l); };
  const add = (q, d, s) => [q[0] + s * d[0], q[1] + s * d[1], q[2] + s * d[2]];
  const step = (q, s) => { const a = go(q), b = go(add(q, a, s / 2)), c = go(add(q, b, s / 2)), d = go(add(q, c, s)); return q.map((v, i) => v + s / 6 * (a[i] + 2 * b[i] + 2 * c[i] + d[i])); };
  const rising = (q) => { const d = go(q); return d[0] * q[0] + d[1] * q[1] + d[2] * q[2]; };
  for (let i = 0; i < 4000; i++) {
    const s = 0.02 * Math.hypot(...p) , next = step(p, s);
    if (rising(next) <= 0) { // the highest point is within this step
      let a = 0, b = s;
      for (let k = 0; k < 30; k++) { const c = (a + b) / 2; if (rising(step(p, c)) > 0) a = c; else b = c; }
      p = step(p, a); break;
    }
    p = next;
    if (Math.hypot(...p) > 1e7) break;
  }
  const top = turn(axes, p), l = Math.acos(Math.sqrt(Math.min(1, (RE + BASE) / Math.hypot(...p)))), sign = -up, t = Math.atan2(top[1], top[0]);
  return [Math.cos(l) * Math.cos(t), Math.cos(l) * Math.sin(t), sign * Math.sin(l)];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await mkdir(OUT, { recursive: true });
  if (process.argv.includes('--magnetic')) {
    const igrf = readIgrf(await readFile(join(ROOT, 'test/fixtures/aurora/igrf14coeffs.txt'), 'utf8'), EPOCH), axes = dipoleAxes(igrf), step = 5, values = [];
    for (let lat = -90; lat <= 90; lat += step) for (let lon = -180; lon < 180; lon += step) values.push(...magneticDirection(igrf, axes, Math.max(-89.99, Math.min(89.99, lat)), lon).map((v) => +v.toFixed(4)));
    await writeFile(join(OUT, 'magnetic.json'), JSON.stringify({ kind: 'magnetic-directions', generator: 'scripts/build-aurora-data.mjs --magnetic', field: 'IGRF-14, ' + EPOCH + '.0', heightKm: BASE,
      note: 'Quasi-dipole coordinates as unit vectors [x, y, z] in the axes of the centred dipole, for geographic latitudes -90 to 90 and longitudes -180 to 175 (degrees), longitude first.',
      step, axes: axes.map((r) => r.map((v) => +v.toFixed(6))), values }) + '\n');
    console.log('magnetic.json', values.length / 3, 'places');
  }
  if (process.argv.includes('--kp')) {
    const file = process.argv[process.argv.indexOf('--kp') + 1], text = file ? await readFile(file, 'utf8') : await (await fetch(KP_URL)).text();
    let kp = '', first = null, last = null, definitive = null;
    for (const l of text.split(/\r?\n/)) {
      if (!l || l[0] === '#') continue;
      const c = l.trim().split(/\s+/), v = +c[7];
      if (first === null) first = c.slice(0, 3).join('-');
      if (kp.length !== Math.round(+c[5] * 8)) throw new Error('a gap before ' + l);
      kp += v < 0 ? '.' : String.fromCharCode(65 + Math.round(v * 3));   // thirds: A is 0, b is 9
      if (v >= 0) last = c.slice(0, 3).join('-') + 'T' + c[3].slice(0, 2) + ':00Z';
      if (c[9] === '1') definitive = c.slice(0, 3).join('-');
    }
    kp = kp.replace(/\.+$/, '');
    await writeFile(join(OUT, 'kp.json'), JSON.stringify({ kind: 'kp-index', generator: 'scripts/build-aurora-data.mjs --kp', source: 'Geomagnetic Observatory Niemegk, GFZ Helmholtz Centre for Geosciences', url: KP_URL,
      licence: 'CC BY 4.0', cite: 'Matzka et al. (2021), Space Weather, doi:10.1029/2020SW002641; data doi:10.5880/Kp.0001', retrieved: new Date().toISOString().slice(0, 10),
      first, lastInterval: last, definitiveUntil: definitive, note: 'One letter for each 3 hours from first, 00:00 UTC: thirds of Kp, A = 0, B = 1/3 ... [ = 26/3, \\ = 9. A dot is missing.', kp }) + '\n');
    console.log('kp.json', kp.length, 'intervals', first, last, 'definitive until', definitive);
  }
}
