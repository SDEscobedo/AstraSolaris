#!/usr/bin/env node
// Checks for the astra-elements/1 format and parser (issue #84, docs/elements-import.md).
//
//   node scripts/verify-elements.mjs
//
// 1. The Horizons fixtures (test/fixtures/elements/, retrieved 2026-12-14, queries in
//    queries.json) convert to the stored files, parse cleanly, and every value equals the
//    number in the Horizons response.
// 2. The au and km responses describe the same orbit; Horizons' derived columns (AD, N, PR, TA)
//    agree with the parsed elements; derived elements match the given ones.
// 3. Every error and warning has a case, with its code and line number.
// 4. Documentation and portability.

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseElements, CONSISTENCY } from '../src/elements.mjs';
import { horizonsToElements } from './horizons-to-elements.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const FIX = join(ROOT, 'test', 'fixtures', 'elements');
const read = (p) => readFile(p, 'utf8');
const manifest = JSON.parse(await read(join(FIX, 'queries.json')));
const docText = await read(join(ROOT, 'docs', 'elements-import.md'));
const parserSource = await read(join(ROOT, 'src', 'elements.mjs'));

let failures = 0;
const seen = new Set();
function check(label, fn) {
  try { fn(); console.log(`  ok   ${label}`); } catch (e) { failures++; console.log(`  FAIL ${label}\n       ${e.message}`); }
}
const info = (t) => console.log(`       ${t}`);
function parse(text) {
  const r = parseElements(text);
  for (const x of [...r.errors, ...r.warnings]) seen.add(x.code);
  return r;
}

/** The one $$SOE row of a Horizons elements table, by column name, read without the converter. */
function horizonsRow(text) {
  const lines = text.split(/\r?\n/);
  const soe = lines.indexOf('$$SOE');
  const cols = lines.slice(0, soe).find((l) => /^\s*JDTDB\s*,/.test(l)).split(',').map((c) => c.trim());
  const f = lines[soe + 1].split(',').map((c) => c.trim());
  const row = {};
  cols.forEach((c, i) => { if (c) row[c] = f[i]; });
  const gm = /^Keplerian GM\s*:\s*(\S+)\s+(\S+)/m.exec(text);
  const au = /1 au=\s*([\d.]+) km/.exec(text);
  return { row, num: (c) => Number(row[c]), gm: Number(gm[1]), gmUnit: gm[2], auKm: au ? Number(au[1]) : null };
}

const fixtures = {};
for (const f of manifest.files) {
  const text = await read(join(FIX, f.file));
  fixtures[f.file] = { ...f, convertedFile: f.converted, text, h: horizonsRow(text), converted: await read(join(FIX, f.converted)) };
}
const auFix = fixtures['bennu-ecliptic-sun-au-tdb.txt'];
const kmFix = fixtures['bennu-ecliptic-sun-km-tdb.txt'];
const BENNU = auFix.converted;

console.log('1. Horizons fixtures');
for (const f of Object.values(fixtures)) {
  check(`${f.convertedFile} is the converter's output for ${f.file}`, () => {
    assert.equal(horizonsToElements(f.text, { query: f.query, retrieved: manifest.retrieved }), f.converted);
  });
  check(`${f.convertedFile} parses with no errors or warnings, and every value equals the Horizons number`, () => {
    const r = parse(f.converted);
    assert.deepEqual([r.errors, r.warnings], [[], []]);
    const e = r.elements, h = f.h;
    assert.equal(e.epochJdTdb, h.num('JDTDB'));
    for (const [k, c] of [['ec', 'EC'], ['qr', 'QR'], ['a', 'A'], ['inc', 'IN'], ['om', 'OM'], ['w', 'W'], ['ma', 'MA'], ['tpJdTdb', 'Tp']]) assert.equal(e[k], h.num(c), c);
    assert.equal(e.gm.value, h.gm);
    assert.equal(e.gm.unit, h.gmUnit);
    assert.deepEqual(e.derived, []);
    assert.equal(r.metadata.object.id, 2101955);
    assert.equal(r.metadata.source.url, f.query);
  });
}

