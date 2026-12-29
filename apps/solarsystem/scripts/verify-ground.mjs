#!/usr/bin/env node
// Checks of the ground tiles and of the descent to Launch Complex 39B (issue #241, docs/ground-tiles.md).
//
//   node scripts/verify-ground.mjs   (part of pnpm test)
//
//   1. Files: every group of the manifest exists with its length and SHA-256, and no other file; at most 25 MB.
//   2. Shape: neighbors have the same height on their common edge, and the outer edge lies on the globe's facets.
//   3. The heights are the measured ones: the pad's deck is 15.5 m above the sea, with the flame trench in it.
//   4. Levels: at any distance, tiles of different levels show the same heights where they meet.
//   5. The descent: smooth, repeatable, and never more groups than are reserved once the detail has followed.
//   6. The structures: whole triangles, the published heights, and nothing in the way of the flight; the launcher's dates.
//   7. The browser's code: no optional chaining or nullish operators, and precise samplers.
// Frame times and pictures: scripts/measure-descent.mjs.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import * as THREE from 'three';
import * as G from '../src/ground-tiles.mjs';
import { placeAt, placeOver, verticalAt } from '../src/earth-shape.mjs';
import * as L from '../src/launch-pad.mjs';

const ok = (text) => console.log('  ok  ' + text);
const directory = new URL('../app/textures/ground-tiles/', import.meta.url), read = (name) => readFileSync(new URL(name, directory));
const manifest = JSON.parse(read('manifest.json')), tree = G.groundTree(manifest);

// 1 -------------------------------------------------------------------------------------------- files
assert.equal(manifest.format, 'astra-ground/1');
const files = tree.groups.map((g) => g.file);
assert.deepEqual(readdirSync(directory).sort(), [...files, 'manifest.json'].sort(), 'the manifest lists the files');
let total = read('manifest.json').length;
const all = createHash('sha256'), heights = new Map();
tree.groups.sort((a, b) => a.level - b.level || a.x - b.x || a.y - b.y).forEach((group) => {
  const file = read(group.file);
  assert.equal(file.length, group.bytes, group.file);
  all.update(file);
  total += file.length;
  const parts = G.readGroup(file.buffer.slice(file.byteOffset, file.byteOffset + file.length)), n = manifest.cells + 3;
  parts.pictures.forEach((p) => assert.equal(Buffer.from(p.subarray(0, 4)).toString() + Buffer.from(p.subarray(8, 12)), 'RIFFWEBP', group.file));
  const out = new Float32Array(4 * 4 * n * n);
  G.decodeHeights(gunzipSync(parts.packed), manifest, group.level, group.y, out);
  heights.set(group.level + '/' + group.x + '/' + group.y, out);
});
assert.equal(all.digest('hex'), manifest.sha256, 'the files are those of the manifest');
assert.ok(total < 25e6);
ok(`${files.length} files of tiles in ${manifest.levels} levels, ${(total / 1e6).toFixed(2)} MB, as in the manifest`);

