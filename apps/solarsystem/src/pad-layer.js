// Draws the structures of Launch Complex 39B (issue #241, docs/launch-pad.md): the fixed ones, made of the measures in
// src/launch-pad.mjs, and NASA's model of the mobile launcher at the dates when it was there. They stand in the main
// scene, in Earth's frame, in the same light, air, eclipse, night and exposure as the ground tiles, and throw their
// shadow, from the Sun's real direction, on the ground and on each other.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { GROUND_RADIUS_KM, PAD, frameAt } from './ground-tiles.mjs';
import { LAUNCHER_AT, WIRES, fixedStructures, shadowBodies, wires, launcherVisit } from './launch-pad.mjs';
import { AIR_GLSL, LAMPS_ON } from './atmosphere.mjs';
import { CITY_TILE_GLSL } from './city-tiles.mjs';
import { ECLIPSE_GLSL } from './model_constructor.js';

const MODEL_URL = 'models/glTF/mobile_launcher_nasa.glb';
const PREPARE_KM = 1600;            // height of the camera under which everything is made ready, long before it can be seen
const DRAW_KM = 60;                 // and under which it is drawn: the pad is then 15 pixels wide
const SHADOW_SIZE = 4096, HALF = 485, DEEP = 700;      // the shadow's picture, and what it covers, m
const TURN = Math.cos(0.05 * Math.PI / 180);           // a new shadow when the Sun has moved by this
const RETRY_MS = 60000;

/** For the shaders of the ground tiles and of the structures: the shadow of the structures. */
export const padShadow = {
    padShadowOn: { value: 0 },
    padShadowMap: { value: null },
    /** Scene units in a meter. */
    padMeters: { value: 1e-6 },
    /** From the camera's axes (scene units) to the shadow's picture and depth, 0 to 1. */
    padShadowMatrix: { value: new THREE.Matrix4() }
};
export const PAD_SHADOW_GLSL = `
uniform float padShadowOn;
uniform highp sampler2D padShadowMap;
uniform mat4 padShadowMatrix;
uniform float padMeters;
float padLit( vec2 at, float z ) { return step( z, texture2D( padShadowMap, at ).r ); }
// Part of the sunlight that the structures let through at a point (camera's axes).
float padSunlight( vec3 view ) {
    if ( padShadowOn < 0.5 ) return 1.0;
    vec3 p = ( padShadowMatrix * vec4( view, 1.0 ) ).xyz;
    if ( p.x <= 0.001 || p.y <= 0.001 || p.x >= 0.999 || p.y >= 0.999 ) return 1.0;
    const float size = ${SHADOW_SIZE.toFixed(1)};
    vec2 cell = p.xy * size - 0.5, part = fract( cell ), at = ( floor( cell ) + 0.5 ) / size;
    float z = min( p.z, 1.0 ), step_ = 1.0 / size, sum = 0.0;
    // Four squares of 2 x 2, each mixed between its points: an edge about 0.5 m wide.
    for ( int j = 0; j < 3; j ++ ) for ( int i = 0; i < 3; i ++ ) {
        float w = ( i == 0 ? 1.0 - part.x : i == 1 ? 1.0 : part.x ) * ( j == 0 ? 1.0 - part.y : j == 1 ? 1.0 : part.y );
        sum += w * padLit( at + vec2( float( i ), float( j ) ) * step_, z );
    }
    return sum / 4.0;
}
`;

