// Checks the Gallery page Bennu Asteroid (issue #114): the facts it shows are the values printed in
// the stored JPL Horizons record, the shape file is the credited NASA 3D Resources file, the page
// loads that file by its exact name, and the scaling gives the model the Horizons radius.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import {
  BENNU, BENNU_QUERY, BENNU_SHAPE_SOURCE, SCALE_BAR_M, meshStats, scaleToRadius, bennuFacts,
} from '../src/bennu-facts.mjs';

const here = (path) => new URL(path, import.meta.url);
let failures = 0;
async function check(name, fn) {
  try { await fn(); console.log(`  ok   ${name}`); }
  catch (error) { failures++; console.error(`  FAIL ${name}\n       ${error.message}`); }
}

/** Triangle vertex coordinates of a binary STL, nine numbers per facet (as three.js reads them). */
function binaryStlPositions(buffer) {
  const facets = buffer.readUInt32LE(80);
  assert.equal(buffer.length, 84 + 50 * facets, 'binary STL length');
  const positions = new Float32Array(facets * 9);
  for (let f = 0; f < facets; f++) {
    for (let k = 0; k < 9; k++) positions[f * 9 + k] = buffer.readFloatLE(84 + f * 50 + 12 + k * 4);
  }
  return positions;
}

console.log('Bennu Asteroid (Gallery)');

const record = await readFile(here('../test/fixtures/gallery/horizons-101955-bennu.txt'), 'utf8');
const shape = await readFile(here('../app/models/stl/Bennu/Asteroid_101955_Bennu.stl'));
const page = await readFile(here('../src/bennu.js'), 'utf8');

await check('every fact is the value printed in the stored Horizons record', () => {
  assert.ok(record.includes('API SOURCE: NASA/JPL Horizons API'));
  assert.ok(record.includes(BENNU.name), BENNU.name);
  const pairs = [
    [BENNU.radiusPrinted, BENNU.radiusKm], [BENNU.rotationPrinted, BENNU.rotationHours], [BENNU.albedoPrinted, BENNU.albedo],
  ];
  for (const [printed, value] of pairs) {
    assert.ok(record.includes(printed), `"${printed}" not in the record`);
    assert.equal(Number(printed.split('=')[1]), value, printed);
  }
  assert.ok(record.includes(BENNU.spectralPrinted));
  assert.equal(BENNU.spectralPrinted.split('= ')[1], BENNU.spectralType);
  assert.ok(BENNU_QUERY.startsWith('https://ssd.jpl.nasa.gov/api/horizons.api?') && BENNU_QUERY.includes('101955'));
});

await check('the shape file is the credited NASA 3D Resources file, byte for byte', () => {
  assert.equal(shape.length, BENNU_SHAPE_SOURCE.bytes);
  assert.equal(shape.readUInt32LE(80), BENNU_SHAPE_SOURCE.facets);
  assert.equal(createHash('sha256').update(shape).digest('hex'), 'b73419a201cc41cf855197c4b1ffd263b961fa2535b0bf138705c6ec22acc187');
  assert.ok(BENNU_SHAPE_SOURCE.url.includes(BENNU_SHAPE_SOURCE.commit));
});

await check('the page loads the shape file by its exact name (the host is case-sensitive)', () => {
  const m = /SHAPE_URL = '([^']+)'/.exec(page);
  assert.ok(m, 'SHAPE_URL');
  assert.equal(m[1], '../../app/models/stl/Bennu/Asteroid_101955_Bennu.stl');
  assert.ok(!/Bogus_Bennu/.test(page));
});

await check('the file is in kilometers and the page scales it to the Horizons radius', () => {
  const stats = meshStats(binaryStlPositions(shape));
  // Half a kilometer across confirms kilometer units; the file is a few percent larger than RAD.
  for (const s of stats.size) assert.ok(s > 0.5 && s < 0.6, `extent ${s}`);
  const ratio = stats.equivalentRadius / BENNU.radiusKm;
  assert.ok(ratio > 1.03 && ratio < 1.09, `file radius / Horizons radius = ${ratio}`);
  const scale = scaleToRadius(stats, BENNU.radiusKm);
  const scaled = meshStats(binaryStlPositions(shape).map((v) => v * scale));
  assert.ok(Math.abs(scaled.equivalentRadius - BENNU.radiusKm) < 1e-6, String(scaled.equivalentRadius));
  assert.ok(page.includes('scaleToRadius( stats, BENNU.radiusKm )'));
});

await check('meshStats gives the volume and bounds of a known shape (unit cube)', () => {
  const v = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]];
  const faces = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]];
  const stats = meshStats(faces.flatMap((f) => f.flatMap((i) => v[i])));
  assert.ok(Math.abs(stats.volume - 1) < 1e-12);
  assert.deepEqual(stats.size, [1, 1, 1]);
  assert.ok(Math.abs(stats.equivalentRadius - Math.cbrt(3 / (4 * Math.PI))) < 1e-12);
});

await check('the facts table reads in English and Spanish, and the scale bar is 100 m', () => {
  const en = bennuFacts('en', [0.5, 0.52, 0.51]);
  const es = bennuFacts('es', [0.5, 0.52, 0.51]);
  assert.equal(en.rows[0][1], '241 m');
  assert.equal(es.rows[0][1], '241 m');
  assert.equal(en.rows[1][1], '4.30 h');
  assert.equal(es.rows[1][1], '4,30 h');
  assert.equal(es.rows[2][1], '0,044');
  assert.equal(en.rows[3][1], '520 m × 510 m × 500 m');
  assert.equal(en.title, 'Bennu facts');
  assert.equal(es.title, 'Datos de Bennu');
  assert.equal(bennuFacts('en', null).rows.length, 3);
  assert.equal(SCALE_BAR_M, 100);
  assert.ok(page.includes('SCALE_BAR_M / 1000'), 'the bar length comes from SCALE_BAR_M in km');
});

if (failures) { console.error(`${failures} Bennu check(s) failed`); process.exit(1); }
