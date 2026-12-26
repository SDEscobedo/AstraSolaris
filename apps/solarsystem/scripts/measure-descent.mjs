#!/usr/bin/env node
// Time between frames, and pictures, during the descent to Launch Complex 39B (issue #241, docs/ground-tiles.md).
//
//   node scripts/measure-descent.mjs <site folder> [options]
//     <site folder>     a built site (dist/ after `pnpm build`), served from here
//     slow=6            Chrome's processor slowdown (1)
//     tiles=0           without the ground tiles: their files are refused
//     size=1920x1080    of the page
//     gpu=gl            Chrome's --use-angle: gl, vulkan, or swiftshader for drawing by the processor
//     date=...          simulation time, UTC (2026-06-21T16:00:00)
//     runs=1            descents one after another
//     pictures=<folder> instead of measuring, pictures at 400, 50, 10 and 2 km and at the end
//     every=<folder>,<from s>,<to s>,<step ms>   pictures one after another in a part of the flight
//     view=<command;command>   run these commands instead of the descent, and take one picture (with pictures=)
//
// Needs Playwright and Chrome, which are not project dependencies: PLAYWRIGHT_MODULE names Playwright's entry
// file, CHROME the browser (/usr/bin/google-chrome). Not part of `pnpm test`.
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';

const root = process.argv[2], option = Object.fromEntries(process.argv.slice(3).map((a) => { const i = a.indexOf('='); return [a.slice(0, i), a.slice(i + 1)]; }));
if (!root) { console.error('usage: node scripts/measure-descent.mjs <site folder> [slow=6] [tiles=0] [pictures=folder] ...'); process.exit(2); }
const loaded = await import(process.env.PLAYWRIGHT_MODULE || 'playwright'), chromium = loaded.chromium || loaded.default.chromium;
const [width, height] = (option.size || '1920x1080').split('x').map(Number), slow = Number(option.slow || 1), folder = option.pictures || (option.every || '').split(',')[0];
const types = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.jpg': 'image/jpeg', '.png': 'image/png' };
const server = createServer(async (q, r) => {
  try {
    const data = await readFile(join(root, normalize(decodeURIComponent(new URL(q.url, 'http://x').pathname))));
    r.writeHead(200, { 'content-type': types[extname(q.url.split('?')[0])] || 'application/octet-stream' }); r.end(data);
  } catch { r.writeHead(404); r.end(); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true,
  args: ['--use-angle=' + (option.gpu || 'gl'), '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
if (folder) await mkdir(folder, { recursive: true });
let bad = 0;

for (let run = 0; run < Number(option.runs || 1); run++) {
  const page = await browser.newPage({ viewport: { width, height } });
  page.on('pageerror', (e) => { bad++; console.log('PAGE ERROR', e.message); });
  page.on('console', (m) => { if (m.type() === 'error' && !/ERR_FAILED|404/.test(m.text())) { bad++; console.log(m.text().slice(0, 1500)); } });
  await page.route(/googletagmanager|google-analytics|celestrak/, (r) => r.abort());
  if (option.tiles === '0') await page.route(/ground-tiles/, (r) => r.abort());
  await page.goto(`http://127.0.0.1:${server.address().port}/app/solarsystem.html?date=${option.date || '2026-06-21T16:00:00'}`);
  await page.waitForFunction(() => typeof app !== 'undefined' && app.SceneState && app.CommandExecute('goto Earth').includes('Traveling'), null, { timeout: 120000 });
  await page.waitForTimeout(9000);
  await page.evaluate(() => app.CommandExecute('hide orbits'));
  if (run === 0) console.log(await page.evaluate(() => {
    const gl = [...document.querySelectorAll('canvas')].map((c) => c.getContext('webgl2')).find(Boolean), e = gl.getExtension('WEBGL_debug_renderer_info');
    return gl.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
  }), `${width}x${height}, processor ${slow}x slower, tiles ${option.tiles === '0' ? 'off' : 'on'}`);
  const cdp = await page.context().newCDPSession(page);
  const loop = () => page.evaluate(() => { let best = 1e9; for (let k = 0; k < 5; k++) { const t = performance.now(); let x = 0; for (let i = 0; i < 2e7; i++) x += Math.sqrt(i); best = Math.min(best, performance.now() - t + (x < 0)); } return best; });
  const fast = await loop();
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: slow });
  if (slow !== 1) console.log(`  the same calculation takes ${(await loop() / fast).toFixed(1)} times as long`);
  const bare = 'body *:not(canvas){visibility:hidden!important}canvas{visibility:visible!important}iframe,textarea,pre{display:none!important}';
  if (folder) await page.addStyleTag({ content: bare });

  if (option.view) {
    for (const c of option.view.split(';')) { await page.evaluate((k) => app.CommandExecute(k), c); await page.waitForTimeout(8000); }
    await page.screenshot({ path: join(folder, 'view.png') });
  } else if (folder) {
    await page.evaluate(() => app.CommandExecute('goto LC-39B'));
    const shot = async (seconds, name) => {
      await page.waitForFunction((t) => { const s = app.GroundState(); return (s.time !== null && s.time >= t) || !s.flying; }, seconds, { polling: 'raf', timeout: 300000 });
      const data = await page.evaluate(() => { const c = [...document.querySelectorAll('canvas')].find((x) => x.getContext('webgl2')); return [c.toDataURL('image/jpeg', 0.92), app.GroundState()]; });
      await writeFile(join(folder, name + '.jpg'), Buffer.from(data[0].split(',')[1], 'base64'));
      console.log(name, 'at', data[1].time === null ? 'the end' : data[1].time.toFixed(2) + ' s', 'drawn', data[1].drawn, 'waiting', data[1].waiting, 'detail', data[1].detail.toFixed(2));
    };
    if (option.pictures) {
      const { descentAt, descentPoint, frameAt, PAD, AIM_KM, GROUND_RADIUS_KM } = await import('../src/ground-tiles.mjs');
      const frame = frameAt(PAD.lat, PAD.lon), altitude = (t) => Math.hypot(...descentPoint(descentAt(t), frame, AIM_KM)) - GROUND_RADIUS_KM - PAD.highKm;
      for (const km of [400, 50, 10, 2]) { let t = 0; while (altitude(t) > km) t += 0.01; await shot(t, km + 'km'); }
      await shot(1000, 'arrival');
      await page.waitForTimeout(3000);
      await shot(1000, 'end');
    } else {
      const [, from, to, step] = option.every.split(',').map(Number);
      for (let t = from, i = 0; t <= to; t += step / 1000, i++) await shot(t, String(i).padStart(3, '0'));
    }
  } else {
    const result = await page.evaluate(() => new Promise((done) => {
      const frames = [], before = performance.now(); let last = null, began = null;
      app.CommandExecute('goto LC-39B');
      let work = 0;
      const tick = (now) => {
        // Time from the start of the previous frame's work to the end of its script, by a message sent after it.
        const s = app.GroundState(), channel = new MessageChannel();
        channel.port1.onmessage = () => { work = performance.now() - now; };
        channel.port2.postMessage(0);
        if (s.time !== null) { if (last !== null) frames.push([now - last, s.time, s.drawn, s.detail, work]); else began = now; last = now; }
        else if (last !== null) return done({ frames, waited: began - before, seconds: (now - began) / 1000, state: s });
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }));
    const f = result.frames.slice(1), sorted = f.map((x) => x[0]).sort((a, b) => a - b), q = (p) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))].toFixed(1);
    const over = f.filter((x) => x[0] > 25);
    console.log(`run ${run + 1}: ${f.length} frames in ${result.seconds.toFixed(1)} s after ${(result.waited / 1000).toFixed(1)} s of loading; median ${q(0.5)} p95 ${q(0.95)} p99 ${q(0.99)} longest ${q(1)} ms; over 25 ms: ${over.length} (${(100 * over.length / f.length).toFixed(2)} %), over 50 ms: ${f.filter((x) => x[0] > 50).length}`);
    const work = f.map((x) => x[4]).sort((a, b) => a - b), w = (p) => work[Math.min(work.length - 1, Math.floor(work.length * p))].toFixed(1);
    console.log(`  work of the page in a frame: median ${w(0.5)} p95 ${w(0.95)} p99 ${w(0.99)} longest ${w(1)} ms`);
    console.log(`  most tiles drawn ${Math.max(...f.map((x) => x[2]))}, least detail ${Math.min(...f.map((x) => x[3])).toFixed(2)}, files ${result.state.files}, ${(result.state.bytes / 1e6).toFixed(2)} MB, setup ${result.state.setupMs.toFixed(0)} ms`
      + (over.length ? '\n  late frames, ms at s: ' + over.slice(0, 24).map((x) => x[0].toFixed(0) + '@' + x[1].toFixed(1)).join(' ') : ''));
  }
  await page.close();
}
await browser.close();
server.close();
process.exit(bad ? 1 : 0);
