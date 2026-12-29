// The structures of Launch Complex 39B (issue #241, docs/launch-pad.md): their measured places and sizes, their shapes
// as triangles, and when mobile launcher 1 was at the pad. Plain numbers only, in meters: x to the east and y to the
// north of the coordinates of PAD (src/ground-tiles.mjs), z above sea level (NAVD 88). Drawn by src/pad-layer.js.
//
// Places and heights come from the lidar point cloud of 2019-02-07 (USGS 3DEP, 14 points per square meter; the launcher
// was not there) unless a comment says otherwise. "Estimated" marks what no source gives.

/** Surface of the pad: median of the lidar's ground points beside the flame trench. */
export const DECK = 15.6;

/** Colors: part of the sunlight given back, estimated from NASA's and NAIP's photographs. */
const WHITE = [0.62, 0.62, 0.60], STEEL = [0.36, 0.37, 0.37], CONCRETE = [0.42, 0.39, 0.34], ROOF = [0.50, 0.49, 0.46], WALL = [0.42, 0.41, 0.38], PIPE = [0.55, 0.55, 0.53], DARK = [0.10, 0.10, 0.10];

/** Lightning towers: legs at the ground and at the top of the steel (z = STEEL_TOP), then a fiberglass mast up to MAST_TOP. */
export const MAST_TOP = 181.0, STEEL_TOP = 151;
export const LIGHTNING_TOWERS = [
  { name: 'southwest', ground: 1.9, base: [[-91.0, -119.0], [-113.6, -109.0], [-112.0, -135.0]], top: [[-101.6, -119.6], [-106.9, -117.2], [-106.2, -123.6]], tip: [-105.2, -120.4] },
  { name: 'east', ground: 1.7, base: [[138.6, 33.8], [117.0, 49.2], [113.0, 24.8]], top: [[125.6, 34.6], [120.4, 38.6], [120.5, 32.8]], tip: [122.4, 35.6] },
  { name: 'northwest', ground: 2.0, base: [[-131.9, 67.8], [-156.6, 77.4], [-150.8, 51.7]], top: [[-142.5, 66.4], [-148.0, 68.0], [-146.6, 62.1]], tip: [-145.7, 65.2] }
];
/** Heights of their platforms: where the lidar has many more points. */
const PLATFORMS = [37, 77, 117, 143, STEEL_TOP];

export const WATER_TOWER = { ground: 1.9, center: [99.1, 114.3], top: 85.1, tankLow: 68, tankHigh: 82.5, tankRadius: 6.3,
  base: [[111.4, 114.4], [102.9, 101.8], [88.5, 106.7], [88.6, 121.6], [102.8, 126.0]], shoulder: [[106.8, 114.4], [101.6, 107.0], [92.9, 109.7], [93.1, 118.7], [101.6, 121.8]] };

/** Spheres: center and radius fitted to the lidar's points within centimeters; the new one, built later, from its published size. */
export const SPHERES = [
  { name: 'Liquid oxygen', center: [-399.6, 244.7, 13.23], radius: 10.51, ground: 2.1, legs: 12 },
  { name: 'Liquid hydrogen, old', center: [371.4, 229.2, 13.30], radius: 10.71, ground: 1.9, legs: 12 },
  // 25.3 m across, 28.0 m high, 15 legs (https://www.energy.gov/sites/default/files/2021-10/new-lh2-sphere.pdf); place from the
  // NAIP photograph of 2025-07-30, within about 2 m; height of its center above the ground estimated.
  { name: 'Liquid hydrogen, new', center: [233.0, 316.5, 16.2], radius: 12.65, ground: 2.0, legs: 15 }
];

/** The flame trench: sides, ends and floor; and the profile of the deflector across it, from south to north. */
export const TRENCH = { west: -10.5, east: 7.0, south: -83, north: 53, floor: 2.9 };
export const DEFLECTOR = [[-13.6, 2.9], [-13.0, 15.0], [-12.0, 15.6], [-10, 12.4], [-8, 9.9], [-6, 6.7], [-4, 4.9], [-2, 4.0], [2, 2.9]];

