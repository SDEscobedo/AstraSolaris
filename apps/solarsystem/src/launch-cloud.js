// Draws the exhaust cloud of the flame trench (src/launch-cloud.mjs) by marching along each line of sight, in the light
// of the Sun, the sky and the boosters' plumes. It follows the simulation clock and can run backwards.
import * as THREE from 'three';
import { exposureUniform } from './camera-exposure.js';
import { transmittanceToTop, EARTH_RADIUS_KM } from './atmosphere.mjs';
import { CLOUD_FROM_S, CLOUD_TO_S, GRID, SHADE, cloudGrowth } from './launch-cloud.mjs';
import { LAUNCHER_AT, TRENCH } from './launch-pad.mjs';
import { padShadow } from './pad-layer.js';
import { ALUMINA_COLOR } from './plume-light.mjs';

const WORKER = './../build/cloud-worker.js';
const KEY_S = 0.5, KEPT = 8;
const LAMPS = 3;

const VERTEX = `
precision highp float;
uniform mat4 modelViewMatrix, projectionMatrix;
uniform vec3 boxLow, boxHigh;
in vec3 position;
out vec3 vAt;
flat out vec3 vEye;
flat out vec4 vDepth;
void main() {
    vAt = mix( boxLow, boxHigh, position + 0.5 );
    float meter = length( modelViewMatrix[ 0 ].xyz );
    mat3 turn = mat3( modelViewMatrix ) / meter;
    vEye = - ( modelViewMatrix[ 3 ].xyz / meter ) * turn;
    vDepth = vec4( - meter * vec3( turn[ 0 ].z, turn[ 1 ].z, turn[ 2 ].z ), - modelViewMatrix[ 3 ].z );
    gl_Position = projectionMatrix * modelViewMatrix * vec4( vAt, 1.0 );
}`;
const FRAGMENT = `
precision highp float;
precision highp sampler3D;
uniform sampler3D gridA, gridB, dustA, dustB, lumps;
uniform vec3 lowA, sizeA, lowB, sizeB, boxLow, boxHigh;
uniform float between, growth, old, exposure, logDepthBufFC;
uniform vec3 toSun, sunlight, skylight;
uniform vec4 lamps[ ${LAMPS} ];
in vec3 vAt;
flat in vec3 vEye;
flat in vec4 vDepth;
out vec4 color;

vec4 cloud( vec3 p ) {
    vec3 a = ( p - lowA ) / sizeA, b = ( p - lowB ) / sizeB;
    vec4 ca = texture( gridA, a ), cb = texture( gridB, b );
    // Outside its grid a time has no cloud, in full light.
    if ( any( greaterThan( abs( a - 0.5 ), vec3( 0.5 ) ) ) ) ca = vec4( 0.0, 1.0, 1.0, 0.0 );
    if ( any( greaterThan( abs( b - 0.5 ), vec3( 0.5 ) ) ) ) cb = vec4( 0.0, 1.0, 1.0, 0.0 );
    return mix( ca, cb, between );
}
// Lumps on lumps, 1 on their tops. They swell with the cloud: a size that has become too large fades out, a small one comes in.
float detail( vec3 p, bool fine ) {
    float level = log2( growth ), whole = floor( level ), part = level - whole;
    vec3 q = p / growth * exp2( whole ) / 95.0;
    float sum = ( 1.0 - part ) * texture( lumps, q + 0.37 * whole ).r + 0.5 * ( 1.0 + part ) * texture( lumps, q * 2.0 + 0.37 * ( whole + 1.0 ) ).r;
    float all = 1.5 - 0.5 * part;
    if ( fine ) {
        sum += 0.25 * ( 1.0 + part ) * texture( lumps, q * 4.0 + 0.37 * ( whole + 2.0 ) ).r + ( 0.12 + 0.13 * part ) * texture( lumps, q * 8.0 + 0.37 * ( whole + 3.0 ) ).r
            + 0.10 * texture( lumps, q * 13.0 ).g;
        all += 0.47 + 0.38 * part;
    }
    return sum / all;
}
void main() {
    vec3 ray = normalize( vAt - vEye );
    vec3 way = mix( vec3( -1.0 ), vec3( 1.0 ), step( 0.0, ray ) ) / max( abs( ray ), 1e-6 );
    vec3 a = ( boxLow - vEye ) * way, b = ( boxHigh - vEye ) * way, lo = min( a, b ), hi = max( a, b );
    float t = max( 60.0, max( lo.x, max( lo.y, lo.z ) ) ), end = min( hi.x, min( hi.y, hi.z ) );
    if ( end <= t ) discard;
    float dither = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) );
    float wide = max( 9.0, ( end - t ) / 70.0 ), through = 1.0, seen = 0.0, seenAt = 0.0;
    vec3 light = vec3( 0.0 );
    float until = -1.0;         // up to here in small steps
    t += wide * dither;
    for ( int i = 0; i < 170; i ++ ) {
        if ( t > end || through < 0.02 ) break;
        vec3 p = vEye + ray * t;
        vec4 c = cloud( p );
        float fine = clamp( 0.004 * t, 2.5, 5.0 );
        if ( c.r <= 0.004 ) { t += t < until ? fine : wide; continue; }
        // The first point inside: back to where the last one was outside.
        if ( t >= until ) { until = t + wide; t -= wide - fine * dither; continue; }
        until = max( until, t + wide );
        // Near the camera, where the cloud parts, and deep in it a rough look is enough.
        if ( t < 260.0 || through < 0.3 ) fine *= 1.8;
        float lump = detail( p, true ), hollow = mix( 0.62, 0.42, old ) * ( 1.0 - lump );
        // It parts around the camera, which would see nothing else once the cloud gets there.
        float dense = clamp( ( c.r - hollow ) / mix( 0.07, 0.42, old ), 0.0, 1.0 ) * c.a * c.a * smoothstep( 60.0, 260.0, t );
        if ( dense > 0.004 ) {
            float taken = 1.0 - exp( - 0.16 * dense * fine );
            // Lumps turned to the light are brighter, the gaps between them darker.
            float relief = clamp( 0.55 + 2.4 * ( detail( p, false ) - detail( p + 14.0 * toSun, false ) ), 0.12, 1.0 );
            float open = mix( mix( 0.4, 0.75, old ), 1.0, smoothstep( 0.35, 0.85, lump ) );
            vec3 given = sunlight * ( smoothstep( 0.0, 0.85, c.g ) * relief * open ) + skylight * ( open * ( 0.25 + 0.75 * c.b ) );
            vec3 out_ = vec3( cloud( p + vec3( 9.0, 0.0, 0.0 ) ).r, cloud( p + vec3( 0.0, 9.0, 0.0 ) ).r, cloud( p + vec3( 0.0, 0.0, 9.0 ) ).r ) - c.r;
            out_ = - out_ / max( length( out_ ), 1e-3 );
            float dust = mix( texture( dustA, ( p - lowA ) / sizeA ).r, texture( dustB, ( p - lowB ) / sizeB ).r, between );
            // The flame shines on the dust from behind the steam.
            float lit = 1.0 - 0.7 * smoothstep( 0.05, 0.6, dust );
            for ( int k = 0; k < ${LAMPS}; k ++ ) {
                vec3 to = lamps[ k ].xyz - p;
                float d2 = dot( to, to ) + 300.0;
                given += lit * lamps[ k ].w / d2 * ( 0.3 + 0.7 * max( 0.0, dot( out_, to ) / sqrt( d2 ) ) ) * open * exp( - 4.0 * max( 0.0, c.r - hollow - 0.05 ) ) * vec3( ${ALUMINA_COLOR.map((v) => v.toFixed(3)).join(', ')} );
            }
            // Water droplets, and the brown dust that the boosters sweep out of the trench.
            light += through * taken * mix( vec3( 0.90, 0.875, 0.84 ), vec3( 0.34, 0.262, 0.215 ), smoothstep( 0.05, 0.75, dust + 0.5 * ( lump - 0.6 ) * step( 0.02, dust ) ) ) * given;
            through *= 1.0 - taken;
            seen += through * taken + 1e-4;
            seenAt += ( through * taken + 1e-4 ) * t;
        }
        t += fine * ( 1.0 + 0.5 * ( 1.0 - dense ) );
    }
    if ( through > 0.97 ) discard;
    vec3 place = vEye + ray * ( seenAt / seen );
    // The page's own depth (src/camera-exposure.js).
    gl_FragDepth = log2( 1.0 + 1e6 * max( 0.0, dot( vDepth.xyz, place ) + vDepth.w ) ) / ( 2.0 / logDepthBufFC + ${Math.log2(1e6).toFixed(8)} );
    color = vec4( min( exposure * light, vec3( 64.0 ) ), 1.0 - through );
}`;

