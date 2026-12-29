#!/usr/bin/env node
// Check the drawn size of every body in the Solar System model (issue #127).
//
//   node scripts/verify-sizes.mjs   (part of pnpm test)
//
//   1. Every body the model draws (rows of the model tables with a positive equatorial radius, as
//      the scene creates them, and the Sun) has a radius in DRAWN_RADII, and that radius is the
//      value printed in the stored Horizons response; a triaxial body is drawn at the radius of the
//      sphere of equal volume.
//   2. The drawn radius in scene units is that radius in km on the scale of the distances
//      (UA scene units per au, astra.js), and the scene code draws every sphere, the Sun and the
//      3D models on it.
//   3. The 3D moon models are in km: their extents match the cited semi-axes.

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseKernel } from './pck-kernel.mjs';
import { DRAWN_RADII, drawnRadiusKm, drawnRadiusQuery, sceneRadius, MARKER_BODIES, isMarkerBody, MOON_AXES, shapeEllipsoid } from '../src/body-radii.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const AU_KM = 149597870.7;
const UA = 23454.8 * 5; // src/astra.js: UA = 23454.8 * escala, escala = 5
const EARTH_SCALE = 5;

let failures = 0;
async function check(label, fn) {
  try { await fn(); console.log(`  ok   ${label}`); } catch (e) { failures++; console.log(`  FAIL ${label}\n       ${e.message}`); }
}

// Same rule as verify-position-sources.mjs and model_constructor.js: a row is drawn when its
// relative equatorial radius is positive. Returns [{ name, relative, model, modelScale }].
async function drawnRows(file) {
  const [head, ...rows] = (await readFile(join(ROOT, 'data', file), 'utf8')).trim().split(/\r?\n/);
  const cols = head.split(',');
  const r = cols.indexOf('Relative_Ecuatorial_Radius'), m = cols.indexOf('Model'), s = cols.indexOf('ModelScale');
  return rows.map((row) => row.split(',')).filter((c) => Number(c[r]) > 0)
    .map((c) => ({ name: c[0], relative: Number(c[r]), model: c[m] || '', modelScale: Number(c[s]) }));
}
const rows = [...await drawnRows('planets_run.csv'), ...await drawnRows('dwarf_planets_run.csv'), ...await drawnRows('moons_run.csv')];
const drawn = ['Sun', ...rows.map((r) => r.name)];
console.log(`Drawn bodies (${drawn.length}): ${drawn.join(', ')}`);
// Bodies placed from Horizons with no Horizons radius (issue #128): drawn as markers.
const markerRows = [];
for (const file of ['planets_run.csv', 'dwarf_planets_run.csv', 'moons_run.csv']) {
  const [head, ...lines] = (await readFile(join(ROOT, 'data', file), 'utf8')).trim().split(/\r?\n/);
  const r = head.split(',').indexOf('Relative_Ecuatorial_Radius');
  for (const c of lines.map((l) => l.split(','))) if (!(Number(c[r]) > 0) && isMarkerBody(c[0])) markerRows.push(c[0]);
}
console.log(`Markers (${markerRows.length}): ${markerRows.join(', ')}`);

console.log('\n1. Cited radii');
await check('every drawn body has a cited radius, and nothing else is listed', () => {
  for (const name of drawn) assert.ok(DRAWN_RADII[name], `${name} has no radius in DRAWN_RADII`);
  for (const name of Object.keys(DRAWN_RADII)) assert.ok(drawn.includes(name), `${name} is listed but not drawn`);
});

