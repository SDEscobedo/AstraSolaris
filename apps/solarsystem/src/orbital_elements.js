// Gallery page Orbital Elements (issue #112): an interactive guide to how each classical orbital
// element is defined. Geometry in src/orbit-geometry.mjs, text in src/orbital-elements-text.mjs.
import * as THREE from 'three';
import CameraControls from 'camera-controls';
import { mountGalleryInfo } from './gallery-info.mjs';
import { positionAt, orbitPoints, nodeDirection, elementArc, trueFromMean, meanFromTrue } from './orbit-geometry.mjs';
import { ORBIT_ELEMENTS, ORBIT_TEXT } from './orbital-elements-text.mjs';

const RANGES = {
    a: { min: 1, max: 4, step: 0.01, value: 2.5 },
    e: { min: 0, max: 0.9, step: 0.01, value: 0.5 },
    i: { min: 0, max: 180, step: 0.5, value: 35 },
    Omega: { min: 0, max: 360, step: 0.5, value: 60 },
    omega: { min: 0, max: 360, step: 0.5, value: 50 },
    nu: { min: 0, max: 360, step: 0.5, value: 40 },
};
const SYMBOL = { a: 'a', e: 'e', i: 'i', Omega: 'Ω', omega: 'ω', nu: 'ν' };
const COLOR = { a: 0xffd166, e: 0xffd166, i: 0x06d6a0, Omega: 0xef476f, omega: 0x4cc9f0, nu: 0xf78c6b };

const el = {};
ORBIT_ELEMENTS.forEach(function (k) { el[k] = RANGES[k].value; });
let lang = 'en';
let active = 'Omega';
let animate = false;
let camera, scene, renderer, cameraControls;
const clock = new THREE.Clock();
const parts = {};
const labels = {};

/** Reference frame (x to the reference direction, z up from the plane) to three.js (y up). */
function V(p){ return new THREE.Vector3(p[0], p[2], -p[1]); }
function line(points, color, opacity){
    const geometry = new THREE.BufferGeometry().setFromPoints(points.map(V));
    return new THREE.Line(geometry, new THREE.LineBasicMaterial({ color: color, transparent: opacity < 1, opacity: opacity }));
}
function setLine(object, points){ object.geometry.setFromPoints(points.map(V)); object.geometry.computeBoundingSphere(); }
function marker(color, size){
    return new THREE.Mesh(new THREE.SphereBufferGeometry(size, 16, 16), new THREE.MeshBasicMaterial({ color: color }));
}
function T(key){ return ORBIT_TEXT[lang][key]; }

class App {
    init() {
        scene = new THREE.Scene();
        scene.background = new THREE.Color(0x16161a);
        camera = new THREE.PerspectiveCamera(35, window.innerWidth / window.innerHeight, 0.1, 200);
        camera.position.set(9, 7, 11);

        // Reference plane (z = 0) with the reference direction and the normal.
        const plane = new THREE.Mesh(new THREE.CircleBufferGeometry(5, 96),
            new THREE.MeshBasicMaterial({ color: 0x8899aa, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false }));
        plane.rotation.x = -Math.PI / 2;
        scene.add(plane);
        scene.add(new THREE.PolarGridHelper(5, 12, 4, 96, 0x445566, 0x2c3540));
        scene.add(new THREE.ArrowHelper(V([1, 0, 0]), V([0, 0, 0]), 5.4, 0xffff66, 0.25, 0.12));
        scene.add(new THREE.ArrowHelper(V([0, 0, 1]), V([0, 0, 0]), 2, 0x778899, 0.2, 0.1));
        // Central body at the focus.
        scene.add(marker(0xffcc66, 0.12));

        parts.orbit = line([[0, 0, 0], [1, 0, 0]], 0x1ab1cd, 1);
        parts.orbitPlane = new THREE.Mesh(new THREE.BufferGeometry(),
            new THREE.MeshBasicMaterial({ color: 0x1ab1cd, transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false }));
        parts.nodes = line([[0, 0, 0], [1, 0, 0]], 0xbb88ff, 0.9);
        parts.periapsisLine = line([[0, 0, 0], [1, 0, 0]], 0x88aaff, 0.9);
        parts.radius = line([[0, 0, 0], [1, 0, 0]], 0xff6666, 1);
        parts.highlight = line([[0, 0, 0], [1, 0, 0]], 0xffffff, 1);
        parts.highlight2 = line([[0, 0, 0], [1, 0, 0]], 0xffffff, 1);
        parts.body = marker(0xffffff, 0.09);
        parts.ascending = marker(0xbb88ff, 0.06);
        parts.descending = marker(0xbb88ff, 0.05);
        parts.periapsis = marker(0x88aaff, 0.06);
        parts.apoapsis = marker(0x88aaff, 0.04);
        parts.center = marker(0xffd166, 0.04);
        ['orbit', 'orbitPlane', 'nodes', 'periapsisLine', 'radius', 'highlight', 'highlight2', 'body', 'ascending', 'descending', 'periapsis', 'apoapsis', 'center']
            .forEach(function (k) { scene.add(parts[k]); });

        renderer = new THREE.WebGLRenderer({ antialias: true });
        renderer.setPixelRatio(window.devicePixelRatio);
        renderer.setSize(window.innerWidth, window.innerHeight);
        document.body.appendChild(renderer.domElement);
        CameraControls.install({ THREE: THREE });
        cameraControls = new CameraControls(camera, renderer.domElement);
        cameraControls.dampingFactor = 0.05;
        cameraControls.draggingDampingFactor = 0.25;

        CreateLabels();
        CreateControls();
        mountGalleryInfo('orbital_elements', function (l) { lang = l; RenderText(); });
        Update();
        window.addEventListener('resize', onWindowResize, false);
        loop();
    }
}
export { App };

