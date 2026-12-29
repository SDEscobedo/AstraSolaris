// Front end of the terminal script compiler: terminal script text -> AST (docs/astra-terminal.md).
// The Solar System terminal is a partial implementation of Astra 1.1, whose language is defined in
// https://github.com/SDEscobedo/astra-language-specification; this parser reads only the lines the
// terminal runs (the terminal profile), not the whole language.
//
// The parser follows the terminal reference, not the terminal's matching: a line outside the grammar
// of section 2 (with the lexical rules of section 1) is an error, even where the terminal would still
// run something (section 5). Errors use the messages of section 4.
//
// This file is bundled into the Solar System model (src/script-runner.mjs), so it avoids `?.`, `??`
// and every Node or DOM global: the model's Rollup 2 and terser build cannot parse the former.

export const LANGUAGE = 'Astra';
export const LANGUAGE_VERSION = '1.1';
/** The part of Astra this compiler reads: the commands of the Solar System terminal. */
export const PROFILE = 'terminal';

/**
 * Every command form of the terminal, in the order of the terminal reference's table (section 2, "Command
 * forms"), with its grammar production. The form strings are the entries of `COMMANDS` in
 * apps/solarsystem/src/commands.mjs; a test checks that the two lists are the same.
 */
export const FORMS = [
    ['mode', 'mode-command'],
    ['mode normal', 'mode-command'],
    ['mode scientific', 'mode-command'],
    ['date', 'date-command'],
    ['date now', 'date-command'],
    ['date YYYY-MM-DD[THH:MM[:SS]]', 'date-command'],
    ['link', 'link-command'],
    ['goto <object>', 'travel-command'],
    ['goto Artemis II Launch', 'travel-command'],
    ['jump to <object>', 'travel-command'],
    ['target <object>', 'travel-command'],
    ['view <object> from <object>', 'view-command'],
    ['camera', 'camera-command'],
    ['camera onboard', 'camera-command'],
    ['camera boosters', 'camera-command'],
    ['camera drone', 'camera-command'],
    ['camera pad', 'camera-command'],
    ['camera free', 'camera-command'],
    ['approach', 'camera-command'],
    ['away', 'camera-command'],
    ['zoom', 'camera-command'],
    ['-zoom', 'camera-command'],
    ['around', 'camera-command'],
    ['-around', 'camera-command'],
    ['post processor on', 'display-command'],
    ['post processor off', 'display-command'],
    ['filters', 'display-command'],
    ['solar filter on', 'display-command'],
    ['solar filter off', 'display-command'],
    ['sunspot filter on', 'display-command'],
    ['sunspot filter off', 'display-command'],
    ['exposure', 'display-command'],
    ['exposure auto', 'display-command'],
    ['exposure lock', 'display-command'],
    ['exposure <EV>', 'display-command'],
    ['create spline', 'display-command'],
    ['close spline editor', 'display-command'],
    ['create reference sphere', 'display-command'],
    ['hide venus atmosphere', 'visibility-command'],
    ['show venus atmosphere', 'visibility-command'],
    ['hide lens flares', 'visibility-command'],
    ['show lens flares', 'visibility-command'],
    ['hide orbits', 'visibility-command'],
    ['show orbits', 'visibility-command'],
    ['hide planet orbits', 'visibility-command'],
    ['show planet orbits', 'visibility-command'],
    ['hide moon orbits', 'visibility-command'],
    ['show moon orbits', 'visibility-command'],
    ['hide dwarf planet orbits', 'visibility-command'],
    ['show dwarf planet orbits', 'visibility-command'],
    ['hide asteroid orbits', 'visibility-command'],
    ['show asteroid orbits', 'visibility-command'],
    ['hide comet orbits', 'visibility-command'],
    ['show comet orbits', 'visibility-command'],
    ['hide <object>', 'visibility-command'],
    ['show <object>', 'visibility-command'],
    ['load xyz', 'trajectory-command'],
    ['unload', 'trajectory-command'],
    ['closest <object>', 'trajectory-command'],
    ['clear', 'command']
].map(function (pair) { return { form: pair[0], production: pair[1] }; });

const PRODUCTION = {};
FORMS.forEach(function (f) { PRODUCTION[f.form] = f.production; });

