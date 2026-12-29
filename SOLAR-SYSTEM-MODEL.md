# Solar System model requirements

These requirements apply to new model work and changes to the existing model. A feature is scientifically validated only for the data, dates, methods, and tolerances that have been checked.

## One model, two skins

- Normal and Scientific modes must share the same bodies, epoch, ephemerides, physical dimensions, orientation, and illumination geometry. Changing skins must preserve the selected body, camera, and simulation time.
- Normal mode may simplify controls and labels. Scientific mode must expose the simulation time and time scale, relevant units and coordinate frame, data provenance, and active display approximations.
- Educational exaggeration, stylized views, and brightness adjustments are display options. Label them where users could mistake them for physical values. Scientific measurements must come from model coordinates and physical dimensions.

## Command terminal

- Keep the existing in-model terminal as an interactive way to control the Solar System model with commands. The terminal and graphical controls must operate on the same scene state.
- Contributors may refactor or replace the terminal code, dependencies, and setup as needed. Preserve existing command names, arguments, and behavior. Keep the terminal accessible when switching skins, even if a skin collapses it by default.
- When changing the terminal or mode switcher, verify that representative existing commands still work and that switching skins preserves the scene state.

## Astronomical data and accuracy

- Use traceable published sources for body positions, velocities, sizes, and orientation. JPL Horizons and NASA NAIF SPICE are reference sources. Other sources are acceptable when their suitability and provenance are documented. Texture maps and shape models need source and license attribution. Label artistic or reconstructed surface detail.
- Record the source or query, data version or retrieval date, target and origin IDs, frame, units, time scale, and valid date range as applicable. Publish the sampling and interpolation method for tabulated ephemerides. Pin the source data or retain a reproducible retrieval recipe.
- Fetch every astronomical value from its source during the work; never use values recalled from memory or training data, even well-known constants. Cite the exact URL or API query and the retrieval date next to the value (in code comments, data files, or the PR description). If a source cannot be reached, stop and report it instead of substituting a remembered value.
- Evaluate all bodies at the same simulation instant. Transform positions, velocities, and orientations consistently. Distinguish a body's center from its system barycenter and a geometric state from an observer-dependent apparent position.
- Define accuracy tolerances per use case and validated date range. Compare against reference values before making quantitative accuracy claims. Outside data coverage, show that the data are unavailable or explicitly label an approximate model and its validity. Keep synthetic demonstration data visibly identified.
- Keep physical coordinates independent of render transforms. Use physical distance, radius, and time for calculations. Label enlarged bodies, compressed distances, schematic orbits, and accelerated time where applicable. Derive surface orientation from documented rotation and pole data when presenting real surface geometry.

## Illumination and appearance

- Use the Sun as the primary light source for planetary bodies. Compute the direction to the Sun from the physical Sun and body positions at the scene epoch. The day side, terminator, and phase must follow that geometry independently of camera angle, zoom, or skin.
- Use inverse-square distance falloff for physical sunlight irradiance. Compute it from physical distances even when the rendered scene uses a compressed scale. Exposure and tone mapping may improve readability while preserving the lighting geometry. A visually normalized presentation must be identified when used for brightness comparisons.
- Decorative sky, ambient fill, city lights, and atmospheric effects must stay separate from direct sunlight. Keep unmodeled fill out of scientific illumination views, or disclose it as a display aid.
- Eclipse and transit calculations must use physical body sizes and positions. If the app claims to show penumbra or contact times, account for the finite angular size of the Sun and validate against a reference event. Label simplified shadows and omit unsupported event timing claims.

## Imported trajectories

