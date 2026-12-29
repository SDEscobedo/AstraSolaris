// Draws the structures of Launch Complex 39B (issue #241, docs/launch-pad.md): the fixed ones, made of the measures in
// src/launch-pad.mjs, and NASA's models of the mobile launcher and of the Artemis rockets (issue #243) at the dates when
// they were there. They stand in the main
// scene, in Earth's frame, in the same light, air, eclipse, night and exposure as the ground tiles, and throw their
// shadow, from the Sun's real direction, on the ground and on each other.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { GROUND_RADIUS_KM, PAD, frameAt } from './ground-tiles.mjs';
import { TO_ROUND, placeAt, toRound } from './earth-shape.mjs';
import { LAUNCHER_AT, WIRES, fixedStructures, shadowBodies, wires, launcherVisit, rocketAt, ROCKET, CREW_ARM, inCrewArm, crewArmTurn } from './launch-pad.mjs';
import { UMBILICALS, umbilicalShape, umbilicalAway, umbilicalPlace } from './umbilicals.mjs';
import { AIR_GLSL, LAMPS_ON } from './atmosphere.mjs';
import { CITY_TILE_GLSL } from './city-tiles.mjs';
import { ECLIPSE_GLSL } from './model_constructor.js';
import { SHADE_POINTS } from './smoke-trail.mjs';
import { FLAME_LIGHT_GLSL, flameLight } from './launch-plume.js';

const LAUNCHER_URL = 'models/glTF/mobile_launcher_nasa.glb', ROCKET_URL = 'models/glTF/sls_block1_nasa.glb';
const PREPARE_KM = 1600;            // height of the camera under which everything is made ready, long before it can be seen
const DRAW_KM = 60;                 // and under which it is drawn: the pad is then 15 pixels wide
const ARM_STEP = 0.5 * Math.PI / 180;                  // or when the crew access arm has
const UMBILICAL_STEP = 0.04;                           // or an umbilical has gone this part of its way
const SHADOW_SIZE = 4096, HALF = 485, DEEP = 700;      // the shadow's picture, and what it covers, m
const TURN = Math.cos(0.05 * Math.PI / 180);           // a new shadow when the Sun has moved by this
const RETRY_MS = 60000;
const STRIP = 256;           // rows of a picture sent to the graphics card in one frame

