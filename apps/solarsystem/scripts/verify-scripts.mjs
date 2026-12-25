#!/usr/bin/env node
// Check terminal scripts in the model (issues #90, #103): the terminal script compiler's output against the command
// controller the terminal uses.
//
//   node scripts/verify-scripts.mjs   (part of pnpm test)
//
//   1. Round trip: each sample script in data/scripts/ and the compiler's every-form golden script
//      are run three ways against a fresh controller with a stub scene: typed line by line into the
//      terminal session, through the compiled module's run(), and through ?script= (the page's
//      runner, src/script-runner.mjs, for both the source and the compiled file). Every way gives
//      the same answers and leaves the same state: mode, selected body, camera, target, zoom,
//      simulation time, visibility of every object, display hooks called and loaded trajectory.
//   2. data/scripts/jupiter-system.js is the current compiler's output for jupiter-system.astra.
//   3. ?script= runs only same-origin files, runs nothing from a source with errors or a module that
//      is not a compiled Astra script, waits for the scene before every line, and reports failures.
//   4. The page wires ?script= to the runner and shows the run in the Scientific panel, and the code
//      bundled into the page (compiler and runner) has no Node or DOM globals and no ES2020 syntax.
//
// No browser or network is used; the browser check of ?script= is done on the deploy.

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { compile, parse } from '@astra-solaris/compiler';
import { createController, ORBIT_BODIES } from '../src/commands.mjs';
import { createTerminalSession } from '../src/terminal.mjs';
import { runScriptUrl, scriptKind, answerLine, SCRIPT_PARAM } from '../src/script-runner.mjs';
import { parseUtc } from '../src/utc.mjs';
import { normalizeMode } from '../src/mode.mjs';
import { loadEphemerides } from '../src/ephemeris.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const REPO = join(ROOT, '..', '..');
const SCRIPTS = join(ROOT, 'data', 'scripts');
const PAGE = 'https://example.org/app/solarsystem.html?mode=scientific';

const EPH = await loadEphemerides(async (f) => JSON.parse(await readFile(join(ROOT, 'data', 'horizons', f), 'utf8')));
const JUNO = await readFile(join(ROOT, 'test', 'fixtures', 'trajectory', 'juno-earth-flyby-2013.csv'), 'utf8');
const UNITS_PER_AU = 23454.8 * 5;   // the scene's scale in src/astra.js

// `date now` reads the computer's clock: fix it, so that every run gives the same time.
const FIXED_NOW = Date.UTC(2026, 11, 14, 12, 0, 0);
Date.now = () => FIXED_NOW;

const BODIES = { Sun: [0, 0, 0, 696], Mercury: [900, 0, 100, 2], Venus: [1500, 0, -300, 5], Earth: [2300, 0, 400, 5],
    Moon: [2330, 10, 400, 1.4], Mars: [3500, 0, 800, 3], Phobos: [3503, 0, 801, 0.01], Jupiter: [12000, 0, -900, 55],
    Io: [12030, 2, -900, 1.4], Europa: [12048, 3, -905, 1.2], Saturn: [21000, 0, 1500, 47], Uranus: [40000, 0, -2000, 20],
    Neptune: [60000, 0, 3000, 19] };

