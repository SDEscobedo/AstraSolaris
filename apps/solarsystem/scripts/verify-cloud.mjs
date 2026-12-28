// Checks the launch cloud's motion and light (src/launch-cloud.mjs).
import assert from 'node:assert/strict';
import { BILLOWS, CLOUD_FROM_S, CLOUD_TO_S, GRID, billowsAt, cloudGrid, cloudGrowth } from '../src/launch-cloud.mjs';
import { TRENCH } from '../src/launch-pad.mjs';

assert.equal(billowsAt(CLOUD_FROM_S).length, 0);
assert.equal(cloudGrid(CLOUD_FROM_S - 1, [0, 0, 1]), null);
assert.deepEqual(billowsAt(20), billowsAt(20), 'the same at every visit: the clock may run backwards');
for (const b of BILLOWS) assert.ok(b.born >= CLOUD_FROM_S && b.born < 15);
// No jumps, and nothing vanishes while it can be seen.
for (let t = CLOUD_FROM_S; t < CLOUD_TO_S; t += 0.5) {
  const all = billowsAt(t);
  for (const v of all.flat()) assert.ok(Number.isFinite(v));
  assert.ok(all.every((b) => b[3] > 0 && b[2] > 0 && b[4] <= 1));
  assert.ok(cloudGrowth(t + 0.5) >= cloudGrowth(t));
}
assert.ok(Math.max(0, ...billowsAt(CLOUD_TO_S).map((b) => b[4])) < 0.03, 'gone at the end');

const sun = [-0.95, 0.17, 0.23].map((v, i, all) => v / Math.hypot(...all)), grid = cloudGrid(24, sun), [nx, ny, nz] = GRID;
const north = grid.high[1] - TRENCH.north, south = TRENCH.south - grid.low[1];
assert.ok(north > 600 && north < 1100 && south > 300 && south < 0.8 * north, `reach at 24 s: ${north} m north, ${south} m south`);
// The side of the Sun is lit, the other one is not; above it is brighter than below.
let west = 0, east = 0, seen = 0;
for (let k = 1; k < nz; k++) for (let j = 0; j < ny; j++) {
  const row = []; for (let i = 0; i < nx; i++) { const at = 4 * (i + nx * (j + ny * k)); if (grid.data[at] > 40) row.push(grid.data[at + 1]); }
  if (row.length > 4) { west += row[0]; east += row[row.length - 1]; seen++; }
}
assert.ok(seen > 100 && west > 2 * east, 'sunlight on the side of the Sun');
const dark = grid.shade.filter((v) => v < 128).length / grid.shade.length;
assert.ok(dark > 0.1 && dark < 0.8, 'shadow on the ground');
assert.ok(grid.shadeHigh[0] > grid.high[0] && grid.shadeLow[0] === grid.low[0], 'the shadow falls away from the Sun');
console.log(`Launch cloud: ${BILLOWS.length} billows; at 24 s ${north.toFixed(0)} m north and ${south.toFixed(0)} m south of the trench.`);
