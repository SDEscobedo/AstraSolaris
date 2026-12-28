// Checks the smoke behind the rocket (src/smoke-trail.mjs).
import assert from 'node:assert/strict';
import { TRAIL_TO_S, smokeRadius, trailAt, trailPath } from '../src/smoke-trail.mjs';

// A made-up climb like the real one: 48 km up and 45 km east at T+127 s.
const samples = Array.from({ length: 545 }, (_, i) => { const t = i / 4; return [t, 45000 * (t / 127) ** 3, 0, 30 + 48000 * (t / 127) ** 2]; });
const path = trailPath(samples);
assert.equal(trailAt(-1, path).length, 0);
for (let t = 0.05; t < 480; t += 0.37) {
  const all = trailAt(t, path);
  assert.ok(all.length <= 200, `${all.length} places at T+${t} s`);
  all.forEach((one, i) => {
    assert.ok([...one.p, ...one.shift, one.radius, one.taken].every(Number.isFinite) && one.radius > 0 && one.taken >= 0);
    assert.ok(i === 0 || one.way > all[i - 1].way, 'in order');
  });
}
assert.deepEqual(trailAt(60, path), trailAt(60, path), 'the same at every visit: the clock may run backwards');
const now = trailAt(60, path), depth = (one) => 2 * one.radius * one.taken;
assert.ok(depth(now[now.length - 1]) < 0.05, 'none at the nozzle, where the flame is');
assert.ok(depth(now[10]) > 5, 'thick low down');
assert.ok(smokeRadius(60, 0) > smokeRadius(5, 0) && smokeRadius(5, 40000) > smokeRadius(5, 0), 'wider with age and height');
const late = trailAt(300, path), end = late[late.length - 1];
assert.ok(path.find((one) => one.way >= end.way).t <= TRAIL_TO_S + 0.25, 'ends with the boosters\' thrust');
assert.ok(Math.max(...trailAt(900, path).map(depth)) < 0.3, 'thins out');
console.log(`Smoke trail: ${now.length} places at T+60 s, ${late.length} at the end.`);
