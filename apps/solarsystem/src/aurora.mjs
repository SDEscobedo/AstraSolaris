// Earth's auroras (issue #221): where they are, how strong and how bright, from the Kp index of the simulation date.
// Plain formulas and texts; the drawing is in src/aurora-layer.js, the data in data/aurora/.
//
// Energy flux of the electrons that light the aurora, in mW/m2, by magnetic latitude and magnetic local
// time: Zhang and Paxton (2008), "An empirical Kp-dependent global auroral model based on TIMED/GUVI FUV
// data", J. Atmos. Sol.-Terr. Phys. 70, 1231-1242, doi:10.1016/j.jastp.2008.03.008. The coefficients are
// those of https://github.com/habtie-phys/auroraloval (data/zhang_new.mat, read 2026-12-25).
// scripts/verify-aurora.mjs compares the result with the model's own total power and with Starkov's ovals.

import { WHITE_CD } from './photometry.mjs';

export const AURORA_DATA_BASE = './../data/aurora/';
const DEG = Math.PI / 180;

/** Kp of each set of coefficients. */
export const OVAL_KP = [0.75, 2.25, 3.75, 5.25, 7, 9];
/** For each Kp: peak flux, its colatitude and two widths (degrees), each as a mean, 6 cosines and 6 sines of the local time. */
export const OVAL_COEFFICIENTS = [
  [[3.240298, 1.329111, 0.4209809, 0.4779546, -0.3673774, 0.0557991, -0.0556684, -0.1914775, 0.08027, -0.4206442, -0.0354484, -0.201748, -0.0298214], [18.22165, 6.077938, -1.323527, 0.2553541, 0.0980007, 0.0075817, -0.0050137, 1.381261, -0.0211661, -0.1240047, 0.341596, -0.1074103, 0.2863931], [2.844219, 0.2931214, -0.5383766, 0.2728634, 0.2950094, -0.0456968, 0.0073026, 0.813363, -0.3734801, -0.0874247, -0.0607254, 0.1679693, -0.0456554], [1.833681, -0.3873319, 0.009455, 0.0548413, -0.011393, -0.0434681, 0.0562728, 0.1214365, -0.2901524, 0.2791531, -0.176418, 0.0400522, -0.1214534]],
  [[6.301169, 3.25221, -0.2114976, 0.3216365, -0.32369, 0.1705425, 0.091987, -0.6934043, -0.1779372, -0.3675894, -0.0095432, -0.2508516, -0.0501051], [19.88241, 6.557762, -1.508611, 0.545794, -0.0926016, -0.0363445, -0.080163, 1.615614, -0.0385058, -0.184416, 0.2427321, -0.1503851, 0.1889811], [2.966318, 0.8165399, -0.3559603, 0.3101074, 0.0969373, -0.0530104, -0.0685254, 0.7957589, -0.4427029, -0.1514768, 0.0079244, 0.1311359, -0.0278058], [1.856083, -0.3102606, 0.0363061, 0.0574751, -0.0304515, 0.0657831, 0.0046886, -0.0660346, -0.3614867, 0.1820734, -0.1546944, 0.0449006, -0.0735363]],
  [[9.598804, 5.143054, -1.737166, -0.2230598, 0.0422935, -0.0122696, 0.008051, -0.6726416, -0.0727642, 0.1200389, 0.0465696, -0.4557674, -0.1550104], [21.4793, 6.607545, -1.256657, 0.3451542, -0.05647, -0.1576626, 0.2253359, 1.216483, -0.2300587, -0.3520732, 0.2226716, -0.0385575, 0.13106], [3.192667, 1.22706, -0.005454, 0.1229414, 0.0573293, -0.0562889, 0.095604, 0.4361579, -0.5028849, -0.2906078, 0.051408, 0.0760109, 0.0308203], [1.975517, -0.3518031, -0.0143734, -0.0291659, -0.0337693, 0.0388444, 0.0575712, -0.1477385, -0.239016, 0.1048181, -0.1010366, -0.0255308, -0.0628866]],
  [[12.2468, 7.048197, -3.092851, -1.29357, 0.0884275, -0.0274394, -0.272369, -1.072936, 0.1829594, 0.6604424, 0.1005881, -0.3857214, -0.3237388], [23.51112, 6.168131, -0.7124293, 0.2640897, -0.2602568, 0.02115, 0.226095, 1.043448, -0.3088645, -0.6493409, 0.3886247, -0.0406112, -0.0072146], [3.709144, 1.384288, 0.1899543, 0.0647574, -0.0045988, 0.0295777, 0.1237925, 0.4866616, -0.4396647, -0.3368631, 0.2038886, 0.0022551, 0.0360084], [2.176407, -0.4713056, -0.0948302, -0.1372124, -0.0509513, 0.0340843, -0.0056936, -0.2832799, -0.0853116, 0.0876408, 0.07081, -0.0345108, -0.0328183]],
  [[17.18553, 11.32359, -1.2886, -0.8853908, 1.216952, 0.9936972, 0.3355213, -1.89691, -1.500206, -0.4722835, -1.874663, -0.8323257, 0.1062067], [27.1978, 5.337937, -1.107127, 0.3888829, -0.4494379, -0.234643, 0.3541175, -0.7900455, 0.5940236, -0.7037725, 0.4504852, 0.2860252, -0.4846608], [5.167, 1.149567, 0.0676676, -0.13391, -0.0978956, -0.2247035, 0.0702655, 0.0107553, 0.2318213, -0.1692764, 0.5258857, 0.1850265, -0.2689677], [2.541707, -0.6063337, 0.0136708, -0.0624044, 0.0024086, 0.0623906, 0.0125311, -0.307588, 0.0774584, -0.1040405, -0.040223, -0.098917, 0.0636382]],
  [[33.43544, 24.26958, -4.053985, -5.030521, -1.750054, -0.8196342, -0.7520601, -5.905945, -0.1670781, 2.862394, 0.9153974, 1.599282, 0.9162504], [30.68862, 3.927537, -2.444064, 1.812395, -0.2253542, 0.404406, -1.289424, -2.626498, 3.006899, -2.50307, 0.7056867, -0.1550183, -0.7857376], [5.930881, 0.3238901, -0.9602533, 0.2338884, 0.4168486, -0.1198387, -0.5288058, 0.8511741, 0.9358651, -1.218677, 0.1745191, -0.3299605, -0.2456667], [4.100412, -0.4237273, -0.1556447, 0.2188714, -0.0093918, -0.0095218, 0.089657, -0.6852183, -0.0488459, 0.3298003, 0.1314771, -0.1826762, 0.2985601]],
];

