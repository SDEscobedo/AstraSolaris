// Issue #116. Fetch NAIF's generic planetary constants kernel (pck00011.tpc, the IAU WGCCRE 2015
// rotation models, Archinal et al. 2018) and write the rotation models of the bodies this model
// draws to data/orientation/iau-rotation.json. The kernel itself is kept, unchanged, as
// test/fixtures/orientation/pck00011.tpc, so that scripts/verify-orientation.mjs can check the
// JSON against it.
//
//   node scripts/fetch-orientation.mjs            download the kernel, then write the JSON
//   node scripts/fetch-orientation.mjs --offline  rebuild the JSON from the stored kernel
//   node scripts/fetch-orientation.mjs --horizons fetch the Horizons sub-observer points that the
//                                                 test compares with (test/fixtures/orientation/)
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseKernel, kernelBodyNames } from './pck-kernel.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const URL = 'https://naif.jpl.nasa.gov/pub/naif/generic_kernels/pck/pck00011.tpc';
const KERNEL = join(ROOT, 'test', 'fixtures', 'orientation', 'pck00011.tpc');
const OUT = join(ROOT, 'data', 'orientation', 'iau-rotation.json');

async function download() {
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const res = await fetch(URL);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return await res.text();
    } catch (err) {
      if (attempt === 4) throw err;
      await new Promise((r) => setTimeout(r, 2000 * attempt));
    }
  }
}

if (process.argv.includes('--horizons')) {
  await fetchSubObserver();
  process.exit(0);
}

const offline = process.argv.includes('--offline');
const text = offline ? await readFile(KERNEL, 'utf8') : await download();
if (!offline) await writeFile(KERNEL, text);
const retrieved = offline ? JSON.parse(await readFile(OUT, 'utf8')).retrieved : new Date().toISOString();
const vars = parseKernel(text);
const names = kernelBodyNames(text);

// Bodies the model draws: the Sun, every tabulated body and every element moon.
const readJson = async (p) => JSON.parse(await readFile(p, 'utf8'));
const manifest = await readJson(join(ROOT, 'data', 'horizons', 'manifest.json'));
const moons = await readJson(join(ROOT, 'data', 'horizons', manifest.moons));
const drawn = ['Sun']
  .concat(manifest.tabulated.map((t) => t.name).filter((n) => !/Barycenter$/.test(n)))
  .concat(moons.moons.map((m) => m.name));

// A drawn body matches a kernel body when the kernel's name (without "Comet " or "Asteroid ") is the
// same, or is the comet's designation followed by "/" and its name (67P/Churyumov-Gerasimenko).
const bodies = {};
const unmatched = [];
for (const name of drawn) {
  const hit = names.find((n) => (n.name === name || n.name.startsWith(name + '/')) && vars['BODY' + n.id + '_POLE_RA']);
  if (!hit) { unmatched.push(name); continue; }
  const id = hit.id, v = (k) => vars['BODY' + id + '_' + k];
  const entry = {
    naif: id,
    kernelName: hit.label,
    poleRa: v('POLE_RA'),
    poleDec: v('POLE_DEC'),
    pm: v('PM'),
  };
  if (v('NUT_PREC_RA') || v('NUT_PREC_DEC') || v('NUT_PREC_PM')) {
    entry.system = Math.floor(id / 100);
    entry.nutPrecRa = v('NUT_PREC_RA') || [];
    entry.nutPrecDec = v('NUT_PREC_DEC') || [];
    entry.nutPrecPm = v('NUT_PREC_PM') || [];
  }
  if (v('CONSTANTS_JED_EPOCH')) entry.epochJdTdb = v('CONSTANTS_JED_EPOCH')[0];
  bodies[name] = entry;
}

// Phase ("nutation precession") angles of each planetary system used by a drawn body: one
// polynomial in Julian centuries of TDB per angle, of degree BODYn_MAX_PHASE_DEGREE (1 if absent).
const systems = {};
for (const b of Object.values(bodies)) {
  if (b.system === undefined || systems[b.system]) continue;
  const flat = vars['BODY' + b.system + '_NUT_PREC_ANGLES'];
  const degree = vars['BODY' + b.system + '_MAX_PHASE_DEGREE'] ? vars['BODY' + b.system + '_MAX_PHASE_DEGREE'][0] : 1;
  const angles = [];
  for (let i = 0; i < flat.length; i += degree + 1) angles.push(flat.slice(i, i + degree + 1));
  systems[b.system] = { degree, angles };
}

