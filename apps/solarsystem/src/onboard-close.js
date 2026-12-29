// What the onboard camera sees from centimeters away: the booster's near side, the core's sprayed foam and the strake
// beside the camera, with finer pictures than the rocket's own (docs/launch-pad.md, "Close to the onboard camera").
// The pictures are fetched when that camera is first used, and nothing of this is drawn in another view.
import * as THREE from 'three';
import { receiveLight } from './launch-plume.js';

// As in scripts/rocket-model/bake_close.py. Rows lie closer together toward the camera.
const FROM = THREE.MathUtils.degToRad(85), TO = THREE.MathUtils.degToRad(205), TOP = 53, LOW = 2.3, EYE = 54.2, NEAR = 0.3;
const BOOSTER_AXIS = 6.21;
// Height over the model's foot and radius of the turned booster, m, from the same script.
const BOOSTER = [[53.00, 0.515], [52.78, 0.589], [49.13, 1.790], [48.93, 1.833], [48.68, 1.809], [48.33, 1.809], [48.23, 1.833], [48.03, 1.809], [47.68, 1.833], [47.53, 1.809], [47.13, 1.833], [46.63, 1.809], [46.53, 1.833], [45.98, 1.809], [45.93, 1.864], [45.83, 1.862], [45.78, 1.831], [37.78, 1.831], [37.48, 1.864], [37.23, 1.831], [33.78, 1.831], [33.63, 1.832], [33.53, 1.879], [33.43, 1.882], [33.23, 1.832], [29.88, 1.831], [29.68, 1.833], [29.58, 1.877], [29.48, 1.882], [29.33, 1.868], [29.28, 1.834], [29.13, 1.831], [27.93, 1.831], [25.68, 1.831], [25.43, 1.864], [25.13, 1.831], [21.73, 1.831], [21.43, 1.864], [21.13, 1.831], [13.88, 1.831], [13.63, 1.834], [13.53, 1.937], [13.48, 1.937], [13.13, 1.831], [12.68, 1.831], [12.53, 1.877], [12.43, 1.833], [11.58, 1.831], [11.43, 1.890], [11.28, 1.833], [10.58, 1.831], [10.48, 1.898], [10.43, 1.900], [10.18, 1.831], [9.68, 1.831], [9.53, 1.866], [9.43, 1.831], [8.53, 1.831], [8.38, 1.880], [8.13, 1.832], [7.58, 1.831], [7.43, 1.881], [7.08, 1.831], [5.43, 1.831], [5.28, 1.866], [5.18, 1.831], [4.83, 1.831], [4.78, 1.897], [4.58, 1.864], [2.43, 2.595], [2.38, 2.283], [2.30, 2.213]];
// The core's surface where the camera is; the piece of foam reaches as far as that camera can tell it from the picture below.
export const CORE_RADIUS_M = 4.155;
const FOAM = { middle: THREE.MathUtils.degToRad(18.85), half: THREE.MathUtils.degToRad(11), top: 53.95, low: 34 };
// The strake, off the film: heights over the core along it, the angle of its two ends, its front end and its thickness, m.
const STRAKE = { top: 53.43, from: THREE.MathUtils.degToRad(16.7), to: THREE.MathUtils.degToRad(15.9), long: 2.26, high: 0.21, thick: 0.04, near: 0.3 };
const OUTLINE = [[0, 0], [0.155, 0.166], [1.69, 0.2], [1.9, 0.08], [2.15, 0.08], [2.26, 0]];

const between = (table, x) => {
    const rising = table[0][0] < table[1][0], found = table.findIndex(([a], k) => k > 0 && (rising ? a >= x : a <= x));
    const i = found < 0 ? table.length - 1 : found, [a, p] = table[i - 1], [b, q] = table[i];
    return p + (q - p) * (x - a) / (b - a);
};