console.log('\n2. Consistency');
const au = parse(BENNU).elements, km = parse(kmFix.converted).elements;
const AU_KM = auFix.h.auKm; // printed only in the au response: "1 au= 149597870.700 km"
const rel = (a, b) => Math.abs(a / b - 1);
check('the au and km responses describe the same orbit (distances and GM within 1e-15 relative after conversion)', () => {
  for (const k of ['ec', 'inc', 'om', 'w', 'ma', 'tpJdTdb', 'epochJdTdb']) assert.equal(au[k], km[k], k);
  const worst = Math.max(rel(au.qr * AU_KM, km.qr), rel(au.a * AU_KM, km.a), rel(au.gm.kmS, km.gm.value), rel(km.gm.auD, au.gm.value));
  assert.ok(worst <= 1e-15, `${worst}`);
  info(`largest relative difference ${worst.toExponential(2)}`);
});
check("Horizons' derived columns agree with the parsed elements (AD, N, PR, TA)", () => {
  const h = auFix.h;
  const n = Math.sqrt(au.gm.auD / au.a ** 3) * 180 / Math.PI; // deg/day
  const M = au.ma * Math.PI / 180;
  let E = M;
  for (let i = 0; i < 50; i++) E -= (E - au.ec * Math.sin(E) - M) / (1 - au.ec * Math.cos(E));
  const ta = ((2 * Math.atan2(Math.sqrt(1 + au.ec) * Math.sin(E / 2), Math.sqrt(1 - au.ec) * Math.cos(E / 2)) * 180 / Math.PI) + 360) % 360;
  const d = { AD: rel(au.a * (1 + au.ec), h.num('AD')), N: rel(n, h.num('N')), PR: rel(360 / n, h.num('PR')), TA: Math.abs(ta - h.num('TA')) };
  assert.ok(d.AD <= 1e-14 && d.N <= 1e-14 && d.PR <= 1e-14 && d.TA <= 1e-9, JSON.stringify(d));
  info(`AD ${d.AD.toExponential(1)}, N ${d.N.toExponential(1)}, PR ${d.PR.toExponential(1)} relative; TA ${d.TA.toExponential(1)} deg`);
});
const dropColumn = (text, col) => {
  const lines = text.split('\n');
  const hi = lines.findIndex((l) => l.startsWith('EC,'));
  const cols = lines[hi].split(','), vals = lines[hi + 1].split(',');
  const i = cols.indexOf(col);
  cols.splice(i, 1); vals.splice(i, 1);
  lines[hi] = cols.join(','); lines[hi + 1] = vals.join(',');
  return lines.join('\n');
};
check('with A, QR, MA or TP left out, the derived value matches the given one within the documented tolerances', () => {
  const out = [];
  for (const [col, key] of [['A', 'a'], ['QR', 'qr']]) {
    const r = parse(dropColumn(BENNU, col));
    assert.ok(r.ok, JSON.stringify(r.errors));
    assert.deepEqual(r.elements.derived, [col]);
    const d = rel(r.elements[key], au[key]);
    assert.ok(d <= CONSISTENCY.relative, `${col} ${d}`);
    out.push(`${col} ${d.toExponential(1)}`);
  }
  const noMa = parse(dropColumn(BENNU, 'MA'));
  const dMa = Math.abs(noMa.elements.ma - au.ma);
  assert.ok(noMa.ok && noMa.elements.derived[0] === 'MA' && dMa <= CONSISTENCY.angleDeg, `MA ${dMa}`);
  const noTp = parse(dropColumn(BENNU, 'TP'));
  const n = Math.sqrt(au.gm.auD / au.a ** 3) * 180 / Math.PI;
  const dTp = Math.abs(((noTp.elements.tpJdTdb - au.tpJdTdb) * n) % 360); // TP is defined modulo one period
  assert.ok(noTp.ok && noTp.elements.derived[0] === 'TP' && Math.min(dTp, 360 - dTp) <= CONSISTENCY.angleDeg, `TP ${dTp}`);
  out.push(`MA ${dMa.toExponential(1)} deg`, `TP ${(Math.min(dTp, 360 - dTp)).toExponential(1)} deg of mean anomaly`);
  info(out.join(', '));
});
check('the ISO 8601 form of the epoch gives the same Julian Date', () => {
  // TP is left out (MA is given), so only the epoch is written in ISO 8601; the Horizons
  // calendar date of this epoch is "A.D. 2021-Jan-01 00:00:00.0000" (TDB).
  assert.match(auFix.text, /^2459215\.500000000, A\.D\. 2021-Jan-01 00:00:00\.0000,/m);
  const iso = dropColumn(BENNU, 'TP').replace('# EPOCH: 2459215.500000000', '# EPOCH: 2021-01-01T00:00:00').replace('# TIME_FORMAT: JD', '# TIME_FORMAT: ISO8601');
  const r = parse(iso);
  assert.ok(r.ok, JSON.stringify(r.errors));
  assert.equal(r.elements.epochJdTdb, 2459215.5);
});

