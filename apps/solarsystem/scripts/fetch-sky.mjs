// Issue #113. Fetch the Yale Bright Star Catalogue, 5th revised edition (Hoffleit & Warren 1991,
// CDS catalogue V/50) from VizieR and write the compact star file that the Celestial Sphere page
// draws (data/sky/bsc5.json). The VizieR answer itself is kept, gzipped and unchanged, as
// test/fixtures/sky/bsc5-asu.tsv.gz, so that scripts/verify-sky.mjs can check the JSON against it.
//
//   node scripts/fetch-sky.mjs             query VizieR, then write the JSON
//   node scripts/fetch-sky.mjs --offline   rebuild the JSON from the stored answer
//   node scripts/fetch-sky.mjs --horizons  fetch the JPL Horizons azimuths, elevations and local
//                                          sidereal times that the test compares with
//
// The CDS VizieR service at cdsarc.cds.unistra.fr sends catalogue requests to its mirror at
// vizier.idia.ac.za, which serves the same catalogue (the answer names CDS as publisher).
import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { gzipSync, gunzipSync } from 'node:zlib';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BSC_QUERY, parseAsuTsv, buildStars } from './bsc-catalogue.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURES = join(ROOT, 'test', 'fixtures', 'sky');
const RAW = join(FIXTURES, 'bsc5-asu.tsv.gz');
const OUT = join(ROOT, 'data', 'sky', 'bsc5.json');

const QUERY = BSC_QUERY;

async function get(url) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return await res.text();
    } catch (err) {
      if (attempt === 6) throw err;
      await new Promise((r) => setTimeout(r, 3000 * attempt));
    }
  }
}

if (process.argv.includes('--horizons')) {
  await fetchHorizons();
  process.exit(0);
}

const offline = process.argv.includes('--offline');
const text = offline ? gunzipSync(await readFile(RAW)).toString('utf8') : await get(QUERY);
await mkdir(FIXTURES, { recursive: true });
await mkdir(dirname(OUT), { recursive: true });
if (!offline) await writeFile(RAW, gzipSync(Buffer.from(text, 'utf8'), { level: 9 }));
const retrieved = offline ? JSON.parse(await readFile(OUT, 'utf8')).retrieved : new Date().toISOString();
const { meta, rows } = parseAsuTsv(text);
const info = (key) => { const l = meta.find((m) => m.startsWith('#INFO\t' + key + '=')); return l ? l.split('\t')[1].slice(key.length + 1).trim() : null; };
const stars = buildStars(rows);
const out = {
  kind: 'Yale Bright Star Catalogue, 5th revised edition: positions, magnitudes and names for the Celestial Sphere (issue #113)',
  generator: 'node scripts/fetch-sky.mjs',
  catalogue: 'V/50 Bright Star Catalogue, 5th Revised Ed. (Hoffleit+, 1991)',
  citation: 'Hoffleit, D. and Warren, W. H., Jr., The Bright Star Catalogue, 5th Revised Edition (Preliminary Version), Yale University Observatory (1991); CDS catalogue V/50, publisher CDS, https://cdsarc.cds.unistra.fr/viz-bin/cat/V/50',
  query: QUERY,
  retrieved,
  sha256: createHash('sha256').update(text).digest('hex'),
  licence: info('rights_uri'),
  rowsInCatalogue: rows.length,
  rowsWithoutPosition: rows.length - stars.length,
  frame: 'Equinox J2000, epoch 2000.0, FK5 system, used as the ICRF',
  columns: ['HR', 'raDeg', 'decDeg', 'Vmag', 'pmRaArcsecPerYear', 'pmDecArcsecPerYear', 'spectralClass', 'flamsteed', 'bayer', 'constellation'],
  notes: [
    'pmRaArcsecPerYear is the catalogue column pmRA ("Annual proper motion in RA J2000, FK5 system", arcsec/yr). It is applied as an angle on the sky, that is as the RA rate times cos(Dec).',
    'spectralClass is the first letter of the catalogue spectral type; the page uses it only to tint the stars.',
    'bayer is the three-letter abbreviation of the Greek letter used by the catalogue (Alp, Bet, ...), followed by its superscript number if any.',
  ],
  stars,
};
await writeFile(OUT, JSON.stringify(out) + '\n');
console.log(`${stars.length} stars written to data/sky/bsc5.json (${rows.length} rows, ${rows.length - stars.length} without a position)`);