/** A model of the page: scene, camera, camera controls that act at once, clock, mode and hooks. */
function createModel() {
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
        setTarget(x, y, z) { target.set(x, y, z); },
        getTarget(v) { return v.copy(target); },
        getPosition(v) { return v.copy(camera.position); },
        dolly(d) { camera.position.addScaledVector(target.clone().sub(camera.position).normalize(), d); },
        zoom(z) { camera.zoom += z; },
        rotate(az) {
            const off = camera.position.clone().sub(target);
            off.applyAxisAngle(new THREE.Vector3(0, 1, 0), -az);
            camera.position.copy(target).add(off);
        },
        setLookAt(px, py, pz, tx, ty, tz) { camera.position.set(px, py, pz); target.set(tx, ty, tz); },
        zoomTo(z) { camera.zoom = z; }
    };
    let followed = null, mode = 'normal', simMs = Date.UTC(2026, 11, 10, 0, 0, 0);
    const hooks = [];
    const lens = { auto: true, ev: 15, setAuto() { this.auto = true; }, lock() { this.auto = false; }, set(v) { this.auto = false; this.ev = v; } };
    const controller = createController({
        scene, camera, cameraControls, escala: 5, sceneUnitsPerAu: UNITS_PER_AU,
        ephemerides: () => EPH,
        trajectorySource: { pick: () => Promise.resolve({ name: 'juno-earth-flyby-2013.csv', text: JUNO }), fetch: () => Promise.reject(new Error('no network')) },
        createLabel: () => new THREE.Object3D(),
        clearFollow: () => { followed = null; },
        pageHref: () => PAGE,
        follow: (o) => { followed = o; },
        followed: () => followed,
        mode: { get: () => mode, set: (n) => { const m = normalizeMode(n); if (m) mode = m; return m; } },
        clock: { now: () => simMs, set: (ms) => { simMs = ms; }, parse: parseUtc, describe: (ms) => new Date(ms).toISOString() },
        positionStatus: () => ({ status: 'tabulated', notes: [] }),
        hooks: Object.assign({ exposure: () => lens }, Object.fromEntries(['postProcessing', 'solarFilter', 'sunspotFilter', 'venusAtmosphere', 'referenceSphere', 'splineEditor']
            .map((h) => [h, (...a) => {
                hooks.push([h, ...a]);
                if (h === 'referenceSphere') { const o = new THREE.Object3D(); o.name = 'reference sphere'; scene.add(o); }
            }])))
    });
    const state = () => {
        const visible = {};
        scene.traverse((o) => { if (o.name) visible[o.name] = o.visible; });
        const info = controller.trajectoryInfo();
        return { ...controller.sceneState(), visible, hooks: hooks.slice(), exposure: [lens.auto, lens.ev], trajectory: info.loaded ? info.name || true : null };
    };
    return { controller, state };
}

/** Type each line into the terminal session, waiting for its answer, as a person would. */
async function typed(source) {
    const m = createModel();
    const out = [];
    let pending = null;
    const session = createTerminalSession({ write: (t) => out.push(t) }, (line) => { pending = Promise.resolve(m.controller.execute(line)); return pending; });
    session.start();
    const answers = [];
    for (const line of source.split(/\r?\n/)) {
        if (!line) continue;
        session.paste(line);
        session.key('', 13);
        answers.push(String((await pending) == null ? '' : await pending));
        await new Promise((r) => setImmediate(r));   // the session prints the answer and the prompt
    }
    return { answers, state: m.state(), terminal: out.join('') };
}

const loadModule = (code) => import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));

async function compiled(source, name) {
    const m = createModel();
    const mod = await loadModule(compile(source, { filename: name }));
    const results = await mod.run(m.controller);
    return { answers: results.map((r) => r.answer), state: m.state() };
}

/** Through the page's runner, as ?script=<path> would run it. */
async function viaParam(source, name, kind) {
    const m = createModel();
    const settled = [];
    let executed = 0;
    const final = await runScriptUrl('../data/scripts/' + name, {
        pageHref: PAGE,
        fetchText: (url) => { assert.equal(url, 'https://example.org/data/scripts/' + name); return Promise.resolve(source); },
        importModule: (url) => { assert.equal(url, 'https://example.org/data/scripts/' + name); return loadModule(compile(source, { filename: name.replace(/\.m?js$/, '.astra') })); },
        execute: (line) => { executed++; return m.controller.execute(line); },
        settle: () => { settled.push(executed); return Promise.resolve(); }
    });
    assert.equal(final.status, 'done', final.message);
    assert.equal(final.kind, kind);
    assert.equal(final.path, '/data/scripts/' + name);
    assert.equal(final.compiler, '0.3.0');
    assert.equal(final.spec, '1.1');
    assert.equal(final.total, final.results.length);
    assert.match(final.message, new RegExp(`^Ran ${final.total} of ${final.total} command`));
    // The page waited for the scene before each line, never between a line and its answer.
    assert.deepEqual(settled, final.results.map((_, i) => i));
    return { answers: final.results.map((r) => r.answer), state: m.state() };
}

const checks = [];
const check = (name, fn) => checks.push([name, fn]);

const SAMPLES = ['moon-phase.astra', 'jupiter-system.astra'];
const GOLDEN = join(REPO, 'packages', 'compiler', 'test', 'golden', 'every-form.astra');

