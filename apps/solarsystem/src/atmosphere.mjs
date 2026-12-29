// Earth's atmosphere glow (issue #206, docs/lighting.md "Earth's atmosphere").
//
// Sunlight scattered by the air toward the camera, summed along the line of sight, in red, green and
// blue, plus the light the air removes from what lies behind it. Air molecules (Rayleigh), aerosols
// (Mie) and ozone absorption. Light scattered more than once is added with the method of Hillaire
// (2020, "A Scalable and Production Ready Sky and Atmosphere Rendering Technique", Computer Graphics
// Forum 39(4)): from the second scattering on it is taken as the same in every direction. Lengths in km, the origin at Earth's center.
//
// Coefficients: Eric Bruneton, "Precomputed Atmospheric Scattering: a New Implementation", 2017,
// atmosphere/demo/demo.cc, commit 34f14e7, retrieved on 2026-12-24,
// https://github.com/ebruneton/precomputed_atmospheric_scattering . It cites ASTM G-173 (Sun),
// the University of Bremen's ozone cross sections at 233 K, and 300 Dobson units of ozone.
//
// Approximations: multiple scattering as above; three wavelengths; a spherical Earth of its mean
// radius; the same clear air everywhere; no refraction. The Sun is white, as in the rest of the model.

import { MEAN_RADII } from './body-radii.mjs';
import { TO_ROUND } from './earth-shape.mjs';

export const EARTH_RADIUS_KM = MEAN_RADII.Earth.km;
/** Height above which the air is not computed (its density is below 4e-6 of the ground's). */
export const AIR_TOP_KM = 100;
export const AIR_TOP_RADIUS_KM = EARTH_RADIUS_KM + AIR_TOP_KM;
/**
 * Wavelengths of the red, green and blue channels, nm: the three whose colors are nearest to a
 * calculation with the whole visible spectrum and the CIE 1931 color matching functions
 * (scripts/verify-atmosphere.mjs). The source's demo uses 680, 550 and 440 nm, which makes the rim
 * violet.
 */
export const WAVELENGTHS_NM = [615, 540, 445];

/** Values printed in the source, per meter and in micrometers where it uses them. */
export const SOURCE = {
  rayleigh: 1.24062e-6, rayleighScaleHeightM: 8000,
  mieAngstromBeta: 5.328e-3, mieScaleHeightM: 1200, mieAlbedo: 0.9, mieG: 0.8,
  // Means over 10 nm from 610, 530, 540 and 440 nm; the green channel lies between two of them.
  ozoneCrossSectionM2: [4.305e-25, (2.755e-25 + 3.091e-25) / 2, 1.582e-26],
  groundAlbedo: 0.1,
  dobsonUnit: 2.687e20, ozoneDobson: 300, ozoneWidthM: 15000,
};
export const RAYLEIGH_H_KM = SOURCE.rayleighScaleHeightM / 1000;
export const MIE_H_KM = SOURCE.mieScaleHeightM / 1000;
export const MIE_G = SOURCE.mieG;
/** Scattering by air molecules at the ground, per km. */
export const RAYLEIGH_PER_KM = WAVELENGTHS_NM.map((nm) => 1000 * SOURCE.rayleigh * (nm / 1000) ** -4);
/** Extinction and scattering by aerosols at the ground, per km (the same at every wavelength). */
export const MIE_EXT_PER_KM = 1000 * SOURCE.mieAngstromBeta / SOURCE.mieScaleHeightM;
export const MIE_SCA_PER_KM = MIE_EXT_PER_KM * SOURCE.mieAlbedo;
/** Absorption by ozone at its densest height (25 km), per km. */
export const OZONE_PER_KM = SOURCE.ozoneCrossSectionM2
  .map((s) => 1000 * s * SOURCE.ozoneDobson * SOURCE.dobsonUnit / SOURCE.ozoneWidthM);
const SUN_RADIUS_KM = 695700;
/** The Sun's angular radius seen from Earth (at 1 au), radians. */
export const SUN_ANGLE = Math.asin(SUN_RADIUS_KM / 149597870.7);

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Densities at a height h (km): molecules, aerosols (1 at the ground), ozone (1 at 25 km). */
export function densities(h) {
  const z = Math.max(0, h);
  return [Math.exp(-z / RAYLEIGH_H_KM), Math.exp(-z / MIE_H_KM), Math.max(0, 1 - Math.abs(z - 25) / 15)];
}

/** Extinction per km at a height, for each channel. */
export function extinction(h) {
  const [r, m, o] = densities(h);
  return RAYLEIGH_PER_KM.map((k, i) => k * r + MIE_EXT_PER_KM * m + OZONE_PER_KM[i] * o);
}

/** Light left after the way from radius r (km) out of the air, at zenith-angle cosine mu; no ground. */
export function transmittanceToTop(r, mu, steps = 400) {
  const L = -r * mu + Math.sqrt(Math.max(0, AIR_TOP_RADIUS_KM ** 2 - r * r * (1 - mu * mu)));
  const tau = [0, 0, 0], dt = L / steps;
  for (let i = 0; i < steps; i++) {
    const t = (i + 0.5) * dt, e = extinction(Math.sqrt(r * r + t * t + 2 * r * mu * t) - EARTH_RADIUS_KM);
    for (let k = 0; k < 3; k++) tau[k] += e[k] * dt;
  }
  return tau.map((x) => Math.exp(-x));
}

// The transmittance table, in the coordinates of Bruneton and Neyret (2008): x from the length of
// the way out of the air, y from the length to the horizon.
export const TABLE_W = 128, TABLE_H = 48;
const HORIZON_MAX = Math.sqrt(AIR_TOP_RADIUS_KM ** 2 - EARTH_RADIUS_KM ** 2);

