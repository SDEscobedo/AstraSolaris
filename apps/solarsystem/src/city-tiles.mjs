import * as THREE from 'three';
import { TO_ROUND, placeOver } from './earth-shape.mjs';
import { MEAN_RADII } from './body-radii.mjs';

export const TILE_SIZE = 256;
export const TILE_SLOTS = 114;
export const VIEW_BYTES = 8000000;
const width = 264, cells = width * width;
export const TILE_BYTES = cells * 2;
export const GPU_BYTES = TILE_BYTES * TILE_SLOTS + 32 * 16 * 16;
const radians = Math.PI / 180;
const directory = './../app/textures/city-tiles/';
const key = (area, lod, x, y) => [area, lod, x, y].join('/');
export const levelForFootprint = (major, minor) =>
  Math.min(3, Math.max(0, Math.floor(Math.log2(Math.max(1, minor, major / 4)))));

function point(lon, lat) {
  lon *= radians; lat *= radians;
  return new THREE.Vector3(Math.cos(lat) * Math.cos(lon), Math.sin(lat), -Math.cos(lat) * Math.sin(lon));
}

/** The place where the vertical is this unit vector. radius: Earth's mean radius, in the scene's units. */
const place = (normal, radius) => new THREE.Vector3().fromArray(placeOver(normal.toArray())).multiplyScalar(radius / MEAN_RADII.Earth.km);

export function cityTree(manifest, radius) {
  const index = new Map();
  const span = TILE_SIZE * manifest.resolution;
  for (const tile of manifest.tiles) {
    const area = manifest.areas[tile.area], step = span * 2 ** tile.lod;
    const west = area.west + tile.x * step, north = area.north - tile.y * step;
    const sizeX = Math.min(step, area.west + area.nx * span - west);
    const sizeY = Math.min(step, north - area.north + area.ny * span);
    const normal = point(west + sizeX / 2, north - sizeY / 2);
    const angular = Math.hypot(sizeX, sizeY) * radians / 2;
    const center = place(normal, radius);
    index.set(key(tile.area,tile.lod,tile.x,tile.y), {
      ...tile, children: [], normal, angular, level: normal.dot(center), sphere: new THREE.Sphere(center, 1.01 * radius * angular)
    });
  }
  const roots = [], native = [];
  for (const tile of index.values()) {
    if (!tile.lod) native.push(tile);
    if (tile.lod === 3) roots.push(tile);
    else index.get(key(tile.area,tile.lod+1,tile.x>>1,tile.y>>1)).children.push(tile);
  }
  return { roots, native, span, areas: manifest.areas };
}

/** Project one-cell tangent displacements and invert their screen-space singular values. */
export function cityFootprint(normal, radius, projection, screen, resolution) {
  const lon = Math.atan2(-normal.z, normal.x) / radians, lat = Math.asin(normal.y) / radians;
  const center = place(normal, radius).applyMatrix4(projection);
  const east = place(point(lon + resolution, lat), radius).applyMatrix4(projection).sub(center);
  const north = place(point(lon, lat + resolution), radius).applyMatrix4(projection).sub(center);
  east.x *= screen.x / 2; east.y *= screen.y / 2;
  north.x *= screen.x / 2; north.y *= screen.y / 2;
  const a = east.x ** 2 + east.y ** 2, c = north.x ** 2 + north.y ** 2;
  const b = east.x * north.x + east.y * north.y;
  const high = Math.sqrt((a + c + Math.hypot(a-c,2*b)) / 2);
  const determinant = Math.abs(east.x * north.y - east.y * north.x);
  return [high / Math.max(1e-10, determinant), 1 / Math.max(1e-10, high)];
}