/** rows of corners, each { at, uv }: one surface, seen from the side where rows go down and columns to the right. */
function surface(...sheets) {
    const position = [], uv = [], index = [];
    for (const rows of sheets) {
        const first = position.length / 3, wide = rows[0].length;
        rows.forEach((row, i) => row.forEach((corner, j) => {
            position.push(...corner.at); uv.push(...corner.uv);
            if (i && j) { const c = first + i * wide + j; index.push(c - wide - 1, c - 1, c, c - wide - 1, c, c - wide); }
        }));
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geometry.setAttribute('uv2', geometry.getAttribute('uv'));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    return geometry;
}
const steps = (n) => Array.from({ length: n + 1 }, (_, i) => i / n);

function boosterSide(pivot) {
    const way = (z) => Math.log((EYE - z) / NEAR);
    // Also a row at every bend of the profile.
    const heights = [...steps(90).map((t) => EYE - NEAR * Math.exp(way(TOP) + t * (way(LOW) - way(TOP)))), ...BOOSTER.map(([z]) => z)].sort((a, b) => b - a);
    return surface(heights.map((z) => steps(48).map((t) => {
        const angle = FROM + t * (TO - FROM), r = between(BOOSTER, z) + 0.01;      // just over the booster's own surface
        return { at: [BOOSTER_AXIS + r * Math.cos(angle) - pivot.x, r * Math.sin(angle) - pivot.y, z - pivot.z], uv: [t, 1 - (way(z) - way(TOP)) / (way(LOW) - way(TOP))] };
    })));
}

function foamPiece() {
    const { middle, half, top, low } = FOAM, r = CORE_RADIUS_M + 0.006;
    return surface(steps(60).map((t) => top - (top - low) * t ** 3).map((z) => steps(24).map((t) => {
        const angle = middle + half * (2 * t - 1);
        return { at: [r * Math.cos(angle), r * Math.sin(angle), z], uv: [angle * CORE_RADIUS_M, z] };      // meters
    })));
}

const strakeAngle = (s) => STRAKE.from + (STRAKE.to - STRAKE.from) * s / STRAKE.long;
function strake() {
    const { long, high, near, thick } = STRAKE;
    const corner = (s, h, across, [us, uh] = [s, h]) => {
        const angle = strakeAngle(s), r = CORE_RADIUS_M + h, c = Math.cos(angle), n = Math.sin(angle);
        return { at: [r * c + across * n, r * n - across * c, STRAKE.top - s], uv: [Math.log((near + Math.max(0, us)) / near) / Math.log((near + long) / near), uh / high] };
    };
    const along = [...steps(40).map((t) => near * ((near + long) / near) ** t - near), ...OUTLINE.map(([s]) => s)].sort((a, b) => a - b);
    // Seen from the camera, forward is at the right.
    const side = steps(6).map((t) => [...along].reverse().map((s) => corner(s, (1 - t) * between(OUTLINE, s), 0)));
    // Around the edge, white all over: the picture's upper part.
    const edges = OUTLINE.slice(1).map((end, i) => {
        const ends = [OUTLINE[i], end];
        return [thick, 0].map((across) => [ends[1], ends[0]].map(([s, h]) => corner(s, h, across, [0.02 + 0.5 * s, 0.13 + across])));
    });
    return surface(side, ...edges);
}

const FOAM_GLSL = `
uniform sampler2D foam;
varying vec2 vPlace;       // m around the core and up
varying vec3 vUpward;
`;
// Drawn out along the rocket, since seen this flat its lumps would otherwise shrink to lines. The same piece of foam at four sizes and turned, so that its repeats do not show.
const FOAM_LOOK = `
vec2 across = vec2( 0.8 * vPlace.x - 0.6 * vPlace.y, 0.6 * vPlace.x + 0.8 * vPlace.y );
vec3 foamGrain = texture2D( foam, across.yx / vec2( 0.09, 0.13 ) ).xyz, foamNear = texture2D( foam, vPlace / vec2( 0.3, 0.9 ) ).xyz, foamMiddle = texture2D( foam, across / vec2( 1.3, 1.9 ) ).xyz, foamWide = texture2D( foam, across.yx / 6.1 + 0.37 ).xyz;
float fromStrake = vPlace.x - CORE_RADIUS * ( STRAKE_FROM + ( STRAKE_TO - STRAKE_FROM ) * clamp( ( STRAKE_TOP - vPlace.y ) / STRAKE_LONG, 0.0, 1.0 ) );
// Smoother, lighter foam was put on by hand along the strake, with a ragged edge, and here and there beyond it.
float ragged = 0.10 * ( foamMiddle.z - 0.62 ) + 0.16 * ( foamWide.z - 0.62 );
float byHand = smoothstep( 0.02, -0.02, abs( fromStrake ) - 0.075 - ragged + 0.02 * ( foamNear.z - 0.62 ) );
byHand = max( byHand, 0.7 * smoothstep( 0.90, 1.02, foamWide.z + 0.3 * ( foamMiddle.z - 0.62 ) ) );
float lumps = 0.42 * foamGrain.z + 0.36 * foamNear.z + 0.22 * foamMiddle.z;
diffuseColor.rgb = mix( vec3( 0.32, 0.125, 0.062 ) * ( 0.05 + 1.53 * lumps ), vec3( 0.55, 0.38, 0.20 ) * ( 0.82 + 0.29 * lumps ), byHand );
diffuseColor.rgb *= 0.9 + 0.16 * foamWide.z;
float corner = 1.0 - 0.45 * exp( - abs( fromStrake ) / 0.03 ) * step( vPlace.y, STRAKE_TOP + 0.02 );
diffuseColor.rgb *= corner;
`;
const FOAM_RELIEF = `
{
    vec2 tilt = 0.38 * ( foamGrain.xy * 2.0 - 1.0 ) + 0.20 * ( foamNear.xy * 2.0 - 1.0 ) + 0.10 * ( foamMiddle.xy * 2.0 - 1.0 );
    tilt *= mix( 1.0, 0.3, byHand );
    vec3 upward = normalize( vUpward );
    normal = normalize( normal + tilt.x * normalize( cross( upward, normal ) ) + tilt.y * upward );
}
`;

/** model: the rocket, m from its foot; booster: the group that carries the east booster; its pivot, and the light around both. */
export function createOnboardClose(model, booster, pivot, coreSky, boosterSky) {
    const meshes = [];
    let asked = false;

    async function fetchPictures() {
        const loader = new THREE.TextureLoader();
        const picture = async (name, color) => {
            const texture = await loader.loadAsync('textures/launch/onboard-' + name + '.webp');
            if (color) texture.encoding = THREE.sRGBEncoding;
            texture.anisotropy = 16;      // seen at grazing angles
            return texture;
        };
        const [color, normal, look, foam, strakeColor, strakeNormal] = await Promise.all([picture('booster-color', true), picture('booster-normal'),
            picture('booster-surface'), picture('foam'), picture('strake-color', true), picture('strake-normal')]);
        foam.wrapS = foam.wrapT = THREE.RepeatWrapping;

        // The pictures hold the reflectance over 0.8, as the rocket's do.
        const side = new THREE.MeshStandardMaterial({ map: color, normalMap: normal, aoMap: look, roughnessMap: look, metalnessMap: look, roughness: 1, metalness: 1 });
        receiveLight(side, boosterSky);
        const fin = new THREE.MeshStandardMaterial({ map: strakeColor, normalMap: strakeNormal, roughness: 0.75, metalness: 0 });
        receiveLight(fin, coreSky);
        const sprayed = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0 });
        receiveLight(sprayed, coreSky, (shader) => {
            shader.uniforms.foam = { value: foam };
            const number = (name, value) => '#define ' + name + ' ' + value.toFixed(5) + '\n';
            const numbers = number('STRAKE_FROM', STRAKE.from) + number('STRAKE_TO', STRAKE.to) + number('STRAKE_TOP', STRAKE.top) + number('STRAKE_LONG', STRAKE.long);
            shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vPlace;\nvarying vec3 vUpward;')
                .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPlace = uv;\nvUpward = normalMatrix * vec3( 0.0, 0.0, 1.0 );');
            shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\n' + numbers + FOAM_GLSL)
                .replace('#include <map_fragment>', FOAM_LOOK).replace('#include <normal_fragment_maps>', FOAM_RELIEF);
        });
        for (const [home, geometry, material] of [[booster, boosterSide(pivot), side], [model, foamPiece(), sprayed], [model, strake(), fin]]) {
            const mesh = new THREE.Mesh(geometry, material);
            mesh.name = 'Close to the onboard camera';
            mesh.visible = false;
            home.add(mesh);
            meshes.push(mesh);
        }
    }

    return {
        /** Shown for this frame's onboard camera only; the first time the pictures are fetched. */
        show(on) {
            if (on && !asked) {
                asked = true;
                fetchPictures().catch((error) => console.warn('Pictures for the onboard camera:', error));
            }
            for (const mesh of meshes) mesh.visible = on;
        }
    };
}
