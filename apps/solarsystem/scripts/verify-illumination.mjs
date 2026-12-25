#!/usr/bin/env node
// Check the model's sunlight geometry (issue #28) against reference phase data.
//
//   pnpm test   (node scripts/verify-illumination.mjs)
//
// Reference data: test/fixtures/illumination-reference.json, written by
// `node scripts/fetch-illumination.mjs` (queries stored in the fixture):
//   - JPL Horizons observer quantities 10 (Illu%) and 24 (S-T-O phase angle) for the Moon, Venus
//     and Mercury seen from Earth's center and Earth seen from Mars's center, at 31 instants over
//     2000-2030 and at the screenshot instants (docs/lighting.md).
//   - USNO primary Moon phase times (UT, to the minute) for 2001, 2027 and 2030.
// The model is evaluated with the same code the page uses (src/ephemeris.mjs, src/illumination.mjs).
//
// Checks
//   1. The scene's only light is a point light placed at the Sun's center, which is the origin of
//      every body's position chain (all tables are relative to the Sun's center, or to a body
//      that is). No ambient, hemisphere or other light is created by the model code, and the
//      lighting code does not depend on the interface mode.
//   2. Phase angle and illuminated fraction from model positions match Horizons.
//   3. At the USNO New Moon, First Quarter, Full Moon and Last Quarter times the model's
//      geocentric Moon - Sun ecliptic longitude difference is 0, 90, 180 and 270 degrees.
//   4. The expected geometry at the screenshot instants is printed for docs/lighting.md.
//
// Tolerances. Use case: the shape of the lit part of a disk in the interactive model. Horizons
// values are apparent (light-time corrected) and the model is geometric: in the light time
// (under 15 min from Earth) Mercury moves up to about 0.05 deg around the Sun, so phase angles
// are compared to 0.1 deg and lit fractions to 0.1 percentage point. USNO times are rounded to the
// minute (the Moon's elongation changes by about 0.0085 deg per minute) and USNO uses apparent
// longitudes (solar aberration about 0.006 deg), so longitude differences are compared to 0.05 deg.

import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEphemerides, toScene } from '../src/ephemeris.mjs';
import {
  heliocentricState, phaseFromBody, moonSunLongitudeDifference, sunScenePosition, centerBodyName, phaseAngle, positionStatus, combinedPositionStatus,
} from '../src/illumination.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const readJson = async (p) => JSON.parse(await readFile(p, 'utf8'));
const read = (p) => readFile(join(ROOT, p), 'utf8');

const PHASE_TOL_DEG = 0.1;
const ILLU_TOL_PERCENT = 0.1;
const USNO_TOL_DEG = 0.05;

let failures = 0;
const fail = (msg) => { failures++; console.log(`  FAIL ${msg}`); };
const ok = (cond, msg) => { if (cond) console.log(`  ok   ${msg}`); else fail(msg); };
const wrap180 = (d) => Math.abs(((d % 360) + 540) % 360 - 180);

const eph = await loadEphemerides((f) => readJson(join(ROOT, 'data', 'horizons', f)));
const ref = await readJson(join(ROOT, 'test', 'fixtures', 'illumination-reference.json'));
const tdb = (utc) => eph.timeScale.fromUnixMs(Date.parse(utc)).jdTdb;

