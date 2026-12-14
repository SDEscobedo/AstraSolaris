#!/usr/bin/env node
// Issue #115. Surface maps with a recorded source, and the data that scripts/verify-assets.mjs
// uses to check how the maps are aligned.
//
//   node scripts/fetch-textures.mjs              download the USGS maps listed in MAPS into
//                                                app/textures/ and record their source
//   node scripts/fetch-textures.mjs --derive     rebuild the Earth normal and roughness maps from
//                                                the Solar System Scope files kept in app/textures/
//   node scripts/fetch-textures.mjs --alignment  write the small grey previews that the alignment
//                                                check compares (test/fixtures/textures/)
//
// --derive and --alignment need ImageMagick (`convert`); the plain download needs only Node.
//
// Every map comes from the USGS Astrogeology Planetary Map Server (WMS 1.1.1, EPSG:4326). A GetMap
// request with bbox=-180,-90,180,90 returns an equirectangular map whose left edge is longitude
// -180, whose centre is longitude 0 and whose top edge is latitude +90, with longitude increasing
// to the right (east). That is the layout the model's spheres expect (docs/assets.md).
// The layer's title and abstract, which name the mission, the mosaic's authors and the credit,
// are copied from the server's GetCapabilities answer into test/fixtures/textures/sources.json.
import { createHash } from 'node:crypto';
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
  { file: 'moon_lroc_wac_usgs.jpg', body: 'Moon', map: '/maps/earth/moon_simp_cyl.map', layer: 'LROC_WAC', width: 4096, replaces: 'moon.jpg' },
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

// Alignment previews: a model texture and a USGS reference map of the same body, both reduced to
// 360x180 grey pixels (1 degree each). verify-assets.mjs finds the longitude shift that best
// matches them. `reference: null` keeps only the texture (Earth, checked with land and sea points).
export const ALIGNMENT = [
  { name: 'mercury', texture: '8k_mercury.jpg', reference: { map: '/maps/mercury/mercury_simp_cyl.map', layer: 'MESSENGER' } },
  { name: 'mars', texture: 'mars.jpg', reference: { map: '/maps/mars/mars_simp_cyl.map', layer: 'MDIM21_color' } },
  { name: 'moon-relief', texture: 'ldem_16_uint.jpg', reference: { map: '/maps/earth/moon_simp_cyl.map', layer: 'LROC_WAC' } },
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