// 2 -------------------------------------------------------------------------------------------- shape
const cells = manifest.cells, n = cells + 3;
const at = (level, tx, ty, i, j) => {
  const h = heights.get(level + '/' + (tx >> 1) + '/' + (ty >> 1));
  return h && h[4 * ((((tx & 1) + 2 * (ty & 1)) * n + j + 1) * n + i + 1)] * 1000;
};
let edges = 0, worst = 0;
tree.groups.forEach((group) => group.tiles.forEach((t) => {
  for (let k = 0; k <= cells; k++) {
    const east = at(t.level, t.x + 1, t.y, 0, k), south = at(t.level, t.x, t.y + 1, k, 0);
    if (east !== undefined) { worst = Math.max(worst, Math.abs(east - at(t.level, t.x, t.y, cells, k))); edges++; }
    if (south !== undefined) { worst = Math.max(worst, Math.abs(south - at(t.level, t.x, t.y, k, cells))); edges++; }
  }
}));
assert.ok(worst < 0.25, 'neighbors join: ' + worst);
// The globe's mesh: flat triangles between points every 0.9 degrees on the spheroid. The tiles' heights at the
// edge were made for a sphere of the mean radius, whose facets lie up to 1.5 m higher or lower.
const facet = (lon, lat) => {
  const dx = 360 / 400, dy = 180 / 200, w = Math.floor((lon + 180) / dx) * dx - 180, nn = 90 - Math.floor((90 - lat) / dy) * dy;
  const p = (a, b) => new THREE.Vector3(...placeAt(b, a)), P = p(lon, lat), B = p(w, nn), D = p(w + dx, nn - dy);
  return (Math.min(...[p(w + dx, nn), p(w, nn - dy)].map((o) => { const m = D.clone().sub(B).cross(o.clone().sub(B)); return m.dot(B) / m.dot(P); })) - 1) * P.length() * 1000;
};
let outer = 0;
for (let ty = 0; ty < 2; ty++) for (let k = 0; k <= cells; k++) {
  const lat = manifest.lat + manifest.span / 2 - (ty + k / cells) * G.tileDegrees(manifest, 0), lon = manifest.lon - manifest.span / 2;
  outer = Math.max(outer, Math.abs(at(0, 0, ty, 0, k) - facet(lon + 1e-9, lat - 1e-9)));
}
assert.ok(outer < 2, 'the outer edge is on the globe: ' + outer);
ok(`${edges} pairs of corners on common edges agree within ${worst.toFixed(3)} m; the outer edge follows the globe's facets within ${outer.toFixed(2)} m`);

// 3 -------------------------------------------------------------------------------------------- the pad
const d = 2 * G.tileDegrees(manifest, manifest.levels - 1);
const ground = (lat, lon) => {
  const x = Math.floor((lon - manifest.lon + manifest.span / 2) / d), y = Math.floor((manifest.lat + manifest.span / 2 - lat) / d);
  return G.heightIn(heights.get(manifest.levels - 1 + '/' + x + '/' + y), manifest, { level: manifest.levels - 1, x, y }, lat, lon) * 1000;
};
// The center is in the flame trench between the two halves of the pad's deck.
let deck = 0;
for (let i = -10; i <= 10; i++) for (let j = -10; j <= 10; j++) deck = Math.max(deck, ground(G.PAD.lat + i * 1e-4, G.PAD.lon + j * 1e-4));
const trench = ground(G.PAD.lat, G.PAD.lon);
assert.ok(Math.abs(deck - G.PAD.highKm * 1000) < 0.6, 'height of the deck: ' + deck);
assert.ok(trench > 0 && trench < deck - 8, 'the trench: ' + trench);
// Every level that shows the pad from near must have it: the elevation service has older surveys without it.
for (let level = 10; level < manifest.levels; level++) {
  const w = 2 * G.tileDegrees(manifest, level), lat = G.PAD.lat - 0.00036, lon = G.PAD.lon - 0.00041;
  const x = Math.floor((lon - manifest.lon + manifest.span / 2) / w), y = Math.floor((manifest.lat + manifest.span / 2 - lat) / w);
  const z = G.heightIn(heights.get(level + '/' + x + '/' + y), manifest, { level, x, y }, lat, lon) * 1000;
  assert.ok(Math.abs(z - L.DECK) < 1, `the deck in level ${level}: ${z}`);
}
ok(`the pad's deck is ${deck.toFixed(1)} m above the sea, and the floor of its flame trench ${trench.toFixed(1)} m`);

