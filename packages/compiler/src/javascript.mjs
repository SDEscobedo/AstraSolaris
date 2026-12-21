// JavaScript target of the terminal script compiler: AST -> ES module.
//
// The module exports `run(model, options)`, which executes the commands in source order through
// `model.execute(line)`: the Solar System model's command controller, the same function the
// terminal calls (apps/solarsystem/src/commands.mjs). Each command waits for the previous answer,
// so `load xyz` (which opens a file picker) holds the script until the file has been read, as in
// the terminal. The emitted code needs nothing but an ES2017 engine; it imports nothing.
//
// Bundled into the model with the parser: no `?.`, `??` or Node/DOM globals here.

import { VERSION } from './version.mjs';

/** A JavaScript string literal for any text (JSON escaping, which is valid JavaScript). */
function literal(text) {
    return JSON.stringify(String(text)).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

/** One line of a // comment: line terminators and other control characters shown escaped. */
function commentText(text) {
    return String(text).replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, function (c) {
        return '\\u' + ('000' + c.charCodeAt(0).toString(16)).slice(-4);
    });
}

/** The command entry of the generated `commands` table. */
function entry(node) {
    return '    { line: ' + node.line + ', form: ' + literal(node.form) + ', text: ' + literal(node.text)
        + ', interactive: ' + (node.interactive ? 'true' : 'false') + ' }';
}

/**
 * Emit the ES module for a parsed script (the result of parse()).
 * options.source: the name to record for the source file (default: script.filename, or "script.astra").
 */
export function emitJavaScript(script, options) {
    const source = (options && options.source) || script.filename || 'script.astra';
    const n = script.commands.length;
    const out = [];
    out.push('// Terminal script (partial implementation of Astra ' + script.version + ') compiled to JavaScript by the terminal script compiler ' + VERSION + '.');
    out.push('// Source: ' + commentText(source) + ' (' + n + ' command' + (n === 1 ? '' : 's') + '). Generated file: edit the source and compile it again.');
    out.push('//');
    out.push('// run(model, options) executes the commands in order through model.execute(line), the');
    out.push('// Solar System model\'s command controller (the same path as typing them in its terminal),');
    out.push('// and resolves to the answers: [{ line, text, answer }].');
    out.push('//   options.beforeCommand(command): awaited before each command (the model waits for the scene)');
    out.push('//   options.onAnswer(result):       called after each answer');
    out.push('');
    out.push('export const astra = { language: ' + literal(script.language) + ', version: ' + literal(script.version)
        + ', profile: ' + literal(script.profile) + ', compiler: ' + literal(VERSION) + ', target: "javascript", source: ' + literal(source) + ' };');
    out.push('');
    if (n === 0) {
        out.push('export const commands = [];');
    } else {
        out.push('export const commands = [');
        out.push(script.commands.map(entry).join(',\n'));
        out.push('];');
    }
    out.push('');
    out.push('export async function run(model, options) {');
    out.push('    const opts = options || {};');
    out.push('    const answers = [];');
    out.push('    async function step(index) {');
    out.push('        const command = commands[index];');
    out.push('        if (opts.beforeCommand) await opts.beforeCommand(command);');
    out.push('        const answer = await model.execute(command.text);');
    out.push('        const result = { line: command.line, text: command.text, answer: answer == null ? "" : String(answer) };');
    out.push('        answers.push(result);');
    out.push('        if (opts.onAnswer) opts.onAnswer(result);');
    out.push('    }');
    script.commands.forEach(function (node, i) {
        out.push('    // line ' + node.line + ': ' + commentText(node.text)
            + (node.interactive ? ' (interactive: opens a file picker and waits for the chosen file)' : ''));
        out.push('    await step(' + i + ');');
    });
    out.push('    return answers;');
    out.push('}');
    out.push('');
    return out.join('\n');
}