for (const file of [...SAMPLES.map((f) => join(SCRIPTS, f)), GOLDEN]) {
    const name = file.split('/').pop();
    check(`round trip: ${name} typed, compiled and run with ?script= leave the same state and answers`, async () => {
        const source = await readFile(file, 'utf8');
        const lines = parse(source).commands.length;
        const t = await typed(source);
        const c = await compiled(source, name);
        const p = await viaParam(source, name, 'astra');
        const j = await viaParam(source, name.replace(/\.astra$/, '.js'), 'javascript');
        assert.equal(t.answers.length, lines);
        for (const [label, run] of [['compiled run()', c], ['?script= source', p], ['?script= compiled', j]]) {
            assert.deepEqual(run.answers, t.answers, `${name}: answers of ${label}`);
            assert.deepEqual(run.state, t.state, `${name}: state after ${label}`);
        }
        // Every answer was printed in the terminal, in order.
        let at = 0;
        for (const a of t.answers) { const i = t.terminal.indexOf(a, at); assert.ok(i >= at, a); at = i + a.length; }
        // The script did something: no line was an unknown command or an error.
        for (const a of t.answers) assert.doesNotMatch(a, /Unknown command|not found|Invalid date|Unknown mode|is not available here/, `${name}: ${a}`);
    });
}

check('round trip states differ from a fresh model (the scripts change the scene)', async () => {
    const fresh = createModel().state();
    for (const f of SAMPLES) {
        const t = await typed(await readFile(join(SCRIPTS, f), 'utf8'));
        assert.notDeepEqual(t.state, fresh, f);
        assert.ok(t.state.selected, f);
    }
    const all = await typed(await readFile(GOLDEN, 'utf8'));
    assert.equal(all.state.mode, 'scientific');
    assert.equal(all.state.simMs, Date.UTC(2030, 5, 1));
    assert.deepEqual(all.state.hooks.map((h) => h[0]), ['postProcessing', 'postProcessing', 'solarFilter', 'solarFilter', 'sunspotFilter', 'sunspotFilter', 'splineEditor', 'splineEditor', 'referenceSphere', 'venusAtmosphere', 'venusAtmosphere']);
    assert.deepEqual(all.state.exposure, [false, 12]);
    assert.match(all.answers[49], /^\r\n Loaded /);
    assert.match(all.answers[50], /Unloaded/);
});

check('data/scripts/jupiter-system.js is the compiler\'s output for jupiter-system.astra', async () => {
    const source = await readFile(join(SCRIPTS, 'jupiter-system.astra'), 'utf8');
    assert.equal(await readFile(join(SCRIPTS, 'jupiter-system.js'), 'utf8'), compile(source, { filename: 'jupiter-system.astra' }),
        'run: pnpm astra compile apps/solarsystem/data/scripts/jupiter-system.astra -o apps/solarsystem/data/scripts/jupiter-system.js');
    // The committed module runs like its source.
    const m = createModel(), n = createModel();
    await (await loadModule(await readFile(join(SCRIPTS, 'jupiter-system.js'), 'utf8'))).run(m.controller);
    for (const c of parse(source).commands) await n.controller.execute(c.text);
    assert.deepEqual(m.state(), n.state());
});

check('?script= runs only files from the page\'s origin', async () => {
    for (const href of ['https://evil.example/x.js', '//evil.example/x.astra', 'data:text/javascript,export const astra={}', 'http://example.org/data/scripts/moon-phase.astra']) {
        let touched = 0;
        const s = await runScriptUrl(href, { pageHref: PAGE, fetchText: () => { touched++; }, importModule: () => { touched++; }, execute: () => { touched++; } });
        assert.equal(s.status, 'refused', href);
        assert.match(s.message, /is not on this site\. Only scripts from the same origin are run; nothing was run\./);
        assert.equal(touched, 0, href);
    }
    const bad = await runScriptUrl('http://[', { pageHref: PAGE, execute: () => { throw new Error('ran'); } });
    assert.equal(bad.status, 'refused');
});

check('?script= runs nothing from a source with errors, and lists them with line and column', async () => {
    let executed = 0;
    const updates = [];
    const s = await runScriptUrl('/data/scripts/broken.astra', {
        pageHref: PAGE, fetchText: () => Promise.resolve('goto Mars\nwarp 9\ndate 2030-13-01\n'),
        execute: () => { executed++; }, onUpdate: (st) => updates.push(st.status)
    });
    assert.equal(executed, 0);
    assert.equal(s.status, 'invalid');
    assert.equal(s.message, '/data/scripts/broken.astra has 2 errors; nothing was run.');
    assert.deepEqual(s.errors, ['2:1: Unknown command <<warp 9>>', '3:6: Invalid date. Use: date YYYY-MM-DD[THH:MM[:SS]] (UTC), or date now']);
    assert.equal(updates[updates.length - 1], 'invalid');
});

