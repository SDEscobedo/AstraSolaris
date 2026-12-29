// Light on a thing in the air or above it, from the Sun, the sky and the Earth below (docs/launch-pad.md, "Light on the
// rocket"). Pure functions: no three.js. Unit: a white matte surface that faces the Sun above the air.
import { AIR_TOP_RADIUS_KM, EARTH_RADIUS_KM, MIE_SCA_PER_KM, RAYLEIGH_PER_KM, densities, extinction, lookupMulti, lookupTransmittance, miePhase, rayleighPhase, sunFromTable } from './atmosphere.mjs';

/** What the ground, the sea and the clouds send back of their light: as below the pad's structures (estimated). */
export const GROUND_BACK = 0.25;
const HEIGHTS = 8, AROUND = 12, STEPS = 16;

/** Light from one direction. y: up from the Earth's center; r: the place, km; d, sun: unit vectors with the Sun in the plane z = 0. */
function lightFrom(tables, r, d, sun) {
  const b = r * d[1], g = b * b - r * r + EARTH_RADIUS_KM ** 2, ground = b < 0 && g > 0, q = b * b - r * r + AIR_TOP_RADIUS_KM ** 2;
  const light = [0, 0, 0], tau = [0, 0, 0];
  if (q <= 0 || (r > AIR_TOP_RADIUS_KM && b > 0)) return light;
  const from = Math.max(0, -b - Math.sqrt(q)), to = ground ? -b - Math.sqrt(g) : -b + Math.sqrt(q);
  const nu = d[0] * sun[0] + d[1] * sun[1], pr = rayleighPhase(nu), pm = miePhase(nu);
  // Steps close together at the lowest point of the way, where the air is thickest.
  const low = Math.min(to, Math.max(from, -b)), parts = [[from, low, true], [low, to, false]];
  for (const [t0, t1, down] of parts) for (let i = 0; i < STEPS && t1 > t0; i++) {
    const at = (u) => t0 + (t1 - t0) * (down ? 1 - (1 - u) ** 2 : u * u), a = at(i / STEPS), dt = at((i + 1) / STEPS) - a, t = a + dt / 2;
    const x = t * d[0], y = r + t * d[1], z = t * d[2], R = Math.max(EARTH_RADIUS_KM, Math.hypot(x, y, z)), mu = (x * sun[0] + y * sun[1]) / R;
    const [dr, dm] = densities(R - EARTH_RADIUS_KM), e = extinction(R - EARTH_RADIUS_KM), s = sunFromTable(tables.sunlight, R, mu), more = lookupMulti(tables.multi, R, mu);
    for (let k = 0; k < 3; k++) {
      const ray = RAYLEIGH_PER_KM[k] * dr, mie = MIE_SCA_PER_KM * dm;
      light[k] += Math.PI * dt * ((ray * pr + mie * pm) * s[k] + (ray + mie) * more[k]) * Math.exp(-tau[k] - e[k] * dt / 2);
      tau[k] += e[k] * dt;
    }
  }
  if (ground) {
    const mu = Math.max(0, (to * d[0] * sun[0] + (r + to * d[1]) * sun[1]) / EARTH_RADIUS_KM), full = lookupTransmittance(tables.sunlight, EARTH_RADIUS_KM, mu);
    // The Sun's light and that of the sky on the ground, as in airOverSurface.
    full.forEach((v, k) => { light[k] += GROUND_BACK * mu * (0.5 + 0.5 * v) * Math.exp(-tau[k]); });
  }
  return light;
}

/**
 * high: km over the sea; mu: cosine of the Sun's angle from the vertical. Returns the part of the Sun's own light that
 * arrives (sun), and the light from all the rest on a white surface that faces up, down, level toward the Sun, away from
 * it, and across: a surface that faces anywhere gets their mean, weighted with the squares of its normal's parts.
 */
export function lightAround(tables, high, mu) {
  const r = EARTH_RADIUS_KM + Math.max(0.001, high), sun = [Math.sqrt(Math.max(0, 1 - mu * mu)), mu, 0];
  const up = [0, 0, 0], down = [0, 0, 0], toward = [0, 0, 0], away = [0, 0, 0], across = [0, 0, 0];
  const edge = -Math.sqrt(1 - (EARTH_RADIUS_KM / r) ** 2);
  // Over the horizon and under it, closer together near it; the two sides of the Sun's plane are alike.
  for (const reach of [1 - edge, -1 - edge]) for (let i = 0; i < HEIGHTS; i++) {
    const u = (i + 0.5) / HEIGHTS, y = edge + reach * u * u, wide = Math.abs(reach) * 2 * u / HEIGHTS, flat = Math.sqrt(Math.max(0, 1 - y * y));
    for (let j = 0; j < AROUND; j++) {
      const a = Math.PI * (j + 0.5) / AROUND, d = [flat * Math.cos(a), y, flat * Math.sin(a)], w = wide * 2 * Math.PI / AROUND / Math.PI;
      lightFrom(tables, r, d, sun).forEach((v, k) => {
        (y > 0 ? up : down)[k] += w * v * Math.abs(y);
        (d[0] > 0 ? toward : away)[k] += w * v * Math.abs(d[0]);
        across[k] += w * v * d[2] / 2;
      });
    }
  }
  return { sun: r < AIR_TOP_RADIUS_KM ? sunFromTable(tables.sunlight, r, mu) : [1, 1, 1], up, down, toward, away, across };
}
