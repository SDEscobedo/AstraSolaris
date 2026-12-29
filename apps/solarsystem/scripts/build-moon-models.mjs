#!/usr/bin/env node
// Issue #179. Phobos and Deimos models built from published shape models and USGS maps.
//
//   node scripts/build-moon-models.mjs     download the shape models and maps, write
//                                          app/models/glTF/<body>_*.glb and record their sources in
//                                          test/fixtures/models/sources.json
//
// Needs ImageMagick (`convert`) for the alignment previews.
//
// Shapes. The ESA SPICE Service distributes the Mars Express shape kernels (DSK) of the two moons,
// each with a vertex-facet (.OBJ) export, on the NAIF server. Vertices are in kilometres in the
// body-fixed IAU frame of the moon (IAU_PHOBOS, IAU_DEIMOS): +z north pole, +x prime meridian
// (longitude 0, the sub-Mars side), longitude increasing east.
//   Phobos: PHOBOS_K275_DLR_V02, Willner (DLR) from Mars Express HRSC images (Willner, Shi and
//           Oberst 2014, Planetary and Space Science 102, 51-59).
//   Deimos: DEIMOS_K005_THO_V02, P. Thomas (Cornell) from Viking Orbiter images, 5-degree grid
//           (PDS EAR-A-5-DDR-SHAPE-MODELS-V2.1).
// Both moons are star-shaped as seen from their centre, so the surface is sampled as a radius on a
// latitude-longitude grid (1 degree for Phobos, 2 for Deimos, whose model has 5-degree facets) by casting a ray from the centre through each grid point and
// intersecting it with the published triangles. No smoothing is added: a ray that lands on a flat
// facet of the 5-degree Deimos model gets the radius of that facet.
//
// Maps. USGS Astrogeology Planetary Map Server (WMS 1.1.1, EPSG:4326, bbox=-180,-90,180,90): left
// edge 180 W, centre longitude 0, east to the right, north up (docs/assets.md). Each grid vertex
// gets u = (lon + 180) / 360 and v = (90 - lat) / 180 (glTF puts v = 0 at the top of the image),
// so the map is laid on the shape by planetocentric latitude and east longitude.
//
// Frame. The model turns each body's frame with its IAU rotation model, with local +y on the north
// pole and local +x on the prime meridian (src/model_constructor.js, CreatePlanet). A sphere map's
// east longitude 90 lies on local -z there, so IAU (x, y, z) becomes glTF (x, z, -y). ModelScale 1
// in data/moons_run.csv: one glTF unit is one kilometre.
//
// Alignment. A hillshade of the sampled shape is compared with the USGS map (360x180 grey pixels,
// latitudes within 60 degrees of the equator, weighted by the cosine of latitude), as
// scripts/verify-assets.mjs does for the planet maps: the best longitude shift and the correlation
// there are recorded, with the correlation of the east-west mirrored map.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const MODELS = join(ROOT, 'app', 'models', 'glTF');
const FIXTURES = join(ROOT, 'test', 'fixtures', 'models');
const NAIF = 'https://naif.jpl.nasa.gov/pub/naif/MEX/kernels/dsk/';
const WMS = 'https://planetarymaps.usgs.gov/cgi-bin/mapserv';

export const MOONS = [
  { body: 'Phobos', file: 'phobos_dlr_hrsc_usgs.glb', replaces: 'Phobos_1_1000.glb',
    shape: 'PHOBOS_K275_DLR_V02', map: '/maps/mars/phobos_simp_cyl.map', layer: 'VIKING', mapWidth: 2048, cell: 3, step: 1,
    shapeCredit: 'Shape: K. Willner (DLR), Mars Express HRSC (Willner, Shi and Oberst 2014, Planet. Space Sci. 102, 51-59, doi:10.1016/j.pss.2013.12.006); DSK by DLR and the ESA SPICE Service, distributed by NAIF.' },
  { body: 'Deimos', file: 'deimos_thomas_viking_usgs.glb', replaces: 'Deimos_1_1000.glb',
    shape: 'DEIMOS_K005_THO_V02', map: '/maps/mars/deimos_simp_cyl.map', layer: 'VIKING', mapWidth: 2048, cell: 12, step: 2,
    shapeCredit: 'Shape: P. Thomas (Cornell), Viking Orbiter images (PDS EAR-A-5-DDR-SHAPE-MODELS-V2.1); DSK by the ESA SPICE Service, distributed by NAIF.' },
];

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
const rad = Math.PI / 180;

