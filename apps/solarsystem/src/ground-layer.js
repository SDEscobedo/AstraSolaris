// Draws the ground tiles of src/ground-tiles.mjs (issue #241, docs/ground-tiles.md).
//
// The tiles are drawn in one call, with Earth's own material: the same light, air, eclipse, city lights and
// exposure, with the tile's height and color in place of the globe's. Every position is worked out from the
// tile's center, and the center from the camera in 64-bit numbers. A worker decodes the files; the graphics
// card gets them in small pieces, a few per frame, into textures reserved when the camera first comes near.
import * as THREE from 'three';
import { GROUPS, FADE_SECONDS, MORPH_START, GROUND_RADIUS_KM, groundTree, selectTiles, levelRange, nextDetail, nextFit, PAD } from './ground-tiles.mjs';
import { EARTH_E2, acrossKm, toRound, verticalAt } from './earth-shape.mjs';
import { groundRegion } from './ground-region.js';
import { FLAME_LIGHT_GLSL, flameLight } from './launch-plume.js';
import { createPadLayer, padShadow, PAD_SHADOW_GLSL } from './pad-layer.js';

const DIRECTORY = './../app/textures/ground-tiles/', WORKER = './../build/ground-worker.js';
const FLOATS = 28;
const REQUESTS = 6;                 // files on their way at a time
const UPLOAD_MS = 1.2;              // time for uploads in a frame
const UPLOAD_BYTES = 600000;        // and their size
const ROWS = 66;                    // rows of a picture in a piece
const AHEAD = [0, 0.6, 1.4, 2.6, 4];    // seconds ahead on the path to load for
const NEAR = 0.01;                  // the camera's near plane elsewhere, scene units