/** RGBA floats (alpha 1), TABLE_W x TABLE_H, texel centers at the ends of the range. */
export function buildTransmittanceTable() {
  const out = new Float32Array(TABLE_W * TABLE_H * 4);
  for (let j = 0; j < TABLE_H; j++) {
    const rho = HORIZON_MAX * j / (TABLE_H - 1), r = Math.sqrt(rho * rho + EARTH_RADIUS_KM ** 2);
    const dMin = AIR_TOP_RADIUS_KM - r, dMax = rho + HORIZON_MAX;
    for (let i = 0; i < TABLE_W; i++) {
      const d = dMin + (dMax - dMin) * i / (TABLE_W - 1);
      const mu = d === 0 ? 1 : Math.min(1, Math.max(-1, (HORIZON_MAX ** 2 - rho * rho - d * d) / (2 * r * d)));
      out.set([...transmittanceToTop(r, mu, 60), 1], 4 * (j * TABLE_W + i));
    }
  }
  return out;
}

/** Sunlight reaching the air at radius r, at the Sun's zenith cosine mu: extinction and Earth's shadow. */
export function sunlightInAir(r, mu, steps) {
  const sinH = Math.min(1, EARTH_RADIUS_KM / r), cosH = -Math.sqrt(Math.max(0, 1 - sinH * sinH));
  const seen = smoothstep(-sinH * SUN_ANGLE, sinH * SUN_ANGLE, mu - cosH);
  return seen === 0 ? [0, 0, 0] : transmittanceToTop(r, Math.max(mu, cosH), steps).map((t) => t * seen);
}

/** The table's value at radius r and zenith cosine mu (bilinear, as the shader reads it). */
export function lookupTransmittance(table, r, mu) {
  const rho = Math.sqrt(Math.max(0, r * r - EARTH_RADIUS_KM ** 2)), dMin = AIR_TOP_RADIUS_KM - r;
  const d = -r * mu + Math.sqrt(Math.max(0, AIR_TOP_RADIUS_KM ** 2 - r * r * (1 - mu * mu)));
  return bilinear(table, TABLE_W, TABLE_H, (d - dMin) / (rho + HORIZON_MAX - dMin), rho / HORIZON_MAX);
}
function bilinear(table, w, h, u, v) {
  const x = Math.min(1, Math.max(0, u)) * (w - 1), y = Math.min(1, Math.max(0, v)) * (h - 1);
  const i = Math.min(w - 2, Math.floor(x)), j = Math.min(h - 2, Math.floor(y)), a = x - i, b = y - j;
  return [0, 1, 2].map((k) => (1 - b) * ((1 - a) * table[4 * (j * w + i) + k] + a * table[4 * (j * w + i + 1) + k]) +
    b * ((1 - a) * table[4 * ((j + 1) * w + i) + k] + a * table[4 * ((j + 1) * w + i + 1) + k]));
}

/** Size of the multiple-scattering table: x from the Sun's zenith cosine, y from the height. */
export const MULTI_SIZE = 20;

/**
 * Light from the second scattering on (Hillaire 2020, equations 5 to 10), per unit of sunlight and
 * steradian: MULTI_SIZE x MULTI_SIZE RGBA. Finer near the horizon and near the ground.
 */
export function buildMultiTable(table) {
  const n = MULTI_SIZE, out = new Float32Array(n * n * 4), dirs = [], ND = 8, STEPS = 16;
  for (let i = 0; i < ND; i++) for (let j = 0; j < ND; j++) {
    const c = 1 - 2 * (i + 0.5) / ND, a = 2 * Math.PI * (j + 0.5) / ND, s = Math.sqrt(1 - c * c);
    dirs.push([s * Math.cos(a), c, s * Math.sin(a)]);
  }
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = 2 * i / (n - 1) - 1, mu = x * Math.abs(x), sun = [Math.sqrt(1 - mu * mu), mu, 0];
    const r0 = EARTH_RADIUS_KM + Math.max(0.01, Math.min(AIR_TOP_KM - 0.01, AIR_TOP_KM * (j / (n - 1)) ** 2));
    const second = [0, 0, 0], again = [0, 0, 0];
    for (const d of dirs) {
      const b = r0 * d[1], g = b * b - r0 * r0 + EARTH_RADIUS_KM ** 2, ground = d[1] < 0 && g > 0;
      const L = ground ? -b - Math.sqrt(g) : -b + Math.sqrt(b * b - r0 * r0 + AIR_TOP_RADIUS_KM ** 2);
      const tau = [0, 0, 0];
      let q = [0, r0, 0], t0 = 0;
      for (let m = 0; m < STEPS; m++) {
        const t1 = L * ((m + 1) / STEPS) ** 2, dt = t1 - t0, t = (t0 + t1) / 2; t0 = t1;
        q = [t * d[0], r0 + t * d[1], t * d[2]];
        const r = Math.max(EARTH_RADIUS_KM, Math.hypot(...q)), [dr, dm] = densities(r - EARTH_RADIUS_KM), e = extinction(r - EARTH_RADIUS_KM);
        const s = sunFromTable(table, r, dot(q, sun) / r);
        for (let k = 0; k < 3; k++) {
          const sca = RAYLEIGH_PER_KM[k] * dr + MIE_SCA_PER_KM * dm, w = sca * Math.exp(-tau[k] - e[k] * dt / 2) * dt / dirs.length;
          again[k] += w; second[k] += w * s[k] / (4 * Math.PI); tau[k] += e[k] * dt;
        }
      }
      if (ground) {
        q = [L * d[0], r0 + L * d[1], L * d[2]];
        const m = dot(q, sun) / EARTH_RADIUS_KM;
        if (m > 0) sunFromTable(table, EARTH_RADIUS_KM, m).forEach((v, k) => { second[k] += Math.exp(-tau[k]) * SOURCE.groundAlbedo / Math.PI * m * v / dirs.length; });
      }
    }
    out.set([...second.map((v, k) => v / (1 - again[k])), 1], 4 * (j * n + i));
  }
  return out;
}
export function sunFromTable(table, r, mu) {
  const sinH = Math.min(1, EARTH_RADIUS_KM / r), cosH = -Math.sqrt(Math.max(0, 1 - sinH * sinH));
  const seen = smoothstep(-sinH * SUN_ANGLE, sinH * SUN_ANGLE, mu - cosH);
  return seen === 0 ? [0, 0, 0] : lookupTransmittance(table, r, Math.max(mu, cosH)).map((t) => t * seen);
}
export function lookupMulti(multi, r, mu) {
  return bilinear(multi, MULTI_SIZE, MULTI_SIZE, spread(mu),
    Math.sqrt(Math.max(0, r - EARTH_RADIUS_KM) / AIR_TOP_KM));
}

