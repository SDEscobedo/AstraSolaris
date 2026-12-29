// Draws the smoke behind the rocket (src/smoke-trail.mjs): each stretch between two places of the trail is a part of a
// cone that the shader marches through. Neighbours meet in a plane, so they do not overlap; the farthest is drawn first.
import * as THREE from 'three';
import { exposureUniform } from './camera-exposure.js';
import { transmittanceToTop, EARTH_RADIUS_KM } from './atmosphere.mjs';
import { STEAM_GLOW } from './plume-light.mjs';
import { padShadow } from './pad-layer.js';
import { trailAt, trailPath, trailShade } from './smoke-trail.mjs';

const MOST = 200, FLOATS = 28, LIGHT_KM = 2, LIGHT_STEPS = 32;

const VERTEX = `
precision highp float;
uniform mat4 modelViewMatrix, projectionMatrix;
in vec3 position;
in vec4 endA, endB, faceA, faceB, shifts, sun, more;
out vec3 vAt;
flat out vec3 vEye;
flat out vec4 vDepth, vA, vB, vFaceA, vFaceB, vShifts, vSun;
void main() {
    vec3 along = normalize( endB.xyz - endA.xyz ), side = normalize( cross( along, abs( along.z ) < 0.9 ? vec3( 0.0, 0.0, 1.0 ) : vec3( 1.0, 0.0, 0.0 ) ) );
    float wide = 1.02 * max( endA.w, endB.w );
    // Longer than the stretch, for its end faces lean.
    vec2 lean = sqrt( 1.0 - min( vec2( 1.0 ), pow( vec2( dot( along, faceA.xyz ), dot( along, faceB.xyz ) ), vec2( 2.0 ) ) ) ) * wide * 1.3 + 0.1;
    vec3 end = position.z < 0.0 ? endA.xyz - along * lean.x : endB.xyz + along * lean.y;
    vAt = end + 2.0 * wide * ( position.x * side + position.y * cross( along, side ) );
    float meter = length( modelViewMatrix[ 0 ].xyz );
    mat3 turn = mat3( modelViewMatrix ) / meter;
    vEye = - ( modelViewMatrix[ 3 ].xyz / meter ) * turn;
    vDepth = vec4( - meter * vec3( turn[ 0 ].z, turn[ 1 ].z, turn[ 2 ].z ), - modelViewMatrix[ 3 ].z );
    vA = endA; vB = endB; vFaceA = faceA; vFaceB = faceB; vShifts = shifts; vSun = sun;
    gl_Position = projectionMatrix * modelViewMatrix * vec4( vAt, 1.0 );
}`;
const FRAGMENT = `
precision highp float;
precision highp sampler3D;
uniform sampler3D lumps;
uniform vec3 toSun;
uniform vec4 lamp;
uniform float exposure, logDepthBufFC;
in vec3 vAt;
flat in vec3 vEye;
flat in vec4 vDepth, vA, vB, vFaceA, vFaceB, vShifts, vSun;
out vec4 color;
// Lumps on lumps, that grow with the smoke as those of the launch cloud do.
float detail( vec3 p, float radius, bool fine ) {
    float level = log2( radius / 10.0 ), whole = floor( level ), part = level - whole;
    vec3 q = p / ( 42.0 * exp2( whole ) );
    float sum = ( 1.0 - part ) * texture( lumps, q + 0.37 * whole ).r + 0.5 * ( 1.0 + part ) * texture( lumps, q * 0.5 + 0.37 * ( whole + 1.0 ) ).r;
    float all = 1.5 - 0.5 * part;
    if ( fine ) { sum += 0.3 * texture( lumps, q * 2.0 + 0.37 * ( whole - 1.0 ) ).r * ( 1.0 - part ) + 0.3 * part * texture( lumps, q + 0.37 * whole ).r + 0.14 * texture( lumps, q * 4.3 ).g; all += 0.44; }
    return sum / all;
}
void main() {
    vec3 ray = normalize( vAt - vEye );
    vec3 along = normalize( vB.xyz - vA.xyz );
    // Between the two faces and inside the widest cylinder.
    float t = 0.0, end = 1e9;
    float a = dot( ray, vFaceA.xyz ), b = dot( vEye - vA.xyz, vFaceA.xyz );
    if ( a > 0.0 ) t = max( t, - b / a ); else end = min( end, - b / min( a, -1e-7 ) );
    a = dot( ray, vFaceB.xyz ); b = dot( vEye - vB.xyz, vFaceB.xyz );
    if ( a > 0.0 ) end = min( end, - b / max( a, 1e-7 ) ); else t = max( t, - b / min( a, -1e-7 ) );
    vec3 from = vEye - vA.xyz, r = ray - along * dot( ray, along ), f = from - along * dot( from, along );
    float wide = max( vA.w, vB.w ), qa = max( dot( r, r ), 1e-9 ), qb = dot( r, f ), root = qb * qb - qa * ( dot( f, f ) - wide * wide );
    if ( root <= 0.0 ) discard;
    root = sqrt( root );
    t = max( t, ( - qb - root ) / qa ); end = min( end, ( - qb + root ) / qa );
    if ( end <= t ) discard;
    float dither = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) );
    float pace = max( wide / 13.0, ( end - t ) / 44.0 ), through = 1.0, seen = 0.0, seenAt = 0.0;
    float sunAlong = dot( toSun, along ), sunAcross = max( 1.0 - sunAlong * sunAlong, 0.02 );
    vec3 light = vec3( 0.0 ), sunFlat = toSun - along * sunAlong;
    t += pace * dither;
    for ( int i = 0; i < 46; i ++ ) {
        if ( t > end || through < 0.02 ) break;
        vec3 p = vEye + ray * t;
        float da = dot( p - vA.xyz, vFaceA.xyz ), db = dot( vB.xyz - p, vFaceB.xyz ), part = clamp( da / max( da + db, 1e-4 ), 0.0, 1.0 );
        float radius = mix( vA.w, vB.w, part );
        vec3 out_ = p - mix( vA.xyz, vB.xyz, part );
        out_ -= along * dot( out_, along );
        float off = length( out_ ), inside = 1.0 - off / radius;
        if ( inside > 0.0 ) {
            // The smoke stays with the air it is in: its lumps drift with the wind.
            vec3 air = p - vec3( mix( vShifts.xy, vShifts.zw, part ), 0.0 );
            float lump = detail( air, radius, true ), hollow = 0.64 * ( 1.0 - lump );
            float dense = clamp( ( inside - hollow ) / 0.12, 0.0, 1.0 ), taken = mix( vFaceA.w, vFaceB.w, part );
            float some = 1.0 - exp( - taken * dense * pace );
            if ( some > 0.002 ) {
                float relief = clamp( 0.6 + 2.0 * ( detail( air, radius, false ) - detail( air + 0.22 * radius * toSun, radius, false ) ), 0.15, 1.0 );
                float open = mix( 0.45, 1.0, smoothstep( 0.35, 0.85, lump ) );
                float sb = dot( out_, sunFlat ), core = radius * 0.8;
                float shade = max( 0.0, ( - sb + sqrt( max( 0.0, sb * sb + sunAcross * ( core * core - off * off ) ) ) ) / sunAcross );
                vec3 given = vSun.rgb * exp( - min( taken * 0.5, 2.2 / radius ) * shade ) * relief * open + vSun.a * vec3( 0.20, 0.27, 0.40 ) * open;
                vec3 to = lamp.xyz - p;
                float d2 = dot( to, to ) + 400.0;
                given += 0.45 * lamp.w / d2 * ( 0.35 + 0.65 * max( 0.0, dot( out_ / max( off, 0.1 ), to ) / sqrt( d2 ) ) ) * open * vec3( ${STEAM_GLOW.map((v) => v.toFixed(3)).join(', ')} );
                light += through * some * vec3( 0.88, 0.86, 0.83 ) * given;
                seen += through * some; seenAt += through * some * t;
                through *= 1.0 - some;
            }
        }
        t += pace;
    }
    if ( through > 0.985 ) discard;
    vec3 place = vEye + ray * ( seenAt / seen );
    // Around the flame the smoke lies behind it: the flame is drawn later and stays whole where the trail begins.
    if ( lamp.w > 0.0 ) place += ray * 90.0 * ( 1.0 - smoothstep( 110.0, 190.0, distance( place, lamp.xyz ) ) );
    // The page's own depth (src/camera-exposure.js).
    gl_FragDepth = log2( 1.0 + 1e6 * max( 0.0, dot( vDepth.xyz, place ) + vDepth.w ) ) / ( 2.0 / logDepthBufFC + ${Math.log2(1e6).toFixed(8)} );
    color = vec4( min( exposure * light, vec3( 64.0 ) ), 1.0 - through );
}`;

