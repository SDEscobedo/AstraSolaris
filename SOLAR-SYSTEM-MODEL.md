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
- Transform the trajectory into the shared model frame and evaluate it against the bodies at the same time. Document interpolation and show sample boundaries. Label imported, interpolated, and propagated values where the distinction matters. Propagated results need a stated model, assumptions, and validity range.

## Verification for model changes

- For changes to physical behavior, keep reproducible reference inputs and expected results with the change. Record the frame, origin, time scale, units, date range, and tolerance.
- Check representative body positions and orientations at multiple dates. For lighting changes, check a known phase or terminator geometry and confirm that switching skins or moving the camera does not move the day–night boundary. For eclipse or trajectory changes, check a documented event and report deviations.
- State what you verified in the pull request and identify any display approximations or untested claims. Scientific changes require maintainer review.

Reference documentation includes [JPL Horizons](https://ssd.jpl.nasa.gov/horizons/manual.html), [NAIF SPICE reference frames](https://naif.jpl.nasa.gov/pub/naif/toolkit_docs/C/req/frames.html), and [NAIF planetary constants](https://naif.jpl.nasa.gov/pub/naif/toolkit_docs/C/req/pck.html).
