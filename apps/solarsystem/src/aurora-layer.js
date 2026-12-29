// Earth's auroras in the scene (issue #221, src/aurora.mjs, docs/lighting.md "Auroras").
//
// Two parts, both only adding light over the finished Earth. The glow: light of the whole oval, summed along
// the line of sight through a layer from 95 to TOP_KM. The curtains: thin sheets that follow the oval and
// the magnetic field, brighter where seen edge-on, drawn when the view is close enough to resolve them.
import * as THREE from 'three';
import { AIRGLOW_BOUND, AIRGLOW_GLSL, AIRGLOW_TOP_KM, AIRGLOW_TABLE_WIDTH, AIRGLOW_TABLE_HEIGHT, buildAirglowTable, redMonth } from './airglow.mjs';
import { EARTH_RADIUS_KM, AIR_GLSL } from './atmosphere.mjs';
import { TO_ROUND } from './earth-shape.mjs';
import { AIRGLOW_ALPHA, SCREEN_NOISE, exposureUniform } from './camera-exposure.js';
import { AURORA_DATA_BASE, FLUX_SIZE, FLUX_COLATITUDE, MAP_ROWS, MAP_FROM, TYPICAL_KP, buildOvalTables, buildMagneticMap, noonLongitude, smoothKp, describeAurora, auroraShows, AURORA_LIGHT } from './aurora.mjs';

const TOP_KM = 400, STEPS = 26;
const GLOW_TOP_KM = Math.max(TOP_KM, AIRGLOW_TOP_KM);
const ARCS = 9, ALONG = 2400, UP = 6;              // curtains of each oval, points along and up each of them
const SEEN_FROM_KM = 400000;                       // farther away nothing is drawn (Earth is under 2 degrees wide)
const PIXEL_KM = [8, 20];                          // the curtains fade out as one pixel grows to this many km
// Real brightness: AURORA_LIGHT, spread over the light that auColor() gives for a whole column (green 32.5 km, luminance 0.785).
const GLOW_GAIN = AURORA_LIGHT / ( 32.5 * 0.785 );  // for each km
const CURTAIN_GAIN = 500 * GLOW_GAIN;               // a curtain gathers the light of its surroundings: about 15 times the mean, seen face-on
const f = (x) => (Number.isInteger(x) ? x + '.0' : String(x));

const COMMON = `
uniform sampler2D auFlux;
uniform sampler2D auLine;
uniform float auNoon;
uniform float auTime;
uniform float auPixel;
uniform float auExposure;
const float AU_FROM = 6481.0;
// Colors on the screen of the light at a height: green of oxygen, red of oxygen above, violet of nitrogen below.
vec3 auColor( float h, float strong ) {
    float green = smoothstep( 96.0, 109.0, h ) * exp( - max( 0.0, h - 109.0 ) / 26.0 );
    float red = 0.06 * smoothstep( 140.0, 230.0, h ) * exp( - max( 0.0, h - 230.0 ) / 60.0 );
    float violet = 0.35 * strong * smoothstep( 93.0, 97.0, h ) * ( 1.0 - smoothstep( 99.0, 108.0, h ) );
    return green * vec3( 0.26, 1.0, 0.2 ) + red * vec3( 1.0, 0.08, 0.3 ) + violet * vec3( 0.65, 0.2, 1.0 );
}
// Light that has passed through the air at the horizon on its way to the camera.
vec3 auThroughAir( vec3 p ) {
    vec3 d = normalize( p - airCam ); float b = dot( p, d ); float low = sqrt( max( 0.0, dot( p, p ) - b * b ) );
    if ( b < 0.0 || dot( airCam, d ) > 0.0 || low > AIR_TOP ) return vec3( 1.0 );
    vec3 t = airToTop( max( low, AIR_R ), 0.0 ); return t * t;
}
vec3 auShown( vec3 light ) { return light * auExposure; }
`;