/** Buildings and tanks as boxes: center, width, depth, turn (degrees counterclockwise), ground and roof. */
export const BOXES = [
  [-36, -385.5, 6, 9, 0, 2.8, 6.6], [103.5, -354.5, 5, 5, 0, 2.6, 5.5], [66.5, -342.5, 5, 13, 0, 3, 5.9], [80.5, -341, 13, 13, 0, 2.8, 5.4],
  [-208.1, -308.2, 4.6, 9.5, 63, 2.1, 4.7], [-219, -109.5, 4, 7, 0, 1.9, 5.3], [-377.3, -96.8, 11, 18, 71, 1.9, 5.8],
  [-240, -97.5, 5, 5, 0, 1.9, 4.5], [-167.2, -63.1, 9.9, 12.2, 27, 2.1, 4.5], [-115.5, -52.5, 7, 9, 0, 3.2, 8.0], [-207.5, -49.5, 5, 5, 0, 2.3, 5.8],
  [-96, -44.5, 9, 7.5, 27, 3.1, 7.2], [-82.3, -14, 7.5, 38.1, 0, 3.2, 10.2], [68.1, 20.3, 9, 8, 27, 3, 6.6], [83, 30.5, 8, 13, 0, 2.9, 7.0],
  [-113.5, 30, 13, 8, 0, 3.1, 10.6], [-79.5, 27, 5, 4, 0, 3.1, 8.1], [101.2, 73.5, 14, 6, 34, 2.2, 6.7], [122, 91.6, 20, 7.5, 43, 2, 6.9],
  [69, 119.5, 4, 9, 0, 2.8, 6.3], [-424, 150, 8, 4, 0, 1.7, 4.8], [405, 158.5, 14.4, 7.8, 27, 1.9, 4.8], [385.2, 176.1, 11.7, 7.8, 26, 1.8, 5.7],
  [403.5, 177.5, 5, 5, 0, 1.8, 5.2], [273, 224, 3.8, 8.1, 45, 1.5, 3.9], [96, 257.5, 4, 7, 0, 1.5, 4.3], [-33, 275, 7, 7, 0, 2.2, 6.3],
  // Between the trench and the west side of the pad.
  [-39.5, 22, 13, 10, 0, DECK, 20.2], [-27, 21, 6, 9, 0, DECK, 28.7], [-30.3, 0, 3.6, 6, 0, DECK, 19.1], [-27.2, 3.5, 3.4, 3, 0, DECK, 19],
  [-65, -30, 5.5, 5, 0, DECK, 22.0], [-65, -24, 5.5, 5, 0, DECK, 19.6], [-64.5, 30.5, 5, 8, 0, 14.5, 19.3]
];

/** Open steel: corner, corner, bottom and top. Their inside is not known: floors every 5 m or so are estimated. */
export const FRAMES = [
  [-34, 5, -25, 14, DECK, 29], [-32.2, 4, -28.4, 9.6, DECK, 36.8], [-23.6, -6.2, -19, 9.2, DECK, 21.4], [-29, -15, -23.8, -4, DECK, 22.6],
  [-32.5, 25.5, -20.5, 31.3, DECK, 28.2], [16.8, 24.4, 26.8, 32.4, DECK, 28.0], [20, 8.4, 25, 14, DECK, 30.5], [15, 2.8, 19.2, 9.2, DECK, 21.9], [20.2, 16, 23.2, 20.6, DECK, 23.6]
];
/** The bridge of pipes over the trench: along x, between two sides and two heights. */
export const BRIDGE = { from: -20.5, to: 17, south: 27.3, north: 29.8, low: 24.5, high: 28.4 };
/** Pedestals: 22 feet high, as the six that carry the launcher; the lidar found their tops at z = 22.3. */
export const PEDESTALS = [[17, -21.5], [-22, -22.5], [17, -7.6]];
/** The two pipes from the water tower to the trench: center lines and radius. */
export const PIPES = [
  { radius: 1.1, line: [[88, 112.2, 4.2], [47, 112.2, 4.2], [41, 110, 8.2], [22.4, 70, 8.6], [20, 64, 11]] },
  { radius: 1.1, line: [[88, 116.2, 4.2], [46, 116.2, 4.2], [38.4, 112.4, 8.2], [19.6, 71.4, 8.6], [17.4, 66, 11]] }
];
/** A slender mast northeast of the pad (the thing itself is not identified). */
const MASTS = [[215, 147, 1.9, 32]];

