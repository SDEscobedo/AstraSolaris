// The smoke that the boosters of an Artemis launch leave along the rocket's path (docs/launch-pad.md, "Smoke trail"):
// its place, width and thickness follow from the time since liftoff alone. Pure functions: no three.js.
// Meters east, north and up of the pad; seconds from liftoff.
import { BOOSTER, expansionAt } from './plume-light.mjs';

/** The boosters' thrust has gone shortly before they separate at T+127.5 s. */
export const TRAIL_TO_S = 124;
/** Alumina of both boosters, kg/s: two times 499 t of propellant in 126 s, 30 % of it alumina; light that a kilogram takes, m²: estimated. */
const ALUMINA_KG_S = 2 * 499000 / 126 * 0.3, TAKEN_M2_KG = 300;

/** Radius of the smoke, m, at an age, s, and a height, m: estimated from launch footage. */
export const smokeRadius = (age, height) => (8 + 22 * (1 - Math.exp(-age / 2.5)) + 0.9 * age / (1 + age / 200)) * (1 + 0.55 * (expansionAt(height) - 1));

/** Wind, m/s east and north, at a height, m: estimated, that day's is not used. It bends the trail in time. */
export const windAt = (height) => {
  const k = height / 1000, jet = 16 * Math.exp(-(((k - 11) / 6) ** 2));
  return [-2.2 + jet + 1.6 * Math.sin(k * 1.13) + 1.2 * Math.sin(k * 2.9 + 2), 1.2 + 0.4 * jet + 1.8 * Math.sin(k * 0.83 + 1) + 1.1 * Math.sin(k * 3.7)];
};

/** The nozzles' path from [seconds, east, north, up] samples: with the way along it, m. */
export function trailPath(samples) {
  let way = 0;
  return samples.map(([t, ...p], i) => {
    if (i) way += Math.hypot(...p.map((v, k) => v - samples[i - 1][k + 1]));
    return { t, p, way };
  });
}
/** Points of the shadow's outline that the ground's shader gets. */
export const SHADE_POINTS = 48;
/**
 * The trail's shadow on level ground. nodes: of trailAt, from the pad up; toSun: unit vector. Along the way that shadows
 * fall the smoke is met one height after the other, so the shadow is a line of points: { start, length, points }, each
 * point [m to the left of that way, half width, part of the light taken in the middle, height], at start + length u²
 * meters from the pad for u from 0 to 1.
 */
export function trailShade(nodes, toSun) {
  const flat = Math.hypot(toSun[0], toSun[1]);
  if (nodes.length < 2 || toSun[2] < 0.02 || flat < 1e-6) return null;
  const way = [-toSun[0] / flat, -toSun[1] / flat], cot = flat / toSun[2], line = [];
  nodes.forEach(({ p, shift, radius, taken }, i) => {
    const x = p[0] + shift[0], y = p[1] + shift[1], along = x * way[0] + y * way[1] + cot * p[2];
    if (line.length && along <= line[line.length - 1].along + 0.1) return;
    const a = nodes[Math.max(0, i - 1)], b = nodes[Math.min(nodes.length - 1, i + 1)], d = b.p.map((v, k) => v - a.p[k]), l = Math.hypot(...d) || 1;
    const across = Math.max(0.2, Math.sqrt(Math.max(0, 1 - ((d[0] * toSun[0] + d[1] * toSun[1] + d[2] * toSun[2]) / l) ** 2)));
    // The lumps leave about half of the smoke's width empty.
    line.push({ along, row: [y * way[0] - x * way[1], 0.85 * radius, 1 - Math.exp(-taken * radius / across), p[2]] });
  });
  if (line.length < 2) return null;
  const start = line[0].along, length = line[line.length - 1].along - start, points = [];
  for (let i = 0, k = 0; i < SHADE_POINTS; i++) {
    const s = start + length * (i / (SHADE_POINTS - 1)) ** 2;
    while (k < line.length - 2 && line[k + 1].along < s) k++;
    const a = line[k], b = line[k + 1], f = Math.min(1, Math.max(0, (s - a.along) / (b.along - a.along)));
    points.push(a.row.map((v, c) => v + f * (b.row[c] - v)));
  }
  return { way, start, length, points };
}

function at(path, key, value) {
  let low = 0, high = path.length - 1;
  while (high - low > 1) { const mid = (low + high) >> 1; if (path[mid][key] <= value) low = mid; else high = mid; }
  const a = path[low], b = path[high], f = Math.min(1, Math.max(0, (value - a[key]) / (b[key] - a[key] || 1)));
  return { t: a.t + f * (b.t - a.t), way: a.way + f * (b.way - a.way), p: a.p.map((v, k) => v + f * (b.p[k] - v)), speed: (b.way - a.way) / (b.t - a.t) };
}

/** Behind the nozzle, m: closer places than farther down, for the smoke changes fastest there. */
const BEHIND = [0, 25, 45, 60, 75, 90, 105, 120, 135, 150, 165, 200, 250, 320, 420, 560, 740, 980, 1300, 1700, 2200];
/**
 * The trail at a time, from the pad up, as places along it: { p, shift (by the wind, m), radius, taken (part of the light
 * taken in a meter), height, way }. down: where the nozzles point; the smoke begins along the flame, which leans from the path by the angle of attack.
 * Away from the nozzle the places stay the same, so nothing slides along the trail.
 */
export function trailAt(seconds, path, down = null) {
  if (seconds <= 0) return [];
  const nozzle = at(path, 't', seconds), head = nozzle.way, end = at(path, 't', Math.min(seconds, TRAIL_TO_S)).way, ways = [];
  for (let way = 0; way < end; way += 60 + 0.025 * way) ways.push(way);
  for (const d of BEHIND) if (head - d > 0 && head - d <= end) ways.push(head - d);
  ways.push(end);
  ways.sort((a, b) => a - b);
  const places = ways.filter((way, i) => i === 0 || way - ways[i - 1] > 0.5);
  return places.length < 2 ? [] : places.map((way) => {
    const { t, p, speed } = at(path, 'way', way), age = Math.max(0, seconds - t), height = p[2], radius = smokeRadius(age, height), wind = windAt(height);
    const behind = head - way, join = Math.min(1, Math.max(0, (behind - 120) / 380)), flame = down ? 1 - join * join * (3 - 2 * join) : 0;
    const ramp = Math.min(1, Math.max(0, (behind / BOOSTER.length - 0.3) / 0.8));
    // Thick smoke hides all behind it, so it comes in by its logarithm. The last seconds of thrust and the air that thins the smoke out.
    const left = ramp * Math.exp(-8 * (1 - ramp)) * Math.min(1, (TRAIL_TO_S - t) / 8) * Math.exp(-age / 130);
    return { p: flame > 0 ? p.map((v, k) => v + flame * (nozzle.p[k] + behind * down[k] - v)) : p, shift: wind.map((v) => v * age * age / (age + 4)), radius, height, way,
      taken: Math.max(0, TAKEN_M2_KG * ALUMINA_KG_S * left / (Math.max(20, speed) * Math.PI * radius * radius)) };
  });
}
