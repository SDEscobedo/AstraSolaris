# Astra 1.0 specification

| | |
| --- | --- |
| Version | 1.0 |
| Revision | 2026-12-14 (first complete revision, issue #89) |
| Status | Available. Describes the command language that the Solar System model's terminal runs on `develop`. |
| Implementation | `apps/solarsystem/src/commands.mjs` (`COMMANDS`, `createController().execute`) and `apps/solarsystem/src/terminal.mjs` (line editing) |
| Published at | `/science/astra/` on the scientific site |

Astra 1.0 is the language of the terminal in the Solar System model: one command per line, each acting on the same scene, camera, selected body, simulation clock and interface mode as the on-screen controls. This document specifies exactly that language, so that the Astra Compiler has a precise target and users have a reference. It adds no syntax: every command form below is an entry of `COMMANDS`, and a check in `pnpm test` (`scripts/verify-astra-spec.mjs`) fails if the two lists differ.

The scene syntax shown as "planned" on the public site (describing objects, observers, images and videos in English-like sentences) is **not** part of Astra 1.0. See [Future work](#future-work).

## 1. Lexical rules

1. **Lines.** A command is one line. In the terminal a line ends when Enter is pressed; in a script (section 6) a line ends at LF or CRLF. A line of length zero is skipped. There is no continuation and no separator: one line holds exactly one command.
2. **Keywords.** Keywords are lower-case ASCII words and are matched exactly, so `Goto Mars` is an unknown command.
3. **Spaces.** Tokens are separated by exactly one space (U+0020). Except where a form says otherwise, leading, trailing and repeated spaces are significant: `approach ` (with a trailing space) is not `approach`. The exceptions are:
   - `mode`, `date` and `closest`: spaces around the argument are ignored.
   - `link` and `unload`: spaces before and after the keyword are ignored.
4. **Case.** Object names are case-sensitive and must match a scene object's name exactly (`Mars`, not `mars`). Mode names are case-insensitive (`mode Scientific` is accepted).
5. **Comments.** Astra 1.0 has no comments. A line that starts with `#` or `//` is an unknown command.
6. **Object names.** An object name is the name of an object in the scene: the Sun, the planets, the Moon, the moons of Mars, Jupiter and Saturn in the model (Phobos, Deimos, Io, Europa, Ganymede, Callisto, Mimas, Enceladus, Tethys), Ceres, Vesta and Pluto, and a loaded trajectory under the name its file gives (for example `Juno`).
   - In `goto`, `jump to`, `target` and `view … from …` a name is a single token: it cannot contain a space. A name with a space cannot be used with these commands in 1.0.
   - In `hide <object>` and `show <object>` the name is the rest of the line after the first space, so it may contain spaces (for example `hide reference sphere`).
   - In `closest <object>` the name is the rest of the line, with surrounding spaces ignored.
7. **Dates.** A date is written in UTC as `YYYY-MM-DD`, optionally followed by `T` or a space and `HH:MM`, `HH:MM:SS` or `HH:MM:SS.fff`, and optionally by `Z`. The year has four to six digits and may carry a sign (`+012025-01-01`, `-000500-01-01`). The text is then read by JavaScript's `Date.parse`; a date it rejects (for example month 13) is invalid. A day past the end of its month is not rejected by every engine: Chrome and Node read `2030-02-30` as 2030-03-02. Scripts should not rely on that. The time scale of the input is UTC; the model evaluates positions in TDB.

## 2. Grammar

EBNF (ISO 14977 style). `sp` is one space. Terminals are written in quotes; `(* … *)` are comments.

```ebnf
line              = command ;
command           = mode-command | date-command | link-command
                  | travel-command | view-command | camera-command
                  | display-command | visibility-command | trajectory-command
                  | "clear" ;

mode-command      = "mode" , [ sp , mode-name ] ;
mode-name         = "normal" | "scientific" ;          (* case-insensitive *)

date-command      = "date" , [ sp , ( "now" | utc-date ) ] ;
utc-date          = [ "+" | "-" ] , year , "-" , 2 * digit , "-" , 2 * digit ,
                    [ ( "T" | " " ) , 2 * digit , ":" , 2 * digit ,
                      [ ":" , 2 * digit , [ "." , digit , { digit } ] ] ] ,
                    [ "Z" ] ;
year              = 4 * digit , [ digit , [ digit ] ] ;
link-command      = "link" ;

travel-command    = "goto" , sp , name
                  | "jump to" , sp , name
                  | "target" , sp , name ;
view-command      = "view" , sp , name , sp , "from" , sp , name ;
camera-command    = "approach" | "away" | "zoom" | "-zoom" | "around" | "-around" ;

display-command   = "post processor on" | "post processor off"
                  | "filters" | "solar filter on" | "solar filter off"
                  | "create spline" | "close spline editor" | "create reference sphere" ;
visibility-command = ( "hide" | "show" ) , sp ,
                     ( "venus atmosphere" | "lens flares" | "orbits" | spaced-name ) ;

trajectory-command = "load xyz" | "unload" | "closest" , sp , spaced-name ;

name              = non-space , { non-space } ;
spaced-name       = character , { character } ;
non-space         = ? any character except U+0020 ? ;
character         = ? any character ? ;
digit             = "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" ;
sp                = " " ;
```

### Command forms

Every row is one entry of `COMMANDS`, written as the terminal's help text writes it. `<object>` is a name as in section 1.6; `YYYY-MM-DD[THH:MM[:SS]]` is a date as in section 1.7.

| Form | Production | Arguments |
| --- | --- | --- |
| `mode` | mode-command | none |
| `mode normal` | mode-command | mode name |
| `mode scientific` | mode-command | mode name |
| `date` | date-command | none |
| `date now` | date-command | none |
| `date YYYY-MM-DD[THH:MM[:SS]]` | date-command | UTC date |
| `link` | link-command | none |
| `goto <object>` | travel-command | object name (one token) |
| `jump to <object>` | travel-command | object name (one token) |
| `target <object>` | travel-command | object name (one token) |
| `view <object> from <object>` | view-command | target name, observer name (one token each) |
| `approach` | camera-command | none |
| `away` | camera-command | none |
| `zoom` | camera-command | none |
| `-zoom` | camera-command | none |
| `around` | camera-command | none |
| `-around` | camera-command | none |
| `post processor on` | display-command | none |
| `post processor off` | display-command | none |
| `filters` | display-command | none |
| `solar filter on` | display-command | none |
| `solar filter off` | display-command | none |
| `create spline` | display-command | none |
| `close spline editor` | display-command | none |
| `create reference sphere` | display-command | none |
| `hide venus atmosphere` | visibility-command | none |
| `show venus atmosphere` | visibility-command | none |
| `hide lens flares` | visibility-command | none |
| `show lens flares` | visibility-command | none |
| `hide orbits` | visibility-command | none |
| `show orbits` | visibility-command | none |
| `hide <object>` | visibility-command | object name (rest of line) |
| `show <object>` | visibility-command | object name (rest of line) |
| `load xyz` | trajectory-command | none; reads a file chosen by the user |
| `unload` | trajectory-command | none |
| `closest <object>` | trajectory-command | body name (rest of line) |
| `clear` | command | none |

## 3. Semantics

The state a command can change is: the **interface mode** (Normal or Scientific), the **simulation time** (a UTC instant; positions are evaluated at the matching TDB instant), the **camera** (position, target point and zoom), the **selected body** (the body the camera keeps in view while it moves), the **visibility** of scene objects, the **display effects** (post-processing, solar filter, Venus atmosphere, lens flares, spline editor, reference sphere) and the **loaded trajectory** (at most one). Every command answers with a text, printed by the terminal on a new line.

| Form | Changes | Answer (success) |
| --- | --- | --- |
| `mode` | nothing | `Mode: <mode>` |
| `mode normal`, `mode scientific` | interface mode; the selected body, camera and simulation time stay as they are | `Mode: <mode>` |
| `date` | nothing | the simulation time in UTC (for example 2030-06-01 00:00:00 UTC), then `(TDB = UTC + <seconds> s). ` followed by where the positions come from at that instant (Horizons tables, validated or approximate moon orbits, outside coverage) and, if a trajectory is loaded, its state |
| `date now` | simulation time set to the current time | as `date` |
| `date YYYY-MM-DD[THH:MM[:SS]]` | simulation time set to that UTC instant. The clock keeps its state: if it is running it advances from there at the real-time rate; if it is held it stays there | as `date` |
| `link` | nothing | an address that reopens the current mode, simulation time and selected body (query parameters `mode`, `date` and `body`, plus `trajectory` or `elements` for a trajectory loaded from this site). The camera position is not included |
| `goto <object>` | selected body; the camera target moves to the object and the camera moves close to it, with a smooth transition | `Traveling to <object>` |
| `jump to <object>` | as `goto`, without the transition | `Jumping to <object>` |
| `target <object>` | selected body; the camera turns to the object without moving closer | `Target set to <object>` |
| `view <target> from <observer>` | selected body (the target); the camera is placed just above the observer's surface on the line to the target, aimed at it and zoomed so the target fills about half of the view height | `Viewing <target> from <observer>. Phase angle <a> deg, <f> % of the disk lit, ` followed by the data status of the two positions (Horizons tables, validated or approximate). A target at the Sun's center has no phase: `… It is at the Sun's center, the light source: no phase.` |
| `approach` | camera moves toward the target by one sixth of its distance | `Apporaching target.` (sic) |
| `away` | camera moves away from the target by one sixth of its distance | `Away from target.` |
| `zoom` | camera zoom multiplied by 1.5 (the position does not change) | `zoom in.` |
| `-zoom` | camera zoom multiplied by 0.5 | `zoom out.` |
| `around` | camera rotates 90° around the target (azimuth) | `Camera rotation around target enabled.` |
| `-around` | camera rotates −90° around the target | `Camera rotation around target enabled.` |
| `post processor on`, `post processor off` | color and contrast post-processing on or off (may slow the animation) | `post processor on`, `post processor off` |
| `filters` | nothing | `(1) solar filter` |
| `solar filter on`, `solar filter off` | the Sun's texture: STEREO heliographic image, or plain | `solar filter applied. STEREO Heliographic data.`, `solar filter removed.` |
| `create spline` | opens the spline editor | `spline editor opened` |
| `close spline editor` | closes the spline editor without adding its curve to the scene | `spline editor opened` (sic) |
| `create reference sphere` | adds a reference sphere, or shows it if it exists | `reference sphere created`, or `reference sphere already existed: shown.` |
| `hide venus atmosphere`, `show venus atmosphere` | visibility of Venus's atmosphere layer | `Venus atmosphere hidden`, `Venus atmosphere shown` |
| `hide lens flares`, `show lens flares` | visibility of the Sun's lens flare | `Lens flares off`, `Lens flares on` |
| `hide orbits`, `show orbits` | visibility of the orbit lines of Mercury to Neptune, the Moon, Phobos, Deimos, Io, Europa, Ganymede, Callisto, Mimas, Enceladus, Ceres and Pluto (`ORBIT_BODIES`) | `orbits hidden`, `orbits shown` |
| `hide <object>`, `show <object>` | visibility of that object (for a loaded trajectory, its path and marker together) | `<object> hiden` (sic), `<object> shown` |
| `load xyz` | **reads from the user**: opens a file picker; a valid `astra-trajectory/1` or `astra-elements/1` file replaces the loaded trajectory and is drawn, labeled as imported or as propagated (two-body). A file with errors changes nothing | `Loaded <name> from <file>: …` with the samples or validity range, frame, origin, time scale, units, source and the commands to use next; the answer arrives when the file has been read |
| `unload` | removes the loaded trajectory (and deselects it if it was selected) | `Unloaded <name> (trajectory removed from the scene).` |
| `closest <object>` | nothing in the scene; remembers the result for the Scientific panel | closest approach of the loaded trajectory to the body's center within its samples: time (TDB and UTC), distance, altitude above the mean radius, relative speed, the interpolation used, and `Show it: date <UTC date> (UTC), or Go to event in the Scientific panel.` |
| `clear` | nothing | prints nothing (it does not clear the scrollback) |

Notes:

- `goto`, `jump to`, `target`, `hide` and `show` also accept the name of a loaded trajectory; `view … from …` does not, because a trajectory point has no disk, phase or surface.
- The display effects (`post processor`, `solar filter`, `venus atmosphere`, `spline editor`, `reference sphere`) need the browser. Where the page does not provide one, the command answers `<effect> is not available here.` and changes nothing.
- Only `load xyz` reads input from the user. No command sends anything over the network; `link` only prints an address.

## 4. Errors and messages

Every line is answered. These are the error answers of the 1.0 terminal, verbatim:

| Situation | Answer |
| --- | --- |
| Line that is no command form | `Unknown command <<line>>` (the line as typed) |
| `mode` with an unknown name | `Unknown mode. Use: mode normal, or mode scientific` |
| `date` with an invalid date | `Invalid date. Use: date YYYY-MM-DD[THH:MM[:SS]] (UTC), or date now` |
| `goto`, `jump to`, `hide`, `show` or `view` with a name that is not in the scene | `Object not found.` |
| `target` with a name that is not in the scene | `Target not found.` |
| `view X from X` | `Choose two different objects.` |
| `view` with a loaded trajectory | `<name> is <a or an> <kind> trajectory point: it has no disk, phase or surface to view from.` (kind: imported, or propagated for orbital elements) |
| Display effect not provided by the page | `<effect> is not available here.` |
| `load xyz` while the ephemeris is loading | `Ephemeris data still loading; load the trajectory again in a moment.` |
| `load xyz` and no file chosen | `No file chosen; nothing loaded.` |
| `load xyz` with a file that has errors | `Not loaded: <file> has <n> error<s>; nothing was plotted.` followed by up to ten errors and warnings with their line numbers |
| `unload` with nothing loaded | `No imported trajectory to unload.` |
| `closest` with no trajectory loaded | `No imported trajectory. Load one with load xyz (or the simulation panel), then: closest <body>.` |
| `closest` with no body | `Use: closest <body>, for example closest Earth. Bodies: …` |
| `closest` with a body that cannot be used | `No closest approach to <body>: <reason>` |

Errors change nothing: the scene, camera, selected body, clock, mode and loaded trajectory stay as they were. (After a failed `closest`, the Scientific panel shows the failure in place of the last result.)

## 5. Matching in the 1.0 terminal

A conforming Astra 1.0 line matches one form of section 2 exactly. The terminal in `commands.mjs` is more permissive than the grammar, and a compiler need not reproduce that: it should report a line outside the grammar as an error. For the record, the terminal tries the forms in this order and runs the first that matches: `mode`, `link`, `date`, `view … from …`, `closest`, then any line containing `goto `, then `jump to `, then `target `, then the fixed forms (`approach` … `show lens flares`), `clear`, `hide orbits`, `show orbits`, then any line containing `hide ` or `show `, then `load xyz`, `unload`. For the lines found by "containing", the object is taken from the space-separated words (`goto`: the second word, `jump to`: the third, `target`: the second; `hide` and `show`: everything after the first word). Anything else is an unknown command.

## 6. Scripts

An Astra 1.0 script is a UTF-8 text file (extension `.astra`) holding a sequence of commands, one per line, executed in order as if typed into the terminal one after another:

- Lines end at LF or CRLF; the line terminator is not part of the command. Empty lines are skipped.
- Each command runs on the state left by the previous ones.
- `load xyz` waits for the user to choose a file before the next line runs.
- A line that is an error (section 4) is reported with its line number. The commands before it have run; whether later lines run is up to the tool that runs the script. A compiler should reject a script with any line outside the grammar before it runs anything.

Example: show the Moon's phase from Earth on 1 June 2030 and keep a link to the scene.

```astra
mode scientific
date 2030-06-01T00:00
hide orbits
view Moon from Earth
link
```

Example: travel through the Jupiter system.

```astra
date 2027-01-01
goto Jupiter
approach
around
target Europa
jump to Europa
```

## 7. Versioning

- This is version **1.0** of the specification. Each revision is dated here and on the scientific site.
- A later 1.x version may add command forms. It does not remove or rename a 1.0 form, and it does not change a 1.0 form's arguments or the state it changes. A script valid in 1.0 has the same effect in every 1.x.
- The answer texts are part of the terminal's interface but not of a script's effect. Correcting the spelling defects marked (sic) in section 3 (`Apporaching`, `hiden`, the answer of `close spline editor`) is allowed in a 1.x version and is recorded in its revision notes.
- A change that removes or changes a 1.0 form needs version 2.0.
- 1.0 has no version declaration inside a script; a script is read as 1.0.

## Future work

Not part of 1.0, and listed here so they are not mistaken for it:

- The English-like scene syntax shown on the public site (objects, observers, images, videos, diagrams).
- The commands marked with an asterisk in the command reference (`info`, `help`, `near`, `find`, `bib`, `links`, `visual_modes`, `point`, `line from … to …`, `spline from … to …`).
- Object names with spaces in `goto`, `jump to`, `target` and `view`, comments, and a version declaration.
