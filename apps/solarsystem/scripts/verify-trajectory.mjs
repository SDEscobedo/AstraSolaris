#!/usr/bin/env node
// Check the trajectory input format and its parser (issue #69, docs/trajectory-import.md).
//
//   node scripts/verify-trajectory.mjs   (part of pnpm test)
//
//   1. Horizons fixture: the checked-in trajectory file is exactly what
//      scripts/horizons-to-trajectory.mjs makes from the verbatim Horizons response, and every
//      parsed value equals the number in that response.
//   2. Variants: the same data written with ISO 8601 or Julian Date times, in km or au, with
//      different layout, column order, letter case or line endings, parse to the same
//      normalized samples. Responses for other frames, origins and units parse cleanly.
//   3. Errors: each failure class produces its specific error code and no samples.
//   4. Warnings: flagged-but-usable input keeps its samples and reports the warning.
//   5. Documentation and portability: every error and warning code is documented and
//      exercised, and the parser has no Node or DOM dependency.

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseTrajectory, REQUIRED_FIELDS } from '../src/trajectory.mjs';
import { horizonsToTrajectory } from './horizons-to-trajectory.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const FIX = join(ROOT, 'test', 'fixtures', 'trajectory');
const read = (p) => readFile(p, 'utf8');

const manifest = JSON.parse(await read(join(FIX, 'horizons', 'queries.json')));
const responses = {};
for (const f of manifest.files) responses[f.file.replace(/^juno-|\.txt$/g, '')] = { ...f, text: await read(join(FIX, 'horizons', f.file)) };
const convert = (key, time = 'jd') => horizonsToTrajectory(responses[key].text, { query: responses[key].query, retrieved: manifest.retrieved, time });
const fixtureText = await read(join(FIX, 'juno-earth-flyby-2013.csv'));
// The input format part of the doc; the transformation section (#70) is checked by
// scripts/verify-trajectory-transform.mjs.
const docText = (await read(join(ROOT, 'docs', 'trajectory-import.md'))).split('\n## Transformation into the model frame')[0];
const parserSource = await read(join(ROOT, 'src', 'trajectory.mjs'));

let failures = 0;
const seen = new Set();
function check(label, fn) {
  try { fn(); console.log(`  ok   ${label}`); } catch (e) { failures++; console.log(`  FAIL ${label}\n       ${e.message}`); }
}
/** parseTrajectory, recording every error and warning code that the checks exercise. */
function parse(text, opts) {
  const r = parseTrajectory(text, opts);
  for (const x of [...r.errors, ...r.warnings]) seen.add(x.code);
  return r;
}
const codes = (list) => list.map((x) => x.code);
function assertClean(r, label = '') {
  assert.deepEqual(r.errors, [], `${label} errors: ${JSON.stringify(r.errors)}`);
}

/** Rows of the $$SOE block as numbers, read independently of the converter. */
function horizonsRows(text) {
  const lines = text.split(/\r?\n/);
  return lines.slice(lines.indexOf('$$SOE') + 1, lines.indexOf('$$EOE')).map((l) => {
    const f = l.split(',').map((s) => s.trim());
    return { jd: Number(f[0]), calendar: f[1], values: f.slice(2).filter((s) => s !== '').map(Number) };
  });
}
/** "[1 au= 149597870.700 km, 1 day= 86400.0 s]" from a Horizons response in au. */
function horizonsAu(text) {
  const m = /\[1 au=\s*([\d.]+) km, 1 day=\s*([\d.]+) s\]/.exec(text);
  assert.ok(m, 'au definition not found in the Horizons response');
  return { km: Number(m[1]), daySeconds: Number(m[2]) };
}
const strip = (samples) => samples.map(({ time, position, velocity }) => ({ time, position, velocity }));