/** Power of one hemisphere's aurora, GW, in the same model. */
export function auroralPower(kp) {
  return kp <= 5 ? 38.66 * Math.exp(0.1967 * kp) - 33.99 : 4.592 * Math.exp(0.4731 * kp) + 20.47;
}

function series(c, hours) {
  let s = c[0];
  for (let n = 1; n <= 6; n++) s += c[n] * Math.cos(n * hours * Math.PI / 12) + c[6 + n] * Math.sin(n * hours * Math.PI / 12);
  return s;
}

/** Energy flux (mW/m2) at a local time: a function of the magnetic colatitude in degrees. */
export function auroralFlux(kp, hours) {
  let j = OVAL_KP.findIndex((k) => k > kp);
  j = j < 0 ? OVAL_KP.length - 1 : Math.max(1, j);
  const p0 = auroralPower(OVAL_KP[j - 1]), p1 = auroralPower(OVAL_KP[j]), w = (auroralPower(kp) - p0) / (p1 - p0);
  const [a, b] = [j - 1, j].map((m) => OVAL_COEFFICIENTS[m].map((c) => series(c, hours)));
  const part = (c, x) => c[0] * Math.exp((x - c[1]) / c[2]) / (1 + Math.exp((x - c[1]) / c[3])) ** 2;
  return (x) => Math.max(0, (1 - w) * part(a, x) + w * part(b, x));
}

// ------------------------------------------------------------------ real brightness
/** Green light (557.7 nm) of an aurora, in kilorayleighs for each mW/m2 of electrons: Steele and McEwen (1990), as quoted in doi:10.1029/2011JA017094. */
export const GREEN_KR = 1.23;
/** Luminance of 1 kilorayleigh at 557.7 nm, cd/m2: 1e13 photons/m2/s over a sphere, h c / wavelength each, 683 lm/W. */
export const KILORAYLEIGH_CD = 1e13 / (4 * Math.PI) * (6.62607015e-34 * 299792458 / 557.7e-9) * 683;
/** Luminance of the model's 1: a white surface facing the Sun at 1 au, cd/m2. */
export const SUNLIT_WHITE_CD = WHITE_CD;
/** Brightness, as a part of a sunlit white surface, of an aurora seen from above where the flux is 1 mW/m2. */
export const AURORA_LIGHT = GREEN_KR * KILORAYLEIGH_CD / SUNLIT_WHITE_CD;
/** The brightest curtain seen edge-on is about this many times brighter than the mean glow seen from above. */
const BRIGHTEST = 110;

/** Whether an oval of this peak flux can change the picture at all: at least half of the darkest step of an 8-bit screen. */
export function auroraShows(peakFlux, exposure) {
  return exposure * peakFlux * BRIGHTEST * AURORA_LIGHT > 0.5 / 255 / 12.92;
}

// ------------------------------------------------------------------ activity by date
/** Kp shown when there is no measurement: the median of the record. */
export const TYPICAL_KP = 2;
const INTERVAL_MS = 3 * 3600000;

/** Kp of the 3-hour interval of an instant (Unix ms) in data/aurora/kp.json, or null without a value. */
export function kpAt(data, ms) {
  if (!data) return null;
  const c = data.kp.charCodeAt(Math.floor((ms - Date.parse(data.first + 'T00:00:00Z')) / INTERVAL_MS));
  return c >= 65 ? (c - 65) / 3 : null;   // a dot (missing) and NaN (outside) are not
}

