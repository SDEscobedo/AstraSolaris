// The exhaust plumes of the SLS: volumes drawn by marching along each line of sight, with the brightness of
// src/plume-light.mjs, the light that they throw on the rocket, the launch pad and the ground, and their glare in
// the lens. Everything depends on the simulation clock alone, so the replay can run backwards.
// Positions are in meters in the display model's nozzle frame.
import * as THREE from 'three';
import { exposureUniform, spillUniform } from './camera-exposure.js';
import { SKY_LIT_GLSL } from './sky-lit.js';
import { ALUMINA_COLOR, ALUMINA_K, BOOSTER, EMISSIVITY, expansionAt, plumeLamps } from './plume-light.mjs';

// NASA Artemis II press kit countdown: RS-25 startup at T−6.36 s, boosters at T+0.
// The reference guide puts full rated core power about one second before liftoff.
const CORE_IGNITION_S = -6.36;
const CORE_FULL_POWER_S = -1;
// NASA Artemis II preliminary SLS flight report, NTRS 20260004347, p. 2.
export const BOOSTER_SEPARATION_S = 127.5; // by the clock in NASA's onboard film
const CORE_CUTOFF_S = 481;
// NASA switched feed still shows luminous booster exhaust about ten seconds after release.
const BOOSTER_RESIDUAL_S = 12;

export function boosterTailoff(secondsSinceRelease) {
    return 1 - THREE.MathUtils.smoothstep(secondsSinceRelease, 1, BOOSTER_RESIDUAL_S);
}

const CORE_JETS = [[-1.45, -1.45, 0.25], [-1.45, 1.45, 0.25], [1.45, -1.45, 0.25], [1.45, 1.45, 0.25]];
const CORE = { exit: 1.15, spread: 0.03, length: 34 };

const CORE_RADIUS_M = 4.2, CORE_TOP_M = 62;       // of the model's core stage

// ------------------------------------------------------------------ light on the surroundings
const PARTS = 4, LAMPS = 2 * PARTS;
/** For the shaders of the ground tiles, the launch pad and the rocket. */
export const flameLight = {
    flameOn: { value: 0 },
    /** Scene units in a meter. */
    flameMeters: { value: 1e-9 },
    /** From the camera's axes to those of the core stage and of each booster, m. */
    flameBodies: { value: [new THREE.Matrix4(), new THREE.Matrix4(), new THREE.Matrix4()] },
    /** Place from the camera in its axes, m; strength, m². */
    flameLamps: { value: Array.from({ length: LAMPS }, () => new THREE.Vector4()) }
};
export const FLAME_LIGHT_GLSL = `
uniform float flameOn;
uniform float flameMeters;
uniform vec4 flameLamps[ ${LAMPS} ];
// Light of the boosters' plumes on a white surface (camera's axes). Only the rocket shades itself.
#ifdef FLAME_SHADOWS
uniform mat4 flameBodies[ 3 ];
// Part of a lamp that a body of the rocket, a cylinder on its axis from low to high, leaves to a point.
float flamePast( mat4 body, vec3 at, vec3 lamp, float low, float high, float radius ) {
    vec3 a = ( body * vec4( at, 1.0 ) ).xyz, d = ( body * vec4( lamp, 1.0 ) ).xyz - a;
    if ( abs( d.z ) < 1e-3 ) return 1.0;
    vec2 t = clamp( ( vec2( low, high ) - a.z ) / d.z, 0.0, 1.0 );
    if ( t.x == t.y ) return 1.0;
    float near = clamp( - dot( a.xy, d.xy ) / max( dot( d.xy, d.xy ), 1e-4 ), min( t.x, t.y ), max( t.x, t.y ) );
    return smoothstep( 0.72 * radius, 0.97 * radius, length( a.xy + near * d.xy ) );
}
#endif
vec3 flameLit( vec3 view, vec3 n ) {
    if ( flameOn < 0.5 ) return vec3( 0.0 );
    vec3 at = view / flameMeters;
    float sum = 0.0;
    for ( int i = 0; i < ${LAMPS}; i ++ ) {
        vec3 to = flameLamps[ i ].xyz - at;
        float d2 = dot( to, to ) + 16.0;        // a lamp is some meters wide
        float given = flameLamps[ i ].w * max( 0.0, dot( n, to ) ) / ( d2 * sqrt( d2 ) );
#ifdef FLAME_SHADOWS
        if ( given > 0.0 ) {
            given *= flamePast( flameBodies[ 0 ], at, flameLamps[ i ].xyz, 2.0, CORE_TOP, CORE_RADIUS );
            // The plume is wider than its booster: some of it is seen past the hull.
            given *= 0.12 + 0.88 * flamePast( flameBodies[ 1 ], at, flameLamps[ i ].xyz, 0.0, BOOSTER_TOP, BOOSTER_RADIUS )
                * flamePast( flameBodies[ 2 ], at, flameLamps[ i ].xyz, 0.0, BOOSTER_TOP, BOOSTER_RADIUS );
        }
#endif
        sum += given;
    }
    return sum * vec3( ${ALUMINA_COLOR.map((c) => c.toFixed(3)).join(', ')} );
}
`;
// The Sun's light through the air; the sky's and the Earth's, with their reflection on paint and metal.
const SUNBEAM = 'getPointDirectLightIrradiance( pointLight, geometry, directLight );';
/** Lets a standard material of the flying rocket receive that light, and that of the sky (src/sky-lit.js). */
/** more: further changes to the shaders. */
export function receiveLight(material, sky, more = null) {
    material.onBeforeCompile = function (shader) {
        Object.assign(shader.uniforms, flameLight, sky.uniforms, { flameExposure: exposureUniform });
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', '#include <common>\nuniform float flameExposure;\n#define FLAME_SHADOWS\n#define CORE_TOP ' + CORE_TOP_M.toFixed(2) + '\n#define CORE_RADIUS ' + CORE_RADIUS_M.toFixed(2)
                + '\n#define BOOSTER_TOP 53.0\n#define BOOSTER_RADIUS 1.85\n' + FLAME_LIGHT_GLSL + SKY_LIT_GLSL)
            .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace(SUNBEAM, SUNBEAM + ' directLight.color *= skySun;'))
            .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directDiffuse += flameExposure * diffuseColor.rgb * flameLit( - vViewPosition, normal );\n'
                + 'reflectedLight.indirectDiffuse += flameExposure * ( diffuseColor.rgb * skyLit( normal ) + BRDF_Specular_GGX_Environment( geometry.viewDir, normal, material.specularColor, material.specularRoughness ) * skyLit( reflect( - geometry.viewDir, normal ) ) );');
        if (more) more(shader);
    };
    material.customProgramCacheKey = function () { return 'flame and sky lit' + (more || ''); };
    material.needsUpdate = true;
}

