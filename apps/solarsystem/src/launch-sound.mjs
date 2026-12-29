/**
 * What an observer hears of the Artemis II launch (docs/launch-pad.md, "Sound"): when each sound left the rocket, from where it
 * comes, how loud and how high it arrives. Pure functions, no three.js. Meters east, north and up of the pad's origin; seconds
 * from the liftoff.
 */
import { LAUNCHER_AT, ROCKET } from './launch-pad.mjs';

/** Loudest level at a distance, measured at Artemis I (Gee et al. 2023, JASA Express Letters 3, 023601): dB, km. */
export const MEASURED = { level: 136.1, km: 1.48 };
/** What the air takes besides the spreading, dB per km²: with it 116.6 dB at 12.1 km and 80.5 dB at 49.5 km come out, as measured. */
const LOSS = 0.0102;
/** Loudest direction, from the exhaust, and half the width of the lobe at -3 dB, degrees (the same measurements). */
const LOBE = { at: 65, half: 20, least: -12 };
const CORE_ON = -6.36, CORE_FULL = -1, CORE_OFF = 481, BOOSTERS_OFF = 127.5, CORE_SHARE = 0.19;
const EARTH = 6371000;
/** Loudness: this level plays at full scale, and each decibel above or below it as 0.6 dB, since no loudspeaker spans the real range. */
export const FULL_LEVEL = 145, SQUEEZE = 0.6;
/** Levels at which a sound disappears and is fully there, dB. */
const FAINT = [30, 45];
const PAST_HEAD = 0.00065;      // seconds that sound takes past a head

// US Standard Atmosphere 1976: height in km, density in kg/m³, temperature in K.
const AIR = [[0, 1.225, 288], [5, 0.7364, 256], [10, 0.4135, 223], [15, 0.1948, 217], [20, 0.08891, 217], [30, 0.01841, 227], [40, 3.996e-3, 250], [50, 1.027e-3, 271],
  [60, 3.097e-4, 247], [70, 8.283e-5, 220], [80, 1.846e-5, 199], [90, 3.416e-6, 187], [100, 5.6e-7, 195]];
const ramp = (x, a, b) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Air at a height, m: its density as a part of that at the sea, 0 from 100 km up, and the speed of sound, m/s. */
export function airAt(height) {
  const km = Math.max(0, height / 1000);
  if (km >= 100) return { density: 0, speed: 280 };
  let i = 1;
  while (AIR[i][0] < km) i++;
  const [h0, d0, t0] = AIR[i - 1], [h1, d1, t1] = AIR[i], u = (km - h0) / (h1 - h0);
  return { density: d0 * Math.pow(d1 / d0, u) / AIR[0][1] * (1 - ramp(km, 85, 100)), speed: Math.sqrt(1.4 * 287.05 * (t0 + (t1 - t0) * u)) };
}
/** Height over the round Earth of a place in the pad's axes, m. */
export const heightOf = ([x, y, z]) => Math.hypot(x, y, z + EARTH) - EARTH;

/** Acoustic power of the engines at a time, as a part of the whole at the liftoff: by their thrust. */
export function powerAt(t) {
  const core = ramp(t, CORE_ON, CORE_FULL) * (t < CORE_OFF ? 1 : 0), boosters = t < 0 ? 0 : ramp(t, -0.05, 0.25) * (1 - ramp(t, BOOSTERS_OFF - 4, BOOSTERS_OFF));
  return CORE_SHARE * core + (1 - CORE_SHARE) * boosters;
}

/**
 * place: the rocket's way from its stand, m, at a time (src/ascent-path.mjs). Returns hear(t, observer, riding): the sound that
 * reaches a place at t. riding: the observer flies along with the rocket. Result, or null in silence:
 * left: when it left the rocket; from: unit vector to where the rocket was then; km; level: dB; gain: 0 to 1; rate: how fast it plays.
 */