const VERTEX = `
attribute vec3 color;
uniform mat3 groundToEarth;
uniform vec3 groundCamera;
varying vec3 vViewPosition;
varying vec3 vAirLocal;
varying vec3 vPadNormal;
varying vec3 vPadColor;
#include <common>
#include <logdepthbuf_pars_vertex>
void main() {
    vec4 mvPosition = modelViewMatrix * vec4( position, 1.0 );
    vViewPosition = - mvPosition.xyz;
    vAirLocal = groundCamera + groundToEarth * mvPosition.xyz;
    vPadNormal = normalize( normalMatrix * normal );
    vPadColor = color;
    gl_Position = projectionMatrix * mvPosition;
    #include <logdepthbuf_vertex>
}`;
const FRAGMENT = `
#include <common>
#include <logdepthbuf_pars_fragment>
varying vec3 vViewPosition;
varying vec3 vPadNormal;
varying vec3 vPadColor;
uniform vec3 padUp;
${AIR_GLSL}
${CITY_TILE_GLSL}
${ECLIPSE_GLSL.replace('varying vec3 vEclWorld;', 'uniform vec3 padFromCenter;').split('( vEclWorld - eclCenter )').join('padFromCenter')}
${PAD_SHADOW_GLSL}
void main() {
    #include <logdepthbuf_fragment>
    vec3 n = normalize( vPadNormal );
    if ( dot( n, vViewPosition ) < 0.0 ) n = - n;
    vec3 facing = groundToEarth * n, light, through, hit;
    airAlong( vAirLocal * airKmPerUnit, true, light, through, hit );
    float high = groundCameraKm - dot( groundToEarth * vViewPosition, padUp ) * airKmPerUnit;
    float r = AIR_R + max( 0.0, high ), muS = dot( padUp, airSun ), day = max( 0.0, muS );
    vec3 full = airToTop( r, day );
    // As on the ground (airOverSurface): the light that the air takes from the Sun's comes half back from the whole sky.
    vec3 sky = 0.5 * ( 1.0 - full ) * day;
    float up = 0.5 + 0.5 * dot( facing, padUp ), incidence = max( 0.0, dot( facing, airSun ) );
    float lit = incidence > 0.0 ? padSunlight( - vViewPosition + n * padMeters * 0.35 ) : 0.0;
    vec3 sun = airSunlight( r, muS ) * ( incidence * lit ) + sky * up + PAD_BOUNCE * ( full * day + sky ) * ( 1.0 - up );
    vec3 night = airglowDiffuse * up;
    float moonUp = dot( padUp, airMoon.xyz );
    if ( airMoon.w > 0.0 && moonUp > 0.0 ) night += airToTop( r, moonUp ) * airMoon.w * ( max( 0.0, dot( facing, airMoon.xyz ) ) + PAD_BOUNCE * moonUp * ( 1.0 - up ) );
    // The city lights of the map leave the ground evenly (docs/lighting.md); a surface gives back what it sees of the ground.
    vec2 uv = vec2( atan( -padUp.z, padUp.x ) / ( 2.0 * PI ) + 0.5, asin( padUp.y ) / PI + 0.5 );
    night += cityDetail( uv, airLampLight( textureLod( airLamps, uv, 0.0 ).rgb ) ) * texture2D( airCityColor, uv ).rgb * smoothstep( 0.0, 1.0, muS / ${LAMPS_ON.toFixed(6)} ) * ( 1.0 - up );
    gl_FragColor = vec4( airExposure.x * eclSunlight() * ( vPadColor * sun * through + light ) + airExposure.y * vPadColor * night * through, 1.0 );
    #include <encodings_fragment>
}`;
const WIRE_VERTEX = VERTEX.replace('attribute vec3 color;', '').replace('vPadColor = color;', 'vPadColor = vec3( 0.12 );').replace('normalMatrix * normal', 'vec3( 0.0, 0.0, 1.0 )');