/** parent: group with the pad's axes, east, north and up, in meters. lumps: uniform with the picture of the detail (src/launch-cloud.js). */
export function createLaunchTrail(parent, lumps) {
    const u = { lumps, toSun: { value: new THREE.Vector3() }, lamp: { value: new THREE.Vector4() }, exposure: exposureUniform };
    const box = new THREE.BoxGeometry(1, 1, 1), shape = new THREE.InstancedBufferGeometry();
    shape.index = box.index;
    shape.setAttribute('position', box.attributes.position);
    const rows = new Float32Array(MOST * FLOATS), buffer = new THREE.InstancedInterleavedBuffer(rows, FLOATS, 1);
    buffer.setUsage(THREE.DynamicDrawUsage);
    ['endA', 'endB', 'faceA', 'faceB', 'shifts', 'sun'].forEach((name, i) => shape.setAttribute(name, new THREE.InterleavedBufferAttribute(buffer, 4, 4 * i)));
    const mesh = new THREE.Mesh(shape, new THREE.RawShaderMaterial({ name: 'Smoke trail', glslVersion: THREE.GLSL3, uniforms: u, vertexShader: VERTEX.replace(', more;', ';'), fragmentShader: FRAGMENT,
        side: THREE.BackSide, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }));
    mesh.name = 'Artemis II smoke trail';
    mesh.frustumCulled = false;
    mesh.renderOrder = 1.7;         // before the launch cloud, which may lie thin before it, and the plumes
    mesh.visible = false;
    parent.add(mesh);
    let path = null, pieces = [], sunFor = null, colors = null;
    const back = new THREE.Matrix4(), scale = new THREE.Matrix4(), v = new THREE.Vector3();

    return {
        get ready() { return path !== null; },
        setPath(samples) { path = trailPath(samples); },
        /** Before each frame. toSun and down, the way the nozzles point: in the pad's axes. */
        update(seconds, inWindow, toSun, down) {
            mesh.visible = false;
            pieces = [];
            padShadow.trailShadeWay.value.w = 0;
            if (!inWindow || seconds <= 0 || !path || !lumps.value) return;
            if (!sunFor || sunFor.dot(toSun) < 0.99999) {
                sunFor = toSun.clone();
                u.toSun.value.copy(toSun);
                // The Sun's light at each height, still reddened by the air it came through; below the horizon there none.
                colors = Array.from({ length: LIGHT_STEPS }, (_, i) => {
                    const r = EARTH_RADIUS_KM + 0.1 + i * LIGHT_KM, limb = -Math.sqrt(1 - (EARTH_RADIUS_KM / r) ** 2);
                    return toSun.z > limb ? transmittanceToTop(r, toSun.z, 120) : [0, 0, 0];
                });
            }
            const nodes = trailAt(seconds, path, down.toArray());
            if (!nodes.length) return;
            const shade = trailShade(nodes, toSun.toArray());
            if (shade) {
                padShadow.trailShadeWay.value.set(shade.way[0], shade.way[1], shade.start, shade.length);
                shade.points.forEach((point, i) => padShadow.trailShadePoints.value[i].fromArray(point));
            }
            const points = nodes.map(({ p, shift }) => [p[0] + shift[0], p[1] + shift[1], p[2]]);
            const ways = points.slice(1).map((p, i) => { const d = p.map((x, k) => x - points[i][k]), l = Math.hypot(...d) || 1; return d.map((x) => x / l); });
            const faces = points.map((_, i) => { const a = ways[Math.max(0, i - 1)], b = ways[Math.min(ways.length - 1, i)], s = a.map((x, k) => x + b[k]), l = Math.hypot(...s) || 1; return s.map((x) => x / l); });
            for (let i = 0; i + 1 < nodes.length && pieces.length < MOST; i++) {
                const a = nodes[i], b = nodes[i + 1];
                if (a.taken * a.radius < 0.004 && b.taken * b.radius < 0.004) continue;
                const h = Math.min(LIGHT_STEPS - 1.001, Math.max(0, a.height) / 1000 / LIGHT_KM), k = Math.floor(h);
                const sun = colors[k].map((x, c) => x + (h - k) * (colors[k + 1][c] - x));
                pieces.push({ middle: points[i].map((x, c) => (x + points[i + 1][c]) / 2), row: [...points[i], a.radius, ...points[i + 1], b.radius,
                    ...faces[i], a.taken, ...faces[i + 1], b.taken, ...a.shift, ...b.shift, ...sun, Math.max(0, toSun.z + 0.1) * 1.4 * Math.exp(-a.height / 9000) + 0.03, 0, 0, 0, 0], far: 0 });
            }
            mesh.visible = pieces.length > 0;
        },
        /** lamps: { at (scene), strength (m²) } of the plumes. */
        light(lamps) {
            if (!mesh.visible) return;
            const total = lamps.reduce((sum, { strength }) => sum + strength, 0);
            back.copy(parent.matrixWorld).invert();
            v.set(0, 0, 0);
            if (total > 0) { lamps.forEach(({ at, strength }) => v.addScaledVector(at, strength / total)); v.applyMatrix4(back); }
            u.lamp.value.set(v.x, v.y, v.z, total);
        },
        /** For the camera that draws the frame: the farthest stretch first. */
        prepare(view) {
            if (!mesh.visible) return;
            back.copy(parent.matrixWorld).invert();
            // For the shadow on the ground: from the camera's axes to the pad's, as for the launch cloud's.
            const meter = v.setFromMatrixColumn(parent.matrixWorld, 0).length();
            padShadow.cloudShadeMatrix.value.copy(back).multiply(view.matrixWorld).multiply(scale.makeScale(meter, meter, meter));
            padShadow.cloudShadeSun.value.copy(u.toSun.value);
            v.setFromMatrixPosition(view.matrixWorld).applyMatrix4(back);
            for (const one of pieces) one.far = Math.hypot(one.middle[0] - v.x, one.middle[1] - v.y, one.middle[2] - v.z);
            pieces.sort((a, b) => b.far - a.far).forEach((one, i) => rows.set(one.row, i * FLOATS));
            shape.instanceCount = pieces.length;
            buffer.needsUpdate = true;
        }
    };
}