export function createHearing(place) {
  const nozzles = (t) => { const p = place(t); return [p[0] + LAUNCHER_AT[0], p[1] + LAUNCHER_AT[1], p[2] + LAUNCHER_AT[2] + ROCKET.foot]; };
  const between = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

  /** The latest sound that has arrived: going back in time until the sound had long enough to come. */
  function departure(t, observer, back = 900) {
    const high = heightOf(observer);
    const early = (left) => {
      const p = nozzles(left), low = heightOf(p), speed = (airAt(high).speed + airAt(low).speed + airAt((high + low) / 2).speed) / 3;
      return speed * (t - left) - between(p, observer);
    };
    let ago = 0, step = 0.05;
    while (early(t - ago) < 0) {
      if (ago > back) return null;
      ago += step;
      step = 0.05 + 0.02 * ago;
    }
    let far = ago, near = Math.max(0, ago - step);
    for (let i = 0; i < 24; i++) { const middle = (near + far) / 2; if (early(t - middle) < 0) near = middle; else far = middle; }
    return t - far;
  }

  return function hear(t, observer, riding = false) {
    const here = airAt(heightOf(observer));
    if (here.density === 0) return null;
    const left = departure(t, observer);
    if (left === null) return null;
    const p = nozzles(left), there = airAt(heightOf(p)), power = powerAt(left), m = Math.max(40, between(p, observer)), km = m / 1000;
    if (power <= 0 || there.density === 0) return null;
    const from = p.map((v, i) => (v - observer[i]) / Math.max(1, between(p, observer)));
    // The exhaust goes against the way of flight; on the pad the trench turns it aside and all directions are alike.
    const a = nozzles(left - 0.2), b = nozzles(left + 0.2), way = Math.max(1e-6, between(a, b)), clear = ramp(p[2] - nozzles(0)[2], 50, 300);
    const angle = Math.acos(Math.min(1, Math.max(-1, b.reduce((sum, v, i) => sum + (v - a[i]) / way * from[i], 0)))) * 180 / Math.PI;
    const lobe = clear * Math.max(LOBE.least, -3 * ((angle - LOBE.at) / LOBE.half) ** 2);
    const level = MEASURED.level - 20 * Math.log10(km / MEASURED.km) - LOSS * km * km + lobe + 10 * Math.log10(power * there.density * here.density);
    if (level <= FAINT[0]) return null;
    const before = 0.2, moved = riding ? nozzles(t).map((v, i) => observer[i] - v + nozzles(t - before)[i]) : observer, earlier = departure(t - before, moved);
    return {
      left, from, km, level,
      gain: Math.min(1, Math.pow(10, SQUEEZE * (level - FULL_LEVEL) / 20)) * ramp(level, FAINT[0], FAINT[1]),
      rate: earlier === null ? 1 : Math.min(1.5, Math.max(0.4, (left - earlier) / before))
    };
  };
}

/** Which recording: 0, the microphones at the pad, to 1, the one at the beach, by distance. */
export const farPart = (km) => ramp(Math.log2(Math.max(km, 0.01)), 1, 3);
/** The beach's recording was made while the rocket flew away, so its pitch is already lower by about this factor (estimated from the replay). */
export const BEACH_RATE = 0.8;
/** High tones that the air still lets through beyond the recordings' own distance, Hz. */
export const highestTone = (km) => km < 8 ? 18000 : Math.max(60, 18000 * Math.pow(8 / km, 2));
/** Two ears: part of the sound and delay in s of each. right: unit vector to the observer's right side. */
export function ears(from, right) {
  const side = from[0] * right[0] + from[1] * right[1] + from[2] * right[2], angle = (0.85 * side + 1) * Math.PI / 4;
  return { left: Math.cos(angle), right: Math.sin(angle), leftDelay: Math.max(0, side) * PAST_HEAD, rightDelay: Math.max(0, -side) * PAST_HEAD };
}
