// Trajectory import, step 1 (issue #69): parse and validate an Astra trajectory file.
//
// Pure functions with no DOM, Three.js or Node dependency, so the browser bundle and the Node
// checks (scripts/verify-trajectory.mjs) use the same code. The format is specified in
// docs/trajectory-import.md; keep the two in step.
//
// parseTrajectory() never guesses a unit, frame, origin or time scale. Anything it cannot
// interpret exactly is an error, and a file with any error returns no samples. It does not
// transform frames, convert units or change time scales: samples keep the stated unit and
// scale (frame transforms are issue #70).

import { jdToUnixMs } from './ephemeris.mjs';

export const FORMAT_NAME = 'astra-trajectory';
export const FORMAT_VERSION = 1;

/** Accepted values of each enumerated metadata field (canonical spelling; input is case-insensitive). */
export const TIME_SCALES = ['UTC', 'TDB'];
export const TIME_FORMATS = ['ISO8601', 'JD'];
export const POSITION_UNITS = ['km', 'au'];
export const VELOCITY_UNITS = ['km/s', 'km/d', 'au/d'];
export const REFERENCE_FRAMES = {
  ECLIPJ2000: 'Ecliptic and mean equinox of J2000.0 (Horizons REF_PLANE=ECLIPTIC, REF_SYSTEM=ICRF)',
  ICRF: 'International Celestial Reference Frame, equatorial (Horizons REF_PLANE=FRAME, REF_SYSTEM=ICRF)',
};
export const ORIGINS = { 0: 'Solar System barycenter', 10: 'Sun center', 399: 'Earth center' };
export const CORRECTIONS = ['NONE'];
// Aberration corrections that are recognized (SPICE abcorr / Horizons VEC_CORR) but not supported.
const KNOWN_CORRECTIONS = ['LT', 'LT+S', 'CN', 'CN+S', 'XLT', 'XLT+S', 'XCN', 'XCN+S'];

export const REQUIRED_FIELDS = ['FORMAT', 'TIME_SCALE', 'TIME_FORMAT', 'POSITION_UNITS', 'REFERENCE_FRAME', 'ORIGIN', 'CORRECTION'];
export const OPTIONAL_FIELDS = ['VELOCITY_UNITS', 'OBJECT_NAME', 'OBJECT_ID', 'SOURCE', 'SOURCE_URL', 'RETRIEVED', 'COMMENT'];
const KNOWN_FIELDS = new Set([...REQUIRED_FIELDS, ...OPTIONAL_FIELDS]);
const REPEATABLE = new Set(['COMMENT']);

const POSITION_COLUMNS = ['x', 'y', 'z'];
const VELOCITY_COLUMNS = ['vx', 'vy', 'vz'];
const KNOWN_COLUMNS = ['time', ...POSITION_COLUMNS, ...VELOCITY_COLUMNS];

const NUMBER_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
const NON_FINITE_RE = /^[+-]?(?:nan|inf|infinity)$/i;
const INTEGER_RE = /^[+-]?\d+$/;
const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2}(?:\.\d+)?)(Z|[+-]\d{2}(?::?\d{2})?)?$/;
const META_RE = /^#\s*([A-Za-z][A-Za-z0-9_]*)\s*:\s*(.*)$/;

// JD at 1970-01-01T00:00 on the same Julian Date convention as src/ephemeris.mjs.
export const UNIX_EPOCH_JD = 2440587.5;

/** Days since 1970-01-01 of a proleptic Gregorian calendar date (H. Hinnant's days_from_civil). */
function daysFromCivil(y, m, d) {
  y -= m <= 2 ? 1 : 0;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}
