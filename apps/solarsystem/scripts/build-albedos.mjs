#!/usr/bin/env node
// Published albedo of every body and the factor that gives it to the body's map (issue #217).
//
//   node scripts/build-albedos.mjs      writes src/body-albedo.mjs   (needs ImageMagick, `convert`)
//
// Planets: the geometric albedos of Mallama, Krobusek and Pavlov (2017), https://arxiv.org/abs/1609.05048, table 7
// (read 2026-12-25), in red, green and blue light (bands Rc, V and B), so that each has its measured color too.
// Other bodies: OTHER_ALBEDO, or the geometric albedo in the JPL Horizons physical data of each body, from the responses stored in
// test/fixtures (their address is in src/body-radii.mjs). A matte globe of reflectance r has the geometric
// albedo 2/3 r, so a map is multiplied by p / (2/3 <r>), where <r> is its mean in linear light, weighted as the full
// disk weighs each latitude. The Moon's law (lunar-Lambert, src/eclipse.mjs) gives p = <r> at full Moon.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIRS = ['test/fixtures/trajectory/closest-approach', 'test/fixtures/radii'];
/** [red, green, blue]: bands Rc, V, B of the paper's table 7. */
export const PLANET_ALBEDO = {
  Mercury: [0.158, 0.142, 0.105], Venus: [0.658, 0.689, 0.658], Mars: [0.250, 0.170, 0.088], Jupiter: [0.513, 0.538, 0.443],
  Saturn: [0.646, 0.499, 0.339], Uranus: [0.264, 0.488, 0.561], Neptune: [0.226, 0.442, 0.562],
};
PLANET_ALBEDO['Venus surface'] = PLANET_ALBEDO.Venus;
const LIGHT = [0.2126, 0.7152, 0.0722];
/** Where Horizons gives none: [visual geometric albedo, source], all read 2026-12-25. */
const GRAV = 'https://arxiv.org/abs/1505.07820', SBDB = 'https://ssd-api.jpl.nasa.gov/sbdb.api?phys-par=1&sstr=';
export const OTHER_ALBEDO = {
  Pluto: [0.52, 'https://nssdc.gsfc.nasa.gov/planetary/factsheet/plutofact.html'], Charon: [0.42, 'https://nssdc.gsfc.nasa.gov/planetary/factsheet/plutofact.html'],
  Haumea: [0.51, 'https://doi.org/10.1038/nature24051'], Makemake: [0.77, 'https://doi.org/10.1038/nature11597'],
  Pasiphae: [0.044, GRAV], Sinope: [0.042, GRAV], Lysithea: [0.036, GRAV], Carme: [0.035, GRAV], Ananke: [0.038, GRAV], Leda: [0.034, GRAV],
  Itokawa: [0.27, 'https://kar.kent.ac.uk/id/document/1203077'], Didymos: [0.15, 'https://arxiv.org/abs/2307.12506'], Dinkinesh: [0.27, 'https://arxiv.org/abs/2309.13158'],
  Bennu: [0.044, SBDB + '101955'], Halley: [0.04, SBDB + '1P'], Encke: [0.046, SBDB + '2P'], '9P': [0.05, SBDB + '9P'], '19P': [0.022, SBDB + '19P'], '55P': [0.06, SBDB + '55P'], 'Hale-Bopp': [0.04, SBDB + 'C/1995%20O1'],
};
/** Used where no source is listed, which is for comets only: the mean of the six comets above. */
export const UNKNOWN_ALBEDO = 0.043;

/** Geometric albedo in a Horizons response, or null. */
export function parseAlbedo(text) {
  const m = /geometric albedo\s*=\s*([\d.]+)/i.exec(text) || /\bALBEDO=\s*([\d.]+)/.exec(text);
  return m && Number(m[1]) > 0 ? Number(m[1]) : null;
}

/** name -> { file, albedo } for the CSV names. */
export function albedoFiles(names) {
  const files = DIRS.flatMap((d) => readdirSync(join(ROOT, d)).filter((f) => /^physical-.*\.txt$/.test(f)).map((f) => join(d, f)))
    .map((file) => { const text = readFileSync(join(ROOT, file), 'utf8'); return { file, text, title: text.split('\n').slice(0, 14).join('\n') }; });
  const ids = { Mercury: 199, Venus: 299, Earth: 399, Moon: 301, Mars: 499, Jupiter: 599, Saturn: 699, Uranus: 799, Neptune: 899, Pluto: 999 };
  const out = {};
  for (const name of names) {
    const fits = (f) => (ids[name] ? f.file.endsWith('physical-' + ids[name] + '.txt') : new RegExp('(^|[^A-Za-z0-9])' + name.replace(/[-]/g, '\\$&') + '([^A-Za-z0-9]|$)', 'm').test(f.title));
    const found = files.filter(fits), f = found.find((x) => parseAlbedo(x.text) !== null) || found[0];
    out[name] = { file: f ? f.file : null, albedo: f ? parseAlbedo(f.text) : null };
  }
  return out;
}

