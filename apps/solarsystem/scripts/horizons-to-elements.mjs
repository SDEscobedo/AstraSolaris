#!/usr/bin/env node
// Convert a JPL Horizons osculating-elements table into an astra-elements/1 file
// (docs/elements-import.md, issue #84).
//
//   node scripts/horizons-to-elements.mjs <response.txt> --query <url> --retrieved <YYYY-MM-DD>
//
// <response.txt> is the verbatim text of a Horizons API request with format=text,
// EPHEM_TYPE=ELEMENTS, CENTER=500@10, REF_PLANE=ECLIPTIC, REF_SYSTEM=ICRF, TP_TYPE=ABSOLUTE,
// TIME_TYPE=TDB, CSV_FORMAT=YES and a single epoch (TLIST with one Julian Date). The converted
// file is written to stdout.
//
// Every metadata value is read from the Horizons header (GM from its "Keplerian GM" line), and
// every number is copied verbatim from the $$SOE ... $$EOE block; nothing is retyped. The derived
// columns N, TA, AD and PR are left out: astra-elements/1 computes them from the others. Both
// QR and A, and both MA and Tp, are copied, so the parser checks that Horizons' values agree.
// Anything this converter does not recognize stops the conversion instead of being guessed.

import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const UNITS = { 'AU-D': 'au', 'KM-S': 'km', 'KM-D': 'km' };
const GM_UNITS = { 'au^3/d^2': 'au^3/d^2', 'km^3/s^2': 'km^3/s^2' };
const COLUMNS = ['JDTDB', 'Calendar Date (TDB)', 'EC', 'QR', 'IN', 'OM', 'W', 'Tp', 'N', 'MA', 'TA', 'A', 'AD', 'PR'];
const COPIED = ['EC', 'QR', 'A', 'IN', 'OM', 'W', 'MA', 'Tp'];

function headerValue(lines, label) {
  const re = new RegExp(`^${label}\\s*:\\s*(.*?)\\s*$`);
  const hit = lines.map((l) => re.exec(l)).find(Boolean);
  if (!hit) throw new Error(`Horizons header has no "${label}" line`);
  return hit[1];
}

/** "101955 Bennu (1999 RQ36) (2101955) {source: ORX_merged_DE424}" -> {name, id, source} */
function bodyLine(value, label) {
  const m = /^(.*?)\s*(?:\{source:\s*([^}]*)\})?$/.exec(value);
  const id = /\((-?\d+)\)$/.exec(m[1]);
  if (!id) throw new Error(`${label} "${value}" has no NAIF ID in parentheses`);
  return { name: m[1].slice(0, id.index).trim(), id: Number(id[1]), source: m[2] ? m[2].trim() : null };
}

/**
 * @param {string} text  verbatim Horizons API response (format=text, EPHEM_TYPE=ELEMENTS)
 * @param {{query: string, retrieved: string}} opts
 * @returns {string} astra-elements/1 file
 */