// Line-level edits of the checked-in fixture.
const fixtureLines = fixtureText.trimEnd().split('\n');
const headerIdx = fixtureLines.findIndex((l) => l.startsWith('time,'));
const metaLines = fixtureLines.slice(0, headerIdx);
const dataLines = fixtureLines.slice(headerIdx + 1);
const build = ({ meta = metaLines, header = fixtureLines[headerIdx], data = dataLines } = {}) => [...meta, header, ...data].join('\n') + '\n';
const withoutMeta = (key) => metaLines.filter((l) => !l.startsWith(`# ${key}:`));
const setMeta = (key, value) => metaLines.map((l) => (l.startsWith(`# ${key}:`) ? `# ${key}: ${value}` : l));
const setField = (row, col, value) => dataLines.map((l, i) => (i === row ? l.split(',').map((f, j) => (j === col ? value : f)).join(',') : l));
const dropColumns = (names) => {
  const cols = fixtureLines[headerIdx].split(',');
  const keep = cols.map((c, i) => (names.includes(c) ? -1 : i)).filter((i) => i >= 0);
  const pick = (l) => keep.map((i) => l.split(',')[i]).join(',');
  return { header: pick(fixtureLines[headerIdx]), data: dataLines.map(pick) };
};

console.log('1. Horizons fixture (Juno, Earth flyby 2013-10-09, retrieved ' + manifest.retrieved + ')');
const base = parse(fixtureText);
check('the checked-in file is the converter output for the verbatim Horizons response', () => {
  assert.equal(convert('ecliptic-earth-km-tdb'), fixtureText);
  assert.ok(fixtureText.includes(`# SOURCE_URL: ${responses['ecliptic-earth-km-tdb'].query}`), 'query URL not recorded');
  assert.ok(fixtureText.includes(`# RETRIEVED: ${manifest.retrieved}`), 'retrieval date not recorded');
});
check('parses with no errors or warnings, with the metadata of the Horizons header', () => {
  assertClean(base);
  assert.deepEqual(base.warnings, []);
  const m = base.metadata;
  assert.deepEqual(
    [m.format, m.version, m.timeScale, m.timeFormat, m.frame, m.origin, m.correction, m.positionUnit, m.velocityUnit, m.hasVelocity, m.object.id],
    ['astra-trajectory', 1, 'TDB', 'JD', 'ECLIPJ2000', 399, 'NONE', 'km', 'km/s', true, -61],
  );
});
check('every sample equals the Horizons row it came from', () => {
  const rows = horizonsRows(responses['ecliptic-earth-km-tdb'].text);
  assert.equal(base.samples.length, rows.length);
  assert.equal(rows.length, 13);
  base.samples.forEach((s, i) => {
    assert.deepEqual(s.time, { scale: 'TDB', jd: rows[i].jd });
    assert.deepEqual([...s.position, ...s.velocity], rows[i].values);
  });
});

