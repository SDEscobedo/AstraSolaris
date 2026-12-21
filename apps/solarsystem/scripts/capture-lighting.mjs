#!/usr/bin/env node
// Screenshots and pixel measurements of the rendered phases (issue #28, docs/lighting.md).
//
//   node scripts/capture-lighting.mjs <base-url> [out-dir]
//     base-url  site root serving app/solarsystem.html and build/astra.js, e.g. a Deploy Preview
//               (https://deploy-preview-<n>--astra-solaris.netlify.app) or a local server
//     out-dir   where to write the JPEG screenshots and lighting-measurements.json
//               (default docs/lighting)
//
// Needs Playwright with Chromium, which is not a project dependency: install it anywhere
// (`npm i playwright && npx playwright install chromium`) and point PLAYWRIGHT_MODULE at its
// entry file if it is not resolvable from this repository. Not part of `pnpm test`.
//
// For each instant in test/fixtures/illumination-reference.json (screenshots): open the page in
// Scientific mode, hold the clock at the instant, run `view <target> from <observer>` through the
// terminal command path, and measure the lit fraction of the target's disk from the canvas
// pixels. The camera then moves (another observer, a different zoom) and the skin switches, to
// show that the lit side follows the Sun and not the camera or the mode.

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEphemerides } from '../src/ephemeris.mjs';
import { phaseFromBody, heliocentricState } from '../src/illumination.mjs';
import { toScene } from '../src/ephemeris.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const base = (process.argv[2] || '').replace(/\/$/, '');
const out = process.argv[3] || join(ROOT, 'docs', 'lighting');
if (!base) { console.error('usage: node scripts/capture-lighting.mjs <base-url> [out-dir]'); process.exit(2); }

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const readJson = async (p) => JSON.parse(await readFile(p, 'utf8'));
const ref = await readJson(join(ROOT, 'test', 'fixtures', 'illumination-reference.json'));
const eph = await loadEphemerides((f) => readJson(join(ROOT, 'data', 'horizons', f)));
const tdb = (utc) => eph.timeScale.fromUnixMs(Date.parse(utc)).jdTdb;
const horizons = (target, observer, utc) => ref.horizons.find((h) => h.target === target && h.observer === observer)
  .samples.find((s) => Math.abs(Date.parse(s.utc) - Date.parse(utc)) < 1000);

const W = 1500, H = 800;

/**
 * Expected screen direction of the Sun seen from the target's center, for a camera on the
 * observer-target line with the scene's +Y (ecliptic north) as its up vector, as `view` sets it.
 * Degrees counterclockwise from screen right.
 */
function sunSideOnScreen(target, observer, jd) {
  const t = toScene(heliocentricState(eph, target, jd).r), o = toScene(heliocentricState(eph, observer, jd).r);
  const unit = (v) => { const n = Math.hypot(...v); return v.map((x) => x / n); };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const f = unit(t.map((x, k) => x - o[k]));
  const right = unit(cross(f, [0, 1, 0])), up = cross(right, f);
  const s = unit(t.map((x) => -x));
  return Math.atan2(dot(s, up), dot(s, right)) * 180 / Math.PI;
}
const angleDiff = (a, b) => Math.abs(((a - b) % 360 + 540) % 360 - 180);

/**
 * Lit fraction of the disk at the screen center, from canvas pixels. A pixel is lit when any
 * channel is above 0: with no ambient light the night side renders exactly black. The disk radius
 * is the one the `view` zoom sets, a quarter of the canvas height (`nominalRadius`); lit pixels
 * are counted out to 3 % beyond it for antialiasing. The radius of the bright limb (99.5th
 * percentile of lit pixel distances) is reported as a cross-check.
 */
async function measure(page, nominalRadius) {
  return page.evaluate((r0) => {
    const gl = document.querySelector('body > canvas');
    const c = document.createElement('canvas');
    c.width = gl.width; c.height = gl.height;
    const ctx = c.getContext('2d');
    ctx.drawImage(gl, 0, 0);
    const scale = gl.width / gl.clientWidth;
    const cx = gl.width / 2, cy = gl.height / 2, rMax = r0 * scale * 1.15;
    const img = ctx.getImageData(Math.floor(cx - rMax), Math.floor(cy - rMax), Math.ceil(2 * rMax), Math.ceil(2 * rMax));
    const dists = [], pts = [];
    let sum = 0;
    for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
      const i = 4 * (y * img.width + x);
      const v = Math.max(img.data[i], img.data[i + 1], img.data[i + 2]);
      sum = (sum * 31 + v) % 1000000007;
      const d = Math.hypot(x + 0.5 - img.width / 2, y + 0.5 - img.height / 2);
      if (v > 0 && d <= rMax) { dists.push(d); pts.push([x + 0.5 - img.width / 2, y + 0.5 - img.height / 2, d]); }
    }
    dists.sort((a, b) => a - b);
    const limb = dists.length ? dists[Math.floor(0.995 * (dists.length - 1))] : 0;
    const r = r0 * scale;
    const lit = dists.filter((d) => d <= r * 1.03).length;
    // Direction from the disk center to the centroid of the lit pixels (degrees, counterclockwise
    // from screen right): the side the light comes from.
    let mx = 0, my = 0, n = 0;
    for (const [x, y, d] of pts) if (d <= r * 1.03) { mx += x; my += y; n++; }
    const litSideDeg = n ? Math.atan2(-my / n, mx / n) * 180 / Math.PI : null;
    return { litPixels: lit, limbRadiusPx: limb / scale, radiusPx: r0, litFraction: lit / (Math.PI * r * r), litSideDeg, checksum: sum };
  }, nominalRadius);
}

