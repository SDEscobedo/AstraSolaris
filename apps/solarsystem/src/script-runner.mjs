// Run a terminal script from the page address: ?script=<path on this site> (issue #90).
//
// Two kinds of script are accepted, chosen by the file extension:
//   .js, .mjs   a module compiled by the terminal script compiler's JavaScript target
//               (packages/compiler): its run(model) executes the commands
//   otherwise   terminal script source (.astra): checked with the compiler's parser, then run by
//               runScript; a script with any error runs nothing (docs/astra-terminal.md, section 6)
// The terminal is a partial implementation of Astra 1.1, so a module must record Astra 1.1 and the
// terminal profile.
// Either way every line goes through the model's command controller, `execute`, the function the
// terminal calls, so a script and the same lines typed into the terminal do the same thing.
// Before each line the page waits for the scene (`settle`), as a person typing would see the
// previous command's camera move and the new positions before typing the next one.
//
// Only files from the page's own origin are run, like ?trajectory= (src/commands.mjs): a compiled
// script is JavaScript and runs with the page's rights.
//
// Bundled into the model (Rollup 2 + terser): no `?.`, `??`, and no DOM or Node globals; the page
// passes fetch and import in.

import { check, runScript, formatDiagnostic, VERSION, SUPPORTED_SPEC, PROFILE } from '@astra-solaris/compiler';

export const SCRIPT_PARAM = 'script';
export const COMPILER_VERSION = VERSION;

/** 'javascript' for a compiled module (.js, .mjs), 'astra' for source text. */
export function scriptKind(pathname) {
    return /\.m?js$/i.test(String(pathname)) ? 'javascript' : 'astra';
}

/** The text of an answer as one line (the terminal's line breaks and indent removed). */
export function answerLine(answer) {
    return String(answer == null ? '' : answer).replace(/\r\n */g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Run the script at `href` through the controller.
 * env = {
 *   pageHref: string                     the page's address (same-origin check, relative paths)
 *   fetchText(url) -> Promise<string>    reads a terminal script source file
 *   importModule(url) -> Promise<module> imports a compiled module
 *   execute(line) -> string|Promise      the command controller (controller.execute)
 *   settle() -> Promise                  optional: resolves when the scene is ready for the next line
 *   onUpdate(state)                      optional: called whenever the state below changes
 * }
 * Resolves to the final state:
 *   { path, kind, status: 'loading'|'running'|'done'|'refused'|'failed'|'invalid',
 *     message, compiler, spec, total, results: [{ line, text, answer }], errors: [text] }
 */
export function runScriptUrl(href, env) {
    const state = { path: String(href), kind: null, status: 'loading', message: '', compiler: null, spec: null,
        total: 0, results: [], errors: [] };
    const update = function () { if (env.onUpdate) env.onUpdate(state); return state; };
    const stop = function (status, message) { state.status = status; state.message = message; return update(); };

    let url, base;
    try {
        base = new URL(env.pageHref);
        url = new URL(String(href), base);
    } catch (err) {
        return Promise.resolve(stop('refused', 'Invalid script address: ' + href + '. Nothing was run.'));
    }
    if (url.origin !== base.origin) {
        return Promise.resolve(stop('refused', 'Refused: the script address ' + url.href + ' is not on this site. Only scripts from the same origin are run; nothing was run.'));
    }
    state.path = url.pathname + url.search;
    state.kind = scriptKind(url.pathname);
    update();

    const options = {
        beforeCommand: function () { return env.settle ? env.settle() : null; },
        onAnswer: function (result) { state.results.push(result); update(); }
    };
    const model = { execute: function (line) { return env.execute(line); } };
    const failed = function (err) {
        return stop('failed', 'Could not run ' + state.path + ': ' + (err && err.message ? err.message : err)
            + '. Lines run before the failure: ' + state.results.length + '.');
    };
    const finish = function () {
        return stop('done', 'Ran ' + state.results.length + ' of ' + state.total + ' command' + (state.total === 1 ? '' : 's') + '.');
    };

    if (state.kind === 'javascript') {
        return Promise.resolve().then(function () { return env.importModule(url.href); }).then(function (mod) {
            const meta = mod && mod.astra;
            if (!meta || meta.language !== 'Astra' || typeof mod.run !== 'function' || !Array.isArray(mod.commands)) {
                return stop('invalid', state.path + ' is not a script compiled by the terminal script compiler (no astra, commands and run exports); nothing was run.');
            }
            state.compiler = meta.compiler;
            state.spec = meta.version;
            if (meta.version !== SUPPORTED_SPEC || meta.profile !== PROFILE) {
                return stop('invalid', state.path + ' was compiled for Astra ' + meta.version + (meta.profile ? ' (' + meta.profile + ' profile)' : '')
                    + '; this model runs the terminal profile of Astra ' + SUPPORTED_SPEC + '. Nothing was run.');
            }
            state.total = mod.commands.length;
            state.status = 'running';
            update();
            return Promise.resolve(mod.run(model, options)).then(finish);
        }).catch(failed);
    }

    return Promise.resolve().then(function () { return env.fetchText(url.href); }).then(function (text) {
        const result = check(text, { filename: url.pathname.split('/').pop() || 'script.astra' });
        state.compiler = VERSION;
        state.spec = SUPPORTED_SPEC;
        if (!result.ok) {
            state.errors = result.errors.map(function (e) { return formatDiagnostic(e); });
            return stop('invalid', state.path + ' has ' + result.errors.length + ' error' + (result.errors.length === 1 ? '' : 's') + '; nothing was run.');
        }
        state.total = result.script.commands.length;
        state.status = 'running';
        update();
        return runScript(result.script, model, options).then(finish);
    }).catch(failed);
}