console.log('\n2. Variants parse to the same normalized samples');
check('ISO 8601 and Julian Date times in TDB (both columns of one Horizons response): same instants within 0.1 ms', () => {
  const iso = parse(convert('ecliptic-earth-km-tdb', 'iso'));
  assertClean(iso, 'iso');
  assert.equal(iso.metadata.timeFormat, 'ISO8601');
  assert.equal(iso.samples.length, base.samples.length);
  let worst = 0;
  iso.samples.forEach((s, i) => {
    assert.equal(s.time.scale, 'TDB');
    worst = Math.max(worst, Math.abs(s.time.jd - base.samples[i].time.jd) * 86400e3);
    assert.deepEqual([s.position, s.velocity], [base.samples[i].position, base.samples[i].velocity]);
  });
  assert.ok(worst < 0.1, `largest difference ${worst} ms`);
  console.log(`       largest ISO − JD difference ${(worst * 1e3).toFixed(1)} µs (Horizons prints JD to 1e-9 d)`);
});
check('ISO 8601 and Julian Date times in UTC (Horizons TIME_TYPE=UT): same instants within 0.1 ms', () => {
  const jd = parse(convert('ecliptic-earth-km-utc', 'jd'));
  const iso = parse(convert('ecliptic-earth-km-utc', 'iso'));
  assertClean(jd, 'jd'); assertClean(iso, 'iso');
  assert.equal(jd.metadata.timeScale, 'UTC');
  let worst = 0;
  iso.samples.forEach((s, i) => {
    assert.equal(s.time.scale, 'UTC');
    assert.equal(s.time.unixMs, Date.parse(`${s.timeText}Z`), 'UTC instant differs from JavaScript time');
    worst = Math.max(worst, Math.abs(s.time.unixMs - jd.samples[i].time.unixMs));
    assert.deepEqual([s.position, s.velocity], [jd.samples[i].position, jd.samples[i].velocity]);
  });
  assert.ok(worst < 0.1, `largest difference ${worst} ms`);
});
check('km and km/s versus au and au/d (two Horizons responses): same times, positions within 1 mm, velocities within 1 µm/s', () => {
  const au = parse(convert('ecliptic-earth-au-tdb'));
  assertClean(au, 'au');
  assert.deepEqual([au.metadata.positionUnit, au.metadata.velocityUnit], ['au', 'au/d']);
  const { km, daySeconds } = horizonsAu(responses['ecliptic-earth-au-tdb'].text);
  let dr = 0, dv = 0;
  au.samples.forEach((s, i) => {
    const b = base.samples[i];
    assert.deepEqual(s.time, b.time);
    for (let k = 0; k < 3; k++) {
      dr = Math.max(dr, Math.abs(s.position[k] * km - b.position[k]));
      dv = Math.max(dv, Math.abs((s.velocity[k] * km) / daySeconds - b.velocity[k]));
    }
  });
  assert.ok(dr < 1e-6, `position difference ${dr} km`);
  assert.ok(dv < 1e-9, `velocity difference ${dv} km/s`);
  console.log(`       largest differences ${(dr * 1e6).toFixed(3)} mm, ${(dv * 1e9).toFixed(3)} µm/s (1 au = ${km} km from the Horizons response)`);
});
check('layout variants: CRLF, BOM, blank and bare "#" lines, spacing, letter case, metadata and column order', () => {
  const cols = fixtureLines[headerIdx].split(',');
  const order = [6, 0, 3, 1, 5, 2, 4]; // vz,time,z,x,vy,y,vx
  const reorder = (l) => order.map((i) => l.split(',')[i]).join(' , ');
  const meta = [...metaLines].reverse().map((l) => l.replace(/^# ([A-Z_]+): (.*)$/, (_, k, v) => `#  ${k.toLowerCase()} :   ${/^(TIME_|POSITION|VELOCITY|REFERENCE|CORRECTION)/.test(k) ? v.toLowerCase() : v}`));
  const text = '﻿\r\n#\r\n' + [...meta, '', order.map((i) => cols[i].toUpperCase()).join(','), '', ...dataLines.map(reorder), ''].join('\r\n');
  const r = parse(text);
  assertClean(r);
  assert.deepEqual(strip(r.samples), strip(base.samples));
  assert.equal(r.metadata.frame, 'ECLIPJ2000');
  assert.equal(r.metadata.velocityUnit, 'km/s');
});
check('positions only: same times and positions, no velocity', () => {
  const { header, data } = dropColumns(['vx', 'vy', 'vz']);
  const r = parse(build({ meta: withoutMeta('VELOCITY_UNITS'), header, data }));
  assertClean(r);
  assert.deepEqual(r.warnings, []);
  assert.equal(r.metadata.hasVelocity, false);
  assert.deepEqual(r.samples.map((s) => [s.time, s.position, s.velocity]), base.samples.map((s) => [s.time, s.position, null]));
});
check('ICRF frame, Sun center (10), au and au/d: parses with the stated metadata and the same times', () => {
  const r = parse(convert('icrf-sun-au-tdb'));
  assertClean(r);
  const m = r.metadata;
  assert.deepEqual([m.frame, m.origin, m.positionUnit, m.velocityUnit], ['ICRF', 10, 'au', 'au/d']);
  assert.deepEqual(r.samples.map((s) => s.time), base.samples.map((s) => s.time));
  r.samples.forEach((s, i) => assert.deepEqual([...s.position, ...s.velocity], horizonsRows(responses['icrf-sun-au-tdb'].text)[i].values));
});
check('Solar System barycenter (0), km, positions only (VEC_TABLE=1): parses with the stated metadata', () => {
  const r = parse(convert('ecliptic-ssb-km-tdb-positions'));
  assertClean(r);
  const m = r.metadata;
  assert.deepEqual([m.frame, m.origin, m.positionUnit, m.velocityUnit, m.hasVelocity], ['ECLIPJ2000', 0, 'km', null, false]);
  assert.deepEqual(r.samples.map((s) => s.time), base.samples.map((s) => s.time));
});
check('the converter refuses Horizons output it does not recognize', () => {
  const t = responses['ecliptic-earth-km-tdb'].text;
  const opts = { query: 'q', retrieved: manifest.retrieved };
  assert.throws(() => horizonsToTrajectory(t.replace('GEOMETRIC cartesian states', 'Apparent cartesian states'), opts), /not geometric/);
  assert.throws(() => horizonsToTrajectory(t.replace('Reference frame : Ecliptic of J2000.0', 'Reference frame : FK4/B1950'), opts), /Reference frame/);
  assert.throws(() => horizonsToTrajectory(t.replace('Center-site name: BODY CENTER', 'Center-site name: GEOCENTRIC'), opts), /BODY CENTER/);
  assert.throws(() => horizonsToTrajectory(t.replace('Output units    : KM-S', 'Output units    : AU-S'), opts), /Output units/);
  assert.throws(() => horizonsToTrajectory(t, { retrieved: manifest.retrieved }), /query URL/);
});

console.log('\n3. Errors: each failure class has its own code and returns no samples');
function expectError(label, text, code, extra = {}, opts) {
  check(`${label} -> ${code}`, () => {
    const r = parse(text, opts);
    const hit = r.errors.find((e) => e.code === code && Object.entries(extra).every(([k, v]) => e[k] === v));
    assert.ok(hit, `expected ${code} ${JSON.stringify(extra)}, got ${JSON.stringify(r.errors)}`);
    assert.ok(typeof hit.message === 'string' && hit.message.length > 0, 'error has no message');
    assert.deepEqual(r.samples, [], 'samples returned despite errors');
  });
}
const row = (i) => dataLines[i];
// Missing or unknown metadata
expectError('no FORMAT line', build({ meta: withoutMeta('FORMAT') }), 'missing-format', { field: 'FORMAT' });
expectError('FORMAT astra-trajectory/2', build({ meta: setMeta('FORMAT', 'astra-trajectory/2') }), 'unsupported-version', { field: 'FORMAT' });
expectError('FORMAT of another format', build({ meta: setMeta('FORMAT', 'horizons') }), 'unsupported-value', { field: 'FORMAT' });
for (const key of REQUIRED_FIELDS.filter((k) => k !== 'FORMAT')) {
  expectError(`no ${key}`, build({ meta: withoutMeta(key) }), 'missing-metadata', { field: key });
}
expectError('empty TIME_SCALE', build({ meta: setMeta('TIME_SCALE', '') }), 'missing-metadata', { field: 'TIME_SCALE' });
expectError('unknown field FRAME', build({ meta: [...metaLines, '# FRAME: ECLIPJ2000'] }), 'unknown-metadata', { field: 'FRAME' });
expectError('free-text line in the header block', build({ meta: [...metaLines, '# positions from our mission analysis'] }), 'malformed-metadata-line', { line: metaLines.length + 1 });
for (const [key, value] of [
  ['TIME_SCALE', 'TT'], ['TIME_SCALE', 'UT1'], ['TIME_FORMAT', 'MJD'], ['POSITION_UNITS', 'm'], ['POSITION_UNITS', 'AU-D'],
  ['REFERENCE_FRAME', 'J2000'], ['REFERENCE_FRAME', 'ECLIPDATE'], ['ORIGIN', '499'], ['ORIGIN', '500@399'], ['ORIGIN', 'Earth'],
  ['CORRECTION', 'LT+S'], ['CORRECTION', 'apparent'], ['VELOCITY_UNITS', 'KM-S'], ['VELOCITY_UNITS', 'm/s'],
]) {
  expectError(`${key} ${value}`, build({ meta: setMeta(key, value) }), 'unsupported-value', { field: key });
}
expectError('OBJECT_ID not an integer', build({ meta: setMeta('OBJECT_ID', 'Juno') }), 'invalid-value', { field: 'OBJECT_ID' });
// Mixed frames and origins
expectError('a second REFERENCE_FRAME', build({ meta: [...metaLines, '# REFERENCE_FRAME: ICRF'] }), 'mixed-frames', { field: 'REFERENCE_FRAME' });
expectError('a second ORIGIN', build({ meta: [...metaLines, '# ORIGIN: 10'] }), 'mixed-origins', { field: 'ORIGIN' });
expectError('a second TIME_SCALE', build({ meta: [...metaLines, '# TIME_SCALE: UTC'] }), 'conflicting-metadata', { field: 'TIME_SCALE' });
expectError('two files concatenated (ICRF/Sun after ecliptic/Earth)', fixtureText + convert('icrf-sun-au-tdb'), 'metadata-after-data');
// Velocity without units, incomplete velocity
expectError('velocity columns without VELOCITY_UNITS', build({ meta: withoutMeta('VELOCITY_UNITS') }), 'velocity-without-units', { field: 'VELOCITY_UNITS' });
expectError('vx and vy without vz', build(dropColumns(['vz'])), 'incomplete-velocity');
// Columns and rows
expectError('no column header', metaLines.join('\n') + '\n', 'missing-column-header');
expectError('header without z', build(dropColumns(['z'])), 'missing-column');
expectError('unknown column r', build({ header: fixtureLines[headerIdx] + ',r', data: dataLines.map((l) => l + ',1') }), 'unknown-column');
expectError('trailing comma (Horizons row ends)', build({ header: fixtureLines[headerIdx] + ',', data: dataLines.map((l) => l + ',') }), 'unknown-column');
expectError('column x twice', build({ header: fixtureLines[headerIdx].replace(',y,', ',x,') }), 'duplicate-column');
expectError('header and no rows', build({ data: [] }), 'no-samples');
expectError('row with a missing field', build({ data: [row(0).split(',').slice(0, -1).join(','), ...dataLines.slice(1)] }), 'wrong-field-count', { line: headerIdx + 2 });
// Non-finite and malformed values
for (const [col, value] of [[1, 'NaN'], [2, 'Infinity'], [3, '-inf'], [1, '1e999'], [5, 'nan'], [0, 'NaN']]) {
  expectError(`${value} in column ${fixtureLines[headerIdx].split(',')[col]}`, build({ data: setField(3, col, value) }), 'non-finite-value', { line: headerIdx + 5 });
}
for (const value of ['', '12abc', '0x10', '1,5']) {
  expectError(`"${value}" as a number`, build({ data: setField(3, 2, value) }), value === '1,5' ? 'wrong-field-count' : 'invalid-number', { line: headerIdx + 5 });
}
// Time order
expectError('a repeated time', build({ data: [...dataLines.slice(0, 5), row(4).replace(/^[^,]+/, row(4).split(',')[0]), ...dataLines.slice(5)] }), 'duplicate-time', { line: headerIdx + 7 });
expectError('two rows swapped', build({ data: [row(0), row(2), row(1), ...dataLines.slice(3)] }), 'non-monotonic-time', { line: headerIdx + 4 });
// Time values
const isoText = convert('ecliptic-earth-km-tdb', 'iso');
const isoLines = isoText.trimEnd().split('\n');
const isoWith = (time, scale = 'TDB') => isoLines.map((l, i) => (i === headerIdx + 1 ? l.replace(/^[^,]+/, time) : l.startsWith('# TIME_SCALE:') ? `# TIME_SCALE: ${scale}` : l)).join('\n') + '\n';
expectError('ISO time with a UTC offset', isoWith('2013-10-09T18:20:00+02:00', 'UTC'), 'time-zone-offset');
expectError('ISO time ending in Z with TIME_SCALE TDB', isoWith('2013-10-09T18:20:00Z'), 'time-scale-conflict');
expectError('UTC time with seconds 60.5 (only possible in a leap second)', isoWith('2013-10-09T18:19:60.5', 'UTC'), 'leap-second');
expectError('TDB time with seconds 60', isoWith('2013-10-09T18:19:60'), 'invalid-time');
expectError('February 30', isoWith('2013-02-30T00:00:00'), 'invalid-time');
expectError('date without a time', isoWith('2013-10-09'), 'invalid-time');
expectError('Julian Date in an ISO 8601 file', isoWith('2456575.263888889'), 'invalid-time');
expectError('ISO time in a JD file', build({ data: setField(0, 0, '2013-10-09T18:20:00') }), 'invalid-time');
// Input and limits
expectError('input that is not text', undefined, 'not-text');
expectError('more errors than maxErrors', build({ data: dataLines.map((l) => l.replace(/^[^,]+/, 'NaN')) }), 'error-limit', {}, { maxErrors: 5 });

console.log('\n4. Warnings keep the samples');
function expectWarning(label, text, code) {
  check(`${label} -> warning ${code}`, () => {
    const r = parse(text);
    assertClean(r);
    assert.ok(r.warnings.some((w) => w.code === code), `expected warning ${code}, got ${JSON.stringify(r.warnings)}`);
    assert.ok(r.samples.length > 0, 'no samples');
  });
}
expectWarning('no SOURCE or SOURCE_URL', build({ meta: metaLines.filter((l) => !/^# SOURCE(_URL)?:/.test(l)) }), 'missing-provenance');
expectWarning('no OBJECT_NAME or OBJECT_ID', build({ meta: metaLines.filter((l) => !/^# OBJECT_/.test(l)) }), 'missing-object');
expectWarning('RETRIEVED not a date', build({ meta: setMeta('RETRIEVED', 'last week') }), 'invalid-provenance');
for (const value of ['2026-12-12Tnot-a-time', '2026-12-12T25:00', '2026-12-12T12:00:00+25:00', '2026-02-30', '2026-12-12 12:00', '2026-12-12T12', '2026-12-12T12:00:00Zjunk']) {
  expectWarning(`RETRIEVED "${value}"`, build({ meta: setMeta('RETRIEVED', value) }), 'invalid-provenance');
}
check('valid RETRIEVED dates and date-times give no provenance warning', () => {
  for (const value of ['2026-12-12', '2026-12-12T16:00', '2026-12-12T16:00:11Z', '2026-12-11T01:58:47.917Z', '2026-12-12T08:00:11-08:00', '2016-12-31T23:59:60Z']) {
    const r = parse(build({ meta: setMeta('RETRIEVED', value) }));
    assertClean(r, value);
    assert.deepEqual(r.warnings, [], `${value}: ${JSON.stringify(r.warnings)}`);
    assert.equal(r.metadata.source.retrieved, value);
  }
});
expectWarning('X_ extension field', build({ meta: [...metaLines, '# X_MISSION_PHASE: Earth flyby'] }), 'extension-metadata');
expectWarning('the same ORIGIN twice', build({ meta: [...metaLines, '# ORIGIN: 399'] }), 'duplicate-metadata');
expectWarning('VELOCITY_UNITS without velocity columns', build(dropColumns(['vx', 'vy', 'vz'])), 'unused-velocity-units');
expectWarning('a single sample', build({ data: [row(0)] }), 'single-sample');
expectWarning('Modified Julian Dates in a JD file', build({ data: dataLines.map((l) => l.replace(/^24/, '')) }), 'implausible-julian-date');
expectWarning('ISO date before the Gregorian calendar', isoWith('1500-01-01T00:00:00'), 'pre-gregorian-date');
check('extension fields are kept verbatim and COMMENT lines are collected', () => {
  const r = parse(build({ meta: [...metaLines, '# X_MISSION_PHASE: Earth flyby', '# COMMENT: second comment'] }));
  assert.deepEqual(r.metadata.extensions, { X_MISSION_PHASE: 'Earth flyby' });
  assert.equal(r.metadata.comments.length, 2);
});

console.log('\n5. Documentation and portability');
const documented = new Set([...docText.matchAll(/^\| `([a-z]+(?:-[a-z]+)+)` \|/gm)].map((m) => m[1]));
check('every error and warning code produced by the parser is documented', () => {
  const emitted = [...parserSource.matchAll(/(?:(?:error|warn)\(|code: |\? |: )'([a-z]+(?:-[a-z]+)+)'/g)].map((m) => m[1]);
  assert.ok(emitted.length > 30, `only ${emitted.length} codes found in the parser source`);
  const missing = [...new Set([...seen, ...emitted])].filter((c) => !documented.has(c));
  assert.deepEqual(missing, [], `not in docs/trajectory-import.md: ${missing.join(', ')}`);
});
check('every documented code is exercised by these checks', () => {
  const unexercised = [...documented].filter((c) => !seen.has(c));
  assert.deepEqual(unexercised, [], `never produced: ${unexercised.join(', ')}`);
});
check('every required field is documented', () => {
  for (const k of REQUIRED_FIELDS) assert.ok(docText.includes(`\`${k}\``), `${k} not in the doc`);
});
check('the parser runs in a browser: no Node, DOM or Three.js imports', () => {
  const imports = [...parserSource.matchAll(/^import .* from '([^']+)';$/gm)].map((m) => m[1]);
  assert.deepEqual(imports, ['./ephemeris.mjs']);
  assert.ok(!/\b(?:require\(|process\.|document\.|window\.)/.test(parserSource));
});

console.log(failures ? `\n${failures} check(s) failed` : '\nAll trajectory checks passed');
process.exit(failures ? 1 : 0);
