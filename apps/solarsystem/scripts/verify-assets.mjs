#!/usr/bin/env node
// Issue #115. Texture and mesh provenance, and alignment of the surface maps. Issue #179: Phobos and Deimos models.
//
//  1. Every texture and mesh that the Solar System model loads has a row in docs/assets.md with a
//     source and a licence. A row whose licence is "Not recorded" must be listed under
//     "Open gaps" with the issue that tracks it.
//  2. Every file under app/textures/ and app/models/ has a row (gallery-only and unused files too).
//  3. The maps that scripts/fetch-textures.mjs downloaded or derived still have the recorded
//     SHA-256, so the source written in docs/assets.md is the source of the file in the repository.
//  4. Alignment: maps that do not come from the USGS map server are compared with a USGS map of the
//     same body (360x180 grey previews in test/fixtures/textures/). The longitude shift with the
//     best weighted correlation must be within 2 degrees of zero, and the map must match better as
//     it is than mirrored east-west or turned upside down. Earth's day map is checked with land and
//     sea points instead.
//  5. The model no longer loads the fictional Ceres map.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const APP = join(ROOT, 'app');
const FIXTURES = join(ROOT, 'test', 'fixtures', 'textures');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const sha256 = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');
let checks = 0;
const ok = (msg) => { checks++; console.log('ok - ' + msg); };

// ---------------------------------------------------------------- files the model loads
function modelFiles() {
  const files = new Set();
  for (const csv of ['data/planets_run.csv', 'data/moons_run.csv', 'data/dwarf_planets_run.csv']) {
    for (const m of read(csv).matchAll(/(?:^|,)"?((?:textures|models)\/[^",\r\n]+)"?/gm)) files.add(m[1]);
  }
  for (const src of ['src/model_constructor.js', 'src/astra.js', 'src/station.js']) {
    for (const line of read(src).split('\n')) {
      if (/^\s*\/\//.test(line)) continue;
      for (const m of line.matchAll(/['"](?:\.\/\.\.\/app\/)?((?:textures|models)\/[^'"]+\.(?:jpg|jpeg|png|tif|glb|gltf|stl))['"]/gi)) files.add(m[1]);
    }
  }
  return [...files].sort();
}

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p)); else out.push(relative(APP, p).split('\\').join('/'));
  }
  return out;
}

