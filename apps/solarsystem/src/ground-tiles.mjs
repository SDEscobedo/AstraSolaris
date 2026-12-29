// Ground tiles (issue #241, docs/ground-tiles.md): which tiles are drawn, with what detail, and the camera's
// descent to Launch Complex 39B. Plain numbers only, in km from Earth's center in Earth's own frame (y to the
// north pole, x to longitude 0), as 64-bit numbers. The graphics card is in src/ground-layer.js.
//
// A tile of level n is replaced by four tiles of level n + 1, twice as sharp, where the camera is nearer than
// range(n + 1). Toward that distance each tile turns gradually into the one it replaced, in height and in color,
// so at the distance where tiles change both show the same (Strugar 2010, "Continuous Distance-Dependent Level of
// Detail for Rendering Heightmaps", Journal of Graphics, GPU, and Game Tools 14(4)).

import { MEAN_RADII } from './body-radii.mjs';
import { LARGEST_CURVE_KM, kmPerDegree, placeAt, placeOver, toRound } from './earth-shape.mjs';
import { describeLaunchPad } from './launch-pad.mjs';

/**
 * Launch Complex 39B, Kennedy Space Center: the place, and the height of the pad above sea level (3DEP lidar;
 * docs/ground-tiles.md).
 */
export const PAD = { name: 'LC-39B', lat: 28.62722222, lon: -80.62083333, highKm: 0.0155 };
/** The point the camera looks at: 55 m above the pad, near the middle of the launcher and of the lightning towers. */
export const AIM_KM = PAD.highKm + 0.055;
/** The mean radius, which gives the scale of the scene. The surface itself is in src/earth-shape.mjs. */
export const GROUND_RADIUS_KM = MEAN_RADII.Earth.km;
const RAD = Math.PI / 180;
const KM_PER_DEG = RAD * GROUND_RADIUS_KM;
/** Largest size on the screen, in pixels, of a pixel of a tile's picture, when the computer keeps up. */
export const PIXELS = 1.5;
/** Part of its range where a tile is fully itself; from there it turns into the coarser one. */
export const MORPH_START = 0.7;
/** Least range of a level, in widths of its tiles: the far corner of a tile is then never where the coarser one of the coarser one changes. */
export const LEAST_RANGE = 1.6;
/** Groups of four tiles kept on the graphics card: as many as it has layers for, of these. */
export const GROUPS = [128, 64];
/** Seconds a tile takes to appear when it arrives late. */
export const FADE_SECONDS = 0.5;

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a) => { const l = Math.sqrt(dot(a, a)); return a.map((x) => x / l); };

/** Unit vectors at a place: up (the vertical), east and north. */
export function frameAt(lat, lon) {
  const a = Math.cos(lat * RAD), b = Math.sin(lat * RAD), c = Math.cos(lon * RAD), d = Math.sin(lon * RAD);
  return { up: [a * c, b, -a * d], east: [-d, 0, -c], north: [-b * c, a, b * d] };
}

/** Width of a tile, in degrees. */
export const tileDegrees = (manifest, level) => manifest.span / 2 ** (level + 1);

/** Size on the ground of a pixel of a level's pictures, km. */
export const texelKm = (manifest, level) => tileDegrees(manifest, level) * KM_PER_DEG / manifest.size;

/** Distance (km) up to which a level is used. pixelAngle: radians per pixel of the screen; detail: 1, or less when frames are slow. */
export const levelRange = (manifest, level, pixelAngle, detail = 1) => texelKm(manifest, level) * Math.max(2 * detail / (PIXELS * pixelAngle), LEAST_RANGE * manifest.size);

