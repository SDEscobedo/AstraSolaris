// Parser tests: every form and production of the terminal reference (docs/astra-terminal.md), its lexical rules,
// scripts, and every error the compiler reports.
//
//   node --test test/parser.test.mjs   (part of pnpm test)

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse, check, compile, AstraSyntaxError, FORMS, MESSAGES, parseDate, VERSION, SUPPORTED_SPEC } from '../src/index.mjs';
import { COMMANDS } from '../../../apps/solarsystem/src/commands.mjs';
import { parseUtc } from '../../../apps/solarsystem/src/utc.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..', '..');
const SPEC = await readFile(join(ROOT, 'docs', 'astra-terminal.md'), 'utf8');

/** The one command of a one-line script. */
const one = (line) => parse(line).commands[0];
/** The errors of a script ([] when it parses). */
const errorsOf = (source) => check(source).errors;
const errorOf = (line) => {
    const e = errorsOf(line);
    assert.equal(e.length, 1, `expected one error for ${JSON.stringify(line)}, got ${JSON.stringify(e)}`);
    return e[0];
};

// One conforming line for every form, with the arguments the parser must find (name, value, column).
const SAMPLES = {
    'mode': ['mode', []],
    'mode normal': ['mode normal', [['mode', 'normal', 6]]],
    'mode scientific': ['mode scientific', [['mode', 'scientific', 6]]],
    'date': ['date', []],
    'date now': ['date now', []],
    'date YYYY-MM-DD[THH:MM[:SS]]': ['date 2030-06-01T12:30:15', [['date', '2030-06-01T12:30:15', 6]]],
    'link': ['link', []],
    'goto <object>': ['goto Mars', [['object', 'Mars', 6]]],
    'jump to <object>': ['jump to Europa', [['object', 'Europa', 9]]],
    'target <object>': ['target Juno', [['object', 'Juno', 8]]],
    'view <object> from <object>': ['view Moon from Earth', [['target', 'Moon', 6], ['observer', 'Earth', 16]]],
    'hide <object>': ['hide reference sphere', [['object', 'reference sphere', 6]]],
    'show <object>': ['show Phobos', [['object', 'Phobos', 6]]],
    'exposure <EV>': ['exposure -3.5', [['ev', '-3.5', 10]]],
    'closest <object>': ['closest Earth', [['object', 'Earth', 9]]]
};

test('the forms are the terminal\'s COMMANDS, in the same order', () => {
    assert.deepEqual(FORMS.map((f) => f.form), COMMANDS);
});

test('every form parses to itself, with its production and arguments', () => {
    for (const { form, production } of FORMS) {
        const [line, args] = SAMPLES[form] || [form, []];
        const node = one(line);
        assert.equal(node.type, 'Command');
        assert.equal(node.form, form, line);
        assert.equal(node.production, production, line);
        assert.equal(node.text, line);
        assert.equal(node.line, 1);
        assert.equal(node.column, 1);
        assert.equal(node.endColumn, line.length + 1);
        assert.equal(node.interactive, form === 'load xyz', line);
        assert.deepEqual(node.args.map((a) => [a.name, a.value, a.column]), args, line);
        for (const a of node.args) assert.equal(a.line, 1);
    }
});

test('every production is a rule of the specification\'s EBNF grammar', () => {
    const ebnf = SPEC.match(/```ebnf\n([\s\S]*?)```/)[1];
    const defined = new Set([...ebnf.matchAll(/^([a-z-]+)\s*=/gm)].map((m) => m[1]));
    for (const { form, production } of FORMS) {
        if (production === 'command') assert.match(ebnf, new RegExp(`"${form}"`), form);
        else assert.ok(defined.has(production), `${form}: ${production}`);
    }
});

test('the specification\'s example scripts parse', () => {
    const examples = [...SPEC.matchAll(/```astra\n([\s\S]*?)```/g)].map((m) => m[1]);
    assert.ok(examples.length >= 2);
    for (const source of examples) assert.ok(parse(source).commands.length > 0);
});

test('lexical rule 2: keywords are lower case and exact', () => {
    for (const line of ['Goto Mars', 'APPROACH', 'Link', 'Hide orbits', 'load XYZ', 'Clear']) {
        assert.deepEqual(errorOf(line), { line: 1, column: 1, message: MESSAGES.unknownCommand(line) });
    }
});