export function planCityTiles(tree, camera, sun, radius, project, screen) {
  const frustum = new THREE.Frustum().setFromProjectionMatrix(project);
  const visible = tile => tile.normal.dot(camera) + camera.length() * tile.angular >= tile.level &&
    tile.normal.dot(sun) < tile.angular && frustum.intersectsSphere(tile.sphere);
  const demands = tree.areas.map(area => new Float32Array(area.nx * area.ny).fill(Infinity));
  for (const tile of tree.native) {
    if (!visible(tile)) continue;
    const footprint = cityFootprint(tile.normal, radius, project, screen, tree.span / TILE_SIZE);
    demands[tile.area][tile.y * tree.areas[tile.area].nx + tile.x] = Math.max(1,footprint[1],footprint[0]/4);
  }
  const wanted = new Set(tree.roots.filter(visible));
  let bytes = Array.from(wanted).reduce((sum,tile) => sum + tile.bytes,0);
  function demand(tile) {
    const area = tree.areas[tile.area], span = 2 ** tile.lod;
    let finest = Infinity;
    for (let y = tile.y * span; y < Math.min((tile.y+1)*span,area.ny); y++) {
      for (let x = tile.x * span; x < Math.min((tile.x+1)*span,area.nx); x++) {
        finest = Math.min(finest,demands[tile.area][y*area.nx+x]);
      }
    }
    return finest;
  }
  const queue = Array.from(wanted);
  while (queue.length) {
    queue.sort((a,b) => b.lod-a.lod || demand(a)-demand(b));
    const tile = queue.shift();
    if (demand(tile) >= 2 ** tile.lod || !tile.children.length || tile.children.some(child => child.failed)) continue;
    const next = tile.children.reduce((sum, child) => sum + child.bytes, bytes);
    if (wanted.size + tile.children.length > TILE_SLOTS || next > VIEW_BYTES) continue;
    bytes = next;
    for (const child of tile.children) {
      wanted.add(child);
      queue.push(child);
    }
  }
  return wanted;
}

export function decodeCityTile(buffer, target, offset) {
  if (buffer.byteLength !== TILE_BYTES) throw new Error('Invalid city tile length');
  const source = new DataView(buffer);
  for (let i = 0; i < cells; i++) {
    target[offset+i] = THREE.DataUtils.toHalfFloat(Math.expm1(source.getUint16(i*2,true)/4096)/400);
  }
}