const VERTEX_PARS = `
attribute vec4 tileOrigin;   // center from the camera, in the camera's axes (scene units); level
attribute vec4 tileEast;     // unit vector; width in longitude and latitude, radians
attribute vec4 tileNorth;    // unit vector; range of the level, scene units
attribute vec4 tileUp;       // unit vector; how far it has appeared, 0 to 1
attribute vec4 tilePlace;    // center in the globe's picture; sine and cosine of the latitude
attribute vec4 tileLayer;    // layer; layer of the tile it replaced (-1: the globe) and its quarter of it
attribute vec4 tileAbove;    // the same for the tile that one replaced: layer, quarter; how far that one has appeared
uniform highp sampler2DArray groundHeights;
uniform mat3 groundToEarth;
uniform vec3 groundCamera;
uniform float groundUnitsPerKm;
varying vec2 vGroundAt;
varying vec2 vGroundCoarseAt;
flat varying vec4 vGroundTile;
flat varying vec4 vGroundAbove;
varying float vGroundSkirt;
// sin() of a graphics card may be wrong by 1e-7, 0.6 m on Earth, for any angle; these are under 0.06.
float groundSin( float x ) { float q = x * x; return x * ( 1.0 - q / 6.0 * ( 1.0 - q / 20.0 ) ); }
vec3 groundRead( ivec2 at, float layer ) { return texelFetch( groundHeights, ivec3( at + 1, int( layer ) ), 0 ).xyz; }
// The surface of a tile between its corners: the same triangles as the mesh.
vec3 groundSurface( vec2 at, float layer ) {
    vec2 cell = min( floor( at ), CELLS - 1.0 ), part = at - cell;
    ivec2 a = ivec2( cell );
    return groundRead( a, layer ) * ( 1.0 - max( part.x, part.y ) ) + groundRead( a + 1, layer ) * min( part.x, part.y )
        + groundRead( part.x > part.y ? a + ivec2( 1, 0 ) : a + ivec2( 0, 1 ), layer ) * abs( part.x - part.y );
}
// Part of a level at a distance, in ranges of the level.
float groundWhole( float d ) { return 1.0 - clamp( ( d - ${MORPH_START.toFixed(3)} ) / ${(1 - MORPH_START).toFixed(3)}, 0.0, 1.0 ); }
`;
// position: column and row of a corner, 0 to CELLS, and 1 in z on the skirt that hides cracks.
const VERTEX = `
    vec2 gAt = position.xy / CELLS;
    ivec2 gCorner = ivec2( position.xy );
    float gFar;
    // The spheroid's radius of curvature across the meridian at the center (src/earth-shape.mjs).
    float gRadius = groundUnitsPerKm * ${acrossKm(0).toFixed(4)} / sqrt( 1.0 - ${EARTH_E2.toFixed(12)} * tilePlace.z * tilePlace.z );
    vec3 gOwn = groundRead( gCorner, tileLayer.x );
    vec2 gAngle = ( gAt - 0.5 ) * vec2( tileEast.w, - tileEast.w );   // longitude and latitude from the center
    float gHalfE = groundSin( 0.5 * gAngle.x ), gHalfN = groundSin( 0.5 * gAngle.y ), gSinN = groundSin( gAngle.y );
    float gCos = tilePlace.w * ( 1.0 - 2.0 * gHalfN * gHalfN ) - tilePlace.z * gSinN;
    // The vertical, less the center's: small differences only, so that nothing is lost in 32 bits.
    vec3 gFlat = vec3( gCos * groundSin( gAngle.x ), gSinN + 2.0 * gCos * tilePlace.z * gHalfE * gHalfE,
        - 2.0 * gHalfN * gHalfN - 2.0 * gCos * tilePlace.w * gHalfE * gHalfE );
    // The place on the spheroid from the center, in its radius: that of the vertical on a sphere, the change of the radius of
    // curvature (gWider, relative), and the flattening along the Earth's axis.
    float gSine = gFlat.y * tilePlace.w + gFlat.z * tilePlace.z, gSinHere = tilePlace.z + gSine;
    float gMore = ${EARTH_E2.toFixed(12)} * gSine * ( 2.0 * tilePlace.z + gSine ) / ( 1.0 - ${EARTH_E2.toFixed(12)} * gSinHere * gSinHere );
    float gWider = gMore / ( 1.0 + sqrt( 1.0 + gMore ) );
    vec3 gPlace = gFlat + gWider * ( gFlat + vec3( 0.0, 0.0, 1.0 ) ) - ${EARTH_E2.toFixed(12)} * ( gSine + gWider * gSinHere ) * vec3( 0.0, tilePlace.w, tilePlace.z );
    vec3 gView = tileOrigin.xyz + gRadius * ( gPlace.x * tileEast.xyz + gPlace.y * tileNorth.xyz + gPlace.z * tileUp.xyz );
    // What is shown depends on the distance alone, whichever tile shows it: the tile turns into the coarser one, and
    // that one, farther away, into the next. Tiles of different levels thus meet at the same height.
    gFar = length( gView ) / tileNorth.w;
    float gWeight = tileUp.w * groundWhole( gFar );
    vec3 gHeight = gOwn;
    if ( tileLayer.y >= 0.0 && gWeight < 1.0 ) {
        vec2 gUp = 0.5 * ( position.xy + tileLayer.zw * CELLS );
        gHeight = groundSurface( gUp, tileLayer.y );
        float gAbove = tileAbove.w * groundWhole( 0.5 * gFar );
        if ( tileAbove.x >= 0.0 && gAbove < 1.0 ) gHeight = mix( groundSurface( 0.5 * ( gUp + tileAbove.yz * CELLS ), tileAbove.x ), gHeight, gAbove );
        gHeight = mix( gHeight, gOwn, gWeight );
    }
    vec3 gUpHere = normalize( gFlat + vec3( 0.0, 0.0, 1.0 ) );
    vec3 gDirection = gUpHere.x * tileEast.xyz + gUpHere.y * tileNorth.xyz + gUpHere.z * tileUp.xyz;
    gView += gDirection * ( groundUnitsPerKm * gHeight.x - position.z * ( gRadius * tileEast.w * 0.02 + groundUnitsPerKm * 0.005 ) );
    vec3 gEast = normalize( tileEast.xyz - gDirection * dot( tileEast.xyz, gDirection ) );
    vec3 gNorth = normalize( tileNorth.xyz - gDirection * dot( tileNorth.xyz, gDirection ) );
    vec3 gNormal = normalize( gDirection - gHeight.y * gEast - gHeight.z * gNorth );
    vGroundAt = gAt;
    vGroundSkirt = position.z;
    vGroundCoarseAt = 0.5 * ( gAt + tileLayer.zw );
    vGroundTile = vec4( tileLayer.xy, tileNorth.w, tileUp.w );
    vGroundAbove = tileAbove;
    vUv = tilePlace.xy + gAngle / vec2( 2.0 * PI, PI );
`;
const FRAGMENT_PARS = `
uniform highp sampler2DArray groundPictures;
uniform vec4 groundEdges;
varying vec2 vGroundAt;
varying vec2 vGroundCoarseAt;
flat varying vec4 vGroundTile;
flat varying vec4 vGroundAbove;
varying float vGroundSkirt;
float groundWhole( float d ) { return 1.0 - clamp( ( d - ${MORPH_START.toFixed(3)} ) / ${(1 - MORPH_START).toFixed(3)}, 0.0, 1.0 ); }
vec4 groundPicture( vec2 at, float layer, vec2 dx, vec2 dy ) {
    return textureGrad( groundPictures, vec3( at * GROUND_SCALE + GROUND_SHIFT, layer ), dx * GROUND_SCALE, dy * GROUND_SCALE );
}
// Part of the color that comes from the tiles: none at the edge of their region, where the globe goes on.
float groundPart( vec2 uv ) {
    vec2 inside = min( uv - groundEdges.xy, groundEdges.zw - uv ) * vec2( 360.0, 180.0 );
    return smoothstep( 0.05, 1.8, min( inside.x, inside.y ) );
}
`;
const FRAGMENT_MAP = `
#include <map_fragment>
    vec2 gDx = dFdx( vGroundAt ), gDy = dFdy( vGroundAt );
    // As the heights: a color that depends on the distance alone.
    float gFar = length( vViewPosition ) / vGroundTile.z, gFull = vGroundTile.w * groundWhole( gFar );
    float gPart = groundPart( vUv );
    vec4 gColor = vec4( 0.0 );
    if ( gFull > 0.0 ) gColor = gFull * groundPicture( vGroundAt, vGroundTile.x, gDx, gDy );
    if ( gFull < 1.0 ) {
        if ( vGroundTile.y >= 0.0 ) {
            float gAbove = vGroundAbove.x < 0.0 ? 1.0 : vGroundAbove.w * groundWhole( 0.5 * gFar );
            if ( gAbove > 0.0 ) gColor += ( 1.0 - gFull ) * gAbove * groundPicture( vGroundCoarseAt, vGroundTile.y, 0.5 * gDx, 0.5 * gDy );
            if ( gAbove < 1.0 ) gColor += ( 1.0 - gFull ) * ( 1.0 - gAbove ) * groundPicture( 0.5 * ( vGroundCoarseAt + vGroundAbove.yz ), vGroundAbove.x, 0.25 * gDx, 0.25 * gDy );
        } else { gPart *= gFull; gColor /= max( gFull, 1e-4 ); }
    }
    diffuseColor.rgb = mix( diffuseColor.rgb, gColor.rgb, gPart );
`;
// The globe's relief is only for the part of the color that is the globe's. Its axes are known here; three.js works them
// out from how vUv changes between pixels, which is lost in rounding near the ground.
const FRAGMENT_NORMAL = `
    vec3 gTilt = texture2D( normalMap, vUv ).xyz * 2.0 - 1.0;
    gTilt.xy *= normalScale * ( 1.0 - gPart );
    normal = normalize( vGroundEast * gTilt.x + cross( normal, vGroundEast ) * gTilt.y + normal * gTilt.z );
    airShade = padSunlight( - vViewPosition + normal * padMeters * 0.35 );
    flameGround = flameLit( - vViewPosition, normal );
`;

