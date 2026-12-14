# Terminal script compiler

`@astra-solaris/compiler`, release **0.3.0**. It compiles scripts of Solar System terminal lines to **JavaScript** that the model runs. The terminal is a partial implementation of [Astra 1.1](https://github.com/SDEscobedo/astra-language-specification), described in the [terminal reference](../../docs/astra-terminal.md), and this compiler belongs to that partial implementation: it reads the terminal profile of Astra, not the whole language.

It is **not the Astra compiler**. The full compiler, which reads any Astra script and produces scenes, images, videos and documents, is designed in [SDEscobedo/astra-compiler](https://github.com/SDEscobedo/astra-compiler) ([PROJECT.md](../../PROJECT.md#astra-toolchain)). This package gains no other targets. It is versioned independently of the specification and of the model.

| | 0.3.0 |
| --- | --- |
| Implements | The terminal profile of Astra 1.1 ([terminal reference](../../docs/astra-terminal.md), revision 2026-12-14) |
| Targets | `javascript` |
| Runs on | Node 20 or later (CLI); the library has no dependencies and also runs in the browser |

## Command line

From the repository root (`pnpm astra` runs `packages/compiler/bin/astra.mjs`):

```sh
pnpm astra check tour.astra                       # report errors and warnings, compile nothing
pnpm astra compile tour.astra                     # JavaScript module to standard output
pnpm astra compile tour.astra --target javascript -o tour.js
pnpm astra --version
```

Diagnostics go to standard error as `file:line:column: message`, in source order. The exit status is 0 on success, 1 when the script has errors (nothing is written), and 2 for a usage error, an unavailable target or an unreadable file.

## Library

```js
import { parse, check, compile, runScript } from '@astra-solaris/compiler';

const script = parse(source);            // AST; throws AstraSyntaxError listing every error
const result = check(source);            // { ok, script, errors, warnings }, never throws
const code = compile(source, { target: 'javascript', filename: 'tour.astra' });   // ES module text
await runScript(script, controller);     // run a parsed script through controller.execute(line)
```

### Front end

`parse` follows the lexical rules (section 1) and the grammar (section 2) of the terminal reference:

- One command per line; lines end at LF or CRLF; empty lines are skipped; a leading byte order mark is ignored. A line of spaces is not empty and is an error.
- Keywords are lower case and exact. Tokens are separated by one space; `mode`, `date` and `closest` ignore spaces around their argument, and `link` and `unload` ignore spaces around the keyword. Only U+0020 is a space.
- `goto`, `jump to`, `target` and `view … from …` take one-token names; `hide`, `show` and `closest` take the rest of the line.
- Dates are checked as the model's clock reads them (`YYYY-MM-DD[THH:MM[:SS[.fff]]][Z]`, 4 to 6 digit signed years, then `Date.parse`).
- There are no comments.

The AST is a `Script` (`language`, `version` (`'1.1'`), `profile` (`'terminal'`), `filename`, `lineCount`, `commands`, `warnings`) whose commands are `Command` nodes:

```js
{ type: 'Command', form: 'view <object> from <object>', production: 'view-command', text: 'view Moon from Earth',
  line: 4, column: 1, endColumn: 21, interactive: false,
  args: [{ name: 'target', value: 'Moon', line: 4, column: 6 }, { name: 'observer', value: 'Earth', line: 4, column: 16 }] }
```

`form` is the command form as the terminal reference's table (and the terminal's help, `COMMANDS`) writes it. Columns count characters from 1.

### Errors and warnings

A line outside the grammar is an error, even where the terminal would still run something (terminal reference, section 5). The messages are those of section 4:

| Line | Error |
| --- | --- |
| No command form | `Unknown command <<line>>`, column 1 |
| `mode` with another name | `Unknown mode. Use: mode normal, or mode scientific`, at the name |
| `date` with an invalid date | `Invalid date. Use: date YYYY-MM-DD[THH:MM[:SS]] (UTC), or date now`, at the date |
| `view X from X` | `Choose two different objects.`, at the second name |
| `closest` without a body | `Use: closest <body>, for example closest Earth.` |

Errors that depend on the scene (an object that is not there, a body without a closest approach, a display effect the page does not provide) are answers of the model when the script runs; the compiler does not know the scene.

A `hide` or `show` name that contains `goto `, `jump to `, `target ` (or, for `show`, `hide `) is a warning: the grammar reads it as an object name, but the terminal looks for those words first and runs another command.

### JavaScript target

`compile(source, { target: 'javascript' })` emits an ES module that imports nothing:

- `astra`: `{ language, version, profile, compiler, target, source }`, with `language: 'Astra'`, `version: '1.1'` and `profile: 'terminal'`;
- `commands`: `[{ line, form, text, interactive }]`;
- `run(model, options)`: executes the commands in order through `model.execute(line)` and resolves to `[{ line, text, answer }]`. Each command waits for the previous answer. `options.beforeCommand(command)` is awaited before each one, and `options.onAnswer(result)` is called after each answer.

`model` is the Solar System model's command controller (`createController` in `apps/solarsystem/src/commands.mjs`), the function the terminal calls, so a compiled script and the same lines typed into the terminal do the same thing. An error answer does not stop the script, as in the terminal. `load xyz` is interactive: it opens a file picker, and the script waits until the chosen file has been read.

### In the model

`/app/solarsystem?script=<path on this site>` runs a script when the page opens: a `.js` or `.mjs` file as a compiled module, any other file as terminal script source, checked and then run with `runScript`. Only same-origin files are run, a source with errors runs nothing, and the page waits for the scene before each line. The Scientific panel shows which script ran and each answer. See [apps/solarsystem/data/scripts](../../apps/solarsystem/data/scripts/README.md).

## Tests

`pnpm --filter @astra-solaris/compiler test` (part of `pnpm test`):

- `test/parser.test.mjs`: every form and production, the lexical rules, scripts, every error and warning; the forms are checked against the terminal's `COMMANDS` and the productions against the terminal reference's EBNF.
- `test/javascript.test.mjs`: golden output (`test/golden/*.astra` → `*.js`; `UPDATE_GOLDEN=1` rewrites them after a deliberate change) and the emitted module's behavior.
- `test/cli.test.mjs`: the command line.

The round trip against the model's command controller (typed, compiled and run with `?script=`) is `apps/solarsystem/scripts/verify-scripts.mjs`.

## Releases

### 0.3.0 (2026-12-14)

Issue #182. The orbit category forms of the terminal: `hide|show planet orbits`, `moon orbits`, `dwarf planet orbits`, `asteroid orbits` and `comet orbits`, each a fixed form of `visibility-command`. Before, such a line parsed as `hide <object>` with the object `planet orbits`. No other form changed.

### 0.2.0 (2026-12-14)

Issue #103. Renamed the terminal script compiler, part of the terminal's partial implementation of Astra 1.1. Scripts and compiled modules record `version: '1.1'` and `profile: 'terminal'` (they recorded `1.0` before), and the model runs only modules with that version and profile. The planned Python and LaTeX targets were dropped: full compilation of Astra belongs to [astra-compiler](https://github.com/SDEscobedo/astra-compiler). The grammar of terminal lines is unchanged.

### 0.1.0 (2026-12-14)

First release (issue #90). Parser for terminal lines with line and column diagnostics, JavaScript target, `astra compile` and `astra check`, and `?script=` in the Solar System model.
