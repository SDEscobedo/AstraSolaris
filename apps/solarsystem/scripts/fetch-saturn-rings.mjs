#!/usr/bin/env node
// Retrieve reference geometry for Saturn's ring shadows (issue #192) and write it to
// test/fixtures/saturn-rings-reference.json. Used by scripts/verify-saturn-shadow.mjs.
//
//   node scripts/fetch-saturn-rings.mjs
//
// Source: JPL Horizons API observer tables of Saturn (699) seen from the Sun's center (500@10),
// quantity 15, "SunSub-LON SunSub-LAT": the planetodetic latitude of the point below the Sun on
// Saturn's reference ellipsoid, relative to Saturn's dynamical equator, which is the ring plane.
// Times are TT (TIME_TYPE TT), which differs from the model's TDB by less than 2 ms.
// https://ssd-api.jpl.nasa.gov/doc/horizons.html, https://ssd.jpl.nasa.gov/horizons/manual.html
//
// Three tables: a grid every 120 days over the model's Saturn data (2000-2031), and daily rows
// around the two ring-plane crossings by the Sun in that span (2009 and 2025), so the check can find
// the equinox, when Saturn's shadow on the rings shrinks to a line. The windows were chosen by
// looking for the change of sign in the grid, not typed from a reference.

import { writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const API = 'https://ssd.jpl.nasa.gov/api/horizons.api';

export const TABLES = {
  grid: { start: '2000-01-15', stop: '2031-01-15', step: '120 d' },
  equinox2009: { start: '2009-06-01', stop: '2009-10-31', step: '1 d' },
  equinox2025: { start: '2025-03-01', stop: '2025-07-31', step: '1 d' },
};

function query(t) {
  const p = new URLSearchParams({
    format: 'text', COMMAND: "'699'", OBJ_DATA: "'NO'", MAKE_EPHEM: "'YES'", EPHEM_TYPE: "'OBSERVER'",
    CENTER: "'500@10'", QUANTITIES: "'15'", START_TIME: `'${t.start}'`, STOP_TIME: `'${t.stop}'`,
    STEP_SIZE: `'${t.step}'`, TIME_TYPE: "'TT'", CAL_FORMAT: "'JD'", ANG_FORMAT: "'DEG'", EXTRA_PREC: "'YES'", CSV_FORMAT: "'YES'",
  });
  return `${API}?${p.toString()}`;
}

async function table(t) {
  const url = query(t);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} for ${url}`);
  const text = await res.text();
  const start = text.indexOf('$$SOE'), end = text.indexOf('$$EOE');
  if (start < 0 || end < 0) throw new Error('No ephemeris in the response:\n' + text.slice(0, 2000));
  const header = text.slice(0, start).split('\n')
    .filter((l) => /Target body name|Center body name|Target radii|Target pole|Ephemeris \/|Date_*JDTT|Time/.test(l)).map((l) => l.trim());
  // CSV columns: JD (TT), solar presence, lunar presence, SunSub-LON, SunSub-LAT.
  const rows = text.slice(start + 5, end).trim().split('\n').map(function (l) {
    const c = l.split(',').map((x) => x.trim());
    return { jdTt: Number(c[0]), subLonDeg: Number(c[3]), subLatDeg: Number(c[4]) };
  });
  return { query: url, header: header, rows: rows };
}

const out = {
  retrieved: new Date().toISOString().slice(0, 10),
  note: 'JPL Horizons observer tables of Saturn (699) from the Sun center (500@10), quantity 15: apparent planetodetic sub-solar longitude and latitude on Saturn. Latitude is relative to the dynamical equator (the ring plane). The model is geometric.',
  tables: {},
};
for (const [name, t] of Object.entries(TABLES)) out.tables[name] = await table(t);
await writeFile(join(ROOT, 'test', 'fixtures', 'saturn-rings-reference.json'), JSON.stringify(out, null, 2) + '\n');
console.log('Wrote ' + Object.entries(out.tables).map(([k, v]) => k + ' ' + v.rows.length).join(', ') + ' rows to test/fixtures/saturn-rings-reference.json');
