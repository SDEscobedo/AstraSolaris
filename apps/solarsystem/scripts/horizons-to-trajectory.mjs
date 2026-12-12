#!/usr/bin/env node
// Convert a JPL Horizons vector table into an Astra trajectory file (docs/trajectory-import.md).
//
//   node scripts/horizons-to-trajectory.mjs <response.txt> --query <url> --retrieved <YYYY-MM-DD> [--time jd|iso]
//
// <response.txt> is the verbatim text of a Horizons API request with format=text,
// EPHEM_TYPE=VECTORS, VEC_TABLE=1 or 2, CSV_FORMAT=YES, VEC_LABELS=NO and VEC_DELTA_T=NO
// (see the recipe in the doc). The converted file is written to stdout.
//
// Every metadata value is read from the Horizons header, and every number is copied verbatim
// from the $$SOE ... $$EOE block; nothing is retyped or reformatted. Anything this converter
// does not recognize (a topocentric center, aberration corrections, another frame or unit,
// extra columns) stops the conversion instead of being guessed.

import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const UNITS = { 'KM-S': ['km', 'km/s'], 'KM-D': ['km', 'km/d'], 'AU-D': ['au', 'au/d'] };
const FRAMES = { 'Ecliptic of J2000.0': 'ECLIPJ2000', ICRF: 'ICRF' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function headerValue(lines, label) {
  const re = new RegExp(`^${label}\\s*:\\s*(.*?)\\s*$`);
  const hit = lines.map((l) => re.exec(l)).find(Boolean);
  if (!hit) throw new Error(`Horizons header has no "${label}" line`);
  return hit[1];
}

/** "Juno (spacecraft) (-61)   {source: Juno_merged}" -> {name, id, source} */
function bodyLine(value, label) {
  const m = /^(.*?)\s*(?:\{source:\s*([^}]*)\})?$/.exec(value);
  const id = /\((-?\d+)\)$/.exec(m[1]);
  if (!id) throw new Error(`${label} "${value}" has no NAIF ID in parentheses`);
  return { name: m[1].slice(0, id.index).trim(), id: Number(id[1]), source: m[2]?.trim() ?? null };
}

/** "A.D. 2013-Oct-09 18:20:00.0000" -> "2013-10-09T18:20:00.0000" */
function calendarToIso(text) {
  const m = /^A\.D\. (\d{4})-([A-Z][a-z]{2})-(\d{2}) (\d{2}:\d{2}:\d{2}(?:\.\d+)?)$/.exec(text);
  if (!m || !MONTHS.includes(m[2])) throw new Error(`Unrecognized Horizons calendar date "${text}" (B.C. dates are not converted)`);
  return `${m[1]}-${String(MONTHS.indexOf(m[2]) + 1).padStart(2, '0')}-${m[3]}T${m[4]}`;
}

/**
 * @param {string} text  verbatim Horizons API response (format=text)
 * @param {{query: string, retrieved: string, time?: 'jd'|'iso'}} opts
 * @returns {string} Astra trajectory file
 */
