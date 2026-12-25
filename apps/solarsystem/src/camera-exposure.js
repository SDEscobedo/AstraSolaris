// The camera of the model (issue #217): the scene is drawn in linear light, multiplied by one exposure, into
// a picture with a large range, and turned into screen values at the end. Values above 1 are white,
// as in an overexposed photograph.
//
// Colors that are not light (orbit lines, labels, markers) are given as screen values; they are changed
// to the light that shows them, whatever the exposure.
import * as THREE from 'three';

/** Exposure now, shared by every shader. */
export const exposureUniform = { value: 1 };
/** Largest light kept, in screen whites: enough to stay white behind air or at an edge. */
export const MOST_LIGHT = 64;

// Interleaved gradient noise, also used to offset the aurora ray samples.
export const SCREEN_NOISE = 'fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) )';
export const AIRGLOW_ALPHA = 1024;

const TO_LIGHT = 'mix( gl_FragColor.rgb / 12.92, pow( ( gl_FragColor.rgb + 0.055 ) / 1.055, vec3( 2.4 ) ), step( 0.04045, gl_FragColor.rgb ) )';
const OUTPUT = `
#if defined( SCREEN_COLOR ) && ! defined( REAL_LIGHT )
    gl_FragColor.rgb = ${TO_LIGHT};
#endif
    gl_FragColor.rgb = clamp( gl_FragColor.rgb, 0.0, ${MOST_LIGHT.toFixed(1)} );
`;

/** Changes three.js's shaders for this page; before anything is drawn. */
export function installRealLight() {
    const chunk = THREE.ShaderChunk;
    if (chunk.encodings_fragment.indexOf('SCREEN_COLOR') >= 0) return;
    chunk.encodings_fragment = OUTPUT + chunk.encodings_fragment;
    // Sunlight weakens with the square of the distance: `decay` holds the distance at which the light is 1.
    const falloff = 'directLight.color *= punctualLightIntensityToIrradianceFactor( lightDistance, pointLight.distance, pointLight.decay );';
    if (chunk.lights_pars_begin.indexOf(falloff) < 0) throw new Error('three.js: the point light changed');
    chunk.lights_pars_begin = chunk.lights_pars_begin.replace(falloff, 'float nearness = pointLight.decay / lightDistance; directLight.color *= nearness * nearness;');
    ['basic', 'dashed', 'points', 'sprite'].forEach(function (name) {
        THREE.ShaderLib[name].fragmentShader = '#define SCREEN_COLOR\n' + THREE.ShaderLib[name].fragmentShader;
    });
    // Matte surfaces: all their light is in the albedo.
    const standard = THREE.ShaderLib.standard;
    standard.fragmentShader = standard.fragmentShader.replace('#include <aomap_fragment>', '#ifdef MATTE\n    reflectedLight.directSpecular = vec3( 0.0 );\n#endif\n#include <aomap_fragment>');
}

/** Draws frames. */
export function createCamera(renderer) {
    const wide = renderer.capabilities.isWebGL2 && !!(renderer.extensions.get('EXT_color_buffer_float') || renderer.extensions.get('EXT_color_buffer_half_float'));
    const size = new THREE.Vector2(), flat = new THREE.Camera(), scene = new THREE.Scene();
    let target = null;
    const develop = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
        uniforms: { picture: { value: null } }, depthTest: false, depthWrite: false,
        vertexShader: 'varying vec2 at; void main() { at = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }',
        fragmentShader: `
            uniform highp sampler2D picture;
            varying vec2 at;
            void main() {
                vec4 sample_ = texture2D( picture, at );
                vec3 c = clamp( sample_.rgb, 0.0, 1.0 );
                vec3 srgb = mix( c * 12.92, 1.055 * pow( c, vec3( 1.0 / 2.4 ) ) - 0.055, step( 0.0031308, c ) );
                if ( sample_.a > ${(AIRGLOW_ALPHA / 4).toFixed(1)} )
                    srgb += ( ${SCREEN_NOISE} - 0.5 ) / 255.0;
                gl_FragColor = vec4( srgb, 1.0 );
            }`
    }));
    develop.frustumCulled = false;
    scene.add(develop);

    return {
        /** draw(target) draws the scene; direct: straight to the screen, for effects that read the screen. */
        take(draw, direct) {
            if (!wide || direct) {
                renderer.outputEncoding = THREE.sRGBEncoding;
                draw(null);
                return;
            }
            renderer.outputEncoding = THREE.LinearEncoding;
            renderer.getDrawingBufferSize(size);
            if (!target || target.width !== size.x || target.height !== size.y) {
                if (target) target.dispose();
                // The stencil is not used; with it the depth has 24 bits instead of 16.
                target = new THREE.WebGLMultisampleRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, format: THREE.RGBAFormat,
                    minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, stencilBuffer: true });
            }
            renderer.setRenderTarget(target);
            draw(target);
            renderer.setRenderTarget(null);
            develop.material.uniforms.picture.value = target.texture;
            renderer.render(scene, flat);
        }
    };
}