/** Mean of a map in linear light, [red, green, blue], weighted by weight(latitude, longitude) in radians; black pixels hold no data. */
export function mapMean(file, weight) {
  const raw = execFileSync('convert', [file, '-strip', '-colorspace', 'RGB', '-filter', 'box', '-resize', '360x180!', '-depth', '16', '-endian', 'LSB', 'rgb:-'], { maxBuffer: 1 << 26 });
  const v = new Uint16Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
  const sum = [0, 0, 0]; let all = 0;
  for (let j = 0; j < 180; j++) for (let i = 0; i < 360; i++) {
    const k = 3 * (j * 360 + i), y = (0.2126 * v[k] + 0.7152 * v[k + 1] + 0.0722 * v[k + 2]) / 65535;
    if (y < 0.003) continue;
    const w = weight((89.5 - j) * Math.PI / 180, (i - 179.5) * Math.PI / 180);
    for (let c = 0; c < 3; c++) sum[c] += w * v[k + c] / 65535;
    all += w;
  }
  return sum.map((x) => x / all);
}
const matte = (lat) => Math.cos(lat) ** 3;
const nearSide = (lat, lon) => Math.cos(lat) ** 2 * Math.max(0, Math.cos(lon));

function csv(name) {
  const [head, ...rows] = readFileSync(join(ROOT, 'data', name), 'utf8').trim().split(/\r?\n/).map((l) => l.split(','));
  return rows.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] || '').trim()])));
}

/** The base color picture of a .glb file. */
function modelPicture(file, dir) {
  const b = readFileSync(file), n = b.readUInt32LE(12), json = JSON.parse(b.subarray(20, 20 + n)), m = json.materials[0].pbrMetallicRoughness;
  const image = json.images[json.textures[m.baseColorTexture.index].source ?? json.textures[m.baseColorTexture.index].extensions.EXT_texture_webp.source], v = json.bufferViews[image.bufferView];
  const out = join(dir, 'map.' + image.mimeType.split('/')[1]);
  writeFileSync(out, b.subarray(28 + n + (v.byteOffset || 0), 28 + n + (v.byteOffset || 0) + v.byteLength));
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const rows = ['planets_run.csv', 'dwarf_planets_run.csv', 'moons_run.csv'].flatMap(csv).filter((r) => r.Name && Number(r.Relative_Ecuatorial_Radius) > 0);
  const files = albedoFiles(rows.map((r) => r.Name)), dir = mkdtempSync(join(tmpdir(), 'astra-albedo-')), lines = [];
  // `hide venus atmosphere` shows this radar map, at the planet's brightness.
  rows.push({ Name: 'Venus surface', TextureFile: 'textures/venus_magellan_usgs.jpg' });
  files['Venus surface'] = files.Venus;
  for (const r of rows) {
    const color = PLANET_ALBEDO[r.Name], file = files[r.Name].file, other = OTHER_ALBEDO[r.Name], albedo = color ? +color.reduce((s, x, c) => s + LIGHT[c] * x, 0).toFixed(3) : other ? other[0] : files[r.Name].albedo;
    const p = albedo ?? UNKNOWN_ALBEDO, map = r.TextureFile ? join(ROOT, 'app', r.TextureFile) : r.Model ? modelPicture(join(ROOT, 'app', r.Model), dir) : null;
    const mean = map ? mapMean(map, r.Name === 'Moon' ? nearSide : matte) : [1, 1, 1];
    const gray = mean.reduce((s, x, c) => s + LIGHT[c] * x, 0), gain = mean.map((x, c) => +((color ? color[c] / x : p / gray) / (r.Name === 'Moon' ? 1 : 2 / 3)).toFixed(4));
    lines.push(`  ${JSON.stringify(r.Name)}: { albedo: ${p}, known: ${albedo !== null}, gain: ${JSON.stringify(gain)}, source: ${JSON.stringify(color ? 'https://arxiv.org/abs/1609.05048' : other ? other[1] : albedo === null ? null : file)} },`);
  }
  rmSync(dir, { recursive: true });
  writeFileSync(join(ROOT, 'src', 'body-albedo.mjs'), `// Written by scripts/build-albedos.mjs (issue #217); see there for the sources and the formula.
// albedo: geometric albedo; known: false where no source was found and ${UNKNOWN_ALBEDO} is used;
// gain: what the body's map, or white, is multiplied by in linear red, green and blue.
export const BODY_ALBEDO = {\n${lines.join('\n')}\n};\n`);
  console.log(lines.join('\n'));
}
