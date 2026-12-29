// The International Space Station in the scene (issue #211, docs/station.md).
//
// Far away it is too small to be seen, as in reality; its orbit line and a label show if asked for.
// Up close it is NASA's 3D model at true size, downloaded the first time the camera is near. The
// scene's unit is 1,276 km and its near plane is 12.8 km from the camera, too coarse for a station of
// 99 m, so the model is drawn in a second pass over the finished picture, in meters from the camera.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { toScene } from './ephemeris.mjs';
import { AU_KM } from './eclipse.mjs';
import { EarthSunlight, MoonlightNow, MoonEclipseTransmission } from './model_constructor.js';
import { FULL_MOON_LIGHT } from './photometry.mjs';
import { exposureUniform } from './camera-exposure.js';
import { HISTORY_URL, readHistory } from './station-history.mjs';
import { FIRST_LAUNCH_MS, COPIES, assemblyStep, stationAt, stationScale, placeMatrix } from './station-parts.mjs';
import { ELEMENTS_URL, ELEMENTS_REFRESH_MS, MAX_AGE_DAYS, STATION_NAME, parseElements, stationState, stationAxes, arrayAngles, wingAngle, radiatorAngle, earthHides, earthshine, stationMoonlight } from './station-orbit.mjs';

const MODEL_URL = 'models/glTF/iss_igoal_nasa.glb';
const STORE_KEY = 'astra-iss-elements';
const RETRY_MS = 10 * 60000;            // after a failed download
const ORBIT_POINTS = 720;
const SIZE_M = 99;                      // across the truss, solar arrays included, since 2009
const VIEW_M = 170;                     // distance of `goto ISS` from the whole station
const NEAR_EARTH_UNITS = 300;           // label and orbit line are shown within 60 Earth radii
const LOAD_PIXELS = 3, DRAW_PIXELS = 1;    // apparent size from which the model is downloaded, and down to which it is drawn
const LABEL_PIXELS = 10;                // apparent size from which the model needs no label
const METALNESS = 0.35;                  // display aid: bare metal shows only reflections, and there is nothing around to reflect
const SUPERSAMPLING = 2, MAX_PIXELS = 3840 * 2160;   // the model is drawn this many times finer, up to so many pixels
const ANISOTROPY = 8;                   // keeps the textures of the arrays sharp when seen from the side
const DAY_MS = 86400000;
const PAST_SPAN_DAYS = 11;              // the longest use of one set of data/station/orbits.bin is 10 days
const NORMAL_MAP_CODE = THREE.ShaderChunk.normalmap_pars_fragment
    .replace('vec3 S = normalize( ( q0 * st1.t - q1 * st0.t ) * scale );', 'vec3 S = ( q0 * st1.t - q1 * st0.t ) * scale;')
    .replace('vec3 T = normalize( ( - q0 * st1.s + q1 * st0.s ) * scale );',
        'vec3 T = ( - q0 * st1.s + q1 * st0.s ) * scale; float longest = max( dot( S, S ), dot( T, T ) ); if ( longest == 0.0 ) return normalize( surf_norm ); S *= inversesqrt( longest ); T *= inversesqrt( longest );');

/**
 * @param {THREE.Scene} scene
 * @param {number} unitsPerAu                       the scene's scale
 * @param {(text: string, color: number) => THREE.Object3D} createLabel
 */
