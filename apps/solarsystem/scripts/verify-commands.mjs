#!/usr/bin/env node
// Check the terminal and the on-screen controls (issue #27).
//
//   node scripts/verify-commands.mjs   (part of pnpm test)
//
//   1. The Solar System page opens no WebSocket and no localhost connection, and the terminal
//      is not tucked inside either skin's own elements.
//   2. Every terminal command still answers as before (list: COMMANDS in src/commands.mjs).
//   3. A terminal command and the equivalent on-screen control leave the same scene state
//      (selected body, camera position and target, zoom, simulation time, interface mode),
//      for the travel buttons, the Normal/Scientific switch and the date controls.
//   4. Typing a line into the terminal session runs it the same way, and switching skins keeps
//      the scene state.
//
// The scene is real three.js objects; camera controls and the clock are small stand-ins that apply
// each call at once, so both routes can be compared exactly. No browser or network is used.

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { createController, COMMANDS, TRAVEL_BUTTONS, ORBIT_BODIES } from '../src/commands.mjs';
import { createTerminalSession, BANNER, PROMPT } from '../src/terminal.mjs';
import { parseUtc } from '../src/utc.mjs';
import { normalizeMode } from '../src/mode.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

// A real network call from the terminal must fail the test.
globalThis.WebSocket = class { constructor() { throw new Error('terminal opened a WebSocket'); } };

const BODIES = { Sun: [0, 0, 0, 696], Mercury: [900, 0, 100, 2], Venus: [1500, 0, -300, 5], Earth: [2300, 0, 400, 5],
    Moon: [2330, 10, 400, 1.4], Mars: [3500, 0, 800, 3], Jupiter: [12000, 0, -900, 55], Saturn: [21000, 0, 1500, 47],
    Uranus: [40000, 0, -2000, 20], Neptune: [60000, 0, 3000, 19] };

/** A model of the page: scene, camera, camera controls, clock, mode and the buttons. */
function createHarness(initialMode = 'normal', positionStatus = undefined) {
    const scene = new THREE.Scene();
    for (const [name, [x, y, z, r]] of Object.entries(BODIES)) {
        const o = new THREE.Object3D();
        o.name = name; o.position.set(x, y, z); o.UserData = { Radius: r };
        scene.add(o);
    }
    for (const b of ORBIT_BODIES) { const o = new THREE.Object3D(); o.name = 'OrbitOf' + b; scene.add(o); }
    for (const n of ['LensFlare', 'crown']) { const o = new THREE.Object3D(); o.name = n; scene.add(o); }
    scene.updateMatrixWorld(true);

    const camera = new THREE.PerspectiveCamera(60, 1, 0.01, 1e7);
    camera.position.set(0, 100, 300);
    const target = new THREE.Vector3();
    const cameraControls = {
        calls: [],
        setTarget(x, y, z) { target.set(x, y, z); this.calls.push('setTarget'); },
        getTarget(v) { return v.copy(target); },
        getPosition(v) { return v.copy(camera.position); },
        dolly(d) { camera.position.addScaledVector(target.clone().sub(camera.position).normalize(), d); this.calls.push('dolly'); },
        zoom(z) { camera.zoom += z; this.calls.push('zoom'); },
        rotate(az) {
            const off = camera.position.clone().sub(target);
            off.applyAxisAngle(new THREE.Vector3(0, 1, 0), -az);
            camera.position.copy(target).add(off); this.calls.push('rotate');
        },
        setLookAt(px, py, pz, tx, ty, tz) { camera.position.set(px, py, pz); target.set(tx, ty, tz); this.calls.push('setLookAt'); },
        zoomTo(z) { camera.zoom = z; this.calls.push('zoomTo'); }
    };

    let followed = null, mode = initialMode, simMs = Date.UTC(2026, 11, 10, 0, 0, 0);
    const hooksCalled = [], copied = [];
    const controller = createController({
        scene, camera, cameraControls, escala: 5, positionStatus,
        pageHref: () => 'https://example.org/app/solarsystem.html?mode=normal',
        copyText: (t) => { copied.push(t); return Promise.resolve(); },
        follow: (o) => { followed = o; },
        followed: () => followed,
        mode: { get: () => mode, set: (n) => { const m = normalizeMode(n); if (m) mode = m; return m; } },
        clock: { now: () => simMs, set: (ms) => { simMs = ms; }, parse: parseUtc,
            describe: (ms) => new Date(ms).toISOString() },
        hooks: Object.fromEntries(['postProcessing', 'solarFilter', 'venusAtmosphere', 'referenceSphere', 'splineEditor']
            .map((h) => [h, (...a) => hooksCalled.push([h, ...a])]))
    });

    // On-screen controls: elements that record click handlers.
    const elements = {};
    const element = (id) => (elements[id] ||= { id, value: '', handlers: [],
        addEventListener(type, fn) { if (type === 'click') this.handlers.push(fn); },
        click() { this.handlers.forEach((fn) => fn()); } });
    const ids = [...TRAVEL_BUTTONS.map((p) => p[0]), 'mode_normal', 'mode_scientific', 'sim_date', 'sim_set', 'sim_now', 'sim_copy_link'];
    ids.forEach(element);
    controller.bindControls({ getElementById: (id) => elements[id] || null });

    return { scene, camera, cameraControls, controller, click: (id) => elements[id].click(), field: (id) => elements[id],
        hooksCalled, copied, state: () => controller.sceneState(), run: (cmd) => controller.execute(cmd) };
}