/**
 * Size of the table of the air in front of a surface, for a camera outside the air: x from the
 * cosine of the camera's zenith angle at the surface, y from the Sun's, z from the azimuth between
 * the line of sight and the Sun. Stored as square roots, which change more evenly.
 */
export const SURFACE_SIZE = [32, 48, 12];
const SURFACE_STEPS = 24;
const spread = (mu) => 0.5 + 0.5 * Math.sign(mu) * Math.sqrt(Math.abs(mu));

/** The light scattered in front of a sphere of radius surfaceKm, RGBA: the z slices one under another. */
export function buildSurfaceTable(table, multi, surfaceKm) {
  const [nx, ny, nz] = SURFACE_SIZE, out = new Float32Array(nx * ny * nz * 4);
  for (let i = 0; i < nx; i++) {
    const muV = (i / (nx - 1)) ** 2, sinV = Math.sqrt(1 - muV * muV);
    // From the surface toward the camera; the same steps for every Sun.
    const L = -surfaceKm * muV + Math.sqrt(AIR_TOP_RADIUS_KM ** 2 - (surfaceKm * sinV) ** 2), steps = [], behind = [0, 0, 0];
    for (let m = SURFACE_STEPS - 1; m >= 0; m--) {
      const a = L * (m / SURFACE_STEPS) ** 2, b = L * ((m + 1) / SURFACE_STEPS) ** 2, t = (a + b) / 2;
      const y = surfaceKm + t * muV, z = -t * sinV, rr = Math.hypot(y, z), h = rr - EARTH_RADIUS_KM, [dr, dm] = densities(h), e = extinction(h);
      const w = [0, 1, 2].map((k) => { const tau = behind[k] + e[k] * (b - a) / 2; behind[k] += e[k] * (b - a); return Math.PI * (b - a) * Math.exp(-tau); });
      steps.push({ y, z, rr, ray: RAYLEIGH_PER_KM.map((c, k) => c * dr * w[k]), mie: w.map((v) => MIE_SCA_PER_KM * dm * v) });
    }
    for (let j = 0; j < ny; j++) {
      const v = 2 * j / (ny - 1) - 1, muS = v * Math.abs(v), sinS = Math.sqrt(1 - muS * muS);
      for (let l = 0; l < nz; l++) {
        const sz = sinS * Math.cos(Math.PI * l / (nz - 1)), nu = -muV * muS + sinV * sz, pr = rayleighPhase(nu), pm = miePhase(nu), sum = [0, 0, 0];
        if (muS > -0.25) for (const st of steps) {
          const mu = (st.y * muS + st.z * sz) / st.rr, s = sunFromTable(table, st.rr, mu), more = lookupMulti(multi, st.rr, mu);
          for (let k = 0; k < 3; k++) sum[k] += (st.ray[k] * pr + st.mie[k] * pm) * s[k] + (st.ray[k] + st.mie[k]) * more[k];
        }
        out.set([...sum.map(Math.sqrt), 1], 4 * ((l * ny + j) * nx + i));
      }
    }
  }
  return out;
}
/** The table's light for the cosines of the camera's and the Sun's zenith angles and their azimuth (radians). */
export function lookupSurface(surface, muV, muS, azimuth) {
  const [nx, ny, nz] = SURFACE_SIZE, z = Math.min(1, Math.max(0, azimuth / Math.PI)) * (nz - 1), l = Math.min(nz - 2, Math.floor(z));
  const at = (q) => bilinear(surface.subarray(4 * q * nx * ny, 4 * (q + 1) * nx * ny), nx, ny, Math.sqrt(Math.max(0, muV)), spread(muS));
  const a = at(l), b = at(l + 1);
  return a.map((v, k) => (v + (b[k] - v) * (z - l)) ** 2);
}

/** Phase functions (integral over the sphere 1): molecules, and aerosols (Cornette and Shanks 1992). */
export const rayleighPhase = (nu) => 3 / (16 * Math.PI) * (1 + nu * nu);
export const miePhase = (nu, g = MIE_G) =>
  3 / (8 * Math.PI) * (1 - g * g) * (1 + nu * nu) / ((2 + g * g) * (1 + g * g - 2 * g * nu) ** 1.5);

/**
 * Air on a line of sight, by brute force (the reference for the shader). p: a point of the line, d:
 * unit direction away from the camera, tEnd: where the line ends (Infinity: leaves the air), sun:
 * unit direction to the Sun. Returns {light, through}: light scattered to the camera, in units of a
 * white matte surface facing the Sun, and the part of the light behind that gets through. multi: the
 * multiple-scattering table, or null for light scattered once.
 */