function replaced(source, from, to) {
    if (source.indexOf(from) < 0) throw new Error('Ground tiles: the shader has no ' + from);
    return source.replace(from, to);
}

/** Earth's material for the tiles: the globe's own shader with the tile's place, height and color. */
function groundMaterial(globe, manifest, uniforms) {
    const material = new THREE.MeshStandardMaterial().copy(globe), width = manifest.size + 2 * manifest.gutter;
    material.userData = { eclipse: true, air: true, ground: true };
    material.defines = Object.assign({}, globe.defines, { GROUND_TILE: '', CELLS: manifest.cells.toFixed(1),
        GROUND_SCALE: (manifest.size / width).toFixed(9), GROUND_SHIFT: (manifest.gutter / width).toFixed(9) });
    material.onBeforeCompile = function (shader) {
        globe.onBeforeCompile(shader);
        Object.assign(shader.uniforms, uniforms, padShadow, flameLight);
        let v = shader.vertexShader, f = shader.fragmentShader;
        v = replaced(v, '#include <common>', '#include <common>\nvarying vec3 vGroundEast;\n' + VERTEX_PARS);
        v = replaced(v, '#include <uv_vertex>', VERTEX);
        v = replaced(v, '#include <defaultnormal_vertex>', 'vec3 transformedNormal = gNormal; vGroundEast = gEast;');
        v = replaced(v, '#include <begin_vertex>', 'vec3 transformed = groundCamera + groundToEarth * gView;');
        v = replaced(v, '#include <project_vertex>', 'vec4 mvPosition = vec4( gView, 1.0 ); gl_Position = projectionMatrix * mvPosition;');
        // Seen from Earth's center: the scene's own positions are too coarse in 32 bits.
        v = replaced(v, 'vEclWorld = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;', 'vEclWorld = mat3( modelMatrix ) * transformed;');
        while (f.indexOf('( vEclWorld - eclCenter )') >= 0) f = f.replace('( vEclWorld - eclCenter )', 'vEclWorld');
        f = replaced(f, '#include <common>', '#include <common>\nvarying vec3 vGroundEast;\n' + FRAGMENT_PARS + PAD_SHADOW_GLSL + FLAME_LIGHT_GLSL + 'vec3 flameGround = vec3( 0.0 );\n');
        f = replaced(f, '( cities + moon + glow )', '( cities + moon + glow + picture * flameGround )');
        f = replaced(f, '#include <map_fragment>', FRAGMENT_MAP);
        f = replaced(f, 'airSea = 1.0 - texelRoughness.g;', 'airSea = mix( 1.0 - texelRoughness.g, gColor.a, gPart ); roughnessFactor = roughness * ( 1.0 - airSea );');
        // The skirt is only for what no tile covers: behind the tiles, by 0.4 % of the distance.
        f = replaced(f, '#include <logdepthbuf_fragment>', '#include <logdepthbuf_fragment>\n    if ( vGroundSkirt > 0.0 ) gl_FragDepthEXT += 1e-4;');
        f = replaced(f, '#include <normal_fragment_maps>', FRAGMENT_NORMAL);
        shader.vertexShader = v;
        shader.fragmentShader = f;
    };
    material.customProgramCacheKey = function () { return 'ground tile'; };
    return material;
}

