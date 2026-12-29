// The exhaust cloud of the flame trench at an Artemis launch (docs/launch-pad.md, "Exhaust cloud"): billows whose place
// and size follow from the time since liftoff alone, gathered into a grid with the sunlight that reaches each cell.
// Pure functions: no three.js. Meters east, north and up of the pad (src/launch-pad.mjs); seconds from liftoff.
// Its reach in the first seconds is measured in two frames of the Artemis II launch film, the rest is estimated.
import { DECK, LAUNCHER_AT, TRENCH } from './launch-pad.mjs';

export const CLOUD_FROM_S = -6, CLOUD_TO_S = 260;
const X = LAUNCHER_AT[0];
/** Drift of the air, m/s east and north: estimated. */
const WIND = [-2.2, 1.2];

function billows() {
  let state = 20260401;
  const random = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
  const made = [];
  const add = (count, from, to, make) => {
    for (let i = 0; i < count; i++) made.push(Object.assign({ born: from + (to - from) * (i + random()) / count, size: 0.6 + 0.85 * random() ** 1.6, lift: random() ** 2 }, make(2 * random() - 1, random())));
  };
  // The core's engines alone: steam of the water in the trench, a large bank before the rocket moves. The boosters then drive it on.
  add(56, CLOUD_FROM_S, 0, (side, u) => ({ x: X + 6 * side, y: TRENCH.north + 4, z: 9, east: 26 * side, reach: 35 + 125 * u, slow: 3.5, grown: 14 + 20 * u, swell: 4.5, rise: 2 + 8 * u, settle: 12, push: 150 + 600 * u, eastPush: 80 * side, upPush: 270 * u }));
  add(12, CLOUD_FROM_S + 2, 0, (side) => ({ x: X + 6 * side, y: TRENCH.south + 9, z: 8, east: 12 * side, reach: -4, slow: 4, grown: 9, swell: 5, push: -60, eastPush: 60 * side }));
  add(10, CLOUD_FROM_S + 2, 0, (side) => ({ x: X + 14 * side, y: LAUNCHER_AT[1] - 16, z: DECK - 3, east: 6 * side, reach: -14, slow: 4, grown: 5, swell: 5 }));
  // Brown dust, swept out of the trench and off the ground by the first blast.
  add(34, 0, 3.2, (side, u) => ({ x: X + 10 * side, y: TRENCH.north + 4, z: 9, east: 46 * side, reach: 25 + 125 * u, slow: 3, grown: 24, swell: 4, rise: 7, settle: 12, dust: 0.75 + 0.25 * u }));
  // North, along the trench, from the boosters' ignition until the rocket is too high to feed it.
  add(120, 0, 13, (side, u) => ({ x: X + 7 * side, y: TRENCH.north + 6, z: 10, east: 170 * side * (0.35 + 0.65 * u), reach: 1250 * (0.14 + 0.86 * u), slow: 24, grown: 60, swell: 13 }));
  // South, through the other end.
  add(64, 0.2, 12, (side, u) => ({ x: X + 7 * side, y: TRENCH.south - 6, z: 10, east: 170 * side * (0.4 + 0.6 * u), reach: -460 * (0.08 + 0.92 * u), slow: 38, grown: 50 }));
  // Around the launcher, when the plume washes over the deck.
  add(84, 2.2, 11, (side, u) => {
    const a = Math.PI * 2 * u, far = 20 + 125 * Math.abs(side);
    return { x: X + 22 * Math.cos(a), y: LAUNCHER_AT[1] + 26 * Math.sin(a), z: DECK, east: far * Math.cos(a), reach: far * Math.sin(a), slow: 8, grown: 31, swell: 3 };
  });
  return made;
}
export const BILLOWS = billows();

