// Real brightness of everything the model draws, and the camera's exposure (issue #217,
// docs/lighting.md "Brightness and exposure"). Pure formulas: no three.js, shared with the Node checks.
//
// Unit of light in the shaders: 1 is a white matte surface facing the Sun at 1 au, without air. The
// exposure multiplies it; a result of 1 is white on the screen.

/** Illuminance of a star of magnitude 0, lux (https://www.stjarnhimlen.se/comp/radfaq.html, read 2026-12-25). */
export const STAR_LUX = 2.54e-6;
/** Apparent visual magnitudes of the Sun at 1 au and of the mean full Moon (the law in src/atmosphere.mjs). */
export const SUN_MAGNITUDE = -26.74, FULL_MOON_MAGNITUDE = -12.73;
export const SUN_LUX = STAR_LUX * 10 ** (-0.4 * SUN_MAGNITUDE);
/** Luminance of the unit of light, cd/m2. */
export const WHITE_CD = SUN_LUX / Math.PI;
const AU_KM = 149597870.7, SUN_KM = 695700;
/** The Sun's disk, in units of light: the same from everywhere. */
export const SUN_DISK = 1 / Math.sin(Math.asin(SUN_KM / AU_KM)) ** 2;
/** A white surface under the mean full Moon. */
export const FULL_MOON_LIGHT = 10 ** (-0.4 * (FULL_MOON_MAGNITUDE - SUN_MAGNITUDE));

/** Photopic luminance of one rayleigh at a wavelength in nm, in cd/m². */
export const rayleighLuminance = (nm, response) =>
  1e10 / (4 * Math.PI) * (6.62607015e-34 * 299792458 / (nm * 1e-9)) * 683 * response;

/** Eye response to light of a wavelength in nm: the Gaussian fit 1.019 exp(-285.4 (um - 0.559)^2) to the CIE 1924 curve. */
export const eye = (nm) => 1.019 * Math.exp(-285.4 * (nm / 1000 - 0.559) ** 2);
/** Lumens in each watt that the satellite's day-night band (500 to 900 nm) sees of a blackbody. */
export function lumensPerBandWatt(kelvin) {
  let seen = 0, band = 0;
  for (let nm = 380; nm <= 900; nm += 2) {
    const w = nm ** -5 / (Math.exp(1.438777e7 / (nm * kelvin)) - 1);
    seen += 683 * eye(nm) * w; if (nm >= 500) band += w;
  }
  return seen / band;
}
/** City lights of 1 nW/cm2/sr, in units of light. */
export const LAMP_LIGHT = 1e-5 * lumensPerBandWatt(3000) / WHITE_CD;
/** Brightness of the white value of the city lights' map, 400 nW/cm2/sr. */
export const LAMP_MAP_LIGHT = 400 * LAMP_LIGHT;

/**
 * The Moon's brightness by phase beyond what its shading law gives: the measured magnitude law over the
 * light of a disk shaded by shade(mu0, mu, phase) (moonShade in src/eclipse.mjs), both 1 at full Moon. phase in degrees.
 */
export function moonPhaseFactor(phase, shade) {
  const disk = (deg) => {
    const a = deg * Math.PI / 180, N = 48; let sum = 0;
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      const x = 2 * (i + 0.5) / N - 1, y = 2 * (j + 0.5) / N - 1, z2 = 1 - x * x - y * y;
      if (z2 > 0) sum += shade(x * Math.sin(a) + Math.sqrt(z2) * Math.cos(a), Math.sqrt(z2), deg);
    }
    return sum;
  };
  const a = Math.min(150, Math.abs(phase)), d = disk(a);
  return d > 0 ? 10 ** (-0.4 * (0.026 * a + 4e-9 * a ** 4)) * disk(0) / d : 0;
}

// ------------------------------------------------------------------ exposure
/** Exposure value (ISO 100) of an exposure: white is 1.2 * 2^EV cd/m2 (saturation-based sensitivity, ISO 12232). */
export const toEV = (exposure) => Math.log2(WHITE_CD / (1.2 * exposure));
export const fromEV = (ev) => WHITE_CD / (1.2 * 2 ** ev);
export const EV_LIMITS = [-10, 32];
/** Screen value (linear) of a body's surface with the Sun overhead, at the automatic exposure. */
export const DAY_TARGET = 0.6;

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/**
 * Automatic exposure: that of the day side of the bodies in view, whether or not it is the side seen. It
 * depends on their albedo and distance from the Sun only, so night sides, eclipses, city lights, auroras and
 * stars never move it; those are for an exposure set by hand. Between bodies it changes gradually with their
 * apparent size and place. Null with none in view.
 * view: { forward (unit vector), angle (from the middle of the picture to its corner, radians) }
 * bodies: [{ r (from the camera), radius, sun (distance from the Sun), reflectance }], in au.
 */
export function dayExposure(view, bodies) {
  let sum = 0, all = 0;
  for (const b of bodies) {
    const d = Math.hypot(...b.r), size = Math.asin(Math.min(1, b.radius / Math.max(d, 1e-30)));
    const off = d <= b.radius ? 0 : Math.acos(Math.max(-1, Math.min(1, dot(b.r, view.forward) / d))) - size;
    const seen = Math.min(1, Math.max(0, 1.25 - off / view.angle) / 0.5);      // fades out around the corners
    const weight = (size * seen) ** 2;
    sum += weight * Math.log(DAY_TARGET * b.sun * b.sun / b.reflectance); all += weight;
  }
  return all > 0 ? Math.exp(sum / all) : null;
}