check('?script= runs only modules compiled by the terminal script compiler for the terminal profile of Astra 1.1', async () => {
    let executed = 0;
    const env = (mod) => ({ pageHref: PAGE, importModule: () => Promise.resolve(mod), execute: () => { executed++; } });
    const notAstra = await runScriptUrl('/x.js', env({ run: () => { executed++; } }));
    assert.equal(notAstra.status, 'invalid');
    assert.match(notAstra.message, /is not a script compiled by the terminal script compiler/);
    const future = await runScriptUrl('/x.mjs', env({ astra: { language: 'Astra', version: '2.0', compiler: '9.0.0' }, commands: [], run: () => { executed++; } }));
    assert.equal(future.status, 'invalid');
    assert.match(future.message, /was compiled for Astra 2\.0; this model runs the terminal profile of Astra 1\.1/);
    // A module for the whole language (no terminal profile) is not the terminal's.
    const full = await runScriptUrl('/x.mjs', env({ astra: { language: 'Astra', version: '1.1', compiler: '9.0.0' }, commands: [], run: () => { executed++; } }));
    assert.equal(full.status, 'invalid');
    assert.match(full.message, /was compiled for Astra 1\.1; this model runs the terminal profile of Astra 1\.1/);
    assert.equal(executed, 0);
});

check('?script= reports a file that cannot be read and a line that throws', async () => {
    const missing = await runScriptUrl('/data/scripts/none.astra', { pageHref: PAGE, fetchText: () => Promise.reject(new Error('HTTP 404')), execute: () => '' });
    assert.equal(missing.status, 'failed');
    assert.equal(missing.message, 'Could not run /data/scripts/none.astra: HTTP 404. Lines run before the failure: 0.');
    const m = createModel();
    const s = await runScriptUrl('/s.astra', { pageHref: PAGE, fetchText: () => Promise.resolve('goto Mars\nclear\naway'),
        execute: (line) => { if (line === 'clear') throw new Error('boom'); return m.controller.execute(line); } });
    assert.equal(s.status, 'failed');
    assert.equal(s.results.length, 1);
    assert.match(s.message, /boom\. Lines run before the failure: 1\./);
});

check('script kinds and answer lines', () => {
    assert.equal(SCRIPT_PARAM, 'script');
    for (const [p, k] of [['/a.js', 'javascript'], ['/a.MJS', 'javascript'], ['/a.astra', 'astra'], ['/a.txt', 'astra'], ['/a.json', 'astra']]) assert.equal(scriptKind(p), k, p);
    assert.equal(answerLine('\r\n Loaded x\r\n  frame: a\r\n  units: b'), 'Loaded x frame: a units: b');
    assert.equal(answerLine(undefined), '');
});

check('the page runs ?script= through the runner and shows it in the Scientific panel', async () => {
    const js = await readFile(join(ROOT, 'src', 'astra.js'), 'utf8');
    assert.match(js, /import \{ runScriptUrl, SCRIPT_PARAM, answerLine \} from '\.\/script-runner\.mjs';/);
    assert.match(js, /execute: function \(line\) \{ return controller\.execute\(line\); \}/);
    assert.match(js, /settle: WaitForScene/);
    assert.match(js, /trajectoryLoaded\.then\(StartScript, StartScript\)/);
    const html = await readFile(join(ROOT, 'app', 'solarsystem.html'), 'utf8');
    const section = html.match(/<div id="script_section"[^>]*>/)[0];
    assert.match(section, /class="sci-only"/);
    for (const id of ['script_name', 'script_status', 'script_results', 'script_errors']) assert.match(html, new RegExp(`id="${id}"`));
});

check('the code bundled into the page has no Node or DOM globals and no ES2020 syntax', async () => {
    const files = ['packages/compiler/src/index.mjs', 'packages/compiler/src/parser.mjs', 'packages/compiler/src/javascript.mjs',
        'packages/compiler/src/version.mjs', 'apps/solarsystem/src/script-runner.mjs'];
    for (const f of files) {
        const code = (await readFile(join(REPO, f), 'utf8')).replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
        assert.ok(!/\b(?:process|require|Buffer|window|document|globalThis|fetch)\b/.test(code), f);
        assert.ok(!/\?\.|\?\?/.test(code), `${f}: optional chaining or nullish coalescing`);
        assert.ok(!/catch\s*\{/.test(code), `${f}: optional catch binding`);
    }
});

let failures = 0;
for (const [name, fn] of checks) {
    try {
        await fn();
        console.log(`ok   ${name}`);
    } catch (err) {
        failures++;
        console.log(`FAIL ${name}\n     ${err.message.split('\n').join('\n     ')}`);
    }
}
console.log(failures ? `\n${failures} check(s) failed` : '\nAll script checks passed');
process.exit(failures ? 1 : 0);