// Azimuth and elevation (airless, apparent) and the local apparent sidereal time of planets seen
// from a few places on Earth, with their astrometric ICRF right ascension and declination, from
// JPL Horizons. The test turns the astrometric direction into azimuth and elevation with the page's
// formulas and compares.
async function fetchHorizons() {
  // Times in increasing order: Horizons lists a time list in time order.
  const SITES = [
    { name: 'Recife', lon: -34.877, lat: -8.054, altKm: 0.01, utc: ['2026-12-14 23:00', '2027-06-21 03:30', '2099-09-01 01:00'] },
    { name: 'Mauna Kea', lon: -155.4681, lat: 19.8207, altKm: 4.2, utc: ['2005-06-01 08:00', '2030-01-15 12:00'] },
    { name: 'Madrid', lon: -3.7038, lat: 40.4168, altKm: 0.65, utc: ['1905-03-01 22:00', '1990-10-05 04:00', '2026-03-20 22:00'] },
    { name: 'Tromso', lon: 18.9553, lat: 69.6492, altKm: 0.0, utc: ['2040-01-15 18:00'] },
    { name: 'Sydney', lon: 151.2093, lat: -33.8688, altKm: 0.05, utc: ['2012-08-01 10:00', '2075-04-10 14:00'] },
  ];
  const TARGETS = [['Mars', '499'], ['Jupiter', '599'], ['Saturn', '699'], ['Uranus', '799'], ['Neptune', '899']];
  const API = 'https://ssd.jpl.nasa.gov/api/horizons.api?';
  const quoted = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, `'${v}'`]));
  const rowsOf = (t) => t.split('$$SOE')[1].split('$$EOE')[0].trim().split('\n').map((l) => l.split(',').map((x) => x.trim()));
  const res = {
    kind: 'JPL Horizons azimuth, elevation and local apparent sidereal time for the Celestial Sphere check (issue #113)',
    generator: 'node scripts/fetch-sky.mjs --horizons',
    retrieved: new Date().toISOString(),
    columns: 'utc, raIcrfDeg, decIcrfDeg (astrometric), azimuthDeg (from north through east), elevationDeg (apparent, airless), lastHours (local apparent sidereal time)',
    sites: [],
  };
  for (const site of SITES) {
    const entry = { name: site.name, lon: site.lon, lat: site.lat, altKm: site.altKm, targets: {} };
    for (const [name, command] of TARGETS) {
      const params = {
        COMMAND: command, CENTER: 'coord@399', COORD_TYPE: 'GEODETIC', SITE_COORD: `${site.lon},${site.lat},${site.altKm}`,
        MAKE_EPHEM: 'YES', EPHEM_TYPE: 'OBSERVER', QUANTITIES: '1,4,7', TLIST_TYPE: 'JD', TIME_TYPE: 'UT',
        TLIST: site.utc.map((u) => String(Date.parse(u.replace(' ', 'T') + ':00Z') / 86400000 + 2440587.5)).join(' '), OBJ_DATA: 'NO', CSV_FORMAT: 'YES', ANG_FORMAT: 'DEG',
        EXTRA_PREC: 'YES', APPARENT: 'AIRLESS',
      };
      const url = API + new URLSearchParams(Object.assign({ format: 'text' }, quoted(params))).toString();
      const t = await get(url);
      entry.targets[name] = {
        command,
        query: url,
        samples: rowsOf(t).map((r, i) => {
          const expected = new Date(Date.parse(site.utc[i].replace(' ', 'T') + ':00Z'));
          const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
          const label = `${expected.getUTCFullYear()}-${months[expected.getUTCMonth()]}-${String(expected.getUTCDate()).padStart(2, '0')}`;
          if (!r[0].startsWith(label)) throw new Error(`Horizons row ${r[0]} is not ${site.utc[i]}`);
          return {
            utc: site.utc[i], horizonsDate: r[0], raIcrfDeg: Number(r[3]), decIcrfDeg: Number(r[4]),
            azimuthDeg: Number(r[5]), elevationDeg: Number(r[6]), lastHours: Number(r[7]),
          };
        }),
      };
    }
    res.sites.push(entry);
    console.log(site.name);
  }
  await mkdir(FIXTURES, { recursive: true });
  await writeFile(join(FIXTURES, 'horizons-altaz.json'), JSON.stringify(res, null, 2) + '\n');
}
