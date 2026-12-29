// Checks the light of the sky and the Earth on the rocket (src/sky-light.mjs).
import assert from 'node:assert/strict';
import { EARTH_RADIUS_KM, buildMultiTable, buildTransmittanceTable, transmittanceToTop } from '../src/atmosphere.mjs';
import { GROUND_BACK, lightAround } from '../src/sky-light.mjs';

const sunlight = buildTransmittanceTable(), tables = { sunlight, multi: buildMultiTable(sunlight) };
const mean = (c) => (c[0] + c[1] + c[2]) / 3, near = (a, b, by, what) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a.toFixed(3)}, not ${b.toFixed(3)}`);

// At the pad, as on its structures: half of what the air takes from the beam from above, a quarter of the ground's light from below.
for (const mu of [0.24, 0.5, 0.9]) {
  const { sun, up, down } = lightAround(tables, 0.05, mu), full = transmittanceToTop(EARTH_RADIUS_KM + 0.05, mu);
  near(mean(sun), mean(full), 0.01, 'the Sun');
  near(mean(up), mean(full.map((v) => 0.5 * (1 - v) * mu)), 0.035, 'the sky');
  near(mean(down), GROUND_BACK * mean(full.map((v) => mu * (0.5 + 0.5 * v))), 0.01, 'the ground');
}
// Launch day: the Sun 14° high. The dark side is never black, and the sky goes with the air; the light from below stays.
const pad = lightAround(tables, 0.05, 0.24), high = lightAround(tables, 48, 0.2), above = lightAround(tables, 150, 0.2);
assert.ok(pad.up[2] > pad.up[0], 'a blue sky');
assert.ok(mean(pad.away) > 0.03 && mean(high.away) > 0.02, 'light on the side away from the Sun');
assert.ok(mean(high.up) < 0.1 * mean(pad.up) && mean(above.up) < 0.001, 'a black sky above the air');
assert.ok(mean(high.down) > 0.03 && mean(above.down) > 0.02, 'light from the Earth below');
assert.ok(pad.toward[0] > pad.away[0], 'the sky is brighter around the Sun');
assert.ok(mean(high.sun) > 0.95 && mean(lightAround(tables, 48, -0.3).sun) === 0, 'the Sun over the air, and behind the Earth');
// No steps on the way up.
for (let h = 0.1; h < 180; h *= 1.05) {
  const a = lightAround(tables, h, 0.2), b = lightAround(tables, h * 1.03, 0.2);
  for (const side of ['sun', 'up', 'down', 'toward', 'away', 'across']) a[side].forEach((v, k) => near(b[side][k], v, 0.012, `${side} at ${h.toFixed(1)} km`));
}
const show = (l) => ['sun', 'up', 'down', 'toward', 'away', 'across'].map((k) => k + ' ' + l[k].map((v) => v.toFixed(3)).join('/')).join(', ');
console.log(`Sky light: pad ${show(pad)};\n 48 km ${show(high)};\n 150 km ${show(above)}.`);