// ------------------------------------------------------------------ the plumes
const VERTEX = `
uniform float expansion;
varying vec3 vAt;
varying vec3 vEye;
varying vec4 vDepth;
void main() {
    // A cone around the plume, wide enough for its ragged edge.
    float down = - position.z * LENGTH;
    vec3 at = vec3( position.xy * ( 1.3 * EXIT * expansion + 0.4 + 1.3 * SPREAD * down ), - down );
    float meter = length( modelViewMatrix[ 0 ].xyz );
    mat3 turn = mat3( modelViewMatrix ) / meter;
    vAt = at;
    vEye = - ( modelViewMatrix[ 3 ].xyz / meter ) * turn;
    vDepth = vec4( - meter * vec3( turn[ 0 ].z, turn[ 1 ].z, turn[ 2 ].z ), - modelViewMatrix[ 3 ].z );
    gl_Position = projectionMatrix * modelViewMatrix * vec4( at, 1.0 );
}`;
const FRAGMENT = `
#include <common>
uniform float seconds;
uniform float intensity;
uniform float expansion;
uniform float exposure;
uniform float logDepthBufFC;
uniform sampler2D turbulence;
varying vec3 vAt;
varying vec3 vEye;
varying vec4 vDepth;

// Smooth noise in space; the second channel of the picture holds the next layer.
float noise( vec3 p ) {
    vec3 i = floor( p ), f = p - i;
    f = f * f * ( 3.0 - 2.0 * f );
    vec2 v = texture2D( turbulence, ( i.xy + vec2( 37.0, 17.0 ) * i.z + f.xy + 0.5 ) / 256.0 ).rg;
    return mix( v.x, v.y, f.z );
}
float radiusAt( float z ) {
    return EXIT * ( 1.0 + ( expansion - 1.0 ) * ( 1.0 - exp( - z / ( 3.0 * EXIT * expansion ) ) ) ) + SPREAD * z;
}
#ifdef SOLID
// Blackbody light of the alumina particles in linear sRGB (src/plume-light.mjs).
vec3 glow( float kelvin ) {
    float light = 66.6 * exp( - 24910.0 * ( 1.0 / kelvin - 1.0 / ${ALUMINA_K.toFixed(1)} ) );
    return light * mix( vec3( 3.0, 0.511, 0.0 ), vec3( ${ALUMINA_COLOR.map((c) => c.toFixed(3)).join(', ')} ), clamp( ( kelvin - 1600.0 ) / 727.0, 0.0, 1.0 ) );
}
#endif

void main() {
    vec3 ray = normalize( vAt - vEye );
    // The part of the line of sight inside the cone.
    float a = 1.3 * EXIT * expansion + 0.4, b = - 1.3 * SPREAD;
    float near = 0.0, far = length( vAt - vEye );
    if ( abs( ray.z ) > 1e-5 ) {
        vec2 t = vec2( - vEye.z, - LENGTH - vEye.z ) / ray.z;
        near = max( near, min( t.x, t.y ) );
        far = min( far, max( t.x, t.y ) );
    }
    float w = a + b * vEye.z, qa = dot( ray.xy, ray.xy ) - b * b * ray.z * ray.z;
    if ( qa > 1e-4 ) {
        float qb = dot( ray.xy, vEye.xy ) - b * ray.z * w, qc = dot( vEye.xy, vEye.xy ) - w * w, disc = qb * qb - qa * qc;
        if ( disc <= 0.0 ) discard;
        near = max( near, ( - qb - sqrt( disc ) ) / qa );
    }
    if ( far <= near ) discard;

    float step_ = ( far - near ) / float( STEPS ), through = 1.0, seenAt = 0.0, seen = 0.0;
    float t = near + step_ * fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) );
    vec3 light = vec3( 0.0 );
    for ( int i = 0; i < STEPS; i ++ ) {
        vec3 p = vEye + ray * t;
        float z = - p.z, r = radiusAt( z ), rho = length( p.xy ) / r, part = z / LENGTH;
        // The jet whips and surges, more the farther from the nozzle.
        float loose = smoothstep( 0.0, 0.55, part ) * r, gust = z / ( 9.0 * EXIT ) - seconds * 7.0;
        vec2 sway = vec2( noise( vec3( gust, 3.5, seconds * 4.0 ) ), noise( vec3( gust, 61.5, seconds * 4.0 ) ) ) - 0.5;
        float surge = 1.0 + 0.5 * smoothstep( 0.02, 0.5, part ) * ( noise( vec3( gust * 1.7, 131.5, seconds * 6.0 ) ) - 0.5 );
        rho = length( p.xy - 0.55 * loose * sway ) / ( r * surge );
        if ( rho < 1.3 && z > 0.0 && part < 1.0 ) {
            // Eddies grow with the plume and travel down it; the jet leaves the nozzle smooth.
            float wide = EXIT * expansion;
            vec3 q = vec3( p.xy / r * 1.7, log( 1.0 + SPREAD * z / wide ) / SPREAD * 0.8 - seconds * 27.0 );
            // The small eddies are torn apart while the large ones pass: at 60 frames a second none is seen twice.
            float eddy = 0.58 * noise( q ) + 0.42 * noise( vec3( q.xy * 2.6 + 7.3, q.z * 2.2 - seconds * 23.0 ) );
            float rough = smoothstep( 0.0, 16.0 * EXIT, z );
            float thin = EXIT * EXIT / ( r * r );
#ifdef SOLID
            float body = 1.0 - smoothstep( 0.62, 1.05, rho + ( eddy - 0.5 ) * mix( 0.25, 1.5, rough ) );
            float taken = 1.0 - exp( - ABSORPTION * thin * body * ( 1.0 - smoothstep( 0.7, 1.0, part ) ) * intensity * step_ );
            float kelvin = ${ALUMINA_K.toFixed(1)} - 900.0 * smoothstep( 0.1, 1.0, part * expansion ) - 260.0 * rho * rho + 800.0 * ( eddy - 0.5 ) * rough;
            // Cooled particles are smoke in the low Sun.
            light += through * taken * ( ${EMISSIVITY.toFixed(1)} * glow( clamp( kelvin, 1300.0, 2400.0 ) ) * intensity + vec3( 0.30, 0.25, 0.20 ) );
#else
            // Hydrogen's flame is nearly transparent: a faint column, bright only behind the shocks. Estimated.
            float body = 1.0 - smoothstep( 0.45, 1.05, rho + ( eddy - 0.5 ) * 0.9 * rough );
            float cell = 3.3 * expansion, order = floor( z / cell ), off = ( z - ( order + 0.72 ) * cell ) / ( 0.11 * cell );
            float shock = exp( - off * off ) * exp( - 7.0 * rho * rho ) * exp( - 0.45 * order ) / ( expansion * expansion );
            float fade = 1.0 - smoothstep( 0.25, 1.0, part );
            vec3 given = body * fade * thin * mix( vec3( 0.10, 0.12, 0.20 ), vec3( 0.34, 0.17, 0.07 ) * ( 0.4 + 1.2 * eddy ), smoothstep( 0.05, 0.5, part ) )
                + shock * vec3( 5.0, 3.6, 2.4 );
            float taken = 1.0 - exp( - 0.012 * body * fade * step_ );
            light += through * given * intensity * step_;
#endif
            through *= 1.0 - taken;
            float mark = through * ( taken + 0.02 * body );
            seenAt += mark * t;
            seen += mark;
        }
        if ( through < 0.01 ) break;
        t += step_;
    }
    if ( seen <= 0.0 ) discard;
    // In front of or behind the things around it, by the depth of what is seen of it.
    vec3 place = vEye + ray * ( seenAt / seen );
#ifdef USE_LOGDEPTHBUF
    float depth = 1.0 + 1e6 * max( 0.0, dot( vDepth.xyz, place ) + vDepth.w );
    gl_FragDepthEXT = log2( depth ) / ( 2.0 / logDepthBufFC + ${Math.log2(1e6).toFixed(8)} );
#endif
    gl_FragColor = vec4( exposure * light, 1.0 - through );
    #include <encodings_fragment>
}`;