/** The tree of groups: each is four tiles, and each tile may have the group that replaces it. */
export function groundTree(manifest) {
  const groups = new Map();
  const west = manifest.lon - manifest.span / 2, north = manifest.lat + manifest.span / 2;
  manifest.groups.forEach(([level, gx, gy, bytes, high]) => {
    const deg = tileDegrees(manifest, level), group = { level, x: gx, y: gy, bytes, file: `${level}-${gx}-${gy}.bin`, tiles: [], parent: null, slot: -1, state: 'none', fade: 0, used: -1, children: 0 };
    for (let q = 0; q < 4; q++) {
      const x = 2 * gx + q % 2, y = 2 * gy + (q >> 1);
      const lon = west + (x + 0.5) * deg, lat = north - (y + 0.5) * deg, f = frameAt(lat, lon);
      const halfN = deg / 2 * RAD * LARGEST_CURVE_KM, halfE = halfN * Math.cos(Math.max(0, Math.abs(lat) - deg / 2) * RAD);
      const sag = 1.02 * (halfE * halfE + halfN * halfN) / (2 * GROUND_RADIUS_KM);
      const top = Math.max(0, high) / 1000, low = -sag - 0.45;     // the globe's flat facets go 0.36 km under the sphere
      group.tiles.push({ level, x, y, q, lon, lat, deg, up: f.up, east: f.east, north: f.north, center: placeOver(f.up), roundUp: unit(toRound(placeOver(f.up))),
        halfE, halfN, low, top, radius: Math.hypot(halfE, halfN, Math.max(top, -low)), group, finer: null,
        // Angle at the round Earth's center up to which its highest ground can be seen from sea level.
        reach: 1.01 * (Math.hypot(halfE, halfN) / GROUND_RADIUS_KM + Math.acos(GROUND_RADIUS_KM / (GROUND_RADIUS_KM + top))) });
    }
    groups.set(level + '/' + gx + '/' + gy, group);
  });
  const root = groups.get('0/0/0');
  groups.forEach((group) => {
    if (group === root) return;
    const above = groups.get((group.level - 1) + '/' + (group.x >> 1) + '/' + (group.y >> 1));
    group.parent = above.tiles[(group.x & 1) + 2 * (group.y & 1)];
    group.parent.finer = group;
  });
  return { root, groups: [...groups.values()], manifest };
}

/** The least distance (km) from a point to a tile: never more than the true one. */
export function tileDistance(tile, at) {
  const x = at[0] - tile.center[0], y = at[1] - tile.center[1], z = at[2] - tile.center[2];
  const e = Math.max(0, Math.abs(x * tile.east[0] + y * tile.east[1] + z * tile.east[2]) - tile.halfE);
  const n = Math.max(0, Math.abs(x * tile.north[0] + y * tile.north[1] + z * tile.north[2]) - tile.halfN);
  const u = x * tile.up[0] + y * tile.up[1] + z * tile.up[2];
  return Math.hypot(e, n, u > tile.top ? u - tile.top : u < tile.low ? tile.low - u : 0);
}

/**
 * The tiles to draw from a point. planes: [x, y, z, w] (km, inside where x p + w >= 0), or null for every side.
 * ranges: levelRange of each level. Calls draw(tile) for each tile, and need(group) for each group that should
 * be on the card, nearest to the globe first; ready(group) says if it is.
 */
export function selectTiles(tree, at, planes, ranges, ready, draw, need) {
  const round = toRound(at), far = Math.hypot(round[0], round[1], round[2]), horizon = Math.acos(Math.min(1, GROUND_RADIUS_KM / far));
  const visible = (tile) => {
    // Behind Earth's curve.
    const angle = horizon + tile.reach;
    if (angle < Math.PI && dot(tile.roundUp, round) < far * Math.cos(angle)) return false;
    if (!planes) return true;
    for (let i = 0; i < planes.length; i++) if (dot(planes[i], tile.center) + planes[i][3] < -tile.radius) return false;
    return true;
  };
  const visit = (group) => {
    for (let i = 0; i < 4; i++) {
      const tile = group.tiles[i];
      if (!visible(tile)) continue;
      const finer = tile.finer;
      if (finer && tileDistance(tile, at) < ranges[tile.level + 1]) {
        need(finer);
        if (ready(finer)) { visit(finer); continue; }
      }
      draw(tile);
    }
  };
  for (let i = 0; i < 4; i++) {
    if (tileDistance(tree.root.tiles[i], at) < ranges[0] && visible(tree.root.tiles[i])) {
      need(tree.root);
      if (ready(tree.root)) visit(tree.root);
      return;
    }
  }
}