const daysInMonth = (y, m) => (m === 2 ? ((y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 29 : 28) : [31, 0, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1]);

// Plausibility range for Julian Dates (warning only): calendar years 1600 to 2600.
const JD_PLAUSIBLE = [UNIX_EPOCH_JD + daysFromCivil(1600, 1, 1), UNIX_EPOCH_JD + daysFromCivil(2600, 1, 1)];
// ISO 8601 dates are proleptic Gregorian; Horizons and many tools use the Julian calendar before this date.
const GREGORIAN_START_DAYS = daysFromCivil(1582, 10, 15);

/**
 * Parse an ISO 8601 date-time "YYYY-MM-DDThh:mm:ss[.fff][Z]" in the given scale.
 * @returns {{ok:true, days:number, seconds:number} | {ok:false, code:string, message:string}}
 */
export function parseIso(text, scale) {
  const m = ISO_RE.exec(text);
  if (!m) return { ok: false, code: 'invalid-time', message: `"${text}" is not an ISO 8601 date-time of the form YYYY-MM-DDThh:mm:ss[.fff]` };
  const [, ys, mos, ds, hs, mis, ss, zone] = m;
  if (zone && zone !== 'Z') return { ok: false, code: 'time-zone-offset', message: `"${text}" has a UTC offset (${zone}); write times in the stated time scale without an offset` };
  if (zone === 'Z' && scale !== 'UTC') return { ok: false, code: 'time-scale-conflict', message: `"${text}" ends in Z (UTC) but TIME_SCALE is ${scale}` };
  const y = Number(ys), mo = Number(mos), d = Number(ds), h = Number(hs), mi = Number(mis), s = Number(ss);
  if (mo < 1 || mo > 12 || d < 1 || d > daysInMonth(y, mo) || h > 23 || mi > 59) {
    return { ok: false, code: 'invalid-time', message: `"${text}" is not a valid calendar date and time` };
  }
  if (s >= 60) {
    if (scale === 'UTC' && s < 61) {
      return { ok: false, code: 'leap-second', message: `"${text}" has seconds ≥ 60, which only a UTC leap second has; version ${FORMAT_VERSION} of the format cannot represent leap seconds, so give such samples in TDB` };
    }
    return { ok: false, code: 'invalid-time', message: `"${text}" has seconds ≥ 60` };
  }
  return { ok: true, days: daysFromCivil(y, mo, d), seconds: h * 3600 + mi * 60 + s };
}

// RETRIEVED: a calendar date, optionally with a time of day and a UTC designator or offset.
const PROVENANCE_RE = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:Z|[+-](\d{2})(?::?(\d{2}))?)?)?$/;

/** True when the whole value is a valid ISO 8601 date or date-time (checked field by field). */
export function isProvenanceDate(text) {
  const m = PROVENANCE_RE.exec(text);
  if (!m) return false;
  const [y, mo, d] = [m[1], m[2], m[3]].map(Number);
  if (mo < 1 || mo > 12 || d < 1 || d > daysInMonth(y, mo)) return false;
  if (m[4] === undefined) return true;
  const [h, mi] = [Number(m[4]), Number(m[5])];
  // Seconds up to 60 allow a retrieval during a UTC leap second.
  if (h > 23 || mi > 59 || (m[6] !== undefined && Number(m[6]) > 60)) return false;
  if (m[7] !== undefined && (Number(m[7]) > 23 || (m[8] !== undefined && Number(m[8]) > 59))) return false;
  return true;
}

export function parseNumber(text) {
  if (NUMBER_RE.test(text)) {
    const v = Number(text);
    if (Number.isFinite(v)) return { ok: true, value: v };
    return { ok: false, code: 'non-finite-value', message: `"${text}" overflows to a non-finite number` };
  }
  if (NON_FINITE_RE.test(text)) return { ok: false, code: 'non-finite-value', message: `"${text}" is not a finite number` };
  if (text === '') return { ok: false, code: 'invalid-number', message: 'empty value' };
  return { ok: false, code: 'invalid-number', message: `"${text}" is not a decimal number` };
}

// The model bundle is built with Rollup 2 and terser 4, which do not accept `?.` or `??`
// (ES2020), so this module is written in ES2019.
const orNull = (v) => (v === null || v === undefined ? null : v);

export function matchEnum(value, accepted) {
  const v = value.trim().toLowerCase();
  return orNull(accepted.find((a) => a.toLowerCase() === v));
}

/**
 * Parse an Astra trajectory file (CSV with a metadata header block, docs/trajectory-import.md).
 *
 * @param {string} text  file contents
 * @param {{maxErrors?: number}} [options]  maxErrors: stop listing errors after this many (default 100)
 * @returns {{metadata: object, samples: object[], warnings: object[], errors: object[]}}
 *   Errors and warnings are `{code, message, line?, field?}`. When `errors` is not empty,
 *   `samples` is empty: the file must not be used as scientific data.
 *   Each sample is `{line, timeText, time, position, velocity}`:
 *     time      `{scale: 'TDB', jd}` (Julian Date in TDB) or `{scale: 'UTC', unixMs}` (milliseconds
 *               since 1970-01-01T00:00Z, every day 86 400 s as in JavaScript time)
 *     position  [x, y, z] in metadata.positionUnit
 *     velocity  [vx, vy, vz] in metadata.velocityUnit, or null
 */