/**
 * Where the axis of the rocket stands, within about 0.5 m. y: from the pedestals and the photograph of 2019-11-30 (NAIP). x: in
 * NASA's photograph KSC-20220318-PH-KLS03_0091, taken from the middle of the trench, the axis is over the middle of the trench
 * (lidar: x = -1.6), within 0.3 m; the pedestals' tops in the lidar gave -2.4.
 */
export const LAUNCHER_AT = [-1.7, -6.8, DECK];

/**
 * The lightning protection's wires. NASA gives a "catenary wire system" between the three masts and nine conductors down
 * to the ground (https://ntrs.nasa.gov/api/citations/20120004207/downloads/20120004207.pdf). Sag, width and the points on the
 * ground are estimated.
 */
export const WIRES = { sag: 8, reach: 75, width: 0.025 };

// --------------------------------------------------------------------------------------------------- shapes
/** Collects triangles: position, normal and color of each corner. */
export function shape() {
  const position = [], normal = [], color = [];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const add = (a, b, s) => [a[0] + s * b[0], a[1] + s * b[1], a[2] + s * b[2]];
  const triangle = (a, b, c, tint, normals) => {
    const n = normals ? null : unit(cross(sub(b, a), sub(c, a)));
    [a, b, c].forEach((p, i) => { position.push(p[0], p[1], p[2]); const q = n || normals[i]; normal.push(q[0], q[1], q[2]); color.push(tint[0], tint[1], tint[2]); });
  };
  const quad = (a, b, c, d, tint, normals) => {
    triangle(a, b, c, tint, normals && [normals[0], normals[1], normals[2]]);
    triangle(a, c, d, tint, normals && [normals[0], normals[2], normals[3]]);
  };
  /** Two rings of points, the first one lower, counterclockwise from above. */
  const sides = (low, high, tint) => { for (let i = 0; i < low.length; i++) { const j = (i + 1) % low.length; quad(low[i], low[j], high[j], high[i], tint); } };
  const lid = (ring, tint) => { for (let i = 2; i < ring.length; i++) triangle(ring[0], ring[i - 1], ring[i], tint); };
  const prism = (plan, low, high, tint, roof) => {
    const a = plan.map((p) => [p[0], p[1], low]), b = plan.map((p) => [p[0], p[1], high]);
    sides(a, b, tint);
    lid(b, roof || tint);
    lid(a.slice().reverse(), tint);
  };
  const box = (x0, y0, x1, y1, low, high, tint, roof) => prism([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], low, high, tint, roof);
  /** A square bar between two points. */
  const bar = (a, b, width, tint) => {
    const way = unit(sub(b, a)), side = unit(cross(way, Math.abs(way[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1])), other = cross(way, side), h = width / 2;
    const ring = (p) => [[-h, -h], [h, -h], [h, h], [-h, h]].map((q) => add(add(p, side, q[0]), other, q[1]));
    const p = ring(a), q = ring(b);
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; quad(p[i], p[j], q[j], q[i], tint); }
  };
  /** A round body along a line: radius at each end. */
  const tube = (a, b, r0, r1, tint, parts = 12) => {
    const way = unit(sub(b, a)), side = unit(cross(way, Math.abs(way[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1])), other = cross(way, side);
    const at = (i) => { const t = 2 * Math.PI * i / parts, c = Math.cos(t), s = Math.sin(t); return [side[0] * c + other[0] * s, side[1] * c + other[1] * s, side[2] * c + other[2] * s]; };
    for (let i = 0; i < parts; i++) { const u = at(i), v = at(i + 1); quad(add(a, u, r0), add(a, v, r0), add(b, v, r1), add(b, u, r1), tint, [u, v, v, u]); }
  };
  /** A surface turned about a vertical axis: [radius, z] from the bottom to the top. */
  const turned = (x, y, line, tint, parts = 24) => {
    const slope = line.map((p, i) => { const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)]; const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[1] - a[1]) / l, (a[0] - b[0]) / l]; });
    for (let k = 1; k < line.length; k++) for (let i = 0; i < parts; i++) {
      const at = (j, m) => { const t = 2 * Math.PI * j / parts, c = Math.cos(t), s = Math.sin(t); return { p: [x + line[m][0] * c, y + line[m][0] * s, line[m][1]], n: [slope[m][0] * c, slope[m][0] * s, slope[m][1]] }; };
      const a = at(i, k - 1), b = at(i + 1, k - 1), c = at(i + 1, k), d = at(i, k);
      quad(a.p, b.p, c.p, d.p, tint, [a.n, b.n, c.n, d.n]);
    }
  };
  return { quad, triangle, prism, box, bar, tube, turned, done: () => ({ position: new Float32Array(position), normal: new Float32Array(normal), color: new Float32Array(color) }) };
}

