// Terminal script compiler 0.2: scripts of Solar System terminal lines, the terminal's partial
// implementation of Astra 1.1 (docs/astra-terminal.md), compiled to JavaScript for the model. It is not
// the Astra compiler, which is designed in https://github.com/SDEscobedo/astra-compiler.
//
//   parse(source)                           -> AST (throws AstraSyntaxError)
//   check(source)                           -> { ok, script, errors, warnings }
//   compile(source, { target: 'javascript' }) -> ES module text exporting run(model)
//   runScript(script, model, options)       -> runs a parsed script through model.execute(line)
//
// Bundled into the Solar System model: no `?.`, `??` or Node/DOM globals in src/.

import { parse, check, AstraSyntaxError, formatDiagnostic, FORMS, INTERACTIVE_FORMS, MESSAGES, LANGUAGE, LANGUAGE_VERSION, PROFILE, parseDate } from './parser.mjs';
import { emitJavaScript } from './javascript.mjs';
import { VERSION } from './version.mjs';

export { parse, check, AstraSyntaxError, formatDiagnostic, FORMS, INTERACTIVE_FORMS, MESSAGES, LANGUAGE, LANGUAGE_VERSION, PROFILE, parseDate, emitJavaScript, VERSION };

/** Output targets. JavaScript, for the Solar System model, is the only one: other outputs of Astra
 *  belong to the Astra compiler (PROJECT.md, Astra toolchain). */
export const TARGETS = { javascript: emitJavaScript };

/** The Astra version of which the terminal, and so this compiler, implements a part. */
export const SUPPORTED_SPEC = LANGUAGE_VERSION;

/**
 * Compile a terminal script. options.target: 'javascript' (the default and only target); options.filename: the source file's name, recorded in the output and in error messages.
 * Throws AstraSyntaxError when the script has errors, and an Error for an unknown target.
 */
export function compile(source, options) {
    const opts = options || {};
    const target = opts.target || 'javascript';
    const emit = TARGETS[target];
    if (!emit) {
        throw new Error('Target "' + target + '" is not available in the terminal script compiler ' + VERSION + '. Available: ' + Object.keys(TARGETS).join(', ') + '.');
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