// 4 -------------------------------------------------------------------------------------------- levels
const PIXEL = 2 * Math.tan(Math.PI / 6) / 1080, km = (degrees) => degrees * Math.PI / 180 * G.GROUND_RADIUS_KM;
for (const [pixel, detail] of [[PIXEL, 1], [PIXEL, 0.4], [PIXEL * 3, 0.25]]) for (let level = 1; level < manifest.levels; level++) {
  const range = G.levelRange(manifest, level, pixel, detail);
  assert.ok(Math.abs(range * 2 - G.levelRange(manifest, level - 1, pixel, detail)) < 1e-9 * range);
  // What is shown at a distance is a mean of one level and the next. A tile knows its own level and the two above it, and
  // reaches at most from its range to the far corner of the tile it replaced: the third above has no part there yet.
  const farthest = range + Math.SQRT2 * km(G.tileDegrees(manifest, level - 1));
  assert.ok(level < 3 || G.morph(farthest, 4 * range) === 0, `level ${level}: ${farthest} of ${range}`);
}
assert.equal(G.morph(1, 1), 1);
assert.equal(G.morph(G.MORPH_START, 1), 0);
// The surface shown at a point, as the vertex shader works it out from a tile of each level that may show it there.
const surface = (level, lon, lat) => {
  const deg = G.tileDegrees(manifest, level), x = (lon - manifest.lon + manifest.span / 2) / deg, y = (manifest.lat + manifest.span / 2 - lat) / deg;
  const tx = Math.floor(x), ty = Math.floor(y), u = (x - tx) * cells, v = (y - ty) * cells, i = Math.min(cells - 1, Math.floor(u)), j = Math.min(cells - 1, Math.floor(v)), a = u - i, b = v - j;
  return at(level, tx, ty, i, j) * (1 - Math.max(a, b)) + at(level, tx, ty, i + 1, j + 1) * Math.min(a, b) + (a > b ? at(level, tx, ty, i + 1, j) : at(level, tx, ty, i, j + 1)) * Math.abs(a - b);
};
const shown = (level, lon, lat, distance) => {
  const own = G.levelRange(manifest, level, PIXEL), w = 1 - G.morph(distance, own), above = 1 - G.morph(distance, 2 * own);
  return w * surface(level, lon, lat) + (1 - w) * (above * surface(level - 1, lon, lat) + (1 - above) * surface(level - 2, lon, lat));
};
let step = 0;
for (let k = 0; k <= 400; k++) for (const level of [11, 12, 13]) {
  // Around the flame trench, the steepest ground, wherever a tile of this level can lie beyond its range.
  const lon = G.PAD.lon + (k % 20 - 10) * 1e-4 + 1e-7, lat = G.PAD.lat + (Math.floor(k / 20) - 10) * 1e-4 + 1e-7, range = G.levelRange(manifest, level, PIXEL);
  for (const part of [1, 1.2, 1.4, 1.7, 2]) step = Math.max(step, Math.abs(shown(level, lon, lat, part * range) - shown(level - 1, lon, lat, part * range)));
}
assert.ok(step < 1e-6, 'tiles of two levels meet: ' + step);
ok("tiles of different levels show the same ground where they meet, also beyond the range of the finer one (flame trench)");

