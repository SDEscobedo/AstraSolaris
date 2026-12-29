#!/usr/bin/env node
// Checks of the International Space Station (issue #211, src/station-orbit.mjs, docs/station.md).
//
//   node scripts/verify-station.mjs   (part of pnpm test)
//
// The orbit is compared with JPL Horizons states of the same days; no network is used.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ShaderChunk, Vector3 } from 'three';
import * as S from '../src/station-orbit.mjs';
import { stationAt } from '../src/station-parts.mjs';
import { FULL_MOON_LIGHT } from '../src/photometry.mjs';
import { createFlight } from '../src/station-flight.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const FIX = JSON.parse(readFileSync(join(ROOT, 'test/fixtures/station/iss-2026-12-24.json'), 'utf8'));
const MODEL = JSON.parse(readFileSync(join(ROOT, 'test/fixtures/station/model.json'), 'utf8'));
let failures = 0;
function check(name, fn) {
  try { fn(); console.log(`  ok   ${name}`); } catch (e) { failures++; console.log(`  FAIL ${name}\n       ${e.message}`); }
}
const norm = (a) => Math.hypot(...a), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const elements = S.parseElements(FIX.elements);

console.log('International Space Station (issue #211)');

check('elements: read, and refused when damaged or of another satellite', () => {
  assert.equal(new Date(elements.epochMs).toISOString().slice(0, 19), '2026-12-24T11:27:42');
  assert.equal(S.parseElements(FIX.elements.replace('51.6329', '51.6328')), null, 'wrong checksum');
  assert.equal(S.parseElements(FIX.elements.replace(/25544/g, '25545')), null, 'another satellite');
  for (const bad of ['', 'No GP data found', '<html></html>', null, undefined]) assert.equal(S.parseElements(bad), null);
});

check('position and velocity agree with JPL Horizons as docs/station.md says', () => {
  const worst = { 1: 0, 3: 0, 7: 0 };
  let speed = 0, n = 0;
  for (const [ms, ...h] of FIX.states) {
    const s = S.stationState(elements, ms);
    if (!s) continue;
    n++;
    const d = norm(s.r.map((x, i) => x - h[i])), age = Math.abs(s.ageDays);
    for (const k of [1, 3, 7]) if (age <= k) worst[k] = Math.max(worst[k], d);
    speed = Math.max(speed, norm(s.v.map((x, i) => x - h[3 + i])));
  }
  console.log(`       ${n} states; largest difference: ${worst[1].toFixed(2)} km within 1 day, ${worst[3].toFixed(2)} km within 3, ${worst[7].toFixed(2)} km within 7; velocity ${(speed * 1000).toFixed(1)} m/s`);
  assert.ok(n > 80);
  assert.ok(worst[1] < 1 && worst[3] < 2 && worst[7] < 7, JSON.stringify(worst));
  assert.ok(speed < 0.01);
});

check('no position farther than 7 days from the elements', () => {
  for (const sign of [-1, 1]) {
    assert.ok(S.stationState(elements, elements.epochMs + sign * 6.99 * 86400000));
    assert.equal(S.stationState(elements, elements.epochMs + sign * 7.01 * 86400000), null);
  }
  assert.equal(S.stationState(null, elements.epochMs), null);
});

check('the ground track stays within the inclination, and the height is that of the station', () => {
  let top = 0;
  for (let i = 0; i < 200; i++) {
    const ms = elements.epochMs + i * 30000, p = S.subStationPoint(S.stationState(elements, ms), ms);
    top = Math.max(top, Math.abs(p.lat));
    assert.ok(p.heightKm > 400 && p.heightKm < 445, 'height ' + p.heightKm);
    assert.ok(p.lon >= -180 && p.lon <= 180);
  }
  assert.ok(top > 51.3 && top < 52, 'highest latitude ' + top);
});

check('model axes: right-handed, belly to Earth, nose along the flight', () => {
  const s = S.stationState(elements, elements.epochMs), [f, d, p] = S.stationAxes(s);
  for (const a of [f, d, p]) assert.ok(Math.abs(norm(a) - 1) < 1e-12);
  assert.ok(Math.abs(dot(f, d)) < 1e-12 && Math.abs(dot(f, p)) < 1e-12);
  assert.ok(dot(d, s.r) / norm(s.r) < -0.999999 && dot(f, s.v) / norm(s.v) > 0.9999);
  assert.ok(dot([f[1] * d[2] - f[2] * d[1], f[2] * d[0] - f[0] * d[2], f[0] * d[1] - f[1] * d[0]], p) > 0.999999);
});