/** How much of the coarser tile a point at this distance shows, 0 to 1; the same formula as in the shaders. */
export const morph = (distance, range) => Math.min(1, Math.max(0, (distance / range - MORPH_START) / (1 - MORPH_START)));

/**
 * Detail for the next frame, from the time between frames (a running mean, ms): less when frames are late, and
 * back slowly. Ranges follow it, so detail goes and comes by the same gradual change as when the camera moves.
 */
export function nextDetail(detail, frameMs, seconds) {
  if (frameMs > 21) return Math.max(0.4, detail * Math.exp(-0.5 * seconds));
  return frameMs < 18 ? Math.min(1, detail * Math.exp(0.15 * seconds)) : detail;
}

/** The same for the memory: less detail when more groups are wanted, now and soon on the path, than are reserved. */
export function nextFit(fit, wanted, groups, seconds) {
  if (wanted > 0.94 * groups) return Math.max(0.25, fit * Math.exp(-0.6 * seconds));
  return wanted < 0.85 * groups ? Math.min(1, fit * Math.exp(0.1 * seconds)) : fit;
}

/**
 * The descent. It looks at the pad all the way: from almost straight above, at 1500 km, to 118 m above the pad's
 * surface and 355 m south of it, outside the three lightning towers, whose tops are 165 m above the pad. The distance falls by the same part each second, except at both ends.
 */
export const DESCENT = {
  seconds: 45, fromKm: 1500, toKm: 0.36,
  fromElevation: 84, toElevation: 10
};

/** Distance from the pad (km) and its angle above the horizon there (degrees) at a time, s; the camera is to the south. */
export function descentAt(seconds, path = DESCENT) {
  const x = Math.min(1, Math.max(0, seconds / path.seconds)), RAMP = 0.2;
  // Constant speed between two smooth ramps: the integral of a smoothstep at each end.
  const ramp = (t) => t * t * t - t * t * t * t / 2, total = 1 - RAMP;
  const s = x < RAMP ? RAMP * ramp(x / RAMP) : x > 1 - RAMP ? total - RAMP * ramp((1 - x) / RAMP) : RAMP / 2 + x - RAMP;
  const part = s / total, turn = Math.min(1, Math.max(0, (part - 0.35) / 0.65)), eased = turn * turn * (3 - 2 * turn);
  return { km: path.fromKm * (path.toKm / path.fromKm) ** part, elevation: path.fromElevation + (path.toElevation - path.fromElevation) * eased, done: x >= 1 };
}

/** Place of the camera (km, Earth's frame) at that distance and angle from a point `high` km above the pad's sea level. */
export function descentPoint(at, frame, high) {
  const from = placeAt(PAD.lat, PAD.lon, high);
  const c = Math.cos(at.elevation * RAD) * at.km, s = Math.sin(at.elevation * RAD) * at.km;
  return from.map((x, k) => x + s * frame.up[k] - c * frame.north[k]);
}

/** Reads a tile file: { packed, pictures } (docs/ground-tiles.md, "Files"). */
export function readGroup(buffer) {
  const view = new DataView(buffer);
  if (buffer.byteLength < 24 || view.getUint32(0) !== 0x47524431) throw new Error('Not a ground tile');
  const sizes = [0, 1, 2, 3, 4].map((i) => view.getUint32(4 + 4 * i, true)), parts = [];
  let from = 24;
  sizes.forEach((n) => { parts.push(new Uint8Array(buffer, from, n)); from += n; });
  if (from !== buffer.byteLength) throw new Error('Wrong length of a ground tile');
  return { packed: parts[0], pictures: parts.slice(1) };
}

