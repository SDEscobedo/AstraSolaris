// The International Space Station in the scene (issue #211, docs/station.md).
//
// Far away it is a dot, with its orbit line and a label if asked for. Up close it is NASA's 3D model at true size,
// downloaded the first time the camera is near. The scene's unit is 1,276 km and its near plane is
// 12.8 km from the camera, too coarse for a station of 99 m, so the model is drawn in a second pass
// over the finished picture, in meters from the camera.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { toScene } from './ephemeris.mjs';
import { AU_KM } from './eclipse.mjs';
import { EARTH_RADIUS_KM } from './atmosphere.mjs';
import { EarthSunlight } from './model_constructor.js';
import { ELEMENTS_URL, ELEMENTS_REFRESH_MS, MAX_AGE_DAYS, STATION_NAME, parseElements, stationState, stationAxes, arrayAngles, earthHides, earthshine } from './station-orbit.mjs';

const MODEL_URL = 'models/glTF/iss_igoal_nasa.glb';
const STORE_KEY = 'astra-iss-elements';
const RETRY_MS = 10 * 60000;            // after a failed download
const ORBIT_POINTS = 720;
const SIZE_M = 99;                      // across the truss, solar arrays included
const NEAR_EARTH_UNITS = 300;           // dot, label and orbit line are shown within 60 Earth radii
const LOAD_PIXELS = 3, DRAW_PIXELS = 10;   // apparent size at which the model is downloaded and drawn
const FILL_LIGHT = 0.05;                // display aid: keeps the outline visible in Earth's shadow
const METALNESS = 0.35;                  // display aid: bare metal shows only reflections, and there is nothing around to reflect
const DAY_MS = 86400000;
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

    // --- Far view: dot, label and orbit line in the main scene.
    const object = new THREE.Group();
    object.name = STATION_NAME;
    const marker = new THREE.Group();
    const dot = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3)),
        new THREE.PointsMaterial({ color: 0xffffff, size: 5, sizeAttenuation: false }));
    dot.frustumCulled = false;
    const label = createLabel(STATION_NAME, 0xffffff);
    label.name = STATION_NAME + ' label';     // `show ISS label`; hidden at first, as no other body has a label
    label.visible = false;
    marker.add(dot, label);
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
    closeScene.add(model, sunlight, sunlight.target, earthlight, new THREE.AmbientLight(0xffffff, FILL_LIGHT));
    let modelState = 'none';                  // none | loading | ready | failed

    function adaptMaterial(node) {
        if (!node.isMesh) return;
        const m = node.material;
        m.metalness = Math.min(m.metalness, METALNESS);
        m.onBeforeCompile = function (shader) {
            // Ordinary depth is enough for the 200 m of this pass, and faster than the page's logarithmic one.
            shader.vertexShader = shader.vertexShader.replace('#include <logdepthbuf_vertex>', '');
            // three.js r125 divides 0 by 0 (black dots) where the texture is stretched to a line, as on the
            // radiators; later versions scale both directions together, as here.
            shader.fragmentShader = shader.fragmentShader.replace('#include <logdepthbuf_fragment>', '')
                .replace('#include <normalmap_pars_fragment>', NORMAL_MAP_CODE);
        };
    }

    // Joints that turn the solar arrays: nodes of the model named by scripts/build-station-model.mjs.
    const joints = [];
    function findJoint(node) {
        const side = /^ALPHA_(PORT|STBD)$/.exec(node.name);
        if (side) joints.push({ alpha: node, side: side[1], wings: node.children.filter(function (c) { return /^WING_/.test(c.name); }) });
    }
    function turnArrays(sun) {
        const angles = arrayAngles(sun);
        joints.forEach(function (j) {
            j.alpha.rotation.z = angles.alpha;
            j.wings.forEach(function (w) { w.rotation.x = angles.beta[j.side]; });
        });
    }

    function loadModel() {
        if (modelState !== 'none') return;
        modelState = 'loading';
        const loader = new GLTFLoader();
        loader.setMeshoptDecoder(MeshoptDecoder);
        loader.load(MODEL_URL, function (gltf) { gltf.scene.traverse(adaptMaterial); gltf.scene.traverse(findJoint); model.add(gltf.scene); modelState = 'ready'; }, undefined, function (error) {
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
    let orbitMs = NaN;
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

    // --- Each frame.
    let state = null, timeMs = NaN;
    const _earth = new THREE.Vector3(), _camera = new THREE.Vector3(), _sun = new THREE.Vector3();

    /** 'shown', 'loading', 'offline' (no elements could be had) or 'date' (too far from their epoch). */
    function status() {
        if (state) return 'shown';
        // Before the first frame, and until Earth is placed.
        if (!Number.isFinite(timeMs) || stationState(elements, timeMs)) return 'loading';
        if (Math.abs(timeMs - Date.now()) > MAX_AGE_DAYS * DAY_MS) return 'date';
        return failed && !pending ? 'offline' : elements ? 'date' : 'loading';
    }

    function drawOrbit(ms) {
        // One revolution around the instant shown; redrawn after 5 minutes or a jump.
        if (Math.abs(ms - orbitMs) < 300000) return;
        orbitMs = ms;
        const period = 2 * Math.PI / elements.satrec.no * 60000, a = orbitGeometry.getAttribute('position');
        for (let i = 0; i <= ORBIT_POINTS; i++) {
            const s = stationState(elements, ms + (i / ORBIT_POINTS - 0.5) * period, MAX_AGE_DAYS + 1);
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
        state = ready ? stationState(elements, ms) : null;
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
        return SIZE_M / d * height * camera.zoom / (2 * Math.tan(camera.fov * Math.PI / 360));
    }

    /** Shows or hides the dot, label and orbit line for the camera, before the main picture is drawn. */
    function prepare(camera, height) {
        _camera.copy(camera.position).sub(object.position);
        if (!state) return;
        const near = _camera.length() < NEAR_EARTH_UNITS;
        const size = pixels(camera, height);
        const cameraKm = [0, 1, 2].map((i) => (camera.position.getComponent(i) - _earth.getComponent(i)) / unitsPerKm);
        hidden = earthHides(cameraKm, toScene(state.r), EARTH_RADIUS_KM);
        orbitFrame.visible = near;
        marker.visible = near && !hidden && !(modelState === 'ready' && size > DRAW_PIXELS);
        if (size > LOAD_PIXELS && object.visible) loadModel();
        close = object.visible && !hidden && modelState === 'ready' && size > DRAW_PIXELS;
    }
    let hidden = false, close = false;

    /** Draws the 3D model over the finished picture when the camera is close. */
    function render(renderer, camera) {
        if (!state || !close) return;
        const meters = _camera.length() * metersPerUnit;
        closeCamera.position.copy(_camera).multiplyScalar(metersPerUnit);
        closeCamera.quaternion.copy(camera.quaternion);
        closeCamera.fov = camera.fov; closeCamera.aspect = camera.aspect; closeCamera.zoom = camera.zoom;
        closeCamera.near = Math.max(0.5, meters - SIZE_M); closeCamera.far = meters + SIZE_M;
        closeCamera.updateProjectionMatrix();

        const x = stationAxes(state).map(toScene);      // forward, down, port
        model.matrix.set(x[0][0], x[1][0], x[2][0], 0, x[0][1], x[1][1], x[2][1], 0, x[0][2], x[1][2], x[2][2], 0, 0, 0, 0, 1);

        const p = object.position;                     // from the Sun, at the scene's origin
        turnArrays(x.map(function (a) { return -(a[0] * p.x + a[1] * p.y + a[2] * p.z); }));

        // Sunlight, dimmed and reddened by Earth's air at the edge of its shadow; and daylight from Earth.
        const at = toScene(state.r), sun = _sun.copy(_earth).multiplyScalar(-1 / unitsPerKm).toArray();
        const light = EarthSunlight(at, sun);
        sunlight.color.setRGB(light[0], light[1], light[2]);
        sunlight.position.copy(object.position).multiplyScalar(-1).normalize().multiplyScalar(1000);
        earthlight.position.fromArray(x[1]);
        earthlight.intensity = earthshine(at, sun);

        const encoding = renderer.outputEncoding, autoClear = renderer.autoClear;
        renderer.outputEncoding = THREE.sRGBEncoding;
        renderer.autoClear = false;
        renderer.clearDepth();
        renderer.render(closeScene, closeCamera);
        renderer.outputEncoding = encoding;
        renderer.autoClear = autoClear;
    }

    /**
     * Where `goto ISS` puts the camera: 170 m away, above and behind, on the side the Sun lights,
     * with Earth behind the station. Null while there is no position.
     */
    function closeView() {
        if (!state) return null;
        loadModel();
        const x = stationAxes(state).map(toScene).map((v) => new THREE.Vector3().fromArray(v));
        const side = x[2].dot(object.position) < 0 ? 1 : -1;   // the Sun is at the scene's origin
        const from = x[1].clone().multiplyScalar(-0.62).addScaledVector(x[2], 0.5 * side).addScaledVector(x[0], -0.6).normalize();
        return { position: object.position.clone().addScaledVector(from, 170 / metersPerUnit), target: object.position.clone() };
    }

    object.UserData = { Radius: SIZE_M / 2 / metersPerUnit, station: true, closeView: closeView, status: status };

    return {
        object, update, prepare, render, status,
        get state() { return state; },
        get elements() { return elements; },
        get modelState() { return modelState; },
        /** Sunlight at the station (0 to 1), for the panel. */
        sunlight() {
            if (!state) return null;
            return Math.max.apply(null, EarthSunlight(toScene(state.r), _sun.copy(_earth).multiplyScalar(-1 / unitsPerKm).toArray()));
        }
    };
}