test('lexical rule 3: one space between tokens; spaces are significant except for the listed forms', () => {
    for (const line of ['approach ', ' approach', 'goto  Mars', 'goto Mars ', 'jump  to Mars', 'post  processor on',
        'view Moon  from Earth', 'view Moon from Earth ', ' hide Mars', 'load  xyz', 'clear ']) {
        assert.equal(errorOf(line).message, MESSAGES.unknownCommand(line), line);
    }
    // `hide orbits ` is the object "orbits " (the rest of the line), not the orbit lines.
    assert.equal(one('hide orbits ').form, 'hide <object>');
    assert.equal(one('hide orbits ').args[0].value, 'orbits ');
    // The orbit category forms are fixed forms (issue #182); with another word or spacing they are an object name.
    assert.equal(one('hide dwarf planet orbits').form, 'hide dwarf planet orbits');
    assert.equal(one('show comet orbits').args.length, 0);
    assert.equal(one('hide asteroids orbits').form, 'hide <object>');
    assert.equal(one('hide planet orbits ').form, 'hide <object>');
    // mode, date and closest: spaces around the argument are ignored.
    assert.equal(one('mode   scientific  ').form, 'mode scientific');
    assert.equal(one('mode   scientific  ').args[0].column, 8);
    assert.equal(one('mode   ').form, 'mode');
    assert.equal(one('date  2030-06-01 ').args[0].value, '2030-06-01');
    assert.equal(one('date   now ').form, 'date now');
    assert.equal(one('date ').form, 'date');
    assert.equal(one('closest   Earth  ').args[0].value, 'Earth');
    assert.equal(one('closest   Earth  ').args[0].column, 11);
    // link and unload: spaces before and after the keyword are ignored.
    for (const line of [' link', 'link  ', '  link  ']) assert.equal(one(line).form, 'link');
    for (const line of [' unload', 'unload ', ' unload ']) assert.equal(one(line).form, 'unload');
    // Only U+0020 counts as a space.
    assert.equal(errorOf('mode\tscientific').message, MESSAGES.unknownCommand('mode\tscientific'));
    assert.equal(errorOf('link\t').message, MESSAGES.unknownCommand('link\t'));
});

test('lexical rule 4: mode names are case-insensitive, object names are kept as written', () => {
    assert.equal(one('mode Scientific').form, 'mode scientific');
    assert.equal(one('mode NORMAL').form, 'mode normal');
    assert.equal(one('mode NORMAL').args[0].value, 'NORMAL');
    assert.equal(one('goto mars').args[0].value, 'mars');
    assert.equal(one('goto artemis ii LAUNCH').form, 'goto Artemis II Launch');
    for (const line of ['Goto Artemis II Launch', 'goto Artemis II', 'goto Artemis II Launch ']) errorOf(line);
});

test('lexical rule 5: there are no comments', () => {
    for (const line of ['# a comment', '// a comment', '#goto Mars']) {
        assert.equal(errorOf(line).message, MESSAGES.unknownCommand(line));
    }
});

test('lexical rule 6: names are one token in goto, jump to, target and view, the rest of the line in hide, show and closest', () => {
    for (const line of ['goto reference sphere', 'jump to Big Moon', 'target a b', 'view Big Moon from Earth']) {
        assert.equal(errorOf(line).message, MESSAGES.unknownCommand(line), line);
    }
    assert.equal(one('show reference sphere').args[0].value, 'reference sphere');
    assert.equal(one('closest Ida and Dactyl').args[0].value, 'Ida and Dactyl');
    // Names keep any character but the space, including non-ASCII ones.
    assert.equal(one('goto Ganymède').args[0].value, 'Ganymède');
    assert.equal(one('view 𝒳 from Earth').args[1].column, 13);   // columns count characters
    assert.equal(one('view a from from').args[1].value, 'from');
});

test('lexical rule 7: dates', () => {
    const valid = ['2030-06-01', '2030-06-01T12:00', '2030-06-01 12:00', '2030-06-01T12:00:30', '2030-06-01T12:00:30.125',
        '2030-06-01T12:00Z', '2030-06-01Z', '+012025-01-01', '-000500-01-01T06:00', '+2030-06-01', '1900-01-01'];
    const invalid = ['2030-6-1', '2030-13-01', '2030-06-32', '30-06-01', '2030-06-01T12', '2030-06-01T1:00', '2030/06/01',
        '2030-06-01T12:00:30.', 'tomorrow', 'Now', '2030-06-01T12:00+02:00', '1234567-01-01', '2030-06-01T25:00'];
    for (const d of valid) {
        const node = one('date ' + d);
        assert.equal(node.form, 'date YYYY-MM-DD[THH:MM[:SS]]', d);
        assert.equal(node.args[0].value, d);
    }
    for (const d of invalid) assert.deepEqual(errorOf('date ' + d), { line: 1, column: 6, message: MESSAGES.invalidDate }, d);
    // The compiler reads dates as the model's clock does (apps/solarsystem/src/utc.mjs).
    for (const d of [...valid, ...invalid, '2030-02-30', '+275760-09-13', '+275760-09-14']) {
        assert.ok(Object.is(parseDate(d), parseUtc(d)), d);
    }
    assert.equal(parseDate('2030-06-01T12:00'), Date.UTC(2030, 5, 1, 12, 0));
    assert.equal(parseDate('-000500-01-01'), Date.parse('-000500-01-01T00:00:00Z'));
});