const between = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

function lightningTower(s, tower) {
  const leg = (i, z) => { const t = (z - tower.ground) / (STEEL_TOP - tower.ground), p = between(tower.base[i], tower.top[i], t); return [p[0], p[1], z]; };
  // The lattice: one storey is about as high as half the tower is wide, as in NASA's photographs.
  const levels = [tower.ground];
  PLATFORMS.forEach((end) => {
    const from = levels[levels.length - 1], wide = 0.5 * (tower.ground + STEEL_TOP - from) / STEEL_TOP * 18 + 4, n = Math.max(1, Math.round((end - from) / wide));
    for (let i = 1; i <= n; i++) levels.push(from + (end - from) * i / n);
  });
  for (let k = 1; k < levels.length; k++) {
    const low = levels[k - 1], high = levels[k], thin = 1 - 0.5 * low / STEEL_TOP;
    for (let i = 0; i < 3; i++) {
      const j = (i + 1) % 3, a = leg(i, low), b = leg(j, low), c = leg(i, high), d = leg(j, high), middle = between(c, d, 0.5);
      s.bar(a, c, 0.75 * thin, WHITE);
      s.bar(c, d, 0.4 * thin, WHITE);
      s.bar(a, middle, 0.35 * thin, WHITE);
      s.bar(b, middle, 0.35 * thin, WHITE);
    }
  }
  PLATFORMS.forEach((z) => {
    const c = between(between(leg(0, z), leg(1, z), 0.5), leg(2, z), 1 / 3), ring = [0, 1, 2].map((i) => { const p = leg(i, z); return [p[0] + (p[0] - c[0]) * 0.12, p[1] + (p[1] - c[1]) * 0.12]; });
    const order = (ring[1][0] - ring[0][0]) * (ring[2][1] - ring[0][1]) - (ring[1][1] - ring[0][1]) * (ring[2][0] - ring[0][0]) > 0 ? ring : ring.slice().reverse();
    s.prism(order, z - 0.25, z + 0.25, STEEL);
  });
  // The ladder's shaft in the middle.
  const middle = (z) => between(between(leg(0, z), leg(1, z), 0.5), leg(2, z), 1 / 3);
  s.bar(middle(tower.ground), middle(STEEL_TOP), 0.8, STEEL);
  // The mast: 2.2 m wide from the lidar.
  s.tube(middle(STEEL_TOP), [tower.tip[0], tower.tip[1], MAST_TOP], 1.25, 1.0, [0.72, 0.72, 0.71], 14);
}

