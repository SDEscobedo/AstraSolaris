// Orbital elements import, step 1 (issue #84): parse and validate an astra-elements/1 file.
//
// One set of osculating orbital elements at an epoch, with everything needed to interpret it:
// time scale, frame, central body and its GM (with units and source), and the units of every
// element. The format is specified in docs/elements-import.md; keep the two in step. Checks:
// scripts/verify-elements.mjs (part of `pnpm test`).
//
// Pure functions with no DOM, Three.js or Node dependency, so the browser bundle and the Node
// checks use the same code. Written in ES2019 (no `?.` or `??`), because the model bundle is
// built with Rollup 2 and terser 4.
//
// parseElements() never guesses a unit, frame, center or time scale, and it does not propagate:
// the two-body propagation of these elements is issue #85. Scope of version 1: elliptic
// (0 <= e < 1) orbits about the Sun's center, ecliptic and mean equinox of J2000.0, TDB.

import { parseIso, parseNumber, isProvenanceDate, matchEnum, UNIX_EPOCH_JD } from './trajectory.mjs';

export const FORMAT_NAME = 'astra-elements';
export const FORMAT_VERSION = 1;

export const TIME_SCALES = ['TDB'];
export const TIME_FORMATS = ['JD', 'ISO8601'];
export const REFERENCE_FRAMES = {
  ECLIPJ2000: 'Ecliptic and mean equinox of J2000.0 (Horizons REF_PLANE=ECLIPTIC, REF_SYSTEM=ICRF)',
};
export const CENTERS = { 10: 'Sun center' };
export const DISTANCE_UNITS = ['km', 'au'];
export const ANGLE_UNITS = ['deg'];
export const GM_UNITS = { 'km^3/s^2': { distance: 'km', time: 's' }, 'au^3/d^2': { distance: 'au', time: 'd' } };

export const REQUIRED_FIELDS = ['FORMAT', 'EPOCH', 'TIME_SCALE', 'TIME_FORMAT', 'REFERENCE_FRAME', 'CENTER', 'GM', 'GM_UNITS', 'GM_SOURCE', 'DISTANCE_UNITS', 'ANGLE_UNITS'];
export const OPTIONAL_FIELDS = ['OBJECT_NAME', 'OBJECT_ID', 'SOURCE', 'SOURCE_URL', 'RETRIEVED', 'VALID_FROM', 'VALID_TO', 'COMMENT'];
const KNOWN_FIELDS = new Set([...REQUIRED_FIELDS, ...OPTIONAL_FIELDS]);

/** Element columns, Horizons ELEMENTS names. EC, IN, OM, W, one of QR/A and one of MA/TP are required. */
export const ELEMENT_COLUMNS = ['EC', 'QR', 'A', 'IN', 'OM', 'W', 'MA', 'TP'];
// Horizons columns derived from the others; recognized so the error can say to leave them out.
const DERIVED_COLUMNS = ['N', 'TA', 'AD', 'PR', 'JDTDB', 'CALENDAR DATE (TDB)'];

/**
 * Agreement required between redundant elements (A and QR, MA and TP), in this module so the
 * documentation and the checks quote the same numbers.
 *   relative   |QR - A (1 - EC)| / QR. 1e-9 is 0.15 m at 1 au; Horizons' 16-digit values agree
 *              to 8e-16 (Bennu, 2026-12-14 data).
 *   angleDeg   MA against the mean anomaly from TP, the epoch and GM. 1e-6 deg is 2.6 m along
 *              an orbit of 1 au; Horizons' values agree to 4.7e-10 deg, the effect of printing TP
 *              to 1e-9 d. A file that cannot meet these should give only one of each pair.
 */
export const CONSISTENCY = { relative: 1e-9, angleDeg: 1e-6 };

const META_RE = /^#\s*([A-Za-z][A-Za-z0-9_]*)\s*:\s*(.*)$/;
const INTEGER_RE = /^[+-]?\d+$/;
const DEG = Math.PI / 180;
const AU_KM = 149597870.7; // IAU 2012 Resolution B2, as in the Horizons output header.
const DAY_S = 86400;

/** Wrap an angle in degrees to [0, 360). */
const wrap360 = (x) => ((x % 360) + 360) % 360;
/** Smallest difference between two angles in degrees. */
const angleDiff = (a, b) => { const d = wrap360(a - b); return d > 180 ? 360 - d : d; };