/** The billows at a time: [east, north, up, radius, thickness 0 to 1, dust 0 to 1] of each. */
export function billowsAt(seconds) {
  const out = [];
  for (const b of BILLOWS) {
    const age = seconds - b.born;
    if (age <= 0) continue;
    const gone = 1 - Math.exp(-age / b.slow), radius = b.size * (9 + b.grown * (1 - Math.exp(-age / (b.swell || 9))) + 0.3 * age) * Math.min(1, 0.35 + age);
    const thick = Math.min(1, 3 * age) * Math.exp(-Math.max(0, age - 35) / 55);
    if (thick < 0.02) continue;
    const drift = age * age / (age + 25);      // the air takes it over
    const pushed = b.push && seconds > 0 ? 1 - Math.exp(-seconds * seconds / (seconds + 1) / 12) : 0;
    out.push([b.x + b.east * gone + (pushed && b.eastPush * pushed) + WIND[0] * drift, b.y + b.reach * gone + (pushed && b.push * pushed) + WIND[1] * drift,
      b.z * Math.exp(-age / 3) + 0.42 * radius + (pushed && (b.upPush || 0) * Math.min(0.55, b.lift) * pushed) + (b.rise || 3.4) * b.lift * gone * age * Math.exp(-age / (b.settle || 90)) + 0.06 * Math.max(0, age - 25) * age * Math.exp(-age / 90), radius, thick, (b.dust || 0) * Math.exp(-age / 28)]);
  }
  return out;
}

/** How much larger the cloud is than at first: its billows grow with it, and so does their detail. */
export const cloudGrowth = (seconds) => 1 + 5.5 * (1 - Math.exp(-Math.max(0, seconds - CLOUD_FROM_S) / 28));

export const GRID = [56, 128, 32];
/** Points of the cloud's shadow on the ground, east and north. */
export const SHADE = [96, 144];
/**
 * Grid of a time, for a sun direction (unit vector). data: four bytes a cell, x fastest: depth inside the billows (0 at their
 * surface to 1 in the middle), sunlight and sky light that get there, thickness; dust: its part in each cell. low, high: corners; shade: the
 * sunlight left at the ground, over shadeLow to shadeHigh; null without a cloud.
 */