const checks = [];
const check = (name, fn) => checks.push([name, fn]);

check('the page and its code open no WebSocket or localhost connection', async () => {
    const page = await readFile(join(ROOT, 'app/solarsystem.html'), 'utf8');
    for (const file of ['app/solarsystem.html', 'src/astra.js', 'src/commands.mjs', 'src/terminal.mjs']) {
        const text = file === 'app/solarsystem.html' ? page : await readFile(join(ROOT, file), 'utf8');
        assert.doesNotMatch(text, /new\s+WebSocket|ws:\/\/|wss:\/\/|localhost/i, file);
    }
});

check('the terminal is outside the Normal-only and Scientific-only parts of the page', async () => {
    const page = await readFile(join(ROOT, 'app/solarsystem.html'), 'utf8');
    const tag = page.match(/<div id="disp"[^>]*>/)[0];
    assert.doesNotMatch(tag, /sci-only|normal-only/);
    assert.doesNotMatch(page, /data-mode[^{]*#disp|data-mode[^{]*\.display/);
    // Its container is a direct child of <body>: the text before it has closed every skin block.
    const before = page.slice(page.indexOf('<body>'), page.indexOf('<div id="disp"'));
    assert.equal((before.match(/<div\b/g) || []).length, (before.match(/<\/div>/g) || []).length);
});

check('every listed command is recognized', () => {
    const h = createHarness();
    for (const c of COMMANDS) {
        const cmd = c.replace('<object>', 'Mars').replace('YYYY-MM-DD[THH:MM[:SS]]', '2030-06-01');
        assert.doesNotMatch(h.run(cmd), /Unknown command/, c);
    }
});

check('every existing command answers as before', () => {
    const h = createHarness();
    const expected = [
        ['mode', '\r\n Mode: normal'],
        ['mode scientific', '\r\n Mode: scientific'],
        ['mode normal', '\r\n Mode: normal'],
        ['mode expert', '\r\n Unknown mode. Use: mode normal, or mode scientific'],
        ['date 2030-06-01T12:00', '\r\n 2030-06-01T12:00:00.000Z'],
        ['date nonsense', '\r\n Invalid date. Use: date YYYY-MM-DD[THH:MM[:SS]] (UTC), or date now'],
        ['goto Mars', '\r\n Traveling to Mars'],
        ['goto Nowhere', '\r\n Object not found.'],
        ['jump to Venus', '\r\n Jumping to Venus'],
        ['jump to Nowhere', '\r\n Object not found.'],
        ['target Jupiter', '\r\n Target set to Jupiter'],
        ['target Nowhere', '\r\n Target not found.'],
        ['approach', '\r\n Apporaching target.'],
        ['away', '\r\n Away from target.'],
        ['zoom', '\r\n zoom in.'],
        ['-zoom', '\r\n zoom out.'],
        ['around', '\r\n Camera rotation around target enabled.'],
        ['-around', '\r\n Camera rotation around target enabled.'],
        ['post processor on', '\r\n post processor on'],
        ['post processor off', '\r\n post processor off'],
        ['filters', '\r\n (1) solar filter'],
        ['solar filter on', '\r\n solar filter applied. STEREO Heliographic data.'],
        ['solar filter off', '\r\n solar filter removed.'],
        ['create spline', '\r\n spline editor opened'],
        ['close spline editor', '\r\n spline editor opened'],
        ['create reference sphere', '\r\n reference sphere created'],
        ['hide venus atmosphere', '\r\n Venus atmosphere hidden'],
        ['show venus atmosphere', '\r\n Venus atmosphere shown'],
        ['hide lens flares', '\r\n Lens flares off'],
        ['show lens flares', '\r\n Lens flares on'],
        ['hide orbits', '\r\n orbits hidden'],
        ['show orbits', '\r\n orbits shown'],
        ['hide Moon', '\r\nMoon hiden'],
        ['show Moon', '\r\nMoon shown'],
        ['hide Nowhere', '\r\n Object not found.'],
        ['show Nowhere', '\r\n Object not found.'],
        ['load xyz', '\r\n not implemented fucntion'],
        ['clear', ''],
        ['fly me home', '\r\n Unknown command <<fly me home>>'],
    ];
    for (const [cmd, out] of expected) assert.equal(h.run(cmd), out, cmd);
    // 'date now' answers with the current time, whatever it is.
    assert.match(h.run('date now'), /^\r\n \d{4}-\d{2}-\d{2}T/);
    // Each listed command family above was exercised; `date` and `mode` with no argument too.
    assert.match(h.run('date'), /^\r\n \d{4}/);
});

check("'link' and the copy control give the same scene link", () => {
    const h = createHarness('scientific');
    h.run('date 2031-03-04T05:06:07');
    h.run('goto Mars');
    const typed = h.run('link').trim();
    assert.equal(typed, 'https://example.org/app/solarsystem.html?mode=scientific&date=2031-03-04T05%3A06%3A07Z&body=Mars');
    h.click('sim_copy_link');
    assert.deepEqual(h.copied, [typed]);
});

check('commands have their effect on the scene', () => {
    const h = createHarness();
    h.run('hide orbits');
    assert.ok(ORBIT_BODIES.every((b) => h.scene.getObjectByName('OrbitOf' + b).visible === false));
    h.run('show orbits');
    assert.ok(ORBIT_BODIES.every((b) => h.scene.getObjectByName('OrbitOf' + b).visible === true));
    h.run('hide Moon'); assert.equal(h.scene.getObjectByName('Moon').visible, false);
    h.run('show Moon'); assert.equal(h.scene.getObjectByName('Moon').visible, true);
    h.run('hide lens flares'); assert.equal(h.scene.getObjectByName('LensFlare').visible, false);
    h.run('show lens flares'); assert.equal(h.scene.getObjectByName('LensFlare').visible, true);
    h.run('post processor on'); h.run('solar filter off'); h.run('create spline');
    assert.deepEqual(h.hooksCalled, [['postProcessing', true], ['solarFilter', false], ['splineEditor', true]]);
    h.run('create reference sphere');
    assert.equal(h.hooksCalled.at(-1)[0], 'referenceSphere');
});

for (const [buttonId, body] of TRAVEL_BUTTONS) {
    check(`'goto ${body}' and the ${buttonId} button give the same scene state`, () => {
        const viaTerminal = createHarness(), viaButton = createHarness();
        viaTerminal.run(`goto ${body}`);
        viaButton.click(buttonId);
        const s = viaTerminal.state();
        assert.equal(s.selected, body);
        assert.deepEqual(viaButton.state(), s);
        assert.notDeepEqual(s.camera, createHarness().state().camera, 'the camera moved');
    });
}

check("'jump to' and 'goto' select the same body and end at the same place", () => {
    const a = createHarness(), b = createHarness();
    a.run('jump to Saturn'); b.run('goto Saturn');
    assert.deepEqual(a.state(), b.state());
});

check("'target' selects the body the button selects, without moving closer", () => {
    const h = createHarness();
    h.run('target Earth');
    const s = h.state();
    assert.equal(s.selected, 'Earth');
    assert.deepEqual(s.camera, createHarness().state().camera);
    const earth = h.scene.getObjectByName('Earth').position.toArray();
    assert.deepEqual(s.target, earth);
});

check("'mode' and the Normal/Scientific buttons give the same scene state", () => {
    for (const mode of ['scientific', 'normal']) {
        const viaTerminal = createHarness(mode === 'normal' ? 'scientific' : 'normal');
        const viaButton = createHarness(mode === 'normal' ? 'scientific' : 'normal');
        viaTerminal.run(`mode ${mode}`);
        viaButton.click(`mode_${mode}`);
        assert.equal(viaTerminal.state().mode, mode);
        assert.deepEqual(viaButton.state(), viaTerminal.state());
    }
});

check("'date' and the date controls give the same simulation time", () => {
    const viaTerminal = createHarness(), viaButton = createHarness();
    viaTerminal.run('date 2030-06-01T12:00');
    viaButton.field('sim_date').value = '2030-06-01T12:00';
    viaButton.click('sim_set');
    assert.equal(viaTerminal.state().simMs, Date.UTC(2030, 5, 1, 12));
    assert.deepEqual(viaButton.state(), viaTerminal.state());

    // An invalid entry changes nothing, in both.
    const before = viaTerminal.state().simMs;
    viaTerminal.run('date 2030-13-99x');
    viaButton.field('sim_date').value = 'garbage';
    viaButton.click('sim_set');
    assert.equal(viaTerminal.state().simMs, before);
    assert.equal(viaButton.state().simMs, before);

    // 'date now' and the Now button (time pinned so both read the same instant).
    const realNow = Date.now; Date.now = () => Date.UTC(2031, 0, 2, 3, 4, 5);
    try {
        viaTerminal.run('date now'); viaButton.click('sim_now');
    } finally { Date.now = realNow; }
    assert.equal(viaTerminal.state().simMs, Date.UTC(2031, 0, 2, 3, 4, 5));
    assert.deepEqual(viaButton.state(), viaTerminal.state());
    assert.equal(viaButton.field('sim_date').value, '2031-01-02T03:04');
});

check('typing into the terminal session runs the command on the shared scene state', () => {
    const typed = createHarness(), viaButton = createHarness();
    const out = [];
    const session = createTerminalSession({ write: (t) => out.push(t) }, (c) => typed.run(c));
    session.start();
    assert.equal(out.join(''), BANNER);
    for (const ch of 'goto Marz') session.key(ch, ch.charCodeAt(0));
    session.key('\x7f', 8);                  // backspace
    session.key('s', 115);
    assert.equal(session.line, 'goto Mars');
    session.key('\r', 13);                   // Enter
    viaButton.click('Marte');
    assert.deepEqual(typed.state(), viaButton.state());
    assert.equal(typed.state().selected, 'Mars');
    assert.equal(session.line, '');
    assert.deepEqual(session.entries, ['goto Mars']);
    assert.match(out.join(''), /Traveling to Mars\r\n\*> $/);
    // Enter on an empty line prints nothing; pasted text joins the line.
    const n = out.length; session.key('\r', 13); assert.equal(out.length, n);
    session.paste('mode scientific'); session.key('\r', 13);
    assert.equal(typed.state().mode, 'scientific');
    assert.ok(out.join('').endsWith('Mode: scientific' + PROMPT));
});

check('switching skins keeps the selected body, camera and simulation time', () => {
    const h = createHarness();
    h.run('goto Jupiter'); h.run('date 2028-02-29T06:30');
    const before = h.state();
    for (const route of [() => h.run('mode scientific'), () => h.click('mode_normal'), () => h.run('mode scientific')]) {
        route();
        const { mode, ...rest } = h.state();
        const { mode: _m, ...was } = before;
        assert.deepEqual(rest, was);
    }
    assert.equal(h.state().mode, 'scientific');
    // The terminal keeps working in the other skin and still moves the same scene.
    h.run('goto Neptune');
    assert.equal(h.state().selected, 'Neptune');
});

check("'view' labels the phase with the data status of both positions", () => {
    const statuses = {
        Venus: { status: 'tabulated', notes: [] }, Earth: { status: 'tabulated', notes: [] },
        Moon: { status: 'approximate', notes: ['Moon: outside data coverage, two-body extrapolation'] },
        Mars: { status: 'unknown', notes: ['Mars: no ephemeris data'] },
    };
    const h = createHarness('normal', (name) => statuses[name] || { status: 'unknown', notes: [] });
    assert.match(h.run('view Venus from Earth'), /% of the disk lit, from JPL Horizons positions \(interpolated tables\)\.$/);
    assert.match(h.run('view Moon from Earth'), /% of the disk lit, APPROXIMATE, not validated: Moon: outside data coverage, two-body extrapolation\.$/);
    assert.match(h.run('view Earth from Moon'), /APPROXIMATE, not validated: Moon: outside/);
    assert.match(h.run('view Mars from Earth'), /from scene positions only, not validated: Mars: no ephemeris data\.$/);
    statuses.Earth = { status: 'approximate', notes: ['Earth: outside data coverage, two-body extrapolation'] };
    statuses.Moon = { status: 'approximate', notes: ['Moon: outside data coverage, two-body extrapolation', 'Earth: outside data coverage, two-body extrapolation'] };
    assert.equal((h.run('view Moon from Earth').match(/Earth: outside/g) || []).length, 1, 'a shared link is listed once');
});

check("'view <object> from <object>' looks at the target from the observer's surface", () => {
    const h = createHarness();
    assert.equal(h.run('view Nowhere from Earth'), '\r\n Object not found.');
    assert.equal(h.run('view Moon from Moon'), '\r\n Choose two different objects.');
    // The Sun is the light source: the camera turns to it, and no phase (no NaN) is reported.
    assert.equal(h.run('view Sun from Earth'), "\r\n Viewing Sun from Earth. It is at the Sun's center, the light source: no phase.");
    assert.equal(h.state().selected, 'Sun');
    assert.deepEqual(h.state().target, [0, 0, 0]);
    // From the Sun, a body is seen fully lit.
    assert.match(h.run('view Mars from Sun'), /Phase angle 0\.0 deg, 100\.0 % of the disk lit, /);
    // Without a data-status source the value is labelled as unvalidated scene positions.
    assert.match(h.run('view Venus from Earth'), /% of the disk lit, from scene positions only, not validated: no data status\.$/);
    const out = h.run('view Moon from Earth');
    const s = h.state();
    const [mx, my, mz] = BODIES.Moon, [ex, ey, ez, er] = BODIES.Earth;
    assert.equal(s.selected, 'Moon');
    assert.deepEqual(s.target, [mx, my, mz]);
    // Camera just above Earth's surface, on the Earth-Moon line.
    const cam = new THREE.Vector3(...s.camera), earth = new THREE.Vector3(ex, ey, ez), moon = new THREE.Vector3(mx, my, mz);
    assert.ok(Math.abs(cam.distanceTo(earth) - 1.05 * er) < 1e-9);
    assert.ok(cam.clone().sub(earth).normalize().distanceTo(moon.clone().sub(earth).normalize()) < 1e-12);
    assert.ok(s.zoom > 1);
    // The reported phase angle is the Sun-Moon-Earth angle from the scene positions.
    const toSun = new THREE.Vector3(0, 0, 0).sub(moon), toEarth = earth.clone().sub(moon);
    const alpha = toSun.angleTo(toEarth) * 180 / Math.PI;
    assert.match(out, new RegExp('^\\r\\n Viewing Moon from Earth\\. Phase angle ' + alpha.toFixed(1).replace('.', '\\.') + ' deg, '));
});

let failures = 0;
for (const [name, fn] of checks) {
    try { await fn(); console.log(`  ok   ${name}`); }
    catch (e) { failures++; console.log(`  FAIL ${name}: ${e.message}`); }
}
console.log(failures ? `${failures} command check(s) failed` : 'Command checks passed');
process.exit(failures ? 1 : 0);
