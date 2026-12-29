// Checks the Earth's shape (src/earth-shape.mjs) and that all that stands on it meets: globe, ground tiles, air, pad and NASA's samples.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { EARTH_AXES, MEAN_RADII } from '../src/body-radii.mjs';
import * as E from '../src/earth-shape.mjs';
import * as G from '../src/ground-tiles.mjs';
import { LAUNCHER_AT, ROCKET } from '../src/launch-pad.mjs';
import { POLE, ascentPath, fromPad } from '../src/ascent-path.mjs';
import { ECLIPTIC_OBLIQUITY_ARCSEC, earthMeshRotation } from '../src/orientation.mjs';
import { toScene } from '../src/ephemeris.mjs';

const read = (name) => fs.readFileSync(new URL('../' + name, import.meta.url), 'utf8'), RAD = Math.PI / 180, R = MEAN_RADII.Earth.km;
const { equatorialKm: A, polarKm: B } = EARTH_AXES, apart = (a, b) => Math.hypot(...a.map((x, i) => x - b[i])), dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);

// 1. The radii are those of Horizons, with the volume of the mean radius and the flattening of WGS 84.
const printed = read(EARTH_AXES.fixture);
for (const line of EARTH_AXES.printed) assert.ok(printed.includes(line.replace(/\s*=\s*/, (m) => m)) || new RegExp(line.replace(/[.]/g, '\\.').replace(/\s+/g, '\\s+')).test(printed), line);
assert.ok(Math.abs(Math.cbrt(A * A * B) - R) < 0.02 && Math.abs(A / (A - B) - 298.257223563) < 0.01);

// 2. A place and back, everywhere; the vertical is square to the surface; places touch the round Earth where they should.
for (let lat = -90; lat <= 90; lat += 2.5) for (const high of [-1, 0, 0.1, 420, 36000]) {
  const p = E.placeAt(lat, 40, high), v = E.verticalAt(p), f = G.frameAt(lat, 40).up;
  assert.ok(Math.abs(v.high - high) < 1e-6 && apart(v.up, f) < 1e-9, `${lat} ${high}`);
  if (high === 0) {
    assert.ok(Math.abs((p[0] ** 2 + p[2] ** 2) / A ** 2 + p[1] ** 2 / B ** 2 - 1) < 1e-12 && Math.abs(Math.hypot(...E.toRound(p)) - R) < 1e-8);
    const n = [p[0] / A ** 2, p[1] / B ** 2, p[2] / A ** 2];
    assert.ok(dot(n, f) / Math.hypot(...n) > 1 - 1e-12);
  }
}
const tilted = E.verticalAlong([3000, -5000, 2500], POLE), pole = dot([3000, -5000, 2500], POLE), side = Math.sqrt(3000 ** 2 + 5000 ** 2 + 2500 ** 2 - pole ** 2);
assert.ok(Math.abs(tilted.high - E.verticalAt([side, pole, 0]).high) < 1e-9);
[E.kmPerDegree(28.6), [apart(E.placeAt(28.6, 0), E.placeAt(28.6, 0.001)) * 1000, apart(E.placeAt(28.5995, 0), E.placeAt(28.6005, 0)) * 1000]].reduce((a, b) => assert.ok(apart(a, b) < 1e-3));

// 3. The globe's points are at the latitudes of the rows of its map.
for (const lat of [-80, -45, 0.9, 28.8, 67.5]) {
  const p = [Math.cos(lat * RAD) * 5, Math.sin(lat * RAD) * 5, 0];
  E.shapeEarth(p, 5);
  assert.ok(apart(p, E.placeAt(lat, 0).map((x) => x * 5 / R)) < 1e-12);
}