// Glare: a lens spreads a little of a strong light over the picture. Law of Stiles and Holladay for the eye, 10 E / angle²
// (lux, degrees, cd/m²); a camera's lens is taken to spread LENS of it (estimated). For a plume it depends on the distance from it in meters alone.
const GLARE_REACH = 130, LENS = 0.3;
const GLARE_VERTEX = `
uniform float glareEnd;
varying vec2 vAt;
varying float vHalf;
void main() {
    float meter = length( modelViewMatrix[ 0 ].xyz );
    vec4 from = modelViewMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ), to = modelViewMatrix * vec4( 0.0, 0.0, - glareEnd, 1.0 );
    vec4 middle = 0.5 * ( from + to );
    // As seen in the picture, at the distance of the middle.
    vec2 along = ( to.xy / to.z - from.xy / from.z ) * middle.z;
    float size = length( along );
    along = size > 1e-3 * meter ? along / size : vec2( 0.0, 1.0 );
    vHalf = max( 1.0, 0.5 * size / meter );
    vAt = position.xy * vec2( ${GLARE_REACH.toFixed(1)}, vHalf + ${GLARE_REACH.toFixed(1)} );
    middle.xy += meter * ( vec2( along.y, - along.x ) * vAt.x + along * vAt.y );
    gl_Position = projectionMatrix * middle;
    if ( from.z >= 0.0 || to.z >= 0.0 ) gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
}`;
const GLARE_FRAGMENT = `
#include <common>
uniform float glareTotal;
uniform float exposure;
varying vec2 vAt;
varying float vHalf;
void main() {
    float side = max( 3.0, abs( vAt.x ) );
    float line = ( atan( ( vAt.y + vHalf ) / side ) - atan( ( vAt.y - vHalf ) / side ) ) / side / ( 2.0 * vHalf );
    float edge = max( 0.0, 1.0 - length( vec2( vAt.x, max( 0.0, abs( vAt.y ) - vHalf ) ) ) / ${GLARE_REACH.toFixed(1)} );
    gl_FragColor = vec4( exposure * glareTotal * line * edge * edge * ${(LENS / 328.3).toFixed(7)} * vec3( ${ALUMINA_COLOR.map((c) => c.toFixed(3)).join(', ')} ), 0.0 );
    #include <encodings_fragment>
}`;