/** Forms written as a fixed text, matched exactly (no surrounding spaces). */
const FIXED = [
    'camera', 'camera onboard', 'camera boosters', 'camera drone', 'camera pad', 'camera free',
    'approach', 'away', 'zoom', '-zoom', 'around', '-around',
    'post processor on', 'post processor off', 'filters', 'solar filter on', 'solar filter off', 'sunspot filter on', 'sunspot filter off',
    'exposure', 'exposure auto', 'exposure lock',
    'create spline', 'close spline editor', 'create reference sphere',
    'hide venus atmosphere', 'show venus atmosphere', 'hide lens flares', 'show lens flares',
    'hide orbits', 'show orbits',
    'hide planet orbits', 'show planet orbits', 'hide moon orbits', 'show moon orbits',
    'hide dwarf planet orbits', 'show dwarf planet orbits', 'hide asteroid orbits', 'show asteroid orbits',
    'hide comet orbits', 'show comet orbits',
    'load xyz', 'clear'
];

/** Forms that read input from the user (section 3): `load xyz` opens a file picker. */
export const INTERACTIVE_FORMS = ['load xyz'];

/** Error messages of section 4 (and the parts a compiler can know without the scene). */
export const MESSAGES = {
    unknownCommand: function (text) { return 'Unknown command <<' + text + '>>'; },
    unknownMode: 'Unknown mode. Use: mode normal, or mode scientific',
    invalidDate: 'Invalid date. Use: date YYYY-MM-DD[THH:MM[:SS]] (UTC), or date now',
    sameObjects: 'Choose two different objects.',
    closestUsage: 'Use: closest <body>, for example closest Earth.',
    exposureUsage: 'Use: exposure auto, exposure lock, or exposure <EV>, for example exposure 12.'
};

const DATE_SYNTAX = /^[+-]?\d{4,6}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?)?Z?$/;

/**
 * UTC milliseconds of a terminal date (section 1.7), or NaN when it is invalid. The text is
 * checked against the date syntax and then read by Date.parse, as the model's clock reads it
 * (apps/solarsystem/src/utc.mjs; a test checks that the two agree).
 */
export function parseDate(text) {
    const t = String(text);
    if (!DATE_SYNTAX.test(t)) return NaN;
    let iso = t.replace(' ', 'T');
    if (iso.length <= 10 || /^[+-]\d{6}-\d{2}-\d{2}$/.test(iso)) iso += 'T00:00:00';
    if (iso.charAt(iso.length - 1) !== 'Z') iso += 'Z';
    return Date.parse(iso);
}

/** A script with errors. `errors` lists every error; the message is the first one's. */
export class AstraSyntaxError extends Error {
    constructor(errors, filename) {
        super(formatDiagnostic(errors[0], filename));
        this.name = 'AstraSyntaxError';
        this.errors = errors;
        this.line = errors[0].line;
        this.column = errors[0].column;
    }
}

/** "file:line:column: message" (or "line:column: message" without a file name). */
export function formatDiagnostic(d, filename) {
    return (filename ? filename + ':' : '') + d.line + ':' + d.column + ': ' + d.message;
}

/** 1-based column of a UTF-16 index, counted in characters (code points). */
function columnOf(text, index) {
    let n = 1;
    for (let i = 0; i < index; i++) {
        const c = text.charCodeAt(i);
        if (c >= 0xD800 && c <= 0xDBFF && i + 1 < index) i++;
        n++;
    }
    return n;
}

function trimSpaces(s) { return s.replace(/^ +/, '').replace(/ +$/, ''); }

/** "keyword" alone or "keyword " + argument: the argument with its surrounding spaces removed. */
function keywordArgument(text, keyword) {
    if (text === keyword) return { value: '', index: text.length };
    if (text.indexOf(keyword + ' ') !== 0) return null;
    const rest = text.slice(keyword.length);
    const lead = rest.length - rest.replace(/^ +/, '').length;
    return { value: trimSpaces(rest), index: keyword.length + lead };
}

/**
 * Words in a hide/show name that make the terminal run another command (section 5: it looks
 * for these anywhere in the line before it tries hide and show).
 */
const TERMINAL_CAPTURES = [['goto ', 'goto'], ['jump to ', 'jump to'], ['target ', 'target']];

/**
 * Parse one line (without its terminator). Returns { node } or { error }, and may add warnings.
 * `line` is the 1-based line number.
 */
