import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import * as THREE from 'three';
import { AIR_GLSL } from '../src/atmosphere.mjs';
import { placeAt } from '../src/earth-shape.mjs';
import { CITY_TILE_GLSL, cityTree, cityFootprint, planCityTiles, TILE_SLOTS, createCityTiles, decodeCityTile, GPU_BYTES, levelForFootprint, TILE_BYTES, VIEW_BYTES } from '../src/city-tiles.mjs';

const directory = new URL('../app/textures/city-tiles/', import.meta.url);
const json = readFileSync(new URL('manifest.json', directory));
const manifest = JSON.parse(json);
const width = 264;
const decoded = new Map();
let total = json.length;
for (const tile of manifest.tiles) {
  const bytes = readFileSync(new URL(tile.file, directory));
  assert.equal(bytes.length, tile.bytes);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), tile.sha256);
  total += bytes.length;
  const raw = gunzipSync(bytes);
  assert.equal(raw.length, TILE_BYTES);
  const values = Float64Array.from({ length: width ** 2 },
    (_, i) => Math.expm1(raw.readUInt16LE(i*2)/4096));
  decoded.set([tile.area,tile.lod,tile.x,tile.y].join('/'),values);
}
assert.ok(total <= 6_000_000 && VIEW_BYTES <= 8_000_000 && GPU_BYTES <= 16_000_000);

for (const tile of manifest.tiles) {
  const key = (x,y) => [tile.area,tile.lod,x,y].join('/');
  const here = decoded.get(key(tile.x,tile.y));
  const right = decoded.get(key(tile.x+1,tile.y));
  for (let i = 4; i < 260; i++) {
    for (let j = 0; j < 8; j++) if (right) assert.equal(here[i*width+256+j],right[i*width+j]);
  }
  if (!tile.lod) continue;
  const area = manifest.areas[tile.area], step = manifest.resolution * 2 ** tile.lod;
  const north = area.north - tile.y*256*step;
  for (let y = 0; y < Math.min(256,area.ny*256/2**tile.lod-tile.y*256); y+=7) {
    for (let x = 0; x < Math.min(256,area.nx*256/2**tile.lod-tile.x*256); x+=7) {
      const child = decoded.get([tile.area,tile.lod-1,tile.x*2+(x>>7),tile.y*2+(y>>7)].join('/'));
      const k = ((y&127)*2+4)*264+(x&127)*2+4;
      const top = (north-y*step)*Math.PI/180, half = step*Math.PI/360;
      const a = Math.sin(top)-Math.sin(top-half), b = Math.sin(top-half)-Math.sin(top-2*half);
      const mean = child ? (a*(child[k]+child[k+1])+b*(child[k+264]+child[k+265]))/(2*(a+b)) : 0;
      const value = here[(y+4)*264+x+4];
      assert.ok(Math.abs(value-mean)<0.00027*(1+mean));
    }
  }
}