// ---------------------------------------------------------------- docs/assets.md
function parseAssets() {
  const text = read('docs/assets.md');
  const rows = new Map();
  const table = /\n## Files\n([\s\S]*?)(\n## |$)/.exec(text);
  assert.ok(table, 'docs/assets.md has a "Files" section');
  for (const line of table[1].split('\n')) {
    if (!line.startsWith('| `')) continue;
    const cells = line.split('|').slice(1, -1).map((c) => c.trim());
    const file = /^`([^`]+)`$/.exec(cells[0]);
    if (!file) continue;
    assert.equal(cells.length, 6, 'docs/assets.md row for ' + file[1] + ' has 6 columns');
    assert.ok(!rows.has(file[1]), 'docs/assets.md lists ' + file[1] + ' once');
    rows.set(file[1], { usedBy: cells[1], kind: cells[2], source: cells[3], licence: cells[4], alignment: cells[5] });
  }
  const gaps = /## Open gaps\n([\s\S]*?)(\n## |$)/.exec(text);
  return { rows, gaps: gaps ? gaps[1] : '' };
}

const loaded = modelFiles();
const { rows, gaps } = parseAssets();
assert.ok(loaded.length >= 20, 'found the files the model loads (' + loaded.length + ')');
for (const f of loaded) {
  assert.ok(statSync(join(APP, f)).isFile(), f + ' exists');
  const row = rows.get(f);
  assert.ok(row, 'docs/assets.md has a row for ' + f + ', which the model loads');
  assert.match(row.usedBy, /model/i, f + ': "Used by" names the model');
  assert.ok(row.source.length > 3, f + ' has a source');
  assert.ok(row.licence.length > 3, f + ' has a licence');
  if (/not recorded/i.test(row.licence) || /not recorded/i.test(row.source)) {
    const line = gaps.split('\n').find((l) => l.includes('`' + f + '`'));
    assert.ok(line && /#\d+/.test(line), f + ': a missing source or licence is listed under "Open gaps" with its issue');
  }
}
ok(`all ${loaded.length} textures and meshes the model loads have a source and a licence in docs/assets.md (gaps listed with their issue)`);

const cityManifest = 'textures/city-tiles/manifest.json';
const cityFiles = JSON.parse(readFileSync(join(APP, cityManifest), 'utf8')).tiles;
const cityAssets = new Set(cityFiles.map(tile => 'textures/city-tiles/' + tile.file));
// The ground tiles are listed in their manifest, with one digest for all (scripts/verify-ground.mjs).
for (const [level, x, y] of JSON.parse(readFileSync(join(APP, 'textures/ground-tiles/manifest.json'), 'utf8')).groups) cityAssets.add(`textures/ground-tiles/${level}-${x}-${y}.bin`);
const onDisk = [...walk(join(APP, 'textures')), ...walk(join(APP, 'models')), ...walk(join(APP, 'sounds'))]
  .filter((f) => !/(LICENSE\.txt|README\.md)$/.test(f) && !cityAssets.has(f));
for (const f of onDisk) assert.ok(rows.has(f), 'docs/assets.md lists ' + f);
for (const f of rows.keys()) assert.ok(onDisk.includes(f), 'docs/assets.md lists ' + f + ', which is not in app/');
ok(`docs/assets.md lists every one of the ${onDisk.length} files under app/textures, app/models and app/sounds, and no other`);

// ---------------------------------------------------------------- recorded sources
const sources = JSON.parse(readFileSync(join(FIXTURES, 'sources.json'), 'utf8'));
for (const m of sources.maps) {
  assert.equal(sha256(join(APP, 'textures', m.file)), m.sha256, m.file + ' is the file downloaded from ' + m.query);
  assert.match(m.query, /^https:\/\/planetarymaps\.usgs\.gov\/cgi-bin\/mapserv\?map=.*&bbox=-180,-90,180,90&width=(\d+)&height=(\d+)/, m.file + ': whole-globe request');
  const row = rows.get('textures/' + m.file);
  assert.ok(row && row.source.includes('USGS') && row.source.includes(m.layer), 'docs/assets.md names the USGS layer of ' + m.file);
  assert.ok(loaded.includes('textures/' + m.file), 'the model loads ' + m.file);
  assert.ok(!loaded.includes('textures/' + m.replaces), 'the model no longer loads ' + m.replaces);
}
for (const d of sources.derived) {
  assert.equal(sha256(join(APP, 'textures', d.from)), d.fromSha256, d.from + ' is unchanged');
  assert.equal(sha256(join(APP, 'textures', d.file)), d.sha256, d.file + ' is the file made by: ' + d.command);
}
// Io, Europa, Ganymede and Callisto (issue #244): made by scripts/moon-maps/ from many files, each listed with its SHA-256.
for (const m of sources.made) {
  assert.equal(sha256(join(APP, 'textures', m.file)), m.sha256, m.file + ' is the file made by: ' + m.command);
  const row = rows.get('textures/' + m.file);
  assert.ok(row && row.source.includes('scripts/moon-maps/'), 'docs/assets.md names the scripts that make ' + m.file);
  assert.ok(loaded.includes('textures/' + m.file) && !loaded.includes('textures/' + m.replaces), `the model loads ${m.file} and not ${m.replaces}`);
  for (const f of JSON.parse(read(m.sources)).files) assert.ok(/^[0-9a-f]{64}$/.test(f.sha256) && f.license, f.file + ' has a SHA-256 and a license');
}
for (const m of sources.superseded) assert.equal(sha256(join(APP, 'textures', m.file)), m.sha256, m.file + ' is the file downloaded from ' + m.query);
ok(`${sources.made.length} maps made by scripts/moon-maps/ match their recorded SHA-256; their sources are listed`);
ok(`${sources.maps.length} USGS maps and ${sources.derived.length} derived maps match their recorded SHA-256`);
assert.ok(!loaded.some((f) => /fictional/i.test(f)), 'no fictional map is loaded');
ok('the fictional Ceres map is replaced by the Dawn mosaic');

// ---------------------------------------------------------------- alignment
function readPgm(p) {
  const buf = readFileSync(p);
  const header = buf.toString('latin1', 0, 64).match(/^P5\s+(?:#.*\s+)*(\d+)\s+(\d+)\s+(\d+)\s/);
  assert.ok(header, p + ' is a binary PGM');
  const [w, h] = [+header[1], +header[2]];
  return { w, h, px: buf.subarray(header[0].length, header[0].length + w * h) };
}

/** Weighted correlation of a texture preview (shifted east by `shift` degrees) with a reference. */
function correlation(tex, ref, shift, mirror = false, flip = false) {
  const { w, h } = ref;
  let sw = 0, st = 0, sr = 0;
  const samples = [];
  for (let y = 0; y < h; y++) {
    const lat = 90 - (y + 0.5) * 180 / h;
    if (Math.abs(lat) > 60) continue;
    const wt = Math.cos(lat * Math.PI / 180);
    for (let x = 0; x < w; x++) {
      const r = ref.px[y * w + x];
      if (r <= 3) continue; // no data in the reference
      let tx = ((x - shift) % w + w) % w;
      if (mirror) tx = w - 1 - tx;
      const ty = flip ? h - 1 - y : y;
      const t = tex.px[ty * w + tx];
      samples.push(wt, t, r); sw += wt; st += wt * t; sr += wt * r;
    }
  }
  const mt = st / sw, mr = sr / sw;
  let c = 0, vt = 0, vr = 0;
  for (let i = 0; i < samples.length; i += 3) {
    const [wt, t, r] = [samples[i], samples[i + 1] - mt, samples[i + 2] - mr];
    c += wt * t * r; vt += wt * t * t; vr += wt * r * r;
  }
  return c / Math.sqrt(vt * vr);
}

function bestShift(tex, ref, mirror) {
  let best = { r: -2, shift: 0 };
  for (let s = -180; s < 180; s++) {
    const r = correlation(tex, ref, s, mirror);
    if (r > best.r) best = { r, shift: s };
  }
  return best;
}

for (const a of sources.alignment) {
  assert.equal(sha256(join(APP, 'textures', a.texture)), a.textureSha256,
    a.texture + ' changed since its preview was made; run `node scripts/fetch-textures.mjs --alignment`');
  const tex = readPgm(join(FIXTURES, a.name + '-texture.pgm'));
  assert.deepEqual([tex.w, tex.h], [360, 180], a.name + ' preview is 360x180');
  if (!a.reference) continue;
  const ref = readPgm(join(FIXTURES, a.name + '-reference.pgm'));
  const best = bestShift(tex, ref, false);
  const mirrored = bestShift(tex, ref, true);
  const upsideDown = correlation(tex, ref, best.shift, false, true);
  assert.ok(Math.abs(best.shift) <= 2, `${a.texture}: best longitude shift ${best.shift} deg (limit 2 deg)`);
  assert.ok(best.r >= 0.4, `${a.texture}: correlation ${best.r.toFixed(3)} with USGS ${a.reference.layer} (at least 0.4)`);
  assert.ok(best.r - Math.max(mirrored.r, upsideDown) >= 0.05, `${a.texture}: matches better as it is (${best.r.toFixed(3)}) than mirrored (${mirrored.r.toFixed(3)}) or upside down (${upsideDown.toFixed(3)})`);
  ok(`${a.texture} is aligned with USGS ${a.reference.layer}: best shift ${best.shift} deg, r = ${best.r.toFixed(3)} (mirrored ${mirrored.r.toFixed(3)}, upside down ${upsideDown.toFixed(3)})`);
}

// Earth's day map: deserts are brighter than open ocean at these points (longitude east, latitude).
const LAND = [[10, 23], [45, 22], [133, -25], [105, 43], [22, -23], [-113, 38]];
const SEA = [[-150, 0], [-140, -30], [-30, -30], [80, -30], [170, 30], [-40, 30]];
const earth = readPgm(join(FIXTURES, 'earth-texture.pgm'));
const at = (img, lon, lat, mode) => {
  let x = Math.floor((lon + 180) * img.w / 360), y = Math.floor((90 - lat) * img.h / 180);
  if (mode === 'mirror') x = img.w - 1 - x;
  if (mode === 'shift') x = (x + img.w / 2) % img.w;
  if (mode === 'flip') y = img.h - 1 - y;
  let s = 0;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) s += img.px[(y + dy) * img.w + ((x + dx + img.w) % img.w)];
  return s / 9;
};
const separates = (mode) => Math.min(...LAND.map(([lo, la]) => at(earth, lo, la, mode))) > Math.max(...SEA.map(([lo, la]) => at(earth, lo, la, mode)));
assert.ok(separates(), 'earth_blue_NASA_2.jpg: every land point is brighter than every sea point');
// The Moon's map: the recorded file (its alignment is checked above).
{
  const n = sources.moon, row = rows.get('textures/' + n.file);
  assert.equal(sha256(join(APP, 'textures', n.file)), n.sha256, n.file + ' is the file made by: ' + n.command);
  assert.ok(row && row.source.includes(n.url), 'docs/assets.md gives the address of ' + n.file);
  assert.ok(loaded.includes('textures/' + n.file) && !loaded.includes('textures/' + n.replaces), 'the model loads ' + n.file + ' and not ' + n.replaces);
  ok(n.file + ' is the recorded map');
}
// Earth's city lights: the recorded file, with lights at cities and none at sea or in empty lands.
{
  const n = sources.night, row = rows.get('textures/' + n.file);
  assert.equal(sha256(join(APP, 'textures', n.file)), n.sha256, n.file + ' is the file made by: ' + n.command);
  assert.ok(row && row.source.includes(n.url), 'docs/assets.md gives the address of ' + n.file);
  const night = readPgm(join(FIXTURES, 'earth-night-texture.pgm'));
  const CITIES = [[2.4, 48.9], [31.2, 30.1], [-46.6, -23.6], [-99.1, 19.4], [139.7, 35.7], [-87.7, 41.8], [37.6, 55.8], [28.0, -26.2]];
  const DARK = [...SEA, [10, 23], [-64, -5], [-40, 72], [133, -25], [90, 33]];
  const cities = (mode) => Math.min(...CITIES.map(([lo, la]) => at(night, lo, la, mode))) > 5 * (1 + Math.max(...DARK.map(([lo, la]) => at(night, lo, la, mode))));
  assert.ok(cities(), n.file + ': every city is brighter than every dark place');
  for (const mode of ['mirror', 'shift', 'flip']) assert.ok(!cities(mode), 'the city test fails when the map is ' + mode + 'ed');
  ok(n.file + ' is the recorded map, with the lights at the cities');
}
for (const mode of ['mirror', 'shift', 'flip']) assert.ok(!separates(mode), 'the land and sea test fails when the map is ' + mode + 'ed, so it checks alignment');
ok('earth_blue_NASA_2.jpg has longitude 0 at the centre, east to the right and north up (6 land and 6 sea points)');

// ---------------------------------------------------------------- NASA files (issue #179)
// Files identified as NASA downloads: the same SHA-256 as the download, or (derived) a recorded
// pixel comparison with it.
for (const n of sources.nasa || []) {
  assert.match(n.url, /^https:\/\/assets\.science\.nasa\.gov\//, n.file + ': NASA download address');
  assert.equal(sha256(join(APP, 'textures', n.file)), n.sha256, n.file + ' is the file at ' + n.url);
  for (const f of [n.file, ...(n.derived || []).map((d) => d.file)]) {
    const row = rows.get('textures/' + f);
    assert.ok(row && /NASA/.test(row.source) && /NASA/.test(row.licence) && !/not recorded/i.test(row.source), 'docs/assets.md records the NASA source of ' + f);
  }
  for (const d of n.derived || []) assert.equal(sha256(join(APP, 'textures', d.file)), d.sha256, d.file + ' is the file compared with ' + n.file);
  ok(`${n.file} is NASA's ${n.title}` + (n.derived?.length ? `; ${n.derived.map((d) => d.file).join(', ')} derived from it` : ''));
}