const out = {
  kind: 'IAU rotation models of the drawn bodies (issue #116)',
  generator: 'node scripts/fetch-orientation.mjs',
  source: URL,
  retrieved,
  sha256: createHash('sha256').update(text).digest('hex'),
  kernel: 'test/fixtures/orientation/pck00011.tpc',
  citation: 'Archinal, B.A., et al., "Report of the IAU Working Group on Cartographic Coordinates and Rotational Elements: 2015," Celestial Mechanics and Dynamical Astronomy 130, Article number 22 (2018), https://doi.org/10.1007/s10569-017-9805-5, as compiled by NAIF in pck00011.tpc (N. Bachman, 2022 December 27). The Earth and Moon models are from the 2009 report (the 2015 report gives none).',
  convention: 'Angles in degrees. poleRa and poleDec are ICRF right ascension and declination of the north pole, polynomials in T = Julian centuries of TDB from the epoch; pm is the prime meridian angle W, a polynomial in d = days of TDB from the epoch. The epoch is J2000.0 TDB (JD 2451545.0) unless epochJdTdb is given. With a system, the sums of nutPrecRa[k] sin(A_k), nutPrecDec[k] cos(A_k) and nutPrecPm[k] sin(A_k) are added, where A_k is the k-th phase angle of systems[system], a polynomial in T. The body-fixed frame is z along the pole, x on the prime meridian at angle W from the node of the body equator on the ICRF equator (the ICRF z axis cross the pole), y = z cross x.',
  systems,
  bodies,
  notDrawnWithModel: unmatched,
};
await writeFile(OUT, JSON.stringify(out, null, 2) + '\n');
console.log(`${Object.keys(bodies).length} bodies with an IAU rotation model, ${unmatched.length} without: ${unmatched.join(', ')}`);

// Sub-observer points seen from Earth's center (Earth: seen from the Sun's center, that is the
// sub-solar point), from JPL Horizons (observer quantity 14), with the
// light-time-corrected ICRF vector from Earth's center to the body (VEC_CORR=LT, VEC_TABLE=3, whose
// LT column is the light time) at the same TDB instants, so that the test can evaluate the body's
// orientation at the emission time. The bodies are those for which Horizons names the same IAU
// frame as the kernel (Moon: MOON_ME; Earth: ITRF93); see docs/model-audit.md for Ceres and Vesta.
async function fetchSubObserver() {
  const BODIES = [['Sun', '10'], ['Mercury', '199'], ['Venus', '299'], ['Mars', '499'], ['Jupiter', '599'],
    ['Saturn', '699'], ['Uranus', '799'], ['Neptune', '899'], ['Pluto', '999'], ['Moon', '301'], ['Io', '501'],
    ['Titan', '606'], ['Triton', '801'], ['Phobos', '401'], ['Charon', '901'], ['Earth', '399', '500@10']];
  const JDS = ['2453371.5', '2461389.5'];   // 2005-01-01 and 2026-12-15, 00:00 TT (observer) and TDB (vectors)
  const API = 'https://ssd.jpl.nasa.gov/api/horizons.api?';
  const quoted = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, `'${v}'`]));
  async function get(params) {
    const url = API + new URLSearchParams(Object.assign({ format: 'text' }, quoted(params))).toString();
    for (let attempt = 1; ; attempt++) {
      try {
        const res = await fetch(url);
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return { url, text: await res.text() };
      } catch (err) {
        if (attempt === 6) throw err;
        await new Promise((r) => setTimeout(r, 3000 * attempt));
      }
    }
  }
  const rows = (text) => text.split('$$SOE')[1].split('$$EOE')[0].trim().split('\n').map((l) => l.split(',').map((x) => x.trim()));
  const out = { kind: 'Horizons sub-observer points for the orientation check (issue #116)', generator: 'node scripts/fetch-orientation.mjs --horizons', retrieved: new Date().toISOString(), bodies: {} };
  for (const [name, command, centerArg] of BODIES) {
    const center = centerArg || '500@399';
    const obs = await get({ COMMAND: command, CENTER: center, MAKE_EPHEM: 'YES', EPHEM_TYPE: 'OBSERVER', QUANTITIES: '14', TLIST_TYPE: 'JD', TIME_TYPE: 'TT', TLIST: JDS.join(' '), OBJ_DATA: 'NO', CSV_FORMAT: 'YES', ANG_FORMAT: 'DEG', EXTRA_PREC: 'YES' });
    const vec = await get({ COMMAND: command, CENTER: center, MAKE_EPHEM: 'YES', EPHEM_TYPE: 'VECTORS', VEC_TABLE: '3', VEC_CORR: 'LT', REF_PLANE: 'FRAME', REF_SYSTEM: 'ICRF', OUT_UNITS: 'KM-S', TLIST_TYPE: 'JD', TIME_TYPE: 'TDB', TLIST: JDS.join(' '), OBJ_DATA: 'NO', CSV_FORMAT: 'YES', VEC_LABELS: 'NO' });
    const header = (re) => { const m = re.exec(obs.text); return m ? m[0].trim() : null; };
    const o = rows(obs.text), v = rows(vec.text);
    out.bodies[name] = {
      command,
      center,
      observerQuery: obs.url,
      vectorQuery: vec.url,
      targetFrame: header(/Target pole\/equ : .*/),
      targetRadii: header(/Target radii {4}: .*/),
      columns: 'jdTdb, subLonDeg, subLatDeg (planetodetic, longitude sign as targetFrame says), r (km, ICRF, body from the center, light-time corrected), lightTimeS',
      samples: o.map((row, i) => ({
        date: row[0], jdTdb: Number(v[i][0]), subLonDeg: Number(row[3]), subLatDeg: Number(row[4]),
        r: [Number(v[i][2]), Number(v[i][3]), Number(v[i][4])], lightTimeS: Number(v[i][8]),
      })),
    };
    console.log(name, out.bodies[name].targetFrame);
  }
  await writeFile(join(ROOT, 'test', 'fixtures', 'orientation', 'horizons-subobserver.json'), JSON.stringify(out, null, 2) + '\n');
}