export function horizonsToTrajectory(text, { query, retrieved, time = 'jd' }) {
  if (!query || !retrieved) throw new Error('Give the exact query URL and the retrieval date');
  if (time !== 'jd' && time !== 'iso') throw new Error('--time must be jd or iso');
  const lines = text.split(/\r?\n/);
  const soe = lines.indexOf('$$SOE');
  const eoe = lines.indexOf('$$EOE');
  if (soe < 0 || eoe < soe) throw new Error('No $$SOE ... $$EOE block; is this a Horizons vector table with format=text?');
  const head = lines.slice(0, soe);

  const target = bodyLine(headerValue(head, 'Target body name'), 'Target body name');
  const center = bodyLine(headerValue(head, 'Center body name'), 'Center body name');
  const site = headerValue(head, 'Center-site name');
  if (site !== 'BODY CENTER') throw new Error(`Center site "${site}" is not BODY CENTER`);
  const units = UNITS[headerValue(head, 'Output units')];
  if (!units) throw new Error(`Output units "${headerValue(head, 'Output units')}" are not KM-S, KM-D or AU-D`);
  const type = headerValue(head, 'Output type');
  if (type !== 'GEOMETRIC cartesian states') throw new Error(`Output type "${type}" is not geometric (set VEC_CORR=NONE)`);
  const outFormat = headerValue(head, 'Output format');
  const hasVelocity = /^2 \(position and velocity\)$/.test(outFormat);
  if (!hasVelocity && !/^1 \(position only\)$/.test(outFormat)) throw new Error(`Output format "${outFormat}" is not VEC_TABLE 1 or 2`);
  const frame = FRAMES[headerValue(head, 'Reference frame')];
  if (!frame) throw new Error(`Reference frame "${headerValue(head, 'Reference frame')}" is not "Ecliptic of J2000.0" or "ICRF"`);
  const calendarMode = headerValue(head, 'Calendar mode');

  const colLine = head.find((l) => /^\s*JD(TDB|UT)\s*,/.test(l));
  if (!colLine) throw new Error('No JDTDB or JDUT column header line');
  const cols = colLine.split(',').map((c) => c.trim());
  if (cols[cols.length - 1] === '') cols.pop();
  const scale = cols[0] === 'JDTDB' ? 'TDB' : cols[0] === 'JDUT' ? 'UTC' : null;
  const cal = /^Calendar Date \((TDB|UT)\s*\)$/.exec(cols[1] ?? '');
  const expected = hasVelocity ? ['X', 'Y', 'Z', 'VX', 'VY', 'VZ'] : ['X', 'Y', 'Z'];
  if (!scale || !cal || cal[1] !== (scale === 'TDB' ? 'TDB' : 'UT') || cols.slice(2).join() !== expected.join()) {
    throw new Error(`Unexpected columns "${cols.join(', ')}" (use CSV_FORMAT=YES, VEC_LABELS=NO, VEC_DELTA_T=NO)`);
  }

  const rows = lines.slice(soe + 1, eoe).map((l, i) => {
    const f = l.split(',').map((c) => c.trim());
    if (f[f.length - 1] === '') f.pop();
    if (f.length !== cols.length) throw new Error(`Row ${i + 1} has ${f.length} fields, expected ${cols.length}`);
    const iso = calendarToIso(f[1]);
    // Horizons gives UT1 before 1962 (see its TIME notes), which is not UTC.
    if (scale === 'UTC' && iso < '1962-01-01') throw new Error(`${f[1]} is before 1962, where Horizons UT is UT1, not UTC`);
    if (time === 'iso' && /Julian/.test(calendarMode) && iso < '1582-10-15') throw new Error(`${f[1]} is a Julian-calendar date; use --time jd`);
    return [time === 'jd' ? f[0] : iso, ...f.slice(2)];
  });

  const source = [`JPL Horizons API, target ephemeris ${target.source ?? 'not stated'}`];
  if (center.source && center.source !== target.source) source.push(`center ephemeris ${center.source}`);
  const out = [
    '# FORMAT: astra-trajectory/1',
    `# OBJECT_NAME: ${target.name}`,
    `# OBJECT_ID: ${target.id}`,
    `# TIME_SCALE: ${scale}`,
    `# TIME_FORMAT: ${time === 'jd' ? 'JD' : 'ISO8601'}`,
    `# REFERENCE_FRAME: ${frame}`,
    `# ORIGIN: ${center.id}`,
    '# CORRECTION: NONE',
    `# POSITION_UNITS: ${units[0]}`,
    ...(hasVelocity ? [`# VELOCITY_UNITS: ${units[1]}`] : []),
    `# SOURCE: ${source.join('; ')}`,
    `# SOURCE_URL: ${query}`,
    `# RETRIEVED: ${retrieved}`,
    `# COMMENT: Converted by apps/solarsystem/scripts/horizons-to-trajectory.mjs; values copied verbatim from the Horizons response (${center.name} center)`,
    (hasVelocity ? ['time', 'x', 'y', 'z', 'vx', 'vy', 'vz'] : ['time', 'x', 'y', 'z']).join(','),
    ...rows.map((r) => r.join(',')),
  ];
  return out.join('\n') + '\n';
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : undefined; };
  const query = opt('--query'), retrieved = opt('--retrieved'), time = opt('--time') ?? 'jd';
  if (args.length !== 1) {
    console.error('Usage: node scripts/horizons-to-trajectory.mjs <response.txt> --query <url> --retrieved <YYYY-MM-DD> [--time jd|iso]');
    process.exit(2);
  }
  try {
    process.stdout.write(horizonsToTrajectory(await readFile(args[0], 'utf8'), { query, retrieved, time }));
  } catch (e) {
    console.error(`horizons-to-trajectory: ${e.message}`);
    process.exit(1);
  }
}