check('solar arrays: the cells of every wing face the Sun, with the masts across it', () => {
  const turnZ = (a, [x, y, z]) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a), z];
  const turnX = (a, [x, y, z]) => [x, y * Math.cos(a) - z * Math.sin(a), y * Math.sin(a) + z * Math.cos(a)];
  for (let i = 0; i < 500; i++) {
    const q = i * 2.399963, c = 1 - 2 * (i + 0.5) / 500, r = Math.sqrt(1 - c * c), sun = [r * Math.cos(q), r * Math.sin(q), c];
    const a = S.arrayAngles(sun);
    // Cells in the model at rest: port wings face starboard (-z), starboard wings face port (+z).
    for (const [side, cells] of [['PORT', [0, 0, -1]], ['STBD', [0, 0, 1]]])
      assert.ok(dot(turnZ(a.alpha, turnX(a.beta[side], cells)), sun) > 1 - 1e-12, side + ' ' + sun);
    assert.ok(Math.abs(dot(turnZ(a.alpha, [1, 0, 0]), sun)) < 1e-12, 'mast');
    assert.ok(dot(turnZ(a.alpha, [0, 1, 0]), sun) < 0, 'truss radiators away from the Sun');
  }
});

check('radiators: edge-on away from rewind, continuous and inside commanded limits', () => {
  for (const sun of [[1, 1, 0], [-1, 1, 0], [1, -2, 1], [-1, -2, 1]]) {
    const gamma = S.radiatorAngle(sun);
    assert.ok(Math.abs(-Math.sin(gamma) * sun[0] + Math.cos(gamma) * sun[1]) < 1e-12);
  }
  assert.equal(S.radiatorAngle([0, 0, 1]), 0);
  assert.ok(Math.abs(S.radiatorAngle([1e-8, 1e-8, 1])) < 1e-12);
  assert.ok(Math.abs(S.radiatorAngle([1, 2, 0], true) - 38 * Math.PI / 180) < 1e-12);
  assert.equal(S.radiatorAngle([1, -2, 0], true), S.radiatorAngle([1, -2, 0]));
  let previous = S.radiatorAngle([1, 0, 0]);
  for (let i = 1; i <= 7200; i++) {
    const phase = 2 * Math.PI * i / 7200;
    const gamma = S.radiatorAngle([Math.cos(phase), Math.sin(phase), 0]);
    assert.ok(Math.abs(gamma) <= S.TRRJ_LIMIT && Math.abs(gamma) < Math.PI / 2);
    assert.ok(Math.abs(gamma - previous) < 0.01);
    previous = gamma;
  }
});

check('radiators stay neutral until the STS-116 cooling loop activations', () => {
  const at = (date) => stationAt(Date.parse(date)).radiators;
  assert.deepEqual(at('2005-08-06T12:00Z'), { PORT: false, STBD: false });
  assert.deepEqual(at('2006-12-14T11:59Z'), { PORT: false, STBD: false });
  assert.deepEqual(at('2006-12-14T12:00Z'), { PORT: true, STBD: false });
  assert.deepEqual(at('2006-12-16T12:00Z'), { PORT: true, STBD: true });
});

check('station moonlight: Earth occultation, eclipse, full and new phases', () => {
  const at = [6800, 0, 0], moon = [391200, 0, 0], pole = [0, 0, 1];
  const full = [-149597870.7, 0, 0], fresh = [149597870.7, 0, 0];
  const light = S.stationMoonlight(at, moon, full, 1, pole);
  assert.equal(light, FULL_MOON_LIGHT);
  assert.ok(Math.abs(light * 400000 - 1) < 0.01);
  assert.equal(S.stationMoonlight([-6800, 0, 0], moon, full, 1, pole), 0);
  assert.equal(S.stationMoonlight(at, moon, full, 0.3, pole), 0.3 * light);
  assert.ok(S.stationMoonlight(at, moon, fresh, 1, pole) < light / 3000);
});

check('Earth hides the station only when it is between', () => {
  assert.equal(S.earthHides([20000, 0, 0], [-6800, 0, 0], [0, 0, 1]), true);
  assert.equal(S.earthHides([20000, 0, 0], [6800, 0, 0], [0, 0, 1]), false);
  assert.equal(S.earthHides([20000, 0, 0], [0, 6800, 0], [0, 0, 1]), false);
  assert.equal(S.earthHides([6900, 0, 0], [6800, 0, 0], [0, 0, 1]), false);
  // A line 6365 km from the center passes over a pole and not over the equator.
  assert.equal(S.earthHides([20000, 0, 6365], [-20000, 0, 6365], [0, 0, 1]), false);
  assert.equal(S.earthHides([20000, 0, 6365], [-20000, 0, 6365], [0, 1, 0]), true);
});

check('light from Earth: most with the Sun overhead, none over the night side', () => {
  assert.ok(Math.abs(S.earthshine([1, 0, 0], [1, 0, 0]) - 0.264) < 1e-9);
  assert.ok(S.earthshine([1, 0, 0], [0, 1, 0]) < 0.05);
  assert.equal(S.earthshine([1, 0, 0], [-1, 0, 0]), 0);
});