export function parseLine(text, line, warnings) {
    const node = function (form, args) {
        const out = {
            type: 'Command',
            form: form,
            production: PRODUCTION[form],
            text: text,
            line: line,
            column: 1,
            endColumn: columnOf(text, text.length),
            interactive: INTERACTIVE_FORMS.indexOf(form) >= 0,
            args: args || []
        };
        return { node: out };
    };
    const arg = function (name, value, index) { return { name: name, value: value, line: line, column: columnOf(text, index) }; };
    const error = function (message, index) { return { error: { line: line, column: columnOf(text, index || 0), message: message } }; };

    if (FIXED.indexOf(text) >= 0) return node(text);
    if (/^ *link *$/.test(text)) return node('link');
    if (/^ *unload *$/.test(text)) return node('unload');

    let a = keywordArgument(text, 'mode');
    if (a) {
        if (a.value === '') return node('mode');
        const m = a.value.toLowerCase();
        if (m === 'normal' || m === 'scientific') return node('mode ' + m, [arg('mode', a.value, a.index)]);
        return error(MESSAGES.unknownMode, a.index);
    }

    a = keywordArgument(text, 'date');
    if (a) {
        if (a.value === '') return node('date');
        if (a.value === 'now') return node('date now');
        if (isNaN(parseDate(a.value))) return error(MESSAGES.invalidDate, a.index);
        return node('date YYYY-MM-DD[THH:MM[:SS]]', [arg('date', a.value, a.index)]);
    }

    a = keywordArgument(text, 'closest');
    if (a) {
        if (a.value === '') return error(MESSAGES.closestUsage, a.index);
        return node('closest <object>', [arg('object', a.value, a.index)]);
    }

    a = keywordArgument(text, 'exposure');
    if (a) {
        if (!/^[+-]?\d+(\.\d+)?$/.test(a.value)) return error(MESSAGES.exposureUsage, a.index);
        return node('exposure <EV>', [arg('ev', a.value, a.index)]);
    }

    let m = /^view ([^ ]+) from ([^ ]+)$/.exec(text);
    if (m) {
        const observerIndex = 5 + m[1].length + 6;
        if (m[1] === m[2]) return error(MESSAGES.sameObjects, observerIndex);
        return node('view <object> from <object>', [arg('target', m[1], 5), arg('observer', m[2], observerIndex)]);
    }

    if (/^goto artemis ii launch$/i.test(text) && text.startsWith('goto ')) return node('goto Artemis II Launch');

    m = /^(goto|jump to|target) ([^ ]+)$/.exec(text);
    if (m) return node(m[1] + ' <object>', [arg('object', m[2], m[1].length + 1)]);

    m = /^(hide|show) ([\s\S]+)$/.exec(text);   // any character, line separators included
    if (m) {
        const name = m[2];
        // The grammar reads the rest of the line as the name; the terminal looks for other
        // commands first (section 5). Say so, because the compiled script runs through it.
        const captures = TERMINAL_CAPTURES.slice();
        if (m[1] === 'show') captures.push(['hide ', 'hide']);
        for (let i = 0; i < captures.length; i++) {
            if (text.indexOf(captures[i][0]) >= 0) {
                warnings.push({ line: line, column: 6, message: 'The object name "' + name + '" contains "' + captures[i][0].trim()
                    + '": the terminal runs this line as ' + captures[i][1] + ', not as ' + m[1] + ' (terminal reference, section 5).' });
                break;
            }
        }
        return node(m[1] + ' <object>', [arg('object', name, 5)]);
    }

    return error(MESSAGES.unknownCommand(text), 0);
}

/** Split source text into lines: LF or CRLF; a leading byte order mark is not part of the text. */
export function sourceLines(source) {
    let s = String(source);
    if (s.charCodeAt(0) === 0xFEFF) s = s.slice(1);
    return s.split(/\r?\n/);
}

/**
 * Parse a terminal script without throwing.
 * Returns { ok, script, errors, warnings }; `script` is the AST when there are no errors.
 */
export function check(source, options) {
    const filename = options && options.filename ? options.filename : null;
    const lines = sourceLines(source);
    const commands = [], errors = [], warnings = [];
    for (let i = 0; i < lines.length; i++) {
        if (lines[i].length === 0) continue;   // section 6: empty lines are skipped
        const r = parseLine(lines[i], i + 1, warnings);
        if (r.error) errors.push(r.error); else commands.push(r.node);
    }
    const script = errors.length ? null : {
        type: 'Script',
        language: LANGUAGE,
        version: LANGUAGE_VERSION,
        profile: PROFILE,
        filename: filename,
        lineCount: lines.length,
        commands: commands,
        warnings: warnings
    };
    return { ok: errors.length === 0, script: script, errors: errors, warnings: warnings, filename: filename };
}

/** Parse a terminal script into its AST; throws AstraSyntaxError listing every error. */
export function parse(source, options) {
    const r = check(source, options);
    if (!r.ok) throw new AstraSyntaxError(r.errors, r.filename);
    return r.script;
}