function waterTower(s) {
  const w = WATER_TOWER, leg = (i, z) => { const t = (z - w.ground) / (w.tankLow + 4 - w.ground), p = between(w.base[i], w.shoulder[i], t); return [p[0], p[1], z]; }, levels = [w.ground, 15.5, 31, 46, 61, w.tankLow + 4];
  for (let k = 1; k < levels.length; k++) for (let i = 0; i < 5; i++) {
    const j = (i + 1) % 5;
    s.tube(leg(i, levels[k - 1]), leg(i, levels[k]), 0.45, 0.45, WHITE, 8);
    if (k < levels.length - 1) s.bar(leg(i, levels[k]), leg(j, levels[k]), 0.35, WHITE);
    if (k < levels.length - 1) { s.bar(leg(i, levels[k - 1]), leg(j, levels[k]), 0.12, WHITE); s.bar(leg(j, levels[k - 1]), leg(i, levels[k]), 0.12, WHITE); }
  }
  const [x, y] = w.center, r = w.tankRadius;
  s.tube([x, y, w.ground], [x, y, w.tankLow + 1], 1.4, 1.4, WHITE, 16);      // width estimated
  s.turned(x, y, [[1.4, w.tankLow], [4.2, w.tankLow + 1.2], [r - 0.4, w.tankLow + 3.6], [r, w.tankLow + 6], [r, w.tankHigh - 4.5], [r - 0.7, w.tankHigh - 2.2], [r - 2.4, w.tankHigh - 0.6], [1.2, w.tankHigh], [1.2, w.top], [0.01, w.top]], WHITE, 28);
}

function sphere(s, ball) {
  const line = [], [x, y, z] = ball.center, r = ball.radius;
  for (let i = 0; i <= 16; i++) { const t = Math.PI * (i / 16 - 0.5); line.push([Math.max(0.01, r * Math.cos(t)), z + r * Math.sin(t)]); }
  s.turned(x, y, line, [0.74, 0.74, 0.72], 32);
  const at = (i, h) => { const t = 2 * Math.PI * i / ball.legs; return [x + (r + 0.2) * Math.cos(t), y + (r + 0.2) * Math.sin(t), h]; };
  for (let i = 0; i < ball.legs; i++) { s.tube(at(i, ball.ground), at(i, z), 0.45, 0.45, WHITE, 8); s.bar(at(i, ball.ground + 0.5), at(i + 1, z - 3), 0.12, WHITE); s.bar(at(i + 1, ball.ground + 0.5), at(i, z - 3), 0.12, WHITE); }
}

function frame(s, [x0, y0, x1, y1, low, high]) {
  const storeys = Math.max(1, Math.round((high - low) / 5)), corners = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  corners.forEach((p) => s.bar([p[0], p[1], low], [p[0], p[1], high], 0.45, STEEL));
  for (let k = 1; k <= storeys; k++) {
    const z = low + (high - low) * k / storeys, under = low + (high - low) * (k - 1) / storeys;
    s.box(x0, y0, x1, y1, z - 0.3, z, STEEL);
    corners.forEach((p, i) => { const q = corners[(i + 1) % 4], turn = (i + k) % 2; s.bar([...(turn ? p : q), under], [...(turn ? q : p), z], 0.25, STEEL); });
  }
}

