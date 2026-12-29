#!/usr/bin/env node
// Builds data/station/orbits.bin, the past orbits of the ISS (issue #224, docs/station.md).
//
//   node scripts/build-station-history.mjs <cache folder> [largest error in km, 2]
//
// Downloads the station's hourly states since its launch from JPL Horizons (target -125544, one year per
// request, one request at a time, kept in the cache folder; delete the last year's file to extend the
// table) and fits SGP4 element sets to them. Each set covers as many hours as it can within the largest
// error, so that a new one starts at every engine burn. Not part of the build or the tests.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { sgp4 } from 'satellite.js';
import { parseElements } from '../src/station-orbit.mjs';
import { temeToEcliptic } from '../src/orientation.mjs';
import { COLUMNS, setToTle } from '../src/station-history.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..'), OUT = join(ROOT, 'data/station/orbits.bin');
const FIRST = '1998-11-20 07:00';                    // 20 minutes after the launch of Zarya
const HOUR = 3600000, MU = 398600.8, DEG = Math.PI / 180, LONGEST = 240;

async function download(cache) {
  mkdirSync(cache, { recursive: true });
  const today = new Date(), last = today.toISOString().slice(0, 13).replace('T', ' ') + ':00';
  for (let y = 1998; y <= today.getUTCFullYear(); y++) {
    const file = join(cache, y + '.txt');
    if (existsSync(file) && readFileSync(file, 'utf8').includes('$$EOE')) continue;
    const q = { format: 'text', COMMAND: "'-125544'", OBJ_DATA: "'YES'", EPHEM_TYPE: "'VECTORS'", CENTER: "'500@399'", REF_PLANE: "'ECLIPTIC'", OUT_UNITS: "'KM-S'",
      VEC_TABLE: "'2'", VEC_LABELS: "'NO'", CSV_FORMAT: "'YES'", TIME_TYPE: "'UT'", STEP_SIZE: "'1h'",
      START_TIME: `'${y === 1998 ? FIRST : y + '-01-01'}'`, STOP_TIME: `'${y === today.getUTCFullYear() ? last : y + 1 + '-01-01'}'` };
    const res = await fetch('https://ssd.jpl.nasa.gov/api/horizons.api?' + new URLSearchParams(q)), text = await res.text();
    if (!res.ok || !text.includes('$$EOE')) throw new Error(`Horizons, ${y}: ${text.slice(0, 400)}`);
    writeFileSync(file, text); console.log(y, 'downloaded');
  }
}

/** Hourly states of a file, turned to the frame of SGP4: { hour, r, v }. */
function readStates(file) {
  const text = readFileSync(file, 'utf8');
  return text.slice(text.indexOf('$$SOE') + 6, text.indexOf('$$EOE')).trim().split('\n').map((line) => {
    const f = line.split(','), jd = Number(f[0]), hour = Math.round((jd - 2440587.5) * 24);
    const axes = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((a) => temeToEcliptic(a, jd + 69.184 / 86400));
    const turn = (k) => axes.map((a) => a[0] * Number(f[k]) + a[1] * Number(f[k + 1]) + a[2] * Number(f[k + 2]));
    return { hour, r: turn(2), v: turn(5) };
  });
}

