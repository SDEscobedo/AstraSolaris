#!/usr/bin/env node
// Terminal script compiler command line (scripts of Solar System terminal lines; the terminal is a
// partial implementation of Astra 1.1).
//
//   astra compile <file.astra> [--target javascript] [-o out.js]
//   astra check <file.astra>
//   astra --version
//
// Diagnostics go to standard error as "file:line:column: message". Exit status: 0 on success,
// 1 when the script has errors, 2 for a usage error or an unreadable file.

import { readFile, writeFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { check, compile, formatDiagnostic, VERSION, SUPPORTED_SPEC, TARGETS } from '../src/index.mjs';

const USAGE = `Terminal script compiler ${VERSION} (Solar System terminal, a partial implementation of Astra ${SUPPORTED_SPEC})

Usage:
  astra compile <file> [--target javascript] [-o <out.js>]   compile a script (to standard output without -o)
  astra check <file>                                          report errors and warnings, compile nothing
  astra --version

Targets: ${Object.keys(TARGETS).join(', ')}.
The full Astra compiler is designed at https://github.com/SDEscobedo/astra-compiler.
`;

function usage(message) {
    if (message) process.stderr.write(`astra: ${message}\n\n`);
    process.stderr.write(USAGE);
    return 2;
}

async function main(argv) {
    const [command, ...rest] = argv;
    if (command === '--version' || command === '-v') { process.stdout.write(`${VERSION}\n`); return 0; }
    if (command === undefined || command === 'help' || command === '--help' || command === '-h') {
        if (command === undefined) return usage();
        process.stdout.write(USAGE);
        return 0;
    }
    if (command !== 'compile' && command !== 'check') return usage(`unknown command "${command}"`);

    let file = null, out = null, target = 'javascript';
    for (let i = 0; i < rest.length; i++) {
        const a = rest[i];
        if (a === '-o' || a === '--output') {
            if (command !== 'compile' || i + 1 >= rest.length) return usage(`${a} needs a file name and only applies to compile`);
            out = rest[++i];
        } else if (a === '--target' || a === '-t') {
            if (command !== 'compile' || i + 1 >= rest.length) return usage(`${a} needs a target and only applies to compile`);
            target = rest[++i];
        } else if (a.startsWith('--target=')) {
            target = a.slice('--target='.length);
        } else if (a.startsWith('-')) {
            return usage(`unknown option "${a}"`);
        } else if (file === null) {
            file = a;
        } else {
            return usage('give one source file');
        }
    }
    if (file === null) return usage('no source file');
    if (!TARGETS[target]) {
        process.stderr.write(`astra: target "${target}" is not available in the terminal script compiler ${VERSION}. Available: ${Object.keys(TARGETS).join(', ')}.\n`);
        return 2;
    }

    let source;
    try {
        source = await readFile(file, 'utf8');
    } catch (err) {
        process.stderr.write(`astra: cannot read ${file}: ${err.code || err.message}\n`);
        return 2;
    }
    const result = check(source, { filename: file });
    // Errors and warnings in source order; a warning is marked as one.
    const diagnostics = [...result.errors.map((d) => ({ ...d, kind: 'error' })), ...result.warnings.map((d) => ({ ...d, kind: 'warning' }))]
        .sort((a, b) => a.line - b.line || a.column - b.column);
    for (const d of diagnostics) {
        process.stderr.write(formatDiagnostic(d.kind === 'warning' ? { ...d, message: `warning: ${d.message}` } : d, file) + '\n');
    }
    if (!result.ok) {
        process.stderr.write(`${file}: ${result.errors.length} error${result.errors.length === 1 ? '' : 's'}; nothing compiled.\n`);
        return 1;
    }
    if (command === 'check') {
        const n = result.script.commands.length;
        const interactive = result.script.commands.filter((c) => c.interactive).length;
        process.stdout.write(`${file}: valid terminal script (Astra ${SUPPORTED_SPEC}, terminal profile), ${n} command${n === 1 ? '' : 's'}`
            + (interactive ? `, ${interactive} interactive (load xyz waits for a file chosen by the user)` : '') + '.\n');
        return 0;
    }
    const code = compile(source, { target, filename: basename(file) });
    if (out) {
        await writeFile(out, code);
        process.stderr.write(`${file} -> ${out} (${target})\n`);
    } else {
        process.stdout.write(code);
    }
    return 0;
}

process.exitCode = await main(process.argv.slice(2));