console.log('\n3. Errors and warnings');
const lineOf = (text, prefix) => text.split('\n').findIndex((l) => l.startsWith(prefix)) + 1;
const ROW = lineOf(BENNU, '2.036');
const HEAD = lineOf(BENNU, 'EC,');
function expect(label, text, code, line) {
  check(`${label} -> ${code}${line ? ` (line ${line})` : ''}`, () => {
    const r = parse(text);
    const hit = [...r.errors, ...r.warnings].find((x) => x.code === code);
    assert.ok(hit, `got ${JSON.stringify([...r.errors, ...r.warnings].map((x) => x.code))}`);
    if (line !== undefined) assert.equal(hit.line, line);
    if (r.errors.length) assert.equal(r.elements, null);
  });
}
const sub = (a, b) => BENNU.replace(a, b);
const setRow = (fn) => { const l = BENNU.split('\n'); const v = l[ROW - 1].split(','); fn(v); l[ROW - 1] = v.join(','); return l.join('\n'); };
const COL = BENNU.split('\n')[HEAD - 1].split(',');
const setEl = (col, value) => setRow((v) => { v[COL.indexOf(col)] = value; });

check('not text -> not-text', () => { const r = parseElements(42); seen.add(r.errors[0].code); assert.equal(r.errors[0].code, 'not-text'); });
expect('no FORMAT', sub('# FORMAT: astra-elements/1\n', ''), 'missing-format');
expect('FORMAT astra-elements/2', sub('astra-elements/1', 'astra-elements/2'), 'unsupported-version', 1);
expect('FORMAT astra-trajectory/1', sub('astra-elements/1', 'astra-trajectory/1'), 'unsupported-value', 1);
expect('no GM_SOURCE line', sub(/# GM_SOURCE: .*\n/, ''), 'gm-without-source', lineOf(BENNU, '# GM:'));
expect('no GM_UNITS line', sub('# GM_UNITS: au^3/d^2\n', ''), 'gm-without-units', lineOf(BENNU, '# GM:'));
expect('no EPOCH', sub(/# EPOCH: .*\n/, ''), 'missing-metadata');
expect('empty EPOCH', sub('# EPOCH: 2459215.500000000', '# EPOCH:'), 'missing-metadata', lineOf(BENNU, '# EPOCH'));
expect('an element written as metadata', sub('# ANGLE_UNITS: deg', '# ANGLE_UNITS: deg\n# EC: 0.2'), 'unknown-metadata', lineOf(BENNU, '# ANGLE_UNITS') + 1);
expect('a "#" line that is not KEY: value', sub('# ANGLE_UNITS: deg', '# ANGLE_UNITS: deg\n# just a note'), 'malformed-metadata-line', lineOf(BENNU, '# ANGLE_UNITS') + 1);
expect('metadata after the element header', BENNU + '# COMMENT: late\n', 'metadata-after-data', ROW + 1);
expect('CENTER given twice with different values', sub('# CENTER: 10', '# CENTER: 10\n# CENTER: 399'), 'conflicting-metadata', lineOf(BENNU, '# CENTER') + 1);
expect('TIME_SCALE UTC', sub('# TIME_SCALE: TDB', '# TIME_SCALE: UTC'), 'unsupported-value', lineOf(BENNU, '# TIME_SCALE'));
expect('REFERENCE_FRAME ICRF', sub('# REFERENCE_FRAME: ECLIPJ2000', '# REFERENCE_FRAME: ICRF'), 'unsupported-value', lineOf(BENNU, '# REFERENCE_FRAME'));
expect('CENTER 399 (geocentric elements)', sub('# CENTER: 10', '# CENTER: 399'), 'unsupported-value', lineOf(BENNU, '# CENTER'));
expect('CENTER 500@10 (Horizons form)', sub('# CENTER: 10', '# CENTER: 500@10'), 'unsupported-value', lineOf(BENNU, '# CENTER'));
expect('DISTANCE_UNITS m', sub('# DISTANCE_UNITS: au', '# DISTANCE_UNITS: m'), 'unsupported-value', lineOf(BENNU, '# DISTANCE_UNITS'));
expect('ANGLE_UNITS rad', sub('# ANGLE_UNITS: deg', '# ANGLE_UNITS: rad'), 'unsupported-value', lineOf(BENNU, '# ANGLE_UNITS'));
expect('GM_UNITS m^3/s^2', sub('# GM_UNITS: au^3/d^2', '# GM_UNITS: m^3/s^2'), 'unsupported-value', lineOf(BENNU, '# GM_UNITS'));
expect('GM negative', sub('# GM: 2.9591220828411951E-04', '# GM: -2.9591220828411951E-04'), 'invalid-value', lineOf(BENNU, '# GM:'));
expect('OBJECT_ID not an integer', sub('# OBJECT_ID: 2101955', '# OBJECT_ID: Bennu'), 'invalid-value', lineOf(BENNU, '# OBJECT_ID'));
expect('GM not a number', sub('# GM: 2.9591220828411951E-04', '# GM: 2.96e-4au'), 'invalid-number', lineOf(BENNU, '# GM:'));
expect('EC not finite', setEl('EC', 'NaN'), 'non-finite-value', ROW);
expect('EPOCH not a Julian Date', sub('# EPOCH: 2459215.500000000', '# EPOCH: 2021-01-01'), 'invalid-time', lineOf(BENNU, '# EPOCH'));
expect('ISO EPOCH with a UTC offset', sub('# TIME_FORMAT: JD', '# TIME_FORMAT: ISO8601').replace('# EPOCH: 2459215.500000000', '# EPOCH: 2021-01-01T00:00:00+01:00'), 'time-zone-offset', lineOf(BENNU, '# EPOCH'));
expect('ISO EPOCH ending in Z with TIME_SCALE TDB', sub('# TIME_FORMAT: JD', '# TIME_FORMAT: ISO8601').replace('# EPOCH: 2459215.500000000', '# EPOCH: 2021-01-01T00:00:00Z'), 'time-scale-conflict', lineOf(BENNU, '# EPOCH'));
expect('VALID_FROM after VALID_TO', sub('# ANGLE_UNITS: deg', '# ANGLE_UNITS: deg\n# VALID_FROM: 2459300.5\n# VALID_TO: 2459200.5'), 'invalid-validity', lineOf(BENNU, '# ANGLE_UNITS') + 2);
expect('no element header', BENNU.split('\n').slice(0, HEAD - 1).join('\n'), 'missing-column-header');
expect("Horizons' derived column N", sub('EC,QR,A', 'EC,N,A').replace('8.966574132163959E-01', '8.249698000175525E-01'), 'unknown-column', HEAD);
expect('a column with no name', sub('EC,QR,A,IN,OM,W,MA,TP', 'EC,QR,A,IN,OM,W,MA,TP,').replace(/(E\+06)$/m, '$1,'), 'unknown-column', HEAD);
expect('EC twice', sub('EC,QR,A', 'EC,EC,A'), 'duplicate-column', HEAD);
expect('no W', dropColumn(BENNU, 'W'), 'missing-element', HEAD);
expect('neither QR nor A', dropColumn(dropColumn(BENNU, 'QR'), 'A'), 'missing-element', HEAD);
expect('neither MA nor TP', dropColumn(dropColumn(BENNU, 'MA'), 'TP'), 'missing-element', HEAD);
expect('a header and no row', BENNU.split('\n').slice(0, HEAD).join('\n'), 'no-elements');
expect('two rows', BENNU + BENNU.split('\n')[ROW - 1] + '\n', 'multiple-element-sets', ROW + 1);
expect('a row with a field missing', setRow((v) => v.pop()), 'wrong-field-count', ROW);
expect('EC negative', setEl('EC', '-0.1'), 'invalid-element', ROW);
expect('A negative', dropColumn(setEl('A', '-1.1'), 'QR'), 'invalid-element', ROW);
expect('QR zero', dropColumn(setEl('QR', '0'), 'A'), 'invalid-element', ROW);
expect('EC 1 (parabolic)', setEl('EC', '1'), 'unsupported-orbit', ROW);
expect('EC 1.2 (hyperbolic)', setEl('EC', '1.2'), 'unsupported-orbit', ROW);
expect('IN 181 deg', setEl('IN', '181'), 'angle-out-of-range', ROW);
expect('OM 360 deg', setEl('OM', '360'), 'angle-out-of-range', ROW);
expect('W negative', setEl('W', '-1'), 'angle-out-of-range', ROW);
expect('MA 400 deg', setEl('MA', '400'), 'angle-out-of-range', ROW);
expect('A and QR disagree (A 1e-8 larger)', setEl('A', String(au.a * (1 + 1e-8))), 'inconsistent-elements', ROW);
expect('MA and TP disagree (MA 1e-5 deg larger)', setEl('MA', String(au.ma + 1e-5)), 'inconsistent-elements', ROW);
check('values just inside the consistency tolerances are accepted', () => {
  assert.ok(parse(setEl('A', String(au.a * (1 + 0.5 * CONSISTENCY.relative)))).ok);
  assert.ok(parse(setEl('MA', String(au.ma + 0.5 * CONSISTENCY.angleDeg))).ok);
});
expect('no OBJECT_NAME or OBJECT_ID', sub(/# OBJECT_NAME: .*\n# OBJECT_ID: .*\n/, ''), 'missing-object');
expect('no SOURCE or SOURCE_URL', sub(/# SOURCE: .*\n# SOURCE_URL: .*\n/, ''), 'missing-provenance');
expect('RETRIEVED not a date', sub('# RETRIEVED: 2026-12-14', '# RETRIEVED: yesterday'), 'invalid-provenance', lineOf(BENNU, '# RETRIEVED'));
expect('CENTER repeated with the same value', sub('# CENTER: 10', '# CENTER: 10\n# CENTER: 10'), 'duplicate-metadata', lineOf(BENNU, '# CENTER') + 1);
expect('an X_ field', sub('# ANGLE_UNITS: deg', '# ANGLE_UNITS: deg\n# X_ORBIT_SOLUTION: 107'), 'extension-metadata', lineOf(BENNU, '# ANGLE_UNITS') + 1);
expect('EPOCH outside VALID_FROM to VALID_TO', sub('# ANGLE_UNITS: deg', '# ANGLE_UNITS: deg\n# VALID_FROM: 2459300.5\n# VALID_TO: 2459400.5'), 'epoch-outside-validity', lineOf(BENNU, '# EPOCH'));

console.log('\n4. Documentation and portability');
const docCodes = (heading) => {
  const part = docText.split(`\n## ${heading}\n`)[1].split('\n## ')[0];
  return [...part.matchAll(/^\| `([a-z-]+)` \|/gm)].map((m) => m[1]);
};
check('every documented error and warning code is produced by a case above', () => {
  const missing = [...docCodes('Errors'), ...docCodes('Warnings')].filter((c) => !seen.has(c));
  assert.deepEqual(missing, []);
});
check('every code the parser emits is documented', () => {
  const documented = new Set([...docCodes('Errors'), ...docCodes('Warnings')]);
  const emitted = [...parserSource.matchAll(/\b(?:error|warn)\('([a-z-]+)'/g)].map((m) => m[1]);
  const fromHelpers = ['invalid-number', 'non-finite-value', 'invalid-time', 'time-zone-offset', 'time-scale-conflict'];
  const undocumented = [...new Set([...emitted, ...fromHelpers, ...seen])].filter((c) => !documented.has(c));
  assert.deepEqual(undocumented, []);
});
check('the documented consistency tolerances are the parser\'s', () => {
  assert.match(docText, /^\| `QR` and `A` \| .+? \| 1 × 10⁻⁹ \| /m);
  assert.match(docText, /^\| `MA` and `TP` \| .+? \| 1 × 10⁻⁶ deg \| /m);
  assert.deepEqual(CONSISTENCY, { relative: 1e-9, angleDeg: 1e-6 });
});
check('the documented example is the fixture and parses', () => {
  const example = docText.split('## File layout\n\n```\n')[1].split('```')[0];
  const fixture = BENNU.split('\n').filter((l) => !/^# (SOURCE_URL|COMMENT):/.test(l)).join('\n');
  assert.equal(example.replace(/^# SOURCE_URL: .*\n/m, ''), fixture);
  assert.ok(parse(example.replace(/^# SOURCE_URL: .*\n/m, `# SOURCE_URL: ${auFix.query}\n`)).ok);
});
check('the parser runs in a browser: only the trajectory helpers are imported, no Node or DOM globals, no ES2020 syntax', () => {
  const code = parserSource.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.deepEqual([...code.matchAll(/^import .* from '([^']+)';$/gm)].map((m) => m[1]), ['./trajectory.mjs']);
  assert.ok(!/\b(?:process|require|Buffer|window|document|globalThis)\b/.test(code));
  assert.ok(!/\?\.|\?\?/.test(code), 'optional chaining or nullish coalescing');
});

console.log(failures ? `\n${failures} check(s) failed` : '\nAll elements checks passed');
process.exit(failures ? 1 : 0);
