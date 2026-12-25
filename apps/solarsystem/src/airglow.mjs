// Representative nightglow columns. Sources and spectral approximations are in docs/lighting.md.
import { AIR_TOP_RADIUS_KM, EARTH_RADIUS_KM, lookupTransmittance, transmittanceToTop } from './atmosphere.mjs';
import { WHITE_CD } from './photometry.mjs';

const EDGE = Math.exp(-8);
// Integral of exp(-z²/2) − exp(-8) from −4 to 4.
const AREA = Math.sqrt(2 * Math.PI) * 0.9999366575163338 - 8 * EDGE;
const SIGMA_PER_FWHM = 1 / Math.sqrt(-8 * Math.log((1 + EDGE) / 2));
const NODES = [0.1834346424956498, 0.5255324099163290, 0.7966664774136267, 0.9602898564975363];
const WEIGHTS = [0.3626837833783620, 0.3137066458778873, 0.2223810344533745, 0.1012285362903763];
// PALACE v1.0, climatological zenith above the atmosphere, 100 sfu.
// Height, FWHM (km), photons (R over 360–830 nm), and CIE XYZ in photometric units.
export const AIRGLOW = [
  [81, 10, 267.0548258, 1.297210533e-05, 1.110439365e-05, 3.63237788e-06],
  [87, 10, 2197.1763995, 1.959541134e-05, 1.21945206e-05, 7.941081435e-07],
  [88, 10, 1249.217144, 7.128430905e-05, 6.245013574e-05, 2.044400212e-05],
  [92, 10, 36.4538412, 6.818980386e-06, 5.105730811e-06, 7.539870514e-09],
  [94, 10, 6819.5945038, 8.735923566e-06, 1.007711868e-05, 2.984269915e-05],
  [97, 10, 162.6681671, 1.760922994e-05, 3.143130132e-05, 1.440222721e-07],
  [250, 100, 166.7290038, 1.701697652e-05, 7.382761652e-06, 4.971900011e-08],
  [300, 100, 19.7752102, 2.988115744e-07, 2.552029994e-07, 1.436853197e-07]
].map(([height, width, rayleighs, x, y, z]) => {
  const radius = EARTH_RADIUS_KM + height, sigma = width * SIGMA_PER_FWHM;
  // Keep signed RGB until emissions have been added. Clipping isolated wavelengths destroys XYZ.
  const rgb = [3.2406 * x - 1.5372 * y - 0.4986 * z, -0.9689 * x + 1.8758 * y + 0.0415 * z,
    0.0557 * x - 0.2040 * y + 1.0570 * z].map(c => c / WHITE_CD);
  return { height, width, rayleighs, xyz: [x, y, z], radius, sigma, low: radius - 4 * sigma,
    high: radius + 4 * sigma, rgb };
});

// PALACE v1.0 palace_var.fits, rI_Or, month × local hour (18:30–05:30).
export const PALACE_RED = [
  [0.9128665, 0.7129456, 0.4678949, 0.3182773, 0.2333418, 0.4050484, 0.7453222, 1.0325991, 0.8829217, 0.6613594, 0.6111576, 0.6138871],
  [1.7753497, 1.5458653, 1.2094594, 0.847008, 0.6681387, 0.7105172, 0.9871526, 1.3628186, 1.3319383, 0.9138213, 0.6609335, 0.6021665],
  [2.2855783, 2.102639, 1.7606167, 1.4832226, 1.212607, 1.1140695, 1.181878, 1.3961055, 1.527392, 1.0766008, 0.6492354, 0.5330998],
  [2.4218612, 2.3285813, 1.9950992, 1.8760715, 1.7204289, 1.3954731, 1.1483163, 1.0833921, 1.1026959, 0.8714774, 0.5163566, 0.4337219],
  [2.3591561, 2.1506763, 1.632911, 1.6062322, 1.5024171, 1.1275618, 0.820407, 0.7199779, 0.6993298, 0.6266307, 0.4302057, 0.3754804],
  [2.2360382, 1.8929251, 1.2388113, 1.0714903, 0.9737446, 0.7500815, 0.5365097, 0.4104145, 0.4072853, 0.4201147, 0.3638571, 0.3195387],
  [2.3127778, 1.8895217, 1.2592574, 1.0108533, 0.9128795, 0.7448493, 0.54018, 0.4617449, 0.4499734, 0.4518814, 0.3377123, 0.2872258],
  [2.45029, 2.3484392, 1.7092826, 1.2924484, 1.1451631, 0.9813271, 0.8812895, 0.7775397, 0.7652711, 0.6089903, 0.3955202, 0.3260668],
  [2.2804265, 2.2729831, 1.8047324, 1.3910816, 1.1219472, 1.0130607, 0.9627531, 1.0545865, 1.0392107, 0.740839, 0.4612884, 0.3872742],
  [1.9516811, 1.783482, 1.5180551, 1.0425664, 0.6819706, 0.6650035, 0.8268992, 1.2549305, 1.2989113, 0.8361887, 0.5943274, 0.4702606],
  [1.425615, 1.2086105, 0.8464142, 0.4975399, 0.3373252, 0.3603076, 0.5563868, 0.9658512, 0.9495549, 0.7292005, 0.6173008, 0.5571792],
  [0.9185877, 0.5992928, 0.3989849, 0.2538944, 0.1900349, 0.259307, 0.4640196, 0.681471, 0.6418825, 0.5533698, 0.5546444, 0.570411]
];
const RED_NIGHT = PALACE_RED.map(row => {
  const mean = row.reduce((sum, v) => sum + v, 0) / row.length;
  return row.map(v => v / mean);
});