- Require timestamped positions with units, frame, origin, and time scale. Support velocity only when its units and interpretation are defined. Flag ambiguous or unsupported metadata before plotting a trajectory as scientific data.
- The input format and its validation are specified in [apps/solarsystem/docs/trajectory-import.md](apps/solarsystem/docs/trajectory-import.md) (version 1, pending maintainer review) The same page documents the transformation into the model frame, origin, unit and time scale, the interpolation methods, and their validated tolerances (src/trajectory-transform.mjs, pending maintainer review), and how a file is loaded in the model with `load xyz`, the simulation panel or `?trajectory=`, and displayed as imported data (#71, pending maintainer review). It also documents the closest approach of a trajectory to a body (`closest <body>` and the Scientific panel readout), its method and numerical tolerance, and its validation on the Juno Earth flyby of 2013-10-09 against JPL Horizons and the published NASA time and altitude, with the measured deviations (#72, pending maintainer review). Files relative to the Solar System barycenter are moved to the Sun's center with a Horizons table of the Sun about the barycenter (DE441, 2000–2031, validated within 100 m; the page also records that Horizons relates spacecraft files to the barycenter with a different planetary ephemeris than to the Sun) (#82, pending maintainer review).
- Osculating orbital elements for propagated trajectories are read in the `astra-elements/1` format specified in [apps/solarsystem/docs/elements-import.md](apps/solarsystem/docs/elements-import.md) (elliptic heliocentric orbits, ECLIPJ2000, TDB, with the central body's GM and its source; #84, pending maintainer review). They are propagated with a two-body Keplerian model (src/propagate.mjs) whose deviation from JPL Horizons is measured and documented on the same page, with a validity range of 30 days (below 1 000 km) and 100 days (below 10 000 km) for the Bennu test case; propagated samples are marked as such (#85, pending maintainer review). An elements file loads like a trajectory file (`load xyz`, **Load file…**, `?elements=`) and is drawn over the validity range, labeled "propagated (two-body)", with the epoch, GM and source, model and validity range in the Scientific panel and no data outside the range (#86, pending maintainer review).
- Transform the trajectory into the shared model frame and evaluate it against the bodies at the same time. Document interpolation and show sample boundaries. Label imported, interpolated, and propagated values where the distinction matters. Propagated results need a stated model, assumptions, and validity range.

## Verification for model changes

- For changes to physical behavior, keep reproducible reference inputs and expected results with the change. Record the frame, origin, time scale, units, date range, and tolerance.
- Check representative body positions and orientations at multiple dates. For lighting changes, check a known phase or terminator geometry and confirm that switching skins or moving the camera does not move the day–night boundary. For eclipse or trajectory changes, check a documented event and report deviations.
- State what you verified in the pull request and identify any display approximations or untested claims. Scientific changes require maintainer review.

### Verified position accuracy

`apps/solarsystem/scripts/verify-accuracy.mjs` compares the model's positions of the planets and the Moon with JPL Horizons. It is part of `pnpm test` and runs at the start of the Solar System app build, so `pnpm build` fails in CI and in Netlify builds when a tolerance is exceeded. The test starts from UTC simulation instants and evaluates them as the app does: the model's UTC to TDB conversion, then the body's tabulated ephemeris at that instant. Horizons evaluates the same UTC instants with its own time conversion.

- Reference values: [apps/solarsystem/test/fixtures/horizons-accuracy-reference.json](apps/solarsystem/test/fixtures/horizons-accuracy-reference.json), retrieved from the Horizons API on 2026-12-11. The file stores the exact query URL of every reference. Refresh it with `node scripts/fetch-horizons.mjs --accuracy` (from `apps/solarsystem`), which also runs as part of `pnpm fetch:ephemeris`.
- Dates: 11 UTC instants inside the data coverage from 2000-01-01T00:00Z to 2030-12-31T23:58Z. They include both ends of coverage, 30 s on each side of the 2006-01-01 leap second, and the retrieval date.
- Frame and units: ecliptic of J2000.0 (Horizons `REF_PLANE=ECLIPTIC`, `REF_SYSTEM=ICRF`). Positions are geometric, with no light-time or aberration correction, in au; errors are reported in km (1 au = 149 597 870.700 km, from the Horizons output).
- Origins: the Sun's center (`500@10`) for the planets, and the Earth's center (`500@399`) for the Moon as it is placed in the scene. The Moon is also compared heliocentrically, because that position sets its sunlight.
- Time scale: the model's TDB − UTC must match Horizons TDB − UT within 1 ms at every instant.
- Use case: visual placement of bodies and of the Sun direction in the interactive model. These are not eclipse, occultation or navigation tolerances. Each tolerance is about 1.5 to 2 times the largest error measured with the data retrieved on 2026-12-10. That margin lets the gate catch a regression in the data, the interpolation, the frame or the time scale. A 1 s time error alone moves Earth about 30 km.

| Comparison | Horizons target (source) | Tolerance | Largest error measured |
| --- | --- | --- | --- |
| Mercury | 199 (DE441) | 25 km | 10.4 km |
| Venus | 299 (DE441) | 75 km | 45.8 km |
| Earth | 399 (DE441) | 30 km | 19.6 km |
| Moon, from Earth | 301 from 500@399 (DE441) | 100 km | 60.8 km |
| Moon, heliocentric | 301 (DE441) | 100 km | 47.5 km |
| Mars | 499 (mar099) | 50 km | 20.7 km |
| Jupiter, Saturn, Uranus and Neptune system barycenters (the points the scene places) | 5, 6, 7, 8 (DE441) | 20 km each | 7.4 km |
| Jupiter body center | 599 (jup365_merged) | 300 km | 203 km |
| Saturn body center | 699 (sat441l) | 400 km | 305 km |
| Uranus body center | 799 (ura184_merged) | 2 500 km | 1 678 km |
| Neptune body center | 899 (nep098_merged) | 600 km | 413 km |

The scene places each giant planet at its system barycenter, so its body-center tolerance includes an approximation, not only interpolation error. For Jupiter and Saturn, the difference is the planet's offset from the barycenter, up to 206 km and 305 km at the reference dates. For Uranus and Neptune, the offset is small (up to 36 km and 74 km). Most of the difference comes from a disagreement between two Horizons sources. The heliocentric center comes from the satellite ephemeris (ura184, nep098), and the barycenter comes from DE441; the two differ by up to 1 691 km and 430 km. The test prints this breakdown. Positions outside the coverage, Pluto, Ceres, Vesta and the moons that use two-body elements are not part of this gate.

`apps/solarsystem/scripts/verify-moons.mjs` (part of `pnpm test`) checks those moons (Phobos, Deimos, Mimas, Enceladus, Tethys) against Horizons positions relative to their parent. Their elements are relative to the parent's body equator and are rotated to the ecliptic of J2000.0 with the parent pole Horizons uses (issue #87). A moon is labeled validated only inside the window around the elements epoch where its error stays within 1 % of its distance from the parent, and approximate at other dates. The windows, the measured poles and the queries are in `apps/solarsystem/data/horizons/PROVENANCE.md`; the script prints the errors before and after the pole rotation at 14 dates from 2000 to 2031. See `scripts/verify-ephemeris.mjs` for the off-grid interpolation and extrapolation reports.

Reference documentation includes [JPL Horizons](https://ssd.jpl.nasa.gov/horizons/manual.html), [NAIF SPICE reference frames](https://naif.jpl.nasa.gov/pub/naif/toolkit_docs/C/req/frames.html), and [NAIF planetary constants](https://naif.jpl.nasa.gov/pub/naif/toolkit_docs/C/req/pck.html).

Io, Europa, Ganymede and Callisto use [Jupiter-centered Horizons interpolation](apps/solarsystem/docs/galilean-orbits.md). The Galilean checks cover off-grid positions and velocities, shadow and eclipse contacts, and continuity at the edges.