function Update(){
    const n = 180;
    const points = orbitPoints(el, n);
    setLine(parts.orbit, points);
    // Orbit plane: a fan from the focus, which lies inside the ellipse.
    const positions = [];
    for (let k = 0; k < n; k++){
        [[0, 0, 0], points[k], points[k + 1]].forEach(function (p) { const v = V(p); positions.push(v.x, v.y, v.z); });
    }
    parts.orbitPlane.geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    parts.orbitPlane.geometry.computeBoundingSphere();

    const inPlane = el.i < 1e-9 || el.i > 180 - 1e-9;
    const circular = el.e < 1e-9;
    const node = nodeDirection(el);
    const reach = el.a * (1 + el.e) + 0.6;
    setLine(parts.nodes, [[-node[0] * reach, -node[1] * reach, 0], [node[0] * reach, node[1] * reach, 0]]);
    parts.nodes.visible = !inPlane;
    parts.ascending.position.copy(V(positionAt(el, -el.omega)));
    parts.descending.position.copy(V(positionAt(el, 180 - el.omega)));
    parts.ascending.visible = parts.descending.visible = !inPlane;
    const peri = positionAt(el, 0), apo = positionAt(el, 180);
    parts.periapsis.position.copy(V(peri));
    parts.apoapsis.position.copy(V(apo));
    setLine(parts.periapsisLine, [[0, 0, 0], peri]);
    parts.periapsis.visible = parts.apoapsis.visible = parts.periapsisLine.visible = !circular;
    const body = positionAt(el);
    parts.body.position.copy(V(body));
    setLine(parts.radius, [[0, 0, 0], body]);

    // What the active element measures.
    const center = [(peri[0] + apo[0]) / 2, (peri[1] + apo[1]) / 2, (peri[2] + apo[2]) / 2];
    parts.center.position.copy(V(center));
    parts.center.visible = active === 'a' || active === 'e';
    parts.highlight2.visible = false;
    let arc = elementArc(el, active, Math.min(1.4, el.a * (1 - el.e) * 0.8 + 0.4), 64);
    if (active === 'a') arc = [center, peri];
    if (active === 'e') arc = [center, [0, 0, 0]];
    if (active === 'Omega' || active === 'i'){
        // Also the start of the angle: the reference direction (Ω) or the reference plane (i).
        const start = active === 'Omega' ? [1.6, 0, 0] : [-node[1] * 1.6, node[0] * 1.6, 0];
        setLine(parts.highlight2, [[0, 0, 0], start]);
        parts.highlight2.material.color.setHex(COLOR[active]);
        parts.highlight2.visible = true;
    }
    setLine(parts.highlight, arc);
    parts.highlight.material.color.setHex(COLOR[active]);
    parts.highlight.visible = !(inPlane && (active === 'Omega' || active === 'i' || active === 'omega')) && !(circular && (active === 'omega' || active === 'nu' || active === 'e'));
    RenderReadouts();
}

function CreateLabels(){
    ['referenceDirection', 'ascendingNode', 'descendingNode', 'periapsis', 'apoapsis', 'body', 'center', 'referencePlane'].forEach(function (k) {
        const div = document.createElement('div');
        div.className = 'orbit-label';
        div.setAttribute('style', 'position:absolute;color:#ddd;font:12px sans-serif;pointer-events:none;white-space:nowrap;text-shadow:0 0 3px #000;transform:translate(6px,-50%)');
        document.body.appendChild(div);
        labels[k] = div;
    });
}

const LABEL_AT = {
    referenceDirection: function () { return { p: [5.4, 0, 0], show: true }; },
    referencePlane: function () { return { p: [-3.4, -3.4, 0], show: true }; },
    ascendingNode: function () { return { object: parts.ascending }; },
    descendingNode: function () { return { object: parts.descending }; },
    periapsis: function () { return { object: parts.periapsis }; },
    apoapsis: function () { return { object: parts.apoapsis }; },
    body: function () { return { object: parts.body }; },
    center: function () { return { object: parts.center }; },
};
const _v = new THREE.Vector3();
function PlaceLabels(){
    Object.keys(labels).forEach(function (k) {
        const at = LABEL_AT[k]();
        const show = at.object ? at.object.visible : at.show;
        if (at.object) _v.copy(at.object.position); else _v.copy(V(at.p));
        _v.project(camera);
        const visible = show && _v.z < 1;
        labels[k].style.display = visible ? 'block' : 'none';
        if (visible){
            labels[k].style.left = ((_v.x + 1) / 2 * window.innerWidth) + 'px';
            labels[k].style.top = ((1 - _v.y) / 2 * window.innerHeight) + 'px';
        }
    });
}