// Unknowns: inclination, node, e cos w, e sin w, w + M (degrees), revolutions per day, B*.
const STEP = [0.01, 0.01, 1e-5, 1e-5, 0.01, 2e-4, 1e-4];
const turn360 = (x) => ((Math.round(x * 1e4) % 3600000) + 3600000) % 3600000;
function toSet(p, epoch) {
  const w = Math.atan2(p[3], p[2]) / DEG;
  return { epoch, inclination: Math.round(p[0] * 1e4), node: turn360(p[1]), eccentricity: Math.round(Math.hypot(p[2], p[3]) * 1e7), perigee: turn360(w), anomaly: turn360(p[4] - w), motion: Math.round(p[5] * 1e8), drag: Math.round(p[6] * 1e9) };
}
function positions(p, states, n) {
  const e = parseElements(setToTle(toSet(p, states[0].hour)));
  if (!e) return null;
  const out = new Float64Array(3 * n);
  for (let i = 0; i < n; i++) {
    const s = sgp4(e.satrec, (states[i].hour - states[0].hour) * 60);
    if (!s || !s.position) return null;
    out[3 * i] = s.position.x; out[3 * i + 1] = s.position.y; out[3 * i + 2] = s.position.z;
  }
  return out;
}
function osculating({ r, v }) {
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const R = Math.hypot(...r), h = cross(r, v), a = 1 / (2 / R - dot(v, v) / MU), node = Math.atan2(h[0], -h[1]);
  const along = [Math.cos(node), Math.sin(node), 0], up = cross(h.map((x) => x / Math.hypot(...h)), along);
  const u = Math.atan2(dot(r, up), dot(r, along));                       // a circle is near enough to start from
  return [Math.acos(h[2] / Math.hypot(...h)) / DEG, node / DEG, 1e-4, 1e-4, u / DEG, Math.sqrt(MU / a ** 3) * 86400 / (2 * Math.PI), 1e-4];
}
function solve(A, b) {
  const n = b.length;
  for (let i = 0; i < n; i++) {
    let k = i; for (let j = i + 1; j < n; j++) if (Math.abs(A[j][i]) > Math.abs(A[k][i])) k = j;
    [A[i], A[k]] = [A[k], A[i]]; [b[i], b[k]] = [b[k], b[i]];
    for (let j = i + 1; j < n; j++) { const f = A[j][i] / A[i][i]; for (let c = i; c < n; c++) A[j][c] -= f * A[i][c]; b[j] -= f * b[i]; }
  }
  for (let i = n - 1; i >= 0; i--) { for (let c = i + 1; c < n; c++) b[i] -= A[i][c] * b[c]; b[i] /= A[i][i]; }
  return b;
}
/** Least squares over the first n states. Returns { p, worst (km) }. */
function fit(states, n, start, drag) {
  let p = start.slice(), best = null;
  for (let round = 0; round < 12; round++) {
    const at = positions(p, states, n);
    if (!at) break;
    let worst = 0;
    const d = at.map((x, i) => states[(i / 3) | 0].r[i % 3] - x);
    for (let i = 0; i < n; i++) worst = Math.max(worst, Math.hypot(d[3 * i], d[3 * i + 1], d[3 * i + 2]));
    if (best && worst > best.worst * 0.999) { if (round > 3) break; }
    if (!best || worst < best.worst) best = { p: p.slice(), worst };
    const J = STEP.map((s, k) => { const q = p.slice(); q[k] += s; const x = positions(q, states, n); return x && x.map((y, i) => (y - at[i]) / s); });
    if (J.some((x) => !x)) break;
    const A = J.map((a) => J.map((b) => { let s = 0; for (let i = 0; i < 3 * n; i++) s += a[i] * b[i]; return s; }));
    const b = J.map((a) => { let s = 0; for (let i = 0; i < 3 * n; i++) s += a[i] * d[i]; return s; });
    const hold = (0.3 / 1e-4) ** 2; A[6][6] += hold; b[6] += hold * (drag - p[6]);     // B* stays near its last value unless the states say otherwise
    p = solve(A, b).map((x, k) => p[k] + x);
    p[6] = Math.max(-0.02, Math.min(0.02, p[6]));
  }
  return best || { p: start, worst: Infinity };
}

function fitYear(states, limit) {
  const sets = [];
  let drag = 1e-4, worst = 0;
  for (let i = 0; i < states.length - 1;) {
    const rest = states.slice(i, i + LONGEST + 1), most = rest.length;
    let seed = fit(rest, Math.min(3, most), osculating(rest[0]), drag), n = Math.min(3, most);
    if (seed.worst > limit) { seed = fit(rest, 2, osculating(rest[0]), drag); n = 2; }      // a jump in the trajectory within 2 hours
    let good = seed, bad = most + 1;
    for (let next = n < 3 ? n : Math.min(13, most); next > n && next < bad;) {
      const f = fit(rest, next, good.p, drag);
      if (f.worst <= limit) { good = f; n = next; } else bad = next;
      next = bad > most ? Math.min(most, 2 * n) : (n + bad) >> 1;
      if (next === n) break;
    }
    sets.push(toSet(good.p, rest[0].hour)); worst = Math.max(worst, good.worst);
    if (n > 12) drag = good.p[6];
    i += n - 1;
  }
  return { sets, worst };
}

if (!isMainThread) {
  const states = readStates(workerData.file);
  parentPort.postMessage(Object.assign(fitYear(states, workerData.limit), { end: states[states.length - 1].hour }));
} else {
  const cache = process.argv[2], limit = Number(process.argv[3] || 2);
  if (!cache) { console.error('usage: node scripts/build-station-history.mjs <cache folder> [largest error in km]'); process.exit(2); }
  await download(cache);
  const years = Array.from({ length: new Date().getUTCFullYear() - 1997 }, (_, i) => 1998 + i), results = {}, queue = years.slice().reverse();
  await Promise.all(Array.from({ length: Math.max(1, Math.min(12, availableParallelism() - 2)) }, async () => {
    while (queue.length) {
      const y = queue.pop();
      results[y] = await new Promise((ok, no) => { const w = new Worker(fileURLToPath(import.meta.url), { workerData: { file: join(cache, y + '.txt'), limit } }); w.on('message', ok); w.on('error', no); });
      console.log(y, results[y].sets.length, 'sets, largest error', results[y].worst.toFixed(1), 'km');
    }
  }));
  const sets = years.flatMap((y) => results[y].sets), buffer = Buffer.alloc(12 + 32 * sets.length);
  buffer.write('ISS1', 0, 'latin1'); buffer.writeUInt32LE(sets.length, 4); buffer.writeUInt32LE(results[years[years.length - 1]].end, 8);
  COLUMNS.forEach((name, k) => sets.forEach((s, i) => buffer.writeInt32LE(s[name], 12 + 4 * (k * sets.length + i))));
  mkdirSync(dirname(OUT), { recursive: true }); writeFileSync(OUT, buffer);
  console.log(sets.length, 'sets,', buffer.length, 'bytes');
}
