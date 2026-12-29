# Astra in the Solar System terminal

| | |
| --- | --- |
| Implements | Astra 1.1, partially ([specification](https://github.com/SDEscobedo/astra-language-specification)) |
| Revision | 2026-12-29 (`goto Artemis II Launch`; issue #89; reframed as a partial implementation of Astra 1.1, issue #102; orbit categories, issue #182) |
| Status | Available. Describes the commands that the Solar System model's terminal runs on `develop`. |
| Implementation | `apps/solarsystem/src/commands.mjs` (`COMMANDS`, `createController().execute`) and `apps/solarsystem/src/terminal.mjs` (line editing) |
| Published at | `/science/terminal/` on the scientific site |

**Astra** is the language defined in [SDEscobedo/astra-language-specification](https://github.com/SDEscobedo/astra-language-specification), version 1.1. That repository is the only definition of the language. A full compiler for it is developed in [SDEscobedo/astra-compiler](https://github.com/SDEscobedo/astra-compiler).

The terminal of the Solar System model is a **partial implementation** of Astra 1.1, in the sense of section 14 of the specification. It is interactive: each line typed into it is run at once, as an observer action would run inside an `observer` block. It supports the observer actions the model can perform, and it adds commands of its own, which are extensions of the model and not part of Astra. Each command acts on the same scene, camera, selected body, simulation clock and interface mode as the on-screen controls.

This document is the reference of exactly what the terminal accepts, so that the terminal script compiler (`packages/compiler`) has a precise target and users have a reference. It adds no syntax: every command form below is an entry of `COMMANDS`, and a check in `pnpm test` (`scripts/verify-astra-terminal.mjs`) fails if the two lists differ. A line the terminal accepts is not a complete Astra script: a complete script has `space`, `observer` and `output` blocks, and it is compiled by SDEscobedo/astra-compiler, not by the terminal.

## Astra 1.1 in the terminal

| Astra 1.1 | Terminal | Notes |
| --- | --- | --- |
| `goto <object>` | `goto <object>` | |
| `jump to <object>` | `jump to <object>` | |
| `show <object>`, `hide <object>` | `show <object>`, `hide <object>` | also `show orbits`, `hide orbits`, the orbits of one category (`show planet orbits`, …) and the display effects listed in section 2 |
| `around` | `around` | around the current target, by 90°; `around <object>` and `by <angle>` are not supported |
| `zoom`, `zoom in` | `zoom` | by a factor of 1.5; `to <object>` and `by <factor>` are not supported |
| `zoom out` | `-zoom` | the terminal halves the zoom |
| `set orientation target to <object>` | `target <object>` | |
| `set date to <date>` (a universe action) | `date <date>` | |

Not supported: the `space`, `observer` and `output` blocks, declarations, universe actions other than the date, observer positions and other settings, steps, sets, systems, functions, comments and products. The terminal reports such a line as an unknown command.

Extensions of the model, not part of Astra: `mode`, `link`, `camera`, `view … from …`, `approach`, `away`, `-around`, `post processor`, `filters`, `solar filter`, `sunspot filter`, `exposure`, `create spline`, `close spline editor`, `create reference sphere`, `load xyz`, `unload`, `closest` and `clear`. The extended forms of `show` and `hide` (`venus atmosphere`, `lens flares`, `orbits` and `<category> orbits`) are extensions too.

The rest of this document gives the exact form of each terminal line, which is stricter than Astra 1.1 in places: keywords are lower case and exact, and words are separated by exactly one space.

## 1. Lexical rules

1. **Lines.** A command is one line. In the terminal a line ends when Enter is pressed; in a script (section 6) a line ends at LF or CRLF. A line of length zero is skipped. There is no continuation and no separator: one line holds exactly one command.
2. **Keywords.** Keywords are lower-case ASCII words and are matched exactly, so `Goto Mars` is an unknown command.
3. **Spaces.** Tokens are separated by exactly one space (U+0020). Except where a form says otherwise, leading, trailing and repeated spaces are significant: `approach ` (with a trailing space) is not `approach`. The exceptions are:
   - `mode`, `date` and `closest`: spaces around the argument are ignored.
   - `link` and `unload`: spaces before and after the keyword are ignored.
4. **Case.** Object names are case-sensitive and must match a scene object's name exactly (`Mars`, not `mars`). Mode names are case-insensitive (`mode Scientific` is accepted), and so is the name of the event in `goto Artemis II Launch`.
5. **Comments.** The terminal has no comments. A line that starts with `#` or `//` is an unknown command.
6. **Object names.** An object name is the name of an object in the scene: the Sun, the planets, the Moon, the moons of Mars, Jupiter and Saturn in the model (Phobos, Deimos, Io, Europa, Ganymede, Callisto, Mimas, Enceladus, Tethys), Ceres, Vesta and Pluto, and a loaded trajectory under the name its file gives (for example `Juno`).
   - In `goto`, `jump to`, `target` and `view … from …` a name is a single token: it cannot contain a space. A name with a space cannot be used with these commands. `goto Artemis II Launch` is a form of its own: an event, not an object.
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
                  | "goto Artemis II Launch"            (* the event name is case-insensitive *)
                  | "jump to" , sp , name
                  | "target" , sp , name ;
view-command      = "view" , sp , name , sp , "from" , sp , name ;
camera-command    = "camera" | "camera onboard" | "camera boosters" | "camera drone" | "camera pad" | "camera free"
                  | "approach" | "away" | "zoom" | "-zoom" | "around" | "-around" ;

display-command   = "post processor on" | "post processor off"
                  | "filters" | "solar filter on" | "solar filter off"
                  | "sunspot filter on" | "sunspot filter off"
                  | "exposure" | "exposure auto" | "exposure lock" | "exposure" , sp , exposure-value
                  | "create spline" | "close spline editor" | "create reference sphere" ;
exposure-value    = [ "+" | "-" ] , digit , { digit } , [ "." , digit , { digit } ] ;
visibility-command = ( "hide" | "show" ) , sp ,
                     ( "venus atmosphere" | "lens flares" | "orbits"
                     | "planet orbits" | "moon orbits" | "dwarf planet orbits"
                     | "asteroid orbits" | "comet orbits" | spaced-name ) ;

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
| `goto Artemis II Launch` | travel-command | none; the name of the event in any case |
| `jump to <object>` | travel-command | object name (one token) |
| `target <object>` | travel-command | object name (one token) |
| `view <object> from <object>` | view-command | target name, observer name (one token each) |
| `camera` | camera-command | none |
| `camera onboard` | camera-command | none |
| `camera boosters` | camera-command | none |
| `camera drone` | camera-command | none |
| `camera pad` | camera-command | none |
| `camera free` | camera-command | none |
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
| `sunspot filter on` | display-command | none |
| `sunspot filter off` | display-command | none |
| `exposure` | display-command | none |
| `exposure auto` | display-command | none |
| `exposure lock` | display-command | none |
| `exposure <EV>` | display-command | exposure value |
| `create spline` | display-command | none |
| `close spline editor` | display-command | none |
| `create reference sphere` | display-command | none |
| `hide venus atmosphere` | visibility-command | none |
| `show venus atmosphere` | visibility-command | none |
| `hide lens flares` | visibility-command | none |
| `show lens flares` | visibility-command | none |
| `hide orbits` | visibility-command | none |
| `show orbits` | visibility-command | none |
| `hide planet orbits` | visibility-command | none |
| `show planet orbits` | visibility-command | none |
| `hide moon orbits` | visibility-command | none |
| `show moon orbits` | visibility-command | none |
| `hide dwarf planet orbits` | visibility-command | none |
| `show dwarf planet orbits` | visibility-command | none |
| `hide asteroid orbits` | visibility-command | none |
| `show asteroid orbits` | visibility-command | none |
| `hide comet orbits` | visibility-command | none |
| `show comet orbits` | visibility-command | none |
| `hide <object>` | visibility-command | object name (rest of line) |
| `show <object>` | visibility-command | object name (rest of line) |
| `load xyz` | trajectory-command | none; reads a file chosen by the user |
| `unload` | trajectory-command | none |
| `closest <object>` | trajectory-command | body name (rest of line) |
| `clear` | command | none |

## 3. Semantics

When the page opens, only the orbit lines of the planets and moons are visible; the orbits of the dwarf planets, asteroids and comets are hidden until a command shows them.

The state a command can change is: the **interface mode** (Normal or Scientific), the **simulation time** (a UTC instant; positions are evaluated at the matching TDB instant), the **camera** (position, target point and zoom), the **selected body** (the body the camera keeps in view while it moves), the **visibility** of scene objects, the **display effects** (post-processing, exposure, solar filter, Venus atmosphere, lens flares, spline editor, reference sphere) and the **loaded trajectory** (at most one). Every command answers with a text, printed by the terminal on a new line.

| Form | Changes | Answer (success) |
| --- | --- | --- |
| `mode` | nothing | `Mode: <mode>` |
| `mode normal`, `mode scientific` | interface mode; the selected body, camera and simulation time stay as they are | `Mode: <mode>` |
| `date` | nothing | the simulation time in UTC (for example 2030-06-01 00:00:00 UTC), then `(TDB = UTC + <seconds> s). ` followed by where the positions come from at that instant (Horizons tables, validated or approximate moon orbits, outside coverage) and, if a trajectory is loaded, its state |
| `date now` | simulation time set to the current time | as `date` |
| `date YYYY-MM-DD[THH:MM[:SS]]` | simulation time set to that UTC instant. The clock keeps its state: if it is running it advances from there at the real-time rate; if it is held it stays there | as `date` |
| `link` | nothing | an address that reopens the current mode, simulation time and selected body (query parameters `mode`, `date` and `body`, plus `trajectory` or `elements` for a trajectory loaded from this site). The camera position is not included |
| `goto <object>` | selected body; the camera target moves to the object and the camera moves close to it, with a smooth transition. `LC-39B` (Launch Complex 39B, Kennedy Space Center) is a place on Earth: the camera flies from where it is to 355 m south of the pad in about a minute; a drag or the wheel stops it | `Traveling to <object>`, for `LC-39B` followed by a note |
| `goto Artemis II Launch` | selected body, camera and simulation time: the flight of `goto LC-39B`, from where the camera is. On the way the date moves to 2026-04-01 22:34:50 UTC, 22 s before the liftoff. The clock waits there until the camera has arrived (or the user has stopped its flight) and the rocket is loaded, then runs, also if it was held before | `Traveling to the Artemis II launch at LC-39B, Kennedy Space Center: a flight of about a minute from where the camera is. On the way the date moves to 22 s before liftoff, where the clock waits until the camera arrives` |
| `jump to <object>` | as `goto`, without the transition (`LC-39B`: at once 355 m south of the pad) | `Jumping to <object>` |
| `target <object>` | selected body; the camera turns to the object without moving closer (`LC-39B`: as `jump to`) | `Target set to <object>` |
| `camera` | list named cameras | `Cameras: camera onboard, camera boosters, camera drone, camera pad, camera free.` |
| `camera onboard` | select the aft-facing SLS camera within the Artemis II replay window | `Camera: Artemis II onboard.` |
| `camera boosters` | follow the detached booster through the estimated descent | `Camera: Artemis II boosters, beginning at separation.` |
| `camera drone` | fly along with the rocket; drag to turn around it, wheel to go nearer | `Camera: drone, flying along with Artemis II. Drag to turn around it, use the wheel to go nearer.` |
| `camera pad` | switch to the LC-39B camera | `Camera: LC-39B pad.` |
| `camera free` | restore the external camera and manual control | `Camera: free view.` |
| `view <target> from <observer>` | selected body (the target); the camera is placed just above the observer's surface on the line to the target, aimed at it and zoomed so the target fills about half of the view height | `Viewing <target> from <observer>. Phase angle <a> deg, <f> % of the disk lit, ` followed by the data status of the two positions (Horizons tables, validated or approximate). A target at the Sun's center has no phase: `… It is at the Sun's center, the light source: no phase.` With a loaded trajectory as the observer the camera is at the trajectory's position (no lift): `Viewing <target> from <name> <kind note>, the camera at the trajectory's position.` then `Phase angle <a> deg, <f> % of the disk lit; <target>: ` and the target's data status. |
| `approach` | camera moves toward the target by one sixth of its distance | `Apporaching target.` (sic) |
| `away` | camera moves away from the target by one sixth of its distance | `Away from target.` |
| `zoom` | camera zoom multiplied by 1.5 (the position does not change) | `zoom in.` |
| `-zoom` | camera zoom multiplied by 0.5 | `zoom out.` |
| `around` | camera rotates 90° around the target (azimuth) | `Camera rotation around target enabled.` |
| `-around` | camera rotates −90° around the target | `Camera rotation around target enabled.` |
| `post processor on`, `post processor off` | color and contrast post-processing on or off (may slow the animation) | `post processor on`, `post processor off` |
| `filters` | nothing | `(1) solar filter`, `(2) sunspot filter` on two lines |
| `solar filter on`, `solar filter off` | the Sun's texture: STEREO heliographic image, or plain | `solar filter applied. STEREO Heliographic data.`, `solar filter removed.` |
| `sunspot filter on`, `sunspot filter off` | the Sun's texture: the sunspot groups of NOAA/USAF's daily Solar Region Summary nearest the simulation time (lists valid at 24:00 UTC, from 1996; when none is stored for that day or the next, the latest list up to 7 days before), drawn at their Carrington positions with their areas and redrawn when the simulation reaches another day; or plain. Either Sun filter replaces the other | `sunspot filter applied. ` and the list shown, `NOAA/USAF Solar Region Summary for <day> 24:00 UTC<age>: <groups>.` (the number of sunspot groups, or none; `<age>` is empty, or for an older list ` (<days> days before the simulation time: no newer list is stored)`), or that no list is stored for the date; the answer arrives when the lists have loaded. `sunspot filter removed.` |
| `create spline` | opens the spline editor | `spline editor opened` |
| `close spline editor` | closes the spline editor without adding its curve to the scene | `spline editor opened` (sic) |
| `create reference sphere` | adds a reference sphere, or shows it if it exists | `reference sphere created`, or `reference sphere already existed: shown.` |
| `hide venus atmosphere`, `show venus atmosphere` | visibility of Venus's atmosphere layer | `Venus atmosphere hidden`, `Venus atmosphere shown` |
| `exposure`, `exposure auto`, `exposure lock`, `exposure <EV>` | the camera's exposure: set for the day side of the bodies in view, kept as it is, or an exposure value at ISO 100 from -10 to 32 (15 is daylight at Earth; higher is darker). Alone it changes nothing | `exposure automatic, now EV <value>` or `exposure fixed at EV <value>` |
| `hide lens flares`, `show lens flares` | visibility of the Sun's lens flare | `Lens flares off`, `Lens flares on` |
| `hide orbits`, `show orbits` | visibility of every orbit line the scene draws: the planets, moons, dwarf planets, asteroids and comets of `ORBIT_BODIES` (`apps/solarsystem/src/orbit-categories.mjs`) | `orbits hidden`, `orbits shown` |
| `hide <category> orbits`, `show <category> orbits` (category `planet`, `moon`, `dwarf planet`, `asteroid` or `comet`) | visibility of the orbit lines of that category only (`ORBIT_CATEGORIES`): planets from the model's planet table, moons from its moon table (Charon included), dwarf planets from JPL's dwarf planet table plus the Pluto-Charon barycenter's orbit around the Sun, comets from the stored Horizons answers, and asteroids for every other small body, trans-Neptunian objects included, as JPL calls every minor planet an asteroid | `<category> orbits hidden`, `<category> orbits shown` |
| `hide <object>`, `show <object>` | visibility of that object (for a loaded trajectory, its path and marker together) | `<object> hiden` (sic), `<object> shown` |
| `load xyz` | **reads from the user**: opens a file picker; a valid `astra-trajectory/1` or `astra-elements/1` file replaces the loaded trajectory and is drawn, labeled as imported or as propagated (two-body). A file with errors changes nothing | `Loaded <name> from <file>: …` with the samples or validity range, frame, origin, time scale, units, source and the commands to use next; the answer arrives when the file has been read |
| `unload` | removes the loaded trajectory (and deselects it if it was selected) | `Unloaded <name> (trajectory removed from the scene).` |
| `closest <object>` | nothing in the scene; remembers the result for the Scientific panel | closest approach of the loaded trajectory to the body's center within its samples: time (TDB and UTC), distance, altitude above the mean radius, relative speed, the interpolation used, and `Show it: date <UTC date> (UTC), or Go to event in the Scientific panel.` |
| `clear` | nothing | prints nothing (it does not clear the scrollback) |

Notes:

- `goto`, `jump to`, `target`, `hide` and `show` also accept the name of a loaded trajectory. In `view … from …` it can be the observer (the second name), which puts the camera at the trajectory's position at the simulation time, for example to compare the model with a spacecraft's image; it cannot be the target, because a trajectory point has no disk or phase.
- The display effects (`post processor`, `solar filter`, `sunspot filter`, `venus atmosphere`, `spline editor`, `reference sphere`) need the browser. Where the page does not provide one, the command answers `<effect> is not available here.` and changes nothing.
- Only `load xyz` reads input from the user. No command sends anything over the network; `link` only prints an address.

## 4. Errors and messages

Every line is answered. These are the error answers of the terminal, verbatim:

| Situation | Answer |
| --- | --- |
| Line that is no command form | `Unknown command <<line>>` (the line as typed) |
| `mode` with an unknown name | `Unknown mode. Use: mode normal, or mode scientific` |
| `date` with an invalid date | `Invalid date. Use: date YYYY-MM-DD[THH:MM[:SS]] (UTC), or date now` |
| `goto`, `jump to`, `hide`, `show` or `view` with a name that is not in the scene | `Object not found.` |
| `target` with a name that is not in the scene | `Target not found.` |
| `view X from X` | `Choose two different objects.` |
| `view` with a loaded trajectory as the target | `<name> is <a or an> <kind> trajectory point: it has no disk or phase to view.` (kind: imported, or propagated for orbital elements) |
| Display effect not provided by the page | `<effect> is not available here.` |
| `load xyz` while the ephemeris is loading | `Ephemeris data still loading; load the trajectory again in a moment.` |
| `load xyz` and no file chosen | `No file chosen; nothing loaded.` |
| `load xyz` with a file that has errors | `Not loaded: <file> has <n> error<s>; nothing was plotted.` followed by up to ten errors and warnings with their line numbers |
| `unload` with nothing loaded | `No imported trajectory to unload.` |
| `exposure` with anything but `auto`, `lock` or a number | `Use: exposure auto, exposure lock, or exposure <EV>, for example exposure 12.` |
| `closest` with no trajectory loaded | `No imported trajectory. Load one with load xyz (or the simulation panel), then: closest <body>.` |
| `closest` with no body | `Use: closest <body>, for example closest Earth. Bodies: …` |
| `closest` with a body that cannot be used | `No closest approach to <body>: <reason>` |

Errors change nothing: the scene, camera, selected body, clock, mode and loaded trajectory stay as they were. (After a failed `closest`, the Scientific panel shows the failure in place of the last result.)

## 5. Matching in the terminal

A conforming terminal line matches one form of section 2 exactly. The terminal in `commands.mjs` is more permissive than the grammar, and a compiler need not reproduce that: it should report a line outside the grammar as an error. For the record, the terminal tries the forms in this order and runs the first that matches: `mode`, `link`, `date`, `camera`, `view … from …`, `closest`, then any line containing `goto `, then `jump to `, then `target `, then the fixed forms (`approach` … `show lens flares`), `clear`, `hide orbits`, `show orbits`, then `hide <category> orbits` and `show <category> orbits`, where the terminal also accepts the plural of the category (`hide asteroids orbits`, `show dwarf planets orbits`), then any line containing `hide ` or `show `, then `load xyz`, `unload`. For the lines found by "containing", the object is taken from the space-separated words (`goto`: the second word, `jump to`: the third, `target`: the second; `hide` and `show`: everything after the first word). Anything else is an unknown command.

## 6. Scripts

A terminal script is a UTF-8 text file (extension `.astra`) holding a sequence of commands, one per line, executed in order as if typed into the terminal one after another:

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

## 7. Revisions

- Each revision of this reference is dated here and on the scientific site.
- A later revision may add command forms. It does not remove or rename a form, and it does not change a form's arguments or the state it changes, so a terminal script keeps its effect.
- The answer texts are part of the terminal's interface but not of a script's effect. Correcting the spelling defects marked (sic) in section 3 (`Apporaching`, `hiden`, the answer of `close spline editor`) is allowed and is recorded in the revision notes.
- When the terminal supports more of Astra (for example `around <object>` or comments), its forms follow the Astra specification.

## Future work

Not supported by the terminal yet, and listed here so they are not mistaken for it:

- The rest of Astra 1.1: blocks, declarations, positions, steps, sets, systems, functions and products. Complete scripts are for SDEscobedo/astra-compiler.
- The commands marked with an asterisk in the command reference (`info`, `help`, `near`, `find`, `bib`, `links`, `visual_modes`, `point`, `line from … to …`, `spline from … to …`).
- Object names with spaces in `goto`, `jump to`, `target` and `view`, comments, and the `Astra 1.1` version line.