export function horizonsToElements(text, { query, retrieved }) {
  if (!query || !retrieved) throw new Error('Give the exact query URL and the retrieval date');
  const lines = text.split(/\r?\n/);
  const soe = lines.indexOf('$$SOE');
  const eoe = lines.indexOf('$$EOE');
  if (soe < 0 || eoe < soe) throw new Error('No $$SOE ... $$EOE block; is this a Horizons elements table with format=text?');
  const head = lines.slice(0, soe);

  const target = bodyLine(headerValue(head, 'Target body name'), 'Target body name');
  const center = bodyLine(headerValue(head, 'Center body name'), 'Center body name');
  if (center.id !== 10) throw new Error(`Center ${center.name} (${center.id}) is not the Sun (10); set CENTER=500@10`);
  const site = headerValue(head, 'Center-site name');
  if (site !== 'BODY CENTER') throw new Error(`Center site "${site}" is not BODY CENTER`);
  const type = headerValue(head, 'Output type');
  if (type !== 'GEOMETRIC osculating elements') throw new Error(`Output type "${type}" is not geometric osculating elements`);
  const frame = headerValue(head, 'Reference frame');
  if (frame !== 'Ecliptic of J2000.0') throw new Error(`Reference frame "${frame}" is not "Ecliptic of J2000.0" (set REF_PLANE=ECLIPTIC, REF_SYSTEM=ICRF)`);
  const units = /^(AU-D|KM-S|KM-D), deg, Julian Day Number \(Tp\)$/.exec(headerValue(head, 'Output units'));
  if (!units) throw new Error(`Output units "${headerValue(head, 'Output units')}" are not "<AU-D|KM-S|KM-D>, deg, Julian Day Number (Tp)" (set TP_TYPE=ABSOLUTE)`);
  const gm = /^([+-]?\d\.\d+E[+-]\d+)\s+(\S+)$/.exec(headerValue(head, 'Keplerian GM'));
  if (!gm || !GM_UNITS[gm[2]]) throw new Error(`Keplerian GM "${headerValue(head, 'Keplerian GM')}" is not a number with au^3/d^2 or km^3/s^2`);

  const colLine = head.find((l) => /^\s*JDTDB\s*,/.test(l));
  if (!colLine) throw new Error('No JDTDB column header line (set TIME_TYPE=TDB and CSV_FORMAT=YES)');
  const cols = colLine.split(',').map((c) => c.trim());
  if (cols[cols.length - 1] === '') cols.pop();
  if (cols.join() !== COLUMNS.join()) throw new Error(`Unexpected columns "${cols.join(', ')}"`);

  const rows = lines.slice(soe + 1, eoe).filter((l) => l.trim() !== '');
  if (rows.length !== 1) throw new Error(`The table has ${rows.length} rows; request a single epoch (TLIST with one Julian Date)`);
  const f = rows[0].split(',').map((c) => c.trim());
  if (f[f.length - 1] === '') f.pop();
  if (f.length !== cols.length) throw new Error(`The row has ${f.length} fields, expected ${cols.length}`);
  const at = (c) => f[cols.indexOf(c)];

  const source = [`JPL Horizons API, osculating elements from ${target.source || 'an unstated ephemeris'}`];
  const out = [
    '# FORMAT: astra-elements/1',
    `# OBJECT_NAME: ${target.name}`,
    `# OBJECT_ID: ${target.id}`,
    `# EPOCH: ${at('JDTDB')}`,
    '# TIME_SCALE: TDB',
    '# TIME_FORMAT: JD',
    '# REFERENCE_FRAME: ECLIPJ2000',
    '# CENTER: 10',
    `# GM: ${gm[1]}`,
    `# GM_UNITS: ${GM_UNITS[gm[2]]}`,
    `# GM_SOURCE: JPL Horizons "Keplerian GM" of the center used for these elements (${target.source || 'source not stated'})`,
    `# DISTANCE_UNITS: ${UNITS[units[1]]}`,
    '# ANGLE_UNITS: deg',
    `# SOURCE: ${source.join('; ')}`,
    `# SOURCE_URL: ${query}`,
    `# RETRIEVED: ${retrieved}`,
    `# COMMENT: Converted by apps/solarsystem/scripts/horizons-to-elements.mjs; values copied verbatim from the Horizons response (${at('Calendar Date (TDB)')} TDB). Derived columns N, TA, AD and PR left out.`,
    COPIED.map((c) => c.toUpperCase()).join(','),
    COPIED.map(at).join(','),
  ];
  return out.join('\n') + '\n';
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : undefined; };
  const query = opt('--query'), retrieved = opt('--retrieved');
  if (args.length !== 1) {
    console.error('Usage: node scripts/horizons-to-elements.mjs <response.txt> --query <url> --retrieved <YYYY-MM-DD>');
    process.exit(2);
  }
  try {
    process.stdout.write(horizonsToElements(await readFile(args[0], 'utf8'), { query, retrieved }));
  } catch (e) {
    console.error(`horizons-to-elements: ${e.message}`);
    process.exit(1);
  }
}