// 4. The vertex shader's way to a corner of a tile (src/ground-layer.js), in the graphics card's 32 bits.
const F = Math.fround, manifest = JSON.parse(read('app/textures/ground-tiles/manifest.json')), tree = G.groundTree(manifest), e2 = F(E.EARTH_E2);
const shader = read('src/ground-layer.js');
for (const text of ['gMore / ( 1.0 + sqrt( 1.0 + gMore ) )', 'gFlat + gWider * ( gFlat + vec3( 0.0, 0.0, 1.0 ) )', '( gSine + gWider * gSinHere ) * vec3( 0.0, tilePlace.w, tilePlace.z )']) assert.ok(shader.includes(text), 'this check follows the shader: ' + text);
const small = (x) => { x = F(x); const q = F(x * x); return F(x * F(1 - F(F(q / 6) * F(1 - F(q / 20))))); };
let worst = 0, join = 0;
const corner = (t, u, v) => {
  const s = F(Math.sin(t.lat * RAD)), c = F(Math.cos(t.lat * RAD)), x = F((u - 0.5) * F(t.deg * RAD)), y = F((0.5 - v) * F(t.deg * RAD));
  const he = small(x / 2), hn = small(y / 2), sn = small(y), cos = F(F(c * F(1 - F(2 * hn * hn))) - F(s * sn));
  const flat = [F(cos * small(x)), F(sn + F(2 * cos * s * F(he * he))), F(F(-2 * hn * hn) - F(2 * cos * c * F(he * he)))];
  const sine = F(F(flat[1] * c) + F(flat[2] * s)), here = F(s + sine), more = F(F(e2 * sine * F(2 * s + sine)) / F(1 - e2 * here * here)), wider = F(more / F(1 + Math.sqrt(F(1 + more))));
  const polar = F(e2 * F(sine + F(wider * here))), radius = F(A / Math.sqrt(F(1 - e2 * s * s)));
  const p = [flat[0] + wider * flat[0], F(flat[1] + wider * flat[1]) - F(polar * c), F(flat[2] + F(wider * F(flat[2] + 1))) - F(polar * s)].map((a) => F(F(a) * radius));
  return t.center.map((a, k) => a + p[0] * t.east[k] + p[1] * t.north[k] + p[2] * t.up[k]);
};
tree.groups.forEach((group) => group.tiles.forEach((t) => {
  for (const [u, v] of [[0, 0], [1, 0], [0.5, 1], [1, 1], [0.25, 0.5]]) {
    const wrong = 1000 * apart(corner(t, u, v), E.placeAt(t.lat + (0.5 - v) * t.deg, t.lon + (u - 0.5) * t.deg));
    worst = Math.max(worst, wrong / (t.deg * 111000));
    if (t.level >= manifest.levels - 3) join = Math.max(join, wrong);
  }
}));
assert.ok(worst < 1e-6 && join < 0.005, `tiles: ${worst} of their width, ${join} m at the pad`);

// 5. NASA's last sample of the vehicle on the pad falls on the model's pad, with nothing moved.
const PAD_MS = Date.parse('2026-04-01T22:30:31.875Z'), PAD_KM = [304.0103849936, 6341.3128368111, 560.5785325048];
const turn = (ms) => earthMeshRotation(2440587.5 + (ms / 1000 + 69.184) / 86400, 2440587.5 + ms / 86400000, ECLIPTIC_OBLIQUITY_ARCSEC);
const f = G.frameAt(G.PAD.lat, G.PAD.lon), padLocal = E.placeAt(G.PAD.lat, G.PAD.lon), middle = (LAUNCHER_AT[2] + ROCKET.foot + 96.5 / 2) / 1000;
const start = padLocal.map((x, k) => x + f.east[k] * LAUNCHER_AT[0] / 1000 + f.north[k] * LAUNCHER_AT[1] / 1000 + f.up[k] * middle);
const local = (ms, km) => { const m = turn(ms), s = toScene(km); return [0, 1, 2].map((j) => m[0][j] * s[0] + m[1][j] * s[1] + m[2][j] * s[2]); };
const inPad = (d) => [f.east, f.north, f.up].map((a) => 1000 * dot(a, d));
const off = inPad(local(PAD_MS, PAD_KM).map((x, k) => x - start[k]));
// And so do those of the climb, along the path that the model draws from its pad.
const rows = read('data/trajectories/artemis-ii-ascent.csv').split('\n').filter((line) => /^\d/.test(line)).map((line) => { const [time, ...n] = line.split(','); return { ms: Date.parse(time), r: n.slice(0, 3).map(Number), v: n.slice(3, 6).map(Number) }; });
const path = ascentPath(rows.map(fromPad));
const gaps = rows.map(({ ms, r }) => { const p = path(ms); return 1000 * apart(local(ms, r), start.map((x, k) => x + (p[0] * f.east[k] + p[1] * f.north[k] + p[2] * f.up[k]) / 1000)); });
console.log(`Earth's shape: tiles meet the globe's surface within ${(1000 * join).toFixed(2)} mm at the pad; NASA's vehicle stands ${off.map((x) => x.toFixed(0)).join(', ')} m (east, north, up) from ours; in flight ${Math.min(...gaps).toFixed(0)} to ${Math.max(...gaps).toFixed(0)} m.`);
assert.ok(Math.hypot(off[0], off[1]) < 40 && Math.abs(off[2]) < 60 && Math.max(...gaps) < 80);