function volume(data, size, format, internalFormat) {
    const texture = new THREE.DataTexture3D(data, ...size);
    texture.format = format;
    texture.internalFormat = internalFormat;
    texture.minFilter = texture.magFilter = THREE.LinearFilter;
    texture.unpackAlignment = 1;
    texture.needsUpdate = true;
    return texture;
}

/** parent: group with the pad's axes, east, north and up, in meters. */
export function createLaunchCloud(parent) {
    const empty = new Uint8Array(4 * GRID[0] * GRID[1] * GRID[2]);
    const grids = [0, 1].map(() => volume(empty, GRID, THREE.RGBAFormat, 'RGBA8')), shown = [null, null];
    const dusts = [0, 1].map(() => volume(new Uint8Array(GRID[0] * GRID[1] * GRID[2]), GRID, THREE.RedFormat, 'R8'));
    const shades = [0, 1].map(() => {
        const texture = new THREE.DataTexture(new Uint8Array(SHADE[0] * SHADE[1]), ...SHADE, THREE.RedFormat);
        texture.minFilter = texture.magFilter = THREE.LinearFilter;
        texture.unpackAlignment = 1;
        return texture;
    });
    padShadow.cloudShadeA.value = shades[0]; padShadow.cloudShadeB.value = shades[1];
    const vector = () => ({ value: new THREE.Vector3() });
    const u = { gridA: { value: grids[0] }, gridB: { value: grids[1] }, dustA: { value: dusts[0] }, dustB: { value: dusts[1] }, lumps: { value: null }, lowA: vector(), sizeA: vector(), lowB: vector(), sizeB: vector(),
        boxLow: vector(), boxHigh: vector(), between: { value: 0 }, growth: { value: 1 }, old: { value: 0 }, exposure: exposureUniform, toSun: vector(), sunlight: vector(), skylight: vector(),
        lamps: { value: Array.from({ length: LAMPS }, () => new THREE.Vector4()) } };
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.RawShaderMaterial({ name: 'Launch cloud', glslVersion: THREE.GLSL3, uniforms: u,
        vertexShader: VERTEX, fragmentShader: FRAGMENT, side: THREE.BackSide, transparent: true, blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }));
    mesh.name = 'Artemis II exhaust cloud';
    mesh.frustumCulled = false;
    mesh.renderOrder = 1.8;         // after the pad and before the plumes, which its depth hides
    mesh.visible = false;
    parent.add(mesh);

    let worker = null, sunFor = null, drawnAt = -Infinity;
    const made = new Map(), sun = new THREE.Vector3(), back = new THREE.Matrix4();
    function start() {
        worker = new Worker(WORKER);
        worker.onmessage = function ({ data }) {
            if (data.key === 'lumps') {
                const texture = volume(data.data, [data.size, data.size, data.size], THREE.RGFormat, 'RG8');
                texture.wrapS = texture.wrapT = texture.wrapR = THREE.RepeatWrapping;
                u.lumps.value = texture;
            } else if (made.has(data.key)) made.set(data.key, { grid: data.grid });
        };
        worker.onerror = function (event) { console.warn('Launch cloud: ' + event.message); };
        worker.postMessage({ key: 'lumps' });
    }
    function want(key) {
        if (made.has(key)) return made.get(key);
        made.set(key, null);
        worker.postMessage({ key, seconds: key * KEY_S, sun: sunFor });
        return null;
    }
    function show(slot, key) {
        if (shown[slot] === key) return;
        const { grid } = made.get(key), low = slot ? u.lowB : u.lowA, size = slot ? u.sizeB : u.sizeA;
        shown[slot] = key;
        const place = padShadow.cloudShadeAt.value[slot].set(0, 0, 1, 1);
        low.value.set(0, 0, -1e6); size.value.set(1, 1, 1);
        shades[slot].image.data = grid ? grid.shade : new Uint8Array(SHADE[0] * SHADE[1]).fill(255);
        shades[slot].needsUpdate = true;
        if (!grid) return;
        grids[slot].image.data = grid.data;
        grids[slot].needsUpdate = true;
        dusts[slot].image.data = grid.dust;
        dusts[slot].needsUpdate = true;
        place.set(...grid.shadeLow, grid.shadeHigh[0] - grid.shadeLow[0], grid.shadeHigh[1] - grid.shadeLow[1]);
        low.value.fromArray(grid.low);
        size.value.fromArray(grid.high).sub(low.value);
    }

    return {
        lumps: u.lumps,
        /** Towards the Sun in the pad's axes. */
        toSun: u.toSun.value,
        /** Before each frame. seconds: from liftoff. */
        update(seconds, inWindow) {
            mesh.visible = false;
            if (!inWindow) return;
            if (!worker) start();
            parent.updateWorldMatrix(true, false);
            // The Sun is at the scene's origin.
            sun.setFromMatrixPosition(parent.matrixWorld).negate().transformDirection(back.copy(parent.matrixWorld).invert());
            if (!sunFor || sun.dot(u.toSun.value) < 0.9999) {
                sunFor = sun.toArray();
                u.toSun.value.copy(sun);
                // As on the pad's structures: what the air takes from the Sun's light comes half back from the whole sky.
                const direct = sun.z > 0 ? transmittanceToTop(EARTH_RADIUS_KM + 0.1, sun.z) : [0, 0, 0], day = Math.max(0, sun.z);
                u.sunlight.value.fromArray(direct);
                u.skylight.value.fromArray(direct.map((v) => 0.5 * (1 - v) * day + 0.25 * v * day));
            }
            const at = Math.min(CLOUD_TO_S, Math.max(CLOUD_FROM_S, seconds)) / KEY_S, key = Math.floor(at);
            const pair = [want(key), want(key + 1)];
            want(key + 2);
            for (const old of made.keys()) if (made.size > KEPT && (old < key - 1 || old > key + 2)) made.delete(old);
            if (seconds <= CLOUD_FROM_S || seconds >= CLOUD_TO_S || !u.lumps.value) return;
            // Not worked out yet: the last picture stays for a moment.
            if (!pair[0] || !pair[1]) { mesh.visible = Math.abs(seconds - drawnAt) < 2; return; }
            if (!pair[0].grid && !pair[1].grid) return;
            drawnAt = seconds;
            // Each time keeps its texture: only one is sent when the clock moves on.
            const first = shown[1] === key || shown[0] === key + 1 ? 1 : 0;
            show(first, key); show(1 - first, key + 1);
            u.between.value = first ? 1 - (at - key) : at - key;
            padShadow.cloudShadeMix.value = u.between.value;
            u.growth.value = cloudGrowth(seconds);
            // Its billows go soft when nothing drives them any more.
            u.old.value = THREE.MathUtils.smoothstep(seconds, 22, 130);
            const boxes = pair.filter((p) => p.grid).map((p) => p.grid);
            u.boxLow.value.fromArray(boxes[0].low); u.boxHigh.value.fromArray(boxes[0].high);
            if (boxes[1]) { u.boxLow.value.min(sun.fromArray(boxes[1].low)); u.boxHigh.value.max(sun.fromArray(boxes[1].high)); }
            mesh.visible = true;
        },
        /** For the camera that draws the frame. */
        prepare(view) {
            if (mesh.visible) {
                // A camera inside the cloud sees everything through it: it is then drawn after the plumes.
                sun.setFromMatrixPosition(view.matrixWorld).applyMatrix4(back.copy(parent.matrixWorld).invert());
                const low = u.boxLow.value, high = u.boxHigh.value;
                mesh.renderOrder = sun.x > low.x && sun.x < high.x && sun.y > low.y && sun.y < high.y && sun.z < high.z ? 3 : 1.8;
            }
            const on = mesh.visible && u.toSun.value.z > 0.02;
            padShadow.cloudShadeOn.value = on ? 1 : 0;
            if (!on) return;
            const meter = parent.getWorldScale(sun).x;
            padShadow.cloudShadeMatrix.value.copy(parent.matrixWorld).invert().multiply(view.matrixWorld).multiply(back.makeScale(meter, meter, meter));
            padShadow.cloudShadeSun.value.copy(u.toSun.value);
        },
        /** lamps: two of { at (scene), strength (m²) }; clear: how high the nozzles stand over the deck, m. */
        light(lamps, clear) {
            if (!mesh.visible) return;
            back.copy(parent.matrixWorld).invert();
            let power = 0;
            lamps.forEach(({ at, strength }, i) => {
                sun.copy(at).applyMatrix4(back);
                u.lamps.value[i].set(sun.x, sun.y, sun.z, strength);
                power = Math.max(power, strength > 0 ? 1 : 0);
            });
            // The part of the plumes in the trench shines out of its north end.
            u.lamps.value[2].set(LAUNCHER_AT[0], TRENCH.north - 6, 9, 900 * power * Math.max(0, 1 - clear / 70));
        }
    };
}
