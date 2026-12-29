// Checks the path of Artemis II against its recorded attitude (src/ascent-path.mjs), and the boosters' motion after release.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { POLE, ascentPath, fromPad } from '../src/ascent-path.mjs';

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
const SEA = 6371000, UP = new THREE.Vector3(0, 0, 1), spinAxis = new THREE.Vector3(...POLE);
const fly = (sign) => propagateBooster({ position: new THREE.Vector3(6.2 * sign, 0, SEA + 48000), velocity: new THREE.Vector3(0, 1200, 700),
  attitude: new THREE.Quaternion().setFromUnitVectors(UP, new THREE.Vector3(0, 0.86, 0.5).normalize()), spin: new THREE.Vector3(),
  separationAxis: new THREE.Vector3(sign, 0, 0), kickAxis: new THREE.Vector3(0, -0.5 * sign, 0.86 * sign).negate(), overSea: (p) => ({ high: p.length() - SEA }), earthSpin: spinAxis.clone().multiplyScalar(0) });
const [left, right] = [fly(-1), fly(1)];
assert.ok(left.impactTime > 120 && left.impactTime < 500, `falls ${left.impactTime} s`);
left.path.forEach((a, i) => {
  const b = right.path[i];
  if (b) assert.ok(Math.abs(a.position.x + b.position.x) < 1 + 0.01 * i, 'both alike');
  if (i) assert.ok(a.attitude.angleTo(left.path[i - 1].attitude) < 0.1, 'turns without jumps');
});
for (let i = 1; i < 40; i++) assert.ok(right.path[i].position.x > right.path[i - 1].position.x, 'leaves the core at once');
console.log(`Ascent: first sample ${first.p.map(Math.round).join(', ')} m; boosters fall for ${left.impactTime.toFixed(0)} s.`);