export function createCityTiles() {
  const pages = new Float32Array(32*16*4);
  const uniforms = {
    cityAtlas: { value: null }, cityPages: { value: null }, cityOn: { value: 0 },
    cityAreas: { value: [new THREE.Vector4(),new THREE.Vector4()] }, citySpan: { value: 1 }
  };
  const cameraPoint = new THREE.Vector3(), round = new THREE.Vector3(), screen = new THREE.Vector2(), viewProjection = new THREE.Matrix4();
  const resident = new Map();
  let manifest = null, tree = null, requested = false, data, viewBytes = 0;

  function release(tile, slot) {
    slot.controller.abort();
    resident.delete(tile);
    viewBytes -= tile.bytes;
  }

  async function load(tile, layer) {
    const slot = { layer, controller: new AbortController(), ready: false, promoted: 0 };
    resident.set(tile,slot);
    viewBytes += tile.bytes;
    try {
      const response = await fetch(directory + tile.file, { signal: slot.controller.signal });
      if (!response.ok) throw new Error('City tile HTTP ' + response.status);
      const bytes = await response.arrayBuffer();
      if (bytes.byteLength !== tile.bytes) throw new Error('Unexpected city tile size');
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
      const decoded = await new Response(stream).arrayBuffer();
      if (resident.get(tile) !== slot) return;
      decodeCityTile(decoded,data,layer*cells);
      uniforms.cityAtlas.value.needsUpdate = true;
      slot.ready = true;
    } catch (error) {
      if (resident.get(tile) === slot) {
        tile.failed = true;
        release(tile,slot);
      }
    }
  }

  function update(renderer, mesh, camera, sun, radius) {
    if (!renderer.capabilities.isWebGL2 || typeof DecompressionStream !== 'function') return;
    renderer.getDrawingBufferSize(screen);
    cameraPoint.setFromMatrixPosition(camera.matrixWorld);
    mesh.worldToLocal(cameraPoint);
    round.fromArray(TO_ROUND).multiply(cameraPoint);
    const distance = round.length();
    const pixelAngle = 2 / (Math.abs(camera.projectionMatrix.elements[5]) * Math.max(1,screen.y));
    if ((distance-radius)*pixelAngle*6371/radius >= 5 ||
        round.dot(sun) >= Math.sqrt(Math.max(0,distance*distance-radius*radius))) {
      for (const [tile,slot] of resident) release(tile,slot);
      uniforms.cityOn.value = 0;
      return;
    }
    if (!requested) {
      requested = true;
      fetch(directory + 'manifest.json').then(response => {
        if (!response.ok) throw new Error('City manifest HTTP ' + response.status);
        return response.json();
      }).then(value => { manifest = value; }).catch(() => {});
    }
    if (!manifest) return;
    if (!tree) {
      tree = cityTree(manifest,radius);
      uniforms.citySpan.value = tree.span;
      tree.areas.forEach((a,i) => uniforms.cityAreas.value[i].set(a.west,a.north,a.nx,a.ny));
    }
    viewProjection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).multiply(mesh.matrixWorld);
    const wanted = planCityTiles(tree,cameraPoint,sun,radius,viewProjection,screen);
    for (const [tile,slot] of resident) if (!wanted.has(tile)) release(tile,slot);
    if (!wanted.size) { uniforms.cityOn.value = 0; return; }
    if (!data) {
      data = new Uint16Array(cells*TILE_SLOTS);
      const atlas = new THREE.DataTexture2DArray(data,width,width,TILE_SLOTS);
      atlas.format = THREE.RedFormat;
      atlas.type = THREE.HalfFloatType;
      atlas.minFilter = atlas.magFilter = THREE.LinearFilter;
      uniforms.cityAtlas.value = atlas;
      uniforms.cityPages.value = new THREE.DataTexture(pages,32,16,THREE.RGBAFormat,THREE.FloatType);
    }
    const used = new Set(Array.from(resident.values(),slot => slot.layer));
    let pending = Array.from(resident.values()).filter(slot => !slot.ready).length;
    for (const tile of wanted) {
      if (pending >= 6) break;
      if (tile.failed || resident.has(tile) || viewBytes + tile.bytes > VIEW_BYTES) continue;
      let layer = 0;
      while (used.has(layer)) layer++;
      if (layer >= TILE_SLOTS) break;
      used.add(layer);
      pending++;
      load(tile,layer);
    }

    const now = performance.now();
    pages.fill(0);
    function draw(tile, parent) {
      const slot = resident.get(tile);
      if (!slot || !slot.ready) return;
      if (!slot.promoted) slot.promoted = now;
      const fade = Math.min(1,(now-slot.promoted)/300);
      const stride = 2 ** tile.lod, a = tree.areas[tile.area];
      for (let y = tile.y*stride; y < Math.min(a.ny,(tile.y+1)*stride); y++) {
        for (let x = tile.x*stride; x < Math.min(a.nx,(tile.x+1)*stride); x++) {
          const cell = 4*(32*y+16*tile.area+x);
          pages.set([slot.layer+1,tile.lod,parent,fade],cell);
        }
      }
      if (fade < 1 || !tile.children.length || !tile.children.every(child => {
        const item = resident.get(child);
        return item && item.ready;
      })) return;
      for (const child of tile.children) draw(child,slot.layer+1+128*tile.lod);
    }
    for (const root of tree.roots) draw(root,0);
    uniforms.cityPages.value.needsUpdate = true;
    uniforms.cityOn.value = 1;
  }
  return { uniforms, update };
}