export function airAlong(p, d, sun, { tStart = -Infinity, tEnd = Infinity, steps = 2000, sunSteps = 200, multi = null } = {}) {
  const b = dot(p, d), q = AIR_TOP_RADIUS_KM ** 2 - (dot(p, p) - b * b);
  if (q <= 0) return { light: [0, 0, 0], through: [1, 1, 1] };
  const t0 = Math.max(tStart, -b - Math.sqrt(q)), t1 = Math.min(tEnd, -b + Math.sqrt(q));
  if (t1 <= t0) return { light: [0, 0, 0], through: [1, 1, 1] };
  const nu = dot(d, sun), pr = rayleighPhase(nu), pm = miePhase(nu), dt = (t1 - t0) / steps;
  const tau = [0, 0, 0], light = [0, 0, 0];
  for (let i = 0; i < steps; i++) {
    const t = t0 + (i + 0.5) * dt, x = p.map((v, k) => v + t * d[k]), r = Math.sqrt(dot(x, x));
    const [dr, dm] = densities(r - EARTH_RADIUS_KM), e = extinction(r - EARTH_RADIUS_KM);
    const s = sunlightInAir(Math.max(r, EARTH_RADIUS_KM), dot(x, sun) / r, sunSteps);
    const more = multi ? lookupMulti(multi, r, dot(x, sun) / r) : [0, 0, 0];
    for (let k = 0; k < 3; k++) {
      const half = 0.5 * e[k] * dt;
      light[k] += Math.PI * ((RAYLEIGH_PER_KM[k] * dr * pr + MIE_SCA_PER_KM * dm * pm) * s[k] +
        (RAYLEIGH_PER_KM[k] * dr + MIE_SCA_PER_KM * dm) * more[k]) * Math.exp(-tau[k] - half) * dt;
      tau[k] += 2 * half;
    }
  }
  return { light, through: tau.map((x) => Math.exp(-x)) };
}

/**
 * Sunlight on the ground or on a cloud under the air, relative to the same surface without air: the
 * direct light, plus half of the light scattered out of the beam, which comes down as skylight.
 */
export function sunlightUnderAir(r, mu, steps) {
  const m = Math.max(mu, 0), L = transmittanceToTop(r, m, steps);
  return L.map((t) => t + 0.5 * (1 - t));
}

/**
 * Part of the Sun's light that reaches the camera past Earth and through its air, for red, green and
 * blue: the mean over the Sun's disk, 1 where nothing is in the way. cam and sun: round places, km from
 * Earth's center (src/earth-shape.mjs). No refraction.
 */
