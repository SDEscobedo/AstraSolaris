// JavaScript target tests: golden output, and the emitted module's behavior.
//
//   node --test test/javascript.test.mjs          (part of pnpm test)
//   UPDATE_GOLDEN=1 node --test test/javascript.test.mjs   rewrites test/golden/*.js after a
//                                                          deliberate change to the output
//
// The round trip against the Solar System model's command controller is in
// apps/solarsystem/scripts/verify-scripts.mjs.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile, readdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile, parse, runScript } from '../src/index.mjs';

const GOLDEN = join(dirname(fileURLToPath(import.meta.url)), 'golden');

/** Import emitted code as an ES module. */
const load = (code) => import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));

/** A model that records each line and answers it, after a delay for `load xyz`. */
function recorder() {
    const log = [];
    return {
        log,
        execute(text) {
            log.push(['execute', text]);
            const answer = '\r\n answer to ' + text;
            if (text === 'load xyz') return new Promise((resolve) => setTimeout(() => { log.push(['file read']); resolve(answer); }, 20));
            return text === 'clear' ? '' : answer;
        }
    };
}

test('golden: each test/golden/*.astra compiles to its .js', async () => {
    const sources = (await readdir(GOLDEN)).filter((f) => f.endsWith('.astra')).sort();
    assert.deepEqual(sources, ['empty.astra', 'escapes.astra', 'every-form.astra']);
    for (const file of sources) {
        const code = compile(await readFile(join(GOLDEN, file), 'utf8'), { filename: file });
        const expectedFile = join(GOLDEN, file.replace(/\.astra$/, '.js'));
        if (process.env.UPDATE_GOLDEN) await writeFile(expectedFile, code);
        assert.equal(code, await readFile(expectedFile, 'utf8'), `${file}: output changed (UPDATE_GOLDEN=1 to accept)`);
    }
});

test('the output is deterministic and records the source name, never a path', async () => {
    const source = await readFile(join(GOLDEN, 'every-form.astra'), 'utf8');
    assert.equal(compile(source, { filename: 'every-form.astra' }), compile(source, { filename: 'every-form.astra' }));
    assert.match(compile('approach'), /Source: script\.astra \(1 command\)/);
});

test('the emitted module exports its metadata, its commands and run()', async () => {
    const source = await readFile(join(GOLDEN, 'every-form.astra'), 'utf8');
    const mod = await load(compile(source, { filename: 'every-form.astra' }));
    assert.deepEqual(mod.astra, { language: 'Astra', version: '1.1', profile: 'terminal', compiler: '0.2.0', target: 'javascript', source: 'every-form.astra' });
    const ast = parse(source);
    assert.deepEqual(mod.commands, ast.commands.map((c) => ({ line: c.line, form: c.form, text: c.text, interactive: c.interactive })));
    assert.equal(typeof mod.run, 'function');
    assert.deepEqual(mod.commands.filter((c) => c.interactive).map((c) => c.text), ['load xyz']);
});

test('run() executes every line in order, waiting for each answer (load xyz holds the next line)', async () => {
    const source = await readFile(join(GOLDEN, 'every-form.astra'), 'utf8');
    const mod = await load(compile(source));
    const model = recorder();
    const before = [], seen = [];
    const answers = await mod.run(model, { beforeCommand: (c) => { before.push(c.line); }, onAnswer: (r) => seen.push(r) });
    const lines = source.split('\n').filter(Boolean);
    assert.deepEqual(model.log.filter((e) => e[0] === 'execute').map((e) => e[1]), lines);
    const i = model.log.findIndex((e) => e[0] === 'file read');
    assert.deepEqual(model.log[i - 1], ['execute', 'load xyz']);
    assert.deepEqual(model.log[i + 1], ['execute', 'unload']);
    assert.deepEqual(before, lines.map((_, k) => k + 1));
    assert.deepEqual(seen, answers);
    assert.deepEqual(answers.map((a) => [a.line, a.text]), lines.map((l, k) => [k + 1, l]));
    assert.equal(answers.find((a) => a.text === 'clear').answer, '');
    assert.equal(answers[0].answer, '\r\n answer to mode');
});

test('run() passes lines through unchanged: quotes, backslashes, non-ASCII, template and script text', async () => {
    const source = await readFile(join(GOLDEN, 'escapes.astra'), 'utf8');
    const mod = await load(compile(source));
    const model = recorder();
    await mod.run(model);
    assert.deepEqual(model.log.map((e) => e[1]), source.split('\n').filter(Boolean));
    // Unusual characters in a name stay in string literals and comments, escaped.
    const tricky = 'hide x\u2028y\u0007 */ z';
    const code = compile(tricky);
    assert.doesNotMatch(code, /[\u2028\u0007]/);
    const model2 = recorder();
    await (await load(code)).run(model2);
    assert.deepEqual(model2.log, [['execute', tricky]]);
});

test('a script with no commands compiles to a run() that does nothing', async () => {
    const mod = await load(compile('\n\n'));
    assert.deepEqual(mod.commands, []);
    const model = recorder();
    assert.deepEqual(await mod.run(model), []);
    assert.deepEqual(model.log, []);
});

test('runScript runs a parsed script exactly as the compiled module does', async () => {
    const source = await readFile(join(GOLDEN, 'every-form.astra'), 'utf8');
    const a = recorder(), b = recorder();
    const before = [];
    const compiled = await (await load(compile(source))).run(a);
    const interpreted = await runScript(parse(source), b, { beforeCommand: (c) => { before.push(c.line); } });
    assert.deepEqual(interpreted, compiled);
    assert.deepEqual(b.log, a.log);
    assert.equal(before.length, compiled.length);
});

test('an answer that is an error does not stop the script, as in the terminal', async () => {
    const model = { execute: (t) => (t === 'goto Vulcan' ? '\r\n Object not found.' : '\r\n ok') };
    const answers = await (await load(compile('goto Vulcan\napproach'))).run(model);
    assert.deepEqual(answers.map((a) => a.answer), ['\r\n Object not found.', '\r\n ok']);
});
