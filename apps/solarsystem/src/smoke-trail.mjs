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
