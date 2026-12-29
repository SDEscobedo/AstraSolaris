// Checks the path of Artemis II against its recorded attitude (src/ascent-path.mjs), and the boosters' motion after release.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { POLE, ascentPath, backFrom, fromPad } from '../src/ascent-path.mjs';

const file = (name) => fs.readFileSync(new URL('../data/trajectories/' + name, import.meta.url), 'utf8');
const LIFTOFF = Date.parse('2026-04-01T22:35:12Z');
const samples = file('artemis-ii-ascent.csv').split('\n').filter((line) => /^\d/.test(line)).map((line) => {
  const [time, ...n] = line.split(',');
  return fromPad({ ms: Date.parse(time), r: n.slice(0, 3).map(Number), v: n.slice(3, 6).map(Number) });
});
const first = samples[0];
assert.ok(Math.hypot(first.p[0], first.p[1]) < 60, `first sample ${first.p.map(Math.round)} m from the pad`);
for (const { v } of samples.slice(1)) assert.ok(Math.abs(Math.atan2(v[1], v[0])) < 0.03, 'flies east');
const path = ascentPath([{ ms: LIFTOFF, p: [0, 0, 0], v: [0, 0, 0] }, { ms: LIFTOFF + 9000, p: [0, 0, 182.27], v: [0, 0, 36.21] }, ...samples]);
// No swing to another side on the way up, and no jumps.
for (let t = 0.5; t < 480; t += 0.5) {
  const a = path(LIFTOFF + 1000 * (t - 0.5)), b = path(LIFTOFF + 1000 * t);
  assert.ok(b[0] >= a[0] - 1e-6 && Math.hypot(...b.map((x, i) => x - a[i])) < 4200, `T+${t} s`);
  if (t < 127) assert.ok(Math.abs(b[1]) < 0.02 * b[2] + 5 && b[2] >= a[2], `no slide north or south at T+${t} s`);
}

// The recorded nose, in the same axes: a point 1 km ahead of the vehicle's place, seen by fromPad.
// The reverse of toScene (src/ephemeris.mjs).
const toEcliptic = ([x, y, z]) => [-x, z, y];
const nose = JSON.parse(file('artemis-ii-ascent-attitude.json')).samples.slice(0, 3).map(([time, ...q]) => {
  const ms = Date.parse(time), r = [0, 0, 0], axis = toEcliptic(new THREE.Vector3(0, 0, 1).applyQuaternion(new THREE.Quaternion(...q).normalize()).toArray());
  const a = fromPad({ ms, r, v: r }).p, b = fromPad({ ms, r: axis, v: r }).p;
  return b.map((x, i) => (x - a[i]) / 1000);
});
nose.forEach((n, i) => {
  const v = samples[i].v, angle = Math.acos((n[0] * v[0] + n[1] * v[1] + n[2] * v[2]) / Math.hypot(...n) / Math.hypot(...v)) * 180 / Math.PI;
  assert.ok(angle < 7, `sample ${i}: nose ${angle.toFixed(1)}° from the way it flies`);
});

const { propagateBooster } = await import('../src/artemis-boosters.js');
const SEA = 6371000, spinAxis = new THREE.Vector3(...POLE);
// The model's axes at release: the nose 30° over the horizon, y toward the sky; the way of flight 5° below the nose.
const attitude = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, -0.5, 0.866), new THREE.Vector3(0, 0.866, 0.5)));
const fly = (side) => propagateBooster({ side, position: new THREE.Vector3(-6.2 * side, 0, SEA + 48000), velocity: new THREE.Vector3(0, 1285, 590),
  attitude, spin: new THREE.Vector3(), overSea: (p) => ({ high: p.length() - SEA }), earthSpin: spinAxis.clone().multiplyScalar(0) });
const [left, right] = [fly(-1), fly(1)];
assert.ok(left.impactTime > 120 && left.impactTime < 500, `falls ${left.impactTime} s`);
left.path.forEach((a, i) => {
  const b = right.path[i];
  if (b) assert.ok(Math.abs(a.position.x + b.position.x) < 1 + 0.01 * i, 'both alike');
  if (i) assert.ok(a.attitude.angleTo(left.path[i - 1].attitude) < 0.1, 'turns without jumps');
});
for (let i = 1; i < 40; i++) assert.ok(right.path[i].position.x < right.path[i - 1].position.x, 'leaves the core at once');
// As in NASA's onboard film: both turn nose toward the sky, side-on some 8.5 s after release, and on past tail first.
const back = attitude.clone().invert();
for (const { path } of [left, right]) {
  const nose = (s) => new THREE.Vector3(0, 0, 1).applyQuaternion(path[s * 10].attitude).applyQuaternion(back);
  const turned = (s) => Math.atan2(nose(s).y, nose(s).z) * 180 / Math.PI;
  assert.ok(turned(4) > 15 && turned(4) < 45, `turned ${turned(4)}° after 4 s`);
  assert.ok(Math.abs(turned(8.5) - 85) < 20, `turned ${turned(8.5)}° after 8.5 s`);
  assert.ok(nose(13).z < -0.7, 'tail first after 13 s');
}
// Ten seconds back at 10 m/s²: 500 m and 100 m/s apart from no push.
const from = { ms: LIFTOFF + 1e5, r: [0, 6400, 0], v: [-2, 0, 0] }, still = backFrom(from, [0, 1, 0], 0, from.ms - 10000), pushed = backFrom(from, [0, 1, 0], 10, from.ms - 10000);
assert.ok(Math.abs(Math.hypot(...pushed.p.map((x, i) => x - still.p[i])) - 500) < 0.1 && Math.abs(Math.hypot(...pushed.v.map((x, i) => x - still.v[i])) - 100) < 0.1, 'back under a push');
console.log(`Ascent: first sample ${first.p.map(Math.round).join(', ')} m; boosters fall for ${left.impactTime.toFixed(0)} s.`);