test('scripts: LF or CRLF, empty lines skipped, line numbers kept, byte order mark ignored', () => {
    const script = parse('﻿mode scientific\r\n\r\ndate 2030-06-01\n\nview Moon from Earth\r\nlink\n');
    assert.equal(script.type, 'Script');
    assert.equal(script.language, 'Astra');
    assert.equal(script.version, SUPPORTED_SPEC);
    assert.equal(SUPPORTED_SPEC, '1.1');
    assert.equal(script.profile, 'terminal');
    assert.deepEqual(script.commands.map((c) => [c.line, c.form]),
        [[1, 'mode scientific'], [3, 'date YYYY-MM-DD[THH:MM[:SS]]'], [5, 'view <object> from <object>'], [6, 'link']]);
    assert.equal(script.commands[0].text, 'mode scientific');
    assert.equal(parse('').commands.length, 0);
    assert.equal(parse('\n\n').commands.length, 0);
    // A line of spaces is not empty, and a lone CR stays in the line.
    assert.deepEqual(errorsOf('approach\n  \naway'), [{ line: 2, column: 1, message: MESSAGES.unknownCommand('  ') }]);
    assert.equal(errorOf('approach\r').message, MESSAGES.unknownCommand('approach\r'));
});

test('errors: every error of section 4 the compiler can detect, with line and column', () => {
    const source = ['mode expert', 'date 2030-13-01', 'view Moon from Moon', 'closest', 'closest   ', 'warp 9', 'hide ', 'goto', 'view Moon from'].join('\n');
    assert.deepEqual(errorsOf(source), [
        { line: 1, column: 6, message: 'Unknown mode. Use: mode normal, or mode scientific' },
        { line: 2, column: 6, message: 'Invalid date. Use: date YYYY-MM-DD[THH:MM[:SS]] (UTC), or date now' },
        { line: 3, column: 16, message: 'Choose two different objects.' },
        { line: 4, column: 8, message: 'Use: closest <body>, for example closest Earth.' },
        { line: 5, column: 11, message: 'Use: closest <body>, for example closest Earth.' },
        { line: 6, column: 1, message: 'Unknown command <<warp 9>>' },
        { line: 7, column: 1, message: 'Unknown command <<hide >>' },
        { line: 8, column: 1, message: 'Unknown command <<goto>>' },
        { line: 9, column: 1, message: 'Unknown command <<view Moon from>>' }
    ]);
    // The messages are the specification's (section 4).
    for (const m of [MESSAGES.unknownMode, MESSAGES.invalidDate, MESSAGES.sameObjects]) assert.ok(SPEC.includes('`' + m + '`'), m);
    assert.ok(SPEC.includes('`' + MESSAGES.unknownCommand('line') + '`'));
    assert.ok(SPEC.includes('`' + MESSAGES.closestUsage + ' Bodies: …`'));
});

test('parse throws one AstraSyntaxError listing every error; check does not throw', () => {
    const source = 'approach\nwarp 9\nmode expert\n';
    assert.throws(() => parse(source, { filename: 'tour.astra' }), (err) => {
        assert.ok(err instanceof AstraSyntaxError);
        assert.equal(err.message, 'tour.astra:2:1: Unknown command <<warp 9>>');
        assert.equal(err.line, 2);
        assert.equal(err.column, 1);
        assert.equal(err.errors.length, 2);
        return true;
    });
    const r = check(source);
    assert.equal(r.ok, false);
    assert.equal(r.script, null);
    assert.equal(r.errors.length, 2);
    assert.throws(() => compile(source), AstraSyntaxError);
});

test('warnings: a hide or show name that the terminal runs as another command', () => {
    const r = check('hide goto Mars\nshow jump to Moon\nhide target Mars\nshow hide Mars\nhide Mars\nhide goto');
    assert.ok(r.ok);
    assert.deepEqual(r.warnings.map((w) => [w.line, w.column]), [[1, 6], [2, 6], [3, 6], [4, 6]]);
    assert.match(r.warnings[0].message, /runs this line as goto, not as hide/);
    assert.match(r.warnings[3].message, /runs this line as hide, not as show/);
    assert.deepEqual(r.script.warnings, r.warnings);
});

test('compile: JavaScript, for the model, is the only target; other outputs belong to the Astra compiler', () => {
    assert.match(compile('approach'), /^\/\/ Terminal script \(partial implementation of Astra 1\.1\) compiled to JavaScript by the terminal script compiler 0\.3\.0\./);
    assert.equal(compile('approach', { target: 'javascript' }), compile('approach'));
    assert.throws(() => compile('approach', { target: 'python' }), /Target "python" is not available in the terminal script compiler 0\.3\.0\. Available: javascript\./);
    assert.throws(() => compile('approach', { target: 'cobol' }), /Target "cobol" is not available/);
});

test('the release version is the package version', async () => {
    const pkg = JSON.parse(await readFile(join(HERE, '..', 'package.json'), 'utf8'));
    assert.equal(VERSION, pkg.version);
    assert.equal(VERSION, '0.3.0');
    assert.equal(pkg.name, '@astra-solaris/compiler');
});
