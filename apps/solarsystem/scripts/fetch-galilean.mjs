// Fetch the Galilean state tables and independent off-grid Horizons fixtures.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createTimeScale } from '../src/ephemeris.mjs';
import { readFile, writeFile } from 'node:fs/promises';

const data = new URL('../data/horizons/', import.meta.url);
const manifest = JSON.parse(await readFile(new URL('manifest.json', data), 'utf8'));
const { startJdTdb: start, stopJdTdb: stop } = manifest.coverage;
const moons = JSON.parse(await readFile(new URL('moons.json', data), 'utf8'));
const retrieved = new Date().toISOString();

async function vectors(command, times, expectedJds) {
  const url = new URL('https://ssd.jpl.nasa.gov/api/horizons.api');
  const params = {
    format: 'text', COMMAND: command, CENTER: '500@599', OBJ_DATA: 'NO',
    MAKE_EPHEM: 'YES', EPHEM_TYPE: 'VECTORS', REF_PLANE: 'ECLIPTIC',
    REF_SYSTEM: 'ICRF', VEC_TABLE: '2', VEC_CORR: 'NONE', OUT_UNITS: 'AU-D',
    CSV_FORMAT: 'YES', TIME_TYPE: 'TDB', ...times,
  };
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  const { stdout } = await promisify(execFile)('curl', [
    '-fsSL', '--retry', '3', '--max-time', '180', '-A', 'AstraSolaris/1.0', url.href,
  ], { maxBuffer: 16 * 1024 * 1024 });
  const block = stdout.match(/\$\$SOE\s+([\s\S]+?)\$\$EOE/);
  if (!block) throw new Error(stdout);
  const source = stdout.match(/Target body name:.*\{source: ([^}]+)\}/)[1];
  const states = block[1].trim().split('\n').map((line) => {
    const cols = line.split(',');
    return [+cols[0], ...cols.slice(2, 8).map(Number)];
  });
  if (states.some((row) => row.length !== 7 || !row.every(Number.isFinite))) throw new Error(url.href);
  if (expectedJds && (states.length !== expectedJds.length ||
      states.some((row, index) => Math.abs(row[0] - expectedJds[index]) > 2e-9))) {
    throw new Error('Unexpected Horizons reference epochs: ' + url.href);
  }
  return { query: url.href, source, states };
}

const refs = {};
const tables = {};
for (const [i, name] of ['Io', 'Europa', 'Ganymede', 'Callisto'].entries()) {
  const moon = moons.moons.find((entry) => entry.name === name);
  const step = [0.25, 0.5, 1, 1][i];
  const first = start - 1.5 * step;
  const last = first + Math.ceil((stop - first) / step + 1) * step;
  if (!process.argv.includes('--reference') && !process.argv.includes('--contacts')) {
    const { query, source, states } = await vectors(501 + i, {
      START_TIME: 'JD' + first, STOP_TIME: 'JD' + last, STEP_SIZE: (step * 24) + ' h',
    });
    if (states.length !== 1 + (last - first) / step ||
        states.some((row, index) => row[0] !== first + index * step)) throw new Error(name + ': irregular grid');
    const bytes = Buffer.alloc(states.length * 24);
    states.forEach((row, index) => {
      for (let col = 0; col < 6; col++) bytes.writeFloatLE(row[col + 1], index * 24 + col * 4);
    });
    tables[name] = {
      name, kind: 'galilean-state-vectors', source: 'JPL Horizons API', retrieved, query,
      target: { ...moon.target, source }, center: moon.center, gm: moon.gm,
      gmQuery: moon.query, start: first, stop: last, step, packedStates: bytes.toString('base64'),
    };
    console.log(name, states.length, source);
  }
  if (process.argv.includes('--contacts')) continue;
  const dates = Array.from({ length: 32 }, (_, index) => start + (stop - start) * (index + 0.381) / 32 + 0.000123);
  const epochs = [start, ...dates, stop];
  refs[name] = await vectors(501 + i, { TLIST: epochs.join(' '), TLIST_TYPE: 'JD' }, epochs);
}
if (Object.keys(tables).length) await writeFile(new URL('galilean.json', data), JSON.stringify(tables) + '\n');
if (Object.keys(refs).length) await writeFile(new URL('../test/fixtures/horizons-galilean.json', import.meta.url),
  JSON.stringify({ retrieved, bodies: refs }, null, 2) + '\n');

const time = createTimeScale(JSON.parse(await readFile(new URL(manifest.timeScaleFile, data), 'utf8')));
const contacts = [
  ['Io', 501, 'transit', '2004-01-01T13:38Z', '2004-01-01T16:00Z'],
  ['Io', 501, 'eclipse', '2004-01-02T10:46Z', '2004-01-02T13:08Z'],
  ['Europa', 502, 'eclipse', '2011-01-01T08:40Z', '2011-01-01T11:30Z'],
  ['Europa', 502, 'transit', '2011-01-03T02:58Z', '2011-01-03T05:46Z'],
  ['Ganymede', 503, 'eclipse', '2018-01-01T11:02Z', '2018-01-01T13:14Z'],
  ['Ganymede', 503, 'transit', '2018-01-05T00:48Z', '2018-01-05T03:00Z'],
  ['Callisto', 504, 'eclipse', '2026-12-02T19:58Z', '2026-12-03T01:08Z'],
  ['Callisto', 504, 'transit', '2026-12-11T06:30Z', '2026-12-11T11:36Z'],
];
const events = [];
for (const [name, id, kind, ingress, egress] of contacts) {
  const jd = [ingress, egress].map((utc) => time.fromUnixMs(Date.parse(utc)).jdTdb);
  const times = jd.flatMap((t) => [t - 180 / 86400, t + 120 / 86400]);
  const args = { TLIST: times.join(' '), TLIST_TYPE: 'JD' };
  const moon = await vectors(id, args, times);
  const sun = await vectors(10, args, times);
  events.push({ name, kind, ingress, egress, moon, sun });
}
await writeFile(new URL('../test/fixtures/horizons-galilean-contacts.json', import.meta.url),
  JSON.stringify({ retrieved, events }, null, 2) + '\n');