async function get(url) {
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const type = res.headers.get('content-type') || '';
      const body = Buffer.from(await res.arrayBuffer());
      if (/html|xml/.test(type) && !url.includes('GetCapabilities')) throw new Error('server answered ' + body.toString('utf8', 0, 200));
      return body;
    } catch (err) {
      if (attempt === 4) throw new Error(url + ': ' + err.message);
      await new Promise((r) => setTimeout(r, 3000 * attempt));
    }
  }
}

const getMapUrl = (map, layer, width, format) => WMS + '?map=' + map
  + '&service=WMS&version=1.1.1&request=GetMap&layers=' + layer + '&styles=&srs=EPSG:4326'
  + '&bbox=-180,-90,180,90&width=' + width + '&height=' + width / 2 + '&format=' + format + '&bgcolor=0x000000';
const capabilitiesUrl = (map) => WMS + '?map=' + map + '&service=WMS&version=1.1.1&request=GetCapabilities';
const decodeXml = (s) => s.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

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

// ---------------------------------------------------------------- shape: OBJ and ray casting
export function parseObj(text) {
  const v = [], f = [];
  for (const line of text.split('\n')) {
    const s = line.trim().split(/\s+/);
    if (s[0] === 'v') v.push(+s[1], +s[2], +s[3]);
    else if (s[0] === 'f') f.push(parseInt(s[1], 10) - 1, parseInt(s[2], 10) - 1, parseInt(s[3], 10) - 1);
  }
  return { v: Float64Array.from(v), f: Uint32Array.from(f) };
}

/** Radius (km) along each grid direction: rows from latitude +90 down to -90, columns from
 *  longitude -180 to +180 inclusive (the last column repeats the first). */
export function radiusGrid({ v, f }, cellDeg, STEP) {
  const nLat = 180 / STEP + 1, nLon = 360 / STEP + 1;
  // Triangles listed under the latitude-longitude cells of their vertices' directions.
  const cLat = Math.ceil(180 / cellDeg), cLon = Math.ceil(360 / cellDeg);
  const cells = Array.from({ length: cLat * cLon }, () => []);
  const cellOf = (i) => {
    const x = v[3 * i], y = v[3 * i + 1], z = v[3 * i + 2];
    const lat = Math.asin(z / Math.hypot(x, y, z)) / rad, lon = Math.atan2(y, x) / rad;
    return [Math.min(cLat - 1, Math.floor((lat + 90) / cellDeg)), Math.min(cLon - 1, Math.floor((lon + 180) / cellDeg))];
  };
  const vCell = [];
  for (let i = 0; i < v.length / 3; i++) vCell.push(cellOf(i));
  for (let t = 0; t < f.length / 3; t++) {
    const seen = new Set();
    for (let k = 0; k < 3; k++) { const [a, b] = vCell[f[3 * t + k]]; const key = a * cLon + b; if (!seen.has(key)) { seen.add(key); cells[key].push(t); } }
  }
  const hit = (dx, dy, dz, t) => { // Moller-Trumbore from the origin; distance or -1
    const i0 = 3 * f[3 * t], i1 = 3 * f[3 * t + 1], i2 = 3 * f[3 * t + 2];
    const e1x = v[i1] - v[i0], e1y = v[i1 + 1] - v[i0 + 1], e1z = v[i1 + 2] - v[i0 + 2];
    const e2x = v[i2] - v[i0], e2y = v[i2 + 1] - v[i0 + 1], e2z = v[i2 + 2] - v[i0 + 2];
    const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
    const det = e1x * px + e1y * py + e1z * pz;
    if (Math.abs(det) < 1e-12) return -1;
    const sx = -v[i0], sy = -v[i0 + 1], sz = -v[i0 + 2];
    const u = (sx * px + sy * py + sz * pz) / det;
    if (u < -1e-9 || u > 1 + 1e-9) return -1;
    const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
    const w = (dx * qx + dy * qy + dz * qz) / det;
    if (w < -1e-9 || u + w > 1 + 1e-9) return -1;
    const d = (e2x * qx + e2y * qy + e2z * qz) / det;
    return d > 0 ? d : -1;
  };
  const r = new Float64Array(nLat * nLon);
  for (let i = 0; i < nLat; i++) {
    const lat = 90 - i * STEP;
    const a = Math.min(cLat - 1, Math.floor((lat + 90) / cellDeg));
    for (let j = 0; j < nLon; j++) {
      const lon = -180 + j * STEP;
      const dx = Math.cos(lat * rad) * Math.cos(lon * rad), dy = Math.cos(lat * rad) * Math.sin(lon * rad), dz = Math.sin(lat * rad);
      const b = Math.min(cLon - 1, Math.floor((lon + 180) / cellDeg));
      let best = -1;
      for (let da = -1; da <= 1; da++) {
        const aa = a + da; if (aa < 0 || aa >= cLat) continue;
        const polar = aa === 0 || aa === cLat - 1;
        for (let db = polar ? 0 : -1; db <= (polar ? cLon - 1 : 1); db++) {
          const bb = polar ? db : (b + db + cLon) % cLon;
          for (const t of cells[aa * cLon + bb]) { const d = hit(dx, dy, dz, t); if (d > best) best = d; }
        }
      }
      if (best < 0) for (let t = 0; t < f.length / 3; t++) { const d = hit(dx, dy, dz, t); if (d > best) best = d; }
      if (best < 0) throw new Error('no surface along latitude ' + lat + ', longitude ' + lon);
      r[i * nLon + j] = best;
    }
  }
  return { r, nLat, nLon, step: STEP };
}

