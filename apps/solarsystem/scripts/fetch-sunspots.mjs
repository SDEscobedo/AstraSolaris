#!/usr/bin/env node
// Sunspot filter data: the daily Solar Region Summaries (SRS) of NOAA/SWPC and the U.S. Air Force,
// from the archive kept by NOAA's National Centers for Environmental Information (NCEI).
//
//   node scripts/fetch-sunspots.mjs [--from 1996] [--to 2026]
//
// Downloads one SRS per issue date, parses Section I (src/sunspots.mjs) and writes
// data/sunspots/YYYY.json (lists by the day their locations are valid at 24:00 UTC) and
// data/sunspots/index.json (coverage, counts, SHA-256 of each year file). It also copies a few
// raw reports to test/fixtures/sunspots/ for scripts/verify-sunspots.mjs.
//
// SRS products are works of the U.S. Government (NOAA and the U.S. Air Force) and are in the public
// domain. Credit: "Solar Region Summary: NOAA Space Weather Prediction Center and U.S. Air Force,
// archived by NOAA NCEI."
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSrs, packRegion } from '../src/sunspots.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'data', 'sunspots');
const FIXTURES = join(ROOT, 'test', 'fixtures', 'sunspots');
export const SOURCE = 'https://www.ngdc.noaa.gov/stp/space-weather/swpc-products/daily_reports/solar_region_summaries/';
const urlFor = (y, m, d) => `${SOURCE}${y}/${m}/${y}${m}${d}SRS.txt`;
// Issue dates kept as raw fixtures: the first year, a large group (2003 Oct 29, 2014 Oct 25,
// 2024 May 10), solar minimum (2019 Jun 1) and a recent report.
export const FIXTURE_DAYS = ['1996-06-15', '2001-11-01', '2003-10-29', '2014-10-25', '2019-06-01', '2024-05-10', '2026-01-01'];

const arg = (name, dflt) => { const i = process.argv.indexOf(name); return i > 0 ? Number(process.argv[i + 1]) : dflt; };
const FROM = arg('--from', 1996);
const TO = arg('--to', new Date().getUTCFullYear());
const CONCURRENCY = 6;

async function get(url) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url);
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (e) {
      if (attempt >= 4) throw new Error(`${url}: ${e.message}`);
      await new Promise((r) => setTimeout(r, 1000 * attempt));
    }
  }
}

const today = new Date().toISOString().slice(0, 10);
const issueDays = [];
for (let t = Date.UTC(FROM, 0, 1); t <= Date.UTC(TO, 11, 31); t += 86400000) {
  const day = new Date(t).toISOString().slice(0, 10);
  if (day > today) break;
  issueDays.push(day);
}

const lists = {};          // valid day -> { issued, rows }
const missing = [];        // issue days with no file in the archive
const unreadable = [];     // issue days whose file could not be parsed
const excluded = [];       // rows left out as misprints
const MAX_LATITUDE = 60;
mkdirSync(FIXTURES, { recursive: true });
let next = 0, done = 0;
async function worker() {
  while (next < issueDays.length) {
    const day = issueDays[next++];
    const [y, m, d] = day.split('-');
    const text = await get(urlFor(y, m, d));
    if (++done % 500 === 0) console.log(`  ${done}/${issueDays.length}`);
    if (text === null) { missing.push(day); continue; }
    if (FIXTURE_DAYS.includes(day)) writeFileSync(join(FIXTURES, `${y}${m}${d}SRS.txt`), text);
    let srs;
    try { srs = parseSrs(text); } catch (e) { unreadable.push(`${day}: ${e.message}`); continue; }
    // Sunspot groups lie within about 50 degrees of the equator. A row printed beyond 60 degrees
    // is a misprint in the report (for example "S89E21" on 2005 Aug 31): it is left out and listed.
    const kept = srs.regions.filter((r) => {
      if (Math.abs(r.lat) <= MAX_LATITUDE) return true;
      excluded.push(`${srs.valid}: region ${r.n} printed at latitude ${r.lat}`);
      return false;
    });
    const prev = lists[srs.valid];
    // Two reports for one valid day (a re-issue): keep the later issue.
    if (!prev || prev.issued < srs.issued) lists[srs.valid] = { issued: srs.issued, rows: kept.map(packRegion) };
  }
}
console.log(`Fetching ${issueDays.length} reports, ${FROM} to ${TO}, from ${SOURCE}`);
await Promise.all(Array.from({ length: CONCURRENCY }, worker));

mkdirSync(OUT, { recursive: true });
const retrieved = new Date().toISOString();
const byYear = {};
for (const day of Object.keys(lists).sort()) {
  const y = day.slice(0, 4);
  (byYear[y] = byYear[y] || {})[day] = lists[day].rows;
}
const files = {};
let regionCount = 0;
for (const [y, days] of Object.entries(byYear)) {
  const body = JSON.stringify({ year: Number(y), days: days }) + '\n';
  writeFileSync(join(OUT, `${y}.json`), body);
  files[y] = { file: `${y}.json`, days: Object.keys(days).length, sha256: createHash('sha256').update(body).digest('hex') };
  for (const rows of Object.values(days)) regionCount += rows.length;
}
const validDays = Object.keys(lists).sort();
const index = {
  kind: 'Sunspot groups of the daily Solar Region Summary, Section I (sunspot filter)',
  generator: 'node scripts/fetch-sunspots.mjs',
  source: SOURCE + 'YYYY/MM/YYYYMMDDSRS.txt',
  producer: 'NOAA Space Weather Prediction Center and U.S. Air Force (joint USAF/NOAA Solar Region Summary), archived by NOAA NCEI',
  licence: 'Public domain (work of the U.S. Government)',
  credit: 'Solar Region Summary: NOAA Space Weather Prediction Center and U.S. Air Force, archived by NOAA NCEI',
  retrieved: retrieved,
  columns: 'days[YYYY-MM-DD] = rows valid at 24:00 UTC of that day: [region number (as printed, 4 digits), heliographic latitude deg (north +), Carrington longitude deg, area (millionths of the solar hemisphere, corrected for foreshortening)]',
  first: validDays[0],
  last: validDays[validDays.length - 1],
  years: files,
  counts: { lists: validDays.length, regions: regionCount, missingIssueDays: missing.length, unreadable: unreadable.length, excludedRows: excluded.length },
  missingIssueDays: missing.sort(),
  unreadable: unreadable.sort(),
  excludedRows: excluded.sort(),
  excludedRule: `rows printed beyond ${MAX_LATITUDE} degrees of latitude (misprints; sunspot groups lie within about 50 degrees)`,
};
writeFileSync(join(OUT, 'index.json'), JSON.stringify(index, null, 2) + '\n');
console.log(`Wrote ${validDays.length} lists (${index.first} to ${index.last}), ${regionCount} groups; ${missing.length} issue days missing, ${unreadable.length} unreadable, ${excluded.length} rows left out.`);
