#!/usr/bin/env node
// Issue #115. Surface maps with a recorded source, and the data that scripts/verify-assets.mjs
// uses to check how the maps are aligned.
//
//   node scripts/fetch-textures.mjs              download the USGS maps listed in MAPS into
//                                                app/textures/ and record their source
//   node scripts/fetch-textures.mjs --derive     rebuild the Earth normal and roughness maps from
//                                                the Solar System Scope files kept in app/textures/
//   node scripts/fetch-textures.mjs --night      rebuild Earth's city lights (64 MB download, or a local copy: --night FILE)
//   node scripts/fetch-textures.mjs --alignment  write the small grey previews that the alignment
//                                                check compares (test/fixtures/textures/)
//
// --derive, --night and --alignment need ImageMagick (`convert`); the plain download needs only Node.
//
// Every map comes from the USGS Astrogeology Planetary Map Server (WMS 1.1.1, EPSG:4326). A GetMap
// request with bbox=-180,-90,180,90 returns an equirectangular map whose left edge is longitude
// -180, whose centre is longitude 0 and whose top edge is latitude +90, with longitude increasing
// to the right (east). That is the layout the model's spheres expect (docs/assets.md).
// The layer's title and abstract, which name the mission, the mosaic's authors and the credit,
// are copied from the server's GetCapabilities answer into test/fixtures/textures/sources.json.
import { createHash } from 'node:crypto';
import { inflateSync } from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const TEXTURES = join(ROOT, 'app', 'textures');
const FIXTURES = join(ROOT, 'test', 'fixtures', 'textures');
const SOURCES = join(FIXTURES, 'sources.json');
const WMS = 'https://planetarymaps.usgs.gov/cgi-bin/mapserv';

// Replacement maps (issue #115): measured mosaics from spacecraft data, with longitude 0 at the
// centre. `replaces` names the file that the model loaded before.
export const MAPS = [
  { file: 'ceres_dawn_fc_usgs.jpg', body: 'Ceres', map: '/maps/asteroid_belt/ceres_simp_cyl.map', layer: 'Ceres_FC_global', width: 4096, replaces: '4k_ceres_fictional.jpg' },
  { file: 'venus_magellan_usgs.jpg', body: 'Venus', map: '/maps/venus/venus_simp_cyl.map', layer: 'MAGELLAN_color', width: 4096, replaces: '8k_venus_surface.jpg' },
  { file: 'io_galileo_voyager_usgs.jpg', body: 'Io', map: '/maps/jupiter/io_simp_cyl.map', layer: 'SSI_VGR_color', width: 2048, replaces: 'io_corrected.jpg' },
  { file: 'europa_galileo_voyager_usgs.jpg', body: 'Europa', map: '/maps/jupiter/europa_simp_cyl.map', layer: 'GALILEO_VOYAGER', width: 2048, replaces: 'europa.jpg' },
  { file: 'ganymede_galileo_voyager_usgs.jpg', body: 'Ganymede', map: '/maps/jupiter/ganymede_simp_cyl.map', layer: 'GALILEO_VOYAGER', width: 4096, replaces: 'ganymede.jpg' },
  { file: 'callisto_galileo_voyager_usgs.jpg', body: 'Callisto', map: '/maps/jupiter/callisto_simp_cyl.map', layer: 'GALILEO_VOYAGER', width: 2048, replaces: 'callisto.jpg' },
  { file: 'tethys_cassini_usgs.jpg', body: 'Tethys', map: '/maps/saturn/tethys_simp_cyl.map', layer: 'CASSINI', width: 2048, replaces: 'tethys.jpg' },
  { file: 'pluto_new_horizons_usgs.jpg', body: 'Pluto', map: '/maps/pluto/pluto_simp_cyl.map', layer: 'NEWHORIZONS_PLUTO_MOSAIC', width: 2048, replaces: 'pluto.jpg' },
];

// Maps made here from files already in app/textures (Solar System Scope, CC BY 4.0; the files'
// SHA-256 equal those of https://www.solarsystemscope.com/textures/download/<name>).
export const DERIVED = [
  { file: 'earth_normal_2048.jpg', from: '8k_earth_normal_map.tif', args: ['-resize', '2048x1024!', '-quality', '92'],
    note: 'Solar System Scope Earth normal map, resized to 2048x1024.' },
  { file: 'earth_specular_2048_g.jpg', from: '8k_earth_specular_map.tif', args: ['-colorspace', 'Gray', '-negate', '-resize', '2048x1024!', '-quality', '92'],
    note: 'Solar System Scope Earth specular map, inverted (bright = rough land, dark = smooth water) because the model uses it as a roughness map, and resized to 2048x1024.' },
];

