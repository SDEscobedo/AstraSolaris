#!/usr/bin/env node
// Retrieve reference phase geometry for the lighting check (issue #28) and write it to
// test/fixtures/illumination-reference.json. Used by scripts/verify-illumination.mjs.
//
//   node scripts/fetch-illumination.mjs     (also run by `npm run fetch:ephemeris`)
//
// Sources (every value in the fixture comes from these responses; nothing is typed in):
//   - JPL Horizons API, observer tables, quantities 10 (Illu%: illuminated fraction of the disk)
//     and 24 (S-T-O: Sun-target-observer angle, the phase angle), for the Moon, Venus and Mercury
//     seen from Earth's center (500@399) and Earth seen from Mars's center (500@499).
//     https://ssd-api.jpl.nasa.gov/doc/horizons.html, https://ssd.jpl.nasa.gov/horizons/manual.html
//   - U.S. Naval Observatory Astronomical Applications API, primary phases of the Moon (UT):
//     https://aa.usno.navy.mil/data/api#phase
// Horizons observer quantities are apparent (corrected for light time); the model is geometric.
// The tolerances in scripts/verify-illumination.mjs account for that difference.

import { writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const API = 'https://ssd.jpl.nasa.gov/api/horizons.api';
const USNO = 'https://aa.usno.navy.mil/api/moon/phases/year';

// Model coverage is 2000-01-01..2031-01-01 TDB (data/horizons/manifest.json). Sample instants (UT
// Julian Dates) spread over it at an off-grid time of day, plus the screenshot instants below.
const SPREAD = Array.from({ length: 31 }, (_, k) => Number((2451549.3 + k * 365.2 + (k % 7) * 23.17).toFixed(4)));

// Screenshot instants (UT). The dates were chosen from Horizons and USNO output: a First Quarter
// time from USNO, a lunar crescent four days after the USNO New Moon, and a Venus crescent near the
// 2026 inferior conjunction (Horizons Illu% about 25 %).
export const SCREENSHOTS = [
  { name: 'moon-first-quarter', target: 'Moon', observer: 'Earth', utc: '2027-01-15T20:34:00Z', note: 'USNO First Quarter 2027-01-15 20:34 UT' },
  { name: 'moon-crescent', target: 'Moon', observer: 'Earth', utc: '2027-01-11T20:24:00Z', note: 'four days after the USNO New Moon of 2027-01-07 20:24 UT' },
  { name: 'venus-crescent', target: 'Venus', observer: 'Earth', utc: '2026-11-28T00:00:00Z', note: 'Venus crescent after the 2026 inferior conjunction' },
];

const TARGETS = [
  { target: 'Moon', observer: 'Earth', command: '301', center: '500@399', expect: 'Moon' },
  { target: 'Venus', observer: 'Earth', command: '299', center: '500@399', expect: 'Venus' },
  { target: 'Mercury', observer: 'Earth', command: '199', center: '500@399', expect: 'Mercury' },
  { target: 'Earth', observer: 'Mars', command: '399', center: '500@499', expect: 'Earth' },
];

const USNO_YEARS = [2001, 2027, 2030];

const unixToJd = (ms) => 2440587.5 + ms / 86400000;
const jdToIso = (jd) => new Date((jd - 2440587.5) * 86400000).toISOString();

function horizonsUrl(params) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) q.set(k, k === 'format' ? v : `'${v}'`);
  return `${API}?${q.toString()}`;
}

async function get(url, attempts = 3) {
  let last;
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'astra-solaris-illumination-fetch' } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (e) {
      last = e;
      await new Promise((r) => setTimeout(r, 2000 * (i + 1)));
    }
  }
  throw new Error(`Request failed after ${attempts} attempts: ${url}\n${last}`);
}

const MON = { Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06', Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12' };