const GLOW_FRAGMENT = `
uniform sampler2D auMagnetic;
uniform bool auDraw;
uniform bool agDraw;
uniform bool glowBack;
uniform bool glowLinear;
vec3 auGlow( vec3 d ) {
    float b = dot( airCam, d ); float n2 = dot( airCam, airCam ) - b * b;
    const float TOP = AIR_R + ${f(TOP_KM)}; const float LOW = AIR_R + 95.0;
    float q = TOP * TOP - n2; if ( q <= 0.0 ) return vec3( 0.0 );
    float t0 = max( 0.0, - b - sqrt( q ) ); float t1 = - b + sqrt( q );
    // Two pieces of the line of sight: down to the layer's floor, and up from it on the far side.
    float floor2 = LOW * LOW - n2; float half_ = sqrt( max( 0.0, floor2 ) );
    float first = max( 0.0, - b - half_ - t0 );
    float t2 = max( t0, - b + half_ ); bool ground = b < 0.0 && n2 < AIR_R * AIR_R;
    float second = ground ? 0.0 : max( 0.0, t1 - t2 ); float whole = first + second; if ( whole <= 0.0 ) return vec3( 0.0 );
    // A ray that ends on the ground crosses the layer quickly: fewer steps, closer together low down, where the green light is.
    float steps = ground ? clamp( whole / 60.0, 8.0, ${f(STEPS)} ) : ${f(STEPS)}; steps = floor( steps );
    float start = ${SCREEN_NOISE};
    vec3 behind = ground ? vec3( 0.0 ) : auThroughAir( airCam + d * t1 ); vec3 sum = vec3( 0.0 );
    for ( int i = 0; i < ${STEPS}; i ++ ) {
        float u = ( float( i ) + start ) / steps; if ( u >= 1.0 ) break;
        float s = whole * ( ground ? u * ( 2.0 - u ) : u ); float dt = whole / steps * ( ground ? 2.0 - 2.0 * u : 1.0 );
        vec3 p = airCam + d * ( s < first ? t0 + s : t2 + s - first ); float r = length( p );
        if ( abs( p.y ) < 0.3 * r ) continue;   // no aurora within 17 degrees of the equator
        vec3 g = vec3( p.x, - p.z, p.y ) / r;
        vec3 m = normalize( texture2D( auMagnetic, vec2( atan( g.y, g.x ) / ( 2.0 * PI ) + 0.5 + 0.5 / 72.0, ( asin( clamp( g.z, -1.0, 1.0 ) ) / PI + 0.5 ) * 36.0 / 37.0 + 0.5 / 37.0 ) ).xyz );
        float c = length( m.xy ) * sqrt( AU_FROM / r );   // the same field line at 110 km
        if ( c > 0.87 ) continue;
        float hours = ( atan( m.y, m.x ) - auNoon ) / ( 2.0 * PI ) + 0.5;
        float flux = texture2D( auFlux, vec2( hours, asin( c ) * ${f(+(180 / Math.PI / FLUX_COLATITUDE).toFixed(6))} ) ).r;
        sum += dt * flux * auColor( r - AIR_R, 0.0 ) * ( s < first ? vec3( 1.0 ) : behind );
    }
    return sum * ${GLOW_GAIN.toExponential(4)};
}
void main() {
    #include <logdepthbuf_fragment>
    if ( airOn < 0.5 || gl_FrontFacing == glowBack ) discard;
    vec3 p = vAirLocal * airKmPerUnit;
    vec3 d = normalize( p - airCam );
    vec3 airglow = agDraw ? auShown( agLight( p, d ) ) : vec3( 0.0 );
    bool dither = max( airglow.r, max( airglow.g, airglow.b ) ) > 0.5 / 255.0 / 12.92;
    vec3 sum = airglow;
    if ( auDraw ) sum += auShown( auGlow( d ) );
    if ( max( sum.r, max( sum.g, sum.b ) ) <= 0.0 ) discard;
    gl_FragColor = vec4( sum, glowLinear && dither ? ${f(AIRGLOW_ALPHA)} : 1.0 );
    #include <encodings_fragment>
    if ( !glowLinear && dither )
        gl_FragColor.rgb = max( vec3( 0.0 ), gl_FragColor.rgb + ( ${SCREEN_NOISE} - 0.5 ) / 255.0 );
}`;