function noisePicture() {
    const SIZE = 256, values = new Uint8Array(SIZE * SIZE), texels = new Uint8Array(4 * SIZE * SIZE);
    let state = 95327;
    for (let i = 0; i < values.length; i++) {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        values[i] = state >>> 24;
    }
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
        texels[4 * (y * SIZE + x)] = values[y * SIZE + x];
        texels[4 * (y * SIZE + x) + 1] = values[((y + 17) % SIZE) * SIZE + (x + 37) % SIZE];
    }
    const texture = new THREE.DataTexture(texels, SIZE, SIZE, THREE.RGBAFormat);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.minFilter = texture.magFilter = THREE.LinearFilter;
    texture.needsUpdate = true;
    return texture;
}

/** sky, boosterSky: the light around the core and around the boosters (createSkyLight). */
export function createLaunchPlume(model, boosterMounts, sky, boosterSky) {
    const seconds = { value: 0 }, expansion = { value: 1 }, turbulence = { value: noisePicture() };
    // A closed cylinder from z = 0 to -1, shaped in the vertex shader.
    const shape = new THREE.CylinderGeometry(1, 1, 1, 20, 1).rotateX(Math.PI / 2).translate(0, 0, -0.5);
    const over = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor };

    function look(name, jet, steps, defines) {
        return new THREE.ShaderMaterial(Object.assign({
            name, vertexShader: VERTEX, fragmentShader: FRAGMENT, side: THREE.BackSide, blendDst: THREE.OneMinusSrcAlphaFactor,
            extensions: { fragDepth: true },
            uniforms: { seconds, expansion, turbulence, exposure: exposureUniform, intensity: { value: 0 } },
            defines: Object.assign({ EXIT: jet.exit.toFixed(3), SPREAD: jet.spread.toFixed(4), LENGTH: jet.length.toFixed(1), STEPS: steps }, defines)
        }, over));
    }
    function add(parent, geometry, material, place, order) {
        const mesh = new THREE.Mesh(geometry, material);
        mesh.position.fromArray(place);
        mesh.frustumCulled = false;
        mesh.renderOrder = order;
        mesh.visible = false;
        parent.add(mesh);
        return mesh;
    }
    const coreLook = look('RS-25 plume', CORE, 36, {});
    const core = CORE_JETS.map((place) => add(model, shape, coreLook, place, 2));
    const square = new THREE.PlaneGeometry(2, 2);
    const boosters = boosterMounts.map(({ group, nozzleZ }) => {
        const material = look('Booster plume', BOOSTER, 44, { SOLID: '', ABSORPTION: BOOSTER.absorption.toFixed(2) });
        const glare = new THREE.ShaderMaterial(Object.assign({ name: 'Booster glare', vertexShader: GLARE_VERTEX, fragmentShader: GLARE_FRAGMENT,
            depthTest: false, blendDst: THREE.OneFactor, side: THREE.DoubleSide,
            uniforms: { glareEnd: { value: 1 }, glareTotal: { value: 0 }, exposure: exposureUniform } }, over));
        return { material, plume: add(group, shape, material, [0, 0, nozzleZ], 2), glare, halo: add(group, square, glare, [0, 0, nozzleZ], 4),
            lamps: Array.from({ length: PARTS }, () => ({ at: new THREE.Vector3(), strength: 0 })) };
    });
    boosterMounts.forEach(({ group }) => group.traverse((node) => { if (node.isMesh && node.material.isMeshStandardMaterial) receiveLight(node.material, boosterSky); }));
    model.traverse((node) => { if (node.isMesh && node.material.isMeshStandardMaterial && !node.userData.booster) receiveLight(node.material, sky); });

    const nozzle = new THREE.Vector3(), down = new THREE.Vector3(), eye = new THREE.Vector3(), back = new THREE.Matrix4();
    const summed = [0, 1].map(() => ({ at: new THREE.Vector3(), strength: 0 }));
    let clear = 1;
    /** Part of a lamp that the eye sees past the core stage; both in the model's meters. The core's axis is x = y = 0. */
    function pastCore(from, to) {
        const dx = to.x - from.x, dy = to.y - from.y, flat = dx * dx + dy * dy;
        const t = flat > 0 ? Math.min(1, Math.max(0, -(from.x * dx + from.y * dy) / flat)) : 0, z = from.z + t * (to.z - from.z);
        if (z < 0 || z > CORE_TOP_M) return 1;
        return THREE.MathUtils.smoothstep(Math.hypot(from.x + t * dx, from.y + t * dy), CORE_RADIUS_M - 1, CORE_RADIUS_M + 0.5);
    }
    return {
        update(elapsed) {
            const coreOn = elapsed >= CORE_IGNITION_S && elapsed < CORE_CUTOFF_S;
            core.forEach((mesh) => { mesh.visible = coreOn; });
            coreLook.uniforms.intensity.value = THREE.MathUtils.smoothstep(elapsed, CORE_IGNITION_S, CORE_FULL_POWER_S);
            const glow = elapsed >= 0 ? boosterTailoff(elapsed - BOOSTER_SEPARATION_S) : 0;
            for (const { plume, halo, material } of boosters) {
                plume.visible = halo.visible = glow > 0;
                material.uniforms.intensity.value = glow;
            }
            seconds.value = Math.max(0, elapsed - CORE_IGNITION_S);
        },
        /**
         * After the rocket is placed. center, seaRadius: the sphere that touches the sea at the pad; deckRadius: scene units; meters: scene units in one.
         * What of a plume is under the launcher's deck lights nothing around it.
         */
        light(center, seaRadius, deckRadius, meters) {
            flameLight.flameMeters.value = meters;
            const height = model.getWorldPosition(nozzle).distanceTo(center) - seaRadius;
            expansion.value = expansionAt(height / meters);
            for (const { plume, material, glare, lamps } of boosters) {
                plume.getWorldPosition(nozzle);
                down.set(0, 0, -1).transformDirection(plume.matrixWorld);
                const radius = nozzle.distanceTo(center), falling = -down.dot(nozzle) / radius + down.dot(center) / radius;
                clear = Math.max(1, (radius - deckRadius) / meters);
                const reach = falling > 0.01 ? clear / falling : Infinity;
                const parts = plumeLamps(reach, expansion.value, PARTS);
                // Uneven burning, some per cent.
                const s = seconds.value, power = material.uniforms.intensity.value ** 2 * (1 + 0.06 * Math.sin(53 * s) + 0.05 * Math.sin(89 * s + 1) + 0.04 * Math.sin(131 * s + 2));
                parts.forEach(({ z, strength }, i) => {
                    lamps[i].at.copy(nozzle).addScaledVector(down, z * meters);
                    lamps[i].strength = strength * power;
                });
                glare.uniforms.glareEnd.value = Math.min(reach, 0.6 * BOOSTER.length);
            }
        },
        /** Each booster's plume as one lamp, and how high the nozzles stand over the deck, m. */
        summary() {
            return { clear, lamps: boosters.map(({ lamps }, i) => {
                const one = summed[i];
                one.at.set(0, 0, 0); one.strength = 0;
                lamps.forEach(({ at, strength }) => { one.strength += strength; one.at.addScaledVector(at, strength); });
                if (one.strength > 0) one.at.divideScalar(one.strength);
                return one;
            }) };
        },
        /** For the camera that draws the frame. Returns the plumes' light on a white surface there that faces them. */
        prepare(view, shown) {
            const on = shown && boosters[0].material.uniforms.intensity.value > 0;
            flameLight.flameOn.value = spillUniform.value = on ? 1 : 0;
            if (!on) return 0;
            view.updateMatrixWorld();
            back.copy(view.matrixWorld).invert();
            eye.setFromMatrixPosition(view.matrixWorld);
            model.worldToLocal(eye);
            let there = 0;
            boosters.forEach(({ lamps, glare }) => {
                let total = 0;
                lamps.forEach(({ at, strength }) => {
                    model.worldToLocal(nozzle.copy(at));
                    total += Math.PI * strength * pastCore(eye, nozzle);
                    there += strength / (nozzle.distanceToSquared(eye) + 16);
                });
                glare.uniforms.glareTotal.value = total;
            });
            boosters.forEach(({ lamps }, b) => lamps.forEach(({ at, strength }, i) => {
                nozzle.copy(at).applyMatrix4(back).divideScalar(flameLight.flameMeters.value);
                flameLight.flameLamps.value[b * PARTS + i].set(nozzle.x, nozzle.y, nozzle.z, strength);
            }));
            // The bodies from the camera's axes, in meters: the large numbers cancel here, in 64 bits.
            [model, boosters[0].plume, boosters[1].plume].forEach((body, i) => {
                flameLight.flameBodies.value[i].copy(body.matrixWorld).invert().multiply(view.matrixWorld)
                    .multiply(back.makeScale(flameLight.flameMeters.value, flameLight.flameMeters.value, flameLight.flameMeters.value));
            });
            return there;
        }
    };
}