// ---------------------------------------------------------------- mesh and glTF
/** Vertices in the IAU body frame, triangles, smooth normals and UVs of the radius grid. */
export function gridMesh({ r, nLat, nLon, step: STEP }) {
  const n = nLat * nLon;
  const pos = new Float64Array(3 * n), uv = new Float32Array(2 * n);
  for (let i = 0; i < nLat; i++) for (let j = 0; j < nLon; j++) {
    const lat = (90 - i * STEP) * rad, lon = (-180 + j * STEP) * rad, k = i * nLon + j;
    const rr = (i === 0 || i === nLat - 1) ? r[i * nLon] : r[k];
    pos[3 * k] = rr * Math.cos(lat) * Math.cos(lon); pos[3 * k + 1] = rr * Math.cos(lat) * Math.sin(lon); pos[3 * k + 2] = rr * Math.sin(lat);
    uv[2 * k] = j / (nLon - 1); uv[2 * k + 1] = i / (nLat - 1);
  }
  const idx = [];
  for (let i = 0; i < nLat - 1; i++) for (let j = 0; j < nLon - 1; j++) {
    const a = i * nLon + j, b = a + 1, c = a + nLon, d = c + 1;
    // Counter-clockwise seen from outside: north-west, south-west, south-east, then north-east.
    if (i !== nLat - 2) idx.push(a, c, d);
    if (i !== 0) idx.push(a, d, b);
  }
  const normal = new Float64Array(3 * n);
  for (let t = 0; t < idx.length; t += 3) {
    const [a, b, c] = [idx[t], idx[t + 1], idx[t + 2]];
    const e1 = [0, 1, 2].map((q) => pos[3 * b + q] - pos[3 * a + q]), e2 = [0, 1, 2].map((q) => pos[3 * c + q] - pos[3 * a + q]);
    const nx = e1[1] * e2[2] - e1[2] * e2[1], ny = e1[2] * e2[0] - e1[0] * e2[2], nz = e1[0] * e2[1] - e1[1] * e2[0];
    for (const p of [a, b, c]) { normal[3 * p] += nx; normal[3 * p + 1] += ny; normal[3 * p + 2] += nz; }
  }
  // The seam column and each pole row are one point on the surface: share their normals.
  const share = (list) => {
    const s = [0, 0, 0]; for (const p of list) for (let q = 0; q < 3; q++) s[q] += normal[3 * p + q];
    for (const p of list) for (let q = 0; q < 3; q++) normal[3 * p + q] = s[q];
  };
  for (let i = 1; i < nLat - 1; i++) share([i * nLon, i * nLon + nLon - 1]);
  share(Array.from({ length: nLon }, (_, j) => j));
  share(Array.from({ length: nLon }, (_, j) => (nLat - 1) * nLon + j));
  for (let p = 0; p < n; p++) {
    const l = Math.hypot(normal[3 * p], normal[3 * p + 1], normal[3 * p + 2]);
    for (let q = 0; q < 3; q++) normal[3 * p + q] /= l;
  }
  return { pos, normal, uv, idx: Uint32Array.from(idx), nLat, nLon, step: STEP };
}

