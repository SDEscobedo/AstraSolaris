# Solar System model audit

Audited on 2026-12-09 against the checked-out `develop` branch for issue #22. This describes implementation, not validated astronomical accuracy. No model, data, or runtime code was changed. Paths and line numbers refer to this checkout; links are relative to this document.

## Scope and entry point

The active Solar System page loads `build/astra.js` and creates `ASTRA.App` ([app/solarsystem.html:30–31, 80–82](../app/solarsystem.html#L30)). Rollup builds that bundle from `src/astra.js`, not the empty `src/solarsystem.js` ([rollup_config.js:4–13](../rollup_config.js#L4)). `App.init` creates the scene, Sun, stars, planets, dwarf planets, and camera controls ([src/astra.js:20–82](../src/astra.js#L20)). Gallery examples are separate entry points ([rollup_config.js:15–69](../rollup_config.js#L15)); their lighting and animation do not establish behavior in this app.

## Positions, data, epoch, frame, and units

> **Resolved (issue #23).** Body positions now come from JPL Horizons data in [data/horizons/](../data/horizons/), loaded by [src/ephemeris.mjs](../src/ephemeris.mjs). The planets, the Moon, Ceres, Vesta and Pluto are interpolated from tabulated geometric states (TDB, ecliptic of J2000.0) inside the declared coverage. Outside that coverage they are extrapolated as two-body orbits. Phobos, Deimos, the Galilean moons, Mimas, Enceladus and Tethys use a two-body orbit from Horizons elements at one epoch. Since issue #87 these orbits are rotated from the parent's body equator to the ecliptic with the pole Horizons uses; each moon is labeled validated inside a window where it stays within 1 % of Horizons positions, and approximate elsewhere. Sources, queries, coverage, frame, origin and the time-scale conversion are in [PROVENANCE.md](../data/horizons/PROVENANCE.md). The `data/*_run.csv` tables still supply sizes, obliquity and appearance, but not placement. The simulation panel and the terminal `date` command name the bodies in each of these groups (issue #45). `pnpm test` runs the checks. The text below describes the code before that change.

### Active tables

`CreatePlanets` downloads `data/moons_run.csv`, then the requested planet table with embedded Papa Parse. The default is `data/planets_run.csv`; initialization makes a second call for `data/dwarf_planets_run.csv` ([src/model_constructor.js:164–200](../src/model_constructor.js#L164), [src/astra.js:71–74](../src/astra.js#L71)). Rows require a positive equatorial radius. Thus the populated dwarf rows include Ceres and Pluto, while the blank-radius rows are skipped ([data/dwarf_planets_run.csv:1–6](../data/dwarf_planets_run.csv#L1)). Moons are matched by `Moon of` to their parent's system name ([src/model_constructor.js:286–316](../src/model_constructor.js#L286)). `data/artificial_satellites_run.csv` is not loaded by initialization; the separate `CreateArtificialSatellites` helper is not called there and contains unresolved identifiers such as `MoonsData` and `Modelulr` ([src/model_constructor.js:404–436](../src/model_constructor.js#L404)).

The loader reads eccentricity, inclination, ascending-node longitude, the column named `Argument_of_periapsis`, semimajor axis, obliquity, equatorial radius, and visual assets. It converts angular fields from degrees to radians and multiplies semimajor axes labeled `[UA]` by the render AU scale ([src/model_constructor.js:192–244](../src/model_constructor.js#L192)). The tables also have mean-longitude, rotation-period, right-ascension, declination, and reference-date columns, but these are not read for placement or spin ([data/planets_run.csv:1–9](../data/planets_run.csv#L1), loader above). No common position epoch is assigned. In particular, neither these numbers nor the unused Horizons files justify calling the active snapshot J2000.

### Placement, not propagation

`CreatePlanet` constructs an ellipse with center `(-a e, 0)` and radii `a` and `a sqrt(1-e²)`, samples it into an orbit line, and places the body system at `Orbit_Line.getPoint(t)` ([src/model_constructor.js:596–625, 749–750](../src/model_constructor.js#L596)). The active planet calls pass fixed `t=0.75` for textured non-Earth planets and `t=0.5` for Earth and the untextured branch; moon calls pass `t=0.7` ([src/model_constructor.js:223–244, 255–262](../src/model_constructor.js#L223), [357–395](../src/model_constructor.js#L357)). These are dimensionless curve parameters, not timestamps or mean anomalies.

There is **no active orbital propagation**: no Kepler-equation solve, numerical integration, ephemeris interpolation, or per-frame orbital-position update. `SolarSystemUpdate` changes selected rotations and the corona orientation only ([src/model_constructor.js:789–821](../src/model_constructor.js#L789)). Bodies therefore stay at arbitrary fixed locations on the constructed ellipses while some surfaces rotate.

### Implemented coordinates and dimensions

The Sun is fixed at the scene origin ([src/model_constructor.js:116–143](../src/model_constructor.js#L116)). Planet positions are relative to that origin; moon systems are children of the parent system, rather than independently evaluated barycentric states. Orbit geometry starts in the local XY plane. The body system is rotated by +90° about X; the enclosing group applies -90° X, +90° Z, node and periapsis rotations, then inclination about a constructed node direction ([src/model_constructor.js:749–776](../src/model_constructor.js#L749)). This is the exact scene-transform recipe, not a documented ICRF/J2000 transformation. The loader treats the periapsis column literally as an argument; its source convention has not been established by this audit.

Moon rows identify `ecliptic` or `Laplace` reference planes ([data/moons_run.csv:1–6](../data/moons_run.csv#L1)). (Replaced by issue #87: the moon orbits are rotated with the parent's pole; see PROVENANCE.md.) Every non-`ecliptic` value is handled by adding a parent-obliquity rotation about world X, labeled “Correction for Laplace Plane”; there is no body-specific Laplace-plane transformation ([src/model_constructor.js:313–316, 773–776](../src/model_constructor.js#L313)). The global frame's pole, zero longitude, epoch, and center-versus-barycenter interpretation are not supplied as metadata.

Render units are defined by `escala=5` for the reference Earth radius and `UA=23454.8*escala` for an AU ([src/astra.js:22–24](../src/astra.js#L22)). Table equatorial-radius ratios multiply `EarthScale`, and semimajor axes multiply `UA`; these are implementation constants, not freshly sourced measurements. Spheres use a single radius; the polar-radius and mass columns are unused ([src/model_constructor.js:192–200, 719–726](../src/model_constructor.js#L192)). Mesh assets instead use their supplied model scale ([src/model_constructor.js:679–699](../src/model_constructor.js#L679)). Physical states are not stored separately from the Three.js transforms: `UserData` contains already scaled semimajor axis and radius ([src/model_constructor.js:600–607](../src/model_constructor.js#L600)).

### Stored Horizons output was unused

At the time of this audit, `data/ephemeris/` held Horizons vector and osculating-element exports (for example, daily Earth states from 2000-07-09 through 2024-07-09 TDB, generated in 2020 from DE431mx). No active loader consumed them: the constructor's unused `url` array pointed to a repository-root `/ephemeris` path, and there was no sampling, interpolation or coverage check. Their TDB time scale, frame and dates could therefore not be attributed to the active scene.

Issue #23 removed those exports. Their replacement in [data/horizons/](../data/horizons/) is fetched by [scripts/fetch-horizons.mjs](../scripts/fetch-horizons.mjs) and is the data the scene uses. [manifest.json](../data/horizons/manifest.json) lists the files and the coverage, and each body file stores its exact query and the verbatim Horizons header. [moons.json](../data/horizons/moons.json) holds the moon element sets and [time-scale.json](../data/horizons/time-scale.json) the leap-second table. [PROVENANCE.md](../data/horizons/PROVENANCE.md) records the retrieval for each body.

## Time and orientation

> **Partly resolved (issue #23).** A simulation clock now sets the instant for all positions and rotations. It can be held, stepped or set to an exact UTC or TDB time, and is converted to TDB with the NAIF leapseconds kernel (see [PROVENANCE.md](../data/horizons/PROVENANCE.md#time-scale)). Spin periods, offsets and tilts are still unchanged display values, not a sourced orientation model. The text below describes the code before that change.

There is no settable simulation date, pause, rate, seek, or displayed time scale. `THREE.Clock` supplies camera-control delta time; its elapsed time is read but not used to position bodies ([src/astra.js:13–14, 437–447](../src/astra.js#L437)). Each frame independently reads `Date.now()` in `SolarSystemUpdate`: JavaScript wall-clock milliseconds since the Unix epoch, not an explicit astronomical UTC/TT/TDB conversion ([src/model_constructor.js:789–815](../src/model_constructor.js#L789)). No leap-second handling or conversion to Julian dates exists in this path.

`MILISECARC` converts milliseconds to one turn per nominal 24-hour day ([src/model_constructor.js:7–8](../src/model_constructor.js#L7)). Mercury and Jupiter spins divide that angle by hard-coded periods; Earth adds a hard-coded angular offset, and its cloud layer rotates at 17 times that angle “just for visual effect.” The Sun instead increments its rotation by a fixed amount **per frame**, so it depends on frame rate. Other planet spins are not advanced here. Moon orientation uses `lookAt` with Earth's local mesh position, followed by overwriting Y rotation, rather than a documented synchronous-rotation solution using consistent world coordinates ([src/model_constructor.js:791–819](../src/model_constructor.js#L791)). Obliquity is applied as a positive X tilt, without a pole/prime-meridian model ([src/model_constructor.js:693–699, 724–736](../src/model_constructor.js#L724)). There is no single shared astronomical instant governing positions and surface orientation.

## Lighting, day/night, and phases

> **Resolved (issue #28).** The light is now `PointLight(color, intensity, distance 0, decay 0)` at the Sun's center, placed each frame from the Sun's physical position. Shadow casting is off, and phases are validated against JPL Horizons and USNO; `node scripts/verify-illumination.mjs` runs the checks. Brightness is visually normalized and labeled, and the inverse-square value is shown in Scientific mode. See [lighting.md](lighting.md). The text below describes the code before that change.

A point light named `sunligth` is attached at the Sun's origin. Planet and moon surfaces generally use `MeshStandardMaterial`, so surface normals and direction toward this light produce the lit hemisphere and terminator; the camera sees different fractions of it as it moves. There is no explicit phase-angle or illuminated-fraction calculation. Camera movement does not reposition the light, but this is illumination of the static render geometry, not a validated phase at a date ([src/model_constructor.js:130–143, 223–238, 327–329](../src/model_constructor.js#L130), [src/astra.js:437–447](../src/astra.js#L437)).

The light construction passes `{color, decay:2, intensity:1}` as **one object**, although the pinned Three.js release uses positional `PointLight(color, intensity, distance, decay)` arguments. Consequently the apparent `decay:2` setting is not applied. The main renderer also never enables physically correct lighting or sets a physical irradiance scale ([src/model_constructor.js:134](../src/model_constructor.js#L134), [src/astra.js:57–64](../src/astra.js#L57), [package.json](../package.json), locked in [pnpm-lock.yaml](../../../pnpm-lock.yaml)). Dependency inspection of Three.js 0.125.2 confirmed the signature and default decay of 1 in `node_modules/three/src/lights/PointLight.js:4–28`, and default `physicallyCorrectLights=false` in `node_modules/three/src/renderers/WebGLRenderer.js:112`. This is not physical inverse-square solar irradiance; no separate calculation uses physical Sun–body distances.

`castShadow=true` and a tiny shadow-map configuration are set on the light, but this app never enables renderer shadow maps or sets ordinary body meshes to cast/receive shadows. There is no active validated eclipse/penumbra/contact-time model ([src/model_constructor.js:136–141, 719–745](../src/model_constructor.js#L136), [src/astra.js:57–64](../src/astra.js#L57)). A day/night boundary from direct surface shading does not establish mutual-body eclipses.

The Sun and its large corona plane are emissive; the corona faces the camera each frame. Stars are randomly placed points, lens flares are decorative and hidden initially, Saturn's ring uses unlit `MeshBasicMaterial`, and Earth's cloud layer is a transparent shell. There is no ambient light or city-light layer added by the active initialization. Optional postprocessing changes image appearance, not physical illumination ([src/model_constructor.js:51–124, 145–160, 273–283, 738–742, 791–815](../src/model_constructor.js#L51), [src/effects.js:47–69](../src/effects.js#L47)).

## Terminal and scene control

The page loads CDN xterm 3.14.5, despite package.json declaring xterm ^4.10.0 ([app/solarsystem.html:28–31](../app/solarsystem.html#L28), [package.json:30–33](../package.json#L30)). It creates an eight-row terminal, collects typed/pasted input, supports backspace, and stores submitted strings in an `entries` array without implementing history navigation. On Enter it synchronously calls `app.CommandExecute(curr_line)` and writes the returned response ([app/solarsystem.html:80–148](../app/solarsystem.html#L80)). That dispatcher closes over the same scene and camera controls as the travel buttons: both use `GoPlanet` ([src/astra.js:85–119, 159–205, 485–500](../src/astra.js#L159)). This is direct JavaScript dispatch, not an Astra compiler or remote interpreter.

### Implemented command branches

Commands and scene names are case-sensitive. Exact-string branches require the shown spelling; argument branches use unanchored regex matching and space splitting rather than a formal parser ([src/astra.js:159–432](../src/astra.js#L159)).

| Command | Current behavior | Implementation |
| --- | --- | --- |
| `goto <name>` | Smooth travel to named object; first argument token only. | `src/astra.js:162–176` |
| `jump to <name>` | Same travel with transitions disabled; third token is the name. | `src/astra.js:178–192` |
| `target <name>` | Aim at object's current world position. | `src/astra.js:194–210` |
| `approach`, `away` | Dolly by plus/minus one-sixth of target distance. | `src/astra.js:212–226` |
| `zoom`, `-zoom` | Call camera zoom with plus/minus half current zoom. | `src/astra.js:228–234` |
| `around`, `-around` | Single plus/minus π/2 rotation about target; not continuous orbiting. | `src/astra.js:236–242` |
| `post processor on`, `post processor off` | Enable effects and GUI, or disable and close GUI. | `src/astra.js:244–252` |
| `filters` | Print the solar-filter listing. | `src/astra.js:254–255` |
| `solar filter on`, `solar filter off` | Replace Sun material and change corona opacity. | `src/astra.js:257–272` |
| `create spline`, `close spline editor` | Open/close geometry editor and toggle its render updates. | `src/astra.js:274–284` |
| `create reference sphere` | Create the reference grid, or show the existing one. | `src/astra.js:286–296` |
| `hide venus atmosphere`, `show venus atmosphere` | Swap Venus surface/cloud texture material. | `src/astra.js:298–305` |
| `hide lens flares`, `show lens flares` | Toggle named lens-flare object. | `src/astra.js:307–313` |
| `clear` | Only clears a dispatcher-local variable; does not clear terminal scrollback and returns no response. | `src/astra.js:317–318` |
| `hide orbits`, `show orbits` | Toggle a hard-coded list of orbit names, without missing-object guards. | `src/astra.js:320–376` |
| `hide <name>`, `show <name>` | Toggle a scene object's visibility; joins remaining tokens, allowing spaces. | `src/astra.js:378–412` |
| `load xyz` | Returns “not implemented”; import code is commented out. | `src/astra.js:414–426` |
| Other input | Return an unknown-command message. | `src/astra.js:428–432` |

The table inventories dispatcher branches, not browser-tested success guarantees. Async asset creation means targets may not exist yet. Help is linked from the terminal header, but differs from implementation: for example it says `around` rotates 45°, whereas code rotates π/2 ([app/solarsystem.html:75](../app/solarsystem.html#L75), [app/astra_commands_reference.html:55–56](../app/astra_commands_reference.html#L55)).

### Localhost WebSocket

> **Resolved (issue #27).** The WebSocket was removed. Commands run in the page through `src/commands.mjs`, which the on-screen buttons share; `node scripts/verify-commands.mjs` checks both routes. The text below describes the code before that change.

The page unconditionally creates `new WebSocket("ws://localhost:3000", "echo-protocol")`. Its `term.prompt` can send JSON `{method:"command", command:curr_line}`; incoming messages are parsed as JSON and their `.data` written to the terminal ([app/solarsystem.html:90–112](../app/solarsystem.html#L90)). In the normal Enter path, however, `curr_line` is cleared **before** `term.prompt()` runs, so it sends nothing; local scene execution has already happened ([same file:114–129](../app/solarsystem.html#L114)). Socket replies only print text and clear input; they never reach `CommandExecute`.

`localhost` means the visitor's own computer, not Netlify. The repository supplies no matching WebSocket server, startup script, connection/error handling, or ready-state check ([package.json:11–14](../package.json#L11), socket code above). An absent local server fails the connection; HTTPS hosting may also block insecure `ws://` as mixed content. Browser behavior was not exercised in this documentation-only audit. A local WebSocket service is not required by the direct command-dispatch path.

## Gaps suitable for follow-up issues

Each item is a bounded starting point; requirement references point to [SOLAR-SYSTEM-MODEL.md](../../../SOLAR-SYSTEM-MODEL.md).

- **Define the active data contract and provenance.** Establish sources, retrieval recipes, epochs, frame/origin IDs, units, time scales, validity, and the periapsis-column convention for the run tables; do not inherit metadata from unused exports. Evidence: tables and loader above. Requirements: lines 19–23.
- **Implement shared dated body states.** *(Resolved by issue #23 with interpolated Horizons tables, labeled extrapolation outside coverage, and approximate element orbits for the moons; see [PROVENANCE.md](../data/horizons/PROVENANCE.md).)* Replace fixed curve parameters with a documented ephemeris/propagation method, consistent body instants, interpolation and coverage handling. Evidence: `src/model_constructor.js:749–821`. Requirements: lines 20–24.
- **Introduce one simulation clock.** *(Resolved by issue #23 for positions and the time scale. Spin rates are still display values.)* Add explicit time scale, set/pause/rate controls, and route orbital and rotational evaluation through it instead of wall-clock and per-frame updates. Evidence: `src/astra.js:437–447`, `src/model_constructor.js:789–819`. Requirements: lines 8, 22, 24.
- **Separate physical coordinates from render geometry.** Define transformations, center/barycenter semantics, physical dimensions, and moon-plane conversions independently of scene hierarchy and mesh scales. Evidence: `src/model_constructor.js:313–316, 600–607, 749–776`. Requirements: lines 22–24.
- **Source and validate body orientations.** *(Partly resolved by issue #87: the moon orbits of Mars, Jupiter and Saturn use the parent pole Horizons uses for REF_PLANE=BODY, measured from Horizons and checked against Horizons positions by `scripts/verify-moons.mjs`; the displayed spin axes of those three planets and Saturn's ring point at that pole. Prime meridians, spin rates and the other bodies' axes are still display values.)* Replace ad hoc tilts, spin constants, and Moon local-coordinate aiming with documented pole/prime-meridian and rotation models. Evidence: `src/model_constructor.js:724–736, 789–819`. Requirements: lines 19, 22, 24, 41.
- **Correct and validate sunlight.** *(Resolved by issue #28 for direction, terminator and phase; see [lighting.md](lighting.md). The rendering does not dim with distance and is labeled as visually normalized.)* Fix the positional light-constructor arguments, evaluate direction and inverse-square irradiance from physical states, and validate terminators/phases independently of camera and presentation. Evidence: `src/model_constructor.js:134–143`, `src/astra.js:57–64`. Requirements: lines 28–29, 41.
- **Define eclipse support.** Either label shadows unsupported or implement physical occlusion with finite-Sun geometry and reference-event tests before claiming eclipse/contact accuracy. Evidence: shadow setup and disabled renderer path above. Requirements: lines 31, 41.
- **Disclose display aids and asset provenance.** Attribute textures/meshes and licenses, label fictional/reconstructed detail (including `4k_ceres_fictional.jpg`), stylized clouds, corona, rings and postprocessing. Evidence: `data/dwarf_planets_run.csv:2`, `src/model_constructor.js:118–124, 273–283, 815`, `src/effects.js:47–69`. Requirements: lines 9, 19, 24, 30.
- **Add Normal/Scientific skins over shared state.** Provide metadata and approximation visibility in Scientific mode, preserve selection/camera/time on switching, and retain terminal access. Current initialization and page have a single interface: `src/astra.js:20–156`, `app/solarsystem.html:55–150`. Requirements: lines 7–15.
- **Make the terminal contract reliable.** Preserve names/arguments while reconciling help, `clear`, readiness, missing-object handling, and xterm versions; decide the intended role of the unused localhost bridge and handle connection failures. Evidence: terminal sections above. Requirements: lines 13–15.
- **Implement metadata-aware trajectory import.** Replace `load xyz` stub with timestamped inputs, unit/frame/origin/time-scale validation, transformations, interpolation and sample-boundary display. Evidence: `src/astra.js:414–426`. Requirements: lines 35–36.
- **Add scientific reference fixtures and tolerances.** Establish representative multi-date positions/orientations, phase/terminator and later event tests, with explicit validated ranges. No test script or model test fixtures were found in the checkout. Evidence: `package.json:11–14`; current fixed-position and rotation paths above. Requirements: lines 23, 40–42.

## Verification and limits

Read `AGENTS.md`, `PROJECT.md`, and the model requirements; confirmed branch/layout using read-only git status and package scripts. Traced the page → Rollup entry → scene construction/update and terminal dispatcher; searched source/page references for ephemeris, time, lighting, and WebSocket usage. Read the stored Earth Horizons headers directly and inspected the installed pinned Three.js light API to distinguish intent from actual configuration. All numerical values here quote checked-in implementation or stored-file metadata; no new scientific values or accuracy claims were introduced.

No automated test script or test fixtures were found. No build was run, and no browser/UI verification was performed because this changes documentation only. This audit does not validate positions, orientations, phases, or assets against external scientific references. Checked all 53 local documentation links and their line anchors for valid paths and in-range lines. There is no runtime, scientific-behavior, compatibility, or deployment-configuration change.

Updated for issue #45: added the resolution notes for issue #23 and replaced the links to the removed `data/ephemeris/` exports with the current `data/horizons/` layout. Every local link in this document resolves to an existing file. Line anchors into source files still refer to the audited checkout.

Updated for issue #87: noted the parent-pole rotation and validation windows of the element moons in the issue #23 note, the moon-plane paragraph and the orientation recommendation.