const CURTAIN_VERTEX = `
#include <common>
#include <logdepthbuf_pars_vertex>
uniform sampler2D auFlux;
uniform sampler2D auLine;
uniform sampler2D auMap;
uniform float auNoon;
uniform float auTime;
uniform float airKmPerUnit;
varying vec3 vAirLocal;
varying vec4 vCurtain;   // place along the oval (0 to 1), height in km, number of the curtain, flux
float auHash( float n ) { return fract( sin( n * 12.9898 ) * 43758.5453 ); }
// Smooth noise, -1 to 1, that closes after n waves around the oval.
float auWave( float s, float n, float seed ) {
    float x = fract( s ) * n; float i = floor( x ); float u = x - i; u = u * u * u * ( u * ( u * 6.0 - 15.0 ) + 10.0 );
    return 2.0 * mix( auHash( mod( i, n ) + seed ), auHash( mod( i + 1.0, n ) + seed ), u ) - 1.0;
}
void main() {
    float s = position.x; float h = position.y; float arc = mod( position.z, ${f(ARCS)} ); float south = step( ${f(ARCS)}, position.z );
    float seed = position.z * 71.0; float t = auTime;
    vec4 line = texture2D( auLine, vec2( s, 0.5 ) );
    float across = ( arc + 0.5 ) / ${f(ARCS)} * 2.0 - 1.0;
    // Bends of about 500, 200, 90 and 35 km, slower the longer they are; the shortest also fold the sheet over.
    float off = 1.4 * auWave( s + t * 0.00002, 29.0, seed ) + 0.5 * auWave( s - t * 0.00003, 73.0, seed + 3.0 ) + 0.2 * auWave( s - t * 0.00005, 179.0, seed + 5.0 ) + 0.07 * auWave( s + t * 0.00012, 467.0, seed + 9.0 );
    float along = s + 0.00085 * auWave( s - t * 0.00005, 211.0, seed + 13.0 ) + 0.0003 * auWave( s + t * 0.0001, 523.0, seed + 17.0 );
    float colatitude = radians( line.x + across * ( across > 0.0 ? line.y : line.z ) * 1.1 + off );
    vCurtain = vec4( s, h, position.z, texture2D( auFlux, vec2( s, degrees( colatitude ) / ${f(FLUX_COLATITUDE)} ) ).r );
    // Up along the field line, which leans toward the equator.
    float c = min( 0.77, sin( colatitude ) * sqrt( ( 6371.0 + h ) / 6481.0 ) ); float latitude = degrees( acos( c ) );
    float row = clamp( ( latitude - ${f(MAP_FROM)} ) / 2.0, 0.0, ${f(MAP_ROWS - 1)} );
    float lon = ( along - 0.5 ) + auNoon / ( 2.0 * PI );
    vec3 g = normalize( texture2D( auMap, vec2( lon + 0.5 + 0.5 / 72.0, ( row + 0.5 + south * ${f(MAP_ROWS)} ) / ${f(2 * MAP_ROWS)} ) ).xyz );
    vec3 transformed = vec3( g.x, g.z, - g.y ) * ( ${f(EARTH_RADIUS_KM)} + h ) / airKmPerUnit;
    vAirLocal = transformed;
    transformed /= vec3( ${TO_ROUND.map(f).join(', ')} );
    #include <project_vertex>
    #include <logdepthbuf_vertex>
}`;

const CURTAIN_FRAGMENT = `
varying vec4 vCurtain;
float auHash( float n ) { return fract( sin( n * 12.9898 ) * 43758.5453 ); }
float auNoise( float x, float n, float seed ) { x = fract( x ) * n; float i = floor( x ); return mix( auHash( mod( i, n ) + seed ), auHash( mod( i + 1.0, n ) + seed ), smoothstep( 0.0, 1.0, x - i ) ); }
void main() {
    #include <logdepthbuf_fragment>
    if ( airOn < 0.5 ) discard;
    vec3 p = vAirLocal * airKmPerUnit; vec3 toP = p - airCam; float far = length( toP );
    float close = 1.0 - smoothstep( ${f(PIXEL_KM[0])}, ${f(PIXEL_KM[1])}, far * auPixel );   // km of one pixel
    if ( close <= 0.0 ) discard;
    float s = vCurtain.x; float seed = floor( vCurtain.z + 0.5 ) * 37.0; float strength = vCurtain.w;
    // Where each curtain is lit, patches that brighten and fade, and rays along the field lines.
    float lit = smoothstep( 0.42, 0.75, auNoise( s + auTime * 0.00001, 23.0, seed ) ) * ( 0.35 + 0.65 * auNoise( s - auTime * 0.00015, 131.0, seed + 3.0 ) );
    // The rays fade to their mean where they are finer than the pixels.
    float across = max( fwidth( vCurtain.x ), 1e-7 ); float wide = 1.0 - smoothstep( 0.15, 0.5, across * 1709.0 ); float fine = 1.0 - smoothstep( 0.15, 0.5, across * 6007.0 );
    float rays = 0.15 + 0.85 * mix( 0.5, auNoise( s + auTime * 0.00008, 1709.0, seed + 7.0 ), wide ) * mix( 1.0, 0.5 + auNoise( s - auTime * 0.0001, 6007.0, seed + 11.0 ), fine );
    vec3 n = normalize( cross( dFdx( p ), dFdy( p ) ) );
    float edge = 1.0 / max( 0.14, abs( dot( n, toP / far ) ) );
    float ends = 1.0 - smoothstep( 300.0, 390.0, vCurtain.y );
    vec3 light = auColor( vCurtain.y, smoothstep( 4.0, 12.0, strength ) ) * ( strength * lit * rays * edge * ends * close * ${CURTAIN_GAIN.toExponential(4)} );
    gl_FragColor = vec4( auShown( light * auThroughAir( p ) ), 1.0 );
    #include <encodings_fragment>
}`;