// Published file range reads, with 49 × 49 native cells per window (issue #234 phase 1).
for (const [name, lat, lon, rawPeak, covered] of [
  ['Madrid',40.42,-3.70,233,true], ['Barcelona',41.39,2.17,248,true],
  ['Zaragoza',41.65,-0.89,185,true], ['Badajoz',38.88,-6.97,120,true],
  ['New York',40.75,-73.98,538,false], ['Las Vegas',36.12,-115.17,7536,false],
  ['Atlanta',33.75,-84.39,363,true], ['Paris',48.86,2.35,147,false],
  ['Tokyo',35.68,139.76,492,false]
]) {
  const area = manifest.areas.findIndex(a => lon >= a.west && lon < a.west+a.nx*256*manifest.resolution &&
    lat <= a.north && lat > a.north-a.ny*256*manifest.resolution);
  assert.equal(area >= 0, covered, name);
  if (!covered) continue;
  const { west, north } = manifest.areas[area], step = manifest.resolution;
  const x = Math.floor((lon-west)/step), y = Math.floor((north-lat)/step);
  let peak = 0;
  for (let j = y-24; j <= y+24; j++) {
    for (let i = x-24; i <= x+24; i++) {
      const tile = decoded.get([area,0,i>>8,j>>8].join('/'));
      if (tile) peak = Math.max(peak,tile[((j&255)+4)*264+(i&255)+4]);
    }
  }
  assert.ok(Math.abs(peak/rawPeak-1) < 0.0002, `${name}: ${peak} vs ${rawPeak}`);
}
assert.equal(levelForFootprint(1,1),0);
assert.equal(levelForFootprint(16,2),2);
assert.equal(levelForFootprint(100,15),3);
assert.match(CITY_TILE_GLSL, /uniform highp sampler2DArray cityAtlas/);
assert.match(CITY_TILE_GLSL, /smoothstep\(0.0,32.0/);
assert.throws(() => decodeCityTile(new ArrayBuffer(2), new Uint16Array(), 0), /length/);

const rad = Math.PI/180, radius = 6371.01;
const unit = (lat,lon) => new THREE.Vector3(Math.cos(lat*rad)*Math.cos(lon*rad),Math.sin(lat*rad),-Math.cos(lat*rad)*Math.sin(lon*rad));
for (const [lat,lon,alt,aimLat,aimLon,area,cities] of [
  [36.6,-13.9,382,40.5,-5,0,[['Madrid',40.42,-3.70],['Barcelona',41.39,2.17],['Lisbon',38.72,-9.14]]],
  [26.1,-85.5,378,33.5,-85,1,[['Atlanta',33.75,-84.39],['Jacksonville',30.33,-81.66]]],
  [26.1,-85.5,378,25.76,-80.19,1,[['Miami',25.76,-80.19]]]
]) {
  const camera = new THREE.PerspectiveCamera(2*Math.atan(23.9/48)/rad,36/23.9,1,50000);
  camera.position.fromArray(placeAt(lat,lon,alt));
  camera.up.copy(unit(lat,lon));
  camera.lookAt(new THREE.Vector3().fromArray(placeAt(aimLat,aimLon)));
  camera.updateMatrixWorld();
  const projection = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
  const screen = new THREE.Vector2(1920,1080), tree = cityTree(manifest,radius);
  const wanted = planCityTiles(tree,camera.position,unit(lat,lon).negate(),radius,projection,screen);
  assert.ok(wanted.size <= TILE_SLOTS);
  assert.ok(Array.from(wanted).reduce((sum,t) => sum+t.bytes,0)<=VIEW_BYTES);
  for (const [name,cityLat,cityLon] of cities) {
    const bounds = manifest.areas[area];
    const x = Math.floor((cityLon-bounds.west)/tree.span), y = Math.floor((bounds.north-cityLat)/tree.span);
    const lod = Array.from(wanted).filter(t=>t.area===area && (x>>t.lod)===t.x && (y>>t.lod)===t.y)
      .reduce((best,t)=>Math.min(best,t.lod),4);
    const footprint = cityFootprint(unit(cityLat,cityLon),radius,projection,screen,manifest.resolution);
    console.log(name, lod, footprint.map(x=>x.toFixed(2)).join('/'), wanted.size, Array.from(wanted).reduce((sum,t)=>sum+t.bytes,0));
    assert.ok(2**lod <= 1.5*Math.max(1,footprint[1],footprint[0]/4), name);
  }
}

const means = JSON.parse(readFileSync(new URL('../test/fixtures/city-jpeg-means.json',import.meta.url)));
assert.match(AIR_GLSL,/airToLinear\( value \) \* smoothstep\( vec3\( 1.0 \/ 255.0 \), vec3\( 4.0 \/ 255.0 \), value \)/);
for (const [name, {raw,codeWeight}] of Object.entries(means)) {
  const decoded = codeWeight.reduce((sum,weight,code) => {
    const q = code/255, t = Math.min(1,Math.max(0,(code-1)/3));
    const linear = q<=0.04045 ? q/12.92 : ((q+0.055)/1.055)**2.4;
    return sum + weight*400*linear*t*t*(3-2*t);
  },0);
  assert.ok(Math.abs(decoded/raw-1)<0.05,name);
}

const original = globalThis.fetch, urls = [];
let succeed = false;
let deferred = null;
globalThis.fetch = async url => {
  urls.push(url);
  if (url.endsWith('manifest.json')) return new Response(json);
  if (!succeed) return new Response(null, { status: 404 });
  const data = readFileSync(new URL(url.split('/').pop(), directory));
  if (deferred) await deferred;
  return new Response(data);
};
try {
  const camera = new THREE.PerspectiveCamera(40,1,0.01,1e6);
  const earth = new THREE.Object3D(), renderer = {
    capabilities: { isWebGL2: true }, getDrawingBufferSize: target => target.set(800,800)
  };
  const lat = 40 * Math.PI / 180, look = new THREE.Vector3(Math.cos(lat),Math.sin(lat),0);
  const day = look.clone(), night = look.clone().negate();
  let layer = createCityTiles();
  function update(distance, sun) {
    camera.position.copy(look).multiplyScalar(distance);
    camera.lookAt(0,0,0);
    camera.updateMatrixWorld();
    layer.update(renderer,earth,camera,sun,6371);
  }
  update(40000,night);
  update(6750,day);
  assert.equal(urls.length,0);
  update(6750,night);
  await new Promise(resolve => setTimeout(resolve,0));
  update(6750,night);
  await new Promise(resolve => setTimeout(resolve,0));
  assert.ok(urls.some(url => url.endsWith('.gz')));
  assert.ok(layer.uniforms.cityPages.value.image.data.every(x => x === 0), 'failed tile stays on the global map');
  update(40000,night);
  assert.equal(layer.uniforms.cityOn.value,0);

  succeed = true;
  layer = createCityTiles();
  let release;
  deferred = new Promise(resolve => { release = resolve; });
  update(6750,night);
  await new Promise(resolve => setTimeout(resolve, 0));
  update(6750,night);
  update(40000,night);
  release();
  deferred = null;
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(layer.uniforms.cityOn.value, 0, 'late arrivals stay inactive');
  update(6750,night);
  for (let attempt = 0; attempt < 30 && !layer.uniforms.cityPages.value.image.data.some(x => x > 0); attempt++) {
    await new Promise(resolve => setTimeout(resolve, 15));
    update(6750,night);
  }
  assert.ok(layer.uniforms.cityPages.value.image.data.some(x => x > 0), 'decoded tiles fade in');
  assert.equal(layer.uniforms.cityAtlas.value.image.data.byteLength + 32*16*16, GPU_BYTES);
} finally { globalThis.fetch = original; }

console.log(`${manifest.tiles.length} tiles, ${total} stored bytes, ${GPU_BYTES} GPU bytes. City windows, gutters, area averages, budget and failure fallback verified.`);