export function cloudGrid(seconds, sun, data = new Uint8Array(4 * GRID[0] * GRID[1] * GRID[2])) {
  const list = billowsAt(seconds), [nx, ny, nz] = GRID;
  if (!list.length) return null;
  const low = [Infinity, Infinity, 0], high = [-Infinity, -Infinity, 0];
  for (const [x, y, z, r] of list) {
    low[0] = Math.min(low[0], x - r); high[0] = Math.max(high[0], x + r);
    low[1] = Math.min(low[1], y - r); high[1] = Math.max(high[1], y + r); high[2] = Math.max(high[2], z + r);
  }
  const cell = GRID.map((n, i) => { const c = (high[i] - low[i]) / (n - 4); low[i] -= i < 2 ? 2 * c : 0; high[i] = low[i] + n * c; return c; });
  const depth = new Float32Array(nx * ny * nz), thick = new Float32Array(depth.length), dust = new Uint8Array(depth.length);
  for (const [x, y, z, r, t, d] of list) {
    const range = [x, y, z].map((c, i) => [Math.max(0, Math.ceil((c - r - low[i]) / cell[i] - 0.5)), Math.min(GRID[i] - 1, Math.floor((c + r - low[i]) / cell[i] - 0.5))]);
    for (let k = range[2][0]; k <= range[2][1]; k++) {
      const dz = (low[2] + (k + 0.5) * cell[2] - z) / r;
      for (let j = range[1][0]; j <= range[1][1]; j++) {
        const dy = (low[1] + (j + 0.5) * cell[1] - y) / r, q = dz * dz + dy * dy;
        if (q >= 1) continue;
        for (let i = range[0][0], at = nx * (ny * k + j) + i; i <= range[0][1]; i++, at++) {
          const dx = (low[0] + (i + 0.5) * cell[0] - x) / r, s = q + dx * dx;
          if (s >= 1) continue;
          const inside = 1 - Math.sqrt(s);
          // The dust of the billow that lies deepest here.
          if (inside > depth[at]) dust[at] = 255 * d;
          // Billows that overlap stay lumps instead of melting into one.
          depth[at] = Math.max(depth[at], inside) + 0.12 * Math.min(depth[at], inside);
          thick[at] = Math.max(thick[at], t * Math.min(1, 4 * inside));
        }
      }
    }
  }
  const dim = (at, length) => Math.exp(-0.055 * thick[at] * Math.min(1, 3 * depth[at]) * length);
  // Sunlight, slice by slice away from the Sun along the axis that it follows most (in cells).
  const beam = new Float32Array(depth.length).fill(1), steps = [1, nx, nx * ny];
  const s = sun.map((v, i) => v / cell[i]), a = Math.abs(s[0]) > Math.abs(s[1]) ? (Math.abs(s[0]) > Math.abs(s[2]) ? 0 : 2) : Math.abs(s[1]) > Math.abs(s[2]) ? 1 : 2;
  const [b, c] = [0, 1, 2].filter((i) => i !== a), toward = Math.sign(s[a]) || 1, sb = s[b] / Math.abs(s[a]), sc = s[c] / Math.abs(s[a]);
  const path = Math.hypot(cell[a], sb * cell[b], sc * cell[c]);
  for (let n = 1; n < GRID[a]; n++) {
    const slice = toward > 0 ? GRID[a] - 1 - n : n, before = (slice + toward) * steps[a];
    for (let j = 0; j < GRID[c]; j++) for (let i = 0; i < GRID[b]; i++) {
      const fb = i + sb, fc = j + sc, ib = Math.floor(fb), ic = Math.floor(fc), wb = fb - ib, wc = fc - ic;
      let light = 0;
      for (let q = 0; q < 4; q++) {
        const pb = ib + (q & 1), pc = ic + (q >> 1), w = (q & 1 ? wb : 1 - wb) * (q >> 1 ? wc : 1 - wc);
        if (w === 0) continue;
        if (pb < 0 || pc < 0 || pb >= GRID[b] || pc >= GRID[c]) { light += w; continue; }
        const from = before + pb * steps[b] + pc * steps[c];
        light += w * beam[from] * dim(from, path);
      }
      beam[slice * steps[a] + i * steps[b] + j * steps[c]] = light;
    }
  }
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    let sky = 1;
    for (let k = nz - 1; k >= 0; k--) {
      const at = i + nx * (j + ny * k);
      sky *= 0.4 + 0.6 * dim(at, cell[2]);
      data[4 * at] = 255 * Math.min(1, depth[at]);
      data[4 * at + 1] = 255 * beam[at];
      data[4 * at + 2] = 255 * sky;
      data[4 * at + 3] = 255 * thick[at];
    }
  }
  // The shadow reaches beyond the cloud, away from the Sun; it is cut at 1.5 km.
  const [sx, sy] = SHADE, shade = new Uint8Array(sx * sy), shadeLow = [low[0], low[1]], shadeHigh = [high[0], high[1]];
  if (sun[2] > 0.02) {
    for (let i = 0; i < 2; i++) {
      const far = Math.max(-1500, Math.min(1500, -sun[i] / sun[2] * high[2]));
      if (far < 0) shadeLow[i] += far; else shadeHigh[i] += far;
    }
    const step = 0.8 / Math.max(...s.map(Math.abs)), length = step, way = s.map((v) => v * step);
    for (let j = 0, at = 0; j < sy; j++) for (let i = 0; i < sx; i++, at++) {
      let x = (shadeLow[0] + (i + 0.5) * (shadeHigh[0] - shadeLow[0]) / sx - low[0]) / cell[0];
      let y = (shadeLow[1] + (j + 0.5) * (shadeHigh[1] - shadeLow[1]) / sy - low[1]) / cell[1], z = 0.3, light = 1;
      // Straight to where the ray enters the grid.
      let skip = 0;
      if (x < 0) skip = way[0] > 0 ? -x / way[0] : 1e9; else if (x >= nx) skip = way[0] < 0 ? (nx - 0.01 - x) / way[0] : 1e9;
      if (y < 0) skip = Math.max(skip, way[1] > 0 ? -y / way[1] : 1e9); else if (y >= ny) skip = Math.max(skip, way[1] < 0 ? (ny - 0.01 - y) / way[1] : 1e9);
      x += skip * way[0]; y += skip * way[1]; z += skip * way[2];
      while (z < nz && x >= 0 && x < nx && y >= 0 && y < ny && light > 0.02) {
        light *= dim(Math.floor(x) + nx * (Math.floor(y) + ny * Math.floor(z)), length);
        x += way[0]; y += way[1]; z += way[2];
      }
      shade[at] = 255 * light;
    }
  } else shade.fill(255);
  return { low, high, data, dust, shade, shadeLow, shadeHigh };
}