export function createStation(scene, unitsPerAu, createLabel) {
    const unitsPerKm = unitsPerAu / AU_KM, metersPerUnit = 1000 / unitsPerKm;
    const toUnits = (km) => toScene(km).map((v) => v * unitsPerKm);

    // --- Far view: label and orbit line in the main scene.
    const object = new THREE.Group();
    object.name = STATION_NAME;
    const marker = new THREE.Group();
    const label = createLabel(STATION_NAME, 0xffffff);
    label.name = STATION_NAME + ' label';     // `show ISS label`; hidden at first, as no other body has a label
    label.visible = false;
    marker.add(label);
    marker.visible = false;
    object.add(marker);
    scene.add(object);

    const orbitGeometry = new THREE.BufferGeometry();
    orbitGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3 * (ORBIT_POINTS + 1)), 3));
    const orbit = new THREE.Line(orbitGeometry, new THREE.LineBasicMaterial({ color: 0x8a7a4a }));
    orbit.name = 'OrbitOf' + STATION_NAME;
    orbit.frustumCulled = false;
    orbit.visible = false;                    // until `show orbits`
    const orbitFrame = new THREE.Group();     // at Earth's center; hidden without data, whatever `show orbits` says
    orbitFrame.visible = false;
    orbitFrame.add(orbit);
    scene.add(orbitFrame);

    // --- Close view: its own scene, in meters, with the camera's distance taken out.
    const closeScene = new THREE.Scene();
    const closeCamera = new THREE.PerspectiveCamera();
    const model = new THREE.Group();
    model.matrixAutoUpdate = false;
    const sunlight = new THREE.DirectionalLight(0xffffff, 1);
    const earthlight = new THREE.HemisphereLight(0xc8dcff, 0x000000, 0);
    const moonlight = new THREE.DirectionalLight(0xffffff, 0);
    const moonWorld = new THREE.Vector3();
    const sunDirection = { value: new THREE.Vector3() }, sunColor = { value: new THREE.Color() };
    closeScene.add(model, sunlight, sunlight.target, earthlight, moonlight, moonlight.target);
    let modelState = 'none', root = null;     // none | loading | ready | failed

    const arrayMaterials = new Map(), cutoutDepth = new Map();
    function adaptMaterial(node) {
        if (!node.isMesh) return;
        let m = node.material;
        let wing = node.parent;
        while (wing && !/^WING_/.test(wing.name)) wing = wing.parent;
        const blanket = !!wing && m.name === 'Truss';
        if (blanket) {
            if (!arrayMaterials.has(m)) arrayMaterials.set(m, m.clone());
            m = node.material = arrayMaterials.get(m);
        }
        node.castShadow = node.receiveShadow = !m.transparent;
        m.shadowSide = THREE.DoubleSide;
        // r125's default depth material does not copy the cutout map or threshold.
        if (m.alphaTest > 0) {
            if (!cutoutDepth.has(m)) cutoutDepth.set(m, new THREE.MeshDepthMaterial({
                depthPacking: THREE.RGBADepthPacking, map: m.map, alphaMap: m.alphaMap, alphaTest: m.alphaTest,
            }));
            node.customDepthMaterial = cutoutDepth.get(m);
        }
        m.customProgramCacheKey = function () { return blanket ? 'iss-blanket' : 'iss'; };
        m.metalness = Math.min(m.metalness, METALNESS);
        [m.map, m.normalMap, m.metalnessMap, m.roughnessMap, m.aoMap, m.emissiveMap].forEach(function (t) { if (t) t.anisotropy = ANISOTROPY; });
        m.onBeforeCompile = function (shader) {
            // Ordinary depth is enough for the 200 m of this pass, and faster than the page's logarithmic one.
            shader.vertexShader = shader.vertexShader.replace('#include <logdepthbuf_vertex>', '');
            // three.js r125 divides 0 by 0 (black dots) where the texture is stretched to a line, as on the
            // radiators; later versions scale both directions together, as here.
            shader.fragmentShader = shader.fragmentShader.replace('#include <logdepthbuf_fragment>', '')
                .replace('#include <normalmap_pars_fragment>', NORMAL_MAP_CODE);
            if (blanket) {
                // The warm atlas texels identify the rear of the legacy cell blankets.
                // Use the geometric normal and the same exposed sunlight as the direct BRDF.
                shader.uniforms.issSunDirection = sunDirection;
                shader.uniforms.issSunColor = sunColor;
                shader.fragmentShader = 'uniform vec3 issSunDirection; uniform vec3 issSunColor;\n' +
                    shader.fragmentShader.replace('#include <lights_fragment_begin>',
                    `#include <lights_fragment_begin>
                    #if NUM_DIR_LIGHTS > 0
                        float rear = smoothstep(0.0, 0.1, diffuseColor.r - diffuseColor.b);
                        float incidence = max(0.0, -dot(geometryNormal, (viewMatrix * vec4(issSunDirection, 0.0)).xyz));
                        vec3 transmitted = rear * incidence * issSunColor
                            * vec3(0.13, 0.035, 0.009) * clamp(diffuseColor.r / 0.20, 0.0, 1.5);
                        #ifdef PHYSICALLY_CORRECT_LIGHTS
                            transmitted *= RECIPROCAL_PI;
                        #endif
                        totalEmissiveRadiance += transmitted;
                    #endif`);
            }
        };
    }

    // The parts in orbit at the date shown, at their places then (src/station-parts.mjs).
    const parts = {};                         // name: { node, home (its parent in the file), matrix (its place there) }
    const center = new THREE.Vector3();       // point of the model that is on the orbit
    const onZ1 = new THREE.Group();           // the P6 truss, while it stood on Z1 and turned with nothing
    let step = -1, assembled = null, size = SIZE_M;

    function findParts(root) {
        const keep = function (name, node) {
            node.updateMatrix();
            node.matrixAutoUpdate = false;
            parts[name] = { node: node, home: node.parent, matrix: node.matrix.clone() };
        };
        const found = [];
        root.traverse(function (node) { if (/^PART_/.test(node.name)) found.push(node); });
        found.forEach(function (node) { keep(node.name.slice(5), node); });
        Object.keys(COPIES).forEach(function (name) {
            const c = COPIES[name], node = parts[c.of].node.clone();
            node.name = 'PART_' + name;
            node.matrix.fromArray(placeMatrix(c.at)).multiply(parts[c.of].matrix);
            (c.wing ? root.getObjectByName(c.wing) : root).add(node);
            node.matrixAutoUpdate = false;
            parts[name] = { node: node, home: node.parent, matrix: node.matrix.clone() };
        });
        root.add(onZ1);
    }

    /** Bounding box of a mesh. three.js r125 leaves that of quantized positions in units of the stored integers. */
    function extent(geometry) {
        const u = geometry.userData;
        if (!u.extent) {
            const a = geometry.getAttribute('position'), v = new THREE.Vector3(), of = (a.data ? a.data.array : a.array).constructor;
            const scale = a.normalized ? 1 / ({ Int8Array: 127, Uint8Array: 255, Int16Array: 32767, Uint16Array: 65535 }[of.name] || 1) : 1;
            u.extent = new THREE.Box3();
            for (let i = 0; i < a.count; i++) u.extent.expandByPoint(v.set(a.getX(i), a.getY(i), a.getZ(i)).multiplyScalar(scale));
        }
        return u.extent;
    }

    function assemble(root) {
        const now = assembled.parts, moved = new THREE.Matrix4();
        Object.keys(parts).forEach(function (name) {
            const p = parts[name], place = now[name];
            p.node.visible = place !== undefined;
            if (!p.node.visible) return;
            const home = place && name === 'Truss_P6' ? onZ1 : p.home;
            if (p.node.parent !== home) home.add(p.node);
            p.node.matrix.copy(p.matrix);
            if (place) p.node.matrix.premultiply(moved.fromArray(placeMatrix(place)));
        });
        radiators.forEach(function (joint) { joint.node.rotation.z = 0; });
        joints.forEach(function (j) {
            j.alpha.rotation.z = 0;
            j.wings.forEach(function (w) { w.rotation.x = 0; w.visible = now[w.name] !== undefined; });
        });
        // Center and size. Since 2002 the origin is the middle of the truss, as in NASA's file.
        const box = new THREE.Box3(), one = new THREE.Box3();
        root.parent.matrix.identity();
        root.parent.updateMatrixWorld(true);
        root.traverse(function (node) {
            if (!node.isMesh) return;
            for (let n = node; n; n = n.parent) if (!n.visible) return;
            box.union(one.copy(extent(node.geometry)).applyMatrix4(node.matrixWorld));
        });
        if (assembled.truss) center.set(0, 0, 0); else box.getCenter(center);
        const far = new THREE.Vector3(Math.max(center.x - box.min.x, box.max.x - center.x), Math.max(center.y - box.min.y, box.max.y - center.y), Math.max(center.z - box.min.z, box.max.z - center.z));
        radius = 1.05 * far.length();
        size = Math.min(SIZE_M, 2 * Math.max(far.x, far.y, far.z));
        object.UserData.Radius = size / 2 / metersPerUnit;
    }

    // Joints that turn the solar arrays: nodes of the model named by scripts/build-station-model.mjs.
    const joints = [], radiators = [];
    function findJoint(node) {
        if (/^TRRJ_/.test(node.name)) radiators.push({ node, port: /^TRRJ_P_/.test(node.name) });
        const side = /^ALPHA_(PORT|STBD)$/.exec(node.name);
        if (side) joints.push({ alpha: node, side: side[1], wings: [] });
        if (side) node.traverse(function (c) { if (/^WING_/.test(c.name)) joints[joints.length - 1].wings.push(c); });
    }
    function turnArrays(sun) {
        const angles = arrayAngles(sun), old = assembled.parts.Truss_P6;
        joints.forEach(function (j) {
            const turning = assembled.turning[j.side];
            j.alpha.rotation.z = turning ? angles.alpha : 0;
            j.wings.forEach(function (w) {
                const still = old && /^WING_[24]B$/.test(w.name);
                // Without the truss joint, the wing turns about its mast only, as near to the Sun as that allows.
                const s = still ? old.axes.map(function (a) { return a[0] * sun[0] + a[1] * sun[1] + a[2] * sun[2]; }) : sun;
                w.rotation.x = turning && !still ? angles.beta[j.side] : wingAngle(s, j.side);
            });
        });
    }

    let radius = 0;                           // meters from the station's center to its farthest part, with a margin

    // The model is drawn larger in a picture of its own, only the part of the screen it covers, and
    // then shrunk onto the page's picture: many of its parts are thinner than a pixel.
    let picture = null;
    const pasteCamera = new THREE.Camera(), pasteScene = new THREE.Scene();
    const paste = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
        uniforms: { picture: { value: null }, place: { value: new THREE.Vector4() }, used: { value: new THREE.Vector2() } },
        vertexShader: 'uniform vec4 place; uniform vec2 used; varying vec2 at; void main() { at = uv * used; gl_Position = vec4( place.xy + uv * place.zw, 0.0, 1.0 ); }',
        fragmentShader: 'uniform sampler2D picture; varying vec2 at; void main() { gl_FragColor = texture2D( picture, at );\n#include <encodings_fragment>\n}',
        depthTest: false, depthWrite: false, transparent: true,
        blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor   // its colors come multiplied by their alpha
    }));
    paste.frustumCulled = false;
    pasteScene.add(paste);

    /** The part of the screen that the station can cover, in pixels from the top left, or null. */
    function screenPart(width, height) {
        const p = _part.copy(closeCamera.position).negate().applyQuaternion(_turn.copy(closeCamera.quaternion).invert());
        const depth = -p.z;
        if (depth < -radius) return null;
        if (depth < 1.2 * radius) return { x: 0, y: 0, w: width, h: height };
        const f = height * closeCamera.zoom / (2 * Math.tan(closeCamera.fov * Math.PI / 360)), r = f * radius / (depth - radius) + 1;
        const cx = width / 2 + f * p.x / depth, cy = height / 2 - f * p.y / depth;
        const x = Math.max(0, Math.floor(cx - r)), y = Math.max(0, Math.floor(cy - r));
        const w = Math.min(width, Math.ceil(cx + r)) - x, h = Math.min(height, Math.ceil(cy + r)) - y;
        return w > 0 && h > 0 ? { x, y, w, h } : null;
    }
    const _shift = new THREE.Matrix4(), _part = new THREE.Vector3(), _turn = new THREE.Quaternion(), _clear = new THREE.Color();

    function drawFine(renderer, target) {
        const width = renderer.domElement.width, height = renderer.domElement.height, part = screenPart(width, height);
        if (!part) return;
        const scale = Math.min(SUPERSAMPLING, Math.max(1, Math.sqrt(MAX_PIXELS / (part.w * part.h))));
        const w = Math.ceil(part.w * scale), h = Math.ceil(part.h * scale);
        // Sizes in steps, so that the picture is not made again in every frame of a flight.
        const W = Math.ceil(w / 512) * 512, H = Math.ceil(h / 512) * 512;
        if (!picture || W > picture.width || H > picture.height || 4 * W * H < picture.width * picture.height) {
            if (picture) picture.dispose();
            picture = new THREE.WebGLMultisampleRenderTarget(W, H, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, format: THREE.RGBAFormat, type: THREE.HalfFloatType, stencilBuffer: false });
        }
        picture.viewport.set(0, 0, w, h);
        closeCamera.setViewOffset(width, height, part.x, part.y, part.w, part.h);
        _clear.copy(renderer.getClearColor(_clear));
        const alpha = renderer.getClearAlpha(), autoClear = renderer.autoClear;
        renderer.setClearColor(0x000000, 0);
        renderer.autoClear = true;
        renderer.setRenderTarget(picture);
        renderer.render(closeScene, closeCamera);
        renderer.setRenderTarget(target);
        renderer.setClearColor(_clear, alpha);
        closeCamera.clearViewOffset();
        const u = paste.material.uniforms;
        u.picture.value = picture.texture;
        u.used.value.set(w / picture.width, h / picture.height);
        u.place.value.set(2 * part.x / width - 1, 1 - 2 * (part.y + part.h) / height, 2 * part.w / width, 2 * part.h / height);
        renderer.autoClear = false;
        renderer.render(pasteScene, pasteCamera);
        renderer.autoClear = autoClear;
    }

    function loadModel() {
        if (modelState !== 'none') return;
        modelState = 'loading';
        const loader = new GLTFLoader();
        loader.setMeshoptDecoder(MeshoptDecoder);
        loader.load(MODEL_URL, function (gltf) { gltf.scene.traverse(findJoint); findParts(gltf.scene); gltf.scene.traverse(adaptMaterial); model.add(gltf.scene); root = gltf.scene; step = -1; modelState = 'ready'; }, undefined, function (error) {
            console.warn('The 3D model of the ISS could not be loaded: ' + (error && error.message ? error.message : error));
            modelState = 'failed';
        });
    }

    // --- Orbital elements: downloaded when the simulation date can use them, at most every 2 hours.
    let elements = null, fetchedAt = 0, triedAt = -Infinity, pending = false, failed = false;

    function accept(text, at) {
        const parsed = parseElements(text);
        if (!parsed) return false;
        elements = parsed; fetchedAt = at; orbitMs = NaN;
        return true;
    }
    function remember(text) {
        try { window.localStorage.setItem(STORE_KEY, JSON.stringify({ text: text, fetchedAt: Date.now() })); } catch (e) { /* private mode: not kept */ }
    }
    let orbitMs = NaN, orbitOf = null;
    try {
        const kept = JSON.parse(window.localStorage.getItem(STORE_KEY) || 'null');
        if (kept && kept.fetchedAt <= Date.now()) accept(kept.text, kept.fetchedAt);
    } catch (e) { /* nothing kept */ }

    function wantElements(ms) {
        const now = Date.now();
        if (pending || Math.abs(ms - now) > (MAX_AGE_DAYS + 1) * DAY_MS) return;
        if ((elements && now - fetchedAt < ELEMENTS_REFRESH_MS) || now - triedAt < RETRY_MS) return;
        pending = true; triedAt = now;
        fetch(ELEMENTS_URL, { credentials: 'omit', referrerPolicy: 'origin' }).then(function (res) {
            if (!res.ok) throw new Error('HTTP ' + res.status);
            return res.text();
        }).then(function (text) {
            if (!accept(text, Date.now())) throw new Error('not the elements of the station');
            remember(text);
            failed = false;
        }).catch(function (error) {
            failed = true;
            console.warn('Orbital elements of the ISS not downloaded: ' + error.message);
        }).then(function () { pending = false; });
    }

    // --- Past orbits: one file, downloaded the first time the date needs it.
    let past = null, pastState = 'none', pastTried = -Infinity;      // none | loading | ready | failed
    function wantPast(ms) {
        if (pastState === 'loading' || pastState === 'ready' || !(ms >= FIRST_LAUNCH_MS && ms < Date.now()) || Date.now() - pastTried < RETRY_MS) return;
        pastState = 'loading'; pastTried = Date.now();
        fetch(HISTORY_URL).then(function (res) {
            if (!res.ok) throw new Error('HTTP ' + res.status);
            return res.arrayBuffer();
        }).then(function (buffer) {
            past = readHistory(buffer);
            if (!past) throw new Error('not the expected file');
            pastState = 'ready';
        }).catch(function (error) {
            pastState = 'failed';
            console.warn('Past orbits of the ISS not downloaded: ' + error.message);
        });
    }

    // --- Each frame.
    let state = null, used = null, timeMs = NaN;      // used: the elements that gave `state`
    const _earth = new THREE.Vector3(), _camera = new THREE.Vector3(), _sun = new THREE.Vector3();

    /** 'shown', 'loading', 'offline' (no elements could be had), 'before' (its launch) or 'date' (no orbit is known for it). */
    function status() {
        if (state) return 'shown';
        // Before the first frame, and until Earth is placed.
        if (!Number.isFinite(timeMs) || stationState(elements, timeMs)) return 'loading';
        if (timeMs < FIRST_LAUNCH_MS) return 'before';
        if (Math.abs(timeMs - Date.now()) > MAX_AGE_DAYS * DAY_MS) {
            if (timeMs > Date.now() || pastState === 'ready' && !past.at(timeMs)) return 'date';
            return pastState === 'failed' ? 'offline' : 'loading';
        }
        return failed && !pending ? 'offline' : elements ? 'date' : 'loading';
    }

    function drawOrbit(ms) {
        // One revolution around the instant shown; redrawn after 5 minutes or a jump.
        if (Math.abs(ms - orbitMs) < 300000 && used === orbitOf) return;
        orbitMs = ms; orbitOf = used;
        const period = 2 * Math.PI / used.satrec.no * 60000, a = orbitGeometry.getAttribute('position');
        for (let i = 0; i <= ORBIT_POINTS; i++) {
            const s = stationState(used, ms + (i / ORBIT_POINTS - 0.5) * period, PAST_SPAN_DAYS + 1);
            const p = s ? toUnits(s.r) : [0, 0, 0];
            a.setXYZ(i, p[0], p[1], p[2]);
        }
        a.needsUpdate = true;
    }

    /** Places the station at a simulation instant (UTC milliseconds); Earth must be placed already. */
    function update(ms) {
        timeMs = ms;
        wantElements(ms);
        const earth = scene.getObjectByName('Earth system');
        const ready = !!(earth && earth.parent && earth.parent.visible);
        state = ready && ms >= FIRST_LAUNCH_MS ? stationState(elements, ms) : null;
        used = elements;
        if (!stationState(elements, ms)) wantPast(ms);
        if (ready && !state) {
            used = past ? past.at(ms) : null;
            state = used ? stationState(used, ms, PAST_SPAN_DAYS) : null;
        }
        const now = assemblyStep(ms);
        if (now !== step && root) { step = now; assembled = stationAt(ms); assemble(root); }
        if (earth) _earth.copy(earth.position);
        if (!state) { marker.visible = false; orbitFrame.visible = false; object.position.copy(_earth); return; }
        const p = toUnits(state.r);
        object.position.set(_earth.x + p[0], _earth.y + p[1], _earth.z + p[2]);
        object.updateMatrixWorld(true);
        orbitFrame.position.copy(_earth);
        drawOrbit(ms);
    }

    /** Height on screen, in pixels, of something as large as the station at its distance. */
    function pixels(camera, height) {
        const d = _camera.length() * metersPerUnit;
        return size / d * height * camera.zoom / (2 * Math.tan(camera.fov * Math.PI / 360));
    }

    /** Unit vector to the Earth's north pole, along the scene's axes. */
    const pole = new THREE.Vector3();
    function earthPole() {
        const body = scene.getObjectByName('Earth');
        pole.set(0, 1, 0);
        return (body ? pole.transformDirection(body.matrixWorld) : pole).toArray();
    }

    /** Shows or hides the label and orbit line for the camera, before the main picture is drawn. */
    function prepare(camera, height) {
        _camera.copy(camera.position).sub(object.position);
        if (!state) return;
        const near = _camera.length() < NEAR_EARTH_UNITS;
        const tall = pixels(camera, height);
        const cameraKm = [0, 1, 2].map((i) => (camera.position.getComponent(i) - _earth.getComponent(i)) / unitsPerKm);
        hidden = earthHides(cameraKm, toScene(state.r), earthPole());
        orbitFrame.visible = near;
        marker.visible = near && !hidden && !(modelState === 'ready' && tall > LABEL_PIXELS);
        if (tall > LOAD_PIXELS && object.visible) loadModel();
        close = object.visible && !hidden && modelState === 'ready' && !!assembled && tall > DRAW_PIXELS;
    }
    let hidden = false, close = false;

    let shadowStep = -1;
    const shadowPose = new THREE.Matrix4(), shadowSun = new THREE.Vector3();

    /** Draws the 3D model over the picture of the scene (target: where that is, null for the screen) when the camera is close. */
    function render(renderer, camera, target) {
        if (!state || !close) return;
        const meters = _camera.length() * metersPerUnit;
        closeCamera.position.copy(_camera).multiplyScalar(metersPerUnit);
        closeCamera.quaternion.copy(camera.quaternion);
        closeCamera.fov = camera.fov; closeCamera.aspect = camera.aspect; closeCamera.zoom = camera.zoom;
        closeCamera.near = Math.max(0.5, meters - SIZE_M); closeCamera.far = meters + SIZE_M;
        closeCamera.updateProjectionMatrix();

        const x = stationAxes(state).map(toScene);      // forward, down, port
        model.matrix.set(x[0][0], x[1][0], x[2][0], 0, x[0][1], x[1][1], x[2][1], 0, x[0][2], x[1][2], x[2][2], 0, 0, 0, 0, 1).multiply(_shift.makeTranslation(-center.x, -center.y, -center.z));

        const p = object.position;                     // from the Sun, at the scene's origin
        const localSun = x.map(function (a) { return -(a[0] * p.x + a[1] * p.y + a[2] * p.z); });
        turnArrays(localSun);
        const gamma = radiatorAngle(localSun);
        const portGamma = parts.Bishop_Airlock.node.visible ? radiatorAngle(localSun, true) : gamma;
        radiators.forEach(function (joint) {
            const side = joint.port ? 'PORT' : 'STBD';
            joint.node.rotation.z = assembled.radiators[side] ? (joint.port ? portGamma : gamma) : 0;
        });

        // Sunlight, dimmed and reddened by Earth's air at the edge of its shadow; and daylight from Earth.
        const at = toScene(state.r), sun = _sun.copy(_earth).multiplyScalar(-1 / unitsPerKm).toArray();
        const light = EarthSunlight(at, sun);
        const strength = exposureUniform.value * unitsPerAu * unitsPerAu / object.position.lengthSq();
        sunlight.color.setRGB(light[0], light[1], light[2]);
        sunlight.intensity = strength;
        sunlight.position.copy(object.position).multiplyScalar(-1).normalize().multiplyScalar(1000);
        sunDirection.value.copy(sunlight.position).normalize();
        sunColor.value.copy(sunlight.color).multiplyScalar(strength);
        earthlight.position.fromArray(x[1]);
        earthlight.intensity = earthshine(at, sun) * strength;

        const moon = scene.getObjectByName('Moon');
        moonlight.intensity = 0;
        if (moon) {
            moon.getWorldPosition(moonWorld);
            const moonKm = moonWorld.sub(_earth).multiplyScalar(1 / unitsPerKm).toArray();
            moonlight.position.fromArray(moonKm).sub(_sun.fromArray(at)).normalize();
            moonlight.intensity = exposureUniform.value * stationMoonlight(at, moonKm, sun, MoonEclipseTransmission(), earthPole());
            earthlight.intensity += exposureUniform.value * FULL_MOON_LIGHT * MoonlightNow() * earthshine(at, moonKm);
        }

        const shadows = renderer.shadowMap, enabled = shadows.enabled, auto = shadows.autoUpdate;
        const pendingShadow = shadows.needsUpdate;
        const sunlit = sunlight.intensity > 0 && sunlight.color.r + sunlight.color.g + sunlight.color.b > 0;
        if (sunlit) {
            sunlight.castShadow = true;
            const shadow = sunlight.shadow, view = shadow.camera;
            if (shadowStep !== step ||
                !shadowPose.equals(model.matrix) || !shadowSun.equals(sunlight.position)) {
                shadow.mapSize.set(2048, 2048);
                view.left = view.bottom = -radius;
                view.right = view.top = radius;
                view.near = 1000 - radius;
                view.far = 1000 + radius;
                view.updateProjectionMatrix();
                shadow.normalBias = 2 * radius / shadow.mapSize.x;
                shadow.needsUpdate = true;
                shadowStep = step;
                shadowPose.copy(model.matrix);
                shadowSun.copy(sunlight.position);
            }
        }
        shadows.enabled = sunlight.castShadow;
        shadows.autoUpdate = false;
        shadows.needsUpdate = sunlit && sunlight.shadow.needsUpdate;
        try {
            if (renderer.capabilities.isWebGL2) drawFine(renderer, target);
            else drawClose(renderer);
        } finally {
            shadows.enabled = enabled;
            shadows.autoUpdate = auto;
            shadows.needsUpdate = pendingShadow;
        }
    }

    function drawClose(renderer) {
        const encoding = renderer.outputEncoding, autoClear = renderer.autoClear;
        renderer.outputEncoding = THREE.sRGBEncoding;
        renderer.autoClear = false;
        renderer.clearDepth();
        renderer.render(closeScene, closeCamera);
        renderer.outputEncoding = encoding;
        renderer.autoClear = autoClear;
    }

    /**
     * Where `goto ISS` puts the camera: 170 m away (less while the station was small), above and behind, on the side the Sun lights,
     * with Earth behind the station. Null while there is no position.
     */
    function closeView() {
        if (!state) return null;
        loadModel();
        const x = stationAxes(state).map(toScene).map((v) => new THREE.Vector3().fromArray(v));
        const side = x[2].dot(object.position) < 0 ? 1 : -1;   // the Sun is at the scene's origin
        const from = x[1].clone().multiplyScalar(-0.62).addScaledVector(x[2], 0.5 * side).addScaledVector(x[0], -0.6).normalize();
        return { position: object.position.clone().addScaledVector(from, VIEW_M * viewScale() / metersPerUnit), target: object.position.clone() };
    }

    /** Size of the station at the date, before its model is there to measure: 1 for the whole one. */
    function viewScale() { return modelState === 'ready' && assembled ? Math.max(0.15, Math.min(1, size / SIZE_M)) : stationScale(timeMs); }

    object.UserData = { Radius: SIZE_M / 2 / metersPerUnit, station: true, closeView: closeView, status: status };

    return {
        object, update, prepare, render, status,
        get state() { return state; },
        get elements() { return used || elements; },
        get modelState() { return modelState; },
        /** Sunlight at the station (0 to 1), for the panel. */
        sunlight() {
            if (!state) return null;
            return Math.max.apply(null, EarthSunlight(toScene(state.r), _sun.copy(_earth).multiplyScalar(-1 / unitsPerKm).toArray()));
        }
    };
}