/** Everything that stands at the pad at any date: { position, normal, color }, three corners per triangle. */
export function fixedStructures() {
  const s = shape();
  LIGHTNING_TOWERS.forEach((t) => lightningTower(s, t));
  waterTower(s);
  SPHERES.forEach((b) => sphere(s, b));
  BOXES.forEach(([x, y, w, d, turn, low, high]) => {
    const c = Math.cos(turn * Math.PI / 180), n = Math.sin(turn * Math.PI / 180);
    s.prism([[-w, -d], [w, -d], [w, d], [-w, d]].map(([a, b]) => [x + (a * c - b * n) / 2, y + (a * n + b * c) / 2]), low - 0.5, high, WALL, ROOF);
  });
  FRAMES.forEach((f) => frame(s, f));
  const b = BRIDGE, spans = 9;
  [b.south, b.north].forEach((y) => {
    s.bar([b.from, y, b.low], [b.to, y, b.low], 0.4, STEEL);
    s.bar([b.from, y, b.high], [b.to, y, b.high], 0.4, STEEL);
    for (let i = 0; i < spans; i++) { const x = (k) => b.from + (b.to - b.from) * k / spans; s.bar([x(i), y, i % 2 ? b.high : b.low], [x(i + 1), y, i % 2 ? b.low : b.high], 0.22, STEEL); }
  });
  [[27.9, 25.3], [29.1, 25.3], [28.5, 27.2]].forEach(([y, z]) => s.tube([b.from, y, z], [b.to, y, z], 0.45, 0.45, PIPE, 8));
  PEDESTALS.forEach(([x, y]) => { s.tube([x, y, DECK], [x, y, 20], 1.7, 1.0, STEEL, 12); s.tube([x, y, 20], [x, y, 22.3], 1.2, 1.2, STEEL, 12); s.box(x - 1.6, y - 1.6, x + 1.6, y + 1.6, 20.6, 20.9, STEEL); });
  PIPES.forEach((p) => { for (let i = 1; i < p.line.length; i++) s.tube(p.line[i - 1], p.line[i], p.radius, p.radius, PIPE, 12); });
  MASTS.forEach(([x, y, low, high]) => s.tube([x, y, low], [x, y, high], 0.5, 0.25, STEEL, 6));
  // The trench: its walls, straight where the ground's cells of 2.5 m make a slope; and the deflector.
  const t = TRENCH;
  s.quad([t.west, t.south, t.floor], [t.west, t.north, t.floor], [t.west, t.north, DECK], [t.west, t.south, DECK], CONCRETE);
  s.quad([t.east, t.north, t.floor], [t.east, t.south, t.floor], [t.east, t.south, DECK], [t.east, t.north, DECK], CONCRETE);
  for (let i = 1; i < DEFLECTOR.length; i++) {
    const [y0, z0] = DEFLECTOR[i - 1], [y1, z1] = DEFLECTOR[i];
    s.quad([t.west, y0, z0], [t.east, y0, z0], [t.east, y1, z1], [t.west, y1, z1], i < 2 ? DARK : [0.24, 0.23, 0.22]);
  }
  return s.done();
}

/** Bodies that only throw shadows: the raised pad beside the trench, for the shadow in it. */
export function shadowBodies() {
  const s = shape(), t = TRENCH;
  s.box(-40, -60, t.west - 0.4, t.north - 1, 2, DECK - 0.5, WALL);
  s.box(t.east + 0.4, -60, 30, t.north - 1, 2, DECK - 0.5, WALL);
  return s.done();
}

/** The wires as pairs of points. */
export function wires() {
  const out = [], tips = LIGHTNING_TOWERS.map((t) => [t.tip[0], t.tip[1], MAST_TOP]), center = between(between(tips[0], tips[1], 0.5), tips[2], 1 / 3), PARTS = 16;
  tips.forEach((a, i) => {
    const b = tips[(i + 1) % 3];
    for (let k = 0; k < PARTS; k++) [k, k + 1].forEach((n) => { const u = n / PARTS, p = between(a, b, u); out.push(p[0], p[1], p[2] - 4 * WIRES.sag * u * (1 - u)); });
    const away = Math.atan2(a[1] - center[1], a[0] - center[0]);
    [-1.05, 0, 1.05].forEach((turn) => out.push(...a, a[0] + WIRES.reach * Math.cos(away + turn), a[1] + WIRES.reach * Math.sin(away + turn), 2));
  });
  return new Float32Array(out);
}

// --------------------------------------------------------------------------------------------------- the launcher by date
const NASA = 'https://www.nasa.gov/', PICTURE = 'https://images.nasa.gov/details/';
/**
 * When mobile launcher 1 stood on the pad: from its arrival to its first motion away, UTC, with NASA's pages for both.
 * precise: false where NASA gives only the day; then it is noon at the pad.
 * rocket: the one that stood on it. liftoff: from NASA, to the minute, with its page in LIFTOFF_SOURCES; after it the launcher
 * stands alone. armAway: when the crew access arm began to swing away from the rocket, 8 minutes before the liftoff by NASA's
 * countdown, which ran through its last 10 minutes without a hold (docs/launch-pad.md); it then stays at the tower.
 */