// 5 -------------------------------------------------------------------------------------------- the descent
const frame = G.frameAt(G.PAD.lat, G.PAD.lon), place = (t) => G.descentPoint(G.descentAt(t), frame, G.AIM_KM);
const high = (p) => verticalAt(p).high - G.PAD.highKm;
const end = G.DESCENT.seconds;
assert.ok(high(place(0)) > 1000 && Math.abs(high(place(end)) - 0.1175) < 0.002, 'from space to 118 m above the pad');
let before = null, change = 0, fall = 0;
for (let t = 0; t <= end; t += 1 / 60) {
  const speed = Math.log(G.descentAt(t).km / G.descentAt(t + 1 / 60).km) * 60;
  assert.ok(speed >= -1e-9);
  if (before !== null) change = Math.max(change, Math.abs(speed - before));
  before = speed;
  fall = Math.max(fall, speed);
}
assert.ok(change < 0.01 * fall, 'no jerk: ' + change / fall);
const views = (t, detail, need, draw) => {
  const p = place(t), camera = new THREE.PerspectiveCamera(60, 16 / 9, 1e-3, 1e6);
  camera.position.fromArray(p);
  camera.up.fromArray(frame.up);
  camera.lookAt(new THREE.Vector3().fromArray(placeAt(G.PAD.lat, G.PAD.lon, G.AIM_KM)));
  camera.updateMatrixWorld();
  const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  const planes = frustum.planes.slice(0, 4).map((q) => [...q.normal.toArray(), q.constant]);
  G.selectTiles(tree, p, planes, Array.from({ length: manifest.levels }, (_, level) => G.levelRange(manifest, level, PIXEL, detail)), () => true, draw, need);
};
for (const reserved of G.GROUPS) {
  let fit = 1, most = 0, drawn = 0, least = 1;
  for (let t = 0; t <= end + 2; t += 1 / 20) {
    const wanted = new Set();
    let tiles = 0;
    views(t, fit, (g) => wanted.add(g), () => tiles++);
    assert.ok(wanted.size <= reserved, `what is seen fits: ${wanted.size} of ${reserved} at ${t.toFixed(1)} s`);
    for (const soon of [0.6, 1.4, 2.6, 4]) views(t + soon, fit, (g) => wanted.add(g), () => {});
    fit = G.nextFit(fit, wanted.size, reserved, 1 / 20);
    most = Math.max(most, wanted.size); drawn = Math.max(drawn, tiles); least = Math.min(least, fit);
    assert.ok(tiles <= 4 * reserved);
  }
  ok(`with ${reserved} groups reserved: at most ${most} wanted, now and up to 4 s later, ${drawn} tiles drawn, detail never under ${least.toFixed(2)}`);
}
assert.ok(G.nextDetail(1, 33, 1) < 0.7 && G.nextDetail(0.5, 16.7, 1) > 0.5 && G.nextDetail(0.4, 40, 1) === 0.4, 'late frames take detail away, and it comes back');