console.log('1. Light source');
{
  // Every body's position chain ends at the Sun's center (Horizons 500@10).
  const jd = tdb('2026-12-10T00:00:00Z');
  const chains = Object.entries(eph.bodies).map(([name, b]) => {
    let d = b.data, guard = 0;
    const path = [name];
    while (d.center.command !== '500@10' && guard++ < 5) {
      const parent = eph.bodies[centerBodyName(d)];
      if (!parent) return { name, path, ok: false };
      path.push(parent.name);
      d = parent.data;
    }
    return { name, path, ok: d.center.command === '500@10' && heliocentricState(eph, name, jd) !== null };
  });
  const bad = chains.filter((c) => !c.ok);
  ok(bad.length === 0, `all ${chains.length} bodies are positioned relative to the Sun's center (500@10)`
    + (bad.length ? `; not: ${bad.map((c) => c.path.join(' -> ')).join(', ')}` : ''));
  const s = sunScenePosition(toScene, 117274);
  ok(s.every((x) => x === 0), 'the sunlight is placed at the scene origin, the Sun\'s center');

  const model = await read('src/model_constructor.js');
  const lights = model.match(/new\s+THREE\.\w*Light\s*\(/g) || [];
  ok(lights.length === 1 && /PointLight/.test(lights[0]), `the model creates one light, a PointLight (found: ${lights.join(', ') || 'none'})`);
  ok(/new THREE\.PointLight\(\s*0xFFFFFF,\s*1,\s*0,\s*UA\s*\)/.test(model), 'PointLight(color, intensity, distance 0, 1 au where sunlight is 1): uses the positional arguments of the three.js API');
  ok(/sunScenePosition\(toScene, SceneUA\)/.test(model), 'the Sun and its light are placed from sunScenePosition each frame');
  for (const f of ['src/astra.js', 'src/model_constructor.js', 'src/commands.mjs', 'src/illumination.mjs', 'app/solarsystem.html']) {
    const text = await read(f);
    if (/AmbientLight|HemisphereLight|DirectionalLight|SpotLight|RectAreaLight|LightProbe|scene\.environment/.test(text)) fail(`${f} adds another light or environment lighting`);
  }
  ok(true, 'no ambient, hemisphere, directional, spot, area or environment light in the app code');
  // The Sun is the light source: its phase is undefined, not NaN.
  ok(phaseAngle([0, 0, 0], [1, 0, 0]) === null && phaseFromBody(eph, 'Sun', 'Earth', jd) === null
    && phaseAngle([1, 0, 0], [1, 0, 0]) === null && phaseAngle([1, 0, 0], [0, 0, 0]) === 0,
    'phase angle is null (not NaN) for the Sun itself or an observer at the target; 0 seen from the Sun');
  const lightingCode = model + (await read('src/illumination.mjs'));
  ok(!/dataset\.mode|mode\.mjs|getMode|GetMode/.test(lightingCode), 'the lighting code does not read the interface mode');
}

console.log('\n1b. Data status used to label phases (scientific values must be labelled when approximate)');
{
  const inside = tdb('2026-12-10T00:00:00Z'), outside = tdb('2040-01-01T00:00:00Z');
  const st = (n, jd) => positionStatus(eph, n, jd);
  ok(st('Venus', inside).status === 'tabulated' && st('Moon', inside).status === 'tabulated' && st('Sun', inside).status === 'tabulated',
    'inside coverage, Venus, the Moon (via Earth) and the Sun are tabulated');
  const tethys = st('Tethys', inside), tethysOff = st('Tethys', tdb('2020-01-01T00:00:00Z'));
  ok(tethys.status === 'validated' && /Tethys: two-body orbit from Horizons elements, inside its validation window/.test(tethys.notes.join()),
    'Tethys is validated inside its window (two-body elements, issue #87)');
  ok(tethysOff.status === 'approximate' && /Tethys: two-body orbit from Horizons elements at one epoch, outside its validation window/.test(tethysOff.notes.join()),
    'Tethys is approximate at a covered date outside its window');
  ok(combinedPositionStatus([tethys, st('Venus', inside)]).status === 'validated' && combinedPositionStatus([tethys, tethysOff]).status === 'approximate',
    'a validated link does not hide an approximate one');
  ok(st('Io', inside).status === 'tabulated' && st('Io', outside).status === 'approximate',
    'Io uses Horizons tables inside coverage and an approximate orbit outside');
  const venusOut = st('Venus', outside), moonOut = st('Moon', outside);
  ok(venusOut.status === 'approximate' && /Venus: outside data coverage/.test(venusOut.notes.join()), 'Venus in 2040 is approximate (extrapolated)');
  ok(moonOut.status === 'approximate' && /Moon: outside/.test(moonOut.notes.join()) && /Earth: outside/.test(moonOut.notes.join()),
    'the Moon in 2040 is approximate through both the Moon and Earth links');
  ok(st('crown', inside).status === 'unknown' && positionStatus(null, 'Venus', inside).status === 'unknown',
    'objects without ephemeris data, or no loaded data, have unknown status');
}

console.log('\n2. Phase angle and lit fraction against JPL Horizons');
for (const h of ref.horizons) {
  let wa = 0, wk = 0, worstUtc = '';
  for (const s of h.samples) {
    const p = phaseFromBody(eph, h.target, h.observer, tdb(s.utc));
    if (!p) { fail(`${h.target} from ${h.observer}: no model state at ${s.utc}`); continue; }
    const da = Math.abs(p.phaseAngle - s.phaseAngleDeg), dk = Math.abs(100 * p.illuminated - s.illuminatedPercent);
    if (da > wa) { wa = da; worstUtc = s.utc; }
    wk = Math.max(wk, dk);
  }
  const pass = wa <= PHASE_TOL_DEG && wk <= ILLU_TOL_PERCENT;
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${h.target.padEnd(7)} from ${h.observer.padEnd(5)} ${String(h.samples.length).padStart(2)} instants: `
    + `max |Δ phase angle| ${wa.toFixed(4)}° (tol ${PHASE_TOL_DEG}) at ${worstUtc.slice(0, 16)}, max |Δ lit| ${wk.toFixed(4)} % points (tol ${ILLU_TOL_PERCENT})`);
  if (!pass) failures++;
}

console.log('\n3. Moon phases against USNO primary phase times');
{
  const TARGET = { 'New Moon': 0, 'First Quarter': 90, 'Full Moon': 180, 'Last Quarter': 270 };
  for (const y of ref.usno) {
    let worst = 0, worstPhase = '';
    const lit = { 'New Moon': [], 'First Quarter': [], 'Full Moon': [], 'Last Quarter': [] };
    for (const p of y.phases) {
      const jd = tdb(p.utc);
      const e = wrap180(moonSunLongitudeDifference(eph, jd) - TARGET[p.phase]);
      if (e > worst) { worst = e; worstPhase = `${p.phase} ${p.utc.slice(0, 16)}`; }
      lit[p.phase].push(phaseFromBody(eph, 'Moon', 'Earth', jd).illuminated);
    }
    const pass = worst <= USNO_TOL_DEG;
    const range = (a) => `${(100 * Math.min(...a)).toFixed(1)}–${(100 * Math.max(...a)).toFixed(1)} %`;
    console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${y.query.match(/year=(\d+)/)[1]}: ${y.phases.length} phases, max |Δ longitude| ${worst.toFixed(4)}° (tol ${USNO_TOL_DEG}) at ${worstPhase}`);
    console.log(`       lit fraction: New ${range(lit['New Moon'])}, First Quarter ${range(lit['First Quarter'])}, Full ${range(lit['Full Moon'])}, Last Quarter ${range(lit['Last Quarter'])}`);
    if (!pass) failures++;
  }
}

console.log('\n4. Expected geometry at the screenshot instants (docs/lighting.md)');
for (const s of ref.screenshots) {
  const p = phaseFromBody(eph, s.target, s.observer, tdb(s.utc));
  const h = ref.horizons.find((x) => x.target === s.target && x.observer === s.observer).samples.find((x) => Math.abs(Date.parse(x.utc) - Date.parse(s.utc)) < 1000);
  console.log(`  ${s.name.padEnd(19)} ${s.utc.slice(0, 16)} UT  model: phase angle ${p.phaseAngle.toFixed(2)}°, lit ${(100 * p.illuminated).toFixed(2)} %`
    + `  Horizons: ${h.phaseAngleDeg.toFixed(2)}°, ${h.illuminatedPercent.toFixed(2)} %  (${s.note})`);
}

console.log(failures ? `\n${failures} illumination check(s) failed` : '\nIllumination checks passed');
process.exit(failures ? 1 : 0);
