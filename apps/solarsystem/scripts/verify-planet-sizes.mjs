// Checks the Gallery page Planet Sizes (issue #111): every sphere's radius is the JPL Horizons mean
// radius printed in the stored physical data, on one scale, and the page uses this layout.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { GIANT_RADII, MEAN_RADII, radiusQuery } from '../src/body-radii.mjs';
import { PLANET_SIZE_BODIES, planetSizeLayout, formatKm } from '../src/planet-sizes.mjs';

const fixture = (id) => readFile(new URL(`../test/fixtures/trajectory/closest-approach/physical-${id}.txt`, import.meta.url), 'utf8');
let failures = 0;
async function check(name, fn) {
  try { await fn(); console.log(`  ok   ${name}`); }
  catch (error) { failures++; console.error(`  FAIL ${name}\n       ${error.message}`); }
}

console.log('Planet Sizes (Gallery)');

await check('each giant planet radius is the value printed in the stored Horizons physical data', async () => {
  for (const [name, r] of Object.entries(GIANT_RADII)) {
    const text = await fixture(r.naifId);
    assert.ok(text.includes(r.printed), `${name}: "${r.printed}" not in physical-${r.naifId}.txt`);
    const m = /=\s*([\d.]+)\+-([\d.]+)$/.exec(r.printed);
    assert.equal(Number(m[1]), r.km, name);
    assert.equal(Number(m[2]), r.uncertaintyKm, name);
    assert.ok(text.includes('Horizons'), name);
    assert.equal(MEAN_RADII[name], undefined, `${name} must not be in MEAN_RADII (barycenter in the model)`);
  }
});

await check('every sphere has the cited mean radius on one scale', () => {
  const layout = planetSizeLayout(0.01, 0.05);
  assert.deepEqual(layout.map((b) => b.name), PLANET_SIZE_BODIES);
  for (const b of layout) {
    const cited = (MEAN_RADII[b.name] || GIANT_RADII[b.name]);
    assert.ok(cited, b.name);
    assert.equal(b.km, cited.km);
    assert.ok(Math.abs(b.radius / 0.01 - cited.km / MEAN_RADII.Earth.km) < 1e-12, b.name);
    assert.equal(b.query, radiusQuery(cited.naifId));
  }
  assert.ok(Math.abs(layout.find((b) => b.name === 'Jupiter').radius / layout.find((b) => b.name === 'Earth').radius - 69911 / 6371.01) < 1e-12);
});

await check('neighboring spheres keep the same gap and do not overlap', () => {
  const layout = planetSizeLayout(0.01, 0.05);
  for (let i = 1; i < layout.length; i++) {
    const gap = (layout[i].z - layout[i].radius) - (layout[i - 1].z + layout[i - 1].radius);
    assert.ok(Math.abs(gap - 0.05) < 1e-12, layout[i].name);
  }
});

await check('the page builds its spheres from this layout, with no size factors of its own', async () => {
  const page = await readFile(new URL('../src/planet_size_comp.js', import.meta.url), 'utf8');
  assert.match(page, /planetSizeLayout\(UNITS_PER_EARTH_RADIUS, GAP\)/);
  assert.doesNotMatch(page, /SphereBufferGeometry\(\s*[\d.]+\s*\*\s*escala/);
});

await check('radii are written with the language’s thousands separator', () => {
  assert.equal(formatKm(69911, 'en'), '69,911');
  assert.equal(formatKm(69911, 'es'), '69 911');
  assert.equal(formatKm(6371.01, 'es'), '6 371,01');
});

if (failures) { console.error(`\n${failures} Planet Sizes check(s) failed`); process.exit(1); }
console.log('\nPlanet Sizes checks passed');