export function redMonth(ms) {
  const time = new Date(ms), y = time.getUTCFullYear(), m = time.getUTCMonth();
  const center = (month) => (Date.UTC(y, month, 1) + Date.UTC(y, month + 1, 1)) / 2;
  const a = ms < center(m) ? m - 1 : m;
  return (a + 12) % 12 + (ms - center(a)) / (center(a + 1) - center(a));
}

export function redFactor(month, hours) {
  const h = ((hours + 12) % 24 + 24) % 24 - 12;
  const m = Math.floor(month), f = month - m;
  function sample(row) {
    if (Math.abs(h) > 6) {
      const t = (h < 0 ? h + 18 : h - 6) / 12;
      return row[11] + (row[0] - row[11]) * t * t * (3 - 2 * t);
    }
    const x = Math.max(0, Math.min(11, h + 5.5)), i = Math.min(10, Math.floor(x));
    return row[i] + (row[i + 1] - row[i]) * (x - i);
  }
  return (1 - f) * sample(RED_NIGHT[m % 12]) + f * sample(RED_NIGHT[(m + 1) % 12]);
}

export const AIRGLOW_TOP_KM = Math.max(...AIRGLOW.map(layer => layer.high)) - EARTH_RADIUS_KM;
export const AIRGLOW_BOUND = AIRGLOW.reduce((sum, layer) => sum + Math.max(...layer.rgb) *
  2 * Math.sqrt(layer.high ** 2 - layer.low ** 2) / (AREA * layer.sigma) *
  (layer.height >= 200 ? Math.max(...RED_NIGHT.flat()) : 1), 0);

export function airglowDensity(layer, altitude) {
  const z = (altitude - layer.height) / layer.sigma;
  return Math.max(0, Math.exp(-0.5 * z * z) - EDGE) / (AREA * layer.sigma);
}

export function airglowColumn(layer, impact, start, round = x => x, weight = () => 1) {
  const n2 = round(impact * impact);
  const root = r => round(Math.sqrt(Math.max(0, round(round(r * r) - n2))));
  const outer = root(layer.high), inner = root(layer.low);
  const end = impact < EARTH_RADIUS_KM && start < 0 ? -root(EARTH_RADIUS_KM) : outer;
  function part(a, b) {
    if (b <= a) return 0;
    const mid = round(round(a + b) * 0.5), half = round(round(b - a) * 0.5);
    const sample = x => {
      const r = round(Math.sqrt(round(n2 + round(x * x))));
      const z = round(round(r - round(layer.radius)) / round(layer.sigma));
      return round(Math.max(0, round(round(Math.exp(round(round(-0.5 * z) * z))) - round(EDGE))) * weight(x, r));
    };
    let sum = 0;
    NODES.forEach((node, i) => {
      const offset = round(half * round(node));
      sum = round(sum + round(round(WEIGHTS[i]) * round(sample(round(mid - offset)) + sample(round(mid + offset)))));
    });
    return round(round(half * sum) / round(AREA * layer.sigma));
  }
  return round(part(Math.max(-outer, start), Math.min(-inner, end)) +
    part(Math.max(inner, start), Math.min(outer, end)));
}

