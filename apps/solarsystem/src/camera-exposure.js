// The camera of the model (issue #217): the scene is drawn in linear light, multiplied by one exposure, into
// a picture with a large range, and turned into screen values at the end. Values above 1 are white,
// as in an overexposed photograph.
//
// Colors that are not light (orbit lines, labels, markers) are given as screen values; they are changed
// to the light that shows them, whatever the exposure.
import * as THREE from 'three';

/** Exposure now, shared by every shader. */
export const exposureUniform = { value: 1 };
/** 1 while a rocket's flame is lit: what overexposes one color of the sensor then spills into the others, so it turns white. */
export const spillUniform = { value: 0 };
const SPILL = 0.14;          // estimated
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

// Depth. three.js writes log2( 1 + w ) for a distance w: fine steps where w is much more than 1 scene unit (1,276 km), but
// below that the steps stay as large as at 1 unit, 1.7 m of 24 bits next to a launch pad. Written as log2( 1 + w * DEPTH_SCALE )
// the steps are a two-millionth of the distance from about 1 m to the farthest star; there they are 1.6 times as large as
// three.js's own (docs/ground-tiles.md, "Depth"). Every material uses these lines, so all agree about what is in front.
const DEPTH_SCALE = 1e6;
function installFineDepth(chunk) {
    const change = function (name, from, to) {
        if (chunk[name].indexOf(from) < 0) throw new Error('three.js: ' + name + ' changed');
        chunk[name] = chunk[name].replace(from, to);
    };
    change('logdepthbuf_vertex', 'vFragDepth = 1.0 + gl_Position.w;', 'vFragDepth = 1.0 + gl_Position.w * ' + DEPTH_SCALE.toFixed(1) + ';');
    // 2 / logDepthBufFC is log2( far + 1 ).
    change('logdepthbuf_fragment', 'log2( vFragDepth ) * logDepthBufFC * 0.5', 'log2( vFragDepth ) / ( 2.0 / logDepthBufFC + ' + Math.log2(DEPTH_SCALE).toFixed(8) + ' )');
}

/** Changes three.js's shaders for this page; before anything is drawn. */
export function installRealLight() {
    const chunk = THREE.ShaderChunk;
    if (chunk.encodings_fragment.indexOf('SCREEN_COLOR') >= 0) return;
    if (window.WebGL2RenderingContext) installFineDepth(chunk);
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
        uniforms: { picture: { value: null }, spill: spillUniform }, depthTest: false, depthWrite: false,
        vertexShader: 'varying vec2 at; void main() { at = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }',
        fragmentShader: `
            uniform highp sampler2D picture;
            uniform float spill;
            varying vec2 at;
            void main() {
                vec4 sample_ = texture2D( picture, at );
                float over = max( 0.0, max( sample_.r, max( sample_.g, sample_.b ) ) - 1.0 );
                vec3 c = clamp( sample_.rgb + spill * ${SPILL.toFixed(2)} * over, 0.0, 1.0 );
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
