# Sample terminal scripts

Terminal scripts ([terminal reference](../../../../docs/astra-terminal.md), section 6; the terminal is a partial implementation of [Astra 1.1](https://github.com/SDEscobedo/astra-language-specification)) that the Solar System model can run from its address with `?script=` (issue #90). They are the two script examples of the terminal reference.

| File | What it does |
| --- | --- |
| `moon-phase.astra` | Scientific mode, 1 June 2030 00:00 UTC, orbit lines hidden, the Moon as seen from Earth with its phase, then a link to the scene. |
| `jupiter-system.astra` | 1 January 2027, travel to Jupiter, move closer and around it, then turn to Europa and jump to it. |
| `jupiter-system.js` | `jupiter-system.astra` compiled by the terminal script compiler's JavaScript target. Generated: do not edit. |

## Running a script in the model

Open the model with `?script=<path on this site>`, for example:

- `/app/solarsystem?mode=scientific&script=/data/scripts/moon-phase.astra` (source: checked by the compiler's parser in the page, then run)
- `/app/solarsystem?mode=scientific&script=/data/scripts/jupiter-system.js` (compiled module: its `run(model)` runs the commands)

A `.js` or `.mjs` file is run as a compiled module; any other file as terminal script source. Only files from the same site are run. Each line goes through the terminal's command controller, one after the other, and the page waits for the scene (camera moves finished, positions redrawn) before the next line, so the result is that of typing the same lines. The Scientific panel shows which script ran, how, and each line's answer. A source file with any error runs nothing.

## Compiling

From the repository root:

```sh
pnpm astra check apps/solarsystem/data/scripts/jupiter-system.astra
pnpm astra compile apps/solarsystem/data/scripts/jupiter-system.astra -o apps/solarsystem/data/scripts/jupiter-system.js
```

`pnpm test` (`apps/solarsystem/scripts/verify-scripts.mjs`) fails if `jupiter-system.js` is not the current compiler's output for `jupiter-system.astra`, and checks that each script, compiled or not, leaves the model in the same state as typing its lines.