// The Sun map under the solar filter: an edited STEREO/SDO synchronic map, identified by structure.
for (const s of sources.synchronic || []) {
  assert.equal(sha256(join(APP, 'textures', s.file)), s.sha256, s.file + ' is the file compared with ' + s.url);
  assert.match(s.url, /^https:\/\/solar\.jhuapl\.edu\/secchi\//, s.file + ': JHU/APL synchronic map');
  const row = rows.get('textures/' + s.file);
  assert.ok(row && row.source.includes('STEREO') && row.licence.includes('CC BY 3.0'), 'docs/assets.md records the source and licence of ' + s.file);
  ok(`${s.file} is the ${s.source}`);
}

// ---------------------------------------------------------------- Phobos and Deimos (issue #179)
// scripts/build-moon-models.mjs builds them from published shape models and USGS maps.
const moonSources = JSON.parse(readFileSync(join(ROOT, 'test', 'fixtures', 'models', 'sources.json'), 'utf8'));
function readGlb(p) {
  const buf = readFileSync(p);
  assert.equal(buf.toString('latin1', 0, 4), 'glTF', p + ' is a binary glTF file');
  const jsonLength = buf.readUInt32LE(12);
  const json = JSON.parse(buf.toString('utf8', 20, 20 + jsonLength));
  const bin = buf.subarray(20 + jsonLength + 8);
  return { json, bin };
}
for (const m of moonSources.models) {
  const f = 'models/glTF/' + m.file;
  assert.equal(sha256(join(APP, f)), m.sha256, f + ' is the file written by scripts/build-moon-models.mjs');
  assert.ok(loaded.includes(f), 'the model loads ' + f);
  assert.ok(!loaded.includes('models/glTF/' + m.replaces), 'the model no longer loads ' + m.replaces);
  const row = rows.get(f);
  assert.ok(row && row.source.includes(m.shape.name) && row.source.includes('USGS') && row.source.includes(m.map.layer),
    'docs/assets.md names the shape model and the USGS layer of ' + f);
  assert.match(m.shape.url, /^https:\/\/naif\.jpl\.nasa\.gov\/pub\/naif\//, f + ': shape model from the NAIF server');
  assert.match(m.map.query, /^https:\/\/planetarymaps\.usgs\.gov\/cgi-bin\/mapserv\?map=.*&bbox=-180,-90,180,90&/, f + ': whole-globe USGS map');
  const { json, bin } = readGlb(join(APP, f));
  assert.ok(/^Shape: /.test(json.asset.copyright) && json.asset.copyright.includes('USGS'), f + ' carries its credits (asset.copyright)');
  const view = json.bufferViews[json.images[0].bufferView];
  assert.equal(createHash('sha256').update(bin.subarray(view.byteOffset, view.byteOffset + view.byteLength)).digest('hex'), m.map.sha256,
    f + ': the embedded map is the USGS download');
  // Frame: glTF +x is the prime meridian (the long axis, toward Mars), +y the pole (the short axis).
  const { min, max } = json.accessors[json.meshes[0].primitives[0].attributes.POSITION];
  const ext = [0, 1, 2].map((q) => max[q] - min[q]);
  assert.ok(ext[0] > ext[2] && ext[2] > ext[1], `${f}: longest along the prime meridian, shortest along the pole (${ext.map((e) => e.toFixed(1)).join(', ')} km)`);
  assert.ok(Math.abs(m.alignment.shiftDeg) <= 2 && m.alignment.r > m.alignment.mirroredR,
    `${f}: map aligned with the shape (shift ${m.alignment.shiftDeg} deg, r ${m.alignment.r}, mirrored ${m.alignment.mirroredR})`);
  ok(`${f}: built from ${m.shape.name} and USGS ${m.map.layer}, axes ${ext.map((e) => e.toFixed(1)).join(' x ')} km, map shift ${m.alignment.shiftDeg} deg (r ${m.alignment.r}, mirrored ${m.alignment.mirroredR})`);
}

console.log(`\nverify-assets: ${checks} checks passed`);