/**
 * Heights of the four tiles for the graphics card: for each corner of the cells, and one more around, the height
 * in km and the slopes to the east and to the north. `unpacked` is the group's packed part without gzip.
 */
export function decodeHeights(unpacked, manifest, level, gy, target) {
  const n = manifest.cells + 3, view = new DataView(unpacked.buffer, unpacked.byteOffset, unpacked.byteLength);
  const sea = (manifest.size + 2 * manifest.gutter) / 2, block = 2 * n * n + sea * sea, z = new Float32Array(n * n);
  const cell = tileDegrees(manifest, level) / manifest.cells;
  if (unpacked.byteLength !== 32 + 4 * block) throw new Error('Wrong size of a ground tile');
  for (let q = 0; q < 4; q++) {
    const low = view.getFloat32(8 * q, true), step = view.getFloat32(8 * q + 4, true);
    for (let j = 0, at = 32 + q * block; j < n; j++) for (let i = 0, sum = 0; i < n; i++, at += 2) {
      sum = (sum + view.getInt16(at, true)) << 16 >> 16;
      z[j * n + i] = (low + step * sum) / 1000;
    }
    const top = manifest.lat + manifest.span / 2 - (2 * gy + (q >> 1)) * tileDegrees(manifest, level);
    for (let j = 0; j < n; j++) for (let i = 0, [east, north] = kmPerDegree(top - (j - 1) * cell); i < n; i++) {
      const w = Math.max(0, i - 1), e = Math.min(n - 1, i + 1), u = Math.max(0, j - 1), d = Math.min(n - 1, j + 1), at = 4 * ((q * n + j) * n + i);
      target[at] = z[j * n + i];
      target[at + 1] = (z[j * n + e] - z[j * n + w]) / ((e - w) * cell * east);
      target[at + 2] = (z[u * n + i] - z[d * n + i]) / ((d - u) * cell * north);
      target[at + 3] = 0;
    }
  }
}

/** The water of tile q of the unpacked part: a picture of half the size, 0 on land to 255 on water. */
export function waterOf(unpacked, manifest, q) {
  const n = manifest.cells + 3, sea = (manifest.size + 2 * manifest.gutter) / 2, block = 2 * n * n + sea * sea;
  return unpacked.subarray(32 + q * block + 2 * n * n, 32 + (q + 1) * block);
}

/** The ground under a place, km above sea level, from decoded heights of a group (nearest corner). */
export function heightIn(heights, manifest, group, lat, lon) {
  const deg = tileDegrees(manifest, group.level), n = manifest.cells + 3;
  const x = (lon - manifest.lon + manifest.span / 2) / deg - 2 * group.x, y = (manifest.lat + manifest.span / 2 - lat) / deg - 2 * group.y;
  const tx = Math.min(1, Math.max(0, Math.floor(x))), ty = Math.min(1, Math.max(0, Math.floor(y)));
  const i = Math.round((x - tx) * manifest.cells) + 1, j = Math.round((y - ty) * manifest.cells) + 1;
  return heights[4 * (((tx + 2 * ty) * n + Math.min(n - 1, Math.max(0, j))) * n + Math.min(n - 1, Math.max(0, i)))];
}

/** Text of the scientific panel. */
export function describeGround(ms, rocketMissing = false) {
  return 'Launch Complex 39B, Kennedy Space Center (' + PAD.lat.toFixed(4) + ' N, ' + (-PAD.lon).toFixed(4) + ' W): bare ground measured by lidar in 2018 to 2020 (USGS 3DEP), aerial photographs of ' +
    '2025, and of 2023 and 2022 under the towers (USDA NAIP), and a satellite image of 2026-02-06 (modified Copernicus Sentinel data). Trees and buildings farther away are flat; the ground looks the same at every date. ' + describeLaunchPad(ms, rocketMissing);
}
