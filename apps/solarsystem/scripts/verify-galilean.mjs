import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { loadEphemerides, hermite, SAMPLE_MODE, toScene } from '../src/ephemeris.mjs';
import { localOrbitLine } from '../src/orbit-line.mjs';
import { AU_KM } from '../src/eclipse.mjs';
import {
  jupiterMoonShadows, jupiterShadowReaches, moonShadowReaches, shadowRadiusKm, JUPITER_SHADOW_AXES,
} from '../src/moon-shadows.mjs';

const read = async (path) => JSON.parse(await readFile(new URL(path, import.meta.url)));
const eph = await loadEphemerides((file) => read('../data/horizons/' + file));
const refs = await read('../test/fixtures/horizons-galilean.json');
const names = ['Io', 'Europa', 'Ganymede', 'Callisto'];
const distance = (a, b) => Math.hypot(...a.map((x, i) => x - b[i]));
function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2;
}
const secondsPerDay = 86400;
for (const [i, name] of names.entries()) {
  const body = eph.bodies[name];
  const rows = refs.bodies[name].states;
  assert.equal(rows[0][0], body.coverStart);
  assert.equal(rows.at(-1)[0], body.coverStop);
  const errors = [], speeds = [];
  for (const [jd, ...ref] of rows) {
    assert.notEqual((jd - body.start) / body.step % 1, 0);
    const { r, v, mode } = body.stateAt(jd);
    assert.equal(mode, SAMPLE_MODE.TABULATED);
    const orbit = body.elementsAt(jd);
    const line = localOrbitLine(orbit, 256, orbit.E, AU_KM);
    assert.ok(distance(line.origin, toScene(r).map((x) => x * AU_KM)) < 0.000001, name + ' orbit anchor');
    errors.push(distance(r, ref.slice(0, 3)) * AU_KM);
    speeds.push(distance(v, ref.slice(3)) * AU_KM / secondsPerDay);
    const lo = jd - 1 / secondsPerDay, hi = jd + 1 / secondsPerDay;
    const left = body.stateAt(lo).r, right = body.stateAt(hi).r;
    const derivative = right.map((x, axis) => (x - left[axis]) / (hi - lo));
    assert.ok(distance(v, derivative) * AU_KM / secondsPerDay < 0.00003, name + ' finite difference');
  }
  for (const [jd, direction] of [[body.coverStart, -1], [body.coverStop, 1]]) {
    const boundary = body.stateAt(jd);
    const near = body.stateAt(jd + direction * 1e-8);
    assert.equal(near.mode, SAMPLE_MODE.EXTRAPOLATED);
    assert.ok(distance(boundary.r, near.r) * AU_KM < 0.02);
    assert.ok(distance(boundary.v, near.v) * AU_KM / secondsPerDay < 0.000002);
  }
  const largest = Math.max(...errors), speed = Math.max(...speeds);
  console.log(name, 'max / median km', largest.toFixed(3), median(errors).toFixed(3), 'max km/s', speed.toFixed(6));
  assert.ok(largest < [2, 4.5, 5.5, 2.6][i], name + ' position');
  assert.ok(speed < [0.00032, 0.00035, 0.00027, 0.00010][i], name + ' velocity');
}

function crossing(lo, hi, active, ingress) {
  assert.equal(active(lo), !ingress);
  assert.equal(active(hi), ingress);
  while ((hi - lo) * secondsPerDay > 0.001) {
    const mid = (lo + hi) / 2;
    if (active(mid) === ingress) hi = mid;
    else lo = mid;
  }
  return (lo + hi) / 2;
}

const contacts = await read('../test/fixtures/horizons-galilean-contacts.json');
for (const event of contacts.events) {
  const { name, kind, moon, sun } = event;
  const errors = [0, 2].map((index) => {
    const lo = moon.states[index][0], hi = moon.states[index + 1][0];
    const position = (source, jd) => {
      const rows = source.states.slice(index, index + 2);
      return hermite(rows[0][0], rows[1][0] - rows[0][0], rows.map((row) => row.slice(1)), jd).r.map((x) => x * AU_KM);
    };
    const reference = (jd) => {
      const args = [position(sun, jd), position(moon, jd), shadowRadiusKm(name), jupiterMoonShadows(eph, jd).pole];
      return kind === 'transit' ? moonShadowReaches(...args, JUPITER_SHADOW_AXES) : jupiterShadowReaches(...args);
    };
    const model = (jd) => {
      const m = jupiterMoonShadows(eph, jd).moons.find((entry) => entry.name === name);
      return kind === 'transit' ? m.reaches : m.eclipsed;
    };
    return (crossing(lo, hi, model, index === 0) - crossing(lo, hi, reference, index === 0)) * secondsPerDay;
  });
  console.log(name, kind, 'ingress / egress Δ seconds', errors.map((x) => x.toFixed(3)).join(' / '));
  assert.ok(errors.every((error) => Math.abs(error) < (name === 'Ganymede' && kind === 'transit' ? 0.2 : 0.12)), name + ' ' + kind);
}

const begin = performance.now();
for (let i = 0; i < 100000; i++) for (const name of names) eph.bodies[name].stateAt(2451545 + i / 10);
console.log('Four stateAt calls:', ((performance.now() - begin) / 100).toFixed(2), 'µs per epoch');