await check('each radius is the value printed in its stored Horizons response', async () => {
  for (const [name, r] of Object.entries(DRAWN_RADII)) {
    const text = await readFile(join(ROOT, r.fixture), 'utf8');
    assert.ok(text.includes(r.printed), `${name}: "${r.printed}" not in ${r.fixture}`);
    if (r.source === 'occultation') {
      // Issue #141: a published occultation result, stored as an excerpt with the URL it was read from.
      assert.ok(text.includes(r.url), `${name}: ${r.fixture} does not name ${r.url}`);
      assert.match(r.url, /^https:\/\/arxiv\.org\//);
      assert.equal(drawnRadiusQuery(name), r.url);
      const equal = Math.cbrt(r.axes[0] * r.axes[1] * r.axes[2]);
      assert.equal(r.km, Math.round(equal * 100) / 100, `${name}: equal-volume radius ${equal}`);
      continue;
    }
    assert.ok(/JPL|Horizons/.test(text), `${name}: ${r.fixture} is not a Horizons response`);
    const nums = (r.printed.split('=')[1].match(/\d*\.\d+|\d+/g) || []).map(Number);
    if (r.source === 'triaxial') {
      assert.deepEqual(nums.slice(0, 3), r.axes, name);
      const equal = Math.cbrt(r.axes[0] * r.axes[1] * r.axes[2]);
      assert.equal(r.km, Math.round(equal * 100) / 100, `${name}: equal-volume radius ${equal}`);
    } else {
      assert.equal(nums[0], r.km, name);
    }
    assert.match(drawnRadiusQuery(name), /^https:\/\/ssd\.jpl\.nasa\.gov\/api\/horizons\.api\?format=text&COMMAND=/);
  }
});

await check('Haumea and Makemake are drawn at the published occultation sizes (issue #141)', async () => {
  const h = DRAWN_RADII.Haumea, m = DRAWN_RADII.Makemake;
  const ht = (await readFile(join(ROOT, h.fixture), 'utf8')).replace(/\s+/g, ' ');
  const mt = (await readFile(join(ROOT, m.fixture), 'utf8')).replace(/\s+/g, ' ');
  // Haumea: semi-axes as printed in the paper, and the equal-volume radius within 1 km of half the
  // volume-equivalent diameter the paper gives.
  assert.ok(ht.includes('a=1,161 ± 30 km, b=852 ± 4 km and c= 513 ± 16 km'));
  assert.ok(ht.includes('volume- equivalent diameter is 1,595 km'));
  assert.ok(Math.abs(h.km - 1595 / 2) < 1, `Haumea ${h.km} km`);
  // Makemake: axes are half the equatorial and polar diameters printed in the abstract.
  assert.ok(mt.includes('equatorial diameter of 1434 +/- 14 km and a projected polar diameter of 1422 +/- 14 km'));
  assert.deepEqual(m.axes, [1434 / 2, 1434 / 2, 1422 / 2]);
  assert.ok(!isMarkerBody('Haumea') && !isMarkerBody('Makemake'));
});

await check('Ceres and Vesta are drawn at their radius, not their diameter', () => {
  assert.equal(drawnRadiusKm('Ceres'), 469.7);
  assert.equal(drawnRadiusKm('Vesta'), 261.385);
  assert.ok(sceneRadius('Ceres', 0.148319, EARTH_SCALE, UA) < 0.5 * 0.148319 * EARTH_SCALE + 1e-3);
});

await check('marker bodies have no radius in Horizons, are in the tables and have none in DRAWN_RADII', async () => {
  assert.deepEqual(markerRows.sort(), Object.keys(MARKER_BODIES).sort());
  for (const [name, m] of Object.entries(MARKER_BODIES)) {
    const text = await readFile(join(ROOT, m.fixture), 'utf8');
    assert.ok(text.includes(m.printed), `${name}: "${m.printed}" not in ${m.fixture}`);
    assert.ok(new RegExp(`Rec #:\\s+${m.command.replace(';', '')} `).test(text), `${name}: ${m.fixture} is not record ${m.command}`);
    assert.equal(DRAWN_RADII[name], undefined, `${name} has a drawn radius but is a marker`);
  }
});

console.log('\n2. One scale for sizes and distances');
await check('the scene radius is the km radius times UA / AU_KM', () => {
  for (const name of drawn) {
    const row = rows.find((r) => r.name === name);
    const got = sceneRadius(name, row ? row.relative : 109.076, EARTH_SCALE, UA);
    assert.ok(Math.abs(got - drawnRadiusKm(name) * UA / AU_KM) < 1e-12, name);
  }
  // Earth stays within 0.2% of the former EarthScale (5 units): the scale did not change.
  assert.ok(Math.abs(sceneRadius('Earth', 1, EARTH_SCALE, UA) / EARTH_SCALE - 1) < 2e-3);
});

await check('the scene code sizes every body with sceneRadius', async () => {
  const src = await readFile(join(ROOT, 'src', 'model_constructor.js'), 'utf8');
  const astra = await readFile(join(ROOT, 'src', 'astra.js'), 'utf8');
  const head = src.slice(0, src.indexOf('export function CreateArtificialSatellites'));
  assert.ok(!/EcRadius \* EarthScale/.test(head), 'a body is still sized from the table column');
  assert.ok(!/109\.076 \* EarthScale/.test(src), 'the Sun is still sized from the table ratio');
  assert.ok(/SceneRadius\('Sun'/.test(src));
  assert.ok(/multiplyScalar\(ModelScale \* UA \/ AU_KM\)/.test(src), '3D models are not on the km scale');
  assert.ok(/OctahedronBufferGeometry\(MARKER_SCENE_RADIUS\)/.test(src) && /wireframe: true/.test(src), 'markers are not wireframe symbols');
  assert.ok(/MC\.CreateSun\(escala,\s*scene,\s*UA\)/.test(astra), 'astra.js does not pass UA to CreateSun');
  assert.ok(/UA = 23454\.8 \* escala/.test(astra) && /escala = 5\b/.test(astra), 'scale in astra.js changed; update UA here');
});

console.log('\n3. 3D models in km');
function glbExtents(buf) {
  const len = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + len).toString('utf8'));
  const scene = json.scenes[json.scene || 0];
  const node = json.nodes[scene.nodes[0]];
  assert.ok(!node.scale && !node.matrix, 'root node has its own scale');
  const acc = json.accessors[json.meshes[node.mesh].primitives[0].attributes.POSITION];
  return acc.max.map((v, i) => v - acc.min[i]);
}
await check('Moon models match their reference semi-axes within 15%, with ModelScale 1 km per unit', async () => {
  const kernel = parseKernel(await readFile(join(ROOT, 'test', 'fixtures', 'orientation', 'pck00011.tpc'), 'utf8'));
  for (const row of rows.filter((r) => r.model)) {
    const r = DRAWN_RADII[row.name];
    const axes = row.name === 'Mimas' ? kernel.BODY601_RADII : r.source === 'triaxial' && r.axes;
    assert.equal(axes?.length, 3, `${row.name}: a model needs three reference axes`);
    assert.equal(row.modelScale, 1, `${row.name}: ModelScale must be 1 km per model unit`);
    const ext = glbExtents(await readFile(join(ROOT, 'app', row.model))).sort((a, b) => b - a);
    const diam = axes.map((a) => 2 * a).sort((a, b) => b - a);
    ext.forEach((e, i) => assert.ok(Math.abs(e / diam[i] - 1) < 0.15, `${row.name} axis ${i}: ${e.toFixed(2)} km vs ${diam[i]} km`));
    console.log(`       ${row.name}: model ${ext.map((e) => e.toFixed(1)).join(' x ')} km, reference ${diam.join(' x ')} km`);
  }
});