/**
 * Parse an Astra orbital elements file (docs/elements-import.md).
 *
 * @param {string} text  file contents
 * @returns {{ok:boolean, elements:object|null, metadata:object, warnings:object[], errors:object[]}}
 *   Errors and warnings are `{code, message, line?, field?}`. `ok` is true and `elements` is set
 *   only when there are no errors. `elements` holds every element in the file's units, with the
 *   missing one of each pair derived from the other and listed in `derived`:
 *     { epochJdTdb, ec, qr, a, inc, om, w, ma, tpJdTdb, distanceUnit: 'km'|'au',
 *       gm: {value, unit, kmS: GM in km^3/s^2, auD: GM in au^3/d^2, source}, center: 10,
 *       given: [column names as written], derived: [column names computed] }
 */
export function parseElements(text) {
  const errors = [];
  const warnings = [];
  const error = (code, message, extra = {}) => errors.push({ code, message, ...extra });
  const warn = (code, message, extra = {}) => warnings.push({ code, message, ...extra });
  const metadata = {
    format: null, version: null,
    timeScale: null, timeFormat: null, epochText: null,
    frame: null, frameName: null,
    center: null, centerName: null,
    distanceUnit: null, angleUnit: null,
    gm: { value: null, unit: null, source: null },
    object: { name: null, id: null },
    source: { text: null, url: null, retrieved: null },
    validFrom: null, validTo: null,
    comments: [],
    extensions: {},
    fields: {},
  };
  const finish = (elements) => ({ ok: errors.length === 0, elements: errors.length ? null : elements, metadata, warnings, errors });

  if (typeof text !== 'string') {
    error('not-text', 'The elements must be given as text');
    return finish(null);
  }
  const lines = text.replace(/^﻿/, '').split(/\r\n|\n|\r/);

  // 1. Metadata block, column header and rows.
  const raw = new Map();
  let header = null;
  const rows = [];
  for (let i = 0; i < lines.length; i++) {
    const lineNo = i + 1;
    const line = lines[i].trim();
    if (line === '') continue;
    if (line.startsWith('#')) {
      if (line === '#') continue;
      if (header) { error('metadata-after-data', 'Metadata lines must come before the column header', { line: lineNo }); continue; }
      const m = META_RE.exec(line);
      if (!m) { error('malformed-metadata-line', `"${line}" is not a "# KEY: value" line (use "# COMMENT: ..." for free text)`, { line: lineNo }); continue; }
      const key = m[1].toUpperCase();
      const value = m[2].trim();
      if (key === 'COMMENT') { metadata.comments.push(value); continue; }
      if (key.startsWith('X_')) {
        metadata.extensions[key] = value;
        warn('extension-metadata', `${key} is an extension field; it is kept but not interpreted`, { line: lineNo, field: key });
        continue;
      }
      if (!KNOWN_FIELDS.has(key)) {
        const hint = ELEMENT_COLUMNS.includes(key) ? `; ${key} is an element and goes in the element row, not in the metadata` : '; prefix extension fields with X_';
        error('unknown-metadata', `Unknown metadata field ${key}${hint}`, { line: lineNo, field: key });
        continue;
      }
      if (raw.has(key)) {
        const prev = raw.get(key);
        if (prev.value.toLowerCase() === value.toLowerCase()) warn('duplicate-metadata', `${key} is repeated (same value as line ${prev.line})`, { line: lineNo, field: key });
        else { error('conflicting-metadata', `${key} is "${value}" here but "${prev.value}" on line ${prev.line}`, { line: lineNo, field: key }); prev.conflict = true; }
        continue;
      }
      raw.set(key, { value, line: lineNo });
      continue;
    }
    if (!header) { header = { columns: line.split(',').map((c) => c.trim()), line: lineNo }; continue; }
    rows.push({ fields: line.split(',').map((c) => c.trim()), line: lineNo });
  }
  for (const [k, v] of raw) metadata.fields[k] = v.value;

  // 2. Metadata values.
  const field = (key) => {
    const r = raw.get(key);
    if (!r || r.conflict) return null;
    if (r.value === '') { error('missing-metadata', `${key} is empty`, { line: r.line, field: key }); return null; }
    return r;
  };
  for (const key of REQUIRED_FIELDS) {
    if (!raw.has(key)) error(key === 'FORMAT' ? 'missing-format' : 'missing-metadata', `Required field ${key} is missing`, { field: key });
  }
  const enumField = (key, accepted, why) => {
    const r = field(key);
    if (!r) return null;
    const v = matchEnum(r.value, accepted);
    if (v === null) error('unsupported-value', `${key} "${r.value}" is not supported; accepted: ${accepted.join(', ')}${why ? `. ${why}` : ''}`, { line: r.line, field: key });
    return v;
  };

  const fmt = field('FORMAT');
  if (fmt) {
    const m = /^([a-z-]+)\/(\d+)$/i.exec(fmt.value);
    if (!m || m[1].toLowerCase() !== FORMAT_NAME) error('unsupported-value', `FORMAT "${fmt.value}" is not ${FORMAT_NAME}/${FORMAT_VERSION}`, { line: fmt.line, field: 'FORMAT' });
    else if (Number(m[2]) !== FORMAT_VERSION) error('unsupported-version', `${FORMAT_NAME} version ${m[2]} is not supported; this importer reads version ${FORMAT_VERSION}`, { line: fmt.line, field: 'FORMAT' });
    else { metadata.format = FORMAT_NAME; metadata.version = FORMAT_VERSION; }
  }
  metadata.timeScale = enumField('TIME_SCALE', TIME_SCALES, 'Version 1 takes the epoch and the time of perihelion in TDB, the time argument of the JPL ephemerides');
  metadata.timeFormat = enumField('TIME_FORMAT', TIME_FORMATS);
  metadata.frame = enumField('REFERENCE_FRAME', Object.keys(REFERENCE_FRAMES), 'Version 1 takes elements referred to the ecliptic and mean equinox of J2000.0 only');
  metadata.frameName = metadata.frame && REFERENCE_FRAMES[metadata.frame];
  metadata.distanceUnit = enumField('DISTANCE_UNITS', DISTANCE_UNITS);
  metadata.angleUnit = enumField('ANGLE_UNITS', ANGLE_UNITS);

  const ctr = field('CENTER');
  if (ctr) {
    const accepted = Object.entries(CENTERS).map(([id, n]) => `${id} (${n})`).join(', ');
    const horizons = /^(\d*)@(-?\d+)$/.exec(ctr.value);
    if (!INTEGER_RE.test(ctr.value)) {
      error('unsupported-value', `CENTER "${ctr.value}" is not a NAIF ID${horizons ? `; for the Horizons center ${ctr.value} write ${horizons[2]}` : ''}; accepted: ${accepted}`, { line: ctr.line, field: 'CENTER' });
    } else if (!(Number(ctr.value) in CENTERS)) {
      error('unsupported-value', `CENTER ${Number(ctr.value)} is not supported; version 1 takes heliocentric elements only (accepted: ${accepted})`, { line: ctr.line, field: 'CENTER' });
    } else { metadata.center = Number(ctr.value); metadata.centerName = CENTERS[metadata.center]; }
  }

  // GM: a positive number with its units and the source it was taken from.
  const gmUnits = raw.get('GM_UNITS');
  const gmUnit = enumField('GM_UNITS', Object.keys(GM_UNITS), 'Write km^3/s^2 or au^3/d^2');
  const gmSource = field('GM_SOURCE');
  const gmField = field('GM');
  let gmValue = null;
  if (gmField) {
    const r = parseNumber(gmField.value);
    if (!r.ok) error(r.code, `GM: ${r.message}`, { line: gmField.line, field: 'GM' });
    else if (!(r.value > 0)) error('invalid-value', `GM must be positive; got ${gmField.value}`, { line: gmField.line, field: 'GM' });
    else gmValue = r.value;
    if (!gmUnits) error('gm-without-units', 'GM is given without GM_UNITS; a gravitational parameter is not usable without its units', { line: gmField.line, field: 'GM_UNITS' });
    if (!raw.has('GM_SOURCE')) error('gm-without-source', 'GM is given without GM_SOURCE; state where the value comes from (for example the "Keplerian GM" line of the Horizons output)', { line: gmField.line, field: 'GM_SOURCE' });
  }
  metadata.gm = { value: gmValue, unit: gmUnit, source: gmSource ? gmSource.value : null };

  const oname = field('OBJECT_NAME');
  if (oname) metadata.object.name = oname.value;
  const oid = field('OBJECT_ID');
  if (oid) {
    if (INTEGER_RE.test(oid.value)) metadata.object.id = Number(oid.value);
    else error('invalid-value', `OBJECT_ID "${oid.value}" is not an integer NAIF ID`, { line: oid.line, field: 'OBJECT_ID' });
  }
  if (!metadata.object.name && metadata.object.id === null) warn('missing-object', 'Neither OBJECT_NAME nor OBJECT_ID is given');
  const src = field('SOURCE'), srcUrl = field('SOURCE_URL');
  metadata.source.text = src ? src.value : null;
  metadata.source.url = srcUrl ? srcUrl.value : null;
  const ret = field('RETRIEVED');
  if (ret) {
    metadata.source.retrieved = ret.value;
    if (!isProvenanceDate(ret.value)) warn('invalid-provenance', `RETRIEVED "${ret.value}" is not an ISO 8601 date or date-time`, { line: ret.line, field: 'RETRIEVED' });
  }
  if (!metadata.source.text && !metadata.source.url) warn('missing-provenance', 'Neither SOURCE nor SOURCE_URL is given; the elements cannot be traced to their origin');

  // Times (EPOCH, TP, VALID_FROM, VALID_TO) share TIME_SCALE and TIME_FORMAT.
  const readTime = (textValue, what, extra) => {
    if (!metadata.timeScale || !metadata.timeFormat) return null;
    if (metadata.timeFormat === 'JD') {
      const r = parseNumber(textValue);
      if (!r.ok) { error(r.code === 'non-finite-value' ? r.code : 'invalid-time', `${what}: ${r.message}`, extra); return null; }
      return r.value;
    }
    const r = parseIso(textValue, metadata.timeScale);
    if (!r.ok) { error(r.code, `${what}: ${r.message}`, extra); return null; }
    return UNIX_EPOCH_JD + r.days + r.seconds / 86400;
  };
  const ep = field('EPOCH');
  const epochJd = ep ? readTime(ep.value, 'EPOCH', { line: ep.line, field: 'EPOCH' }) : null;
  if (ep) metadata.epochText = ep.value;
  const vf = field('VALID_FROM'), vt = field('VALID_TO');
  const validFrom = vf ? readTime(vf.value, 'VALID_FROM', { line: vf.line, field: 'VALID_FROM' }) : null;
  const validTo = vt ? readTime(vt.value, 'VALID_TO', { line: vt.line, field: 'VALID_TO' }) : null;
  metadata.validFrom = validFrom;
  metadata.validTo = validTo;
  if (validFrom !== null && validTo !== null && !(validFrom < validTo)) error('invalid-validity', 'VALID_FROM must be earlier than VALID_TO', { line: vt.line, field: 'VALID_TO' });
  if (epochJd !== null && ((validFrom !== null && epochJd < validFrom) || (validTo !== null && epochJd > validTo))) {
    warn('epoch-outside-validity', 'EPOCH is outside VALID_FROM to VALID_TO', { line: ep.line, field: 'EPOCH' });
  }

  // 3. Element columns and the single row.
  let values = null; // column -> {value, text}
  let rowLine = null;
  if (!header) error('missing-column-header', `No element header line (for example "${['EC', 'QR', 'IN', 'OM', 'W', 'TP'].join(',')}") was found`);
  else {
    const idx = {};
    let ok = true;
    header.columns.forEach((c, i) => {
      const name = c.toUpperCase();
      if (DERIVED_COLUMNS.includes(name)) { ok = false; error('unknown-column', `Column "${c}" is not read: it is derived from the other elements (or, for the epoch, given as EPOCH); leave it out`, { line: header.line }); }
      else if (!ELEMENT_COLUMNS.includes(name)) { ok = false; error('unknown-column', c === '' ? `Column ${i + 1} has no name (trailing comma?)` : `Unknown column "${c}"; accepted: ${ELEMENT_COLUMNS.join(', ')}`, { line: header.line }); }
      else if (name in idx) { ok = false; error('duplicate-column', `Column "${c}" appears more than once`, { line: header.line }); }
      else idx[name] = i;
    });
    for (const c of ['EC', 'IN', 'OM', 'W']) if (!(c in idx)) { ok = false; error('missing-element', `Required element ${c} is missing`, { line: header.line }); }
    if (!('QR' in idx) && !('A' in idx)) { ok = false; error('missing-element', 'The orbit size is missing: give QR (perihelion distance) or A (semi-major axis)', { line: header.line }); }
    if (!('MA' in idx) && !('TP' in idx)) { ok = false; error('missing-element', 'The position on the orbit is missing: give MA (mean anomaly at EPOCH) or TP (time of perihelion)', { line: header.line }); }
    if (rows.length === 0) error('no-elements', 'The file has an element header but no element row');
    else if (rows.length > 1) error('multiple-element-sets', `The file has ${rows.length} element rows; version 1 holds one element set (line ${rows[1].line} is the second)`, { line: rows[1].line });
    if (ok && rows.length === 1) {
      const row = rows[0];
      rowLine = row.line;
      if (row.fields.length !== header.columns.length) error('wrong-field-count', `Row has ${row.fields.length} fields; the header has ${header.columns.length}`, { line: row.line });
      else {
        values = {};
        for (const c of Object.keys(idx)) {
          const t = row.fields[idx[c]];
          if (c === 'TP') {
            const jd = readTime(t, 'TP', { line: row.line, field: 'TP' });
            values.TP = { value: jd, text: t };
          } else {
            const r = parseNumber(t);
            if (!r.ok) { error(r.code, `${c}: ${r.message}`, { line: row.line, field: c }); values[c] = { value: null, text: t }; }
            else values[c] = { value: r.value, text: t };
          }
        }
      }
    }
  }

  // 4. Ranges and consistency of the elements.
  if (values) {
    const v = (c) => (values[c] ? values[c].value : null);
    const at = (c) => ({ line: rowLine, field: c });
    const ec = v('EC');
    if (ec !== null) {
      if (ec < 0) error('invalid-element', `EC ${values.EC.text} is negative; an eccentricity is 0 or more`, at('EC'));
      else if (ec >= 1) error('unsupported-orbit', `EC ${values.EC.text} is ${ec === 1 ? 'a parabolic' : 'a hyperbolic'} orbit; version 1 takes elliptic orbits only (EC below 1)`, at('EC'));
    }
    if (v('A') !== null && !(v('A') > 0)) error('invalid-element', `A ${values.A.text} must be positive for an elliptic orbit`, at('A'));
    if (v('QR') !== null && !(v('QR') > 0)) error('invalid-element', `QR ${values.QR.text} must be positive`, at('QR'));
    const range = (c, lo, hi, hiIncluded) => {
      const x = v(c);
      if (x !== null && (x < lo || (hiIncluded ? x > hi : x >= hi))) error('angle-out-of-range', `${c} ${values[c].text} deg is outside ${lo} to ${hi} deg${hiIncluded ? '' : ' (360 excluded)'}`, at(c));
    };
    range('IN', 0, 180, true);
    range('OM', 0, 360, false);
    range('W', 0, 360, false);
    range('MA', 0, 360, false);

    if (!errors.length && ec !== null) {
      let a = v('A'), qr = v('QR');
      const derived = [];
      if (a !== null && qr !== null) {
        const rel = Math.abs(qr - a * (1 - ec)) / qr;
        if (rel > CONSISTENCY.relative) error('inconsistent-elements', `A and QR disagree: QR = ${values.QR.text}, but A (1 - EC) = ${a * (1 - ec)} (relative difference ${rel.toExponential(2)}, more than ${CONSISTENCY.relative}); give only one of them`, at('QR'));
      } else if (a === null) { a = qr / (1 - ec); derived.push('A'); } else { qr = a * (1 - ec); derived.push('QR'); }

      // Mean motion in degrees per day, from GM in the file's units.
      let gmKmS = null, gmAuD = null;
      if (gmValue !== null && gmUnit) {
        gmKmS = gmUnit === 'km^3/s^2' ? gmValue : gmValue * Math.pow(AU_KM, 3) / (DAY_S * DAY_S);
        gmAuD = gmUnit === 'au^3/d^2' ? gmValue : gmValue * (DAY_S * DAY_S) / Math.pow(AU_KM, 3);
      }
      let ma = v('MA'), tp = v('TP');
      if (gmAuD !== null && metadata.distanceUnit && epochJd !== null) {
        const aAu = metadata.distanceUnit === 'au' ? a : a / AU_KM;
        const nDegPerDay = Math.sqrt(gmAuD / (aAu * aAu * aAu)) / DEG;
        if (ma !== null && tp !== null) {
          const fromTp = wrap360(nDegPerDay * (epochJd - tp));
          const d = angleDiff(fromTp, ma);
          if (d > CONSISTENCY.angleDeg) error('inconsistent-elements', `MA and TP disagree: MA = ${values.MA.text} deg, but TP, EPOCH and GM give ${fromTp} deg (difference ${d.toExponential(2)} deg, more than ${CONSISTENCY.angleDeg} deg); give only one of them`, at('MA'));
        } else if (ma === null) { ma = wrap360(nDegPerDay * (epochJd - tp)); derived.push('MA'); }
        else { tp = epochJd - ma / nDegPerDay; derived.push('TP'); }
      }
      if (!errors.length) {
        return finish({
          epochJdTdb: epochJd, ec, qr, a, inc: v('IN'), om: v('OM'), w: v('W'), ma, tpJdTdb: tp,
          distanceUnit: metadata.distanceUnit, angleUnit: metadata.angleUnit,
          gm: { value: gmValue, unit: gmUnit, kmS: gmKmS, auD: gmAuD, source: metadata.gm.source },
          center: metadata.center, frame: metadata.frame,
          given: ELEMENT_COLUMNS.filter((c) => c in values), derived,
        });
      }
    }
  }
  return finish(null);
}