export const LAUNCHER_VISITS = [
  { from: '2018-08-31T16:00Z', to: '2018-09-07T16:00Z', precise: false, why: 'first tests at the pad', sources: [PICTURE + 'KSC-20180831-PH_CSH01_0034', PICTURE + 'KSC-20180907-PH_CSH02_0038'] },
  { from: '2019-06-27T16:00Z', to: '2019-08-30T16:00Z', precise: false, why: 'tests', sources: [NASA + 'feature/nasa-s-mobile-launcher-on-a-roll', PICTURE + 'KSC-20190830-PH_JBS01_0007'] },
  { from: '2019-09-10T16:00Z', to: '2019-12-19T17:00Z', precise: false, why: 'tests', sources: [PICTURE + 'KSC-20190910-PH_JBS02_0007', NASA + 'image-article/mobile-launcher-back-pad-39b/'] },
  { from: '2020-10-20T14:35Z', to: '2020-10-30T16:00Z', precise: false, why: 'tests for Artemis I', sources: [NASA + 'blogs/missions/2020/10/20/mobile-launcher-arrives-at-launch-pad-39b-for-tests-preps-for-artemis-i', PICTURE + 'KSC-20201030-PH-KLS01_0008'] },
  { from: '2022-03-18T08:15Z', to: '2022-04-25T23:54Z', precise: true, why: 'Artemis I', rocket: 'Artemis I', sources: [NASA + 'blogs/missions/2022/03/18/', NASA + 'blogs/missions/2022/04/26/'] },
  { from: '2022-06-06T14:00Z', to: '2022-07-02T08:12Z', precise: false, why: 'Artemis I', rocket: 'Artemis I', sources: [NASA + 'blogs/missions/2022/06/06/', NASA + 'blogs/missions/2022/07/02/'] },
  { from: '2022-08-17T11:30Z', to: '2022-09-27T03:21Z', precise: true, why: 'Artemis I', rocket: 'Artemis I', sources: [NASA + 'blogs/missions/2022/08/17/', NASA + 'blogs/missions/2022/09/26/'] },
  { from: '2022-11-04T12:30Z', to: '2022-12-08T11:40Z', precise: true, why: 'Artemis I', rocket: 'Artemis I', liftoff: '2022-11-16T06:47Z', sources: [NASA + 'blogs/missions/2022/11/04/', PICTURE + 'KSC-20221208-PH-ILW01_0001'] },
  { from: '2023-08-17T16:00Z', to: '2024-10-03T04:09Z', precise: false, why: 'tests for Artemis II', sources: [NASA + 'blogs/missions/2023/08/17/mobile-launcher-arrives-at-launch-pad-39b-for-artemis-ll-preps/', NASA + 'blogs/missions/2024/10/03/nasas-mobile-launcher-rolls-ahead-of-artemis-ii-preparation/'] },
  { from: '2026-01-17T23:42Z', to: '2026-02-25T14:38Z', precise: true, why: 'Artemis II', rocket: 'Artemis II', sources: [NASA + 'blogs/missions/2026/01/17/', NASA + 'blogs/missions/2026/02/25/nasa-artemis-ii-rocket-rolls-back-to-vehicle-assembly-building'] },
  { from: '2026-03-20T15:21Z', to: '2026-04-16T12:11Z', precise: true, why: 'Artemis II', rocket: 'Artemis II', liftoff: '2026-04-01T22:35:12Z', armAway: '2026-04-01T22:27:12Z', sources: [NASA + 'blogs/missions/2026/03/20/nasas-artemis-ii-rocket-arrives-at-launch-pad-39b/', NASA + 'blogs/missions/2026/04/16/nasas-mobile-launcher-rolls-ahead-of-artemis-iii-preparation/'] }
].map((v) => Object.assign(v, { fromMs: Date.parse(v.from), toMs: Date.parse(v.to), liftoffMs: v.liftoff ? Date.parse(v.liftoff) : null, armAwayMs: v.armAway ? Date.parse(v.armAway) : null }));
export const LIFTOFF_SOURCES = { 'Artemis I': NASA + 'blogs/missions/2022/11/16/artemis-i-liftoff/', 'Artemis II': NASA + 'news-release/liftoff-nasa-launches-astronauts-on-historic-artemis-moon-mission/' };
/** Until when the list was checked: later dates are not known. */
export const VISITS_KNOWN_TO = Date.parse('2026-12-26T00:00Z');

