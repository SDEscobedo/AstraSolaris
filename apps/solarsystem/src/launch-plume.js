// Camera-facing nozzle flame sprites from the Artemis exhaust prototype (7b7dcf0).
// Positions and sprite sizes are in meters in the display model's nozzle frame.
import * as THREE from 'three';

// NASA Artemis II press kit countdown: RS-25 startup at T−6.36 s, boosters at T+0.
// The reference guide puts full rated core power about one second before liftoff.
const CORE_IGNITION_S = -6.36;
const CORE_FULL_POWER_S = -1;
// NASA Artemis II preliminary SLS flight report, NTRS 20260004347, p. 2.
export const BOOSTER_SEPARATION_S = 127;
const CORE_CUTOFF_S = 481;
// NASA switched feed still shows luminous booster exhaust about ten seconds after release.
const BOOSTER_RESIDUAL_S = 12;

export function boosterTailoff(secondsSinceRelease) {
    return 1 - THREE.MathUtils.smoothstep(secondsSinceRelease, 1, BOOSTER_RESIDUAL_S);
}

const coreJets = [
    [-1.45, -1.45, 0.25, 0], [-1.45, 1.45, 0.25, 0],
    [1.45, -1.45, 0.25, 0], [1.45, 1.45, 0.25, 0]
];

const vertex = `
attribute vec4 emitter;
attribute vec4 seed;
uniform float seconds;
uniform float intensity;
varying vec2 shape;
varying vec3 variation;
#include <common>
#include <logdepthbuf_pars_vertex>

void main() {
    shape = uv * 2.0 - 1.0;
    float age = fract(seed.x + seconds / mix(0.29, 0.43, seed.y));
    float booster = emitter.w;
    float distanceDown = age * mix(25.0, 47.0, booster) * mix(0.1, 1.0, intensity);
    float angle = seed.z * 6.2831853 + age * 2.4;
    float spread = mix(0.34, 0.72, booster) + age * age * mix(2.1, 5.1, booster);
    vec3 center = emitter.xyz + vec3(cos(angle) * spread, sin(angle) * spread, -distanceDown);
    vec2 size = vec2(mix(1.3, 1.95, booster) + age * mix(1.6, 3.5, booster),
                mix(2.0, 3.1, booster) + age * 2.6) * mix(0.78, 1.18, seed.w);
    vec4 view = modelViewMatrix * vec4(center, 1.0);
    float meter = length(modelViewMatrix[0].xyz);
    vec2 up = modelViewMatrix[2].xy + vec2(0.0, meter * 0.0001);
    up = normalize(up);
    vec2 right = vec2(up.y, -up.x);
    view.xy += meter * (right * shape.x * size.x + up * shape.y * size.y);
    variation = vec3(age, seed.w, emitter.w);
    gl_Position = projectionMatrix * view;
    #include <logdepthbuf_vertex>
}
`;

const fragment = `
uniform float seconds;
uniform float intensity;
varying vec2 shape;
varying vec3 variation;
#include <common>
#include <logdepthbuf_pars_fragment>

uniform sampler2D turbulence;

void main() {
    float edge = dot(shape, shape);
    if (edge >= 1.0) discard;
    float age = variation.x;
    vec2 p = shape + variation.y * 19.0;
    float drift = seconds;
    vec2 coarseUv = p * (3.1 / 16.0) + vec2(0.0, drift * 0.05);
    float coarse = texture2D(turbulence, coarseUv).r;
    float fine = texture2D(turbulence, p * 0.5 - vec2(drift * 0.025, 0.0)).r;
    float density = smoothstep(0.16, 0.8, coarse * 0.72 + fine * 0.28);
    float envelope = 1.0 - smoothstep(0.12, 1.0, edge);
    float hot = 1.0 - smoothstep(0.08, 0.8, age + edge * 0.29);
    vec3 orange = mix(vec3(0.89, 0.26, 0.055), vec3(1.0, 0.36, 0.045), variation.z);
    vec3 shade = mix(orange, vec3(1.0, 0.98, 0.84), hot);
    float alpha = envelope * mix(0.55, 1.0, density)
                * (1.0 - smoothstep(0.65, 1.0, age)) * intensity * 0.87;
    #include <logdepthbuf_fragment>
    gl_FragColor = vec4(shade, alpha);
    #include <encodings_fragment>
}
`;


function makePlume(parent, jets, count, seconds, turbulence) {
    const intensity = { value: 0 };
    const uniforms = { seconds, intensity, turbulence };
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1,-1,0, 1,-1,0, 1,1,0, -1,1,0], 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0,0, 1,0, 1,1, 0,1], 2));
    const origins = [], seeds = [];
    let state = 69371;
    function random() {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return state / 4294967296;
    }
    for (const emitter of jets) {
        for (let j = 0; j < count; j++) {
            origins.push(...emitter);
            seeds.push((j + random()) / count, random(), random(), random());
        }
    }
    geometry.setAttribute('emitter', new THREE.InstancedBufferAttribute(new Float32Array(origins), 4));
    geometry.setAttribute('seed', new THREE.InstancedBufferAttribute(new Float32Array(seeds), 4));
    geometry.instanceCount = seeds.length / 4;
    const material = new THREE.ShaderMaterial({
        name: 'SLS nozzle plume', uniforms, vertexShader: vertex, fragmentShader: fragment,
        transparent: true, depthWrite: false
    });
    const plume = new THREE.Mesh(geometry, material);
    plume.frustumCulled = false;
    plume.renderOrder = 2;
    plume.visible = false;
    parent.add(plume);

    return { plume, intensity };
}

export function createLaunchPlume(model, boosterMounts) {
    const seconds = { value: 0 };
    const texels = new Uint8Array(16 * 16 * 4);
    let textureSeed = 95327;
    for (let i = 0; i < texels.length; i += 4) {
        textureSeed = (Math.imul(textureSeed, 1664525) + 1013904223) >>> 0;
        texels[i] = textureSeed >>> 24;
    }
    const texture = new THREE.DataTexture(texels, 16, 16, THREE.RGBAFormat);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.minFilter = texture.magFilter = THREE.LinearFilter;
    texture.needsUpdate = true;
    const turbulence = { value: texture };
    const core = makePlume(model, coreJets, 12, seconds, turbulence);
    const boosters = boosterMounts.map(({ group, nozzleZ }) => makePlume(group, [[0, 0, nozzleZ, 1]], 24, seconds, turbulence));
    return {
        update(elapsed) {
            core.plume.visible = elapsed >= CORE_IGNITION_S && elapsed < CORE_CUTOFF_S;
            core.intensity.value = THREE.MathUtils.smoothstep(elapsed, CORE_IGNITION_S, CORE_FULL_POWER_S);
            const boosterGlow = boosterTailoff(elapsed - BOOSTER_SEPARATION_S);
            for (const { plume, intensity } of boosters) {
                plume.visible = elapsed >= 0 && boosterGlow > 0;
                intensity.value = boosterGlow;
            }
            seconds.value = Math.max(0, elapsed - CORE_IGNITION_S);
        }
    };
}
