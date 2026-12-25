// Checks of Earth's atmosphere glow (issue #206, src/atmosphere.mjs, docs/lighting.md).
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as A from '../src/atmosphere.mjs';
import { monteCarlo, seeded } from './air-monte-carlo.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const FIX = JSON.parse(await readFile(join(ROOT, 'test/fixtures/atmosphere-source.json'), 'utf8'));
const R = A.EARTH_RADIUS_KM, TOP = A.AIR_TOP_RADIUS_KM, RAD = Math.PI / 180;
let failures = 0;
async function check(name, fn) {
  try { await fn(); console.log(`  ok   ${name}`); } catch (e) { failures++; console.log(`  FAIL ${name}\n       ${e.message}`); }
}
const close = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a}, expected ${b} within ${tol}`);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** Unit vector to the Sun: elevation (degrees) over the local horizontal, azimuth from the line of sight. */
const sunAt = (azimuth, elevation) => [Math.sin(azimuth * RAD) * Math.cos(elevation * RAD), Math.sin(elevation * RAD), Math.cos(azimuth * RAD) * Math.cos(elevation * RAD)];

console.log("Earth's atmosphere glow (issue #206)");

await check('coefficients: as printed in the source, turned into km and the three wavelengths', () => {
  const s = A.SOURCE, printed = Object.fromEntries(FIX.lines.map((l) => l.replace(';', '').split(' = ')));
  assert.equal(s.rayleigh, Number(printed.kRayleigh)); assert.equal(s.rayleighScaleHeightM, Number(printed.kRayleighScaleHeight));
  assert.equal(s.mieScaleHeightM, Number(printed.kMieScaleHeight)); assert.equal(s.mieAngstromBeta, Number(printed.kMieAngstromBeta));
  assert.equal(s.mieAlbedo, Number(printed.kMieSingleScatteringAlbedo)); assert.equal(s.mieG, Number(printed.kMiePhaseFunctionG));
  assert.equal(s.groundAlbedo, Number(printed.kGroundAlbedo)); assert.equal(s.dobsonUnit, Number(printed.kDobsonUnit));
  A.WAVELENGTHS_NM.forEach((nm, k) => close(s.ozoneCrossSectionM2[k], ozone(nm), 1e-30, 'ozone at ' + nm));
  // Straight up: scale height x density, and 15 km of ozone at its peak.
  A.transmittanceToTop(R, 1, 2000).forEach((t, k) => close(-Math.log(t), 8 * A.RAYLEIGH_PER_KM[k] + 1.2 * A.MIE_EXT_PER_KM + 15 * A.OZONE_PER_KM[k], 2e-4, 'depth overhead'));
});

/** Ozone cross section at a wavelength, between the source's 10 nm means (centered 5 nm on). */
function ozone(nm) {
  const x = (nm - 365) / 10, i = Math.floor(x), o = FIX.ozoneCrossSectionM2;
  return o[i] + (o[i + 1] - o[i]) * (x - i);
}

await check('the three wavelengths give the colors of the whole spectrum seen by the eye (CIE 1931)', () => {
  const L = [...Array(41).keys()].map((i) => 380 + 10 * i), sun = (l) => FIX.solarIrradiance[(l - 360) / 10], M = FIX.xyzToSrgb;
  // Weight of each wavelength in linear sRGB, with the Sun as white.
  let W = L.map((l) => { const c = 4 * (l - 360) / 5; assert.equal(FIX.cie1931[c], l); const x = [1, 2, 3].map((k) => FIX.cie1931[c + k] * sun(l)); return [0, 1, 2].map((r) => dot(M.slice(3 * r, 3 * r + 3), x)); });
  const sum = [0, 1, 2].map((r) => W.reduce((a, w) => a + w[r], 0)); W = W.map((w) => w.map((v, r) => v / sum[r]));
  const rayleigh = (l) => 1000 * A.SOURCE.rayleigh * (l / 1000) ** -4, o3 = (l) => 1000 * ozone(Math.min(l, 824)) * A.SOURCE.ozoneDobson * A.SOURCE.dobsonUnit / A.SOURCE.ozoneWidthM;
  // Columns of molecules, aerosols and ozone along each path, so that every wavelength shares them.
  const lines = [];
  for (const h of [3, 10, 20, 30]) for (const [az, el] of [[90, 60], [90, 0], [90, -3], [30, 0]]) {
    const s = sunAt(az, el), half = Math.sqrt(TOP ** 2 - (R + h) ** 2), n = 160, dt = 2 * half / n, before = [0, 0, 0], steps = [];
    for (let i = 0; i < n; i++) {
      const x = [0, R + h, -half + (i + 0.5) * dt], r = Math.hypot(...x), d = A.densities(r - R), mu = dot(x, s) / r;
      const here = before.map((b, k) => b + d[k] * dt / 2); d.forEach((v, k) => { before[k] += v * dt; });
      if (mu < -Math.sqrt(1 - (R / r) ** 2)) continue;
      const len = -r * mu + Math.sqrt(TOP ** 2 - r * r * (1 - mu * mu));
      for (let j = 0; j < 60; j++) { const t = (j + 0.5) * len / 60; A.densities(Math.sqrt(r * r + t * t + 2 * r * mu * t) - R).forEach((v, k) => { here[k] += v * len / 60; }); }
      steps.push([d[0] * dt, d[1] * dt, here]);
    }
    const nu = s[2], pr = A.rayleighPhase(nu), pm = A.miePhase(nu);
    lines.push((l) => steps.reduce((a, [m, e, c]) => a + Math.PI * (rayleigh(l) * m * pr + A.MIE_SCA_PER_KM * e * pm) * Math.exp(-rayleigh(l) * c[0] - A.MIE_EXT_PER_KM * c[1] - o3(l) * c[2]), 0));
  }
  const screen = (x) => { const c = Math.min(1, Math.max(0, x)); return c < 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055; };
  const eye = lines.map((f) => { const v = L.map(f); return [0, 1, 2].map((r) => screen(v.reduce((a, x, i) => a + x * W[i][r], 0))); });
  const rms = (nm, r) => Math.sqrt(lines.reduce((a, f, i) => a + (screen(f(nm)) - eye[i][r]) ** 2, 0) / lines.length);
  const ours = A.WAVELENGTHS_NM.map(rms), demo = [680, 550, 440].map(rms);
  console.log(`       difference on the screen (0 to 1), red, green, blue: ${ours.map((x) => x.toFixed(3)).join(', ')}; with 680, 550, 440 nm: ${demo.map((x) => x.toFixed(3)).join(', ')}`);
  ours.forEach((x, r) => assert.ok(x < 0.045, 'RGB'[r] + ' ' + x));
  assert.ok(ours[0] < demo[0] / 2, 'red');
});

const table = A.buildTransmittanceTable(), multi = A.buildMultiTable(table);

await check('the sunlight table agrees with the integral it stands for', () => {
  let worst = 0;
  for (const h of [0, 0.5, 3, 8, 20, 45, 80]) for (const mu of [1, 0.6, 0.2, 0.05, 0.01, 0]) {
    const a = A.lookupTransmittance(table, R + h, mu), b = A.transmittanceToTop(R + h, mu, 3000);
    a.forEach((v, k) => { worst = Math.max(worst, Math.abs(v - b[k])); });
  }
  console.log(`       largest difference ${worst.toFixed(4)} of the sunlight`);
  assert.ok(worst < 0.012, String(worst));
});

await check('the table of the haze over the ground and the clouds agrees with the integral', () => {
  const screen = (x) => 255 * (x < 0.0031308 ? 12.92 * x : 1.055 * Math.min(1, x) ** (1 / 2.4) - 0.055);
  for (const h of [0, 0.001 * R]) {
    const surface = A.buildSurfaceTable(table, multi, R + h); let worst = 0;
    for (const view of [88, 41, 11, 2.2, 0.7]) for (const el of [83, 27, 4, -1.5]) for (const az of [4, 77, 171]) {
      const v = view * RAD, want = A.airAlong([0, R + h, 0], [0, -Math.sin(v), Math.cos(v)], sunAt(az, el), { tEnd: 0, steps: 300, sunSteps: 60, multi }).light;
      A.lookupSurface(surface, Math.sin(v), Math.sin(el * RAD), az * RAD).forEach((x, k) => { worst = Math.max(worst, Math.abs(screen(x) - screen(want[k]))); });
    }
    console.log(`       ${h.toFixed(1)} km up: largest difference ${worst.toFixed(1)} of 255 on the screen`);
    assert.ok(worst < 5, String(worst));
  }
});

await check('light along the line of sight agrees with a Monte Carlo of single photons, all orders of scattering', () => {
  const cases = [];
  for (const h of [5, 15, 30]) for (const [az, el] of [[90, 50], [90, 2], [20, -4]]) cases.push([`limb ${h} km, Sun ${el}°`, [0, R + h, 0], [0, 0, 1], sunAt(az, el), {}]);
  for (const [view, el] of [[90, 80], [90, 20], [25, 50]]) cases.push([`ground, seen from ${view}° up, Sun ${el}°`, [0, R, 0], [0, -Math.sin(view * RAD), Math.cos(view * RAD)], sunAt(90, el), { tEnd: 0 }]);
  let worst = 0;
  for (const [name, p, d, sun, o] of cases) {
    const light = A.airAlong(p, d, sun, { ...o, steps: 500, sunSteps: 80, multi }).light;
    for (let k = 0; k < 3; k++) {
      const m = monteCarlo(p.map((v, i) => v - 3000 * d[i]), d, sun, k, 6000, seeded(17 + k), 60, false);
      if (m.mean > 0.01) worst = Math.max(worst, Math.abs(light[k] / m.mean - 1));
      close(light[k], m.mean, 0.06 * m.mean + 3.5 * m.error + 2e-4, `${name}, ${'RGB'[k]}`);
    }
  }
  console.log(`       largest difference ${(100 * worst).toFixed(1)} %, photon noise included`);
});

await check('light: blue rim by day, red low and blue high at sunset, none on the night side, nothing outside the air', () => {
  const rim = A.airAlong([0, R + 15, 0], [0, 0, 1], sunAt(90, 40), { multi }).light;
  assert.ok(rim[2] > 1.5 * rim[1] && rim[1] > rim[0], 'day ' + rim);
  const low = A.airAlong([0, R + 3, 0], [0, 0, 1], sunAt(5, -3), { multi }).light, high = A.airAlong([0, R + 30, 0], [0, 0, 1], sunAt(5, -3), { multi }).light;
  assert.ok(low[0] > 3 * low[2], 'low ' + low); assert.ok(high[2] > 2 * high[0], 'high ' + high);
  A.airAlong([0, R + 10, 0], [0, 0, 1], sunAt(90, -30), { multi }).light.forEach((v) => assert.ok(v < 1e-4, 'night ' + v));
  assert.deepEqual(A.airAlong([0, TOP + 1, 0], [0, 0, 1], sunAt(90, 40)), { light: [0, 0, 0], through: [1, 1, 1] });
  // The phase functions scatter all the light once.
  for (const f of [A.rayleighPhase, A.miePhase]) { let s = 0; for (let i = 0; i < 20000; i++) s += 2 * Math.PI * f(-1 + (i + 0.5) / 10000) / 10000; close(s, 1, 1e-4, 'phase'); }
});

await check('the Sun seen past Earth: white above the air, bluish in the ozone, yellow, orange and red lower down, gone behind the ground', () => {
  const D = 149597870.7, z = -20000, hue = [];
  // A distant camera sees the Sun's center at a tangent height h; the Sun's disk is then about 190 km tall there.
  const seen = (h) => { const c = [0, R + h, z], s = [0, (R + h), D]; return A.sunSeenThroughAir(table, c, s); };
  assert.deepEqual(seen(300).map((v) => +v.toFixed(9)), [1, 1, 1]);
  assert.deepEqual(seen(-300), [0, 0, 0]);
  // Half set: the ground hides the lower half and the air dims the rest. Slices of the disk by height.
  const half = -z * Math.tan(A.SUN_ANGLE), slices = 4000, want0 = [0, 0, 0];
  for (let i = 0; i < slices; i++) {
    const u = (i + 0.5) / slices, w = 4 / Math.PI * Math.sqrt(1 - u * u) / 2 / slices, h = u * half;
    (h < A.AIR_TOP_KM ? A.transmittanceToTop(R + h, 0, 100).map((t) => t * t) : [1, 1, 1]).forEach((t, k) => { want0[k] += w * t; });
  }
  seen(0).forEach((t, k) => close(t, want0[k], 0.02, 'half set'));
  // One line of sight: both halves of the way through the air, against the integral.
  for (const h of [2, 5, 10, 15, 25, 40]) {
    const one = A.lookupTransmittance(table, R + h, 0).map((t) => t * t), want = A.transmittanceToTop(R + h, 0, 3000).map((t) => t * t);
    one.forEach((t, k) => close(t, want[k], 0.02, `height ${h} km`));
    // Below about 15 km the molecules redden it; at 25 km ozone takes more red and green than blue.
    if (h <= 10) assert.ok(want[0] > want[1] && want[1] > want[2], 'redder at ' + h);
    if (h === 25) assert.ok(want[2] > want[0], 'ozone at ' + h);
    const m = Math.max(...want); hue.push(`${h} km ${A.toScreen(want.map((v) => v / m)).map((v) => Math.round(255 * v)).join('/')}`);
  }
  console.log('       color of the Sun by height: ' + hue.join(', '));
  // From the ground: the Sun overhead through the whole air.
  A.sunSeenThroughAir(table, [0, R, 0], [0, R + D, 0]).forEach((t, k) => close(t, A.transmittanceToTop(R, 1)[k], 0.005, 'overhead'));
});

await check('the Sun on the sea: waves of Cox and Munk (1954), as wide as in EPIC images, never more light than arrives', () => {
  // Slope variance fitted to the red channel of 46 EPIC images of the Pacific, 2024 (docs/lighting.md).
  close(A.SEA_SLOPE2, 0.0344, 0.004, 'spread');
  // Share of hidden waves against Smith's exact expression for Gaussian slopes.
  const erfc = (x) => { let s = 0; const n = 4000, d = 8 / n; for (let i = 0; i < n; i++) s += Math.exp(-((x + (i + 0.5) * d) ** 2)) * d; return 2 / Math.sqrt(Math.PI) * s; };
  for (const mu of [0.03, 0.08, 0.15, 0.25, 0.4, 1]) {
    const a = mu / Math.sqrt(Math.max(1e-12, (1 - mu * mu) * A.SEA_SLOPE2));
    close(A.seaSeen(mu), 1 / (1 + (Math.exp(-a * a) / (a * Math.sqrt(Math.PI)) - erfc(a)) / 2), 0.005, 'hidden waves at ' + mu);
  }
  // All reflected light added up over the sky, against the light that arrives (mu of the Sun).
  for (const deg of [0, 40, 70]) {
    const t = deg * Math.PI / 180, sun = [Math.sin(t), 0, Math.cos(t)]; let sum = 0; const N = 300;
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      const mv = (i + 0.5) / N, q = 2 * Math.PI * (j + 0.5) / N, s = Math.sqrt(1 - mv * mv);
      sum += A.seaGlint([0, 0, 1], [s * Math.cos(q), s * Math.sin(q), mv], sun) * mv * 2 / N / N;
    }
    const part = sum / Math.cos(t), flat = [0.0204, 0.0245, 0.133][[0, 40, 70].indexOf(deg)];
    console.log(`       Sun ${deg} deg from overhead: the sea reflects ${(100 * part).toFixed(1)} % (still water ${(100 * flat).toFixed(1)} %)`);
    assert.ok(part > 0.75 * flat && part < 1.25 * flat, 'reflected part at ' + deg);
  }
  assert.ok(A.AIR_GLSL.includes(A.SEA_SLOPE2.toPrecision(9)), 'the shader has the same spread');
});

await check('city lights: none while the Sun is up, full 6 degrees below the horizon, only on the ground', async () => {
  const at = (deg) => A.lampsOn(Math.sin(deg * Math.PI / 180));
  for (const deg of [90, 20, 1, 0]) assert.equal(at(deg), 0);
  close(at(-3), 0.5, 0.01, 'half at 3 degrees'); for (const deg of [-6, -7, -40, -90]) close(at(deg), 1, 1e-12, 'night');
  assert.ok(A.AIR_GLSL.includes(A.LAMPS_ON.toPrecision(9)), 'the shader has the same limit');
  const src = await readFile(join(ROOT, 'src', 'model_constructor.js'), 'utf8');
  assert.ok(src.includes('airCity = airLampLight( texture2D( airLamps, vUv ).rgb );'), 'on the ground');
});

await check('clouds over city lights: spread without gain, weaker with thickness, fixed over the ground', async () => {
  close(A.GLOW_WEIGHTS.reduce((a, b) => a + b), 1, 1e-12, 'sum of the weights');
  assert.equal(A.throughCloud(0), 1); close(A.throughCloud(1), 0.357, 0.001, 'thickest cloud');
  const src = await readFile(join(ROOT, 'src/model_constructor.js'), 'utf8');
  assert.ok(src.includes('airCity = airGlow( vUv, diffuseColor.a );'));
  assert.ok(!/earthAtmos\.rotation/.test(src), 'the glow is looked up at the same place of the lights map: the clouds must not turn');
});

await check('moonlight: full at its mean distance is 1, falls with phase and distance, and only at night', async () => {
  assert.equal(A.moonlight(0, 384400), 1);
  close(A.moonlight(0, 384400 / 2), 4, 1e-9, 'inverse square');
  close(-2.5 * Math.log10(A.moonlight(90, 384400)), 0.026 * 90 + 4e-9 * 90 ** 4, 1e-9, 'half Moon, magnitudes');
  close(A.moonlight(90, 384400), 0.09, 0.005, 'half Moon');
  let last = 2; for (let a = 0; a <= 180; a += 5) { const m = A.moonlight(a, 384400); assert.ok(m < last && m >= 0); assert.equal(m, A.moonlight(-a, 384400)); last = m; }
  assert.ok(A.moonlight(175, 384400) < 1e-3, 'new Moon');
  assert.ok(A.AIR_GLSL.includes('if ( muS < 0.0 && airMoon.w > 0.0 && moonUp > 0.0 )'));
});

await check('the shader uses the same values, on the surface, the clouds and the shell', async () => {
  const src = await readFile(join(ROOT, 'src', 'model_constructor.js'), 'utf8');
  for (const v of [...A.RAYLEIGH_PER_KM, ...A.OZONE_PER_KM, A.MIE_EXT_PER_KM, A.MIE_SCA_PER_KM, R, TOP]) assert.ok(A.AIR_GLSL.includes(v.toPrecision(9)), 'missing ' + v);
  for (const line of ['InstallAirShader(earth, kmPerUnit);', 'InstallAirShader(clouds, kmPerUnit);', 'body.add(CreateAir(Name, Radius));', 'UpdateAtmosphere(scene, camera);']) assert.ok(src.includes(line), line);
});

console.log(failures ? `${failures} atmosphere check(s) failed` : 'All atmosphere checks passed');
process.exit(failures ? 1 : 0);