// 6 -------------------------------------------------------------------------------------------- the structures
const fixed = L.fixedStructures(), corners = fixed.position.length / 3;
assert.ok(corners % 3 === 0 && fixed.normal.length === 3 * corners && fixed.color.length === 3 * corners);
for (const list of Object.values(fixed)) assert.ok(list.every(Number.isFinite));
let top = 0;
for (let i = 0; i < corners; i++) {
  top = Math.max(top, fixed.position[3 * i + 2]);
  assert.ok(Math.abs(Math.hypot(...fixed.normal.slice(3 * i, 3 * i + 3)) - 1) < 1e-3 && Math.hypot(fixed.position[3 * i], fixed.position[3 * i + 1]) < 485);
}
assert.ok(Math.abs(top - 594 * 0.3048) < 0.5, 'the towers are 594 feet high: ' + top);
assert.ok(Math.abs(2 * L.SPHERES[1].radius - 21.4) < 0.1, 'the old hydrogen sphere is 21.4 m wide');
// The flight, against every corner and the launcher as a box, 25 m around its axis and 125 m high.
let nearest = Infinity;
for (let t = 0; t <= end; t += 1 / 20) {
  const p = place(t).map((v, k) => v - placeOver(frame.up)[k]), y = p.reduce((s, v, k) => s + v * frame.north[k], 0) * 1000, z = p.reduce((s, v, k) => s + v * frame.up[k], 0) * 1000;
  if (z > 3000) continue;
  for (let i = 0; i < corners; i += 3) nearest = Math.min(nearest, Math.hypot(fixed.position[3 * i], fixed.position[3 * i + 1] - y, fixed.position[3 * i + 2] - z));
  nearest = Math.min(nearest, Math.hypot(Math.max(0, Math.abs(y - L.LAUNCHER_AT[1]) - 36), Math.max(0, z - L.DECK - 125)));
}
assert.ok(nearest > 100, 'the flight stays clear of the structures: ' + nearest);
let last = 0;
for (const v of L.LAUNCHER_VISITS) {
  assert.ok(v.fromMs > last && v.toMs > v.fromMs && v.sources.length === 2 && v.sources.every((s) => /^https:\/\/(www|images)\.nasa\.gov\//.test(s)), v.from);
  last = v.toMs;
}
const at39 = (date) => L.launcherVisit(Date.parse(date + 'T18:00Z')) !== null;
assert.ok(last < L.VISITS_KNOWN_TO && at39('2022-11-15') && at39('2026-04-01') && !at39('2026-04-20') && !at39('2019-02-07') && !at39('2025-07-30') && !at39('2026-12-29'));
const rocket = (date) => L.rocketAt(Date.parse(date));
for (const [before, after, name] of [['2022-11-16T06:46Z', '2022-11-16T06:48Z', 'Artemis I'], ['2026-04-01T22:34Z', '2026-04-01T22:36Z', 'Artemis II']]) {
  assert.ok(rocket(before) === name && rocket(after) === null && L.launcherVisit(Date.parse(after)) !== null, name + ' leaves the launcher alone');
}
assert.ok(rocket('2022-04-10T16:00Z') === 'Artemis I' && rocket('2026-02-10T16:00Z') === 'Artemis II' && ['2019-07-20', '2020-10-25', '2024-05-01', '2026-03-10', '2026-12-29'].every((d) => rocket(d + 'T16:00Z') === null));
ok('the rockets stand on the launcher during their visits, until their liftoffs');
const armAt = (d) => L.crewArmTurn(Date.parse(d));
assert.ok(armAt('2026-04-01T22:27:12Z') === 0 && armAt('2026-04-01T22:28:12Z') === L.CREW_ARM.turn && armAt('2026-04-01T22:35:12Z') === L.CREW_ARM.turn && armAt('2026-04-10T00:00Z') === L.CREW_ARM.turn && armAt('2026-02-10T16:00Z') === 0 && armAt('2025-06-01T00:00Z') === 0);
assert.ok(Math.abs(armAt('2026-04-01T22:27:42Z') / L.CREW_ARM.turn - 0.5) < 1e-9);
ok('the crew access arm swings away 8 minutes before the liftoff of Artemis II');
// The umbilicals: at the rocket until the liftoff, then clear of the climbing rocket, its boosters and the tower all the way.
const U = await import('../src/umbilicals.mjs'), { ascentPath } = await import('../src/ascent-path.mjs');
const climb = ascentPath([{ ms: 0, p: [0, 0, 0], v: [0, 0, 0] }, { ms: 9000, p: [0, 0, 182.27], v: [0, 0, 36.21] }]);
/** Largest radius of the rocket's model toward the arms, m, by the height over the pad's surface; without its two pipes. */
const skinAt = (z) => z < 16 ? 0 : z < 80 ? 4.42 : z < 86 ? 4.42 - (z - 80) * 1.7 / 6 : z < 98.5 ? 2.78 : z < 101 ? 1.3 : 0.7;
let armTriangles = 0;
for (const arm of U.UMBILICALS) {
  const away = (d) => U.umbilicalAway(arm, Date.parse(d)), { position } = U.umbilicalShape(arm);
  armTriangles += position.length / 9;
  assert.ok(position.every(Number.isFinite) && away('2026-04-01T22:35:12Z') === 0 && away('2026-04-01T22:35:16Z') === 1 && away('2026-02-10T16:00Z') === 0 && away('2025-06-01T00:00Z') === 1 && away('2022-11-16T06:46:59Z') === 0 && away('2022-11-17T00:00Z') === 1, arm.name);
  let touching = Infinity;
  for (let t = 0; t <= arm.seconds + 0.01; t += 0.1) {
    const m = U.umbilicalPlace(arm, U.umbilicalAway(arm, Date.parse('2026-04-01T22:35:12Z') + 1000 * t)), up = climb(1000 * t)[2];
    for (let i = 0; i < position.length; i += 3) {
      const [x, y, z] = [0, 1, 2].map((k) => m[k] * position[i] + m[4 + k] * position[i + 1] + m[8 + k] * position[i + 2] + m[12 + k]);
      const gap = Math.hypot(x, y) - skinAt(z - up);
      if (t === 0) touching = Math.min(touching, gap);
      assert.ok(gap > 0 && y < 14.4 && (z - up > 70 || Math.hypot(Math.abs(x) - 6.1, y) > 2.4), `${arm.name} hits something at T+${t.toFixed(1)} s`);
    }
  }
  assert.ok(touching < 0.2, arm.name + ' reaches the rocket');
}
assert.ok(armTriangles < 5000);
ok(`the umbilicals (${armTriangles} triangles) let go at the liftoff and touch neither the climbing rocket nor the tower`);
const model = readFileSync(new URL('../app/models/glTF/sls_block1_nasa.glb', import.meta.url)), glb = JSON.parse(model.toString('utf8', 20, 20 + model.readUInt32LE(12)));
assert.ok(model.length < 5e6 && glb.images.length === 9 && glb.images.every((i) => i.mimeType === 'image/webp'), 'the rocket is small, with three sets of three pictures');
assert.ok(glb.materials.filter((m) => m.normalTexture && m.occlusionTexture.index === m.pbrMetallicRoughness.metallicRoughnessTexture.index).length === 3);
const triangles = glb.meshes.reduce((sum, m) => sum + glb.accessors[m.primitives[0].indices].count / 3, 0);
assert.ok(triangles < 100000 && /not shown/.test(L.describeLaunchPad(Date.parse('2026-02-10T16:00Z'), true)) && !/Artemis/.test(L.describeLaunchPad(Date.parse('2026-02-10T16:00Z'), true)), 'without its model the rocket is not named');
ok(`the rocket has ${triangles} triangles and ${model.length} bytes`);
const close = ['booster-color', 'booster-normal', 'booster-surface', 'foam', 'strake-color', 'strake-normal'].map((name) => readFileSync(new URL(`../app/textures/launch/onboard-${name}.webp`, import.meta.url)));
const closeSource = readFileSync(new URL('../src/onboard-close.js', import.meta.url), 'utf8'), bake = readFileSync(new URL('rocket-model/bake_close.py', import.meta.url), 'utf8');
assert.ok(close.every((b) => b.toString('latin1', 8, 12) === 'WEBP') && close.reduce((sum, b) => sum + b.length, 0) < 1.5e6, 'the pictures for the onboard camera are small');
assert.ok(closeSource.includes('degToRad(85), TO = THREE.MathUtils.degToRad(205), TOP = 53, LOW = 2.3, EYE = 54.2, NEAR = 0.3;') && bake.includes('math.radians(85),math.radians(205),53.0,2.3,54.2,.3'), 'the page lays the booster picture as it was baked');
ok('the onboard camera has close pictures of its own');
ok(`${corners / 3} triangles of fixed structures, ${top.toFixed(1)} m high; the flight stays ${nearest.toFixed(0)} m away; ${L.LAUNCHER_VISITS.length} visits of the launcher, each with its sources`);

// 7 -------------------------------------------------------------------------------------------- the code
for (const name of ['launch-pad.mjs', 'pad-layer.js', 'ground-tiles.mjs', 'ground-layer.js', 'ground-region.js', 'ground-view.js', 'ground-worker.js']) {
  const text = readFileSync(new URL('../src/' + name, import.meta.url), 'utf8');
  assert.ok(!/\?\.[a-zA-Z_[(]|\?\?/.test(text.replace(/\/\/.*|\/\*[\s\S]*?\*\//g, '')), name + ' has no optional chaining or nullish operators');
}
for (const source of ['Copernicus', 'NAIP', '3DEP', 'Blue Marble']) assert.ok(JSON.stringify(manifest).includes(source) || readFileSync(new URL('../docs/ground-tiles.md', import.meta.url), 'utf8').includes(source), source);
const layer = readFileSync(new URL('../src/ground-layer.js', import.meta.url), 'utf8');
assert.ok(layer.includes('highp sampler2DArray') && !layer.includes('lowp'), 'the samplers are highp');
ok('the code of the page has no syntax that old bundlers refuse, and names its sources');