/** For the shaders of the ground tiles and of the structures: the shadow of the structures. */
export const padShadow = {
    padShadowOn: { value: 0 },
    padShadowMap: { value: null },
    /** Scene units in a meter. */
    padMeters: { value: 1e-6 },
    /** From the camera's axes (scene units) to the shadow's picture and depth, 0 to 1. */
    padShadowMatrix: { value: new THREE.Matrix4() },
    /** The launch cloud's shadow (src/launch-cloud.js): on; two times of it and the part of the second; their places, m; from the camera's axes to the pad's, m; the Sun. */
    cloudShadeOn: { value: 0 },
    cloudShadeA: { value: null },
    cloudShadeB: { value: null },
    cloudShadeAt: { value: [new THREE.Vector4(), new THREE.Vector4()] },
    cloudShadeMix: { value: 0 },
    cloudShadeMatrix: { value: new THREE.Matrix4() },
    cloudShadeSun: { value: new THREE.Vector3(0, 0, 1) },
    /** The smoke trail's shadow (trailShade, src/smoke-trail.mjs): the way it falls, start and length (0: none); its points. */
    trailShadeWay: { value: new THREE.Vector4() },
    trailShadePoints: { value: Array.from({ length: SHADE_POINTS }, () => new THREE.Vector4()) }
};
export const PAD_SHADOW_GLSL = `
uniform float padShadowOn;
uniform highp sampler2D padShadowMap;
uniform mat4 padShadowMatrix;
uniform float padMeters;
float padLit( vec2 at, float z ) { return step( z, texture2D( padShadowMap, at ).r ); }
uniform float cloudShadeOn, cloudShadeMix;
uniform sampler2D cloudShadeA, cloudShadeB;
uniform vec4 cloudShadeAt[ 2 ];
uniform mat4 cloudShadeMatrix;
uniform vec3 cloudShadeSun;
float cloudShadeOf( sampler2D map, vec4 place, vec2 at ) {
    vec2 uv = ( at - place.xy ) / place.zw;
    vec2 rim = smoothstep( vec2( 0.0 ), vec2( 0.03 ), uv ) * smoothstep( vec2( 0.0 ), vec2( 0.03 ), 1.0 - uv );
    return mix( 1.0, texture2D( map, uv ).r, rim.x * rim.y );
}
float cloudSunlight( vec3 view ) {
    if ( cloudShadeOn < 0.5 ) return 1.0;
    vec3 p = ( cloudShadeMatrix * vec4( view / padMeters, 1.0 ) ).xyz;
    // Along the Sun's rays to the ground, where the shadow is known.
    vec2 at = p.xy - cloudShadeSun.xy * ( p.z / cloudShadeSun.z );
    float light = mix( cloudShadeOf( cloudShadeA, cloudShadeAt[ 0 ], at ), cloudShadeOf( cloudShadeB, cloudShadeAt[ 1 ], at ), cloudShadeMix );
    return mix( light, 1.0, smoothstep( 60.0, 170.0, p.z ) );
}
uniform vec4 trailShadeWay;
uniform vec4 trailShadePoints[ ${SHADE_POINTS} ];
float trailSunlight( vec3 view ) {
    if ( trailShadeWay.w <= 0.0 ) return 1.0;
    vec3 p = ( cloudShadeMatrix * vec4( view / padMeters, 1.0 ) ).xyz;
    vec2 at = p.xy - cloudShadeSun.xy * ( p.z / cloudShadeSun.z );
    float along = dot( at, trailShadeWay.xy ), u = ( along - trailShadeWay.z ) / trailShadeWay.w;
    if ( u <= 0.0 || u >= 1.0 ) return 1.0;
    float k = sqrt( u ) * ${(SHADE_POINTS - 1).toFixed(1)}, whole = min( floor( k ), ${(SHADE_POINTS - 2).toFixed(1)} );
    vec4 q = mix( trailShadePoints[ int( whole ) ], trailShadePoints[ int( whole ) + 1 ], k - whole );
    float off = trailShadeWay.x * at.y - trailShadeWay.y * at.x - q.x;
    // The Sun is a disk: the edge is as wide as it looks from here, and a thin trail high up only dims the light.
    float edge = 3.0 + 0.0047 * max( 0.0, q.w - p.z ) / cloudShadeSun.z;
    if ( abs( off ) > 1.3 * q.y + edge ) return 1.0;
    // Lumps, as wide as the smoke.
    float s = along * cloudShadeSun.z / q.y, side = sign( off );
    float wide = q.y * ( 1.0 + 0.10 * sin( 2.1 * s + side ) + 0.08 * sin( 4.7 * s + 2.4 * side ) + 0.05 * sin( 9.1 * s - side ) );
    float covered = smoothstep( - edge, edge, off + wide ) - smoothstep( - edge, edge, off - wide );
    return 1.0 - covered * q.z * step( p.z, q.w ) * smoothstep( 0.0, 0.004, u );
}
// Part of the sunlight that the structures, the launch cloud and the smoke trail let through at a point (camera's axes).
float padStructures( vec3 view );
float padSunlight( vec3 view ) { return cloudSunlight( view ) * trailSunlight( view ) * padStructures( view ); }
float padStructures( vec3 view ) {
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
#ifdef PAD_MAPS
varying vec2 vPadUv;
#endif
uniform mat3 groundToEarth;
uniform vec3 groundCamera;
varying vec3 vViewPosition;
varying vec3 vAirLocal;
varying vec3 vPadNormal;
varying vec3 vPadColor;
const vec3 PAD_ROUND = vec3( ${TO_ROUND.map((x) => x.toFixed(9)).join(', ')} );
#include <common>
#include <logdepthbuf_pars_vertex>
void main() {
    vec4 mvPosition = modelViewMatrix * vec4( position, 1.0 );
    vViewPosition = - mvPosition.xyz;
    vAirLocal = ( groundCamera + groundToEarth * mvPosition.xyz ) * PAD_ROUND;
    vPadNormal = normalize( normalMatrix * normal );
    vPadColor = color;
    #ifdef PAD_MAPS
    vPadUv = uv;
    #endif
    gl_Position = projectionMatrix * mvPosition;
    #include <logdepthbuf_vertex>
}`;
const FRAGMENT = `
#include <common>
#include <logdepthbuf_pars_fragment>
varying vec3 vViewPosition;
varying vec3 vPadNormal;
varying vec3 vPadColor;
#ifdef PAD_MAPS
varying vec2 vPadUv;
uniform highp sampler2D padColorMap;
uniform highp sampler2D padNormalMap;
uniform highp sampler2D padSurfaceMap;
#endif
#ifdef PAD_GLOSS
uniform vec2 padGloss;
// Reflected part of an even sky, for the angle and the roughness (B. Karis, "Physically Based Shading on Mobile", 2014).
vec3 padMirror( vec3 f0, float rough, float facingEye ) {
    vec4 q = rough * vec4( - 1.0, - 0.0275, - 0.572, 0.022 ) + vec4( 1.0, 0.0425, 1.04, - 0.04 );
    vec2 ab = vec2( - 1.04, 1.04 ) * ( min( q.x * q.x, exp2( - 9.28 * facingEye ) ) * q.x + q.y ) + q.zw;
    return f0 * ab.x + ab.y;
}
#endif
uniform vec3 padUp;
uniform vec3 padRoundUp;     // the way to the pad from the center of the round Earth, where the air is worked out
${AIR_GLSL}
${CITY_TILE_GLSL}
${ECLIPSE_GLSL.replace('varying vec3 vEclWorld;', 'uniform vec3 padFromCenter;').split('( vEclWorld - eclCenter )').join('padFromCenter')}
${PAD_SHADOW_GLSL}
${FLAME_LIGHT_GLSL}
void main() {
    #include <logdepthbuf_fragment>
    vec3 paint = vPadColor;
    vec3 n = normalize( vPadNormal );
    if ( dot( n, vViewPosition ) < 0.0 ) n = - n;
    vec3 shape = n;
    float open = 1.0;
    #ifdef PAD_GLOSS
    float rough = padGloss.x, metal = padGloss.y, bent = 0.0;
    #endif
    #ifdef PAD_MAPS
    vec3 picture = texture2D( padColorMap, vPadUv ).rgb, bump = ( texture2D( padNormalMap, vPadUv ).rgb * 255.0 - 128.0 ) / 127.5, surface = texture2D( padSurfaceMap, vPadUv ).rgb;
    paint = PAD_WHITEST * mix( picture / 12.92, pow( ( picture + 0.055 ) / 1.055, vec3( 2.4 ) ), step( 0.04045, picture ) );
    open = surface.r; rough *= surface.g; metal *= surface.b;
    // The normals of the picture lean to the right and up, as seen from outside.
    vec3 right = normalize( cross( padUp * groundToEarth, n ) ), over = cross( n, right );
    float whole = length( bump );
    n = normalize( right * bump.x + over * bump.y + n * bump.z );
    // Far away one point holds many bumps: their mean normal is short, and the surface looks rougher.
    bent = max( 0.0, 1.0 / max( whole, 0.3 ) - 1.02 );
    #endif
    vec3 facing = groundToEarth * n, light, through, hit;
    airAlong( vAirLocal * airKmPerUnit, true, light, through, hit );
    float high = groundCameraKm - dot( groundToEarth * vViewPosition * AIR_ROUND, padRoundUp ) * airKmPerUnit;
    float r = AIR_R + max( 0.0, high ), muS = dot( padRoundUp, airSun ), day = max( 0.0, muS );
    vec3 full = airToTop( r, day );
    // As on the ground (airOverSurface): the light that the air takes from the Sun's comes half back from the whole sky.
    vec3 sky = 0.5 * ( 1.0 - full ) * day;
    float up = 0.5 + 0.5 * dot( facing, padUp ), incidence = max( 0.0, dot( facing, airSun ) );
    float lit = incidence > 0.0 ? padSunlight( - vViewPosition + shape * padMeters * 0.55 ) : 0.0;        // more than the reach of the four squares, or a surface would shade itself
    vec3 beam = airSunlight( r, muS ) * ( incidence * lit ), ground = PAD_BOUNCE * ( full * day + sky ), sun = beam + open * ( sky * up + ground * ( 1.0 - up ) );
    vec3 given = paint * sun;
    #ifdef PAD_GLOSS
    // The Sun's highlight (GGX, Smith, Schlick) and the sky's and the ground's reflection, which a recess dims. A normal
    // that changes within a pixel makes it rougher (Tokuyoshi and Kaplanyan, 2019): no flicker far away. Paint reflects
    // 0.04 like most plastics; the open pores of foam nearly nothing (estimated).
    vec3 eye = groundToEarth * normalize( vViewPosition ), middle = normalize( eye + airSun ), f0 = mix( vec3( 0.04 * min( 1.0, 4.0 - 4.0 * rough ) ), paint, metal ), nx = dFdx( n ), ny = dFdy( n );
    float nv = max( 0.05, dot( facing, eye ) ), a = max( 0.04, rough * rough ), nh = max( 0.0, dot( facing, middle ) );
    a = sqrt( min( 1.0, a * a + min( 0.18, 0.5 * ( dot( nx, nx ) + dot( ny, ny ) ) ) + bent ) );
    float a2 = a * a, d = nh * nh * ( a2 - 1.0 ) + 1.0, k = 0.5 * a, seen = 1.0 / ( 4.0 * ( max( incidence, 0.001 ) * ( 1.0 - k ) + k ) * ( nv * ( 1.0 - k ) + k ) );
    vec3 back = f0 + ( 1.0 - f0 ) * pow( 1.0 - max( 0.0, dot( eye, middle ) ), 5.0 );
    float sees = smoothstep( - 0.3, 0.3, dot( reflect( - eye, facing ), padUp ) );
    given = paint * ( 1.0 - metal ) * ( 1.0 - f0 ) * sun + beam * back * min( 40.0, a2 / ( d * d ) * seen ) + open * padMirror( f0, sqrt( a ), nv ) * mix( ground, sky, sees );
    #endif
    vec3 night = airglowDiffuse * up;
    float moonUp = dot( padRoundUp, airMoon.xyz );
    if ( airMoon.w > 0.0 && moonUp > 0.0 ) night += airToTop( r, moonUp ) * airMoon.w * ( max( 0.0, dot( facing, airMoon.xyz ) ) + PAD_BOUNCE * moonUp * ( 1.0 - up ) );
    // The city lights of the map leave the ground evenly (docs/lighting.md); a surface gives back what it sees of the ground.
    vec2 uv = vec2( atan( -padUp.z, padUp.x ) / ( 2.0 * PI ) + 0.5, asin( padUp.y ) / PI + 0.5 );
    night += cityDetail( uv, airLampLight( textureLod( airLamps, uv, 0.0 ).rgb ) ) * texture2D( airCityColor, uv ).rgb * smoothstep( 0.0, 1.0, muS / ${LAMPS_ON.toFixed(6)} ) * ( 1.0 - up );
    night += flameLit( - vViewPosition, n );
    night *= open;
    gl_FragColor = vec4( airExposure.x * eclSunlight() * ( given * through + light ) + airExposure.y * paint * night * through, 1.0 );
    #include <encodings_fragment>
}`;
const WIRE_VERTEX = VERTEX.replace('attribute vec3 color;', '').replace('vPadColor = color;', 'vPadColor = vec3( 0.12 );').replace('normalMatrix * normal', 'vec3( 0.0, 0.0, 1.0 )');