export function sunSeenThroughAir(table, cam, sun) {
  const to = sun.map((v, i) => v - cam[i]), D = Math.hypot(...to), w = to.map((v) => v / D), r = Math.hypot(...cam);
  const h = Math.abs(w[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  let u = [h[1] * w[2] - h[2] * w[1], h[2] * w[0] - h[0] * w[2], h[0] * w[1] - h[1] * w[0]];
  const l = Math.hypot(...u); u = u.map((x) => x / l);
  const v = [w[1] * u[2] - w[2] * u[1], w[2] * u[0] - w[0] * u[2], w[0] * u[1] - w[1] * u[0]];
  const sum = [0, 0, 0], RINGS = 8, SPOKES = 16;
  for (let i = 0; i < RINGS; i++) for (let j = 0; j < SPOKES; j++) {
    const a = SUN_RADIUS_KM / D * Math.sqrt((i + 0.5) / RINGS), q = 2 * Math.PI * (j + 0.5 * (i % 2)) / SPOKES;
    const x = w.map((c, k) => c + a * (Math.cos(q) * u[k] + Math.sin(q) * v[k])), n = Math.hypot(...x), b = dot(cam, x) / n;
    const low = Math.sqrt(Math.max(0, r * r - b * b)), ahead = b < 0 && -b < D;
    let t = [1, 1, 1];
    if (ahead && low < EARTH_RADIUS_KM) t = [0, 0, 0];
    else if (r < AIR_TOP_RADIUS_KM) t = lookupTransmittance(table, Math.max(r, EARTH_RADIUS_KM), b / r);
    else if (ahead && low < AIR_TOP_RADIUS_KM) t = lookupTransmittance(table, low, 0).map((y) => y * y);
    t.forEach((y, k) => { sum[k] += y / (RINGS * SPOKES); });
  }
  return sum;
}
// City lights on the night side (issue #209, docs/lighting.md "City lights").
/** Sine of the Sun's height where the lights are fully on (end of civil twilight, 6 degrees below the horizon). */
export const LAMPS_ON = -Math.sin(6 * Math.PI / 180);
/** HPS triplet at VIIRS, in linear sRGB cd/m² per nW/cm²/sr (docs/lighting.md). */
export const LAMP_SAT_RGB = [0.0069878015858, 0.00217260332184, 0.000213879563847];
/** Ground/VIIRS factors from the clear-air transfer averaged across the ground swath. */
export const LAMP_GROUND_GAIN = [1.09176675, 1.12032634, 1.21684503];
/** Fraction of direct ground radiance scattered into the sightline by the city haze approximation. */
export const cityHazeFraction = (through, rayleigh) =>
  0.5 * (rayleigh + MIE_SCA_PER_KM) / (rayleigh + MIE_EXT_PER_KM) * (1 - through);
/** Part of the lamps shown for a sine of the Sun's height: 0 by day, 1 at night. */
export function lampsOn(muS) { const t = Math.min(1, Math.max(0, muS / LAMPS_ON)); return t * t * (3 - 2 * t); }

// Moonlight on the night side (issue #213, docs/lighting.md "Moonlight").
const MOON_MEAN_KM = 384400;
/**
 * Moonlight relative to the full Moon at its mean distance, for a phase angle in degrees (0 = full):
 * magnitude -12.73 + 0.026 a + 4e-9 a^4, the law used by Krisciunas & Schaefer, PASP 103, 1033 (1991), as given
 * in https://arxiv.org/pdf/2609.07057 and https://arxiv.org/pdf/1301.0326 (read 2026-12-24).
 */
export function moonlight(phase, distanceKm) {
  const a = Math.abs(phase);
  return 10 ** (-0.4 * (0.026 * a + 4e-9 * a ** 4)) * (MOON_MEAN_KM / distanceKm) ** 2;
}

// The same lights seen through clouds (issue #213): spread by the cloud, and weaker.
/** Radii of the two rings of samples around a point of the cloud, km: the spread of the light, about the height of a cloud top. */
export const GLOW_RINGS_KM = [6, 13];
/** Weights of the center and of each ring (6 samples each); they add up to 1. */
export const GLOW_WEIGHTS = [0.2, 0.5, 0.3];
/**
 * Part of the light from below that leaves the top of the thickest clouds: Eddington's approximation for
 * a cloud that absorbs nothing, 1 / (1 + 0.75 (1 - g) tau), with g = 0.85 for droplets and an optical depth of 16.
 */
export const CLOUD_THROUGH = 1 / (1 + 0.75 * (1 - 0.85) * 16);
/** Part of the light that crosses a cloud drawn with this opacity (0 to 1). */
export const throughCloud = (opacity) => 1 - (1 - CLOUD_THROUGH) * opacity;

// The Sun's reflection on the sea. Waves tilt the surface, so the Sun's image is spread into a wide glow.
// Cox & Munk, "Measurement of the roughness of the sea surface from photographs of the Sun's glitter",
// J. Opt. Soc. Am. 44, 838 (1954): the slopes are nearly Gaussian, with mean square 0.003 + 0.00512 W for
// a wind of W m/s, and the reflected light is their eq. (9).
// https://userpages.umbc.edu/~martins/phys650/Cox%20and%20Munk%20Glint%20paper.pdf (read 2026-12-24)
/** Wind over the whole sea, m/s: the spread of the glint in 46 DSCOVR EPIC images of 2024 (docs/lighting.md). */
export const SEA_WIND = 6;
export const SEA_SLOPE2 = 0.003 + 0.00512 * SEA_WIND;
// Reflection at normal incidence, refractive index 1.333 at 550 nm (Hale & Querry 1973, refractiveindex.info).
const SEA_F0 = ((1.333 - 1) / (1.333 + 1)) ** 2;
/** Roughness of the standard material with the same spread, for when the air is not drawn (alpha^2 = slope variance). */
export const SEA_ROUGHNESS = SEA_SLOPE2 ** 0.25;
/** Part of the waves seen from an angle with cosine mu, not hidden by others (Walter et al. 2007, Beckmann). */
export function seaSeen(mu) {
  const a = mu / Math.sqrt(Math.max(1e-9, (1 - mu * mu) * SEA_SLOPE2));
  return a >= 1.6 ? 1 : (3.535 * a + 2.181 * a * a) / (1 + 2.276 * a + 2.577 * a * a);
}
/** The Sun's light reflected by the sea, 1 = a white surface facing the Sun. Unit vectors away from the sea. */
export function seaGlint(up, view, sun) {
  const mv = dot(up, view), ms = dot(up, sun);
  if (mv <= 0 || ms <= 0) return 0;
  const h = view.map((x, i) => x + sun[i]), l = Math.hypot(...h), c = dot(up, h) / l, c2 = c * c, half = dot(view, h) / l;
  const fresnel = SEA_F0 + (1 - SEA_F0) * (1 - half) ** 5;
  const seen = 1 / (1 / seaSeen(mv) + 1 / seaSeen(ms) - 1);
  return fresnel * Math.exp(-(1 - c2) / c2 / SEA_SLOPE2) / (4 * SEA_SLOPE2 * c2 * c2 * mv) * seen;
}
/** A light's color on the screen, 0 to 1. */
export const toScreen = (c) => c.map((x) => { const y = Math.min(1, Math.max(0, x)); return y < 0.0031308 ? 12.92 * y : 1.055 * y ** (1 / 2.4) - 0.055; });

const f = (x) => { const s = Number(x).toPrecision(9); return /[.e]/.test(s) ? s : s + '.0'; };
const vec3 = (a) => `vec3( ${a.map(f).join(', ')} )`;
/** Steps of the shader on each side of the lowest point of the line of sight. */
export const AIR_STEPS = 16;

/** The same formulas for the shaders, with the table and steps gathered where the air is densest. */
export const AIR_GLSL = `
uniform sampler2D airFront;
uniform highp sampler2D airTable;
uniform sampler2D airMulti;
uniform vec3 airCam;
uniform vec3 airSun;
uniform vec4 airSunSeen;
uniform highp sampler2D airLamps;
uniform highp sampler2D airCityColor;
uniform vec3 airglowDiffuse;
uniform vec4 airMoon;
uniform vec2 airExposure;   // of sunlight at Earth's distance, and of other light
uniform float airKmPerUnit;
uniform float airOn;
uniform float airSurface;
varying vec3 vAirLocal;
// Every place and direction here is a round one (src/earth-shape.mjs): AIR_ROUND times that in the Earth's own axes.
const vec3 AIR_ROUND = ${vec3(TO_ROUND)};
const float AIR_R = ${f(EARTH_RADIUS_KM)};
const float AIR_TOP = ${f(AIR_TOP_RADIUS_KM)};
const float AIR_H = ${f(HORIZON_MAX)};
const vec3 AIR_RAY = ${vec3(RAYLEIGH_PER_KM)};
const vec3 AIR_O3 = ${vec3(OZONE_PER_KM)};
vec3 airToTop( float r, float mu ) {
    float rho = sqrt( max( 0.0, r * r - AIR_R * AIR_R ) );
    float d = - r * mu + sqrt( max( 0.0, AIR_TOP * AIR_TOP - r * r * ( 1.0 - mu * mu ) ) );
    float dMin = AIR_TOP - r;
    vec2 u = clamp( vec2( ( d - dMin ) / ( rho + AIR_H - dMin ), rho / AIR_H ), 0.0, 1.0 );
    vec2 n = vec2( ${f(TABLE_W)}, ${f(TABLE_H)} );
    return texture2D( airTable, ( u * ( n - 1.0 ) + 0.5 ) / n ).rgb;
}
vec3 airSunlight( float r, float mu ) {
    float sinH = min( 1.0, AIR_R / r ); float cosH = - sqrt( max( 0.0, 1.0 - sinH * sinH ) );
    float w = sinH * ${f(SUN_ANGLE)};
    return airToTop( r, max( mu, cosH ) ) * smoothstep( - w, w, mu - cosH );
}
vec3 airMore( float h, float mu ) {
    vec2 u = clamp( vec2( 0.5 + 0.5 * sign( mu ) * sqrt( abs( mu ) ), sqrt( h / ${f(AIR_TOP_KM)} ) ), 0.0, 1.0 );
    return texture2D( airMulti, ( u * ${f(MULTI_SIZE - 1)} + 0.5 ) / ${f(MULTI_SIZE)} ).rgb;
}
// The table of buildSurfaceTable, kept in a 2D texture: between two of its slices.
vec3 airFrontSlice( vec2 u, float slice ) {
    const vec2 n = vec2( ${f(SURFACE_SIZE[0])}, ${f(SURFACE_SIZE[1])} );
    vec2 t = clamp( u, 0.0, 1.0 ) * ( n - 1.0 ) + 0.5; t.y += slice * n.y;
    return texture2D( airFront, t / vec2( n.x, n.y * ${f(SURFACE_SIZE[2])} ) ).rgb;
}
vec3 airFrontLight( float muV, float muS, float azimuth ) {
    vec2 u = vec2( sqrt( muV ), 0.5 + 0.5 * sign( muS ) * sqrt( abs( muS ) ) );
    float z = azimuth * ${f(SURFACE_SIZE[2] - 1)}; float slice = min( floor( z ), ${f(SURFACE_SIZE[2] - 2)} );
    vec3 c = mix( airFrontSlice( u, slice ), airFrontSlice( u, slice + 1.0 ), z - slice );
    return c * c;
}
#ifdef GROUND_TILE
// Near the ground, 32-bit positions from Earth's center are too coarse (0.5 m): the way to the point is measured
// from the camera (vViewPosition) and heights follow from the camera's own (docs/ground-tiles.md).
uniform float groundCameraKm;
uniform mat3 groundToEarth;
float groundHeight( vec3 d, float t ) {
    float q = groundCameraKm * ( 2.0 * AIR_R + groundCameraKm ) + t * ( 2.0 * dot( airCam, d ) + t );
    return max( 0.0, q / ( AIR_R + sqrt( max( 0.0, AIR_R * AIR_R + q ) ) ) );
}
#endif
void airPart( vec3 p, vec3 d, float a, float b, bool lowAtEnd, vec2 phase, inout vec3 tau, inout vec3 light ) {
    float L = b - a;
    if ( L <= 0.0 ) return;
    for ( int i = 0; i < ${AIR_STEPS}; i ++ ) {
        float u0 = float( i ) / ${f(AIR_STEPS)}; float u1 = float( i + 1 ) / ${f(AIR_STEPS)};
        float s0 = lowAtEnd ? 1.0 - ( 1.0 - u0 ) * ( 1.0 - u0 ) : u0 * u0;
        float s1 = lowAtEnd ? 1.0 - ( 1.0 - u1 ) * ( 1.0 - u1 ) : u1 * u1;
        float dt = L * ( s1 - s0 );
        vec3 x = p + d * ( a + L * 0.5 * ( s0 + s1 ) );
#ifdef GROUND_TILE
        float h = groundHeight( d, a + L * 0.5 * ( s0 + s1 ) ); float r = AIR_R + h;
#else
        float r = max( length( x ), AIR_R ); float h = r - AIR_R;
#endif
        float dr = exp( - h / ${f(RAYLEIGH_H_KM)} ); float dm = exp( - h / ${f(MIE_H_KM)} );
        vec3 half_ = 0.5 * dt * ( AIR_RAY * dr + ${f(MIE_EXT_PER_KM)} * dm + AIR_O3 * max( 0.0, 1.0 - abs( h - 25.0 ) / 15.0 ) );
        tau += half_;
        float mu = dot( x, airSun ) / r;
        light += PI * dt * ( ( AIR_RAY * dr * phase.x + ${f(MIE_SCA_PER_KM)} * dm * phase.y ) * airSunlight( r, mu )
            + ( AIR_RAY * dr + ${f(MIE_SCA_PER_KM)} * dm ) * airMore( h, mu ) ) * exp( - tau );
        tau += half_;
    }
}
// p is only used as a point of the line of sight. Where a surface ends the line, its place is worked
// out from the sphere of radius airSurface: at the limb, positions interpolated in triangles seen
// edge-on are far off. hit returns it.
void airAlong( vec3 p, bool toSurface, out vec3 light, out vec3 through, out vec3 hit ) {
    light = vec3( 0.0 ); through = vec3( 1.0 ); hit = p;
#ifdef GROUND_TILE
    vec3 toP = groundToEarth * ( - vViewPosition ) * AIR_ROUND * airKmPerUnit;
#else
    vec3 toP = p - airCam;
#endif
    float camDist = length( toP ); vec3 d = toP / camDist;
    float b = dot( p, d ); vec3 nearest = p - b * d; float n2 = dot( nearest, nearest );
    float q = AIR_TOP * AIR_TOP - n2;
    if ( q <= 0.0 ) return;
#ifdef GROUND_TILE
    // From the camera, which is in the air, to the ground.
    p = airCam; float t0 = 0.0, t1 = camDist; b = dot( airCam, d );
#else
    float t0 = max( - camDist, - b - sqrt( q ) );
    float t1 = - b + ( toSurface ? - sqrt( max( 0.0, airSurface * airSurface - n2 ) ) : sqrt( q ) );
#endif
    hit = p + d * t1;
    float low = clamp( - b, t0, max( t0, t1 ) );
    float nu = dot( d, airSun ); const float g = ${f(MIE_G)};
    vec2 phase = vec2( 3.0 / ( 16.0 * PI ) * ( 1.0 + nu * nu ),
        3.0 / ( 8.0 * PI ) * ( 1.0 - g * g ) * ( 1.0 + nu * nu ) / ( ( 2.0 + g * g ) * pow( 1.0 + g * g - 2.0 * g * nu, 1.5 ) ) );
    vec3 tau = vec3( 0.0 );
    airPart( p, d, t0, low, true, phase, tau, light );
    airPart( p, d, low, t1, false, phase, tau, light );
    through = exp( - tau );
}
vec3 airToLinear( vec3 c ) { return mix( c / 12.92, pow( ( c + 0.055 ) / 1.055, vec3( 2.4 ) ), step( 0.04045, c ) ); }
// What the air leaves of an unlit thing behind it. The Sun is 1 / sin^2(angular radius) = 46,000 times
// brighter than a white surface in sunlight, more than the screen can show. Its color is kept and only
// its brightness is cut, so it turns yellow, orange and red as the air reddens it, and fades at the end.
// airSunSeen: direction from the camera to the Sun, and the sine of the Sun's angular radius.
bool airOnSun( vec3 d ) { return dot( d, airSunSeen.xyz ) > 0.0 && length( cross( d, airSunSeen.xyz ) ) < airSunSeen.w; }
float airSunBrightness( vec3 through ) { return max( through.r, max( through.g, through.b ) ) * airExposure.y / ( airSunSeen.w * airSunSeen.w ); }
vec3 airOverSky( vec3 through, vec3 d ) {
    if ( airOnSun( d ) ) {
        // It was drawn no brighter than MOST; through as much air as this it may still be brighter.
        const float MOST = 64.0;
        through *= min( MOST / max( airSunBrightness( through ), 1e-6 ), 1.0 ) * max( airSunBrightness( vec3( 1.0 ) ) / MOST, 1.0 );
    }
    return through;
}
// The scattered light beside the Sun's own, which outshines it.
vec3 airLightHere( vec3 light, vec3 through, vec3 d ) {
    return airExposure.x * ( airOnSun( d ) ? light * max( 0.0, 1.0 - airSunBrightness( through ) ) : light );
}
#ifdef GROUND_TILE
float airShade = 1.0;      // part of the Sun's own light that nothing stands in the way of
#endif
// A lit surface under the air, in linear light. picture: the color of its map; lit: the sunlight on it, 1
// when it faces the Sun; gloss: its reflection of the Sun.
// The Sun on the sea: seaGlint.
float seaSeen( float mu ) {
    float a = mu / sqrt( max( 1e-9, ( 1.0 - mu * mu ) * ${f(SEA_SLOPE2)} ) );
    return a >= 1.6 ? 1.0 : ( 3.535 * a + 2.181 * a * a ) / ( 1.0 + 2.276 * a + 2.577 * a * a );
}
float seaGlint( vec3 up, vec3 view, vec3 source ) {
    float mv = dot( up, view ); float ms = dot( up, source );
    if ( mv <= 0.001 || ms <= 0.001 ) return 0.0;
    vec3 h = normalize( view + source ); float c = dot( up, h ); float c2 = c * c;
    float fresnel = ${f(SEA_F0)} + ${f(1 - SEA_F0)} * pow( 1.0 - dot( view, h ), 5.0 );
    return fresnel * exp( - ( 1.0 - c2 ) / c2 / ${f(SEA_SLOPE2)} ) / ( ${f(4 * SEA_SLOPE2)} * c2 * c2 * mv ) / ( 1.0 / seaSeen( mv ) + 1.0 / seaSeen( ms ) - 1.0 );
}
// sea: 1 on water, 0 on land and clouds.
// The JPEG dark-code noise gate leaves codes 4 and above unchanged (docs/lighting.md).
vec3 airLampLight( vec3 value ) { return airToLinear( value ) * smoothstep( vec3( 1.0 / 255.0 ), vec3( 4.0 / 255.0 ), value ); }
// Isotropic single-scattering source for a locally uniform Lambertian ground.
vec3 airCityHaze( vec3 p, vec3 through ) {
    vec3 haze = vec3( 0.0 );
#if __VERSION__ >= 300
    if ( airExposure.y * 0.0003 <= 0.5 / 255.0 / 12.92 ) return haze;
    vec3 up = normalize( p );
    float night = smoothstep( 0.0, 1.0, dot( up, airSun ) / ${f(LAMPS_ON)} );
    if ( night <= 0.0 ) return haze;
    vec3 vertical = normalize( up * AIR_ROUND );
    vec2 uv = vec2( atan( -vertical.z, vertical.x ) / ( 2.0 * PI ) + 0.5, asin( clamp( vertical.y, -1.0, 1.0 ) ) / PI + 0.5 );
    vec3 city = airLampLight( textureLod( airLamps, uv, 2.0 ).rgb ) * texture2D( airCityColor, uv ).rgb * night;
    float h = max( 0.0, length( p ) - AIR_R );
    vec3 ray = AIR_RAY * exp( -h / ${f(RAYLEIGH_H_KM)} );
    float mie = exp( -h / ${f(MIE_H_KM)} );
    vec3 ext = ray + ${f(MIE_EXT_PER_KM)} * mie + AIR_O3 * max( 0.0, 1.0 - abs( h - 25.0 ) / 15.0 );
    vec3 sca = ray + ${f(MIE_SCA_PER_KM)} * mie;
    haze = 0.5 * city * sca / max( ext, vec3( 1e-12 ) ) * ( 1.0 - through );
#endif
    return haze;
}
// City lights under a point of the clouds, spread and weakened by a cloud of this opacity.
vec3 airGlow( vec2 uv, float opacity ) {
    vec3 sum = vec3( 0.0 );
#if __VERSION__ >= 300
    if ( dot( normalize( vAirLocal ), airSun ) > 0.0 ) return sum;
    float north = PI * ( uv.y - 0.5 ); vec2 perKm = vec2( 0.5 / max( cos( north ), 0.05 ), 1.0 ) / ( PI * AIR_R );
    sum = ${f(GLOW_WEIGHTS[0])} * airLampLight( textureLod( airLamps, vec2( fract( uv.x ), uv.y ), 1.0 ).rgb );
    for ( int i = 0; i < 6; i ++ ) {
        float a = PI / 3.0 * float( i ); vec2 to = vec2( cos( a ), sin( a ) ) * perKm * ${f(GLOW_RINGS_KM[0])};
        sum += ${f(GLOW_WEIGHTS[1] / 6)} * airLampLight( textureLod( airLamps, vec2( fract( uv.x + to.x ), uv.y + to.y ), 1.0 ).rgb );
        a += PI / 6.0; to = vec2( cos( a ), sin( a ) ) * perKm * ${f(GLOW_RINGS_KM[1])};
        sum += ${f(GLOW_WEIGHTS[2] / 6)} * airLampLight( textureLod( airLamps, vec2( fract( uv.x + to.x ), uv.y + to.y ), 1.0 ).rgb );
    }
#endif
    return sum * texture2D( airCityColor, uv ).rgb * ( 1.0 - ${f(1 - CLOUD_THROUGH)} * opacity );
}
// lamps: city lights (airLampLight, airGlow); radiance inferred at the ground from the satellite composite.
vec3 airOverSurface( vec3 picture, vec3 lit, vec3 gloss, float sunlit, float sea, vec3 lamps ) {
    vec3 light, through, p;
    float r; float muS;
    if ( dot( airCam, airCam ) < AIR_TOP * AIR_TOP ) {
        airAlong( vAirLocal * airKmPerUnit, true, light, through, p );
        r = max( length( p ), AIR_R ); muS = dot( p, airSun ) / r;
    } else {
        // Camera outside the air: from the table (lookupSurface).
        p = vAirLocal * airKmPerUnit; vec3 d = normalize( p - airCam ); vec3 nearest = p - dot( p, d ) * d;
        r = airSurface; p = nearest - d * sqrt( max( 0.0, r * r - dot( nearest, nearest ) ) );
        vec3 up = normalize( p ); float muV = clamp( - dot( d, up ), 0.0, 1.0 ); muS = dot( up, airSun );
        vec3 a = d + muV * up; vec3 b = airSun - muS * up; float ab = length( a ) * length( b );
        float azimuth = ab > 1e-6 ? acos( clamp( dot( a, b ) / ab, -1.0, 1.0 ) ) / PI : 0.5;
        light = airFrontLight( muV, muS, azimuth ); through = airToTop( r, muV );
    }
#ifdef GROUND_TILE
    vec3 toEye = normalize( groundToEarth * vViewPosition * AIR_ROUND );
#else
    vec3 toEye = normalize( airCam - p );
#endif
    vec3 direct = airToTop( r, max( 0.0, muS ) );
    vec3 glint = sea > 0.0 ? direct * ( sea * sunlit * seaGlint( normalize( p ), toEye, airSun ) ) : vec3( 0.0 );
#ifdef GROUND_TILE
    // The Sun's own light and that of the sky apart: a shadow, and a steep slope turned away from the Sun, keep the second.
    vec3 sky = 0.5 * ( 1.0 - direct ); direct *= airShade; glint *= airShade;
    vec3 ground = picture * ( lit * direct + max( lit, vec3( 0.5 * sunlit * max( 0.0, muS ) ) ) * sky ) + gloss * ( 1.0 - sea ) * ( direct + sky );
#else
    vec3 under = direct; under += 0.5 * ( 1.0 - under );
    vec3 ground = ( picture * lit + gloss * ( 1.0 - sea ) ) * under;
#endif
    vec3 cities = lamps * smoothstep( 0.0, 1.0, muS / ${f(LAMPS_ON)} );
    // Moonlight. airMoon: direction, and the light of a white surface facing it.
    vec3 moon = vec3( 0.0 ); vec3 at = normalize( p ); float moonUp = dot( at, airMoon.xyz );
    if ( airMoon.w > 0.0 && moonUp > 0.0 ) {
        moon = picture * moonUp;
        if ( sea > 0.0 ) moon += sea * seaGlint( at, toEye, airMoon.xyz );
        moon *= airToTop( r, moonUp ) * airMoon.w;
    }
    vec3 glow = airglowDiffuse.r * airExposure.y > 0.5 / 255.0 / 12.92 ? picture * airglowDiffuse : vec3( 0.0 );
    return airExposure.x * ( ( ground + glint ) * through + light * sunlit ) + airExposure.y * ( ( cities + moon + glow ) * through + airCityHaze( p, through ) );
}
`;

/** Text of the scientific panel. */
export function describeAtmosphere() {
  return 'Atmosphere: sunlight scattered by clear air and aerosols, with ozone, computed at true scale (' +
    AIR_TOP_KM + ' km of air); no weather, no refraction.';
}

/** Text of the scientific panel (issue #213). strength: from moonlight(), 0 in Earth's shadow. */
export function describeMoonlight(strength) {
  return "Moonlight on Earth's night side: from the Moon's position and phase at this time, " + (100 * strength).toFixed(strength < 0.1 ? 1 : 0) + ' % of the mean full Moon, at its real brightness: a full Moon gives 400,000 times less light than the Sun.';
}

/** Text of the scientific panel (issue #209). */
export function describeCityLights() {
  return 'City lights: measured by the Suomi NPP satellite in 2024 (Earth Observation Group), the same for every date, at their real brightness; lit where the Sun is below the horizon; clouds over them glow.';
}