// Earth's city lights (issue #209): measured brightness, not a picture stretched for display (NASA's
// Black Marble pictures show villages as white as cities). Reduced from 15 arc seconds to 8192x4096 by
// averaging, then stored on the sRGB curve with NIGHT.white as 255. For the recorded file, raw
// samples match the original VNL radiance in nW/cm²/sr (see docs/lighting.md).
export const NIGHT = { file: 'earth_night_lights_2024.jpg', width: 8192, white: 400,
  url: 'https://zenodo.org/api/records/17294744/files/nightlights.average_viirs.v21_m_500m_s_20240101_20241231_go_epsg4326_v20250904.tif/content',
  md5: '0b976892d40c2d0d99177c727289eaf2', page: 'https://doi.org/10.5281/zenodo.17294744',
  title: 'Annual time series of global VIIRS nighttime lights, 2024 (Annual VNL V2, average masked)', licence: 'CC BY 4.0',
  credit: 'Earth Observation Group, Payne Institute for Public Policy (Elvidge et al. 2021, doi:10.3390/rs13050922); GeoTIFF by T. Hengl' };

// The Moon (issue #216): the USGS mosaic used before (WMS layer LROC_WAC) has the shadows of its low Sun; this one has the effects of
// lighting removed. NASA adjusted its exposure and white balance.
export const MOON = { file: 'moon_lroc_color_nasa_2025.jpg', replaces: 'moon_lroc_wac_usgs.jpg', page: 'https://svs.gsfc.nasa.gov/4720',
  url: 'https://assets.science.nasa.gov/content/dam/science/cds/svs/a000000/a004700/a004720/lroc_color_16bit_srgb_4k.tif',
  fromSha256: '9731fa8af425b6c2f88f277ecca82bf8c603f3743894f64ed7b25c5bfefa22ff',
  title: 'CGI Moon Kit, 2025 color map (Hapke normalized LROC WAC mosaic, 643, 566 and 415 nm; LOLA albedo beyond 70 degrees of latitude)',
  credit: "NASA's Scientific Visualization Studio" };

/** Averages a tiled, deflated, signed 16-bit GeoTIFF onto a width x width / 2 map of the whole Earth. */
function averageTiff(b, width) {
  const size = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 12: 8, 16: 8 }, tags = {}, ifd = b.readUInt32LE(4), height = width / 2;
  if (b.toString('latin1', 0, 2) !== 'II' || b.readUInt16LE(2) !== 42) throw new Error('not a little-endian TIFF');
  for (let e = 0; e < b.readUInt16LE(ifd); e++) {
    const at = ifd + 2 + 12 * e, type = b.readUInt16LE(at + 2), n = b.readUInt32LE(at + 4), from = n * size[type] > 4 ? b.readUInt32LE(at + 8) : at + 8;
    if (type === 3 || type === 4 || type === 12) tags[b.readUInt16LE(at)] = Array.from({ length: n }, (_, k) => (type === 3 ? b.readUInt16LE(from + 2 * k) : type === 4 ? b.readUInt32LE(from + 4 * k) : b.readDoubleLE(from + 8 * k)));
  }
  const [W] = tags[256], [H] = tags[257], [T] = tags[322], [dx, dy] = tags[33550], lon0 = tags[33922][3], lat0 = tags[33922][4], across = Math.ceil(W / T);
  if (tags[258][0] !== 16 || tags[339][0] !== 2 || (tags[317] || [1])[0] !== 1 || tags[323][0] !== T) throw new Error('unexpected TIFF layout');
  const sum = new Float64Array(width * height), count = new Uint32Array(width * height);
  tags[324].forEach((offset, t) => {
    if (!tags[325][t]) return;
    const d = inflateSync(b.subarray(offset, offset + tags[325][t])), x0 = (t % across) * T, y0 = Math.floor(t / across) * T;
    for (let y = 0; y < T && y0 + y < H; y++) for (let x = 0; x < T && x0 + x < W; x++) {
      const v = Math.floor((90 - lat0 + (y0 + y + 0.5) * dy) / 180 * height), u = Math.floor((lon0 + 180 + (x0 + x + 0.5) * dx) / 360 * width);
      sum[v * width + u] += Math.max(0, d.readInt16LE(2 * (y * T + x))); count[v * width + u]++;
    }
  });
  return sum.map((s, k) => (count[k] ? s / count[k] : 0));
}

