// JPL Horizons, geometric ecliptic J2000 vectors in km relative to Jupiter (500@599).
// UTC labels identify model instants, converted to TDB for the queries. No Earth light time.
// Run with node scripts/fetch-jupiter-shadows.mjs from any directory.
import { execFileSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { loadEphemerides } from '../src/ephemeris.mjs';

const dates = [
  ['2004-01-01T14:30:00Z', ['Io'], []],
  ['2026-12-01T03:45:00Z', ['Europa'], []],
  ['2026-12-01T06:33:00Z', ['Io'], []],
  ['2026-12-02T03:26:00Z', [], ['Io']],
  ['2026-12-02T17:23:00Z', ['Ganymede'], []],
  ['2026-12-02T20:26:00Z', [], ['Callisto']],
  ['2026-12-02T22:03:00Z', [], ['Europa']],
  ['2026-12-04T19:00:00Z', ['Io', 'Europa'], []],
  ['2026-12-05T18:20:24Z', [], [], 'Io'],
  ['2026-12-06T06:50:00Z', [], ['Ganymede']],
  ['2026-12-11T07:33:00Z', ['Callisto'], []],
];
const eph = await loadEphemerides(async (file) =>
  JSON.parse(await readFile(new URL('../data/horizons/' + file, import.meta.url))));
const events = dates.map(([utc, transits, eclipses, partial]) => ({
  utc, jdTdb: eph.timeScale.fromUnixMs(Date.parse(utc)).jdTdb, transits, eclipses, partial, vectors: {},
}));
const queries = {};
for (const [name, id] of Object.entries({ Sun: 10, Io: 501, Europa: 502, Ganymede: 503, Callisto: 504 })) {
  const params = new URLSearchParams({
    format: 'text', COMMAND: `'${id}'`, OBJ_DATA: "'NO'", MAKE_EPHEM: "'YES'",
    EPHEM_TYPE: "'VECTORS'", CENTER: "'500@599'", REF_PLANE: "'ECLIPTIC'",
    REF_SYSTEM: "'ICRF'", VEC_TABLE: "'1'", VEC_CORR: "'NONE'", OUT_UNITS: "'KM-S'",
    CSV_FORMAT: "'YES'", TIME_TYPE: "'TDB'", TLIST_TYPE: "'JD'",
    TLIST: events.map((event) => event.jdTdb.toFixed(9)).join(' '),
  });
  const url = 'https://ssd.jpl.nasa.gov/api/horizons.api?' + params;
  const response = execFileSync('curl', ['-fsS', '--max-time', '30', '-A', 'SolarSystem-Check/1.0', url], { encoding: 'utf8' });
  const block = /\$\$SOE\s*([\s\S]+?)\s*\$\$EOE/.exec(response);
  if (!block) throw new Error(response.slice(0, 2000));
  const rows = block[1].split('\n').map((line) => line.split(','));
  if (rows.length !== events.length) throw new Error('Unexpected Horizons row count');
  rows.forEach((row, i) => {
    if (Math.abs(Number(row[0]) - events[i].jdTdb) > 2e-9) throw new Error('Unexpected Horizons epoch');
    events[i].vectors[name] = row.slice(2, 5).map(Number);
    if (!events[i].vectors[name].every(Number.isFinite)) throw new Error('Invalid Horizons vector');
  });
  queries[name] = url;
}
const fixture = {
  retrieved: new Date().toISOString().slice(0, 10),
  convention: 'Geometric ecliptic J2000 vectors in km relative to Jupiter. Epochs are TDB with equivalent UTC labels. No Earth light time.',
  queries, events,
};
await writeFile(new URL('../test/fixtures/jupiter-shadows-reference.json', import.meta.url), JSON.stringify(fixture, null, 2) + '\n');