/** One texture row or map of 4 numbers per place. */
function table(helpers, values, width, height, wrapT) {
    const texture = helpers.HalfFloatTexture(values, width, height);
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = wrapT || THREE.ClampToEdgeWrapping;
    return texture;
}

function curtainGeometry() {
    const columns = ALONG + 1, rows = UP + 1, points = [], index = [], heights = [94, 104, 116, 140, 190, 270, 390];
    for (let a = 0; a < 2 * ARCS; a++) {
        const first = points.length / 3;
        for (let j = 0; j < rows; j++) for (let i = 0; i < columns; i++) points.push(i / ALONG, heights[j], a);
        for (let j = 0; j < UP; j++) for (let i = 0; i < ALONG; i++) {
            const k = first + j * columns + i;
            index.push(k, k + 1, k + columns, k + 1, k + columns + 1, k + columns);
        }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(points), 3));
    geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(index), 1));
    return geometry;
}

/**
 * The auroras of Earth, for its body mesh (local axes of meshRotation in src/orientation.mjs).
 * @param {number} radius   of Earth, in scene units
 * @param helpers           { AirUniforms, HalfFloatTexture } of src/model_constructor.js
 * @returns {THREE.Group}   userData.setTime(ms) sets the simulation time, userData.describe() its
 *   text for the panel
 */