const LOW = AIRGLOW.filter(layer => layer.height < 200);
const HIGH = AIRGLOW.filter(layer => layer.height >= 200);
const SPLIT = EARTH_RADIUS_KM - 64, COARSE = 256;
export const AIRGLOW_TABLE_WIDTH = COARSE + 1153;
export const AIRGLOW_TABLE_HEIGHT = 17;
const TABLE_SCALE = 1e8;

export function buildAirglowTable(air) {
  const out = new Float32Array(AIRGLOW_TABLE_WIDTH * AIRGLOW_TABLE_HEIGHT * 4);
  for (let i = 0; i < AIRGLOW_TABLE_WIDTH; i++) {
    const impact = i < COARSE ? SPLIT * i / COARSE : SPLIT + (i - COARSE) / 2;
    for (const [group, layers] of [LOW, HIGH].entries()) for (const layer of layers) {
      if (impact >= layer.high) continue;
      for (let channel = 0; channel < 3; channel++) {
        const through = (x, r) => r >= AIR_TOP_RADIUS_KM ? 1 : lookupTransmittance(air, r, Math.abs(x) / r)[channel];
        // Outgoing half-chord, with transmission toward its outer edge or its tangent.
        const near = airglowColumn(layer, impact, 0, x => x, through);
        out[(2 * group * AIRGLOW_TABLE_WIDTH + i) * 4 + channel] += layer.rgb[channel] * near * TABLE_SCALE;
        if (impact >= EARTH_RADIUS_KM) {
          const far = airglowColumn(layer, impact, 0, x => x, (x, r) => 1 / Math.max(1e-8, through(x, r)));
          out[((2 * group + 1) * AIRGLOW_TABLE_WIDTH + i) * 4 + channel] += layer.rgb[channel] * far * TABLE_SCALE;
        }
      }
    }
  }
  for (let m = 0; m <= 12; m++) {
    const row = RED_NIGHT[m % 12], offset = (4 + m) * AIRGLOW_TABLE_WIDTH * 4;
    row.forEach((value, i) => { out[offset + i * 4] = value; });
    // A second copy of the end points lets daytime use one interpolated read too.
    out[offset + 12 * 4] = row[11];
    out[offset + 13 * 4] = row[0];
  }
  return out;
}

