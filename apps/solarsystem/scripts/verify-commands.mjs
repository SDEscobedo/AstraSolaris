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
//   5. `load xyz` (issue #71), with a stubbed file source: a valid trajectory fixture adds the
//      imported object (path and marker at the simulation time, hidden outside the samples), an
//      invalid one adds nothing and reports its errors, `goto`/`target`/`unload` work with it, the
//      panel control and ?trajectory= go through the same function, and the other commands are
//      unchanged. The real ephemerides from data/horizons/ are used.
//   6. `closest <body>` (issue #72) gives the values of src/closest-approach.mjs, the Scientific
//      panel's control gives the same, and Go to event sets the clock to the event. The values
//      themselves are validated in scripts/verify-closest-approach.mjs.
//
// The scene is real three.js objects; camera controls and the clock are small stand-ins that apply
// each call at once, so both routes can be compared exactly. No browser or network is used.

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { createController, LAUNCH_VIEW_MS, COMMANDS, TRAVEL_BUTTONS, ORBIT_BODIES } from '../src/commands.mjs';
import { createTerminalSession, BANNER, PROMPT } from '../src/terminal.mjs';
import { parseUtc } from '../src/utc.mjs';
import { dateSweep } from '../src/date-sweep.mjs';
import { normalizeMode } from '../src/mode.mjs';
import { loadEphemerides, toScene, unixMsToJd } from '../src/ephemeris.mjs';
import { EXAMPLE_TRAJECTORY, EXAMPLE_ELEMENTS, importTrajectory, isElementsText, propagationTimes, PROPAGATED } from '../src/trajectory-layer.mjs';
import { parseElements } from '../src/elements.mjs';
import { stateAt, VALIDITY } from '../src/propagate.mjs';
import { sceneLink } from '../src/mode.mjs';
import { closestApproach, describeClosestApproach } from '../src/closest-approach.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

// A real network call from the terminal must fail the test.
globalThis.WebSocket = class { constructor() { throw new Error('terminal opened a WebSocket'); } };

const BODIES = { Sun: [0, 0, 0, 696], Mercury: [900, 0, 100, 2], Venus: [1500, 0, -300, 5], Earth: [2300, 0, 400, 5],
    Moon: [2330, 10, 400, 1.4], Mars: [3500, 0, 800, 3], Jupiter: [12000, 0, -900, 55], Saturn: [21000, 0, 1500, 47],
    Uranus: [40000, 0, -2000, 20], Neptune: [60000, 0, 3000, 19], ISS: [2301, 4, 402, 0.00004] };

const EPH = await loadEphemerides(async (f) => JSON.parse(await readFile(join(ROOT, 'data', 'horizons', f), 'utf8')));
const JUNO = await readFile(join(ROOT, 'test', 'fixtures', 'trajectory', 'juno-earth-flyby-2013.csv'), 'utf8');
const UNITS_PER_AU = 23454.8 * 5;   // the scene's scale in src/astra.js (UA = 23454.8 * escala)

/**
 * A model of the page: scene, camera, camera controls, clock, mode and the buttons.
 * options.eph: ephemerides (imported trajectories need them); options.source: stubbed
 * trajectorySource { pick(), fetch(url) }.
 */
