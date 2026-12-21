#!/usr/bin/env node
// Check that orbit lines and imported trajectory paths keep their precision near the body (issue #168).
//
//   pnpm test   (node scripts/verify-orbit-precision.mjs)
//
// WebGL vertices are float32. The check reproduces the GPU's float32 sum of the model-view
// translation and a vertex (gpuEyeOffset in src/orbit-line.mjs) with the camera 3 scene units from
// the body, for the vertices within 0.1 au of the body (farther ones are at least that far from
// the camera), and compares it with the exact double-precision offset. Scale as in src/astra.js: UA = 23454.8 * 5 scene units per au.
//
// Checks
//   1. Every heliocentric orbit line drawn with a local origin at its body (localOrbitLine) is within
//      1 km of its exact position near the body. The error of the former method (vertices relative
//      to the Sun) is reported for comparison.
//   2. The local origin is the body's position, and the focus helper sits at the Sun.
//   3. An imported path (the Bennu elements example) is re-centered on its marker when the marker is
//      more than RECENTER_AU from the path's origin, and at the end of the path its end point is
//      within 1 km of the marker, which is at the last sample.

import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEphemerides, toScene, orbitPolyline } from '../src/ephemeris.mjs';
import { localOrbitLine, gpuEyeOffset } from '../src/orbit-line.mjs';
import { importTrajectory, createTrajectoryLayer, RECENTER_AU } from '../src/trajectory-layer.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const readJson = async (p) => JSON.parse(await readFile(p, 'utf8'));
const UA = 23454.8 * 5;
const KM_PER_UNIT = 149597870.7 / UA;
const NEAR_AU = 0.1;        // vertices within this distance of the body are checked
const SEGMENTS = 4096;      // as for heliocentric lines in src/model_constructor.js
const TOLERANCE_KM = 1;

let failures = 0;
const check = (ok, msg) => { if (!ok) failures++; console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${msg}`); };
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

const eph = await loadEphemerides((f) => readJson(join(ROOT, 'data', 'horizons', f)));
const jd = 2461406.5; // 2027-01-01 TDB

console.log('1-2. Heliocentric orbit lines, camera 3 scene units from the body');
let worstNew = 0, worstName = '';
const before = [];
for (const [name, body] of Object.entries(eph.bodies)) {
  if (!body.data || !body.data.center || body.data.center.command !== '500@10') continue;
  const el = body.elementsAt(jd);
  const line = localOrbitLine(el, SEGMENTS, el.E || 0, UA);
  const pos = toScene(body.stateAt(jd).r).map((x) => x * UA);
  if (dist(line.origin, pos) > 1e-6 * Math.max(1, Math.hypot(...pos)) || dist(line.focus.map((x, i) => x + line.origin[i]), [0, 0, 0]) > 1e-6) {
    check(false, `${name}: local origin is not at the body, or the focus is not at the Sun`);
    continue;
  }
  const exact = orbitPolyline(el, SEGMENTS, el.E || 0);
  const camera = [pos[0] + 2, pos[1] + 1, pos[2] + 2];
  let errNew = 0, errOld = 0;
  for (let k = 0; k < SEGMENTS; k++) {
    const abs = toScene([exact[3 * k], exact[3 * k + 1], exact[3 * k + 2]]).map((x) => x * UA);
    if (dist(abs, pos) > NEAR_AU * UA) continue;
    const want = abs.map((x, i) => x - camera[i]);
    const v32 = line.vertices.subarray(3 * k, 3 * k + 3);
    errNew = Math.max(errNew, dist(gpuEyeOffset(line.origin, v32, camera), want));
    errOld = Math.max(errOld, dist(gpuEyeOffset([0, 0, 0], abs.map(Math.fround), camera), want));
  }
  if (errNew > worstNew) { worstNew = errNew; worstName = name; }
  before.push([name, errOld * KM_PER_UNIT, Math.hypot(...pos) / UA]);
}
check(worstNew * KM_PER_UNIT < TOLERANCE_KM, `${before.length} bodies: max ${(worstNew * KM_PER_UNIT).toFixed(4)} km near the body (${worstName}), tolerance ${TOLERANCE_KM} km`);
before.sort((a, b) => b[1] - a[1]);
console.log('  before issue #168 (vertices relative to the Sun), largest errors near the body:');
for (const [name, km, au] of before.slice(0, 6)) console.log(`       ${name.padEnd(16)} ${km.toFixed(0).padStart(4)} km at ${au.toFixed(1)} au`);

console.log('3. Imported path re-centered on its marker');
const text = await readFile(join(ROOT, 'data', 'trajectories', 'bennu-2021-01-01.elements'), 'utf8');
const imported = importTrajectory({ name: 'bennu-2021-01-01.elements', text }, eph);
if (!imported.ok) { check(false, `example did not import: ${JSON.stringify(imported.errors)}`); }
else {
  const layer = createTrajectoryLayer(imported, UA);
  const first = layer.origin.slice();
  const tr = imported.trajectory;
  let moved = false, far = 0;
  for (let t = tr.startJdTdb; t <= tr.stopJdTdb; t += (tr.stopJdTdb - tr.startJdTdb) / 400) {
    layer.update(t);
    const m = [layer.object.position.x, layer.object.position.y, layer.object.position.z];
    far = Math.max(far, dist(m, layer.origin) / UA);
    if (dist(layer.origin, first) > 0) moved = true;
  }
  check(moved, 'the path origin follows the marker');
  check(far <= RECENTER_AU + 1e-9, `the marker stays within ${far.toFixed(3)} au of the path origin (limit ${RECENTER_AU} au)`);
  layer.update(tr.stopJdTdb);
  const marker = [layer.object.position.x, layer.object.position.y, layer.object.position.z];
  const endPoint = layer.path.getObjectByName(imported.sceneName + ' end');
  const v = endPoint.geometry.getAttribute('position').array;
  const endAbs = [0, 1, 2].map((c) => v[c] + layer.path.position.getComponent(c));
  const firstOrigin = dist(marker, first) / UA;
  check(dist(endAbs, marker) * KM_PER_UNIT < 1, `end point within ${(dist(endAbs, marker) * KM_PER_UNIT).toFixed(4)} km of the marker at the last sample (${firstOrigin.toFixed(2)} au from the first sample)`);
  layer.dispose();
}

if (failures) { console.log(`\n${failures} orbit precision check(s) failed`); process.exit(1); }
console.log('\norbit precision checks passed');