// Alignment previews: a model texture and a USGS reference map of the same body, both reduced to
// 360x180 grey pixels (1 degree each). verify-assets.mjs finds the longitude shift that best
// matches them. `reference: null` keeps only the texture (Earth, checked with land and sea points, and its city lights, checked with cities).
export const ALIGNMENT = [
  { name: 'earth-night', texture: 'earth_night_lights_2024.jpg', reference: null },
  { name: 'mercury', texture: '8k_mercury.jpg', reference: { map: '/maps/mercury/mercury_simp_cyl.map', layer: 'MESSENGER' } },
  { name: 'mars', texture: 'mars.jpg', reference: { map: '/maps/mars/mars_simp_cyl.map', layer: 'MDIM21_color' } },
  { name: 'moon-relief', texture: 'ldem_16_uint.jpg', reference: { map: '/maps/earth/moon_simp_cyl.map', layer: 'LROC_WAC' } },
  { name: 'moon-color', texture: 'moon_lroc_color_nasa_2025.jpg', reference: { map: '/maps/earth/moon_simp_cyl.map', layer: 'LROC_WAC' } },
  { name: 'earth', texture: 'earth_blue_NASA_2.jpg', reference: null },
];

const getMapUrl = (map, layer, width, format) => WMS + '?map=' + map
  + '&service=WMS&version=1.1.1&request=GetMap&layers=' + layer + '&styles=&srs=EPSG:4326'
  + '&bbox=-180,-90,180,90&width=' + width + '&height=' + width / 2 + '&format=' + format + '&bgcolor=0x000000';
const capabilitiesUrl = (map) => WMS + '?map=' + map + '&service=WMS&version=1.1.1&request=GetCapabilities';
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

async function get(url) {
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const type = res.headers.get('content-type') || '';
      const body = Buffer.from(await res.arrayBuffer());
      // MapServer reports errors as an HTML or XML page with status 200.
      if (/html|xml/.test(type) && !url.includes('GetCapabilities')) throw new Error('server answered ' + body.toString('utf8', 0, 200));
      return body;
    } catch (err) {
      if (attempt === 4) throw new Error(url + ': ' + err.message);
      await new Promise((r) => setTimeout(r, 3000 * attempt));
    }
  }
}

const decodeXml = (s) => s.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

/** Title and abstract of one layer in a WMS GetCapabilities document. */
function layerInfo(xml, layer) {
  for (const block of xml.split(/<Layer\b/).slice(1)) {
    const name = /<Name>([^<]*)<\/Name>/.exec(block);
    if (!name || name[1] !== layer) continue;
    const title = /<Title>([^<]*)<\/Title>/.exec(block);
    const abstract = /<Abstract>([\s\S]*?)<\/Abstract>/.exec(block);
    return { title: title ? decodeXml(title[1]) : '', abstract: abstract ? decodeXml(abstract[1]).trim() : '' };
  }
  throw new Error('layer ' + layer + ' not in the capabilities document');
}

const readSources = async () => {
  try { return JSON.parse(await readFile(SOURCES, 'utf8')); } catch { return { kind: 'texture-sources', maps: [], derived: [], alignment: [] }; }
};
const writeSources = async (s) => { await mkdir(FIXTURES, { recursive: true }); await writeFile(SOURCES, JSON.stringify(s, null, 2) + '\n'); };

function convert(args) { execFileSync('convert', args, { stdio: ['ignore', 'ignore', 'inherit'] }); }

const sources = await readSources();
sources.generator = 'scripts/fetch-textures.mjs';
sources.server = WMS;