export function createPadLayer(renderer, uniforms, globe) {
    const frame = frameAt(PAD.lat, PAD.lon), root = new THREE.Group(), launcher = new THREE.Group(), rocket = new THREE.Group(), unitsPerKm = globe.geometry.parameters.radius / GROUND_RADIUS_KM;
    const fromCenter = { value: new THREE.Vector3() };
    padShadow.padMeters.value = unitsPerKm / 1000;
    // Its axes are east, north and up, in meters, from sea level at the pad.
    root.matrixAutoUpdate = false;
    const e = frame.east, n = frame.north, u = frame.up, s = unitsPerKm / 1000, sea = placeAt(PAD.lat, PAD.lon), o = sea.map(function (x) { return x * unitsPerKm; });
    root.matrix.set(e[0] * s, n[0] * s, u[0] * s, o[0], e[1] * s, n[1] * s, u[1] * s, o[1], e[2] * s, n[2] * s, u[2] * s, o[2], 0, 0, 0, 1);
    root.name = 'Launch Complex 39B structures';
    root.visible = false;
    launcher.position.fromArray(LAUNCHER_AT);
    launcher.visible = false;
    rocket.visible = false;
    rocket.position.z = ROCKET.foot;
    launcher.add(rocket);

    // The globe's own uniforms: air, Sun, Moon and exposure stay the same objects.
    const shared = { uniforms: {}, vertexShader: '', fragmentShader: '' };
    globe.material.onBeforeCompile(shared);
    const own = Object.assign({}, shared.uniforms, uniforms, padShadow, flameLight, { padUp: { value: new THREE.Vector3().fromArray(u) }, padRoundUp: { value: new THREE.Vector3().fromArray(toRound(sea)).normalize() }, padFromCenter: fromCenter });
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
    const shadowLauncher = new THREE.Group(), shadowRocket = new THREE.Group(), bias = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    shadowLauncher.position.copy(launcher.position);
    shadowScene.add(shadowLauncher);
    shadowLauncher.add(shadowRocket);
    shadowRocket.position.copy(rocket.position);
    let shadowTarget = null, state = 'none', stale = true, steps = [], shownRocket = null, arm = null, umbilicals = [];
    const models = [{ url: LAUNCHER_URL, into: launcher, shadowInto: shadowLauncher }, { url: ROCKET_URL, into: rocket, shadowInto: shadowRocket, pictures: true }];
    models.forEach(function (one) { one.state = 'none'; one.tried = -Infinity; });
    const sun = new THREE.Vector3(), drawnFor = new THREE.Vector3(), centre = new THREE.Vector3(0, 0, 20), back = new THREE.Matrix4(), hinge = new THREE.Matrix4(), toPad = new THREE.Matrix4(), size = new THREE.Vector2();

    function geometry(made) {
        const g = new THREE.BufferGeometry();
        ['position', 'normal', 'color'].forEach(function (name) { g.setAttribute(name, new THREE.BufferAttribute(made[name], 3)); });
        return g;
    }
    function mesh(g, into, shadowInto, look) {
        const m = new THREE.Mesh(g, look || material), caster = new THREE.Mesh(g, depth);
        m.renderOrder = 1.5;        // after the globe, whose uniforms it shares, and the ground
        m.frustumCulled = caster.frustumCulled = false;
        into.add(m);
        shadowInto.add(caster);
        return m;
    }
    /** The material of a part of a file. The launcher has one color for each part; the rocket also shines, and its bodies have pictures. */
    function lookOf(node, pictures) {
        const from = node.material, maps = from.map ? { padColorMap: { value: from.map }, padNormalMap: { value: from.normalMap }, padSurfaceMap: { value: from.roughnessMap } } : {}, defines = Object.assign({ PAD_GLOSS: '' }, material.defines, from.map ? { PAD_MAPS: '', PAD_WHITEST: '0.8' } : {});
        if (!pictures) return material;
        Object.keys(maps).forEach(function (name) {
            const map = maps[name].value;
            map.encoding = THREE.LinearEncoding;        // the shader turns it into light
            map.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
            if (pictures.indexOf(map) < 0) pictures.push(map);
        });
        return new THREE.ShaderMaterial({ name: 'rocket', uniforms: Object.assign({ padGloss: { value: new THREE.Vector2(from.roughness, from.metalness) } }, own, maps), vertexShader: VERTEX, fragmentShader: FRAGMENT, side: THREE.DoubleSide, defines: defines, extensions: { derivatives: true } });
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
        steps.push(function () { renderer.compile(root.children[1], camera); }, function () { renderer.compile(lines, camera); }, reserve, function () { renderer.compile(shadowScene, shadowCamera); }, warm);
    }
    /** Decodes the pictures of a file one after the other: nine at once keep all processors busy and delay a frame. */
    function oneByOne(parser) {
        const whole = parser.loadTextureImage;
        let last = Promise.resolve();
        parser.loadTextureImage = function () {
            const given = arguments, next = last.then(function () { return whole.apply(parser, given); });
            last = next.catch(function () { });
            return next;
        };
        return { name: 'one picture at a time' };
    }
    /** Takes the crew access arm out of the launcher's one mesh as a part of its own, with the same corners. */
    function splitArm(parts) {
        parts.slice().forEach(function (node) {
            const from = node.geometry, at = from.getAttribute('position'), index = from.index.array, still = [], moving = [], points = [];
            for (let i = 0; i < at.count; i++) points.push(new THREE.Vector3().fromBufferAttribute(at, i).divideScalar(at.normalized ? 32767 : 1).applyMatrix4(node.matrixWorld).toArray());
            for (let i = 0; i < index.length; i += 3) (inCrewArm([points[index[i]], points[index[i + 1]], points[index[i + 2]]]) ? moving : still).push(index[i], index[i + 1], index[i + 2]);
            if (!moving.length) return;
            const piece = function (list) {
                const g = new THREE.BufferGeometry();
                Object.keys(from.attributes).forEach(function (name) { g.setAttribute(name, from.attributes[name]); });
                return g.setIndex(new THREE.BufferAttribute(new index.constructor(list), 1));
            };
            const own = new THREE.Mesh(piece(moving), node.material);
            node.geometry = piece(still);
            own.name = 'Crew access arm';
            own.userData.arm = true;
            own.matrixWorld.copy(node.matrixWorld);
            parts.push(own);
        });
    }
    /** The arm about its hinge; its shadow is drawn again after each half degree. */
    function turnArm(turn) {
        if (!arm || turn === arm.turn) return;
        const [x, y] = CREW_ARM.hinge;
        arm.turn = turn;
        arm.shown.matrix.makeTranslation(x, y, 0).multiply(hinge.makeRotationZ(turn)).multiply(back.makeTranslation(-x, -y, 0)).multiply(arm.matrix);
        arm.caster.matrix.copy(arm.shown.matrix);
        if (Math.abs(turn - arm.drawn) > ARM_STEP || turn === 0 || turn === CREW_ARM.turn) { arm.drawn = turn; stale = true; }
    }
    /** The umbilicals are made from numbers when the launcher has come. */
    function addUmbilicals() {
        umbilicals = UMBILICALS.map(function (one) {
            const m = mesh(geometry(umbilicalShape(one)), launcher, shadowLauncher), caster = shadowLauncher.children[shadowLauncher.children.length - 1];
            [m, caster].forEach(function (o) { o.name = one.name; o.matrixAutoUpdate = false; });
            return { from: one, shown: m, caster: caster, part: 0, drawn: 0 };
        });
    }
    /** At the liftoff they let go of the rocket. */
    function moveUmbilicals(ms) {
        umbilicals.forEach(function (one) {
            const part = umbilicalAway(one.from, ms);
            if (part === one.part) return;
            one.part = part;
            one.shown.matrix.fromArray(umbilicalPlace(one.from, part));
            one.caster.matrix.copy(one.shown.matrix);
            if (Math.abs(part - one.drawn) > UMBILICAL_STEP || part === 0 || part === 1) { one.drawn = part; stale = true; }
        });
    }
    /** One model after the other. */
    function load() {
        const one = models.find(function (m) { return m.state !== 'ready'; });
        if (!one || one.state === 'loading' || steps.length || performance.now() - one.tried < RETRY_MS) return;
        one.state = 'loading';
        one.tried = performance.now();
        const loader = new GLTFLoader();
        loader.setMeshoptDecoder(MeshoptDecoder);
        loader.register(oneByOne);
        loader.load(one.url, function (gltf) {
            const parts = [], pictures = one.pictures ? [] : null;
            gltf.scene.updateMatrixWorld(true);
            gltf.scene.traverse(function (node) { if (node.isMesh) parts.push(node); });
            if (one.url === LAUNCHER_URL) splitArm(parts);
            parts.forEach(function (node) {
                // The normals of the file are small whole numbers, scaled with the node.
                const m = mesh(node.geometry, one.into, one.shadowInto, lookOf(node, pictures)), caster = one.shadowInto.children[one.shadowInto.children.length - 1];
                [m, caster].forEach(function (o) { o.name = node.name; o.matrixAutoUpdate = false; o.matrix.copy(node.matrixWorld); });
                if (node.userData.arm) arm = { shown: m, caster: caster, matrix: node.matrixWorld.clone(), turn: 0, drawn: 0 };
            });
            one.state = 'ready';
            shownRocket = null;
            stale = true;
            (pictures || []).forEach(send);
            // One shader per frame.
            const looks = [];
            parts.forEach(function (node, i) {
                const m = one.into.children[one.into.children.length - parts.length + i];
                if (looks.indexOf(m.material) < 0) { looks.push(m.material); steps.push(function () { renderer.compile(m, camera); }); }
            });
            if (one.url === LAUNCHER_URL) addUmbilicals();
            steps.push(warm);
        }, undefined, function (error) { one.state = 'none'; console.warn('Model not loaded: ' + one.url + ': ' + error); });
    }
    /** Sends a picture to the graphics card in strips, one per frame: a whole one of 2048 x 2048 takes up to 28 ms. */
    function send(map) {
        const image = map.image;
        if (typeof ImageBitmap === 'undefined' || !(image instanceof ImageBitmap)) { steps.push(function () { renderer.initTexture(map); }); return; }
        const gl = renderer.getContext(), wide = image.width, high = image.height, levels = Math.floor(Math.log2(Math.max(wide, high))) + 1;
        let texture = null;
        function bind() { renderer.state.activeTexture(gl.TEXTURE0); renderer.state.bindTexture(gl.TEXTURE_2D, texture); }
        steps.push(function () {
            const fine = renderer.extensions.get('EXT_texture_filter_anisotropic');
            texture = gl.createTexture();
            bind();
            gl.texStorage2D(gl.TEXTURE_2D, levels, gl.RGBA8, wide, high);
            [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]].forEach(function (p) { gl.texParameteri(gl.TEXTURE_2D, p[0], p[1]); });
            if (fine) gl.texParameterf(gl.TEXTURE_2D, fine.TEXTURE_MAX_ANISOTROPY_EXT, map.anisotropy);
        });
        for (let y = 0; y < high; y += STRIP) steps.push(function () {
            bind();
            gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
            gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
            gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
            gl.pixelStorei(gl.UNPACK_SKIP_ROWS, y);
            gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, y, wide, Math.min(STRIP, high - y), gl.RGBA, gl.UNSIGNED_BYTE, image);
            gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
        });
        steps.push(function () {
            bind();
            gl.generateMipmap(gl.TEXTURE_2D);
            const known = renderer.properties.get(map);
            known.__webglTexture = texture;
            known.__webglInit = true;
            known.__version = map.version;
            image.close();
        });
    }
    function setRocket(name) {
        rocket.visible = shadowRocket.visible = name !== null;
        shownRocket = name;
        stale = true;
    }

    // What is needed before the first picture near the pad, one step per frame while the camera is far.
    let camera = null;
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
        launcher.visible = shadowRocket.visible = true;
        sun.set(0, 0.6, 0.8);
        drawShadow();
        launcher.visible = seen;
        setRocket(null);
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
    function update(scene, view, km, ms, separateRocket) {
        if (state === 'none') { if (km < PREPARE_KM) build(); return; }
        padShadow.padShadowOn.value = 0;
        root.visible = km < DRAW_KM;
        load();
        if (steps.length) { camera = view; steps.shift()(); }
        if (!root.visible) return;
        const there = models[0].state === 'ready' && launcherVisit(ms) !== null, name = models[1].state === 'ready' && !steps.length ? rocketAt(ms) : null;
        if (name !== shownRocket) setRocket(name);
        // The flight mesh sits at the same location before liftoff; keep the pad shadow caster.
        rocket.visible = name !== null && !(name === "Artemis II" && separateRocket);
        if (there !== launcher.visible) { launcher.visible = there; stale = true; }
        turnArm(crewArmTurn(ms));
        moveUmbilicals(ms);
        renderer.getDrawingBufferSize(size);
        wire.uniforms.padPixel.value = 2 / (view.projectionMatrix.elements[5] * size.y);
        root.updateWorldMatrix(true, true);
        toPad.copy(root.matrixWorld).invert();
        fromCenter.value.setFromMatrixPosition(root.matrix).transformDirection(globe.matrixWorld).multiplyScalar(Math.hypot.apply(null, o));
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
        settled() { return state === 'none' || models.every(function (one) { return one.state === 'ready' || (one.state === 'none' && performance.now() - one.tried < RETRY_MS); }); },
        /** The rocket's file could not be loaded. */
        rocketMissing() { return models[1].state === 'none' && models[1].tried > 0; },
        state() { return state === 'none' ? state : models.map(function (one) { return one.state; }).join(); }
    };
}
