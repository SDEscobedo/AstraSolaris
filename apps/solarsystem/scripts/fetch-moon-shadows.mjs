#!/usr/bin/env node
// Retrieve reference geometry for the shadows of Saturn's moons on Saturn (issue #202) and write it to
// test/fixtures/moon-shadows-reference.json. Used by scripts/verify-moon-shadows.mjs.
//
//   node scripts/fetch-moon-shadows.mjs
//
// Source: JPL Horizons API vector tables of each moon and of the Sun relative to Saturn's center
// (500@699), geometric, ecliptic of J2000.0, km, TDB.
// https://ssd-api.jpl.nasa.gov/doc/horizons.html, https://ssd.jpl.nasa.gov/horizons/manual.html
//
// Each window is sampled at a fixed step. On every orbit the moon passes once between the Sun and
// Saturn; the sample where the shadow's axis passes nearest the center of Saturn's disk is kept. The
// axis meets the flattened Saturn ('hit') or misses it ('miss'). Up to HITS and MISSES passages of each kind, evenly spread over the
// window, are stored with the numbers Horizons printed. Nothing is typed from a reference.
import { writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { loadEphemerides } from '../src/ephemeris.mjs';
import { saturnPole, shadowAxisOnSaturn } from '../src/moon-shadows.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const API = 'https://ssd.jpl.nasa.gov/api/horizons.api';
const HITS = 10, MISSES = 4;

export const WINDOWS = {
  Titan: { command: '606', start: '2024-09-01', stop: '2026-02-28', step: '1 h' },
  Rhea: { command: '605', start: '2025-04-01', stop: '2026-12-31', step: '30 m' },
  Dione: { command: '604', start: '2025-12-01', stop: '2027-08-31', step: '30 m' },
  Tethys: { command: '603', start: '2026-08-01', stop: '2028-06-30', step: '20 m' },
};

function query(command, w) {
  return `${API}?${new URLSearchParams({
    format: 'text', COMMAND: `'${command}'`, OBJ_DATA: "'NO'", MAKE_EPHEM: "'YES'", EPHEM_TYPE: "'VECTORS'",
    CENTER: "'500@699'", REF_PLANE: "'ECLIPTIC'", REF_SYSTEM: "'ICRF'", VEC_TABLE: "'1'", VEC_CORR: "'NONE'",
    OUT_UNITS: "'KM-S'", CSV_FORMAT: "'YES'", TIME_TYPE: "'TDB'",
    START_TIME: `'${w.start}'`, STOP_TIME: `'${w.stop}'`, STEP_SIZE: `'${w.step}'`,
  })}`;
}

async function table(command, w) {
  const url = query(command, w);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} for ${url}`);
  const text = await res.text();
  const start = text.indexOf('$$SOE'), end = text.indexOf('$$EOE');
  if (start < 0 || end < 0) throw new Error('No ephemeris in the response:\n' + text.slice(0, 2000));
  const header = text.slice(0, start).split('\n').filter((l) => /Target body name|Center body name/.test(l)).map((l) => l.trim());
  // CSV columns: JDTDB, calendar date, X, Y, Z.
  const rows = text.slice(start + 5, end).trim().split('\n').map((l) => {
    const c = l.split(',').map((x) => x.trim());
    return { jdTdb: Number(c[0]), date: c[1].replace('A.D. ', ''), r: [Number(c[2]), Number(c[3]), Number(c[4])] };
  });
  return { url, header, rows };
}

const spread = (list, n) => (list.length <= n ? list
  : Array.from({ length: n }, (_, k) => list[Math.round(k * (list.length - 1) / (n - 1))]));

const eph = await loadEphemerides(async (f) => JSON.parse(await readFile(join(ROOT, 'data', 'horizons', f), 'utf8')));
const out = {
  retrieved: new Date().toISOString().slice(0, 10),
  note: "JPL Horizons vectors of the moon and the Sun relative to Saturn's center (500@699): geometric, ecliptic of J2000.0, km, TDB. axisOffset: how far out the shadow's axis passes on Saturn's disk seen from the Sun (0 center, 1 limb), computed from these vectors with the drawn spheroid (src/saturn-shadow.mjs).",
  moons: {},
};
for (const [name, w] of Object.entries(WINDOWS)) {
  const moon = await table(w.command, w), sun = await table('10', w);
  const passes = [];
  let best = null;
  moon.rows.forEach((row, i) => {
    if (sun.rows[i].jdTdb !== row.jdTdb) throw new Error('rows of the moon and the Sun do not match');
    const s = sun.rows[i].r, m = row.r, d = Math.hypot(...s);
    const along = (m[0] * s[0] + m[1] * s[1] + m[2] * s[2]) / d;
    if (along <= 0) { if (best) passes.push(best); best = null; return; }
    const offset = shadowAxisOnSaturn(s, m, saturnPole(eph, row.jdTdb)).offset;
    if (!best || offset < best.axisOffset) best = { jdTdb: row.jdTdb, date: row.date, moon: m, sun: s, axisOffset: Number(offset.toFixed(4)) };
  });
  // The first and last half orbits may be cut by the window: only complete passages are kept.
  const complete = passes.slice(1);
  const hits = complete.filter((p) => p.axisOffset < 1);
  const misses = complete.filter((p) => p.axisOffset > 1.1);
  out.moons[name] = { queries: { moon: moon.url, sun: sun.url }, header: moon.header, passages: complete.length, hitsInWindow: hits.length, hits: spread(hits, HITS), misses: spread(misses, MISSES) };
  console.log(`${name}: ${complete.length} passages, ${hits.length} with the axis on Saturn (${hits[0]?.date} to ${hits.at(-1)?.date}), ${misses.length} clear misses`);
}
await writeFile(join(ROOT, 'test', 'fixtures', 'moon-shadows-reference.json'), JSON.stringify(out, null, 1) + '\n');
