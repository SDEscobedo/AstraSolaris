import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JUPITER_AXES, GIANT_RADII } from '../src/body-radii.mjs';
import { jupiterMapOffset, jupiterSpotWest, MAP_SPOT_WEST, SPOT_MEASUREMENTS, spotSystemII, systemIIToIII } from '../src/jupiter-spot.mjs';

const angularDifference = (a, b) => ((a - b + 540) % 360) - 180;
const closeAngle = (a, b, tolerance) => assert.ok(Math.abs(angularDifference(a, b)) < tolerance, `${a} vs ${b}`);

// BAA 2025/26 report no. 2, read 2026-12-25. This Sept. 1 observation is held out.
// https://britastro.org/wp-content/uploads/2025/10/Report_2025-26_no-2_Minifigs.pdf
const baaDate = 2460919.5;
closeAngle(systemIIToIII(77, baaDate), 292, 0.5);
closeAngle(jupiterSpotWest(baaDate), 292, 2);

// Project Pluto, May 2022 (374° in System II), held out of the interpolation.
closeAngle(jupiterSpotWest(2459700.5), systemIIToIII(374, 2459700.5), 4);
// The unwrapped interval from April 2021 to November 2022 crosses 360° west.
assert.equal(spotSystemII((2459305.5 + 2459884.5) / 2), 371.5);

for (const jd of [...SPOT_MEASUREMENTS.map(([date]) => date), 2461192.5, 2461557.5]) {
  closeAngle(jupiterSpotWest(jd - 0.001), jupiterSpotWest(jd + 0.001), 0.001);
}
assert.equal(spotSystemII(2451800), spotSystemII(2451879.5));
assert.equal(spotSystemII(2461557.5), spotSystemII(2470000));

const oldU = 0.5 - MAP_SPOT_WEST / 360;
const date = 2461399.5;
const displacedWest = jupiterSpotWest(date);
assert.ok(displacedWest > MAP_SPOT_WEST && jupiterMapOffset(date) > 0);
assert.ok(jupiterMapOffset(2451879.5) < 0);
assert.ok(Math.abs(0.5 - displacedWest / 360 + jupiterMapOffset(date) - oldU) < 1e-12);
// At a fixed System II longitude the spot moves west in the System III frame.
closeAngle(systemIIToIII(91, date + 1), systemIIToIII(91, date) + 0.266, 1e-9);

const fixture = await readFile(new URL('../' + JUPITER_AXES.fixture, import.meta.url), 'utf8');
assert.equal(JUPITER_AXES.equatorialKm, Number(fixture.match(/Equat\. radius \(1 bar\) = (\d+)/)[1]));
assert.equal(JUPITER_AXES.polarKm, Number(fixture.match(/Polar radius \(km\)\s+= (\d+)/)[1]));
assert.ok(Math.abs(Math.cbrt(JUPITER_AXES.equatorialKm ** 2 * JUPITER_AXES.polarKm) - GIANT_RADII.Jupiter.km) < 1);

console.log('Jupiter spot and shape checks passed.');
