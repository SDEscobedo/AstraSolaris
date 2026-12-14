// Astra Compiler 0.1: Astra 1.0 (docs/astra-terminal.md) with a JavaScript target.
//
//   parse(source)                           -> AST (throws AstraSyntaxError)
//   check(source)                           -> { ok, script, errors, warnings }
//   compile(source, { target: 'javascript' }) -> ES module text exporting run(model)
//   runScript(script, model, options)       -> runs a parsed script through model.execute(line)
//
// Bundled into the Solar System model: no `?.`, `??` or Node/DOM globals in src/.

import { parse, check, AstraSyntaxError, formatDiagnostic, FORMS, INTERACTIVE_FORMS, MESSAGES, LANGUAGE, LANGUAGE_VERSION, parseDate } from './parser.mjs';
import { emitJavaScript } from './javascript.mjs';
import { VERSION } from './version.mjs';

export { parse, check, AstraSyntaxError, formatDiagnostic, FORMS, INTERACTIVE_FORMS, MESSAGES, LANGUAGE, LANGUAGE_VERSION, parseDate, emitJavaScript, VERSION };

/** Output targets: available in this release, and planned (PROJECT.md, Astra toolchain). */
export const TARGETS = { javascript: emitJavaScript };
export const PLANNED_TARGETS = ['python', 'latex'];

/** The specification version this release implements. */
export const SUPPORTED_SPEC = LANGUAGE_VERSION;

/**
 * Compile Astra 1.0 source text. options.target: 'javascript' (the default and only target in
 * 0.1); options.filename: the source file's name, recorded in the output and in error messages.
 * Throws AstraSyntaxError when the script has errors, and an Error for an unknown target.
 */
export function compile(source, options) {
    const opts = options || {};
    const target = opts.target || 'javascript';
    const emit = TARGETS[target];
    if (!emit) {
        const planned = PLANNED_TARGETS.indexOf(target) >= 0 ? ' is planned but' : '';
        throw new Error('Target "' + target + '"' + planned + ' is not available in Astra Compiler ' + VERSION + '. Available: ' + Object.keys(TARGETS).join(', ') + '.');
    }
    const script = parse(source, { filename: opts.filename || null });
    return emit(script, { source: opts.filename || null });
}

/**
 * Run a parsed script (parse() or check().script) through model.execute(line), one command after
 * the other, exactly as the compiled module's run() does. Resolves to [{ line, text, answer }].
 */
export function runScript(script, model, options) {
    const opts = options || {};
    const answers = [];
    let chain = Promise.resolve();
    script.commands.forEach(function (command) {
        chain = chain.then(function () {
            return opts.beforeCommand ? opts.beforeCommand(command) : null;
        }).then(function () {
            return model.execute(command.text);
        }).then(function (answer) {
            const result = { line: command.line, text: command.text, answer: answer == null ? '' : String(answer) };
            answers.push(result);
            if (opts.onAnswer) opts.onAnswer(result);
        });
    });
    return chain.then(function () { return answers; });
}