check('panel text', () => {
  const s = S.stationState(elements, elements.epochMs);
  assert.match(S.describeStation(elements, s, elements.epochMs, 1), /^ISS: 4\d\d km above .* km\/s .* in sunlight\. .*CelesTrak.*epoch 2026-12-24 11:27 UTC/);
  assert.match(S.describeStation(elements, s, elements.epochMs, 0), /in Earth's shadow/);
  assert.match(S.describeStation(null, null, 0, null), /no position at this time/);
});

check('3D model: the recorded file, in true size and light enough for the web', () => {
  const buf = readFileSync(join(ROOT, 'app/models/glTF', MODEL.file));
  assert.equal(createHash('sha256').update(buf).digest('hex'), MODEL.sha256);
  assert.ok(buf.length < 5e6, buf.length + ' bytes');
  const g = JSON.parse(buf.toString('utf8', 20, 20 + buf.readUInt32LE(12)));
  const tris = g.meshes.reduce((n, m) => n + m.primitives.reduce((k, p) => k + g.accessors[p.indices].count / 3, 0), 0);
  assert.ok(tris < 200000, tris + ' triangles');
  const below = (n) => (n.children || []).reduce((a, c) => a.concat(g.nodes[c].name, below(g.nodes[c])), []);
  const wings = (name) => below(g.nodes.find((n) => n.name === name)).filter((n) => /^WING_/.test(n)).sort().join(' ');
  assert.equal(wings('ALPHA_PORT'), 'WING_2A WING_2B WING_4A WING_4B');
  assert.equal(wings('ALPHA_STBD'), 'WING_1A WING_1B WING_3A WING_3B');
  for (const [side, sign] of [['P', 1], ['S', -1]]) {
    const pivots = ['Truss_' + side + '1', side + '1_Radiator_Outer'].map((part) => {
      const node = g.nodes.find((n) => n.name === 'PART_' + part);
      const joint = node.children.map((c) => g.nodes[c]).find((n) => n.name === 'TRRJ_' + side + '_' + part);
      assert.ok(joint && joint.children.length);
      assert.ok(!below(joint).some((name) => /^PART_Truss/.test(name)));
      assert.ok(Math.abs(joint.translation[0] + 6.775) < 0.001);
      assert.ok(Math.abs(joint.translation[2] - sign * 14.681) < 0.001);
      return joint.translation;
    });
    assert.deepEqual(pivots[0], pivots[1]);
  }
  // GLTFLoader of three.js r125 must know every extension the file requires.
  const known = ['EXT_meshopt_compression', 'KHR_mesh_quantization', 'EXT_texture_webp'];
  for (const e of g.extensionsRequired || []) assert.ok(known.includes(e), e);
  const row = readFileSync(join(ROOT, 'docs/assets.md'), 'utf8').split('\n').find((l) => l.startsWith('| `models/glTF/' + MODEL.file));
  assert.ok(row && row.includes('NASA') && row.includes('IGOAL'), 'docs/assets.md names the source');
});

check('the shader fix of src/station.js still finds the lines it replaces', () => {
  const source = readFileSync(join(ROOT, 'src/station.js'), 'utf8');
  const targets = [...source.matchAll(/\.replace\('(vec3 [ST] = normalize[^']*)'/g)].map((m) => m[1]);
  assert.equal(targets.length, 2);
  for (const t of targets) assert.ok(ShaderChunk.normalmap_pars_fragment.includes(t), t);
});

check('the flight to the station starts at the camera, goes around Earth and arrives without jumps', () => {
  const R = 6371, station = new Vector3(R + 420, 0, 0);          // km from Earth's center
  const view = { target: station, position: station.clone().add(new Vector3(0.105, 0.085, 0.1)) };
  const starts = [[20000, 9000, 0], [-20000, 0, 0], [-7000, 100, 50], [0, 0, 1.5e8], [R + 421, 3, 0], [-1e6, 2e5, 3e5]];
  for (const start of starts) {
    const from = new Vector3(...start), look = new Vector3(-1, 0.2, 0.1).normalize(), flight = createFlight(from, look, view);
    assert.ok(flight.seconds >= 2 && flight.seconds <= 8, start + ': ' + flight.seconds + ' s');
    const first = flight.at(0, view);
    assert.ok(first.position.distanceTo(from) < 1e-6 * from.length(), start + ': starts at the camera');
    assert.ok(first.target.clone().sub(first.position).normalize().distanceTo(look) < 1e-6, start + ': starts with its view');
    let before = first, at = first, frames = 0;
    while (!at.done) {
      at = flight.at(++frames / 60, view);
      const aim = (v) => v.target.clone().sub(v.position).normalize();
      const turn = aim(at).angleTo(aim(before)) * 180 / Math.PI;
      const step = at.position.distanceTo(before.position) / before.position.distanceTo(station);
      assert.ok(at.position.length() > R + 100, start + ': above the ground');
      assert.ok(at.position.distanceTo(station) > 0.09, start + ': clear of the station');
      assert.ok(turn < 6, start + ' frame ' + frames + ': turns ' + turn.toFixed(1) + ' degrees');
      assert.ok(step < 0.25, start + ' frame ' + frames + ': moves ' + step.toFixed(2) + ' of the distance');
      before = at;
    }
    assert.ok(at.position.distanceTo(view.position) < 1e-9 && at.target.distanceTo(station) < 1e-9, start + ': arrives');
    assert.ok(Math.abs(frames / 60 - flight.seconds) < 0.05);
  }
});

if (failures) { console.log(`${failures} station check(s) failed`); process.exit(1); }
console.log('Station checks passed');
