// Backward Monte Carlo for Earth's air (issue #206): photons are followed from the camera, one
// collision at a time, with every order of scattering and a matte ground. It shares only the
// coefficients and densities with src/atmosphere.mjs, not its integrals or tables.
import {
  EARTH_RADIUS_KM as R, AIR_TOP_RADIUS_KM as TOP, RAYLEIGH_PER_KM, MIE_SCA_PER_KM, MIE_G, SOURCE,
  densities, extinction, rayleighPhase, miePhase, transmittanceToTop,
} from '../src/atmosphere.mjs';

/** Small seeded generator (mulberry32), so that the check always gives the same numbers. */
export function seeded(a) {
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const along = (p, d, t) => [p[0] + t * d[0], p[1] + t * d[1], p[2] + t * d[2]];
/** A direction at polar cosine c and azimuth a from the unit vector w. */
function turn(w, c, a) {
  const s = Math.sqrt(Math.max(0, 1 - c * c)), h = Math.abs(w[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  let u = [h[1] * w[2] - h[2] * w[1], h[2] * w[0] - h[0] * w[2], h[0] * w[1] - h[1] * w[0]];
  const l = Math.sqrt(dot(u, u)); u = u.map((x) => x / l);
  const v = [w[1] * u[2] - w[2] * u[1], w[2] * u[0] - w[0] * u[2], w[0] * u[1] - w[1] * u[0]];
  return [0, 1, 2].map((k) => c * w[k] + s * Math.cos(a) * u[k] + s * Math.sin(a) * v[k]);
}
/** Sunlight at a point in channel k (a point Sun; memo by radius and angle would hide errors). */
function direct(p, sun, k) {
  const r = Math.max(R, Math.sqrt(dot(p, p))), mu = dot(p, sun) / r;
  return mu < -Math.sqrt(Math.max(0, 1 - (R / r) ** 2)) ? 0 : transmittanceToTop(r, mu, 40)[k];
}

/** Light seen from p in direction d, channel k: mean and standard error, white surface = 1. */
export function monteCarlo(p0, d0, sun, k, photons, random, maxOrder = 60, groundSeen = true) {
  let sum = 0, sum2 = 0;
  // Enter the air.
  const b0 = dot(p0, d0), q0 = TOP * TOP - dot(p0, p0) + b0 * b0;
  const start = dot(p0, p0) > TOP * TOP * (1 - 1e-12) ? along(p0, d0, -b0 - Math.sqrt(q0)) : p0;
  for (let n = 0; n < photons; n++) {
    let p = start, d = d0, w = 1, L = 0;
    for (let order = 1; order <= maxOrder; order++) {
      const b = dot(p, d), pp = dot(p, p), g = b * b - pp + R * R, ground = b < 0 && g > 0;
      const len = ground ? -b - Math.sqrt(g) : -b + Math.sqrt(Math.max(0, b * b - pp + TOP * TOP));
      // Free path by marching.
      const target = -Math.log(1 - random()), low = Math.min(len, Math.max(0, -b));
      let tau = 0, t = 0, hit = false;
      while (t < len) {
        const h = Math.sqrt(pp + t * t + 2 * b * t) - R, dt = Math.min(len - t, 0.3 + 0.04 * Math.abs(t - low) + 0.05 * Math.max(0, h));
        const hm = Math.sqrt(pp + (t + dt / 2) ** 2 + 2 * b * (t + dt / 2)) - R, e = extinction(hm)[k];
        if (tau + e * dt >= target) { t += (target - tau) / e; hit = true; break; }
        tau += e * dt; t += dt;
      }
      if (hit) {
        p = along(p, d, t);
        const h = Math.sqrt(dot(p, p)) - R, [dr, dm] = densities(h), sr = RAYLEIGH_PER_KM[k] * dr, sm = MIE_SCA_PER_KM * dm, ext = extinction(h)[k];
        w *= (sr + sm) / ext;
        const nu = dot(d, sun);
        L += w * Math.PI * (sr * rayleighPhase(nu) + sm * miePhase(nu)) / (sr + sm) * direct(p, sun, k);
        // Next direction: from the phase function, by rejection.
        const mie = random() * (sr + sm) > sr; let c;
        if (mie) do {   // Henyey-Greenstein, corrected to Cornette-Shanks
          const x = (1 - MIE_G ** 2) / (1 - MIE_G + 2 * MIE_G * random()); c = (1 + MIE_G ** 2 - x * x) / (2 * MIE_G);
        } while (random() * 2 > 1 + c * c);
        else do c = 2 * random() - 1; while (random() * 2 > 1 + c * c);
        d = turn(d, c, 2 * Math.PI * random());
      } else if (ground) {
        if (order === 1 && !groundSeen) break;   // the ground itself is drawn from its picture
        p = along(p, d, len); const up = p.map((x) => x / R), m = dot(up, sun);
        w *= SOURCE.groundAlbedo;
        if (m > 0) L += w * m * direct(p, sun, k);
        d = turn(up, Math.sqrt(random()), 2 * Math.PI * random()); p = up.map((x) => x * (R + 1e-6));
      } else break;
      if (w < 0.02) { if (random() < 0.5) break; w *= 2; }
    }
    sum += L; sum2 += L * L;
  }
  const mean = sum / photons;
  return { mean, error: Math.sqrt(Math.max(0, sum2 / photons - mean * mean) / photons) };
}
