// Checks what an observer hears of the Artemis II launch (src/launch-sound.mjs) against the levels measured at Artemis I.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ascentPath, fromPad } from '../src/ascent-path.mjs';
import { airAt, createHearing, ears, farPart, highestTone } from '../src/launch-sound.mjs';

const LIFTOFF = Date.parse('2026-04-01T22:35:12Z');
const samples = fs.readFileSync(new URL('../data/trajectories/artemis-ii-ascent.csv', import.meta.url), 'utf8').split('\n').filter((line) => /^\d/.test(line)).map((line) => {
  const [time, ...n] = line.split(',');
  return fromPad({ ms: Date.parse(time), r: n.slice(0, 3).map(Number), v: n.slice(3, 6).map(Number) });
});
const path = ascentPath([{ ms: LIFTOFF, p: [0, 0, 0], v: [0, 0, 0] }, { ms: LIFTOFF + 9000, p: [0, 0, 182.27], v: [0, 0, 36.21] }, ...samples]);
const place = (t) => path(LIFTOFF + 1000 * t), hear = createHearing(place);
const loudest = (observer) => { let best = 0; for (let t = 0; t < 400; t += 1) { const h = hear(t, observer); if (h) best = Math.max(best, h.level); } return best; };

for (const [km, measured, within] of [[1.48, 136.1, 1.5], [12.1, 116.6, 1.5], [49.5, 80.5, 2]]) {
  const level = loudest([0, -1000 * km, 5]);
  assert.ok(Math.abs(level - measured) < within, `${km} km: ${level.toFixed(1)} dB, measured ${measured}`);
}
const near = hear(5, [1500, 0, 5]);
assert.ok(Math.abs(5 - near.left - 1.5 / 0.341) < 0.1, 'the sound comes late, by its way');
assert.equal(hear(-3, [1500, 0, 5]), null);
assert.ok(hear(1, [1500, 0, 5]).level < near.level - 6, 'the core alone is weaker than with its boosters');
const later = [20, 40, 60, 80].map((t) => hear(t, [1500, 0, 5]));
later.slice(1).forEach((h, i) => assert.ok(h.gain < later[i].gain && h.rate < later[i].rate, 'weaker and lower as it flies away'));

for (const t of [0, 30, 100, 300]) assert.equal(hear(t, [0, 0, 120000]), null, 'space is silent');
assert.ok(airAt(0).density === 1 && airAt(100000).density === 0 && Math.abs(airAt(0).speed - 340.2) < 0.5);
const along = (t) => hear(t, place(t).map((v, i) => v + [0, -260, 80][i]), true);
assert.ok(along(10).gain > 0.8 && Math.abs(along(10).rate - 1) < 0.02 && [110, 130, 200].every((t) => along(t) === null), 'beside the rocket: loud, then left behind, then no air');

const east = ears([1, 0, 0], [1, 0, 0]), west = ears([-1, 0, 0], [1, 0, 0]), ahead = ears([0, 1, 0], [1, 0, 0]);
assert.ok(east.right > 5 * east.left && east.leftDelay > 0 && east.rightDelay === 0 && Math.abs(west.left - east.right) < 1e-9 && Math.abs(ahead.left - ahead.right) < 1e-9);
assert.ok(farPart(1) === 0 && farPart(9) === 1 && highestTone(5) === 18000 && highestTone(30) < 1500);
const bytes = ['near', 'far'].map((name) => fs.statSync(new URL(`../app/sounds/launch/${name}.mp3`, import.meta.url)).size);
assert.ok(bytes[0] + bytes[1] < 1e6);
console.log('Launch sound: levels within 2 dB of Artemis I at 1.5, 12 and 50 km, late, lower with distance, silent in space');