/** glTF 2.0 binary with one mesh, one node and the map embedded as a JPEG. */
export function writeGlb(mesh, jpeg, { name, copyright }) {
  const n = mesh.pos.length / 3;
  const P = new Float32Array(3 * n), N = new Float32Array(3 * n);
  for (let p = 0; p < n; p++) { // IAU (x, y, z) -> glTF (x, z, -y)
    P[3 * p] = mesh.pos[3 * p]; P[3 * p + 1] = mesh.pos[3 * p + 2]; P[3 * p + 2] = -mesh.pos[3 * p + 1];
    N[3 * p] = mesh.normal[3 * p]; N[3 * p + 1] = mesh.normal[3 * p + 2]; N[3 * p + 2] = -mesh.normal[3 * p + 1];
  }
  const min = [0, 1, 2].map((q) => Math.min(...P.filter((_, i) => i % 3 === q)));
  const max = [0, 1, 2].map((q) => Math.max(...P.filter((_, i) => i % 3 === q)));
  const chunks = [Buffer.from(P.buffer), Buffer.from(N.buffer), Buffer.from(mesh.uv.buffer), Buffer.from(mesh.idx.buffer), jpeg];
  const views = []; let offset = 0;
  for (const c of chunks) { views.push({ buffer: 0, byteOffset: offset, byteLength: c.length }); offset += c.length + ((4 - (c.length % 4)) % 4); }
  views[0].target = views[1].target = views[2].target = 34962; views[3].target = 34963;
  const bin = Buffer.alloc(offset);
  chunks.forEach((c, i) => c.copy(bin, views[i].byteOffset));
  const json = {
    asset: { version: '2.0', generator: 'Astra Solaris scripts/build-moon-models.mjs', copyright },
    scene: 0, scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name }],
    meshes: [{ name, primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, indices: 3, material: 0 }] }],
    materials: [{ name: name + ' map', pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicFactor: 0, roughnessFactor: 1 } }],
    textures: [{ source: 0, sampler: 0 }],
    samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 33071 }],
    images: [{ bufferView: 4, mimeType: 'image/jpeg', name: name + ' USGS map' }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: n, type: 'VEC3', min, max },
      { bufferView: 1, componentType: 5126, count: n, type: 'VEC3' },
      { bufferView: 2, componentType: 5126, count: n, type: 'VEC2' },
      { bufferView: 3, componentType: 5125, count: mesh.idx.length, type: 'SCALAR' },
    ],
    bufferViews: views,
    buffers: [{ byteLength: bin.length }],
  };
  let js = Buffer.from(JSON.stringify(json));
  js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 0x20)]);
  const header = Buffer.alloc(12); header.write('glTF', 0); header.writeUInt32LE(2, 4); header.writeUInt32LE(12 + 8 + js.length + 8 + bin.length, 8);
  const jh = Buffer.alloc(8); jh.writeUInt32LE(js.length, 0); jh.writeUInt32LE(0x4e4f534a, 4);
  const bh = Buffer.alloc(8); bh.writeUInt32LE(bin.length, 0); bh.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([header, jh, js, bh, bin]);
}

// ---------------------------------------------------------------- alignment
/** Hillshade of the grid (sun from the given azimuth, 45 degrees up), 360x180, rows north to south. */
export function hillshade(mesh, azimuthDeg) {
  const out = new Float64Array(360 * 180);
  const az = azimuthDeg * rad, el = 45 * rad;
  for (let y = 0; y < 180; y++) for (let x = 0; x < 360; x++) {
    const lat = (89.5 - y) * rad, lon = (-179.5 + x) * rad;
    // Average the normals of the four grid vertices around the pixel centre.
    let nx = 0, ny = 0, nz = 0;
    for (const [i, j] of [[y, x], [y + 1, x], [y, x + 1], [y + 1, x + 1]]) { const k = Math.round(i / mesh.step) * mesh.nLon + Math.round(j / mesh.step); nx += mesh.normal[3 * k]; ny += mesh.normal[3 * k + 1]; nz += mesh.normal[3 * k + 2]; }
    const east = [-Math.sin(lon), Math.cos(lon), 0];
    const north = [-Math.sin(lat) * Math.cos(lon), -Math.sin(lat) * Math.sin(lon), Math.cos(lat)];
    const up = [Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)];
    const L = [0, 1, 2].map((q) => Math.cos(el) * (Math.sin(az) * east[q] + Math.cos(az) * north[q]) + Math.sin(el) * up[q]);
    const l = Math.hypot(nx, ny, nz);
    out[y * 360 + x] = Math.max(0, (nx * L[0] + ny * L[1] + nz * L[2]) / l);
  }
  return out;
}