const f = x => x.toExponential(10);
export const AIRGLOW_GLSL = `
float agRoot( float r, float n2 ) { return sqrt( max( 0.0, r * r - n2 ) ); }

// Optical depth from a point on one half of the ray to that half's outer boundary.
vec3 agOut( float x, float n2 ) {
    float r = sqrt( n2 + x * x );
    if ( r >= AIR_TOP ) return vec3( 1.0 );
    return airToTop( max( AIR_R, r ), abs( x ) / r );
}
float agDensity( float x, float n2, float radius, float sigma ) {
    float z = ( sqrt( n2 + x * x ) - radius ) / sigma;
    return max( 0.0, exp( -0.5 * z * z ) - ${f(EDGE)} );
}
vec3 agSample( float x, float n2, float start, vec3 cam, vec3 across, float radius, float sigma ) {
    vec3 at = agOut( x, n2 );
    vec3 through = x <= 0.0 ? at / cam : ( start >= 0.0 ? cam / max( at, vec3( 1e-8 ) ) :
        across / max( at * cam, vec3( 1e-8 ) ) );
    return agDensity( x, n2, radius, sigma ) * min( through, vec3( 1.0 ) );
}
vec3 agPart( float a, float b, float n2, float start, vec3 cam, vec3 across, float radius, float sigma ) {
    if ( b <= a ) return vec3( 0.0 );
    float mid = ( a + b ) * 0.5;
    float span = ( b - a ) * 0.5;
    vec3 sum = vec3( 0.0 );
    ${NODES.map((node, i) => `sum += ${f(WEIGHTS[i])} * (
        agSample( mid - span * ${f(node)}, n2, start, cam, across, radius, sigma ) +
        agSample( mid + span * ${f(node)}, n2, start, cam, across, radius, sigma ) );`).join('\n    ')}
    return span * sum;
}
vec3 agShell( float low, float high, vec3 perKm, float radius, float sigma, float n2, float start, float end, vec3 cam, vec3 across, float nearFactor, float farFactor ) {
    float outer = agRoot( high, n2 ); float inner = agRoot( low, n2 );
    return perKm * ( nearFactor * agPart( max( -outer, start ), min( -inner, end ), n2, start, cam, across, radius, sigma )
                  + farFactor * agPart( max( inner, start ), min( outer, end ), n2, start, cam, across, radius, sigma ) );
}
// The products are far below what 16-bit floats hold, and samplers are lowp by default.
uniform highp sampler2D agColumns;
uniform float agMonth;
float agRed( vec3 p ) {
    vec2 xy = p.xz; vec2 sun = airSun.xz;
    vec2 angle = vec2( -dot( xy, sun ), sun.x * xy.y - sun.y * xy.x );
    if ( dot( angle, angle ) < 1e-12 ) return 1.0;
    float h = atan( angle.y, angle.x ) * ( 12.0 / PI );
    float x = clamp( h + 5.5, 0.0, 11.0 );
    if ( abs( h ) > 6.0 ) x = 12.0 + smoothstep( 6.0, 18.0, h < 0.0 ? h + 24.0 : h );
    float factor = texture2D( agColumns, vec2( ( x + 0.5 ) / ${f(AIRGLOW_TABLE_WIDTH)},
        ( agMonth + 4.5 ) / ${f(AIRGLOW_TABLE_HEIGHT)} ) ).r;
    // The concept of a daily sunset and sunrise breaks down at the poles.
    return mix( 1.0, factor, smoothstep( 0.0, sin( radians( 23.44 ) ), length( xy ) / length( p ) ) );
}
vec3 agTable( float impact, float row ) {
    float i = impact < ${f(SPLIT)} ? impact * ${f(COARSE / SPLIT)} : ${f(COARSE)} + 2.0 * ( impact - ${f(SPLIT)} );
    return texture2D( agColumns, vec2( ( i + 0.5 ) / ${f(AIRGLOW_TABLE_WIDTH)}, ( row + 0.5 ) / ${f(AIRGLOW_TABLE_HEIGHT)} ) ).rgb / ${f(TABLE_SCALE)};
}
vec3 agLight( vec3 p, vec3 d ) {
    float b = dot( p, d );
    vec3 nearest = p - b * d;
    float n2 = dot( nearest, nearest );
    float start = b - length( p - airCam );
    float end = n2 < AIR_R * AIR_R && start < 0.0 ? -agRoot( AIR_R, n2 ) : agRoot( AIR_R + ${f(AIRGLOW_TOP_KM)}, n2 );
    vec3 cam = max( agOut( start, n2 ), vec3( 1e-8 ) );
    vec3 tangent = start < 0.0 && n2 >= AIR_R * AIR_R ? agOut( 0.0, n2 ) : vec3( 1.0 );
    vec3 across = tangent * tangent;
    float impact = sqrt( n2 );
    vec3 sum = vec3( 0.0 );
    ${[LOW, HIGH].map((layers, group) => `
    ${group ? `float midRed = agRoot( AIR_R + 250.0, n2 );
    vec3 center = p - d * b;
    float redNear = agRed( center + d * max( start, -midRed ) );
    float redFar = n2 >= AIR_R * AIR_R ? agRed( center + d * max( start, midRed ) ) : 1.0;` : ''}
    if ( start < 0.0 && start <= -agRoot( ${f(Math.max(...layers.map(layer => layer.high)))}, n2 ) ) {
        sum += agTable( impact, ${f(2 * group)} ) ${group ? "* redNear" : ""};
        if ( n2 >= AIR_R * AIR_R ) sum += across * agTable( impact, ${f(2 * group + 1)} ) ${group ? "* redFar" : ""};
    } else {
        sum += ${layers.map(layer => `agShell( ${f(layer.low)}, ${f(layer.high)},
            vec3( ${layer.rgb.map(c => f(c / (AREA * layer.sigma))).join(', ')} ), ${f(layer.radius)}, ${f(layer.sigma)}, n2, start, end, cam, across, ${group ? "redNear, redFar" : "1.0, 1.0"} )`).join(' +\n        ')};
    }`).join('\n')}
    return max( vec3( 0.0 ), sum );
}
`;

// Irradiance divided by pi (unit Lambertian reflectance), for the same clear air.
export function airglowReflection(radius = EARTH_RADIUS_KM) {
  const rgb = [0, 0, 0];
  for (let i = 0; i < 64; i++) {
    const mu = (i + 0.5) / 64, n = radius * Math.sqrt(1 - mu * mu);
    const through = transmittanceToTop(radius, mu, 80);
    for (const layer of AIRGLOW) {
      const column = airglowColumn(layer, n, radius * mu);
      for (let c = 0; c < 3; c++) rgb[c] += layer.rgb[c] * column * through[c] * 2 * mu / 64;
    }
  }
  return rgb;
}