async function openAt(browser, utc) {
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => console.log('  page error:', e.message));
  await page.goto(`${base}/app/solarsystem.html?mode=scientific&date=${utc.slice(0, 19)}`, { waitUntil: 'load' });
  await page.waitForFunction(() => ['covered', 'mixed'].includes(document.getElementById('sim_panel').dataset.state), null, { timeout: 120000 });
  // Bodies are created when their textures have loaded; wait until the ones we need exist.
  await page.waitForFunction(() => ['Moon', 'Venus', 'Earth', 'Mars', 'Sun'].every((n) => !/Object not found/.test(app.CommandExecute('target ' + n))), null, { timeout: 120000 });
  await page.waitForTimeout(3000);
  // Hold the clock and set the exact instant (Scientific controls).
  // (Choose the scale first: changing it refills the entry with the current time.)
  await page.click('#sim_hold');
  await page.selectOption('#sim_exact_scale', 'UTC');
  await page.fill('#sim_exact', utc.replace('T', ' ').replace('Z', '').replace(/(:\d\d)$/, '$1.000'));
  await page.click('#sim_exact_set');
  // Orbit lines are display aids that would cross the disk; hide them for the measurement.
  await page.evaluate(() => app.CommandExecute('hide orbits'));
  await page.waitForTimeout(500);
  return page;
}

async function view(page, target, observer) {
  const response = await page.evaluate((c) => app.CommandExecute(c), `view ${target} from ${observer}`);
  await page.waitForTimeout(1200);
  return response.trim();
}

await mkdir(out, { recursive: true });
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const results = { base, captured: new Date().toISOString(), viewport: [W, H], shots: [] };
const nominal = H / 4;

for (const s of ref.screenshots) {
  const page = await openAt(browser, s.utc);
  const jd = tdb(s.utc);
  const entry = { name: s.name, utc: s.utc, note: s.note, views: [] };
  const record = async (label, target, observer, file) => {
    const response = await view(page, target, observer);
    const m = await measure(page, nominal);
    const model = phaseFromBody(eph, target, observer, jd);
    const hz = observer === 'Earth' ? horizons(target, observer, s.utc) : null;
    if (file) await page.screenshot({ path: join(out, file), type: 'jpeg', quality: 85 });
    const sunSide = sunSideOnScreen(target, observer, jd);
    const v = { label, target, observer, response, file: file || null, measured: m,
      model: { phaseAngle: model.phaseAngle, litFraction: model.illuminated, sunSideDeg: sunSide },
      horizons: hz ? { phaseAngle: hz.phaseAngleDeg, litFraction: hz.illuminatedPercent / 100 } : null };
    entry.views.push(v);
    console.log(`  ${s.name} ${label.padEnd(22)} measured lit ${(100 * m.litFraction).toFixed(1)} % (disk ${m.radiusPx.toFixed(0)} px, limb ${m.limbRadiusPx.toFixed(0)} px)`
      + `  model ${(100 * model.illuminated).toFixed(1)} %` + (hz ? `  Horizons ${hz.illuminatedPercent.toFixed(1)} %` : '')
      + (model.illuminated < 0.98 ? `; lit side at ${m.litSideDeg.toFixed(1)}°, Sun at ${sunSide.toFixed(1)}° (Δ ${angleDiff(m.litSideDeg, sunSide).toFixed(1)}°)` : ''));
    return v;
  };

  await record(`${s.target} from ${s.observer}`, s.target, s.observer, `${s.name}.jpg`);
  const scientific = await measure(page, nominal);
  // Same camera in the Normal skin: the canvas must not change.
  await page.click('#mode_normal');
  await page.waitForTimeout(800);
  const normal = await measure(page, nominal);
  await page.screenshot({ path: join(out, `${s.name}-normal.jpg`), type: 'jpeg', quality: 85 });
  entry.skinSwitch = { scientificChecksum: scientific.checksum, normalChecksum: normal.checksum, identical: scientific.checksum === normal.checksum };
  console.log(`  ${s.name} Normal skin, same camera: canvas ${entry.skinSwitch.identical ? 'identical' : 'DIFFERENT'}`);
  await page.click('#mode_scientific');
  // Zoom out by half: the disk shrinks, the lit fraction stays.
  await page.evaluate(() => app.CommandExecute('-zoom'));
  await page.waitForTimeout(1500);
  const zoomed = await measure(page, nominal / 2);
  entry.zoomedOut = { measured: zoomed };
  console.log(`  ${s.name} after -zoom              measured lit ${(100 * zoomed.litFraction).toFixed(1)} % (disk ${zoomed.radiusPx.toFixed(0)} px, limb ${zoomed.limbRadiusPx.toFixed(0)} px)`);
  // Other viewpoints at the same instant: the lit side stays toward the Sun.
  if (s.target === 'Moon') {
    await record('Moon from Mars', 'Moon', 'Mars', `${s.name}-from-mars.jpg`);
    await record('Moon from Sun', 'Moon', 'Sun', null);
  } else {
    await record(`${s.target} from Mars`, s.target, 'Mars', `${s.name}-from-mars.jpg`);
  }
  results.shots.push(entry);
  await page.close();
}

await browser.close();
await writeFile(join(out, 'lighting-measurements.json'), JSON.stringify(results, null, 1) + '\n');
console.log(`wrote ${join(out, 'lighting-measurements.json')}`);