function CreateControls(){
    const panel = document.createElement('div');
    panel.id = 'orbit_controls';
    panel.setAttribute('style', 'position:absolute;right:10px;top:10px;width:300px;max-height:calc(100% - 20px);overflow:auto;background:rgba(0,0,0,.6);color:#eee;font:13px/1.35 sans-serif;padding:8px 12px;border-radius:6px;box-sizing:border-box');
    let html = '<h2 id="orbit_heading" style="font-size:14px;margin:0 0 6px"></h2>';
    ORBIT_ELEMENTS.forEach(function (k) {
        const r = RANGES[k];
        const color = '#' + COLOR[k].toString(16).padStart(6, '0');
        html += '<div class="orbit-row" data-el="' + k + '" style="margin:6px 0;padding:4px 6px;border-left:3px solid ' + color + '">'
            + '<label for="orbit_' + k + '" style="display:flex;justify-content:space-between;gap:6px"><span><b translate="no">' + SYMBOL[k] + '</b> <span class="orbit-name"></span></span><output id="orbit_' + k + '_value" translate="no"></output></label>'
            + '<input id="orbit_' + k + '" type="range" min="' + r.min + '" max="' + r.max + '" step="' + r.step + '" value="' + r.value + '" style="width:100%">'
            + '</div>';
    });
    html += '<label style="display:block;margin:6px 0"><input id="orbit_animate" type="checkbox"> <span id="orbit_animate_label"></span></label>'
        + '<p id="orbit_definition" style="margin:6px 0 0"></p><p id="orbit_note" style="margin:6px 0 0;color:#ffd166"></p>';
    panel.innerHTML = html;
    document.body.appendChild(panel);
    ORBIT_ELEMENTS.forEach(function (k) {
        const input = document.getElementById('orbit_' + k);
        const choose = function () { active = k; Update(); RenderText(); };
        input.addEventListener('input', function () { el[k] = Number(input.value); if (k === 'nu') animate = SetAnimate(false); choose(); });
        input.addEventListener('focus', choose);
        input.parentNode.addEventListener('click', choose);
    });
    document.getElementById('orbit_animate').addEventListener('change', function (event) {
        animate = SetAnimate(event.target.checked);
        if (animate){ active = 'nu'; RenderText(); }
    });
}

function SetAnimate(on){
    const box = document.getElementById('orbit_animate');
    if (box) box.checked = on;
    return on;
}

function RenderReadouts(){
    ORBIT_ELEMENTS.forEach(function (k) {
        const out = document.getElementById('orbit_' + k + '_value');
        if (!out) return;
        const value = k === 'a' ? el[k].toFixed(2) + ' ' + T('units') : k === 'e' ? el[k].toFixed(2) : el[k].toFixed(1) + T('deg');
        out.textContent = lang === 'es' ? value.replace('.', ',') : value;
        const input = document.getElementById('orbit_' + k);
        if (k === 'nu' && animate) input.value = String(el.nu);
    });
}

function RenderText(){
    document.getElementById('orbit_heading').textContent = T('controls');
    document.getElementById('orbit_animate_label').textContent = T('animate');
    Array.prototype.forEach.call(document.querySelectorAll('.orbit-row'), function (row) {
        const k = row.getAttribute('data-el');
        row.querySelector('.orbit-name').textContent = T('name_' + k);
        row.style.background = k === active ? 'rgba(255,255,255,.12)' : 'transparent';
    });
    document.getElementById('orbit_definition').innerHTML = '<b>' + SYMBOL[active] + ' · ' + T('name_' + active) + '.</b> ' + T('def_' + active);
    const notes = [];
    if (el.i < 1e-9 || el.i > 180 - 1e-9) notes.push(T('noNode'));
    if (el.e < 1e-9) notes.push(T('noPeriapsis'));
    document.getElementById('orbit_note').textContent = notes.join(' ');
    Object.keys(labels).forEach(function (k) { labels[k].textContent = T(k); });
    RenderReadouts();
}

function loop(){
    requestAnimationFrame(loop);
    const delta = clock.getDelta();
    if (animate){
        // Mean anomaly grows uniformly (one orbit in 20 s); the true anomaly follows Kepler's equation.
        const M = meanFromTrue(el.nu, el.e) + delta * 18;
        el.nu = trueFromMean(M, el.e);
        Update();
    }
    cameraControls.update(delta);
    renderer.render(scene, camera);
    PlaceLabels();
}

function onWindowResize(){
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
}