/** The visit at an instant (UTC, milliseconds), or null when the pad was empty. */
export const launcherVisit = (ms) => LAUNCHER_VISITS.find((v) => ms >= v.fromMs && ms < v.toMs) || null;

/** The rocket on the launcher at an instant, 'Artemis I' or 'Artemis II', or null. */
export function rocketAt(ms) {
  const visit = launcherVisit(ms);
  return visit && visit.rocket && (visit.liftoffMs === null || ms < visit.liftoffMs) ? visit.rocket : null;
}

/**
 * The crew access arm of NASA's launcher model, m from the rocket's axis and the pad's surface: the box that holds its triangles
 * (south of the tower's south face, or east of its east face), its hinge, and how far it swings, eastward, until it lies along the
 * tower's east side as in NASA's photographs (KSC-20180821-PH_CSH01_0005). seconds: estimated; no source gives it.
 */
export const CREW_ARM = { low: 95.3, high: 103.7, south: 14.6, east: 6.9, hinge: [8.0, 16.4], turn: 192 * Math.PI / 180, seconds: 60 };
/** Whether a triangle belongs to the arm; its three corners. */
export const inCrewArm = (corners) => corners.every(([x, y, z]) => z > CREW_ARM.low && z < CREW_ARM.high && (y < CREW_ARM.south || x > CREW_ARM.east));
/** How far the arm has swung away at an instant, radians: 0 at the rocket. Slow at both ends. */
export function crewArmTurn(ms) {
  const visit = launcherVisit(ms);
  if (!visit || visit.armAwayMs === null) return 0;
  const t = Math.min(1, Math.max(0, (ms - visit.armAwayMs) / (1000 * CREW_ARM.seconds)));
  return CREW_ARM.turn * t * t * (3 - 2 * t);
}

/** Height at which NASA's model of the rocket is put, m: the boosters' skirts, at 1.95 in the model, stand on the launcher's posts at 16.5. */
export const ROCKET = { foot: 14.55 };

/** Text of the scientific panel. missing: the rocket's model could not be loaded. */
export function describeLaunchPad(ms, missing = false) {
  const visit = launcherVisit(ms), rocket = missing ? null : rocketAt(ms), day = (t) => new Date(t).toISOString().slice(0, 10), future = ms >= VISITS_KNOWN_TO;
  const load = !visit ? '' : rocket ? ' with the ' + rocket + ' rocket' + (visit.liftoffMs === null ? ', not launched during this stay' : ', liftoff ' + visit.liftoff.replace('T', ' ').replace('Z', ' UTC'))
    : missing && rocketAt(ms) ? '; what stood on it is not shown, because its model could not be loaded'
    : visit.rocket ? ' alone: ' + visit.rocket + ' lifted off on ' + visit.liftoff.replace('T', ' ').replace('Z', ' UTC') : ' without a rocket (' + visit.why + ')';
  return (visit ? 'At this date: mobile launcher 1 is at the pad (' + day(visit.fromMs) + ' to ' + day(visit.toMs) + ')' + load + '.'
    : future ? 'At this date: the pad is shown empty; when the mobile launcher will be there is not known yet.' : 'At this date: the pad is empty, without the mobile launcher.') +
    ' Structures: places and heights from lidar of 2019-02-07 and photographs, as they are in 2025, at every date; details, colors and wires are partly estimated. Launcher' + (rocket ? ' and rocket: NASA models; the markings of the rocket are those of the model, the same for both flights, and differ from the real ones; its colors and shine are estimated, the white and the orange from photographs.' : ': NASA model.');
}