export function createPadLayer(renderer, uniforms, globe) {
    const frame = frameAt(PAD.lat, PAD.lon), root = new THREE.Group(), launcher = new THREE.Group(), unitsPerKm = globe.geometry.parameters.radius / GROUND_RADIUS_KM;
    const fromCenter = { value: new THREE.Vector3() };
    padShadow.padMeters.value = unitsPerKm / 1000;
    // Its axes are east, north and up, in meters, from sea level at the pad.
    root.matrixAutoUpdate = false;
    const e = frame.east, n = frame.north, u = frame.up, s = unitsPerKm / 1000, high = GROUND_RADIUS_KM * unitsPerKm;
    root.matrix.set(e[0] * s, n[0] * s, u[0] * s, u[0] * high, e[1] * s, n[1] * s, u[1] * s, u[1] * high, e[2] * s, n[2] * s, u[2] * s, u[2] * high, 0, 0, 0, 1);
    root.name = 'Launch Complex 39B structures';
    root.visible = false;
    launcher.position.fromArray(LAUNCHER_AT);
    launcher.visible = false;

    // The globe's own uniforms: air, Sun, Moon and exposure stay the same objects.
    const shared = { uniforms: {}, vertexShader: '', fragmentShader: '' };
    globe.material.onBeforeCompile(shared);
    const own = Object.assign({}, shared.uniforms, uniforms, padShadow, { padUp: { value: new THREE.Vector3().fromArray(u) }, padFromCenter: fromCenter });
    const material = new THREE.ShaderMaterial({ name: 'launch pad', uniforms: own, vertexShader: VERTEX, fragmentShader: FRAGMENT,
        side: THREE.DoubleSide, defines: { GROUND_TILE: '', PAD_BOUNCE: '0.25' } });
    // A wire is far thinner than a pixel: it is a line whose strength is the part of the pixel that it covers.
    const wire = new THREE.ShaderMaterial({ name: 'launch pad wires', uniforms: Object.assign({}, own, { padPixel: { value: 1 } }), transparent: true, depthWrite: false, defines: material.defines, vertexShader: WIRE_VERTEX,
        fragmentShader: material.fragmentShader.replace('uniform vec3 padUp;', 'uniform vec3 padUp;\nuniform float padPixel;').replace(', 1.0 );\n    #include <encodings', `, min( 1.0, ${WIRES.width.toFixed(3)} * padMeters / ( padPixel * length( vViewPosition ) ) ) );\n    #include <encodings`) });

    // The shadow has its own small scene, in meters.
    const shadowScene = new THREE.Scene(), shadowCamera = new THREE.OrthographicCamera(-HALF, HALF, HALF, -HALF, 0, 2 * DEEP), 
        // As short as possible: three.js's own materials take tens of milliseconds to make ready.
        depth = new THREE.RawShaderMaterial({ name: 'launch pad shadow', side: THREE.DoubleSide, colorWrite: false,
            vertexShader: 'attribute vec3 position; uniform mat4 projectionMatrix, modelViewMatrix; void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
            fragmentShader: 'precision mediump float; void main() { gl_FragColor = vec4( 1.0 ); }' });
    const shadowLauncher = new THREE.Group(), bias = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    shadowLauncher.position.copy(launcher.position);
    shadowScene.add(shadowLauncher);
    let shadowTarget = null, state = 'none', tried = -Infinity, stale = true, steps = [];
    const sun = new THREE.Vector3(), drawnFor = new THREE.Vector3(), centre = new THREE.Vector3(0, 0, 20), back = new THREE.Matrix4(), toPad = new THREE.Matrix4(), size = new THREE.Vector2();

    function geometry(made) {
        const g = new THREE.BufferGeometry();
        ['position', 'normal', 'color'].forEach(function (name) { g.setAttribute(name, new THREE.BufferAttribute(made[name], 3)); });
        return g;
    }
    function mesh(g, into, shadowInto) {
        const m = new THREE.Mesh(g, material), caster = new THREE.Mesh(g, depth);
        m.renderOrder = 1.5;        // after the globe, whose uniforms it shares, and the ground
        m.frustumCulled = caster.frustumCulled = false;
        into.add(m);
        shadowInto.add(caster);
        return m;
    }
    function build() {
        state = 'fixed';
        root.add(launcher);
        mesh(geometry(fixedStructures()), root, shadowScene);
        const bodies = new THREE.Mesh(geometry(shadowBodies()), depth);
        bodies.frustumCulled = false;
        shadowScene.add(bodies);
        const lines = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(wires(), 3)), wire);
        lines.renderOrder = 1.6;
        lines.frustumCulled = false;
        root.add(lines);
        globe.add(root);
        steps.push(compile, reserve, function () { renderer.compile(shadowScene, shadowCamera); }, warm);
    }
    function load() {
        if (state !== 'fixed' || performance.now() - tried < RETRY_MS) return;
        state = 'loading';
        tried = performance.now();
        const loader = new GLTFLoader();
        loader.setMeshoptDecoder(MeshoptDecoder);
        loader.load(MODEL_URL, function (gltf) {
            const parts = [];
            gltf.scene.updateMatrixWorld(true);
            gltf.scene.traverse(function (node) { if (node.isMesh) parts.push(node); });
            parts.forEach(function (node) {
                // The normals of the file are small whole numbers, scaled with the node.
                const m = mesh(node.geometry, launcher, shadowLauncher), caster = shadowLauncher.children[shadowLauncher.children.length - 1];
                [m, caster].forEach(function (o) { o.matrixAutoUpdate = false; o.matrix.copy(node.matrixWorld); });
            });
            state = 'ready';
            stale = true;
            steps.push(warm);
        }, undefined, function (error) { state = 'fixed'; console.warn('Model of the mobile launcher not loaded: ' + error); });
    }

    // What is needed before the first picture near the pad, one step per frame while the camera is far.
    let camera = null;
    function compile() {
        const seen = root.visible;
        root.visible = true;
        renderer.compile(root, camera);
        root.visible = seen;
    }
    function reserve() {
        // Only depth, reserved on the graphics card: three.js would also make a color picture and fill both from the
        // processor's memory, a pause of 70 ms.
        const gl = renderer.getContext(), texture = gl.createTexture(), buffer = gl.createFramebuffer(), map = new THREE.Texture(), shown = renderer.getRenderTarget();
        renderer.setRenderTarget(null);
        renderer.state.bindTexture(gl.TEXTURE_2D, texture);
        gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT16, SHADOW_SIZE, SHADOW_SIZE);
        [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]].forEach(function (p) { gl.texParameteri(gl.TEXTURE_2D, p[0], p[1]); });
        gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, texture, 0);
        gl.drawBuffers([gl.NONE]);
        gl.readBuffer(gl.NONE);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        renderer.setRenderTarget(shown);
        shadowTarget = new THREE.WebGLRenderTarget(SHADOW_SIZE, SHADOW_SIZE, { stencilBuffer: false });
        shadowTarget.texture.generateMipmaps = false;
        renderer.properties.get(shadowTarget).__webglFramebuffer = buffer;
        renderer.properties.get(map).__webglTexture = texture;
        padShadow.padShadowMap.value = map;
    }
    /** A shadow that is not used: it sends the shapes to the graphics card. */
    function warm() {
        const seen = launcher.visible;
        launcher.visible = true;
        sun.set(0, 0.6, 0.8);
        drawShadow();
        launcher.visible = seen;
        stale = true;
    }

    function drawShadow() {
        const shown = renderer.getRenderTarget(), auto = renderer.shadowMap.autoUpdate;
        shadowCamera.position.copy(centre).addScaledVector(sun, DEEP);
        shadowCamera.up.set(0, 0, 1);
        if (Math.abs(sun.z) > 0.99) shadowCamera.up.set(0, 1, 0);
        shadowCamera.lookAt(centre);
        shadowCamera.updateMatrixWorld();
        shadowCamera.updateProjectionMatrix();
        shadowLauncher.visible = launcher.visible;
        renderer.shadowMap.autoUpdate = false;
        renderer.setRenderTarget(shadowTarget);
        renderer.clear();
        renderer.render(shadowScene, shadowCamera);
        renderer.setRenderTarget(shown);
        renderer.shadowMap.autoUpdate = auto;
        drawnFor.copy(sun);
        stale = false;
    }

    /** Before each frame, after the ground's uniforms are set. km: height of the camera; ms: the date. */
    function update(scene, view, km, ms) {
        if (state === 'none') { if (km < PREPARE_KM) build(); return; }
        padShadow.padShadowOn.value = 0;
        root.visible = km < DRAW_KM;
        load();
        if (steps.length) { camera = view; steps.shift()(); }
        if (!root.visible) return;
        const there = state === 'ready' && launcherVisit(ms) !== null;
        if (there !== launcher.visible) { launcher.visible = there; stale = true; }
        renderer.getDrawingBufferSize(size);
        wire.uniforms.padPixel.value = 2 / (view.projectionMatrix.elements[5] * size.y);
        root.updateWorldMatrix(true, true);
        toPad.copy(root.matrixWorld).invert();
        fromCenter.value.setFromMatrixPosition(root.matrix).transformDirection(globe.matrixWorld).multiplyScalar(GROUND_RADIUS_KM * unitsPerKm);
        // The Sun is at the scene's origin.
        sun.setFromMatrixPosition(root.matrixWorld).negate().transformDirection(back.copy(toPad));
        if (sun.z < 0.01) return;        // it is setting: the ground's own light goes first
        if (stale || sun.dot(drawnFor) < TURN) drawShadow();
        padShadow.padShadowOn.value = 1;
        // From the camera's axes: the large numbers cancel here, in 64 bits.
        padShadow.padShadowMatrix.value.copy(bias).multiply(shadowCamera.projectionMatrix).multiply(shadowCamera.matrixWorldInverse).multiply(toPad).multiply(view.matrixWorld);
    }

    return {
        update: update,
        rest() { root.visible = false; padShadow.padShadowOn.value = 0; },
        /** Nothing more is coming for this view. */
        settled() { return state === 'ready' || state === 'none' || (state === 'fixed' && performance.now() - tried < RETRY_MS); },
        state() { return state; }
    };
}
