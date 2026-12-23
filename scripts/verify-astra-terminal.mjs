#!/usr/bin/env node
// Check that the reference of the terminal, a partial implementation of Astra 1.1, and the terminal
// cannot drift apart (issues #89, #102).
//
//   node scripts/verify-astra-terminal.mjs   (part of pnpm test)
//
//   1. Every command form in the reference's grammar table (docs/astra-terminal.md, "Command
//      forms") is an entry of COMMANDS in apps/solarsystem/src/commands.mjs, and every entry of
//      COMMANDS is in the table, once.
//   2. Every production named in the table is defined in the EBNF grammar.
//   3. The fixed parts of the answers quoted in "Semantics" and "Errors and messages" appear in the
//      terminal's source, so the reference quotes what the terminal prints.
//   4. The example scripts run in the terminal's controller without an error answer.
//   5. The scientific site's /science/terminal/ page is built from the same file and lists every
//      form, and it links the Astra specification.

import assert from 'node:assert/strict';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { COMMANDS, ORBIT_BODIES, createController } from '../apps/solarsystem/src/commands.mjs';
import { parseUtc } from '../apps/solarsystem/src/utc.mjs';
import { normalizeMode } from '../apps/solarsystem/src/mode.mjs';
import { tableUnder } from '../apps/science/src/markdown.mjs';
import { ASTRA_TERMINAL, ASTRA_TERMINAL_PATH } from '../apps/science/src/pages.mjs';
import { EXTERNAL_LINKS } from '../packages/shared/src/sites.mjs';
import * as THREE from '../apps/solarsystem/node_modules/three/build/three.module.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SOLARSYSTEM = join(ROOT, 'apps', 'solarsystem', 'src');
const spec = await readFile(join(ROOT, ASTRA_TERMINAL_PATH), 'utf8');
const unquote = (cell) => cell.replace(/^`|`$/g, '');
const codeSpans = (text) => [...text.matchAll(/`([^`]+)`/g)].map((m) => m[1]);

let failures = 0;
async function check(name, fn) {
    try { await fn(); console.log(`  ok   ${name}`); }
    catch (e) { failures++; console.log(`  FAIL ${name}: ${e.message}`); }
}

const formsTable = tableUnder(spec, /^Command forms$/);

await check('every COMMANDS entry is a form of the grammar, and every form is in COMMANDS', () => {
    assert.ok(formsTable && formsTable.length, 'no "Command forms" table in ' + ASTRA_TERMINAL_PATH);
    const forms = formsTable.map((row) => unquote(row[0]));
    assert.equal(new Set(forms).size, forms.length, 'a form is listed twice');
    const missing = COMMANDS.filter((c) => !forms.includes(c));
    const extra = forms.filter((f) => !COMMANDS.includes(f));
    assert.deepEqual(missing, [], 'in COMMANDS but not in the reference');
    assert.deepEqual(extra, [], 'in the reference but not in COMMANDS');
    assert.deepEqual(ASTRA_TERMINAL.forms, forms, 'the scientific site reads a different list');
});

await check('every production in the table is defined in the EBNF grammar', () => {
    const ebnf = (spec.match(/```ebnf\n([\s\S]*?)```/) || [])[1];
    assert.ok(ebnf, 'no ebnf block');
    const defined = new Set([...ebnf.matchAll(/^([a-z][a-z-]*)\s*=/gm)].map((m) => m[1]));
    for (const row of formsTable) assert.ok(defined.has(row[1]), `${row[0]}: production ${row[1]} is not defined`);
    // Every multi-word fixed form is a terminal of the grammar, written as it is in COMMANDS.
    for (const c of COMMANDS.filter((x) => !/[<[]/.test(x) && !/^(mode|date) /.test(x) && x !== 'mode' && x !== 'date')) {
        const quoted = [...ebnf.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
        const covered = quoted.includes(c) || (/^(hide|show) /.test(c) && quoted.includes(c.slice(5)));
        assert.ok(covered, `${c} is not a terminal of the grammar`);
    }
});

await check('answers quoted in the reference are the terminal\'s own text', async () => {
    const source = (await Promise.all(['commands.mjs', 'astra.js', 'closest-approach.mjs', 'sunspots.mjs']
        .map((f) => readFile(join(SOLARSYSTEM, f), 'utf8')))).join('\n');
    const quoted = [];
    for (const heading of [/^3\. Semantics$/, /^4\. Errors and messages$/]) {
        const rows = tableUnder(spec, heading);
        assert.ok(rows && rows.length, 'no table under ' + heading);
        for (const row of rows) for (const span of codeSpans(row[row.length - 1])) quoted.push(span);
    }
    const missing = [];
    for (const answer of quoted) {
        // Split at placeholders (<name>, …) and check each fixed part that is long enough to be distinctive.
        for (const part of answer.split(/<[^>]+>|…/).map((p) => p.trim()).filter((p) => p.length >= 6)) {
            if (!source.includes(part)) missing.push(part);
        }
    }
    assert.deepEqual(missing, []);
});

function harness() {
    const scene = new THREE.Scene();
    const bodies = { Sun: [0, 0, 0, 696], Earth: [2300, 0, 400, 5], Moon: [2330, 10, 400, 1.4], Mars: [3500, 0, 800, 3],
        Jupiter: [12000, 0, -900, 55], Europa: [12040, 0, -900, 1.2] };
    for (const [name, [x, y, z, r]] of Object.entries(bodies)) {
        const o = new THREE.Object3D();
        o.name = name; o.position.set(x, y, z); o.UserData = { Radius: r };
        scene.add(o);
    }
    for (const b of ORBIT_BODIES) { const o = new THREE.Object3D(); o.name = 'OrbitOf' + b; scene.add(o); }
    scene.updateMatrixWorld(true);
    const camera = new THREE.PerspectiveCamera(60, 1, 0.01, 1e7);
    camera.position.set(0, 100, 300);
    const target = new THREE.Vector3();
    const cameraControls = {
        setTarget(x, y, z) { target.set(x, y, z); },
        getTarget(v) { return v.copy(target); },
        dolly(d) { camera.position.addScaledVector(target.clone().sub(camera.position).normalize(), d); },
        zoom(z) { camera.zoom += z; },
        rotate() {},
        setLookAt(px, py, pz, tx, ty, tz) { camera.position.set(px, py, pz); target.set(tx, ty, tz); },
        zoomTo(z) { camera.zoom = z; },
    };
    let followed = null, mode = 'normal', simMs = Date.UTC(2026, 11, 14);
    return createController({
        scene, camera, cameraControls, escala: 5,
        follow(o) { followed = o; }, followed() { return followed; },
        mode: { get: () => mode, set: (m) => { const n = normalizeMode(m); if (n) mode = n; return n; } },
        clock: { now: () => simMs, set: (ms) => { simMs = ms; }, parse: parseUtc, describe: (ms) => new Date(ms).toISOString() },
        pageHref: () => 'https://example.org/app/solarsystem',
    });
}

await check('the example scripts run without an error answer', () => {
    const scripts = [...spec.matchAll(/```astra\n([\s\S]*?)```/g)].map((m) => m[1]);
    assert.ok(scripts.length >= 2, 'expected the example scripts of section 6');
    const error = /Unknown command|not found|Invalid date|Unknown mode|not available|Choose two/;
    for (const script of scripts) {
        const controller = harness();
        script.split(/\r?\n/).forEach((line, i) => {
            if (line === '') return;
            assert.ok(COMMANDS.some((c) => c === line || c.split(' ')[0] === line.split(' ')[0]), `line ${i + 1}: ${line} is no command`);
            const answer = controller.execute(line);
            assert.ok(typeof answer === 'string' && !error.test(answer), `line ${i + 1}: ${line} -> ${answer}`);
        });
    }
});

await check('/science/terminal/ is built from the reference, lists every form and links the specification', async () => {
    const tmp = await mkdtemp(join(tmpdir(), 'astra-spec-'));
    try {
        execFileSync(process.execPath, [join(ROOT, 'apps', 'science', 'scripts', 'build.mjs'), '--out', tmp], { stdio: 'pipe' });
        const html = await readFile(join(tmp, 'terminal', 'index.html'), 'utf8');
        assert.match(html, /<h1>Astra in the Solar System terminal <span class="status status-available">/);
        assert.ok(html.includes('href="' + EXTERNAL_LINKS.astraSpecification + '"'), 'the page does not link the Astra specification');
        assert.match(html, /partial implementation of <a href="[^"]*\/science\/astra\/">Astra 1\.1<\/a>/);
        assert.ok(html.includes('revision ' + ASTRA_TERMINAL.revision), 'no revision date on the page');
        assert.match(html, /<pre><code class="language-ebnf">/);
        const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        for (const c of COMMANDS) assert.ok(html.includes('<td><code>' + esc(c) + '</code></td>'), 'page does not list ' + c);
        assert.doesNotMatch(html, /status-progress|status-planned/, 'the terminal page shows another status');
        // The reference is not presented as the Astra specification (issue #102).
        assert.doesNotMatch(html, /Astra 1\.0 specification|<h1>[^<]*specification/);
    } finally {
        await rm(tmp, { recursive: true, force: true });
    }
});

console.log(failures ? `${failures} terminal reference check(s) failed` : 'Astra terminal reference checks passed');
process.exit(failures ? 1 : 0);