console.log('\n4. Io and Europa as three-axis bodies (issue #244)');
await check('the axes are those of pck00011, keep the volume, and every point stays in its direction', async () => {
  const kernel = parseKernel(await readFile(join(ROOT, 'test', 'fixtures', 'orientation', 'pck00011.tpc'), 'utf8'));
  for (const [name, id] of [['Io', 501], ['Europa', 502], ['Ganymede', 503], ['Callisto', 504]]) {
    const axes = kernel[`BODY${id}_RADII`], mean = drawnRadiusKm(name);
    if (!MOON_AXES[name]) { assert.ok(axes.every((a) => a === axes[0]), `${name} is a sphere in the kernel`); continue; }
    assert.deepEqual(MOON_AXES[name], axes, name);
    assert.ok(Math.abs(Math.cbrt(axes[0] * axes[1] * axes[2]) / mean - 1) < 1e-4, `${name}: volume`);
    const h = Math.SQRT1_2, dirs = [1, 0, 0, 0, 0, 1, 0, 1, 0, h, h, 0], p = dirs.slice(), n = dirs.slice();
    shapeEllipsoid(p, n, 1, axes, mean);
    [axes[0], axes[1], axes[2]].forEach((a, i) => assert.ok(Math.abs(Math.hypot(...p.slice(3 * i, 3 * i + 3)) * mean - a) < 1e-6, `${name} axis ${i}`));
    assert.ok(Math.abs(p[9] - p[10]) < 1e-12 && n[10] > n[9], `${name}: direction kept, normal turned to the short axis`);
  }
  const src = await readFile(join(ROOT, 'src', 'model_constructor.js'), 'utf8');
  assert.ok(/shapeEllipsoid\(geometryPlanet/.test(src), 'the scene code draws them so');
});

if (failures) { console.log(`\n${failures} check(s) failed`); process.exit(1); }
console.log('\nAll size checks passed.');