/** A square of cells with a skirt around it. */
function tileGrid(cells) {
    const n = cells + 3, position = new Float32Array(3 * n * n), index = [];
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const x = Math.min(cells, Math.max(0, i - 1)), y = Math.min(cells, Math.max(0, j - 1));
        position.set([x, y, i === 0 || j === 0 || i === n - 1 || j === n - 1 ? 1 : 0], 3 * (j * n + i));
        if (i < n - 1 && j < n - 1) { const a = j * n + i, b = a + 1, c = a + n, d = c + 1; index.push(a, c, d, a, d, b); }
    }
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
    geometry.setIndex(new THREE.BufferAttribute(new Uint16Array(index), 1));
    return geometry;
}

export function createGround(renderer) {
    const gl = renderer.getContext(), stats = { uploads: 0, bytes: 0, files: 0, drawn: 0, waiting: 0, detail: 1, setupMs: 0 };
    let state = 'idle', tree = null, manifest = null, worker = null, mesh = null, uniforms = null, instances = null, buffer = null;
    let pictures = null, heights = null, clock = 0, detail = 1, frameMs = 16.7, turn = 0, loading = 0;
    // Every tile drawn is on the card, so there are never more than its layers.
    const groups = GROUPS.find(function (n) { return 4 * n <= gl.getParameter(gl.MAX_ARRAY_TEXTURE_LAYERS); }) || 0, MAX_TILES = 4 * groups;
    let fit = 1, globe = null, pad = null;
    const slots = [], spare = [], uploads = [], waiting = new Map(), jobs = new Map();
    const toEarth = new THREE.Matrix4(), earthToView = new THREE.Matrix4(), screen = new THREE.Vector2(), v = new THREE.Vector3();
    const view = new THREE.Matrix4(), frustum = new THREE.Frustum(), future = new THREE.Matrix4(), rotation = new THREE.Matrix3();

    const supported = renderer.capabilities.isWebGL2 && groups > 0 && typeof Worker === 'function' && typeof OffscreenCanvas === 'function' &&
        typeof DecompressionStream === 'function' && typeof createImageBitmap === 'function';

    /** The manifest and the worker. */
    function start() {
        state = 'loading';
        fetch(DIRECTORY + 'manifest.json').then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then(function (value) {
            worker = new Worker(WORKER);
            worker.onmessage = received;
            worker.onerror = function () { state = 'failed'; groundRegion.on.value = 0; if (mesh) mesh.visible = false; };
            manifest = value;
            tree = groundTree(manifest);
            state = 'reserving';
        }).catch(function (error) { state = 'failed'; console.warn('Ground tiles unavailable: ' + error.message); });
    }

    function texture(target, levels, format, size, layers, filter, anisotropic) {
        const handle = gl.createTexture(), wrapper = new THREE.DataTexture2DArray();
        // three.js only binds it: at version 0 it never sends or changes a texture.
        wrapper.version = 0;
        renderer.properties.get(wrapper).__webglTexture = handle;
        renderer.state.activeTexture(gl.TEXTURE0);
        renderer.state.bindTexture(target, handle);
        gl.texStorage3D(target, levels, format, size, size, layers);
        gl.texParameteri(target, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(target, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, filter);
        gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, levels > 1 ? gl.LINEAR_MIPMAP_LINEAR : filter);
        const extension = anisotropic && gl.getExtension('EXT_texture_filter_anisotropic');
        if (extension) gl.texParameterf(target, extension.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, renderer.capabilities.getMaxAnisotropy()));
        return { handle: handle, wrapper: wrapper };
    }

    function setup(earth) {
        const t = performance.now(), width = manifest.size + 2 * manifest.gutter;
        pictures = texture(gl.TEXTURE_2D_ARRAY, 3, gl.SRGB8_ALPHA8, width, MAX_TILES, gl.LINEAR, true);
        heights = texture(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA32F, manifest.cells + 3, MAX_TILES, gl.NEAREST, false);
        const edges = new THREE.Vector4((manifest.lon - manifest.span / 2) / 360 + 0.5, (manifest.lat - manifest.span / 2) / 180 + 0.5,
            (manifest.lon + manifest.span / 2) / 360 + 0.5, (manifest.lat + manifest.span / 2) / 180 + 0.5);
        groundRegion.edges.value.copy(edges);
        uniforms = { groundPictures: { value: pictures.wrapper }, groundHeights: { value: heights.wrapper }, groundEdges: { value: edges },
            groundToEarth: { value: rotation }, groundCamera: { value: new THREE.Vector3() }, groundCameraKm: { value: 0 }, groundUnitsPerKm: { value: 1 } };
        const geometry = tileGrid(manifest.cells);
        instances = new Float32Array(MAX_TILES * FLOATS);
        buffer = new THREE.InstancedInterleavedBuffer(instances, FLOATS, 1);
        buffer.setUsage(THREE.DynamicDrawUsage);
        ['tileOrigin', 'tileEast', 'tileNorth', 'tileUp', 'tilePlace', 'tileLayer', 'tileAbove'].forEach(function (name, i) {
            geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(buffer, 4, 4 * i));
        });
        geometry.instanceCount = 0;
        mesh = new THREE.Mesh(geometry, groundMaterial(earth.material, manifest, uniforms));
        mesh.name = 'Ground tiles';
        mesh.frustumCulled = false;
        mesh.renderOrder = 1;           // after the globe, whose uniforms it shares
        earth.add(mesh);
        for (let i = groups - 1; i >= 0; i--) slots.push(i);
        pad = createPadLayer(renderer, { groundCamera: uniforms.groundCamera, groundCameraKm: uniforms.groundCameraKm, groundToEarth: uniforms.groundToEarth }, earth);
        stats.setupMs = performance.now() - t;
        state = 'ready';
    }

    // ------------------------------------------------------------------------------ files and uploads
    /** soon: 0 if the group is for the view of now, else for one later on the path. */
    function request(group, soon) {
        if (group.parent && group.parent.group.slot < 0) return true;      // after the coarser one
        let slot = slots.pop();
        if (slot === undefined) {
            // The group unused for longest, with nothing sharper on the card.
            let oldest = null;
            tree.groups.forEach(function (g) { if (g.slot >= 0 && g.state === 'ready' && g.children === 0 && g.used < clock - (soon ? AHEAD.length : 1) && (!oldest || g.used < oldest.used)) oldest = g; });
            if (!oldest) return false;
            slot = oldest.slot;
            drop(oldest);
            slots.pop();
        }
        group.slot = slot;
        group.state = 'loading';
        group.fade = 0;
        if (group.parent) group.parent.group.children++;
        loading++;
        const id = stats.files++, old = spare.pop(), base = new URL(DIRECTORY, window.location.href).href;
        jobs.set(id, group);
        worker.postMessage({ id: id, url: base + group.file, group: { level: group.level, y: group.y }, manifest: manifest, spare: old }, old ? [old.color, old.heights] : []);
        return true;
    }
    function drop(group) {
        slots.push(group.slot);
        group.slot = -1;
        group.state = 'none';
        if (group.parent) group.parent.group.children--;
    }
    function received(event) {
        const answer = event.data, group = jobs.get(answer.id);
        jobs.delete(answer.id);
        if (answer.error) {
            loading--;
            drop(group);
            group.state = 'failed';     // the coarser tile stays
            console.warn('Ground tile ' + group.file + ': ' + answer.error);
            return;
        }
        stats.bytes += group.bytes;
        group.answer = answer;
        const n = manifest.size + 2 * manifest.gutter, corners = manifest.cells + 3, one = 4 * (n * n + n * n / 4 + n * n / 16);
        const color = new Uint8Array(answer.color), high = new Float32Array(answer.heights);
        for (let q = 0; q < 4; q++) {
            const layer = 4 * group.slot + q;
            uploads.push({ into: heights, level: 0, y: 0, width: corners, rows: corners, layer: layer, data: high.subarray(4 * q * corners * corners, 4 * (q + 1) * corners * corners) });
            for (let level = 0, at = q * one, m = n; level < 3; at += 4 * m * m, m /= 2, level++) {
                for (let y = 0; y < m; y += ROWS) {
                    const rows = Math.min(ROWS, m - y);
                    uploads.push({ into: pictures, level: level, y: y, width: m, rows: rows, layer: layer, data: color.subarray(at + 4 * m * y, at + 4 * m * (y + rows)) });
                }
            }
        }
        uploads.push({ done: group });
    }
    /** Sends pieces to the graphics card until the time or the size for this frame is used. */
    function upload(late, frame) {
        if (!uploads.length) return;
        // A computer that draws few frames sends more in each: 2 % of its time.
        const end = performance.now() + Math.max(late ? UPLOAD_MS / 2 : UPLOAD_MS, Math.min(20, 0.02 * frame));
        const most = (late ? UPLOAD_BYTES / 4 : UPLOAD_BYTES) * Math.max(1, Math.min(20, frame / 34));
        let bytes = 0, bound = null;
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
        renderer.state.activeTexture(gl.TEXTURE0);
        while (uploads.length) {
            const piece = uploads.shift();
            if (piece.done) {
                const group = piece.done;
                group.state = 'ready';
                loading--;
                spare.push({ color: group.answer.color, heights: group.answer.heights });
                group.answer = null;
                continue;
            }
            if (bound !== piece.into) renderer.state.bindTexture(gl.TEXTURE_2D_ARRAY, piece.into.handle);
            bound = piece.into;
            gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, piece.level, 0, piece.y, piece.layer, piece.width, piece.rows, 1, gl.RGBA,
                piece.into === heights ? gl.FLOAT : gl.UNSIGNED_BYTE, piece.data);
            stats.uploads++;
            bytes += piece.data.byteLength;
            if (bytes > most || performance.now() > end) break;
        }
    }
    // ------------------------------------------------------------------------------ each frame
    function planesFor(camera, earthMatrix, kmPerUnit) {
        future.copy(camera.projectionMatrix).multiply(camera.matrixWorldInverse).multiply(earthMatrix);
        frustum.setFromProjectionMatrix(future);
        // The near and far planes are left out: tiles behind the camera fail the sides.
        return [0, 1, 2, 3].map(function (i) { const p = frustum.planes[i]; return [p.normal.x, p.normal.y, p.normal.z, p.constant * kmPerUnit]; });
    }
    const isReady = function (group) { return group.state === 'ready'; }, always = function () { return true; }, nothing = function () {};
    let wanted = 0;

    /**
     * Before each frame. ahead(seconds): a camera at its place on the path then, or null; ms: the date.
     */
    function update(scene, camera, delta, ahead, ms, separateRocket) {
        if (!supported || state === 'failed') return;
        // Found once: the search goes through the whole scene.
        if (!globe || !globe.parent) globe = scene.getObjectByName('Earth');
        const earth = globe;
        if (!earth || !earth.isMesh || !earth.material.userData.air) return;
        const unitsPerKm = earth.geometry.parameters.radius / GROUND_RADIUS_KM, kmPerUnit = 1 / unitsPerKm;
        earth.updateWorldMatrix(true, false);
        camera.updateMatrixWorld();
        toEarth.copy(earth.matrixWorld).invert();
        const at = v.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(toEarth).multiplyScalar(kmPerUnit).toArray();
        const high = verticalAt(at).high;
        frameMs += (Math.min(34, 1000 * delta) - frameMs) * Math.min(1, delta * 3);
        // Far away, or on the other side of Earth: nothing is loaded or drawn, and the globe is whole.
        const f = groundRegion.frame, up = (at[0] * f.up[0] + at[1] * f.up[1] + at[2] * f.up[2]) / GROUND_RADIUS_KM;
        const angle = Math.acos(Math.min(1, Math.max(-1, up * GROUND_RADIUS_KM / Math.hypot(at[0], at[1], at[2]))));
        if (high > 4000 || angle > Math.acos(Math.min(1, GROUND_RADIUS_KM / (GROUND_RADIUS_KM + Math.max(0, high)))) + 0.16) { rest(camera); return; }
        if (state === 'idle') start();
        if (state === 'reserving') setup(earth);
        else if (state !== 'ready') return;

        clock++;
        detail = nextDetail(detail, frameMs, Math.min(delta, 0.1));
        fit = nextFit(fit, wanted, groups, Math.min(delta, 0.1));
        renderer.getDrawingBufferSize(screen);
        const pixel = 2 / (camera.projectionMatrix.elements[5] * screen.y), ranges = [];
        for (let level = 0; level < manifest.levels; level++) ranges.push(levelRange(manifest, level, pixel, Math.min(detail, fit)));

        // What to draw now.
        const drawn = [];
        const planes = planesFor(camera, earth.matrixWorld, kmPerUnit);
        waiting.clear();
        selectTiles(tree, at, planes, ranges, isReady, function (tile) { drawn.push(tile); }, nothing);
        selectTiles(tree, at, planes, ranges, always, nothing, function (group) { group.used = clock; if (group.state === 'none') waiting.set(group, 0); });
        // What will be needed: one moment of the path per frame, in turn.
        turn = (turn + 1) % (AHEAD.length - 1);
        const then = ahead ? ahead(AHEAD[turn + 1]) : null;
        if (then) {
            then.updateMatrixWorld();
            v.setFromMatrixPosition(then.matrixWorld).applyMatrix4(toEarth).multiplyScalar(kmPerUnit);
            selectTiles(tree, v.toArray(), planesFor(then, earth.matrixWorld, kmPerUnit), ranges, always, nothing,
                function (group) { group.used = Math.max(group.used, clock); if (group.state === 'none' && !waiting.has(group)) waiting.set(group, AHEAD[turn + 1]); });
        }
        Array.from(waiting.entries()).sort(function (a, b) { return a[1] - b[1] || a[0].level - b[0].level; }).every(function (entry) {
            return loading < REQUESTS && request(entry[0], entry[1]);
        });
        wanted = tree.groups.reduce(function (n, group) { return n + (group.used > clock - AHEAD.length ? 1 : 0); }, 0);
        const late = frameMs > 20;
        upload(late, 1000 * delta);
        tree.groups.forEach(function (group) {
            if (group.state === 'ready' && group.fade < 1 && (!group.parent || group.parent.group.fade === 1)) group.fade = Math.min(1, group.fade + Math.min(delta, 0.05) / FADE_SECONDS);
        });

        write(drawn, camera, earth, at, ranges, unitsPerKm);
        const shown = isReady(tree.root) && drawn.length > 0;
        mesh.visible = shown;
        groundRegion.on.value = shown ? 1 : 0;
        // The near plane comes closer with the ground: 12.7 km elsewhere, and 2 m among the structures.
        setNear(camera, high < 2 ? 1.6e-6 : Math.min(NEAR, 0.15 * (high - PAD.highKm) * unitsPerKm));
        pad.update(scene, camera, high, ms, separateRocket);
        Object.assign(stats, { drawn: drawn.length, waiting: waiting.size + loading, detail: Math.min(detail, fit), wanted: wanted });
    }
    function setNear(camera, near) {
        if (Math.abs(camera.near / near - 1) < 0.02) return;
        camera.near = near;
        camera.updateProjectionMatrix();
    }
    function rest(camera) {
        if (mesh) mesh.visible = false;
        if (pad) pad.rest();
        groundRegion.on.value = 0;
        if (camera.near !== NEAR) { camera.near = NEAR; camera.updateProjectionMatrix(); }
    }

    function write(drawn, camera, earth, at, ranges, unitsPerKm) {
        view.copy(camera.matrixWorldInverse);
        earthToView.multiplyMatrices(view, earth.matrixWorld);
        const e = earthToView.elements, a = instances;
        rotation.setFromMatrix4(earthToView).transpose();
        uniforms.groundCamera.value.set(at[0] * unitsPerKm, at[1] * unitsPerKm, at[2] * unitsPerKm);
        uniforms.groundCameraKm.value = Math.hypot.apply(null, toRound(at)) - GROUND_RADIUS_KM;      // for the air
        uniforms.groundUnitsPerKm.value = unitsPerKm;
        const put = function (o, p, scale) {
            const x = p[0] * scale, y = p[1] * scale, z = p[2] * scale;
            a[o] = e[0] * x + e[4] * y + e[8] * z; a[o + 1] = e[1] * x + e[5] * y + e[9] * z; a[o + 2] = e[2] * x + e[6] * y + e[10] * z;
        };
        const from = [0, 0, 0], n = Math.min(drawn.length, MAX_TILES);
        for (let i = 0; i < n; i++) {
            const tile = drawn[i], group = tile.group, parent = group.parent, o = i * FLOATS;
            for (let k = 0; k < 3; k++) from[k] = tile.center[k] - at[k];     // 64 bits
            put(o, from, unitsPerKm);
            put(o + 4, tile.east, 1); put(o + 8, tile.north, 1); put(o + 12, tile.up, 1);
            a[o + 3] = tile.level;
            a[o + 7] = tile.deg * Math.PI / 180;
            a[o + 11] = ranges[tile.level] * unitsPerKm;
            a[o + 15] = group.fade;
            a[o + 16] = tile.lon / 360 + 0.5; a[o + 17] = tile.lat / 180 + 0.5;
            a[o + 18] = Math.sin(tile.lat * Math.PI / 180); a[o + 19] = Math.cos(tile.lat * Math.PI / 180);
            a[o + 20] = 4 * group.slot + tile.q;
            a[o + 21] = parent ? 4 * parent.group.slot + parent.q : -1;
            a[o + 22] = tile.x & 1; a[o + 23] = tile.y & 1;
            const above = parent && parent.group.parent;
            a[o + 24] = above ? 4 * above.group.slot + above.q : -1;
            a[o + 25] = parent ? parent.x & 1 : 0; a[o + 26] = parent ? parent.y & 1 : 0;
            a[o + 27] = parent ? parent.group.fade : 1;
        }
        buffer.updateRange.count = n * FLOATS;
        buffer.needsUpdate = true;
        mesh.geometry.instanceCount = n;
    }

    return {
        update: update,
        stats: stats,
        // Allow the launch clock to start once the lowest-detail ground and both pad models are ready.
        launchReady: function () {
            return !supported || state === 'failed' || (state === 'ready' && stats.drawn > 0 && pad.settled());
        },
        /** True when a view from here has all the tiles it needs, or none can come. */
        settled: function () { return !supported || state === 'failed' || (state === 'ready' && stats.waiting === 0 && uploads.length === 0 && pad.settled()); },
        /** The model of the rocket at the pad could not be loaded. */
        rocketMissing: function () { return pad !== null && pad.rocketMissing(); },
        available: function () { return supported && state !== 'failed'; }
    };
}
