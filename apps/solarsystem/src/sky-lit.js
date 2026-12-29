// Gives the materials of the flying rocket the light of the sky and the Earth, and dims the Sun by the air (src/sky-light.mjs).
// Light for the graphics card: five colors a material, worked out again only when the height or the Sun has changed.
import * as THREE from 'three';
import { verticalAlong } from './earth-shape.mjs';
import { lightAround } from './sky-light.mjs';

const SIDES = ['up', 'down', 'toward', 'away', 'across'];
export const SKY_LIT_GLSL = `
uniform vec3 skySides[ 5 ];     // from above, below, the Sun's side, the other side, and across
uniform vec3 skySun;            // part of the Sun's light that the air lets through
uniform mat3 skyAxes;           // from the scene's axes to: up, toward the Sun, across
vec3 skyLit( vec3 n ) {
    vec3 a = skyAxes * ( vec4( n, 0.0 ) * viewMatrix ).xyz, w = a * a;
    return w.x * ( a.x > 0.0 ? skySides[ 0 ] : skySides[ 1 ] ) + w.y * ( a.y > 0.0 ? skySides[ 2 ] : skySides[ 3 ] ) + w.z * skySides[ 4 ];
}
`;

/** pole: the Earth's, in the scene's axes. Uniforms for one body, and their update. */
export function createSkyLight(pole) {
    const uniforms = {
        skySides: { value: SIDES.map(() => new THREE.Vector3()) }, skySun: { value: new THREE.Vector3(1, 1, 1) }, skyAxes: { value: new THREE.Matrix3() }
    };
    const up = new THREE.Vector3(), sun = new THREE.Vector3(), across = new THREE.Vector3(), place = new THREE.Vector3();
    const north = pole.toArray();
    let highNow = -1, muNow = 2;
    return {
        uniforms,
        /** at, earth: places in the scene, whose origin is the Sun; unitsPerM: scene units in a meter. */
        update(tables, at, earth, unitsPerM) {
            const v = verticalAlong(place.subVectors(at, earth).multiplyScalar(0.001 / unitsPerM).toArray(), north), high = Math.max(0, v.high);
            up.fromArray(v.up);
            sun.copy(at).negate().normalize();
            const mu = up.dot(sun);
            sun.addScaledVector(up, -mu).normalize();
            across.crossVectors(up, sun);
            uniforms.skyAxes.value.set(up.x, up.y, up.z, sun.x, sun.y, sun.z, across.x, across.y, across.z);
            // Smaller changes cannot be seen.
            if (Math.abs(high - highNow) < 0.02 + 0.02 * highNow && Math.abs(mu - muNow) < 0.002) return;
            highNow = high; muNow = mu;
            const light = lightAround(tables, high, mu);
            uniforms.skySun.value.fromArray(light.sun);
            SIDES.forEach((side, i) => uniforms.skySides.value[i].fromArray(light[side]));
        }
    };
}