export const CITY_TILE_GLSL = `
#if __VERSION__ >= 300
uniform highp sampler2DArray cityAtlas;
uniform highp sampler2D cityPages;
uniform vec4 cityAreas[2];
uniform float citySpan;
uniform int cityOn;

float cityTileSample(vec2 p, vec2 anchor, vec2 axis, float layer, float lod) {
    float scale = exp2(lod);
    vec2 local = (p - floor(anchor / scale) * 256.0 * scale) / scale;
    float sum = 0.0;
    for (int tap = 0; tap < 4; tap++) {
        vec2 q = local + axis / scale * ((float(tap) + 0.5) / 4.0 - 0.5);
        sum += texture(cityAtlas, vec3((clamp(q, vec2(-3.5), vec2(259.5)) + 4.0) / 264.0, layer)).r;
    }
    return 0.25 * sum;
}

vec3 cityDetail(vec2 uv, vec3 globalLight) {
    if (cityOn == 0) return globalLight;
    vec2 ll = vec2(uv.x*360.0-180.0, uv.y*180.0-90.0);
    vec2 dx = dFdx(ll)*vec2(240.0,-240.0), dy = dFdy(ll)*vec2(240.0,-240.0);
    float a = dot(dx,dx), b = dot(dx,dy), c = dot(dy,dy);
    float disc = sqrt(max(0.0,(a-c)*(a-c)+4.0*b*b)), high = 0.5*(a+c+disc);
    float footprint = max(sqrt(max(0.0,0.5*(a+c-disc))),sqrt(high)/4.0);
    vec2 axis = abs(b)>1e-6 ? normalize(vec2(b,high-a)) : (a>=c ? vec2(1,0) : vec2(0,1));
    axis = dx*axis.x+dy*axis.y;
    for (int i=0;i<2;i++) {
        vec4 region = cityAreas[i];
        vec2 cell = (ll-region.xy)*vec2(1,-1)/citySpan;
        if (any(lessThan(cell,vec2(0))) || any(greaterThanEqual(cell,region.zw))) continue;
        ivec2 ij = ivec2(cell) + ivec2(16*i,0);
        vec4 page = texelFetch(cityPages,ij,0);
        if (page.x < 0.5) return globalLight;
        vec2 p = cell*256.0;
        float value = cityTileSample(p,cell,axis,page.x-1.0,page.y);
        vec3 baseline = globalLight;
        float parentLod = floor(page.z/128.0);
        if (page.z > 0.5 && page.w < 1.0) {
            baseline = vec3(cityTileSample(p,cell,axis,mod(page.z,128.0)-1.0,parentLod));
        }
        vec3 shaded = mix(baseline,vec3(value),page.w);
        // Reproduce the coarser neighbor at a mixed-level boundary, within its gutter.
        vec2 fractional = fract(cell);
        vec2 nearEdge = min(fractional,1.0-fractional);
        ivec2 direction = ivec2(step(vec2(0.5),fractional))*2-1;
        if (min(nearEdge.x,nearEdge.y) < 0.125) {
            bool across = nearEdge.x < nearEdge.y;
            ivec2 offset = across ? ivec2(direction.x,0) : ivec2(0,direction.y);
            ivec2 neighbor = ivec2(cell)+offset;
            if (all(greaterThanEqual(neighbor,ivec2(0))) && all(lessThan(neighbor,ivec2(region.zw)))) {
                vec4 adjacent = texelFetch(cityPages,ij+offset,0);
                float distance = 256.0 * min(nearEdge.x,nearEdge.y);
                if (adjacent.x < 0.5) {
                    shaded = mix(globalLight,shaded,smoothstep(0.0,16.0,distance));
                } else if (adjacent.y > page.y) {
                    float coarse = cityTileSample(p,vec2(neighbor)+0.5,axis,adjacent.x-1.0,adjacent.y);
                    shaded = mix(vec3(coarse),shaded,smoothstep(0.0,2.0*exp2(adjacent.y),distance));
                }
            }
        }
        vec2 border = min(cell,region.zw-cell)*256.0;
        float edge = smoothstep(0.0,32.0,min(border.x,border.y));
        float blend = edge*(1.0-smoothstep(7.0,11.0,footprint));
        return mix(globalLight,shaded,blend);
    }
    return globalLight;
}
#else
vec3 cityDetail(vec2 uv, vec3 globalLight) { return globalLight; }
#endif
`;