function createHarness(initialMode = 'normal', positionStatus = undefined, options = {}) {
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
    const hooksCalled = [], copied = [], trajectoryMessages = [];
    const controller = createController({
        scene, camera, cameraControls, escala: 5, positionStatus,
        sceneUnitsPerAu: UNITS_PER_AU,
        ...(options.eph ? { ephemerides: () => options.eph } : {}),
        ...(options.source ? { trajectorySource: options.source } : {}),
        ...options.context,
        clearFollow: () => { followed = null; },
        onTrajectoryChange: (m) => trajectoryMessages.push(m),
        pageHref: () => 'https://example.org/app/solarsystem.html?mode=normal',
        copyText: (t) => { copied.push(t); return Promise.resolve(); },
        follow: (o) => { followed = o; },
        followed: () => followed,
        mode: { get: () => mode, set: (n) => { const m = normalizeMode(n); if (m) mode = m; return m; } },
        clock: { now: () => simMs, set: (ms) => { simMs = ms; }, parse: parseUtc,
            describe: (ms) => new Date(ms).toISOString() },
        hooks: Object.fromEntries(['postProcessing', 'solarFilter', 'sunspotFilter', 'venusAtmosphere', 'referenceSphere', 'splineEditor']
            .map((h) => [h, (...a) => hooksCalled.push([h, ...a])]))
    });

    // On-screen controls: elements that record click handlers.
    const elements = {};
    const element = (id) => (elements[id] ||= { id, value: '', handlers: [],
        addEventListener(type, fn) { if (type === 'click') this.handlers.push(fn); },
        click() { this.handlers.forEach((fn) => fn()); } });
    const ids = [...TRAVEL_BUTTONS.map((p) => p[0]), 'mode_normal', 'mode_scientific', 'sim_date', 'sim_set', 'sim_now', 'sim_copy_link',
        'traj_load', 'traj_example', 'traj_example_elements', 'traj_unload', 'traj_closest_body', 'traj_closest_run', 'traj_closest_go'];
    ids.forEach(element);
    controller.bindControls({ getElementById: (id) => elements[id] || null });

    return { scene, camera, cameraControls, controller, click: (id) => elements[id].click(), field: (id) => elements[id],
        hooksCalled, copied, trajectoryMessages, state: () => controller.sceneState(), run: (cmd) => controller.execute(cmd) };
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

check('every listed command is recognized', async () => {
    const h = createHarness();
    for (const c of COMMANDS) {
        const cmd = c.replace('<object>', 'Mars').replace('YYYY-MM-DD[THH:MM[:SS]]', '2030-06-01');
        assert.doesNotMatch(await h.run(cmd), /Unknown command/, c);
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
        ['filters', '\r\n (1) solar filter\r\n (2) sunspot filter'],
        ['solar filter on', '\r\n solar filter applied. STEREO Heliographic data.'],
        ['solar filter off', '\r\n solar filter removed.'],
        ['sunspot filter on', '\r\n sunspot filter applied. NOAA/USAF Solar Region Summary data.'],
        ['sunspot filter off', '\r\n sunspot filter removed.'],
        ['create spline', '\r\n spline editor opened'],
        ['close spline editor', '\r\n spline editor opened'],
        ['create reference sphere', '\r\n reference sphere created'],
        ['hide venus atmosphere', '\r\n Venus atmosphere hidden'],
        ['show venus atmosphere', '\r\n Venus atmosphere shown'],
        ['hide lens flares', '\r\n Lens flares off'],
        ['show lens flares', '\r\n Lens flares on'],
        ['hide orbits', '\r\n orbits hidden'],
        ['show orbits', '\r\n orbits shown'],
        ['hide planet orbits', '\r\n planet orbits hidden'],
        ['show planet orbits', '\r\n planet orbits shown'],
        ['hide moon orbits', '\r\n moon orbits hidden'],
        ['show moon orbits', '\r\n moon orbits shown'],
        ['hide dwarf planet orbits', '\r\n dwarf planet orbits hidden'],
        ['show dwarf planet orbits', '\r\n dwarf planet orbits shown'],
        ['hide asteroid orbits', '\r\n asteroid orbits hidden'],
        ['show asteroid orbits', '\r\n asteroid orbits shown'],
        ['hide comet orbits', '\r\n comet orbits hidden'],
        ['show comet orbits', '\r\n comet orbits shown'],
        ['hide asteroids orbits', '\r\n asteroid orbits hidden'],
        ['show dwarf planets orbits', '\r\n dwarf planet orbits shown'],
        ['hide Moon', '\r\nMoon hiden'],
        ['show Moon', '\r\nMoon shown'],
        ['hide Nowhere', '\r\n Object not found.'],
        ['show Nowhere', '\r\n Object not found.'],
        ['unload', '\r\n No imported trajectory to unload.'],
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
    h.run('sunspot filter on'); h.run('sunspot filter off');
    assert.deepEqual(h.hooksCalled.slice(-2), [['sunspotFilter', true], ['sunspotFilter', false]]);
});

check('exposure: automatic, held, a value, and what is not one (issue #217)', () => {
    const h = createHarness();
    const camera = { auto: true, ev: 14.96, setAuto() { this.auto = true; }, lock() { this.auto = false; }, set(v) { this.auto = false; this.ev = v; } };
    const base = { scene: h.scene, camera: h.camera, cameraControls: h.cameraControls, escala: 5,
        follow: () => {}, followed: () => null, mode: { get: () => 'normal', set: () => 'normal' },
        clock: { now: () => 0, set: () => {}, parse: parseUtc, describe: String } };
    const run = (line) => createController({ ...base, hooks: { exposure: () => camera } }).execute(line);
    assert.equal(run('exposure'), '\r\n exposure automatic, now EV 15.0');
    assert.equal(run('exposure lock'), '\r\n exposure fixed at EV 15.0');
    assert.equal(run('exposure -3.5'), '\r\n exposure fixed at EV -3.5');
    assert.ok(/^\r\n Use: exposure auto/.test(run('exposure bright')) && camera.ev === -3.5);
    assert.equal(run('exposure auto'), '\r\n exposure automatic, now EV -3.5');
    assert.equal(createController({ ...base, hooks: {} }).execute('exposure'), '\r\n exposure is not available here.');
});

check("'sunspot filter on' answers with the drawn list once the lists have loaded", async () => {
    const h = createHarness();
    const base = { scene: h.scene, camera: h.camera, cameraControls: h.cameraControls, escala: 5,
        follow: () => {}, followed: () => null, mode: { get: () => 'normal', set: () => 'normal' },
        clock: { now: () => 0, set: () => {}, parse: parseUtc, describe: String } };
    const text = 'NOAA/USAF Solar Region Summary for 2014-10-24 24:00 UTC: 9 sunspot groups.';
    const out = createController({ ...base, hooks: { sunspotFilter: (on) => on ? Promise.resolve(text) : undefined } }).execute('sunspot filter on');
    assert.equal(typeof out.then, 'function');
    assert.equal(await out, '\r\n sunspot filter applied. ' + text);
    assert.equal(createController({ ...base, hooks: {} }).execute('sunspot filter on'), '\r\n sunspot filter is not available here.');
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

check("'goto Artemis II Launch' flies to LC-39B and sets the clock 22 s before the liftoff", () => {
    const flights = [], waits = [];
    const options = { context: { goToGround: (descend) => flights.push(descend), prepareLaunch: (ms) => waits.push(ms) } };
    const h = createHarness('normal', undefined, options), before = h.state();
    // Until the pad is on the globe nothing changes, the clock included.
    assert.equal(h.run('goto Artemis II Launch'), '\r\n Launch Complex 39B is still loading.');
    assert.deepEqual([h.state(), flights, waits], [before, [], []]);
    const pad = new THREE.Object3D();
    pad.name = 'LC-39B'; pad.UserData = { ground: true, Radius: 0 };
    h.scene.add(pad);
    for (const line of ['goto Artemis II Launch', 'goto Artemis II launch', 'goto artemis ii launch'])
        assert.match(h.run(line), /^\r\n Traveling to the Artemis II launch at LC-39B/, line);
    assert.equal(h.state().selected, 'LC-39B');
    assert.deepEqual(flights, [true, true, true]);
    assert.deepEqual(waits, [LAUNCH_VIEW_MS, LAUNCH_VIEW_MS, LAUNCH_VIEW_MS]);
    assert.equal((Date.parse('2026-04-01T22:35:12Z') - LAUNCH_VIEW_MS) / 1000, 22);
    assert.equal(h.run('goto Artemis'), '\r\n Object not found.');
});

check('the date moves to the launch in whole days and little by little in the hour', () => {
    const DAY = 86400000, hour = (ms) => ((ms % DAY) + DAY) % DAY;
    for (const from of ['2026-12-29T16:00:00Z', '2026-03-30T03:00:00Z', '2026-04-01T22:40:00Z', '1969-07-16T13:32:00Z', '2150-10-02T10:00:00Z'].map((t) => Date.parse(t))) {
        const at = dateSweep(from, LAUNCH_VIEW_MS), first = at(1e-9);
        assert.equal(at(0), from); assert.equal(at(-1), from); assert.equal(at(1), LAUNCH_VIEW_MS); assert.equal(at(2), LAUNCH_VIEW_MS);
        // Whole years are left out at the start: the same hour, and the same day of the year within one day.
        assert.ok(Math.abs(hour(first) - hour(from)) < 1000, 'the hour jumps');
        const years = (first - from) / DAY / 365.2425;
        assert.ok(Math.abs(years - Math.round(years)) * 365.2425 < 1, 'the season jumps');
        for (let k = 0, last = first; k < 360; k++) {          // 6 s at 60 pictures per second
            const now = at((k + 1) / 360), days = Math.round((now - last) / DAY);
            assert.ok(Math.abs(days) <= 1, 'more than a day per picture');
            assert.ok(Math.abs(now - last - days * DAY) < 12 * 3600000 * 1.6 / 360, 'the Earth turns too fast');
            last = now;
        }
    }
});

check("the page's launch link begins at the same moment as 'goto Artemis II Launch'", async () => {
    const page = await readFile(join(ROOT, 'app/solarsystem.html'), 'utf8');
    assert.equal(Date.parse(page.match(/\?date=([^&]+)&amp;body=LC-39B&amp;launch=1/)[1]), LAUNCH_VIEW_MS);
});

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
    assert.equal(BANNER, 'Astra 1.1 (partial implementation)\r\ncommand *> ');   // issue #173: no Macrocosmos 2021 prefix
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

// ---------------------------------------------------------------------------------------------
// load xyz (issue #71), with a stubbed file source.

/** A file source whose picker returns the given files in turn (null: the picker was dismissed). */
function stubSource(...files) {
    const source = { picked: 0, fetched: [],
        pick() { this.picked++; return Promise.resolve(files.length ? files.shift() : null); },
        fetch(url) { this.fetched.push(url); return Promise.resolve({ name: url.split('/').pop(), text: JUNO }); } };
    return source;
}
const juno = { name: 'juno-earth-flyby-2013.csv', text: JUNO };
const names = (scene) => scene.children.map((o) => o.name);
const marker = (h) => h.scene.getObjectByName('Juno marker');

check("'load xyz' with a valid fixture adds the imported object, path and samples", async () => {
    const h = createHarness('normal', undefined, { eph: EPH, source: stubSource(juno) });
    const before = names(h.scene), state = h.state();
    const out = await h.run('load xyz');
    assert.match(out, /^\r\n Loaded Juno \(spacecraft\) · imported from juno-earth-flyby-2013\.csv: 13 samples, 2013-10-09 18:20:00\.000 TDB to 2013-10-09 20:20:00\.000 TDB, interpolation cubic Hermite/);
    assert.match(out, /File: ECLIPJ2000, origin Earth center \(399\), TDB, km and km\/s\. Source: JPL Horizons API, target ephemeris Juno_merged\./);
    // The clock (2026-12-10) is after the samples: no data, and a date inside them is suggested.
    assert.match(out, /No data at the simulation time \(after the last sample\).*Try: date 2013-10-09T18:18:53/);
    assert.deepEqual(names(h.scene), [...before, 'Juno path', 'Juno'], 'only the path and the object are added');
    assert.deepEqual(h.state(), state, 'loading does not move the camera, the clock or the selection');
    const path = h.scene.getObjectByName('Juno path');
    assert.equal(path.getObjectByName('Juno samples').geometry.getAttribute('position').count, 13);
    assert.ok(path.getObjectByName('Juno start') && path.getObjectByName('Juno end'), 'first and last samples are marked');
    assert.ok(path.getObjectByName('Juno path line').geometry.getAttribute('position').count > 13 * 10, 'path follows the interpolation');
    assert.equal(marker(h).visible, false, 'no marker outside the samples');
    const info = h.controller.trajectoryInfo();
    assert.equal(info.loaded, true);
    assert.equal(info.inRange, false);
    assert.match(info.brief, /^Juno \(spacecraft\) · imported: no data at this time/);
    assert.deepEqual(info.errors, []);
    assert.equal(h.trajectoryMessages.length, 1);
});

check('the imported marker is at the transformed position, and hidden outside the samples', async () => {
    const h = createHarness('scientific', undefined, { eph: EPH, source: stubSource(juno) });
    await h.run('load xyz');
    const object = h.scene.getObjectByName('Juno');
    const lines = JUNO.split('\n').filter((l) => /^\d/.test(l));
    const first = Number(lines[0].split(',')[0]), last = Number(lines.at(-1).split(',')[0]);
    // Instants in TDB, as the per-frame update passes them (the Scientific skin's TDB entry sets
    // the clock to the exact UTC instant of a TDB time, so a sample instant can be reached).
    const sec = 1 / 86400;
    const cases = [
        [first - sec, 'out-of-range', /before the first sample/],
        [first, 'sample', /sample 1 of 13 \(line 16\), the value in the file/],
        [first + 25 * 60 * sec, 'interpolated', /interpolated between sample 3 of 13 \(line 18\) and sample 4/],
        [last, 'sample', /sample 13 of 13 \(line 28\)/],
        [last + sec, 'out-of-range', /after the last sample/],
    ];
    for (const [jd, mode, text] of cases) {
        const at = h.controller.updateTrajectory(jd);
        assert.equal(at.mode, mode, String(jd));
        const info = h.controller.trajectoryInfo(jd);
        assert.match(info.now, text);
        assert.equal(marker(h).visible, mode !== 'out-of-range');
        if (at.r) {
            const p = toScene(at.r).map((v) => v * UNITS_PER_AU);
            assert.ok(object.position.distanceTo(new THREE.Vector3(...p)) < 1e-9);
            // The Earth-centered file: the marker is the file's sample plus the model's Earth.
            const earth = EPH.bodies.Earth.stateAt(jd).r;
            assert.ok(Math.hypot(...at.r.map((v, k) => v - earth[k])) * 149597870.7 < 1e5, 'near Earth during the flyby');
            assert.match(info.lines.join('\n'), /frame ECLIPJ2000 .* origin Earth center \(NAIF 399\) · time scale TDB, JD · units km, km\/s/);
            assert.match(info.lines.join('\n'), /Samples: 13, 2013-10-09 18:20:00\.000 TDB to 2013-10-09 20:20:00\.000 TDB/);
            assert.match(info.lines.join('\n'), /Interpolation: cubic Hermite/);
            assert.match(info.sourceUrl, /^https:\/\/ssd\.jpl\.nasa\.gov\/api\/horizons\.api\?/);
        } else {
            assert.match(info.brief, /no data at this time/);
        }
    }
});

// Issue #192: the Cassini camera. Each bundled file holds Cassini (NAIF -82) around the time of one
// Cassini image; 'view Saturn from Cassini' must reproduce the distance and phase angle that the
// image's caption gives (science.nasa.gov/photojournal; the values are rounded there).
const CASSINI_IMAGES = [
    { file: 'cassini-pia08301.csv', date: '2006-09-27T08:00', km: 1.0e6, phase: 137 },
    { file: 'cassini-pia11640.csv', date: '2009-10-16T17:00', km: 1.5e6, phase: 83 },
    { file: 'cassini-pia12763.csv', date: '2011-03-08T17:00', km: 3.2e6, phase: 87 },
    { file: 'cassini-pia20486.csv', date: '2016-03-19T23:00', km: 2.7e6, phase: 92 },
];
for (const image of CASSINI_IMAGES) {
    check(`'view Saturn from Cassini' matches the caption of ${image.file.slice(8, 16).toUpperCase()}`, async () => {
        const text = await readFile(join(ROOT, 'data', 'trajectories', image.file), 'utf8');
        const h = createHarness('scientific', undefined, { eph: EPH, source: stubSource({ name: image.file, text }) });
        await h.run('load xyz');
        h.run('date ' + image.date);
        // The harness's planets stand at fixed points: put Saturn at the model's ephemeris position.
        const jd = unixMsToJd(parseUtc(image.date + 'Z'));
        h.scene.getObjectByName('Saturn').position.set(...toScene(EPH.bodies.Saturn.stateAt(jd).r).map((v) => v * UNITS_PER_AU));
        h.scene.updateMatrixWorld(true);
        const out = h.run('view Saturn from Cassini');
        const m = /^\r\n Viewing Saturn from Cassini \(imported trajectory\), the camera at the trajectory's position\. Phase angle (\d+\.\d) deg/.exec(out);
        assert.ok(m, out);
        assert.ok(Math.abs(Number(m[1]) - image.phase) <= 1, `phase ${m[1]} deg, caption ${image.phase} deg`);
        const camera = new THREE.Vector3(...h.state().camera);
        const km = camera.distanceTo(h.scene.getObjectByName('Saturn').getWorldPosition(new THREE.Vector3())) * 149597870.7 / UNITS_PER_AU;
        assert.ok(Math.abs(km / image.km - 1) <= 0.05, `distance ${km.toFixed(0)} km, caption ${image.km} km`);
    });
}

check("'goto', 'jump to' and 'target' work with the imported object", async () => {
    const h = createHarness('normal', undefined, { eph: EPH, source: stubSource(juno) });
    await h.run('load xyz');
    h.run('date 2013-10-09T19:20');
    assert.equal(h.run('goto Juno'), '\r\n Traveling to Juno (imported trajectory)');
    assert.equal(h.state().selected, 'Juno');
    const p = h.scene.getObjectByName('Juno').position.toArray();
    assert.deepEqual(h.state().target, p);
    assert.equal(h.run('target Earth'), '\r\n Target set to Earth', 'bodies answer as before');
    assert.equal(h.run('target Juno'), '\r\n Target set to Juno (imported trajectory)');
    assert.equal(h.run('jump to Juno'), '\r\n Jumping to Juno (imported trajectory)');
    h.run('date 2030-01-01');
    assert.equal(h.run('goto Juno'), '\r\n Traveling to Juno (imported trajectory; no data at this time, shown at the nearer end of its samples)');
    assert.match(h.run('view Juno from Earth'), /Juno is an imported trajectory point: it has no disk or phase to view\./);
    // Issue #192: the imported trajectory can be the observer; the camera stands at its position.
    h.run('date 2013-10-09T19:20');
    const fromJuno = h.run('view Earth from Juno');
    assert.match(fromJuno, /^\r\n Viewing Earth from Juno \(imported trajectory\), the camera at the trajectory's position\. Phase angle \d+\.\d deg, \d+\.\d % of the disk lit; Earth: /);
    assert.deepEqual(h.state().camera, h.scene.getObjectByName('Juno').position.toArray(), 'camera at the trajectory point');
    assert.equal(h.state().selected, 'Earth');
    // hide/show act on the marker and the path together.
    assert.equal(h.run('hide Juno'), '\r\nJuno hiden');
    assert.equal(h.scene.getObjectByName('Juno path').visible, false);
    assert.equal(h.run('show Juno'), '\r\nJuno shown');
    assert.equal(h.scene.getObjectByName('Juno path').visible, true);
});

check('an invalid file adds nothing, reports its errors, and keeps the loaded trajectory', async () => {
    const broken = { name: 'broken.csv', text: JUNO.replace('# TIME_SCALE: TDB', '# TIME_SCALE: TT').replace(/^(2456575\.284722222),/m, '$1,x,') };
    // Barycentric samples moved 7000 days later, past the model's Sun-from-barycenter table (2031).
    const barycentric = { name: 'ssb.csv', text: JUNO.replace('# ORIGIN: 399', '# ORIGIN: 0').replace(/^2456575\./gm, '2463575.') };
    const h = createHarness('normal', undefined, { eph: EPH, source: stubSource(broken, barycentric, juno, broken) });
    const before = names(h.scene);
    let out = await h.run('load xyz');
    assert.match(out, /^\r\n Not loaded: broken\.csv has 2 errors; nothing was plotted\./);
    assert.match(out, /\r\n  error line 4: TIME_SCALE "TT" is not supported/);
    assert.match(out, /\r\n  error line 19: Row has 8 fields; the header has 7$/);
    assert.deepEqual(names(h.scene), before, 'nothing added');
    let info = h.controller.trajectoryInfo();
    assert.equal(info.loaded, false);
    assert.equal(info.errorFile, 'broken.csv');
    assert.ok(info.errors.length === 2 && info.errors.every((e) => /^line \d+: /.test(e)));
    // A file the parser accepts but the transform refuses (barycentric, outside the table) is refused too.
    out = await h.run('load xyz');
    assert.match(out, /^\r\n Not loaded: ssb\.csv has 1 error; nothing was plotted\.\r\n  error The samples span TDB JD .* the model's table of the Sun about the Solar System barycenter covers only/);
    assert.deepEqual(names(h.scene), before);
    // A valid file, then a broken one: the valid one stays.
    await h.run('load xyz');
    out = await h.run('load xyz');
    assert.match(out, /The trajectory already loaded \(Juno \(spacecraft\) · imported\) is unchanged\./);
    assert.deepEqual(names(h.scene), [...before, 'Juno path', 'Juno']);
    info = h.controller.trajectoryInfo();
    assert.equal(info.loaded, true);
    assert.equal(info.errors.length, 2, 'the failed load is still reported');
});

check("warnings are reported with the trajectory; 'unload' and reloading replace it", async () => {
    const noSource = { name: 'nosource.csv', text: JUNO.replace(/^# SOURCE.*\n/gm, '') };
    const h = createHarness('normal', undefined, { eph: EPH, source: stubSource(noSource, juno, null) });
    const before = names(h.scene);
    const out = await h.run('load xyz');
    assert.match(out, /\r\n  warning Neither SOURCE nor SOURCE_URL/);
    assert.match(out, /Source: source not stated\./);
    assert.equal(h.controller.trajectoryInfo().warnings.length, 1);
    h.run('date 2013-10-09T19:20'); h.run('goto Juno');
    // Reloading replaces it (one object), and keeps it selected.
    await h.run('load xyz');
    assert.deepEqual(names(h.scene), [...before, 'Juno path', 'Juno']);
    assert.equal(h.state().selected, 'Juno');
    assert.deepEqual(h.controller.trajectoryInfo().warnings, []);
    // Dismissing the picker changes nothing.
    assert.equal(await h.run('load xyz'), '\r\n No file chosen; nothing loaded.');
    assert.deepEqual(names(h.scene), [...before, 'Juno path', 'Juno']);
    assert.equal(h.run('unload'), '\r\n Unloaded Juno (spacecraft) · imported (trajectory removed from the scene).');
    assert.deepEqual(names(h.scene), before);
    assert.equal(h.state().selected, null, 'the removed object is no longer selected');
    assert.equal(h.run('goto Juno'), '\r\n Object not found.');
    assert.equal(h.run('unload'), '\r\n No imported trajectory to unload.');
});

check("the panel's load control and 'load xyz' use the same function and give the same scene state", async () => {
    const viaTerminal = createHarness('normal', undefined, { eph: EPH, source: stubSource(juno) });
    const viaButton = createHarness('normal', undefined, { eph: EPH, source: stubSource(juno) });
    await viaTerminal.run('load xyz');
    viaButton.click('traj_load');
    await new Promise((r) => setTimeout(r, 0));
    assert.deepEqual(names(viaButton.scene), names(viaTerminal.scene));
    assert.deepEqual(viaButton.trajectoryMessages, viaTerminal.trajectoryMessages);
    for (const h of [viaTerminal, viaButton]) { h.run('date 2013-10-09T19:00'); h.run('goto Juno'); }
    assert.deepEqual(viaButton.state(), viaTerminal.state());
    viaButton.click('traj_unload');
    assert.equal(viaButton.scene.getObjectByName('Juno'), undefined);
});

check('the bundled example and ?trajectory= load same-origin files only', async () => {
    const example = await readFile(join(ROOT, 'data', 'trajectories', 'juno-earth-flyby-2013.csv'), 'utf8');
    assert.equal(example, JUNO, 'data/trajectories/ holds an exact copy of the #69 fixture');
    assert.equal(EXAMPLE_TRAJECTORY.path, '../data/trajectories/juno-earth-flyby-2013.csv');
    assert.match(EXAMPLE_TRAJECTORY.title, /JPL Horizons, Juno_merged/);
    const source = stubSource();
    const h = createHarness('scientific', undefined, { eph: EPH, source });
    h.click('traj_example');
    await new Promise((r) => setTimeout(r, 0));
    assert.deepEqual(source.fetched, ['https://example.org/data/trajectories/juno-earth-flyby-2013.csv']);
    assert.ok(h.scene.getObjectByName('Juno'));
    // A link reopens it, with the imported object selected.
    h.run('date 2013-10-09T19:20'); h.run('goto Juno');
    assert.equal(h.run('link').trim(), 'https://example.org/app/solarsystem.html?mode=scientific&date=2013-10-09T19%3A20%3A00Z&body=Juno&trajectory=%2Fdata%2Ftrajectories%2Fjuno-earth-flyby-2013.csv');
    assert.match(await h.controller.loadTrajectoryUrl('https://elsewhere.example/juno.csv'), /Refused: the trajectory address https:\/\/elsewhere\.example\/juno\.csv is not on this site/);
    assert.match(await h.controller.loadTrajectoryUrl('//elsewhere.example/juno.csv'), /Refused/);
    assert.equal(source.fetched.length, 1, 'nothing fetched from another origin');
    // A file from the picker cannot be reopened from a link: the link leaves it out.
    const local = createHarness('normal', undefined, { eph: EPH, source: stubSource(juno) });
    await local.run('load xyz'); local.run('goto Juno');
    assert.doesNotMatch(local.run('link'), /body=|trajectory=/);
});

check("without ephemerides or a file source, 'load xyz' adds nothing and says why", async () => {
    const noSource = createHarness('normal', undefined, { eph: EPH });
    assert.equal(await noSource.run('load xyz'), '\r\n load xyz is not available here.');
    const loading = createHarness('normal', undefined, { source: stubSource(juno) });
    assert.equal(await loading.run('load xyz'), '\r\n Ephemeris data still loading; load the trajectory again in a moment.');
    assert.equal(loading.scene.getObjectByName('Juno'), undefined);
});

check("typing 'load xyz' prints the answer when the file has been read, then the prompt", async () => {
    const h = createHarness('normal', undefined, { eph: EPH, source: stubSource(juno) });
    const out = [];
    const session = createTerminalSession({ write: (t) => out.push(t) }, (c) => h.run(c));
    for (const ch of 'load xyz') session.key(ch, ch.charCodeAt(0));
    session.key('\r', 13);
    await new Promise((r) => setTimeout(r, 0));
    assert.match(out.join(''), /load xyz\r\n Loaded Juno \(spacecraft\) · imported[^]*Commands: goto Juno, target Juno, unload\.\r\n\*> $/);
});

check('switching skins with the imported object selected keeps the body, camera and time', async () => {
    const h = createHarness('normal', undefined, { eph: EPH, source: stubSource(juno) });
    await h.run('load xyz');
    h.run('date 2013-10-09T19:23'); h.run('goto Juno');
    const { mode: _m, ...before } = h.state();
    h.run('mode scientific'); h.click('mode_normal'); h.click('mode_scientific');
    const { mode, ...after } = h.state();
    assert.equal(mode, 'scientific');
    assert.deepEqual(after, before);
    assert.equal(before.selected, 'Juno');
});

const JUNO_1MIN = await readFile(join(ROOT, 'test', 'fixtures', 'trajectory', 'juno-earth-flyby-2013-1min.csv'), 'utf8');
const juno1min = { name: 'juno-earth-flyby-2013-1min.csv', text: JUNO_1MIN };

check("'closest <body>' reports the closest approach of the imported trajectory, without moving the scene", async () => {
    const h = createHarness('normal', undefined, { eph: EPH, source: stubSource(juno1min) });
    assert.equal(h.run('closest Earth'), '\r\n No imported trajectory. Load one with load xyz (or the simulation panel), then: closest <body>.');
    await h.run('load xyz');
    const state = h.state();
    const out = h.run('closest Earth');
    const expected = closestApproach(importTrajectory(juno1min, EPH).trajectory, EPH, 'Earth').result;
    const lines = describeClosestApproach(expected, importTrajectory(juno1min, EPH).trajectory, 'Juno (spacecraft) · imported');
    assert.equal(out, '\r\n ' + lines.join('\r\n ') + '\r\n Show it: date 2013-10-09T19:21:25 (UTC), or Go to event in the Scientific panel.');
    assert.match(out, /Time: 2013-10-09 19:22:32\.03\d TDB = 2013-10-09 19:21:24\.85\d UTC/);
    assert.match(out, /altitude above the mean radius \(6371\.01 km, JPL Horizons\): 561\.4\d\d km/);
    assert.match(out, /Interpolation: cubic Hermite/);
    assert.deepEqual(h.state(), state, 'closest does not move the camera, the clock or the selection');
    assert.equal(h.run('closest earth'), out, 'body names are case-insensitive');
    assert.match(h.run('closest'), /^\r\n Use: closest <body>, for example closest Earth\. Bodies: Sun, Mercury, Venus, Earth, Moon, Mars, Ceres, Vesta, Pluto, Pallas, Hygiea, Eros, Bennu, Halley, Encke, 67P, Juno, Psyche, Lutetia, Ida, Itokawa, Ryugu, 9P, 81P, 19P, 103P, 46P, Hale-Bopp, Gaspra, Mathilde, Steins, Annefrank, Dinkinesh, Eunomia, Interamnia, Davida, Sylvia, Cybele, Hektor, Eurybates, Polymele, Leucus, Orus, Chiron, Pholus, Chariklo, Toutatis, Geographos, Ganymed, Apophis, 109P, 55P, 21P\.$/);
    assert.match(h.run('closest Jupiter'), /^\r\n No closest approach to Jupiter: The model places Jupiter at its system barycenter/);
    assert.match(h.run('closest Nowhere'), /Unknown body "Nowhere"/);
    // The date the answer suggests puts the marker at the event.
    h.run('date 2013-10-09T19:21:25');
    assert.equal(h.controller.trajectoryInfo().inRange, true);
});

check("the Scientific panel's closest-approach control gives the same values, and Go to event sets the clock", async () => {
    const h = createHarness('scientific', undefined, { eph: EPH, source: stubSource(juno1min) });
    await h.run('load xyz');
    assert.equal(h.controller.trajectoryInfo().closest, null);
    assert.equal(h.controller.trajectoryInfo().originBody, 'Earth center');
    const typed = h.run('closest Earth');
    const fromCommand = h.controller.trajectoryInfo().closest;
    h.field('traj_closest_body').value = 'Mars';
    h.click('traj_closest_run');
    assert.equal(h.controller.trajectoryInfo().closest.body, 'Mars');
    h.field('traj_closest_body').value = 'Earth';
    h.click('traj_closest_run');
    const fromPanel = h.controller.trajectoryInfo().closest;
    assert.deepEqual(fromPanel, fromCommand);
    assert.equal('\r\n ' + fromPanel.lines.join('\r\n '), typed.split('\r\n Show it:')[0]);
    h.click('traj_closest_go');
    assert.equal(h.state().simMs, Math.round(fromPanel.utcMs));
    assert.equal(new Date(h.state().simMs).toISOString(), '2013-10-09T19:21:24.852Z');
    const at = h.controller.trajectoryInfo();
    assert.equal(at.inRange, true);
    assert.match(at.now, /interpolated between sample 63 of 121/);
    // A refused body replaces the readout with the reason; unloading clears it.
    h.field('traj_closest_body').value = 'Saturn';
    h.click('traj_closest_run');
    assert.equal(h.controller.trajectoryInfo().closest.ok, false);
    const before = h.state().simMs;
    h.click('traj_closest_go');
    assert.equal(h.state().simMs, before, 'no event, no time change');
    h.run('unload');
    assert.equal(h.controller.trajectoryInfo().closest, undefined);
});

// ---------------------------------------------------------------------------------------------
// Propagated trajectories (issue #86): an astra-elements/1 file through the same loading paths.
const BENNU_TEXT = await readFile(join(ROOT, 'test', 'fixtures', 'elements', 'bennu-2021-01-01.elements'), 'utf8');
const bennu = { name: 'bennu-2021-01-01.elements', text: BENNU_TEXT };
const BENNU_EPOCH = 2459215.5;
const AU_KM = 149597870.7;
/** A file source whose fetch answers with the file named by the URL's last path segment. */
function filesSource(byName, ...picks) {
    return { picked: 0, fetched: [],
        pick() { this.picked++; return Promise.resolve(picks.length ? picks.shift() : null); },
        fetch(url) {
            this.fetched.push(url);
            const name = url.split('/').pop();
            return byName[name] ? Promise.resolve({ name, text: byName[name] }) : Promise.reject(new Error('HTTP 404'));
        } };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

check('an elements file is told from a trajectory file by its FORMAT line', () => {
    assert.equal(isElementsText(BENNU_TEXT), true);
    assert.equal(isElementsText(JUNO), false);
    assert.equal(isElementsText('EC,QR,A\n# FORMAT: astra-elements/1\n'), false, 'a FORMAT line after the header does not count');
    assert.equal(isElementsText('﻿#\n#  format :  ASTRA-ELEMENTS/1\n'), true);
    assert.equal(isElementsText(null), false);
});

check('the propagated path covers the validity range, epoch ± 100 days, at a smooth step', () => {
    const el = parseElements(BENNU_TEXT).elements;
    const t = propagationTimes(el);
    assert.equal(VALIDITY.displayDays, 100);
    assert.equal(t.length, 201);
    assert.equal(t[0], BENNU_EPOCH - 100);
    assert.equal(t[200], BENNU_EPOCH + 100);
    assert.ok(t.includes(BENNU_EPOCH), 'the epoch itself is a computed point');
    // A short-period orbit gets at least 200 points per period.
    const fast = { ...el, a: 0.2, qr: 0.2 * (1 - el.ec) };
    const tf = propagationTimes(fast);
    const periodDays = 2 * Math.PI * Math.sqrt(Math.pow(0.2 * AU_KM, 3) / el.gm.kmS) / 86400;
    assert.ok((tf[1] - tf[0]) <= periodDays / 200 + 1e-9, `step ${tf[1] - tf[0]} d for a ${periodDays.toFixed(2)} d period`);
});

check("'load xyz' with an elements file draws a path labeled propagated (two-body)", async () => {
    const h = createHarness('normal', undefined, { eph: EPH, source: filesSource({}, bennu) });
    const before = names(h.scene), state = h.state();
    const out = await h.run('load xyz');
    assert.match(out, /^\r\n Loaded 101955 Bennu \(1999 RQ36\) · propagated \(two-body\) from bennu-2021-01-01\.elements: 201 points propagated from orbital elements, 2020-09-23 00:00:00\.000 TDB to 2021-04-11 00:00:00\.000 TDB \(validity range, the epoch ± 100 days; nothing is shown outside it\)\./);
    assert.match(out, /Elements: epoch 2021-01-01 00:00:00\.000 TDB, two-body Keplerian, GM from JPL Horizons "Keplerian GM"/);
    assert.match(out, /No data at the simulation time \(after the validity range\).*Try: date 2020-09-2/);
    assert.match(out, /Commands: goto Bennu, target Bennu, closest <body>, unload\.$/);
    assert.doesNotMatch(out, /imported/);
    assert.deepEqual(names(h.scene), [...before, 'Bennu path', 'Bennu']);
    assert.deepEqual(h.state(), state, 'loading does not move the camera, the clock or the selection');
    const path = h.scene.getObjectByName('Bennu path');
    assert.equal(path.getObjectByName('Bennu samples'), undefined, 'no dot per computed point');
    assert.ok(path.getObjectByName('Bennu start') && path.getObjectByName('Bennu end'), 'the ends of the validity range are marked');
    assert.equal(h.scene.getObjectByName('Bennu').UserData.label, '101955 Bennu (1999 RQ36) · ' + PROPAGATED);
    const info = h.controller.trajectoryInfo();
    assert.equal(info.propagated, true);
    assert.equal(info.inRange, false);
    assert.match(info.brief, /^101955 Bennu \(1999 RQ36\) · propagated \(two-body\): no data at this time\. Its validity range runs from 2020-09-23/);
    // The Scientific panel: epoch, GM and its source, model and validity range.
    const text = info.lines.join('\n');
    assert.match(text, /^Propagated trajectory: 101955 Bennu \(1999 RQ36\) \(NAIF 2101955\)/);
    assert.match(text, /Elements: osculating, epoch 2021-01-01 00:00:00\.000 TDB \(JD 2459215\.5 TDB\)/);
    assert.match(text, /GM: 1\.32712440041e\+11 km\^3\/s\^2 \(file: 0\.0002959122082841195 au\^3\/d\^2\) · source: JPL Horizons "Keplerian GM"/);
    assert.match(text, /Model: two-body Keplerian, GM from .*no perturbations\. Assumes a point-mass central body/);
    assert.match(text, /Validity range: 2020-09-23 00:00:00\.000 TDB to 2021-04-11 00:00:00\.000 TDB .* the epoch ± 100 days\. Measured against JPL Horizons/);
    assert.match(info.sourceUrl, /^https:\/\/ssd\.jpl\.nasa\.gov\/api\/horizons\.api\?/);
});

check('inside the validity range the marker is at the two-body position; outside it there is no data', async () => {
    const h = createHarness('scientific', undefined, { eph: EPH, source: filesSource({}, bennu) });
    await h.run('load xyz');
    const el = parseElements(BENNU_TEXT).elements;
    const object = h.scene.getObjectByName('Bennu');
    for (const offset of [0, 0.37, 12.5, -99.75]) {
        const jd = BENNU_EPOCH + offset;
        const at = h.controller.updateTrajectory(jd);
        const exact = stateAt(el, jd).r.map((x) => x / AU_KM);
        const errKm = Math.hypot(...at.r.map((x, i) => (x - exact[i]) * AU_KM));
        assert.ok(errKm < 0.1, `offset ${offset} d: ${errKm} km from the two-body state`);
        assert.equal(h.scene.getObjectByName('Bennu marker').visible, true);
        const info = h.controller.trajectoryInfo(jd);
        assert.equal(info.inRange, true);
        assert.match(info.now, offset === 0 ? /propagated point 101 of 201/ : /interpolation between propagated points/);
    }
    for (const jd of [BENNU_EPOCH - 100.01, BENNU_EPOCH + 150]) {
        const info = h.controller.trajectoryInfo(jd);
        assert.equal(info.inRange, false);
        assert.match(info.now, jd < BENNU_EPOCH ? /before the validity range/ : /after the validity range/);
        assert.equal(h.scene.getObjectByName('Bennu marker').visible, false, 'no marker outside the validity range');
        assert.ok(object.position.length() > 0);
    }
    h.run('date 2021-06-01T00:00');
    assert.equal(h.run('goto Bennu'), '\r\n Traveling to Bennu (propagated (two-body) trajectory; no data at this time, shown at the nearer end of its validity range)');
    h.run('date 2021-01-01T00:00');
    assert.equal(h.run('target Bennu'), '\r\n Target set to Bennu (propagated (two-body) trajectory)');
    assert.match(h.run('view Bennu from Earth'), /Bennu is a propagated \(two-body\) trajectory point/);
});

check("'closest <body>' works on a propagated path and labels its result propagated", async () => {
    const h = createHarness('scientific', undefined, { eph: EPH, source: filesSource({}, bennu) });
    await h.run('load xyz');
    const out = h.run('closest Earth');
    assert.match(out, /^\r\n Closest approach of 101955 Bennu \(1999 RQ36\) · propagated \(two-body\) to Earth \(center\), within its validity range 2020-09-23/);
    assert.match(out, /Positions propagated from orbital elements with a two-body model, not a tabulated trajectory/);
    assert.doesNotMatch(out, /line null|imported/);
    const info = h.controller.trajectoryInfo();
    assert.equal(info.closest.ok, true);
    assert.equal(info.closest.body, 'Earth');
});

check('the bundled elements, ?elements= and the link round trip', async () => {
    const example = await readFile(join(ROOT, 'data', 'trajectories', 'bennu-2021-01-01.elements'), 'utf8');
    assert.equal(example, BENNU_TEXT, 'data/trajectories/ holds an exact copy of the #84 fixture');
    assert.equal(EXAMPLE_ELEMENTS.path, '../data/trajectories/bennu-2021-01-01.elements');
    const files = { 'bennu-2021-01-01.elements': BENNU_TEXT, 'juno-earth-flyby-2013.csv': JUNO };
    const source = filesSource(files);
    const h = createHarness('scientific', undefined, { eph: EPH, source });
    h.click('traj_example_elements');
    await tick();
    assert.deepEqual(source.fetched, ['https://example.org/data/trajectories/bennu-2021-01-01.elements']);
    h.run('date 2021-01-01T00:00'); h.run('goto Bennu');
    const link = h.run('link').trim();
    assert.equal(link, 'https://example.org/app/solarsystem.html?mode=scientific&date=2021-01-01T00%3A00%3A00Z&body=Bennu&elements=%2Fdata%2Ftrajectories%2Fbennu-2021-01-01.elements');
    // Reopen from the link: the page loads ?elements= with the same function.
    const params = new URL(link).searchParams;
    const again = createHarness('scientific', undefined, { eph: EPH, source: filesSource(files) });
    await again.controller.loadTrajectoryUrl(params.get('elements'));
    again.run('date ' + params.get('date').replace(/Z$/, '')); again.run('goto ' + params.get('body'));
    assert.equal(again.run('link').trim(), link);
    assert.deepEqual(again.controller.trajectoryInfo().lines, h.controller.trajectoryInfo().lines);
    assert.equal(sceneLink('https://example.org/a.html', { mode: 'normal', elements: '/e.elements' }), 'https://example.org/a.html?mode=normal&elements=%2Fe.elements');
    // A trajectory file loaded afterwards replaces it, is labeled imported and links with trajectory=.
    h.click('traj_example');
    await tick();
    h.run('date 2013-10-09T19:20'); h.run('goto Juno');
    assert.equal(h.scene.getObjectByName('Bennu'), undefined);
    assert.match(h.controller.trajectoryInfo().brief, /^Juno \(spacecraft\) · imported/);
    assert.equal(h.controller.trajectoryInfo().propagated, false);
    assert.match(h.run('link'), /&trajectory=%2Fdata%2Ftrajectories%2Fjuno-earth-flyby-2013\.csv$/);
});

check('switching skins with the propagated object selected keeps the path, body, camera and time', async () => {
    const h = createHarness('normal', undefined, { eph: EPH, source: filesSource({}, bennu) });
    await h.run('load xyz');
    h.run('date 2021-01-05T12:00'); h.run('goto Bennu');
    const { mode: _m, ...before } = h.state();
    const lines = h.controller.trajectoryInfo().lines;
    h.run('mode scientific'); h.click('mode_normal'); h.click('mode_scientific');
    const { mode, ...after } = h.state();
    assert.equal(mode, 'scientific');
    assert.deepEqual(after, before);
    assert.equal(before.selected, 'Bennu');
    assert.ok(h.scene.getObjectByName('Bennu path'));
    assert.deepEqual(h.controller.trajectoryInfo().lines, lines);
});

check('an elements file with errors adds nothing and keeps the loaded trajectory', async () => {
    const broken = { name: 'broken.elements', text: BENNU_TEXT.replace(/^# GM: .*\n/m, '') };
    const h = createHarness('normal', undefined, { eph: EPH, source: filesSource({}, juno, broken) });
    await h.run('load xyz');
    const out = await h.run('load xyz');
    assert.match(out, /^\r\n Not loaded: broken\.elements has \d+ errors?; nothing was plotted\./);
    assert.match(out, /GM/);
    assert.match(out, /The trajectory already loaded \(Juno \(spacecraft\) · imported\) is unchanged\./);
    assert.ok(h.scene.getObjectByName('Juno'));
    assert.equal(h.scene.getObjectByName('Bennu'), undefined);
});

let failures = 0;
for (const [name, fn] of checks) {
    try { await fn(); console.log(`  ok   ${name}`); }
    catch (e) { failures++; console.log(`  FAIL ${name}: ${e.message}`); }
}
console.log(failures ? `${failures} command check(s) failed` : 'Command checks passed');
process.exit(failures ? 1 : 0);