if (process.argv.includes('--derive')) {
  sources.derived = [];
  for (const d of DERIVED) {
    const from = join(TEXTURES, d.from);
    convert([from, ...d.args, join(TEXTURES, d.file)]);
    sources.derived.push({ file: d.file, from: d.from, fromSha256: sha256(await readFile(from)), command: ['convert', d.from, ...d.args, d.file].join(' '),
      note: d.note, sha256: sha256(await readFile(join(TEXTURES, d.file))) });
    console.log('derived', d.file);
  }
} else if (process.argv.includes('--night')) {
  const local = process.argv[process.argv.indexOf('--night') + 1], tif = local ? await readFile(local) : await get(NIGHT.url), pgm = join(FIXTURES, 'night.pgm');
  if (createHash('md5').update(tif).digest('hex') !== NIGHT.md5) throw new Error('not the recorded GeoTIFF');
  const light = averageTiff(tif, NIGHT.width), gray = Buffer.alloc(light.length);
  light.forEach((v, k) => { const x = Math.min(1, v / NIGHT.white); gray[k] = Math.round(255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055)); });
  await writeFile(pgm, Buffer.concat([Buffer.from(`P5\n${NIGHT.width} ${NIGHT.width / 2}\n255\n`), gray]));
  convert([pgm, '-strip', '-interlace', 'Plane', '-quality', '85', join(TEXTURES, NIGHT.file)]);
  execFileSync('rm', ['-f', pgm]);
  sources.night = { file: NIGHT.file, url: NIGHT.url, page: NIGHT.page, title: NIGHT.title, credit: NIGHT.credit, licence: NIGHT.licence, retrieved: new Date().toISOString().slice(0, 10),
    fromMd5: NIGHT.md5, white: NIGHT.white, command: 'node scripts/fetch-textures.mjs --night', sha256: sha256(await readFile(join(TEXTURES, NIGHT.file))) };
  console.log('city lights', NIGHT.file);
} else if (process.argv.includes('--moon')) {
  const local = process.argv[process.argv.indexOf('--moon') + 1], tif = local ? await readFile(local) : await get(MOON.url), tmp = join(FIXTURES, 'moon.tif');
  if (sha256(tif) !== MOON.fromSha256) throw new Error('not the recorded TIFF');
  await writeFile(tmp, tif);
  convert([tmp, '-depth', '8', '-strip', '-interlace', 'Plane', '-quality', '90', join(TEXTURES, MOON.file)]);
  execFileSync('rm', ['-f', tmp]);
  sources.moon = { ...MOON, retrieved: new Date().toISOString().slice(0, 10), command: 'node scripts/fetch-textures.mjs --moon', sha256: sha256(await readFile(join(TEXTURES, MOON.file))) };
  console.log('Moon', MOON.file);
} else if (process.argv.includes('--alignment')) {
  sources.alignment = [];
  for (const a of ALIGNMENT) {
    const tex = join(TEXTURES, a.texture);
    const out = { name: a.name, texture: a.texture, textureSha256: sha256(await readFile(tex)), retrieved: new Date().toISOString() };
    convert([tex, '-colorspace', 'Gray', '-filter', 'Box', '-resize', '360x180!', '-depth', '8', join(FIXTURES, a.name + '-texture.pgm')]);
    if (a.reference) {
      out.reference = { query: getMapUrl(a.reference.map, a.reference.layer, 360, 'image/png'), layer: a.reference.layer };
      const png = join(FIXTURES, a.name + '-reference.png');
      await writeFile(png, await get(out.reference.query));
      convert([png, '-colorspace', 'Gray', '-depth', '8', join(FIXTURES, a.name + '-reference.pgm')]);
      execFileSync('rm', ['-f', png]);
    }
    sources.alignment.push(out);
    console.log('alignment preview', a.name);
  }
} else {
  sources.retrieved = new Date().toISOString();
  sources.maps = [];
  const capabilities = new Map();
  for (const m of MAPS) {
    if (!capabilities.has(m.map)) capabilities.set(m.map, (await get(capabilitiesUrl(m.map))).toString('utf8'));
    const info = layerInfo(capabilities.get(m.map), m.layer);
    const query = getMapUrl(m.map, m.layer, m.width, 'image/jpeg');
    const jpg = await get(query);
    if (jpg[0] !== 0xff || jpg[1] !== 0xd8) throw new Error(m.file + ': the answer is not a JPEG image');
    await writeFile(join(TEXTURES, m.file), jpg);
    sources.maps.push({ file: m.file, body: m.body, replaces: m.replaces, width: m.width, height: m.width / 2,
      query, capabilities: capabilitiesUrl(m.map), layer: m.layer, title: info.title, abstract: info.abstract, sha256: sha256(jpg) });
    console.log(m.file, jpg.length, 'bytes');
  }
}
await writeSources(sources);
