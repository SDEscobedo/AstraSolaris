// Command line tests: astra compile, astra check, astra --version.
//
//   node --test test/cli.test.mjs   (part of pnpm test)

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile } from '../src/index.mjs';

const BIN = join(dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'astra.mjs');

/** Run the CLI; resolves to { code, stdout, stderr }. */
function astra(args, cwd) {
    return new Promise((resolve) => {
        execFile(process.execPath, [BIN, ...args], { cwd }, (err, stdout, stderr) => {
            resolve({ code: err ? err.code : 0, stdout, stderr });
        });
    });
}

const dir = await mkdtemp(join(tmpdir(), 'astra-cli-'));
test.after(() => rm(dir, { recursive: true, force: true }));
const GOOD = 'date 2027-01-01\ngoto Jupiter\nload xyz\nclosest Jupiter\n';
const BAD = 'approach\nmode expert\nhide goto Mars\nwarp 9\n';
await writeFile(join(dir, 'good.astra'), GOOD);
await writeFile(join(dir, 'bad.astra'), BAD);

test('astra check: a valid script', async () => {
    const r = await astra(['check', 'good.astra'], dir);
    assert.equal(r.code, 0);
    assert.equal(r.stdout, 'good.astra: valid terminal script (Astra 1.1, terminal profile), 4 commands, 1 interactive (load xyz waits for a file chosen by the user).\n');
    assert.equal(r.stderr, '');
});

test('astra check: errors and warnings in source order, with line and column; exit status 1', async () => {
    const r = await astra(['check', 'bad.astra'], dir);
    assert.equal(r.code, 1);
    assert.equal(r.stdout, '');
    assert.equal(r.stderr, [
        'bad.astra:2:6: Unknown mode. Use: mode normal, or mode scientific',
        'bad.astra:3:6: warning: The object name "goto Mars" contains "goto": the terminal runs this line as goto, not as hide (terminal reference, section 5).',
        'bad.astra:4:1: Unknown command <<warp 9>>',
        'bad.astra: 2 errors; nothing compiled.',
        ''
    ].join('\n'));
});

test('astra compile: to standard output, the same text as compile()', async () => {
    const r = await astra(['compile', 'good.astra'], dir);
    assert.equal(r.code, 0);
    assert.equal(r.stdout, compile(GOOD, { filename: 'good.astra' }));
    const t = await astra(['compile', '--target', 'javascript', 'good.astra'], dir);
    assert.equal(t.stdout, r.stdout);
    const t2 = await astra(['compile', 'good.astra', '--target=javascript'], dir);
    assert.equal(t2.stdout, r.stdout);
});

test('astra compile -o: writes the module; the file name, not the path, is recorded', async () => {
    const r = await astra(['compile', join(dir, 'good.astra'), '-o', 'good.js'], dir);
    assert.equal(r.code, 0);
    assert.equal(r.stdout, '');
    assert.equal(await readFile(join(dir, 'good.js'), 'utf8'), compile(GOOD, { filename: 'good.astra' }));
    assert.doesNotMatch(await readFile(join(dir, 'good.js'), 'utf8'), new RegExp(dir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
});

test('astra compile: a script with errors writes nothing', async () => {
    const r = await astra(['compile', 'bad.astra', '-o', 'bad.js'], dir);
    assert.equal(r.code, 1);
    await assert.rejects(readFile(join(dir, 'bad.js')));
});

test('astra compile: unavailable targets, usage errors and unreadable files exit with 2', async () => {
    const py = await astra(['compile', 'good.astra', '--target', 'python'], dir);
    assert.equal(py.code, 2);
    assert.match(py.stderr, /target "python" is not available in the terminal script compiler 0\.2\.0\. Available: javascript\./);
    for (const args of [[], ['frobnicate'], ['compile'], ['check', 'good.astra', '-o', 'x.js'], ['compile', 'a.astra', 'b.astra'], ['compile', '--fast', 'good.astra']]) {
        const r = await astra(args, dir);
        assert.equal(r.code, 2, args.join(' '));
        assert.match(r.stderr, /Usage:/, args.join(' '));
    }
    const missing = await astra(['check', 'missing.astra'], dir);
    assert.equal(missing.code, 2);
    assert.match(missing.stderr, /cannot read missing\.astra: ENOENT/);
});

test('astra --version and help', async () => {
    assert.deepEqual(await astra(['--version'], dir), { code: 0, stdout: '0.2.0\n', stderr: '' });
    const help = await astra(['help'], dir);
    assert.equal(help.code, 0);
    assert.match(help.stdout, /^Terminal script compiler 0\.2\.0 \(Solar System terminal, a partial implementation of Astra 1\.1\)/);
    assert.match(help.stdout, /Targets: javascript\.\nThe full Astra compiler is designed at https:\/\/github\.com\/SDEscobedo\/astra-compiler\./);
});
