// The stars of the Yale Bright Star Catalogue at their real places and brightness (issue #217).
// They are infinitely far, so only the camera's direction moves them. Data: data/sky/bsc5.json (docs/sky.md).
import * as THREE from 'three';
import { raDecToVector } from './sky-coordinates.mjs';
import { ECLIPTIC_OBLIQUITY_ARCSEC } from './orientation.mjs';
import { toScene } from './ephemeris.mjs';
import { spectralTint } from './sky-text.mjs';
import { STAR_LUX, WHITE_CD } from './photometry.mjs';
import { exposureUniform } from './camera-exposure.js';

const PIXELS = 4;            // side of the square a star is drawn in
const SPREAD = 0.75;         // its light is a Gaussian of this many pixels
const linear = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));

export function createStarField(url) {
    const uniforms = { exposure: exposureUniform, pixel: { value: 1 } };
    const geometry = new THREE.BufferGeometry(), size = new THREE.Vector2();
    const stars = new THREE.Points(geometry, new THREE.ShaderMaterial({
        uniforms: uniforms, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
        vertexShader: `attribute vec3 light; uniform float exposure; uniform float pixel; varying vec3 vLight;
void main() {
    gl_Position = projectionMatrix * vec4( mat3( viewMatrix ) * position, 1.0 ); gl_Position.z = gl_Position.w;
    // Light of the star over the solid angle of a pixel at this place of the picture.
    vLight = light * exposure / ( pixel * pixel * ${(2 * Math.PI * SPREAD * SPREAD).toFixed(5)} );
    gl_PointSize = ${PIXELS.toFixed(1)};
    if ( max( vLight.r, max( vLight.g, vLight.b ) ) < 1e-4 ) gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
}`,
        fragmentShader: `varying vec3 vLight;
void main() {
    vec2 p = ( gl_PointCoord - 0.5 ) * ${PIXELS.toFixed(1)};
    gl_FragColor = vec4( vLight * exp( - dot( p, p ) / ${(2 * SPREAD * SPREAD).toFixed(5)} ), 1.0 );
    #include <encodings_fragment>
}`
    }));
    stars.name = 'stars';
    stars.frustumCulled = false;
    stars.renderOrder = -1;      // behind everything transparent, so that Earth's air dims them
    stars.onBeforeRender = function (renderer, scene, camera) {
        const target = renderer.getRenderTarget();
        if (target) size.set(target.width, target.height); else renderer.getDrawingBufferSize(size);
        uniforms.pixel.value = 2 * Math.tan(camera.fov * Math.PI / 360) / camera.zoom / size.y;
    };
    fetch(url, { credentials: 'same-origin' }).then(function (res) { if (!res.ok) throw new Error('HTTP ' + res.status); return res.json(); }).then(function (data) {
        const n = data.stars.length, place = new Float32Array(3 * n), light = new Float32Array(3 * n);
        const e = ECLIPTIC_OBLIQUITY_ARCSEC / 3600 * Math.PI / 180, c = Math.cos(e), s = Math.sin(e);
        data.stars.forEach(function (star, i) {
            const v = raDecToVector(star[1], star[2]);
            place.set(toScene([v[0], c * v[1] + s * v[2], c * v[2] - s * v[1]]), 3 * i);
            const tint = spectralTint(star[6]).map(linear), y = 0.2126 * tint[0] + 0.7152 * tint[1] + 0.0722 * tint[2];
            const lux = STAR_LUX * Math.pow(10, -0.4 * star[3]);
            light.set(tint.map(function (t) { return t / y * lux / WHITE_CD; }), 3 * i);
        });
        geometry.setAttribute('position', new THREE.BufferAttribute(place, 3));
        geometry.setAttribute('light', new THREE.BufferAttribute(light, 3));
    }).catch(function (error) { console.warn('The stars could not be loaded: ' + error.message); });
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3));
    geometry.setAttribute('light', new THREE.BufferAttribute(new Float32Array(3), 3));
    return stars;
}