export function parseTrajectory(text, options = {}) {
  const maxErrors = options.maxErrors === null || options.maxErrors === undefined ? 100 : options.maxErrors;
  const errors = [];
  const warnings = [];
  let truncated = false;
  const error = (code, message, extra = {}) => {
    if (errors.length >= maxErrors) { truncated = true; return; }
    errors.push({ code, message, ...extra });
  };
  const warn = (code, message, extra = {}) => warnings.push({ code, message, ...extra });

  const metadata = {
    format: null, version: null,
    timeScale: null, timeFormat: null,
    positionUnit: null, velocityUnit: null, hasVelocity: false,
    frame: null, frameName: null,
    origin: null, originName: null,
    correction: null,
    object: { name: null, id: null },
    source: { text: null, url: null, retrieved: null },
    comments: [],
    extensions: {},
    fields: {}, // raw values as written, by canonical key
  };
  const finish = (samples) => {
    if (truncated) errors.push({ code: 'error-limit', message: `More than ${maxErrors} errors; the rest are not listed` });
    return { metadata, samples: errors.length ? [] : samples, warnings, errors };
  };

  if (typeof text !== 'string') {
    error('not-text', 'The trajectory must be given as text');
    return finish([]);
  }

  const lines = text.replace(/^﻿/, '').split(/\r\n|\n|\r/);

  // 1. Metadata block, column header and rows.
  const raw = new Map(); // key -> {value, line}
  let header = null; // {columns, line}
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
      if (!KNOWN_FIELDS.has(key)) { error('unknown-metadata', `Unknown metadata field ${key}; prefix extension fields with X_`, { line: lineNo, field: key }); continue; }
      if (raw.has(key) && !REPEATABLE.has(key)) {
        const prev = raw.get(key);
        if (prev.value.toLowerCase() === value.toLowerCase()) {
          warn('duplicate-metadata', `${key} is repeated (same value as line ${prev.line})`, { line: lineNo, field: key });
        } else {
          const code = key === 'REFERENCE_FRAME' ? 'mixed-frames' : key === 'ORIGIN' ? 'mixed-origins' : 'conflicting-metadata';
          error(code, `${key} is "${value}" here but "${prev.value}" on line ${prev.line}; a file must use one ${key}`, { line: lineNo, field: key });
          prev.conflict = true;
        }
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
    if (!r) return null;
    if (r.value === '') { error('missing-metadata', `${key} is empty`, { line: r.line, field: key }); return null; }
    return r;
  };
  for (const key of REQUIRED_FIELDS) {
    if (!raw.has(key)) error(key === 'FORMAT' ? 'missing-format' : 'missing-metadata', `Required field ${key} is missing`, { field: key });
  }
  const enumField = (key, accepted, hints = {}) => {
    const r = field(key);
    if (!r || r.conflict) return null;
    const v = matchEnum(r.value, accepted);
    if (v === null) {
      const hint = hints[r.value.trim().toUpperCase()];
      error('unsupported-value', `${key} "${r.value}" is not supported; accepted values: ${accepted.join(', ')}${hint ? `. ${hint}` : ''}`, { line: r.line, field: key });
    }
    return v;
  };

  const fmt = field('FORMAT');
  if (fmt) {
    const m = /^([a-z-]+)\/(\d+)$/i.exec(fmt.value);
    if (!m || m[1].toLowerCase() !== FORMAT_NAME) {
      error('unsupported-value', `FORMAT "${fmt.value}" is not ${FORMAT_NAME}/${FORMAT_VERSION}`, { line: fmt.line, field: 'FORMAT' });
    } else if (Number(m[2]) !== FORMAT_VERSION) {
      error('unsupported-version', `${FORMAT_NAME} version ${m[2]} is not supported; this importer reads version ${FORMAT_VERSION}`, { line: fmt.line, field: 'FORMAT' });
    } else {
      metadata.format = FORMAT_NAME;
      metadata.version = FORMAT_VERSION;
    }
  }
  metadata.timeScale = enumField('TIME_SCALE', TIME_SCALES);
  metadata.timeFormat = enumField('TIME_FORMAT', TIME_FORMATS);
  metadata.positionUnit = enumField('POSITION_UNITS', POSITION_UNITS);
  const j2000Hint = 'The SPICE J2000 (EME2000) frame and the ICRF differ by a small frame bias; state ICRF only if the source defines its axes as ICRF';
  metadata.frame = enumField('REFERENCE_FRAME', Object.keys(REFERENCE_FRAMES), {
    J2000: j2000Hint, EME2000: j2000Hint,
    ECLIPTIC: 'Write ECLIPJ2000 for the ecliptic and mean equinox of J2000.0; other ecliptics are not supported',
  });
  metadata.frameName = metadata.frame && REFERENCE_FRAMES[metadata.frame];

  const corr = field('CORRECTION');
  if (corr && !corr.conflict) {
    metadata.correction = matchEnum(corr.value, CORRECTIONS);
    if (!metadata.correction) {
      const known = matchEnum(corr.value, KNOWN_CORRECTIONS);
      error('unsupported-value', known
        ? `CORRECTION ${known} (aberration-corrected, apparent states) is not supported; only geometric states (NONE) are`
        : `CORRECTION "${corr.value}" is not supported; accepted value: NONE (geometric states)`, { line: corr.line, field: 'CORRECTION' });
    }
  }

  const org = field('ORIGIN');
  if (org && !org.conflict) {
    const accepted = Object.entries(ORIGINS).map(([id, n]) => `${id} (${n})`).join(', ');
    if (!INTEGER_RE.test(org.value)) {
      const horizons = /^(\d*)@(-?\d+)$/.exec(org.value);
      const hint = !horizons ? '' : horizons[1] === '500' || horizons[1] === ''
        ? `; for the Horizons center ${org.value} write its NAIF ID, ${horizons[2]}`
        : `; Horizons site ${horizons[1]} is a site on or near the body, not its center, which is not supported`;
      error('unsupported-value', `ORIGIN "${org.value}" is not a NAIF ID${hint}; accepted: ${accepted}`, { line: org.line, field: 'ORIGIN' });
    } else if (!(Number(org.value) in ORIGINS)) {
      error('unsupported-value', `ORIGIN ${Number(org.value)} is not supported; accepted: ${accepted}`, { line: org.line, field: 'ORIGIN' });
    } else {
      metadata.origin = Number(org.value);
      metadata.originName = ORIGINS[metadata.origin];
    }
  }

  const vu = raw.has('VELOCITY_UNITS') ? enumField('VELOCITY_UNITS', VELOCITY_UNITS, {
    'KM-S': 'Write km/s', 'KM-D': 'Write km/d', 'AU-D': 'Write au/d',
  }) : null;

  const oname = field('OBJECT_NAME');
  if (oname) metadata.object.name = oname.value;
  const oid = field('OBJECT_ID');
  if (oid) {
    if (INTEGER_RE.test(oid.value)) metadata.object.id = Number(oid.value);
    else error('invalid-value', `OBJECT_ID "${oid.value}" is not an integer NAIF ID`, { line: oid.line, field: 'OBJECT_ID' });
  }
  if (!metadata.object.name && metadata.object.id === null) warn('missing-object', 'Neither OBJECT_NAME nor OBJECT_ID is given');
  const src = field('SOURCE'), srcUrl = field('SOURCE_URL');
  metadata.source.text = src === null || src === undefined ? null : orNull(src.value);
  metadata.source.url = srcUrl === null || srcUrl === undefined ? null : orNull(srcUrl.value);
  const ret = field('RETRIEVED');
  if (ret) {
    metadata.source.retrieved = ret.value;
    if (!isProvenanceDate(ret.value)) {
      warn('invalid-provenance', `RETRIEVED "${ret.value}" is not an ISO 8601 date (YYYY-MM-DD) or date-time (YYYY-MM-DDThh:mm[:ss[.fff]] with optional Z or ±hh:mm)`, { line: ret.line, field: 'RETRIEVED' });
    }
  }
  if (!metadata.source.text && !metadata.source.url) warn('missing-provenance', 'Neither SOURCE nor SOURCE_URL is given; the data cannot be traced to its origin');

  // 3. Columns.
  let columnIndex = null;
  if (!header) {
    error('missing-column-header', 'No column header line (for example "time,x,y,z") was found');
  } else {
    const idx = {};
    let ok = true;
    header.columns.forEach((c, i) => {
      const name = c.toLowerCase();
      if (!KNOWN_COLUMNS.includes(name)) {
        ok = false;
        error('unknown-column', c === '' ? `Column ${i + 1} has no name (trailing comma?)` : `Unknown column "${c}"; accepted: ${KNOWN_COLUMNS.join(', ')}`, { line: header.line });
      } else if (name in idx) {
        ok = false;
        error('duplicate-column', `Column "${c}" appears more than once`, { line: header.line });
      } else idx[name] = i;
    });
    for (const c of ['time', ...POSITION_COLUMNS]) {
      if (!(c in idx)) { ok = false; error('missing-column', `Required column "${c}" is missing`, { line: header.line }); }
    }
    const vPresent = VELOCITY_COLUMNS.filter((c) => c in idx);
    if (vPresent.length && vPresent.length < 3) {
      ok = false;
      error('incomplete-velocity', `Velocity needs all of vx, vy, vz; found only ${vPresent.join(', ')}`, { line: header.line });
    }
    metadata.hasVelocity = vPresent.length === 3;
    if (ok) columnIndex = idx;
  }
  if (metadata.hasVelocity && !raw.has('VELOCITY_UNITS')) {
    error('velocity-without-units', `The file has velocity columns but no VELOCITY_UNITS; accepted: ${VELOCITY_UNITS.join(', ')}`, { field: 'VELOCITY_UNITS' });
  }
  if (raw.has('VELOCITY_UNITS') && header && !VELOCITY_COLUMNS.some((c) => header.columns.map((h) => h.toLowerCase()).includes(c))) {
    warn('unused-velocity-units', 'VELOCITY_UNITS is given but the file has no velocity columns', { line: raw.get('VELOCITY_UNITS').line, field: 'VELOCITY_UNITS' });
  }
  metadata.velocityUnit = metadata.hasVelocity ? vu : null;

  // 4. Rows. Times can only be read once the scale and format are known.
  const samples = [];
  if (!columnIndex) return finish(samples);
  if (rows.length === 0) error('no-samples', 'The file has a column header but no data rows');
  const scale = metadata.timeScale, tfmt = metadata.timeFormat;
  let prev = null; // {key, line, text}
  let implausible = 0, preGregorian = 0;
  for (const row of rows) {
    if (row.fields.length !== header.columns.length) {
      error('wrong-field-count', `Row has ${row.fields.length} fields; the header has ${header.columns.length}`, { line: row.line });
      continue;
    }
    const get = (c) => row.fields[columnIndex[c]];
    const num = (c) => {
      const r = parseNumber(get(c));
      if (!r.ok) { error(r.code, `Column ${c}: ${r.message}`, { line: row.line }); return NaN; }
      return r.value;
    };
    const position = POSITION_COLUMNS.map(num);
    const velocity = metadata.hasVelocity ? VELOCITY_COLUMNS.map(num) : null;
    const timeText = get('time');
    let time = null, key = NaN;
    if (scale && tfmt) {
      if (tfmt === 'JD') {
        const r = parseNumber(timeText);
        if (!r.ok) error(r.code === 'non-finite-value' ? r.code : 'invalid-time', `Column time: ${r.message}`, { line: row.line });
        else {
          key = r.value;
          if (key < JD_PLAUSIBLE[0] || key > JD_PLAUSIBLE[1]) implausible++;
          time = scale === 'TDB' ? { scale, jd: key } : { scale, unixMs: jdToUnixMs(key) };
        }
      } else {
        const r = parseIso(timeText, scale);
        if (!r.ok) error(r.code, `Column time: ${r.message}`, { line: row.line });
        else {
          if (r.days < GREGORIAN_START_DAYS) preGregorian++;
          if (scale === 'TDB') { key = UNIX_EPOCH_JD + r.days + r.seconds / 86400; time = { scale, jd: key }; }
          else { key = r.days * 86400000 + r.seconds * 1000; time = { scale, unixMs: key }; }
        }
      }
    }
    if (time && prev) {
      if (key === prev.key) error('duplicate-time', `Time ${timeText} repeats the sample on line ${prev.line}`, { line: row.line });
      else if (key < prev.key) error('non-monotonic-time', `Time ${timeText} is earlier than ${prev.text} on line ${prev.line}; samples must be in increasing time order`, { line: row.line });
    }
    if (time) prev = { key, line: row.line, text: timeText };
    samples.push({ line: row.line, timeText, time, position, velocity });
  }
  if (implausible) warn('implausible-julian-date', `${implausible} Julian Date(s) fall outside the years 1600–2600; check that the times are Julian Dates and not Modified Julian Dates`, { field: 'TIME_FORMAT' });
  if (preGregorian) warn('pre-gregorian-date', `${preGregorian} date(s) are before 1582-10-15; ISO 8601 dates are read as proleptic Gregorian, while Horizons and other tools use the Julian calendar there`, { field: 'TIME_FORMAT' });
  if (rows.length === 1) warn('single-sample', 'The file has a single sample, which cannot define a path');
  return finish(samples);
}
