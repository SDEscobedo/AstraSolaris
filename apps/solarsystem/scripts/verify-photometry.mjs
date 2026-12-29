// Checks the real brightness and the camera's exposure (issue #217): the units against published values, the
// albedo table against its sources, and the automatic exposure on hand-made views.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as P from '../src/photometry.mjs';
import { BODY_ALBEDO } from '../src/body-albedo.mjs';
import { moonShade } from '../src/eclipse.mjs';
import { parseAlbedo, PLANET_ALBEDO, OTHER_ALBEDO } from './build-albedos.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let failures = 0;
function check(name, fn) {
  try { fn(); console.log(`  ok   ${name}`); }
  catch (error) { failures++; console.error(`  FAIL ${name}\n       ${error.message}`); }
}
const near = (a, b, part, what) => assert.ok(Math.abs(a / b - 1) <= part, `${what}: ${a}, expected ${b}`);

console.log('Real brightness and exposure');

check('units: sunlight, moonlight and the Sun\'s disk have their published brightness', () => {
  assert.ok(P.SUN_LUX > 120000 && P.SUN_LUX < 135000, 'sunlight outside the air, lux: ' + P.SUN_LUX);
  assert.ok(P.SUN_LUX * P.FULL_MOON_LIGHT > 0.2 && P.SUN_LUX * P.FULL_MOON_LIGHT < 0.35, 'full moonlight, lux');
  near(P.SUN_DISK * P.WHITE_CD, 1.9e9, 0.1, 'the Sun\'s disk, cd/m2');
  near(P.toEV(1), 15, 0.02, 'daylight is EV 15 ("sunny 16")');
  near(P.fromEV(P.toEV(0.037)), 0.037, 1e-9, 'EV and back');
});

check('city luminance integrates the published DNB and CIE response tables', () => {
  const { rsr } = JSON.parse(readFileSync(join(ROOT, 'test/fixtures/city-dnb.json')));
  const { cmf } = JSON.parse(readFileSync(join(ROOT, 'test/fixtures/airglow-palace.json')));
  let visual = 0, band = 0, i = 0;
  for (let nm = 360; nm <= 1033; nm++) {
    while (i + 1 < rsr.length - 1 && rsr[i + 1][0] < nm) i++;
    const [lo, a] = rsr[i], [hi, b] = rsr[i + 1];
    const response = nm < lo || nm > hi ? 0 : a + (b - a) * (nm - lo) / (hi - lo);
    const planck = nm ** -5 / Math.expm1(1.438777e7 / (3000 * nm));
    band += planck * response;
    if (nm - 360 < cmf.length) visual += planck * cmf[nm - 360][1];
  }
  near(0.001226757947, 683e-5 * visual / band, 1e-6, 'photopic conversion');
  near(P.LAMP_MAP_LIGHT * P.WHITE_CD, 400 * P.LAMP_CD_PER_RADIANCE, 1e-12, 'map white in cd/m²');
});

check('the Moon\'s brightness by phase follows its magnitudes', () => {
  near(P.moonPhaseFactor(0, moonShade), 1, 1e-9, 'full');
  const half = P.moonPhaseFactor(90, moonShade);
  assert.ok(half > 0.1 && half < 0.6, 'the half Moon is darker than its shading alone: ' + half);
});

check('albedos are those of their sources, and each has one', () => {
  let read = 0;
  for (const [name, b] of Object.entries(BODY_ALBEDO)) {
    assert.ok(b.albedo > 0 && b.albedo < 1.3 && b.gain.every((g) => g > 0), name);
    if (PLANET_ALBEDO[name]) continue;
    if (OTHER_ALBEDO[name]) { assert.equal(b.albedo, OTHER_ALBEDO[name][0], name); continue; }
    if (!b.known) continue;
    assert.equal(b.albedo, parseAlbedo(readFileSync(join(ROOT, b.source), 'utf8')), name); read++;
  }
  const unknown = Object.keys(BODY_ALBEDO).filter((n) => !BODY_ALBEDO[n].known);
  console.log(`       ${read} from stored JPL Horizons responses, ${Object.keys(PLANET_ALBEDO).length + Object.keys(OTHER_ALBEDO).length} from papers and databases; none found: ${unknown.join(', ')}`);
  assert.ok(unknown.every((n) => /^\d+P$/.test(n)), 'only comets lack one');
});

const R = 4.26e-5, view = { forward: [0, 0, -1], angle: 0.8 };
const earth = (r, extra) => Object.assign({ r, radius: R, sun: 1, reflectance: 0.55 }, extra);

check('automatic exposure: daylight on the body in view, whatever its side or place in the picture', () => {
  const day = P.dayExposure(view, [earth([0, 0, -3 * R])]);
  assert.ok(P.toEV(day) > 14.5 && P.toEV(day) < 15.5, 'Earth, EV ' + P.toEV(day));
  near(P.dayExposure(view, [earth([0, 0, -3 * R], { sun: 5 })]) / day, 25, 1e-9, 'five times farther from the Sun');
  near(P.dayExposure(view, [earth([0, 0, -900 * R])]), day, 1e-9, 'far away');
  near(P.dayExposure(view, [earth([2 * R, 0, -3 * R])]), day, 1e-9, 'at the edge');
  near(P.dayExposure(view, [earth([0, 0, -R / 2])]), day, 1e-9, 'very near');
  assert.equal(P.dayExposure(view, [earth([0, 0, 3 * R])]), null, 'behind the camera: nothing to set it by');
  assert.equal(P.dayExposure(view, []), null);
});

check('automatic exposure: no going back and forth while the camera turns from one body to another', () => {
  // Earth ahead and a body like the Moon, five times darker, 100 degrees to the side; the camera turns by it.
  const bodies = [earth([0, 0, -4 * R]), earth([60 * R * Math.sin(1.7), 0, -60 * R * Math.cos(1.7)], { radius: 0.27 * R, reflectance: 0.12 })];
  const seen = [];
  for (let a = 0; a < 1.8; a += 0.01) {
    const e = P.dayExposure({ forward: [Math.sin(a), 0, -Math.cos(a)], angle: 0.8 }, bodies);
    if (e !== null) seen.push(Math.log2(e));
  }
  assert.ok(seen.every((v, i) => i === 0 || v >= seen[i - 1] - 1e-9), 'it changes in one direction only');
  near(seen[seen.length - 1] - seen[0], Math.log2(0.55 / 0.12), 1e-6, 'from one body to the other, in stops');
});

if (failures) { console.error(`${failures} brightness check(s) failed`); process.exit(1); }
console.log('Real brightness verified.');