/** Weighted correlation of two 360x180 maps for every longitude shift of `a`. */
export function bestShift(a, b, { mirror = false } = {}) {
  let best = { shift: 0, r: -2 };
  for (let s = -180; s < 180; s++) {
    let sw = 0, sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
    for (let y = 30; y < 150; y++) {
      const w = Math.cos((89.5 - y) * rad);
      for (let x = 0; x < 360; x++) {
        const xa = mirror ? 359 - x : x;
        const va = a[y * 360 + ((xa + s + 360) % 360)], vb = b[y * 360 + x];
        sw += w; sa += w * va; sb += w * vb; saa += w * va * va; sbb += w * vb * vb; sab += w * va * vb;
      }
    }
    const ma = sa / sw, mb = sb / sw;
    const r = (sab / sw - ma * mb) / Math.sqrt((saa / sw - ma * ma) * (sbb / sw - mb * mb));
    if (r > best.r) best = { shift: s, r };
  }
  return best;
}

function readPgm(buf) {
  const h = buf.toString('latin1', 0, 64).match(/^P5\s+(?:#.*\s+)*(\d+)\s+(\d+)\s+(\d+)\s/);
  return Float64Array.from(buf.subarray(h[0].length, h[0].length + +h[1] * +h[2]));
}

// ---------------------------------------------------------------- main
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await mkdir(FIXTURES, { recursive: true });
  const tmp = await mkdtemp(join(tmpdir(), 'moon-models-'));
  const sources = { kind: 'model-sources', generator: 'scripts/build-moon-models.mjs', retrieved: new Date().toISOString(), models: [] };
  for (const m of MOONS) {
    const objUrl = NAIF + m.shape + '.OBJ';
    const obj = await get(objUrl);
    const shape = parseObj(obj.toString('utf8'));
    const grid = radiusGrid(shape, m.cell, m.step);
    const mesh = gridMesh(grid);
    const caps = (await get(capabilitiesUrl(m.map))).toString('utf8');
    const info = layerInfo(caps, m.layer);
    const query = getMapUrl(m.map, m.layer, m.mapWidth, 'image/jpeg');
    const jpeg = await get(query);
    if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8) throw new Error(m.body + ': the map is not a JPEG image');
    const copyright = m.shapeCredit + ' Map: USGS Astrogeology, ' + info.title + ' (' + m.layer + ').';
    const glb = writeGlb(mesh, jpeg, { name: m.body, copyright });
    await writeFile(join(MODELS, m.file), glb);

    // Alignment: hillshade of the shape against the USGS map, at the best sun azimuth.
    const png = join(tmp, m.body + '.png'), pgm = join(tmp, m.body + '.pgm');
    const preview = getMapUrl(m.map, m.layer, 360, 'image/png');
    await writeFile(png, await get(preview));
    execFileSync('convert', [png, '-colorspace', 'Gray', '-depth', '8', pgm]);
    const ref = readPgm(await readFile(pgm));
    let alignment = null;
    for (let az = 0; az < 360; az += 45) {
      const shade = hillshade(mesh, az);
      const b = bestShift(shade, ref);
      if (!alignment || b.r > alignment.r) alignment = { sunAzimuthDeg: az, shiftDeg: b.shift, r: +b.r.toFixed(3), mirroredR: +bestShift(shade, ref, { mirror: true }).r.toFixed(3) };
    }
    const radii = Array.from(grid.r);
    sources.models.push({
      body: m.body, file: m.file, replaces: m.replaces, sha256: sha256(glb),
      shape: { name: m.shape, url: objUrl, sha256: sha256(obj), vertices: shape.v.length / 3, triangles: shape.f.length / 3, credit: m.shapeCredit },
      map: { query, capabilities: capabilitiesUrl(m.map), layer: m.layer, title: info.title, abstract: info.abstract, sha256: sha256(jpeg) },
      grid: { stepDeg: m.step, vertices: mesh.pos.length / 3, triangles: mesh.idx.length / 3, minRadiusKm: +Math.min(...radii).toFixed(3), maxRadiusKm: +Math.max(...radii).toFixed(3) },
      alignment: { preview, ...alignment },
    });
    console.log(m.body, m.file, (glb.length / 1e6).toFixed(2) + ' MB', JSON.stringify(alignment));
  }
  await writeFile(join(FIXTURES, 'sources.json'), JSON.stringify(sources, null, 2) + '\n');
  await rm(tmp, { recursive: true, force: true });
}
