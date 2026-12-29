// Shape, brightness and light of the SLS exhaust plumes (docs/launch-pad.md, "Exhaust plumes"). Pure formulas: no
// three.js, shared by the shaders (src/launch-plume.js) and the Node check (scripts/verify-plume.mjs).
// Lengths are in meters from the nozzle's exit; light is in the model's unit: 1 is a sunlit white surface (photometry.mjs).

/** Melting point of alumina, K: the particles of a solid motor's plume stay near it while they freeze. */
export const ALUMINA_K = 2327;
/** Blackbody luminance at that temperature, from Planck's law and the CIE 1931 observer, and its fall with 1/T. */
const ALUMINA_LIGHT = 66.6, LIGHT_SLOPE_K = 24910;
/** Limit of the apparent emissivity of an optically thick solid rocket plume (LMSC-HREC TR D697900, p. 5). */
export const EMISSIVITY = 0.8;
/** Color of that light in linear sRGB, of luminance 1. */
export const ALUMINA_COLOR = [2.17, 0.744, 0.095];
/** The same light on steam and smoke, nearly white as the launch film shows it: estimated, of luminance 1. */
export const STEAM_GLOW = [1.3, 0.94, 0.72];

export const BOOSTER = {
  exit: 1.9,          // radius of the plume at the nozzle, fitted to the model
  spread: 0.136,      // 90 ft wide 285 ft behind the nozzle of a full-scale static test (AIAA 95-2590, p. 3)
  length: 150,        // luminous part, estimated from launch footage
  absorption: 2.6     // per meter at the nozzle: an optical diameter of 10, the thick limit of the report above
};
const SCALE_HEIGHT_M = 7500;

/** How much wider than at sea level the plume opens in thin air: estimated, for the look only. */
export const expansionAt = (heightM) => Math.min(6, Math.exp(Math.max(0, heightM) / (4 * SCALE_HEIGHT_M)));

export const blackbodyLight = (kelvin) => ALUMINA_LIGHT * Math.exp(-LIGHT_SLOPE_K * (1 / kelvin - 1 / ALUMINA_K));

export const plumeRadius = (z, expansion) => BOOSTER.exit * (1 + (expansion - 1) * (1 - Math.exp(-z / (3 * BOOSTER.exit * expansion)))) + BOOSTER.spread * z;

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** The particles cool along the plume, sooner where it opens wider: its radiation falls with height (NTRS 19850008666, p. 1025). */
export const plumeKelvin = (z, expansion) => ALUMINA_K - 900 * smooth(0.1, 1, z * expansion / BOOSTER.length);

/** Light times width of one booster's plume at a distance from the nozzle, m: what a meter of it sends to one side. */
export function plumeOutput(z, expansion) {
  const r = plumeRadius(z, expansion), depth = 2 * r * BOOSTER.absorption * (BOOSTER.exit / r) ** 2;
  return EMISSIVITY * blackbodyLight(plumeKelvin(z, expansion)) * (1 - Math.exp(-depth)) * (1 - smooth(0.7, 1, z / BOOSTER.length)) * 2 * r;
}

/**
 * The first `reach` meters of a plume as `parts` lamps: where each stands (m from the nozzle) and its
 * strength, m²: a white surface that faces it from a distance d (m) has the light strength / d².
 */
export function plumeLamps(reach, expansion, parts) {
  const lamps = [], STEPS = 12, end = Math.min(reach, BOOSTER.length), h = end / parts / STEPS;
  for (let i = 0; i < parts; i++) {
    let sum = 0, moment = 0;
    for (let j = 0; j < STEPS; j++) {
      const z = (i * STEPS + j + 0.5) * h, out = plumeOutput(z, expansion) * h;
      sum += out; moment += out * z;
    }
    lamps.push({ z: sum > 0 ? moment / sum : 0, strength: sum / Math.PI });
  }
  return lamps;
}