function parseObserver(text, expect) {
  const soe = text.indexOf('$$SOE'), eoe = text.indexOf('$$EOE');
  if (soe < 0 || eoe < 0) throw new Error(`No ephemeris in Horizons response:\n${text.slice(0, 2000)}`);
  const header = text.slice(text.indexOf('*******'), soe);
  const target = (header.match(/Target body name:\s*(.+?)\s{2,}/) || [])[1];
  if (!target || !target.includes(expect)) throw new Error(`Unexpected target "${target}" (expected ${expect})`);
  const center = (header.match(/Center body name:\s*(.+?)\s{2,}/) || [])[1];
  const cols = header.split('\n').find((l) => l.includes('Date__')).split(',').map((s) => s.trim());
  const iIllu = cols.indexOf('Illu%'), iSto = cols.indexOf('S-T-O');
  if (iIllu < 0 || iSto < 0) throw new Error(`Columns not found: ${cols}`);
  const rows = text.slice(soe + 5, eoe).trim().split('\n').map((l) => l.split(',').map((s) => s.trim()));
  return {
    targetName: target, centerName: center,
    apiVersion: (text.match(/API VERSION:\s*(\S+)/) || [])[1] || null,
    ephemerisSource: (header.match(/Target body name:.*\{source:\s*([^}]+)\}/) || [])[1] || null,
    samples: rows.map((r) => {
      const m = r[0].match(/(\d{4})-(\w{3})-(\d{2}) (\d{2}:\d{2}:\d{2}\.\d+)/);
      return { utc: `${m[1]}-${MON[m[2]]}-${m[3]}T${m[4]}Z`, illuminatedPercent: Number(r[iIllu]), phaseAngleDeg: Number(r[iSto]) };
    }),
  };
}

async function main() {
  const retrieved = new Date().toISOString();
  const shotJds = SCREENSHOTS.map((s) => Number(unixToJd(Date.parse(s.utc)).toFixed(6)));

  const usno = [];
  for (const year of USNO_YEARS) {
    const url = `${USNO}?year=${year}`;
    const data = JSON.parse(await get(url));
    usno.push({
      query: url, apiVersion: data.apiversion,
      phases: data.phasedata.map((p) => ({
        phase: p.phase,
        utc: `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}T${p.time}:00Z`,
      })),
    });
    console.log(`USNO ${year}: ${data.phasedata.length} phases`);
  }
  // Also ask Horizons for the Moon at a sample of USNO phase instants.
  const phaseJds = usno.flatMap((y) => y.phases.filter((_, k) => k % 6 === 0).map((p) => Number(unixToJd(Date.parse(p.utc)).toFixed(6))));

  const horizons = [];
  for (const t of TARGETS) {
    const jds = [...SPREAD, ...shotJds, ...(t.target === 'Moon' ? phaseJds : [])];
    const url = horizonsUrl({
      format: 'text', COMMAND: t.command, CENTER: t.center, OBJ_DATA: 'NO', MAKE_EPHEM: 'YES',
      EPHEM_TYPE: 'OBSERVER', QUANTITIES: '10,24', TIME_TYPE: 'UT', TLIST: jds.join(' '), TLIST_TYPE: 'JD',
      CSV_FORMAT: 'YES', EXTRA_PREC: 'YES',
    });
    const r = parseObserver(await get(url), t.expect);
    horizons.push({ target: t.target, observer: t.observer, query: url, ...r });
    console.log(`Horizons ${t.target} from ${t.observer}: ${r.samples.length} samples`);
  }

  const fixture = {
    retrieved,
    note: 'Reference phase geometry. Horizons observer quantities 10 (Illu%) and 24 (S-T-O, degrees) are apparent, light-time corrected, at UT instants; USNO primary phase times are UT, rounded to the minute.',
    sources: {
      horizons: 'https://ssd.jpl.nasa.gov/horizons/manual.html',
      usno: 'https://aa.usno.navy.mil/data/api#phase',
    },
    screenshots: SCREENSHOTS.map((s, k) => ({ ...s, jdUt: shotJds[k] })),
    horizons,
    usno,
  };
  await mkdir(join(ROOT, 'test', 'fixtures'), { recursive: true });
  await writeFile(join(ROOT, 'test', 'fixtures', 'illumination-reference.json'), JSON.stringify(fixture, null, 1) + '\n');
  console.log(`wrote test/fixtures/illumination-reference.json (${jdToIso(SPREAD[0]).slice(0, 10)} .. ${jdToIso(SPREAD.at(-1)).slice(0, 10)})`);
}

main().catch((e) => { console.error(e); process.exit(1); });
