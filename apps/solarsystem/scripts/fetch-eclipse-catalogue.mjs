#!/usr/bin/env node
// Retrieve NASA's eclipse catalogues for the dates the model covers and write
// test/fixtures/eclipse-catalogue.json, used by scripts/verify-eclipse.mjs (issue #176).
//
//   node scripts/fetch-eclipse-catalogue.mjs
//
// Sources (Fred Espenak, NASA GSFC; the pages grant permission to reproduce the data with the
// acknowledgment kept below):
//   https://eclipse.gsfc.nasa.gov/SEcat5/SE2001-2100.html  solar eclipses, 2001-2100
//   https://eclipse.gsfc.nasa.gov/LEcat5/LE2001-2100.html  lunar eclipses, 2001-2100
// Kept for each eclipse inside the model's coverage (2000-01-01 to 2031-01-01 TDB): catalogue
// number, calendar date, time of greatest eclipse (TD), eclipse type and gamma, as printed.

import { writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCES = {
  solar: 'https://eclipse.gsfc.nasa.gov/SEcat5/SE2001-2100.html',
  lunar: 'https://eclipse.gsfc.nasa.gov/LEcat5/LE2001-2100.html',
};
const LAST_YEAR = 2030; // the model's tables end on 2031-01-01 TDB

async function get(url) {
  for (let i = 0; i < 4; i++) {
    try {
      const res = await fetch(url);
      if (res.ok) return await res.text();
      console.error(`${url}: HTTP ${res.status}`);
    } catch (e) { console.error(`${url}: ${e.message}`); }
    await new Promise((r) => setTimeout(r, 3000 * (i + 1)));
  }
  throw new Error(`could not read ${url}`);
}

// A catalogue row: number, year, month, day, TD of greatest eclipse, delta T, lunation, Saros,
// type, QLE/QSE, gamma, then columns this check does not use.
const ROW = /^(\d{5})\s+(\d{4}) (\w{3}) (\d\d)\s+(\d\d:\d\d:\d\d)\s+(-?\d+)\s+(-?\d+)\s+(\d+)\s+(\S+)\s+(\S+)\s+(-?\d+\.\d+)/;

function parse(html) {
  const text = html.replace(/<[^>]*>/g, '');
  const rows = [];
  for (const line of text.split('\n')) {
    const m = ROW.exec(line);
    if (!m || Number(m[2]) > LAST_YEAR) continue;
    rows.push({ number: m[1], date: `${m[2]} ${m[3]} ${m[4]}`, greatestTd: m[5], deltaT: Number(m[6]), type: m[9], gamma: Number(m[11]), line: line.trim() });
  }
  return rows;
}

const out = {
  retrieved: new Date().toISOString(),
  acknowledgment: 'Eclipse Predictions by Fred Espenak (NASA\'s GSFC) [solar]; Eclipse Predictions by Fred Espenak and Jean Meeus (NASA\'s GSFC) [lunar]',
  note: 'Rows of the NASA eclipse catalogues from 2001 to 2030, as printed (line), with the fields the check uses. Times of greatest eclipse are Terrestrial Dynamical Time (TD). Gamma is the distance of the shadow axis from Earth\'s center (solar) or of the Moon\'s center from the axis of Earth\'s shadow (lunar), in Earth equatorial radii. The lunar catalogue enlarges Earth\'s shadow by Danjon\'s method.',
};
for (const [kind, url] of Object.entries(SOURCES)) {
  const rows = parse(await get(url));
  if (rows.length < 60) throw new Error(`${kind}: only ${rows.length} rows parsed from ${url}`);
  out[kind] = { source: url, rows };
  console.log(`${kind}: ${rows.length} eclipses to ${LAST_YEAR} (${rows[0].date} to ${rows[rows.length - 1].date})`);
}
await writeFile(join(ROOT, 'test/fixtures/eclipse-catalogue.json'), JSON.stringify(out, null, 1) + '\n');
console.log('wrote test/fixtures/eclipse-catalogue.json');