export function CreateAurora(radius, helpers) {
    const kmPerUnit = EARTH_RADIUS_KM / radius, group = new THREE.Group();
    let ms = 0, month = 0, kp = null, magnetic = null, asked = false, drawnKp = null;
    group.name = 'Earth aurora';
    const shared = {
        auFlux: { value: null }, auLine: { value: null }, auMap: { value: null }, auMagnetic: { value: null },
        auNoon: { value: 0 }, auTime: { value: 0 }, auPixel: { value: 0 }, auExposure: exposureUniform
    };
    const json = (file) => fetch(AURORA_DATA_BASE + file, { credentials: 'same-origin' }).then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status + ' for ' + file);
        return res.json();
    });
    /** Downloads the data the first time Earth is seen from near; until then nothing is drawn. */
    function load() {
        asked = true;
        json('magnetic.json').then(function (data) {
            const values = new Float32Array(4 * data.values.length / 3);
            for (let i = 0; i < data.values.length / 3; i++) values.set(data.values.slice(3 * i, 3 * i + 3), 4 * i);
            shared.auMagnetic.value = table(helpers, values, 72, 37);
            shared.auMap.value = table(helpers, buildMagneticMap(data), 72, 2 * MAP_ROWS);
            magnetic = data;
        }).catch(function (error) { console.warn('Auroras could not be drawn: ' + error.message); });
        json('kp.json').then(function (data) { kp = data; }, function (error) { console.warn('Magnetic activity could not be loaded: ' + error.message); });
    }
    function setActivity() {
        const now = kp ? smoothKp(kp, ms) : TYPICAL_KP;
        if (drawnKp !== null && Math.abs(now - drawnKp) < 0.02) return;
        drawnKp = now;
        const tables = buildOvalTables(now);
        peak = tables.flux.reduce(function (a, b) { return Math.max(a, b); }, 0);
        [['auFlux', tables.flux, FLUX_SIZE[1]], ['auLine', tables.line, 1]].forEach(function (t) {
            if (shared[t[0]].value) shared[t[0]].value.dispose();
            shared[t[0]].value = table(helpers, t[1], FLUX_SIZE[0], t[2]);
        });
    }
    let peak = 0;                // flux of the brightest point of the oval drawn
    function shows() { return auroraShows(peak, shared.auExposure.value); }
    const size = new THREE.Vector2();
    function add(geometry, options, wanted, visible) {
        const material = new THREE.ShaderMaterial(Object.assign({
            transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
            extensions: { derivatives: true }
        }, options));
        const mesh = new THREE.Mesh(geometry, material);
        material.uniforms = Object.assign(helpers.AirUniforms(mesh, kmPerUnit, EARTH_RADIUS_KM), shared);
        if (!visible) Object.assign(material.uniforms, { auDraw: { value: false }, agDraw: { value: false }, glowBack: { value: false }, glowLinear: { value: false }, agColumns: { value: null }, agMonth: { value: 0 } });
        const air = mesh.onBeforeRender;
        mesh.renderOrder = 2;        // after the ground, the clouds and the air
        mesh.frustumCulled = false;
        mesh.onBeforeRender = function (renderer, scene, camera) {
            air(renderer, scene, camera);
            const u = material.uniforms, far = u.airCam.value.length();
            if (!asked && u.airOn.value && far < SEEN_FROM_KM) load();
            renderer.getDrawingBufferSize(size);
            shared.auPixel.value = 2 * Math.tan(camera.fov * Math.PI / 360) / camera.zoom / size.y;
            if (asked) setActivity();
            const near = u.airOn.value && far < SEEN_FROM_KM;
            const aurora = Boolean(near && magnetic && shows());
            const airglow = !visible && Boolean(near && shared.auExposure.value * AIRGLOW_BOUND > 0.5 / 255 / 12.92);
            if (!visible) {
                u.auDraw.value = aurora;
                u.agDraw.value = airglow;
                if (airglow && !u.agColumns.value)
                    u.agColumns.value = helpers.HalfFloatTexture(buildAirglowTable(helpers.AirTransmittance()), AIRGLOW_TABLE_WIDTH, AIRGLOW_TABLE_HEIGHT);
                if (airglow) u.agMonth.value = month;
                u.glowLinear.value = renderer.getRenderTarget() !== null && renderer.outputEncoding === THREE.LinearEncoding;
            }
            const drawn = airglow || (aurora && (!visible || visible(far)));
            geometry.setDrawRange(0, drawn ? Infinity : 0);
            if (!drawn) return;
            if (aurora) {
                const s = u.airSun.value;
                shared.auNoon.value = noonLongitude(magnetic, [s.x, -s.z, s.y]);
                shared.auTime.value = performance.now() / 1000;
            }
            if (wanted) wanted(material, far);
        };
        group.add(mesh);
    }
    // From near, the camera may be inside the layer: its far side is drawn. Nothing else can be in front of it then.
    add(new THREE.SphereBufferGeometry(radius * (EARTH_RADIUS_KM + GLOW_TOP_KM * 1.02) / EARTH_RADIUS_KM, 128, 64).scale(1 / TO_ROUND[0], 1 / TO_ROUND[1], 1 / TO_ROUND[2]), {
        side: THREE.DoubleSide,
        blendEquationAlpha: THREE.MaxEquation,
        vertexShader: '#include <common>\n#include <logdepthbuf_pars_vertex>\nvarying vec3 vAirLocal;\nvoid main() {\n#include <begin_vertex>\n#include <project_vertex>\nvAirLocal = transformed * vec3( ' + TO_ROUND.map(f).join(', ') + ' );\n#include <logdepthbuf_vertex>\n}',
        fragmentShader: '#include <common>\n#include <logdepthbuf_pars_fragment>\n' + AIR_GLSL + COMMON + AIRGLOW_GLSL + GLOW_FRAGMENT
    }, function (material, far) {
        const inside = far < EARTH_RADIUS_KM + 5 * TOP_KM;
        material.uniforms.glowBack.value = inside;
        material.depthTest = !inside;
    });
    add(curtainGeometry(), { side: THREE.DoubleSide, vertexShader: CURTAIN_VERTEX,
        fragmentShader: '#include <common>\n#include <logdepthbuf_pars_fragment>\n' + AIR_GLSL + COMMON + CURTAIN_FRAGMENT },
    null, function (far) { return (far - EARTH_RADIUS_KM - TOP_KM) * shared.auPixel.value < PIXEL_KM[1]; });
    group.userData.setTime = function (time) { ms = time; month = redMonth(time); };
    group.userData.describe = function () { return describeAurora(kp, ms, shows()); };
    return group;
}
