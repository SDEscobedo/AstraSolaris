// Checks the smoke behind the rocket (src/smoke-trail.mjs).
import assert from 'node:assert/strict';
import { SHADE_POINTS, TRAIL_TO_S, smokeRadius, trailAt, trailPath, trailShade } from '../src/smoke-trail.mjs';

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
// The shadow, with the Sun 14° high in the west: it falls to the east, four times as long as the smoke is high.
const toSun = [-Math.cos(14 * Math.PI / 180), 0, Math.sin(14 * Math.PI / 180)];
for (let t = 1; t < 480; t += 3.7) {
  const shade = trailShade(trailAt(t, path), toSun);
  assert.ok(shade.points.length === SHADE_POINTS && shade.length > 0 && shade.points.flat().every(Number.isFinite), `shadow at T+${t} s`);
  shade.points.forEach(([, half, taken, high], i) => assert.ok(half > 0 && taken >= 0 && taken <= 1 && (i === 0 || high >= shade.points[i - 1][3] - 1), 'one height after the other'));
}
const shade = trailShade(now, toSun), top = now[now.length - 1];
assert.ok(shade.way[0] > 0.999 && Math.abs(shade.start + shade.length - (top.p[0] + top.p[2] / Math.tan(14 * Math.PI / 180))) < 100, 'where the smoke hides the Sun');
assert.ok(shade.points[10][2] > 0.9 && shade.points[SHADE_POINTS - 1][2] < 0.05, 'dark under thick smoke, none at the flame');
assert.equal(trailShade(now, [-1, 0, 0.01]), null, 'none with the Sun at the horizon');
console.log(`Smoke trail: ${now.length} places at T+60 s, ${late.length} at the end.`);
