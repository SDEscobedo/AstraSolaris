#!/usr/bin/env node
// Checks of the station at past dates (issue #224): its orbit (src/station-history.mjs) and the parts
// that were there (src/station-parts.mjs). See docs/station.md.
//
//   node scripts/verify-station-history.mjs   (part of pnpm test)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as H from '../src/station-history.mjs';
import * as P from '../src/station-parts.mjs';
import { stationState, describeStation, wingAngle } from '../src/station-orbit.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const bytes = readFileSync(join(ROOT, 'data/station/orbits.bin'));
const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length);
const history = H.readHistory(buffer);
const FIX = JSON.parse(readFileSync(join(ROOT, 'test/fixtures/station/iss-past.json'), 'utf8'));
let failures = 0;
function check(name, fn) {
  try { fn(); console.log(`  ok   ${name}`); } catch (e) { failures++; console.log(`  FAIL ${name}\n       ${e.message}`); }
}
const names = (date) => Object.keys(P.stationAt(Date.parse(date)).parts);

console.log('International Space Station at past dates (issue #224)');

check('the file of past orbits is read, and refused when it is another', () => {
  assert.ok(history && history.count > 4000);
  assert.ok(history.startMs < Date.UTC(1998, 10, 20, 12), 'starts at launch');
  assert.equal(H.readHistory(new ArrayBuffer(100)), null);
  assert.equal(H.readHistory(buffer.slice(0, 5000)), null, 'cut short');
  assert.equal(history.at(history.startMs - 86400000), null);
  assert.equal(history.at(history.endMs + 86400000), null);
});

check('past positions agree with JPL Horizons at instants that were not used in the fit', () => {
  const d = FIX.states.map(([ms, ...r]) => {
    const s = stationState(history.at(ms), ms, 11);
    assert.ok(s, 'no position at ' + new Date(ms).toISOString());
    return Math.hypot(s.r[0] - r[0], s.r[1] - r[1], s.r[2] - r[2]);
  });
  // In the first days Horizons' own trajectory jumps from one hour to the next.
  const first = FIX.states.filter((s) => s[0] < Date.UTC(1998, 11, 1)).length, early = Math.max(...d.splice(0, first));
  d.sort((a, b) => a - b);
  console.log(`       first days: largest ${early.toFixed(1)} km`);
  assert.ok(first === 10 && early < 20);
  console.log(`       ${d.length} states: median ${d[d.length >> 1].toFixed(2)} km, 95 % under ${d[Math.floor(d.length * 0.95)].toFixed(2)} km, largest ${d[d.length - 1].toFixed(2)} km`);
  assert.ok(d.length >= 150 && d[d.length >> 1] < 1 && d[d.length - 1] < 4);
});

check('there is a position at every moment since launch', () => {
  for (let ms = history.startMs + 3600000; ms < history.endMs; ms += 7.3 * 3600000) {
    const s = stationState(history.at(ms), ms, 11), h = s && Math.hypot(...s.r) - 6371;
    assert.ok(h > 150 && h < 480, new Date(ms).toISOString() + ' ' + h);
  }
});

check('every part is a node of the model, and every node is a part with a date', () => {
  const buf = readFileSync(join(ROOT, 'app/models/glTF/iss_igoal_nasa.glb'));
  const nodes = JSON.parse(buf.toString('utf8', 20, 20 + buf.readUInt32LE(12))).nodes.map((n) => n.name || '');
  const inFile = nodes.filter((n) => /^PART_/.test(n)).map((n) => n.slice(5)).concat(nodes.filter((n) => /^WING_/.test(n)));
  assert.equal(new Set(inFile).size, inFile.length, 'twice in the file');
  assert.deepEqual(inFile.concat(Object.keys(P.COPIES)).sort(), Object.keys(P.PARTS).sort());
});

check('dates are in order, and places do not mirror a part', () => {
  for (const [name, p] of Object.entries(P.PARTS)) {
    let last = P.FIRST_LAUNCH_MS - 1;
    for (let i = 0; i < p.length; i += 2) {
      const ms = Date.parse(p[i].length > 10 ? p[i] + 'Z' : p[i] + 'T12:00Z');
      assert.ok(ms > last, name + ' ' + p[i]); last = ms;
      if (!p[i + 1] || p[i + 1] === 'gone') continue;
      const [x, y, z] = p[i + 1].axes, det = x[0] * (y[1] * z[2] - y[2] * z[1]) - x[1] * (y[0] * z[2] - y[2] * z[0]) + x[2] * (y[0] * z[1] - y[1] * z[0]);
      assert.ok(/^Zarya_Array/.test(name) ? det > 0 : det === 1, name + ' ' + det);
    }
  }
});

check('the station grows as it did', () => {
  assert.deepEqual(names('1998-11-25'), ['Zarya_FGB', 'Zarya_Array_Port', 'Zarya_Array_Stbd']);
  assert.ok(names('1999-06-01').includes('Node1') && !names('1999-06-01').includes('Zvezda_SM'));
  assert.ok(names('2001-01-10').includes('Truss_P6') && !names('2001-01-10').includes('USLab'));
  assert.ok(!names('2007-10-01').includes('Columbus') && names('2008-03-01').includes('Columbus'));
  assert.ok(names('2021-07-20').includes('Pirs') && !names('2021-08-10').includes('Pirs') && names('2021-08-10').includes('MLM'));
  assert.ok(!names('2007-09-01').includes('WING_2B') && names('2007-11-10').includes('WING_2B'));
  const today = P.stationAt(Date.parse('2026-12-25T00:00Z'));
  assert.deepEqual(Object.keys(P.PARTS).filter((n) => !(n in today.parts)), ['Pirs'], 'all but Pirs today');
  assert.ok(Object.values(today.parts).every((p) => p === null), 'each at its place in the file');
  assert.ok(P.assemblyStep(Date.UTC(1998, 0, 1)) === 0 && P.assemblyStep(Date.UTC(2010, 0, 1)) > P.assemblyStep(Date.UTC(2009, 0, 1)));
});

check('a wing without the truss joint turns as near to the Sun as its mast allows', () => {
  for (const side of ['PORT', 'STBD']) for (const sun of [[0.3, 0.8, -0.5], [-0.7, -0.1, 0.7], [0, 1, 0]]) {
    const b = wingAngle(sun, side), k = side === 'PORT' ? -1 : 1;     // normal of the cells at rest: -z port, +z starboard
    const n = [0, -Math.sin(b) * k, Math.cos(b) * k];
    assert.ok(Math.abs(n[1] * sun[1] + n[2] * sun[2] - Math.hypot(sun[1], sun[2])) < 1e-9, side);
  }
});

check('the Scientific text names the source of a past orbit', () => {
  const ms = Date.UTC(2010, 5, 1), e = history.at(ms), t = describeStation(e, stationState(e, ms, 11));
  assert.match(t, /Horizons/); assert.doesNotMatch(t, /CelesTrak/);
});

if (failures) { console.error(`${failures} check(s) failed`); process.exit(1); }
console.log('All checks passed.');