/** Kp to draw: changes evenly between the middles of the intervals, so that the oval does not jump. */
export function smoothKp(data, ms) {
  const from = Math.floor(ms / INTERVAL_MS - 0.5) * INTERVAL_MS + INTERVAL_MS / 2, w = (ms - from) / INTERVAL_MS;
  const [a, b] = [from, from + INTERVAL_MS].map((t) => { const k = kpAt(data, t); return k === null ? TYPICAL_KP : k; });
  return a + w * (b - a);
}

/** Kp as published: thirds are written 5-, 5o, 5+. */
export function kpName(kp) {
  const n = Math.round(kp), d = Math.round((kp - n) * 3);
  return n + (d < 0 ? '-' : d > 0 ? '+' : 'o');
}

/** Text of the scientific panel. */
export function describeAurora(data, ms, shown) {
  const kp = kpAt(data, ms);
  return 'Auroras: ' + (kp === null ? 'no measured activity for this time, so a typical quiet oval is drawn (Kp ' + TYPICAL_KP + ')'
    : 'magnetic activity Kp ' + kpName(kp) + ' of 9 at this time (GFZ Potsdam, CC BY 4.0)')
    + '. Position, width and strength of the ovals from the model of Zhang and Paxton (2008); the shape and motion of the curtains are invented. Drawn all around, at their real brightness'
    + (shown ? '.' : ': millions of times fainter than sunlit ground, so not visible with this exposure.');
}

// ------------------------------------------------------------------ tables for the shaders
export const FLUX_SIZE = [96, 128], FLUX_COLATITUDE = 60;   // local times, colatitudes (degrees)

/**
 * flux: energy flux by local time and colatitude (RGBA, in red). line: for each local time, the colatitude of
 * the brightest point, the distances to half of it toward the equator and the pole (degrees), and its flux.
 */
export function buildOvalTables(kp) {
  const [W, H] = FLUX_SIZE, flux = new Float32Array(4 * W * H), line = new Float32Array(4 * W);
  for (let i = 0; i < W; i++) {
    const q = auroralFlux(kp, 24 * (i + 0.5) / W);
    let peak = 0, at = 20;
    for (let j = 0; j < H; j++) { const x = FLUX_COLATITUDE * j / (H - 1), v = q(x); flux[4 * (j * W + i)] = v; if (v > peak) { peak = v; at = x; } }
    const half = (d) => { let x = at; while (x > 1 && x < FLUX_COLATITUDE && q(x) > peak / 2) x += d; return Math.abs(x - at); };
    line.set([at, half(0.1), half(-0.1), peak], 4 * i);
  }
  return { flux, line };
}

export const MAP_ROWS = 26, MAP_FROM = 40;   // magnetic latitudes 40 to 90 degrees, by 2
const unit = (v) => { const l = Math.hypot(...v); return v.map((c) => c / l); };

/** Magnetic direction (axes of the centred dipole) of a geographic direction, from data/aurora/magnetic.json. */
export function toMagnetic(data, v) {
  const n = 360 / data.step, y = (Math.asin(Math.max(-1, Math.min(1, v[2]))) / DEG + 90) / data.step, x = (Math.atan2(v[1], v[0]) / DEG + 180) / data.step;
  const y0 = Math.min(180 / data.step - 1, Math.floor(y)), x0 = Math.floor(x), fy = y - y0, fx = x - x0;
  const at = (i, j, c) => data.values[3 * (j * n + ((i % n) + n) % n) + c];
  return unit([0, 1, 2].map((c) => (1 - fy) * ((1 - fx) * at(x0, y0, c) + fx * at(x0 + 1, y0, c)) + fy * ((1 - fx) * at(x0, y0 + 1, c) + fx * at(x0 + 1, y0 + 1, c))));
}

/** The opposite, by successive corrections. */
export function toGeographic(data, m) {
  const A = data.axes, back = (d) => [0, 1, 2].map((i) => A[0][i] * d[0] + A[1][i] * d[1] + A[2][i] * d[2]);
  let g = unit(back(m));
  for (let k = 0; k < 60; k++) {
    const now = toMagnetic(data, g), d = back([m[0] - now[0], m[1] - now[1], m[2] - now[2]]);
    g = unit([g[0] + 0.7 * d[0], g[1] + 0.7 * d[1], g[2] + 0.7 * d[2]]);
  }
  return g;
}

/** Magnetic longitude (radians) that has the Sun overhead at local noon, for the Sun's direction in geographic axes. */
export function noonLongitude(data, sun) {
  const [x, y] = data.axes.map((r) => r[0] * sun[0] + r[1] * sun[1] + r[2] * sun[2]);
  return Math.atan2(y, x);
}

/** Geographic directions by magnetic longitude (72 columns from -180) and latitude: northern rows, then southern (RGBA). */
export function buildMagneticMap(data) {
  const out = new Float32Array(4 * 72 * 2 * MAP_ROWS);
  for (let s = 0; s < 2; s++) for (let j = 0; j < MAP_ROWS; j++) for (let i = 0; i < 72; i++) {
    const la = (s ? -1 : 1) * Math.min(89.9, MAP_FROM + 2 * j) * DEG, lo = (5 * i - 180) * DEG;
    out.set(toGeographic(data, [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)]), 4 * ((s * MAP_ROWS + j) * 72 + i));
  }
  return out;
}
