# Lighting: the Sun as the light source

Issue #28. This page describes how the Solar System model lights its bodies, what is a display approximation, and how the day side, terminator and phases were checked against reference geometry. Requirements: [Illumination and appearance](../../../SOLAR-SYSTEM-MODEL.md#illumination-and-appearance).

## How the scene is lit

- **One light, at the Sun's center.** The scene has a single three.js `PointLight` at the Sun's center ([src/model_constructor.js](../src/model_constructor.js), `CreateSun`). Each frame `UpdateBodyPositions` places the Sun, and with it the light, at the Sun's physical position (`sunScenePosition` in [src/illumination.mjs](../src/illumination.mjs)), using the same frame mapping and scale as the bodies. Every planet table is relative to the Sun's center (Horizons `500@10`) and the Moon is relative to Earth's center, so the Sun's center is the scene origin ([data/horizons/PROVENANCE.md](../data/horizons/PROVENANCE.md)).
- **Day side, terminator and phase come from geometry.** Lit surfaces use `MeshStandardMaterial`, which shades each surface point from the direction between that point and the light. Body positions are evaluated for the simulation instant from the JPL Horizons tables. The lit hemisphere therefore faces the Sun's model position at that instant. The camera, the zoom and the Normal/Scientific skin play no part in the lighting, so they cannot move the day–night boundary. What the camera changes is the phase you *see*, as it should: the phase is the Sun–body–viewer angle.
- **No ambient or fill light.** The model creates no ambient, hemisphere, directional, environment or other light, so night sides are black. The exceptions are the space station and the flying Artemis II rocket, which get the light of the Earth and the sky ([launch-pad.md](launch-pad.md#light-on-the-rocket)). The only things drawn on a night side are Earth's city lights, moonlight and auroras ([below](#city-lights)), display aids that are not lit at all (orbit lines and arrows) and Saturn's rings, which have their own shading ([below](#saturns-ring-shadows)).
- **Brightness is real.** Sunlight weakens with the square of the distance, every body has its published albedo, and one camera exposure is applied to the whole picture ([below](#brightness-and-exposure), issue #217).
- **Display approximations** (listed in the Scientific skin):
  - Surfaces are shaded as matte (Lambertian) spheres, with Earth seen through its atmosphere ([below](#earths-atmosphere)). The Moon has its own law ([below](#the-moons-surface)). This is not the measured photometry of the planets, so brightness across the disk and near the limb is not physical. The *shape* of the lit part is.
  - Saturn's rings are shaded with a single-scattering model whose optical depth is read from the drawn ring image, and darkened in Saturn's shadow. The rings' shadow on Saturn uses their optical depth measured by Voyager 2 ([below](#saturns-ring-shadows)).
  - The only shadows are eclipse shadows on Earth and the Moon ([below](#eclipse-shadows)), Saturn's shadow on its rings and the rings' shadow on Saturn ([below](#saturns-ring-shadows)). Moon shadows on other planets and transits are not modeled. The light's shadow-map casting is off.
  - The Sun's glow (colored by Earth's air when seen through it, [below](#earths-atmosphere)), corona plane, optional lens flares and the optional post-processor (`post processor on`) are decorative. The post-processor's colour adjustments can change brightness and contrast, so it should stay off when the terminator is being inspected.
  - Spin axes and rotation phases are still display values ([model audit](model-audit.md#time-and-orientation)). The surface features that face the viewer are therefore not validated, though the terminator is.

## Brightness and exposure

Issue #217. Every light has its real strength, and the picture is taken by one camera ([src/photometry.mjs](../src/photometry.mjs), [src/camera-exposure.js](../src/camera-exposure.js), [src/exposure-control.js](../src/exposure-control.js)). As in a photograph, what is too bright for the exposure is white and what is too faint is black: stars and a sunlit planet do not show together.

- **Unit.** 1 is a white matte surface facing the Sun at 1 au: 126,000 lux, 40,000 cd/m2 (Sun of magnitude −26.74, and 2.54·10⁻⁶ lux for magnitude 0).
- **Picture.** The scene is drawn in linear light times the exposure, with 16-bit floating-point numbers, and turned into sRGB at the end without a tone curve. Colors that are not light (orbit lines, labels, Sun filters, the Sun's glare) keep their screen color at any exposure.
- **Exposure.** Automatic: that of daylight on the bodies in view (the ISS counts like Earth), from their albedo and distance from the Sun only (60 % of white with the Sun overhead). It does not measure the picture, so night sides, eclipses, city lights, auroras and stars never change it and it cannot flicker between extremes. Between bodies it changes gradually with their apparent size, in about a second; with none in view it stays. The Sun counts as a surface in daylight at the camera's distance from it, so its disk is always white. For faint light the exposure is set by hand: the panel's slider, or `exposure <EV>`, `exposure lock` and `exposure auto`. EV is the exposure value at ISO 100 (white is 1.2·2^EV cd/m2): 15 in daylight at Earth, about 9 at Saturn, −3 for city lights, auroras and stars, and 0 to 4 for the Moon in Earth's shadow.
- **Albedos** ([src/body-albedo.mjs](../src/body-albedo.mjs), written by [scripts/build-albedos.mjs](../scripts/build-albedos.mjs)). Planets: red, green and blue geometric albedos of [Mallama et al. (2017)](https://arxiv.org/abs/1609.05048), table 7, so each planet's mean color is measured too. Other bodies: JPL Horizons, the JPL Small-Body Database, and single papers listed in the script (all read 2026-12-25). Six comets (67P, 81P, 103P, 46P, 109P, 21P) have none there and get 0.043, the mean of the other six. Each map is multiplied so that its full disk has that albedo.
- **The Sun's disk** is 46,000 times a sunlit white surface. Its glare grows with the exposure, up to 4 times its size in daylight, a chosen limit.
- **Stars** are the 9,096 of the Yale Bright Star Catalogue at their places and magnitudes ([data/sky/bsc5.json](../data/sky/bsc5.json)), colored by spectral type. They replace the random points drawn before.
- **Earth's brightness.** The cloud map's opacity gave a full Earth of 0.21 (at 8° of phase); the clouds are now drawn twice as deep, which gives 0.28. Horizons gives 0.367 and Mallama 0.434 at full phase.

Albedo measured in the finished picture, camera on the Sun's side (local build in Chrome, 2026-12-25, 2024-06-20 12:00 UTC):

| Body | Picture | Published |
| --- | --- | --- |
| Mercury | 0.147 | 0.143 |
| Venus | 0.689 | 0.680 |
| Earth | 0.271 | 0.367 |
| Moon | 0.122 | 0.12 |
| Mars | 0.174 | 0.181 |
| Jupiter | 0.551 | 0.526 |
| Saturn without rings | 0.468 | 0.519 |
| Uranus | 0.543 | 0.446 |
| Neptune | 0.409 | 0.405 |
| Ganymede | 0.424 | 0.43 |

Uranus and Pluto (0.79 against 0.52) are seen from above their bright poles at that date. Earth is 2.1 times as bright as the far side of the Moon at 8° of phase, against 2.3 in the EPIC photograph [below](#the-moons-surface); before it was 0.4.

Limits: planets are matte spheres, so their brightness at a half or thin phase is not the measured one. The rings of Saturn have the brightness of their picture, read as reflectance, not a measured one. Bodies smaller than a pixel are not drawn as points of light. The Moon's dark side gets no earthshine. With the post-processor or the lens flares on, or without WebGL 2, the scene is drawn straight to the screen: edges are not smoothed and overlapping transparent parts are less exact.

`pnpm test` runs [scripts/verify-photometry.mjs](../scripts/verify-photometry.mjs): units against published values, each albedo against its source, and the automatic exposure on hand-made views.

## Seeing a phase

`view <object> from <object>` (terminal, either skin) puts the camera just above the observer's surface, on the line between the two centers, aimed at the target. It zooms so the disk fills half of the view height and reports the phase angle and lit fraction. For example: `view Moon from Earth`, `view Venus from Earth`. `view Sun from Earth` turns the camera to the Sun and answers that the light source has no phase. Every reported phase is labeled with the data status of both positions. Values computed from JPL Horizons tables are labeled as such. **APPROXIMATE, not validated** is shown, with the reason, when a link in either position chain is a two-body extrapolation outside the data coverage or a moon's two-body orbit (for example Io, at every date). Objects without ephemeris data are labeled as scene positions only. The Scientific panel's phase lines use the same labels. With a body selected, the Scientific panel shows its phase angle and lit fraction seen from the camera and from Earth's center, along with its relative sunlight.

## Verification

### Numbers: `pnpm test` ([scripts/verify-illumination.mjs](../scripts/verify-illumination.mjs))

Reference data are in [test/fixtures/illumination-reference.json](../test/fixtures/illumination-reference.json), written by [scripts/fetch-illumination.mjs](../scripts/fetch-illumination.mjs) on 2026-12-10. Each source query is stored in the file:

- [JPL Horizons API](https://ssd.jpl.nasa.gov/horizons/manual.html), observer tables, quantities 10 (Illu%) and 24 (S-T-O phase angle), ephemeris DE441. These cover the Moon, Venus and Mercury seen from Earth's center (`500@399`) and Earth seen from Mars's center (`500@499`), at 31 instants over 2000–2030 plus the screenshot instants.
- [USNO Astronomical Applications API](https://aa.usno.navy.mil/data/api#phase), primary Moon phases for 2001, 2027 and 2030 (149 phase times, UT to the minute).

| Check | Result | Tolerance |
| --- | --- | --- |
| Moon from Earth, 61 instants | max Δ phase angle 0.0085°, Δ lit 0.008 % points | 0.1°, 0.1 % points |
| Venus from Earth, 34 instants | 0.0104°, 0.012 % points | same |
| Mercury from Earth, 34 instants | 0.0420°, 0.039 % points | same |
| Earth from Mars, 34 instants | 0.0108°, 0.012 % points | same |
| USNO phase times: Moon − Sun geocentric ecliptic longitude = 0°, 90°, 180°, 270° | max Δ 0.0106° (2001), 0.0135° (2027), 0.0126° (2030) | 0.05° |
| Light source | one `PointLight` at the Sun's center; all 21 positioned bodies chain to `500@10`; no other light; lighting code does not read the mode | — |

Horizons observer values are apparent (corrected for light time), while the model is geometric. The largest difference is Mercury's, which moves about 0.05° around the Sun during the light time to Earth. USNO times are rounded to the minute and use apparent longitudes, so the 0.05° tolerance covers rounding (≈0.004°) and solar aberration (≈0.006°). These tolerances cover the shape of the lit disk in the interactive model. They are not eclipse-grade.

### Rendered pixels: [scripts/capture-lighting.mjs](../scripts/capture-lighting.mjs)

For each instant below, the script:

1. opens `app/solarsystem.html` in Scientific mode in headless Chromium (SwiftShader WebGL),
2. holds the clock at the instant, hides the orbit lines and runs `view <target> from Earth`,
3. measures the lit fraction of the disk from the canvas pixels (any non-black pixel within the disk),
4. measures the direction of the lit side (centroid of the lit pixels) and compares it with the Sun's direction projected on the screen,
5. switches to the Normal skin, zooms out, and views from Mars and from the Sun.

The raw output is in [lighting/lighting-measurements.json](lighting/lighting-measurements.json). The run used a local build of this branch; repeat it on the Deploy Preview with `node scripts/capture-lighting.mjs <preview-url>`.

| Instant (UT) | View | Rendered lit | Model | Horizons | Lit side vs Sun direction on screen |
| --- | --- | --- | --- | --- | --- |
| 2027-01-15 20:34, USNO First Quarter | Moon from Earth | 50.1 % | 50.1 % (α 89.86°) | 50.1 % (α 89.86°) | Δ 0.1° |
| | Moon from Mars | 14.9 % | 14.8 % | — | Δ 0.0° |
| | Moon from the Sun | 100.1 % | 100.0 % | — | — |
| 2027-01-11 20:24, four days after USNO New Moon | Moon from Earth | 13.8 % | 13.8 % (α 136.33°) | 13.8 % (α 136.33°) | Δ 0.2° |
| | Moon from Mars | 17.4 % | 17.3 % | — | Δ 0.2° |
| 2026-11-28 00:00, after Venus inferior conjunction | Venus from Earth | 25.3 % | 25.2 % (α 119.69°) | 25.2 % (α 119.70°) | Δ 0.1° |
| | Venus from Mars | 14.8 % | 14.7 % | — | Δ 0.0° |

- **Skin switch:** with the camera unchanged, the canvas pixels in the Normal skin are identical to Scientific for all three instants (checksum match).
- **Zoom:** after `-zoom` the disk is half the size and the lit fraction stays within 1 point: 51.1 %, 14.2 % and 25.9 %. The small excess is antialiasing at the limb of the smaller disk.
- **Camera:** from Mars, and from the Sun, the lit side still faces the Sun and the lit fraction follows the new viewing angle.

#### Screenshots

Moon at the USNO First Quarter, 2027-01-15 20:34 UT, from Earth. Expected 50.1 % lit with the lit half toward the Sun (Horizons):

![Moon at First Quarter seen from Earth](lighting/moon-first-quarter.jpg)

Moon crescent, 2027-01-11 20:24 UT, from Earth. Expected 13.8 % lit (Horizons):

![Moon crescent seen from Earth](lighting/moon-crescent.jpg)

Venus crescent, 2026-11-28 00:00 UT, from Earth. Expected 25.2 % lit, phase angle 119.70° (Horizons):

![Venus crescent seen from Earth](lighting/venus-crescent.jpg)

The same views in the Normal skin ([Moon First Quarter](lighting/moon-first-quarter-normal.jpg), [Moon crescent](lighting/moon-crescent-normal.jpg), [Venus](lighting/venus-crescent-normal.jpg)) and from Mars at the same instants ([Moon](lighting/moon-first-quarter-from-mars.jpg), [Moon](lighting/moon-crescent-from-mars.jpg), [Venus](lighting/venus-crescent-from-mars.jpg)).

The scene's up direction is ecliptic north, not the observer's horizon or celestial north. The crescents are therefore drawn as seen with ecliptic north up, not as a sky observer at a given place would see them.

## Eclipse shadows

Issue #117. Earth and the Moon are darkened where the other body hides part of the Sun.

- **How.** For each pixel of Earth's and the Moon's surfaces, the shader works out the point's physical position (km from the body's center, from the scene's single scale factor), then the angular radii of the Sun and of the other body seen from that point and the angle between their centers. The covered part of the Sun's disk is the overlap of two circles, and the sunlight on that pixel is multiplied by the uncovered part. Umbra, antumbra and penumbra all come from this one formula, because the Sun's finite size is included. The formulas are `sunCover` and `circleOverlapArea` in [src/eclipse.mjs](../src/eclipse.mjs); `UpdateEclipseShadows` in [src/model_constructor.js](../src/model_constructor.js) passes the positions and the shader repeats the same arithmetic.
- **Inputs.** Geometric positions of the Sun, Earth and the Moon from the Horizons tables at the simulation instant, and the Horizons mean radii in [src/body-radii.mjs](../src/body-radii.mjs).
- **Approximations** (also in the Scientific skin): spheres; a uniformly bright solar disk (no limb darkening); no light time or aberration; the air's effect on Earth's shadow is that of a clear and even atmosphere, without ozone, clouds or volcanic dust ([below](#earths-shadow-on-the-moon)). The texture under a shadow is not validated, because Earth's and the Moon's rotation phases are display values. Eclipse times are not claimed.
- **Readout.** With Earth or the Moon selected, or whenever a shadow is on either, the Scientific skin says whether the Moon's umbra, antumbra or penumbra is on Earth, or the Moon is in Earth's umbra or penumbra, and the largest covered fraction of the Sun.

### Earth's shadow on the Moon

Issue #216.

- **Size.** The Earth that casts the shadow has a radius of 1.01 equatorial radii (6,442 km), as in NASA's catalogues: Danjon's layer of opaque air of 75 km adds 1/85, and Earth's flattening at latitude 45° takes 1/594 away ([Enlargement of Earth's Shadows](https://eclipse.gsfc.nasa.gov/LEcat5/shadow.html), read 2026-12-25).
- **Light in the umbra.** Earth's air bends sunlight into the shadow and removes most of its blue. The light left in red, green and blue depends on the distance from the shadow's axis, after table B-1 of [Mallama (2022)](https://arxiv.org/abs/2112.08966) (read 2026-12-25; bands R, V and B, clear air), stored in [test/fixtures/umbra-brightness.json](../test/fixtures/umbra-brightness.json). The shader uses a polynomial for each color (`UMBRA_MAGNITUDES` in [src/eclipse.mjs](../src/eclipse.mjs)) that follows the table within 0.08 magnitudes. At the center the Moon keeps 1/25,000 of its red light and about a billionth of its blue.
- **Exposure.** The umbra has its real brightness, so the exposure must be raised by hand, as a photographer does. Compared with three photographs of the total eclipse of 2025-03-14 by NASA's Glenn Research Center ([GRC-2025-C-01611](https://images.nasa.gov/details/GRC-2025-C-01611), 01612 and 01613, at 06:30, 07:07 and 07:20 UTC), with only the exposure of each photograph fitted, the colors calculated at 18 places differ by 0.12 to 0.14 of the screen's range (rms), at 11 to 13 stops over the exposure of the full Moon.
- **Penumbra.** On the Moon, the covered part of the Sun dims the light and not the screen's values, so the penumbra is brighter than it was before issue #216.
- **Not modeled.** Ozone, which gives the umbra's edge a blue tint; clouds, aerosols and volcanic dust, which can make an eclipse much darker; differences around Earth's limb. Measured umbras ([Ugolnikov et al. 2011](https://arxiv.org/abs/1106.6178)) are darker than a clear atmosphere toward the center.

### The Moon's surface

Issue #216.

- **Map.** NASA's [CGI Moon Kit](https://svs.gsfc.nasa.gov/4720) color map of 2025, made from Lunar Reconnaissance Orbiter images with the effects of lighting removed (read 2026-12-25; [assets.md](assets.md)). The USGS mosaic used before was made under a low Sun: its shadows stayed fixed wherever the Sun was, and it was dark and gray. NASA adjusted the exposure and white balance of the new map for looks, so its brightness is close to the Moon's albedo in proportion, not a measurement.
- **Shading.** A matte ball darkens toward its edge, but a full Moon does not. The Moon follows the lunar-Lambert law of McEwen (1991, Icarus 92, 298–311): 2L·μ₀/(μ₀+μ) + (1−L)·μ₀, where μ₀ and μ are the cosines of the angles of the Sun and the viewer to the surface and L = 1 − 0.019α + 0.000242α² − 0.00000146α³ at phase angle α in degrees, with the coefficients as coded in [USGS ISIS](https://isis.astrogeology.usgs.gov/9.0.0/Object/Programmer/_lunar_lambert_mc_ewen_8cpp_source.html) (read 2026-12-25). L is kept at 0 or more; the formula would fall below at phases over about 100°. At full Moon the disk is even and craters cast no shading, as in photographs.
- **Beside Earth.** The map is scaled to the Moon's albedo of 0.12, and its disk follows the measured magnitudes by phase (the law [below](#city-lights) for moonlight): a half Moon gives 9 % of the light of a full one. An [EPIC photograph](https://images.nasa.gov/details/from-a-million-miles-away-nasa-camera-shows-moon-crossing-face-of-earth_20129140980_o) of both shows Earth 2.3 times as bright; the model gives 2.1.
- **Not modeled.** The sharp opposition surge near full Moon; earthshine.

### Checks: `pnpm test` ([scripts/verify-eclipse.mjs](../scripts/verify-eclipse.mjs))

- Overlap and shadow geometry on hand-made cases (disjoint, contained and equal circles; total, annular, partial and no cover).
- Six new and full moons of 2024 to 2027 where the model finds a shadow. At each, the Moon–Sun separation and both angular diameters seen from Earth's center are compared with JPL Horizons observer tables (quantities 13 and 23, DE441), stored with their queries in [test/fixtures/eclipse-reference.json](../test/fixtures/eclipse-reference.json) by [scripts/fetch-eclipse.mjs](../scripts/fetch-eclipse.mjs) on 2026-12-14. The separations differ by at most 2.3″ (tolerance 40″, for Horizons' apparent versus the model's geometric positions) and the diameters by less than 0.5 %. The instants were found with the model, at the smallest geocentric separation: 2024-04-08 18:18, 2025-03-14 06:59, 2026-02-17 12:12, 2026-03-03 11:34, 2026-08-12 17:46 and 2027-08-02 10:07 UT.
- At those instants the model shows the matching shadow and not the other kind; a week later it shows none.

- Issue #176: every solar (66) and lunar (69) eclipse of 2001 to 2030 in NASA's eclipse catalogues ([SE2001-2100](https://eclipse.gsfc.nasa.gov/SEcat5/SE2001-2100.html), [LE2001-2100](https://eclipse.gsfc.nasa.gov/LEcat5/LE2001-2100.html); "Eclipse Predictions by Fred Espenak (NASA's GSFC)", the lunar ones with Jean Meeus), stored in [test/fixtures/eclipse-catalogue.json](../test/fixtures/eclipse-catalogue.json) by [scripts/fetch-eclipse-catalogue.mjs](../scripts/fetch-eclipse-catalogue.mjs) on 2026-12-14. For each, the model's greatest eclipse is the instant when the shadow axis passes closest to Earth's center (lunar: to the Moon's center), and gamma is that distance in Earth equatorial radii (6378.137 km, Horizons). The catalogue uses apparent positions and the model geometric ones, so the catalogue's instant is earlier by the Sun's aberration (Earth's speed over the speed of light) divided by the Moon's angular speed relative to the Sun's direction; the check computes that lag, 34 to 46 s, from the model's own motion. After it, the times differ by at most 14.6 s (solar) and 14.1 s (lunar), tolerance 20 s, and gamma by at most 0.0008, tolerance 0.0015. The model shows the catalogue's type (solar total: umbra; annular: antumbra; hybrid: either; partial: penumbra; lunar partial or total: umbra; penumbral: penumbra) for every eclipse. The umbral and penumbral magnitudes of the lunar eclipses, which test the size of the enlarged shadow, differ from the catalogue's by at most 0.0017 (tolerance 0.005).

The path of each eclipse on Earth is not compared; the model draws the shadow but does not compute a ground track.

## Earth's atmosphere

Issue #206. Earth has a thin blue rim by day, orange and red at sunset, and a haze over the ground and the clouds that grows toward the edge of the disk. All of it is computed from sunlight scattered by the air, at true scale (100 km of air), in [src/atmosphere.mjs](../src/atmosphere.mjs).

- **Air.** Molecules (Rayleigh scattering, scale height 8 km), aerosols (scale height 1.2 km) and ozone (300 Dobson units, densest at 25 km). The coefficients are those of Bruneton's [reference implementation](https://github.com/ebruneton/precomputed_atmospheric_scattering) (commit 34f14e7, retrieved on 2026-12-24), stored with the spectra they come from in [test/fixtures/atmosphere-source.json](../test/fixtures/atmosphere-source.json).
- **Colors.** Red, green and blue are computed at 615, 540 and 445 nm. These give nearly the colors of the whole visible spectrum seen by the eye (CIE 1931). The 680, 550 and 440 nm of the source's demo make the rim violet.
- **Scattering.** Light scattered once is summed along the line of sight. Light scattered more often is added with the method of Hillaire (2020, Computer Graphics Forum 39(4)), which takes it as equal in every direction. Earth's shadow on the air and the Sun's finite disk are included.
- **Drawing.** The ground and the clouds read the haze from tables made when Earth is loaded (measured in Node on the maintainer's computer: about 0.6 s). The rim is a shell at the top of the air, computed pixel by pixel. The shell also dims and reddens the Sun, the Moon and the stars behind it.
- **The Sun through the air.** Seen past Earth's edge, each part of the Sun's disk has the color of the light that gets through at its height: white above the air, slightly blue near 25 km, where ozone takes yellow and orange light, then yellow, orange and red toward the ground. The Sun is about 46,000 times brighter than a white surface in sunlight, so the screen shows its color at full brightness until almost nothing is left. The glare around it (a display effect) takes the mean color of the light reaching the camera, shrinks as that light weakens, and goes out when Earth hides the Sun. From far away the Sun's disk spans more than the whole air, so its glare stays nearly white and only the lowest part of the disk is colored; from a low orbit all of it turns orange.
- **The Sun on the sea.** Waves spread the Sun's reflection into a wide glow, brighter and golden under a low Sun. The slopes follow [Cox and Munk (1954)](https://userpages.umbc.edu/~martins/phys650/Cox%20and%20Munk%20Glint%20paper.pdf) (read 2026-12-24): nearly Gaussian, with mean square 0.003 + 0.00512 W for a wind of W m/s, the same in all directions here. One wind, 6 m/s, is used for the whole sea; it is the spread seen in EPIC images (below). Water reflects 2 % at normal incidence (refractive index 1.333), more at low angles, and waves hidden by others are left out (Walter et al. 2007). Not modeled: the real wind of the day, sea ice (the polar seas reflect as water), and the reflected sky. Without WebGL 2 the standard material is used with the same spread.
- **Sunlight on Earth.** On Earth only, the angle of the Sun is applied to light rather than to screen values, so land and clouds under a low Sun are brighter than before, as in photographs. Sunlight reaching the ground is dimmed by the air, and half of what the air scatters out of the beam is returned as skylight. During a solar eclipse, the haze over the Moon's shadow is dimmed with the ground.
- **Approximations** (also in the Scientific skin): the same clear air everywhere; no weather, dust or volcanic layers; no refraction, so the Sun is not flattened or lifted at the horizon. The clouds are a fixed picture. The air is worked out on a sphere: see [the Earth's shape](#the-earths-shape). Without WebGL 2, Earth is drawn as before, with no atmosphere.

The ground tiles around Launch Complex 39B use this same shader, with the path through the air measured from the camera's height ([ground-tiles.md](ground-tiles.md)).

### The Earth's shape

The Earth is drawn as a spheroid with the equatorial and polar radii that Horizons prints, 6378.137 and 6356.752 km (`EARTH_AXES` in [src/body-radii.mjs](../src/body-radii.mjs)). The scale of the scene still comes from the mean radius. [src/earth-shape.mjs](../src/earth-shape.mjs) gives the place at a latitude, longitude and height, the vertical, and the height of a place. Latitudes are geodetic, as in the maps: every point of the globe and of the clouds goes where the vertical has the latitude of its row in the map.

The air, the airglow, the auroras, the horizon, and what the Earth hides are worked out with the formulas of a sphere, in "round" places: the Earth squeezed along its axes into the sphere of the mean radius. Straight lines stay straight there and what touches the surface still touches it, so sunsets and the limb are at the right places. Heights and distances in the air change by less than 0.4 %, and angles by up to 0.2°. The Moon's shadow falls on the true surface; the text on eclipses still uses the mean radius, and the closest-approach readout says that its altitude is above the mean radius.

The Earth turns by Greenwich mean sidereal time (IAU 1982) about the pole of date, with UTC for UT1 (`earthToIcrfMatrix` in [src/orientation.mjs](../src/orientation.mjs)). The IAU body model that turns the other bodies was 0.09° off for the Earth in 2026, 8.3 km at Cape Canaveral. `scripts/verify-earth-shape.mjs` checks that the ground tiles meet the surface, and that NASA's last sample of Artemis II on its pad falls on the model's pad: it is 11 m east and 12 m north of it, and the samples in flight stay within 50 m of the drawn path. Sea level is taken as the spheroid; at the Cape the true one is some 30 m lower.

### Checks: `pnpm test` ([scripts/verify-atmosphere.mjs](../scripts/verify-atmosphere.mjs))

- The coefficients against the source, and the three wavelengths against the full spectrum: differences of 0.028, 0.003 and 0.005 (red, green, blue; screen scale 0 to 1).
- Light along 12 lines of sight against a Monte Carlo calculation that follows single photons through every scattering ([scripts/air-monte-carlo.mjs](../scripts/air-monte-carlo.mjs)): at most 5 % apart, photon noise included. With single scattering only, up to 40 % of the blue was missing.
- The sea's reflection: its spread against the EPIC fit, the hidden waves against Smith's exact expression, and the total reflected light against still water (within 25 %).
- The tables against the integrals they replace: at most 5 of 255 screen steps.
- The Sun's light past Earth's edge against the integral, for single heights from 2 to 40 km and for the half-set disk (within 0.02 of the sunlight).

Rendered checks on 2026-12-24, local build in Chrome (GeForce RTX 3060): the rim drawn from 7 to 90 km up, in four views from 350 to 410 km, is within 1 of 255 of the reference calculation. A 3840x2160 view took 3.7 to 3.9 ms per frame with Earth filling the screen (2.1 to 2.2 ms before) and 2.9 to 3.1 ms at the horizon (1.3 to 1.4 ms before). Not measured on a phone or integrated graphics.

### Comparison with photographs from space

| Photograph | Result |
| --- | --- |
| DSCOVR EPIC [epic_1b_20250621124556](https://epic.gsfc.nasa.gov/archive/natural/2025/06/21/png/epic_1b_20250621124556.png), 2025-06-21 12:41:07, natural color, whole disk | Drawn from the spacecraft's position at that time. The same continents, a blue haze over the oceans and a pale edge, which the model lacked before. In the darkest ocean at 0.5 of the disk's radius, EPIC has green/red 2.2 and blue/red 4.5; the air computed at EPIC's own wavelengths gives 2.2 and 5.2. EPIC sees red at 680 nm, so its Sahara is more orange and its oceans less gray than the model's eye colors. Brightness is not compared: the scaling of EPIC's pictures is not recorded here. The clouds differ, since the model's are a fixed picture. |
| [ISS023-E-57948](https://science.nasa.gov/earth/earth-observatory/sunset-from-the-international-space-station-44267), 2010-05-25, sunset from the ISS | The same layers in the same order: black, dark blue, bright blue, a pale band, orange, red. The photograph's orange and white are much brighter and cut by clouds and dust, which the model's clear air does not have. |
| [ISS066-E-86970](https://science.nasa.gov/earth/earth-observatory/earths-limb-with-a-crescent-moon-150240/), 2021-12-06, rim with a crescent Moon | A blue band fading upward over a thin orange and red line, as in the model at twilight. The photograph's blue is more vivid; NASA says that its contrast was enhanced. |
| 46 DSCOVR EPIC images of the Pacific, 6th and 21st of each month of 2024 (image list and positions from the [EPIC API](https://epic.gsfc.nasa.gov/about/api), read 2026-12-24) | The Sun's reflection on the sea. For each tilt of the waves, the darkest 8 % of the pixels (clear sea), then the median image. The glow falls to half at 9.0 degrees of tilt, 8.8 in the model; the fitted slope variance in red is 0.034, a wind of 6 m/s, and 0.033 in the model. Compared with the blue of the sea around it, the red of the glow is 1.5 in EPIC and 1.0 in the model: the model's sea is brighter, as in the first row, so its glow stands out less. |

The two astronaut photographs give no exact time or scale here, so they are compared by eye. No photograph of the backlit ring was compared.

## City lights

Issue #209. Cities shine on Earth's night side. The texture holds brightness only: the 2024 VIIRS Annual VNL V2 average-masked composite from the Earth Observation Group, averaged to 8192x4096 ([assets.md](assets.md)). NASA's Black Marble pictures were tried first, but they are stretched for display: villages in the Nile valley were almost as bright as Cairo. Color and exposure are applied in the atmosphere shader ([src/atmosphere.mjs](../src/atmosphere.mjs)).

- **When.** Off while the Sun is above the horizon, then growing until it is 6 degrees below (civil twilight), with the Sun's position from the model.
- **Color.** Country and date select a mixture of measured lamp spectra. Clear air dims and reddens the light toward the limb. The 2024 DNB layer supplies the radiance at every date.
- **Clouds** (issue #213) hide the lights below them and glow with the same light, spread over about 13 km and weaker: a thin cloud lets nearly all of it through, the thickest 36 % (Eddington's approximation, 1 / (1 + 0.75 (1 − g) τ), with g = 0.85 and an optical depth of 16). The cloud layer is fixed to the ground: it is one picture, not the weather of the date. The spread is a chosen value, about the height of a cloud top; the opacity of the cloud map stands for the thickness, which it does not measure. 
- **Brightness.** The decoded map white is 400 nW/cm²/sr, with visible luminance depending on the local lamp spectrum. The earlier rectangular passband and Gaussian eye response gave 0.001062 cd/m² per nW/cm²/sr with a 3000 K blackbody.
- **Limits.** One radiance map serves every date. Native sampling is 15 arcseconds and the deployed map averages to about 5 km at the equator. Values above 400 nW/cm²/sr after averaging are clipped. Fires are omitted. City lights require WebGL 2.

### Radiometric evidence (issue #234)

Sources read 2026-12-25. Public HTTP range reads of the [2024 VNL V2.2 floating-point raster](https://data-geo.baobabtech.app/vnl/v22/2024/average_masked.tif) give Madrid 232.815, Atlanta 363.294, New York 538.214 and Las Vegas 7535.646 nW/cm²/sr in 49 × 49 native-cell windows. Those round to 233, 363, 538 and 7536, the peaks in the [Zenodo 2024 raster](https://doi.org/10.5281/zenodo.17294744). The same holds for the other five windows below. Raw stored samples therefore already have the physical radiance units, with high confidence for this file, despite the prose and SCALE metadata. Independent published magnitude checks include Atlanta Hartsfield–Jackson at 197 nW/cm²/sr in the 2012 VIIRS observations ([Kyba et al., Table 3](https://www.mdpi.com/2072-4292/7/1/1)), and Las Vegas at 2800 in the 2015 annual composite ([Elvidge et al.](https://repository.library.noaa.gov/view/noaa/68849/noaa_68849_DS1.pdf)). Their years, footprints and statistics differ from the 2024 windows.

For the received spectral radiance shape S, the luminance per reported radiance is `1e−5 × 683 × integral(S V) / integral(S R)`. The factor 1e−5 converts nW/cm² to W/m². V is the CIE 1931 2° y-bar and R is the peak-normalized [NOAA-20 band-averaged DNB low-gain RSR](https://ncc.nesdis.noaa.gov/NOAA-20/J1VIIRS_NOAA20_SpectralResponseFunctions.php), linearly interpolated to the CIE 1 nm grid. The [VIIRS radiative-transfer formulation](https://www.sciencedirect.com/science/article/am/pii/S0022407319309501#page=14) distinguishes integrated radiance from band-averaged spectral radiance. Integrating the three CIE functions and normalizing XYZ gives chromaticity x,y. The [LICA-UCM spectra](https://guaix.fis.ucm.es/lamps_spectra) below end at 900 nm. Their contribution past 900 nm is set to zero where the RSR tail is weak.

| Spectrum | cd/m² per nW/cm²/sr | CIE x,y |
| --- | ---: | --- |
| 3000 K Planck | 0.001227 | 0.4369, 0.4041 |
| HPS Paraninfo UCM | 0.003121 | 0.4989, 0.4134 |
| LED 2870 K LICA | 0.005290 | 0.4606, 0.4345 |
| Metal halide Stadium | 0.004800 | 0.3924, 0.3815 |

### Lamp inventory and spectrum choice

Sources read 2026-12-25. Spain’s [2014 IDAE inventory](https://www.idae.es/uploads/documentos/documentos_Articulo_Alumbrado_exterior_2014_v2_a9f0ea75.pdf) reports an earlier municipal stock of 71% HPS, 23% mercury vapor and 6% other. In Madrid, the [2010–2016 retrofit](https://ris.utwente.nl/ws/portalfiles/portal/483270018/Monitoring_trends_and_impacts_of_light_pollution-pagina_s-verwijderd.pdf#page=7) replaced 67% with lower-power HPS and 33% with LEDs. The [current IDAE exterior-lighting summary](https://www.idae.es/tecnologias/eficiencia-energetica/servicios/alumbrado-exterior) documents modernization but gives no comparable national 2020–2024 technology split. In the US, the [2010 DOE outdoor inventory](https://www1.eere.energy.gov/buildings/publications/pdfs/ssl/2010-lmc-final-jan-2012.pdf#page=35) counts 57.9 million HPS lamps of 178.4 million outdoor lamps. The [DOE roadway study](https://www1.eere.energy.gov/buildings/publications/pdfs/ssl/nichefinalreport_january2011.pdf#page=47) puts HPS at 86.1% on highways. The [2020 DOE adoption report](https://www.energy.gov/sites/prod/files/2020/09/f78/ssl-led-adoption-aug2020.pdf#page=41) gives 48.6% LED penetration of US street and roadway installations in 2018. The [global street-light estimate](https://counterpointresearch.com/en/insights/50-million-global-street-lights-expected-connected-2023) gives under 18% LED in 2019 and forecasts 45% in 2023. No comparable measured worldwide stock split was established for either requested epoch.

Each lamp class would contribute a DNB weight proportional to `N_i × integral(E_i(λ) A_i(λ) R(λ) dλ)`, where N is the number operating, E the upward spectral radiance per fixture including reflection and shielding, A the atmospheric transfer, and R the sensor response. Divide by the sum of the class contributions. Counts, electrical wattage and photopic lumen shares cannot establish these weights for roadways plus other urban sources. The issue #234 implementation used the LICA Paraninfo UCM HPS reference for all locations. The tested unattenuated lamp conversions span 0.00276–0.00529, or −12% to +69% relative to HPS. The LICA catalogue gives public access but supplies no explicit redistribution licence on the catalogue or spectrum header. The repository includes only derived quantities.

### Color source audit (issue #236)

Sources read 2026-12-25. The selection requires account-free access, permission to redistribute a derived map, and observations that can be compared across locations.

| Source | Coverage, epoch and resolution | Calibration, access and suitability |
| --- | --- | --- |
| [SDGSAT-1 Glimmer](https://www.sdgsat.ac.cn/satellite/data) | Orbital coverage since 2021; 40 m RGB and 10 m panchromatic. Published composites include [Northern Italy, 2022–2023](https://eu-space.europa.eu/news/observer-looking-earth-after-dark-how-ghsl-and-sdgsat-1-data-turn-nighttime-lights-better-decisions) and [selected areas of Africa](https://data.casearth.cn/thematic/brics_2023_S.A./352), released in 2023. | Level 1 applies relative radiometric correction and band registration. A common inter-scene radiometric scale is needed for a mosaic. The African product specifies attribution for research outputs, including derived data products. Account-free access and derivative redistribution terms for a calibrated global RGB mosaic were not established. Published regional results can check spatial color patterns at their observation dates. |
| [Cities at Night](https://appliedsciences.nasa.gov/our-impact/news/how-astronauts-use-photography-help-people-earth) and [Sánchez de Miguel et al.](https://pmc.ncbi.nlm.nih.gov/articles/PMC9473566/) | Selected ISS footprints worldwide; the calibrated European analysis compares 2012–2013 and 2014–2020. Ground sampling varies with camera, lens and angle, of order [100 m](https://skrisliu.com/papers/IGARSS2024_NSB_Luojia_ISS.pdf) for individual views. | Geolocation and camera-specific photometric calibration are separate steps. NASA Gateway imagery is publicly usable with [attribution](https://eol.jsc.nasa.gov/FAQ/). The European study provides a regional historical color check. No redistributable, calibrated 2024 world mosaic was established. |
| [Luojia 1-01](https://pmc.ncbi.nlm.nih.gov/articles/PMC6263765/) | 130 m panchromatic scenes since the 2018 launch, with worldwide acquisition capability. | Early published work used digital counts while radiometric calibration was under development. [Registry access](https://darkersky4ce.inaf.it/instrument-sheet-luojia-1-01/) requires an account and derivative redistribution terms were not established. A single broad band cannot measure color. |
| [Jilin-1 03B](https://catalyst.earth/catalyst-system-files/enterprise-aerial-help/references/gdb_r/Jilin-1-03B.html) | Commercial tasked scenes since 2017. The delivered multispectral bands are listed at 2.88 m. Studies describe [submeter night imagery](https://doc.cerema.fr/digitalCollection/DigitalCollectionAttachmentDownloadHandler.ashx?documentId=20637&parentDocumentId=20636&skipCopyright=true&skipWatermark=true#page=25). | Calibration tools are reported for individual scenes. No globally consistent calibrated RGB release with public download and derivative redistribution terms was established. Published case studies can check local patterns. |
| [NASA Black Marble](https://viirsland.gsfc.nasa.gov/Products/NASA/BlackMarble.html) | Global land products from the Suomi NPP mission since 2012, including annual products on a 15 arcsecond grid. | Calibrated single-band DNB radiance, with lunar and atmospheric corrections in the [annual product](https://ladsweb.modaps.eosdis.nasa.gov/api/v2/content/archives/Document%20Archive/Science%20Data%20Product%20Documentation/VIIRS_Black_Marble_UG_v1.3_Sep_2022.pdf). NASA provides [open data](https://www.earthdata.nasa.gov/engage/open-data-services-and-software), with product files commonly distributed through Earthdata Login. Useful as an independent brightness product. |
| Published world lamp-color or CCT maps | No qualifying global 2024 product located. | Coverage, resolution, calibration and redistribution of such a product could not be established. |

**Decision before photo comparison.** Use historical regional evidence where available, with separate provenance for measured colors, inventory-based mixtures and the estimated world default. Interpolate between dated points and hold the nearest point outside the measured or inventoried period. VIIRS brightness is fixed to 2024. The two issue photographs are reserved for checking the resulting renderer.

The [DOE 2015 report](https://www.energy.gov/sites/prod/files/2017/12/f46/lmc2015_nov17.pdf) provides revised 2010 outdoor electricity by technology in Table E.9 and 2015 electricity in Table 4.31. Both include non-roadway lighting. The outdoor column of Table C.3 gives system efficacy including ballast effects and excluding fixture losses. The [transcribed inputs](../test/fixtures/city-lamp-inventory-us.json) apply this efficacy model to both years. Using common fixture efficiency and common combined direct and reflected upward share as provisional assumptions, the factors cancel on normalization. The resulting estimated photopic shares (HPS / metal halide / LED / remaining classes) are 70.07 / 20.30 / 2.26 / 7.37% for 2010 and 57.59 / 22.97 / 10.92 / 8.52% for 2015. These are scenario inputs for a spectral calculation. The inventory gives no uncertainty for the common-factor assumptions. The 2020 characterization omits the outdoor sector.

[Supplementary Table S1](https://pmc.ncbi.nlm.nih.gov/articles/PMC9473566/) supplies median and interquartile range for calibrated Nikon blue/green and green/red radiance ratios in 26 countries. The [transcription](../test/fixtures/city-camera-ratios-europe.json) preserves them for comparison. Spain’s B/G is 0.30 then 0.34, and its G/R is 0.48 then 0.54. These bands are camera responses and require spectral convolution before comparison with linear sRGB. The municipal lamp counts alone do not predict those ratios.

**Sodium reference.** Use [CIE 015:2018 Table 11 HP1](https://files.cie.co.at/Publications-datasets/CIE_illum_HPs.csv) for the visible spectrum at 380–780 nm. The CIE 1931 2° chromaticity is (0.53278, 0.41517). Beyond 780 nm, append the mean tail of the nine LICA HPS spectra after individually normalizing them by photopic light. The measured tail includes the 818–819 nm emission and supplies 26.46% of the combined DNB signal. The ground conversion is 0.004254 cd/m² per nW/cm²/sr, inside the nine measured samples' span of 0.003382–0.004565. Scaling the same tail to HP1's integrated 700–780 nm emission instead uses 77.84% of the photopically normalized tail and gives 0.004519, 6.2% higher. We use photopic normalization because the mixture weights are photopic. Both options preserve HP1 visible chromaticity.

All LICA spectra used in the conversion extend through 900 nm and are integrated over their full measured range on the common response grid. The share of DNB above 780 nm is 17.48% for the metal-halide mean, 42.72% for incandescent, and 41.23% for halogen. The remaining spectrum beyond the measured cutoff is assumed zero. The NOAA-20 DNB response area above 900 nm is 0.0114% of its total area. This is a passband statistic, rather than a bound on emission lines beyond the cutoff. The regression check covers the HP1 visible chromaticity, the sodium conversion envelope, and a minimum infrared contribution for sodium, metal halide and incandescent.

**European inventories.** The model uses light-weighted street inventories as regional proxies for all DNB-observed sources. Table S1 of the 2022 study gives medians across pixels, so dim and bright pixels carry equal weight. Its fitted lamp shares disagree with the Spanish inventory and are excluded from the model. This decision is independent of the two reference photographs.

- **Spain.** The [2014 IDAE report](https://www.idae.es/uploads/documentos/documentos_Articulo_Alumbrado_exterior_2014_v2_a9f0ea75.pdf#page=1) attributes 71% HPS, 23% mercury and 6% other by fixture to a CEI municipal survey published in March 2001. Assign the unspecified 6% to linear fluorescent as a proxy. The [2022 study](https://pmc.ncbi.nlm.nih.gov/articles/PMC9473566/) quotes 56% LED in street lighting in 2017, which we use as an estimated fixture share. Its cited [ANFALUM 2017 annual report](https://media.timtul.com/media/web_anfalum/Memoria-Anfalum-2017-ES-EN_20240312123217.pdf) is open. The streetlight sector discussion reports 65% LED mix in a turnover discussion and does not substantiate a 56% installed-base share. The later point describes street lighting and its transfer to total upward emission is estimated.
- **Europe.** The [2007 Lot 9 report, Table 16](https://www.valosto.com/tiedostot/VITOEuPStreetLightingFinal.pdf#page=77) gives the 2005 EU25 streetlight baseline of 47% HPS, 9% LPS, 32% mercury, 3% metal halide and 8% fluorescent, renormalized from the rounded 99% total. Use the separately reported national rows for France, Germany, the UK, Belgium, Denmark, Italy, the Netherlands, Poland, Sweden and Ireland. The EU25 aggregate is the estimate for remaining European countries. The UK uses the 51% early-2019 public street LED share quoted in the 2022 study from Hudson (Lighting Journal, 2019). Other European LED adoption uses the world estimates of 18% in 2019 and 45% in 2023. Reduce legacy stock proportionally at each LED point and split LEDs equally between warm and cool.
- **Weighting.** Multiply fixture counts by system watts and lumens per watt. Power proxies in HPS/LPS/mercury/metal-halide/fluorescent/LED order are 305/108/211/250/38/134 W from [DOE Table 4.29](https://www.energy.gov/sites/prod/files/2017/12/f46/lmc2015_nov17.pdf#page=89), using roadway values and the outdoor fluorescent average. The matching Table C.3 efficacies are 114.4/159.8/41.3/44.5/83.4/90.2 lm/W. Applying US wattages and efficacies to European stock is an estimate. Common duty cycle, fixture efficiency and upward fraction cancel in the normalization. Interpolate photopic shares continuously between all points and hold endpoints. The renderer refreshes the lookup approximately every ten simulated days. VIIRS brightness is fixed to 2024.

**Early LED adoption.** All European timelines use 2.26% of photopic light from LED in 2010, borrowed as an estimate from the US DOE outdoor inventory. Non-LED classes preserve the relative shares of their legacy mixture. The [European Commission lighting systems study, Table 2-13](https://ecodesign-lightingsystems.eu/sites/ecodesign-lightingsystems.eu/files/attachments/2016Preparatory_study_on_lighting_systemsTasks0_4_7final2.pdf#page=156) estimates 3.8% of EU28 road-lighting fixtures were LED in 2015. Its authors assumed 90% of 2015 fixture sales were LED and report that precise uptake data were missing. We apply that fixture estimate to each European legacy stock and convert it to photopic light using the same power and efficacy proxies as the later points. Those proxies can produce a small dip in photopic LED share between the two estimates. The world default also uses the 2010 US proxy, held earlier, because its previous 2019 LED share had been held backward. Later inventory and forecast points retain their existing mixtures.

For comparison only, projecting inventories into the study's camera-band space with the [2019 Figure 2 lamp anchors](https://kevingaston.com/wp-content/uploads/2019/05/Sanchez-de-Miguel-et-al-2019-colour-remote-sensing.pdf#page=3) gives the following rounded B/G and G/R values. Inventory weighting represents pooled light, while the study summaries weight each pixel equally. Street-only coverage, representative wattages and broad camera-band anchors also contribute to the differences.

| Region | Early inventory / pixel median (B/G, G/R) | Late inventory / pixel median (B/G, G/R) |
| --- | --- | --- |
| Spain | 0.211, 0.347 / 0.30, 0.48 | 0.314, 0.424 / 0.34, 0.54 |
| France | 0.227, 0.362 / 0.34, 0.45 | 0.241, 0.371 / 0.29, 0.49 |
| Germany | 0.274, 0.418 / 0.38, 0.55 | 0.290, 0.430 / 0.40, 0.56 |
| UK | 0.157, 0.364 / 0.33, 0.46 | 0.241, 0.410 / 0.39, 0.54 |

### LICA sample ranges

Each sample is divided by its photopic integral before averaging its class. The means include conventional and ceramic metal halide, the entire mercury and fluorescent sets (linear and CFL separately), and LEDs split at a labeled CCT of 3500 K. Colored LEDs and the amber entry lacking a labeled CCT are unassigned. The ranges are sample extrema after the ground conversion, with luminance-preserving gamut mapping.

| Lamp class | Samples | Ground G/R | Ground B/R | Ground cd/m² per nW/cm²/sr |
| --- | ---: | ---: | ---: | ---: |
| HPS | 9 | 0.189–0.319 | 0.000–0.034 | 0.003382–0.004565 |
| metal halide | 21 | 0.325–1.512 | 0.099–1.007 | 0.002989–0.006527 |
| warm LED | 30 | 0.212–0.487 | 0.000–0.252 | 0.003379–0.005823 |
| cool LED | 14 | 0.622–1.231 | 0.320–2.587 | 0.005661–0.007264 |
| mercury vapor | 3 | 0.782–0.866 | 0.290–0.502 | 0.006528–0.007343 |
| linear fluorescent | 2 | 0.687–1.006 | 0.322–0.740 | 0.006665–0.006831 |
| CFL | 4 | 0.374–0.994 | 0.047–0.802 | 0.005155–0.007199 |

<details>
<summary>LICA sample filenames</summary>

- **HPS** — `HPS_High_Pressure_Sodium_1732K_SFH_Toledo`, `HPS_High_Pressure_Sodium_1819K_Riba_Roja_Plaza_Ajuntament`, `HPS_High_Pressure_Sodium_1869K_Riba_Roja`, `HPS_High_Pressure_Sodium_1895K_Ager`, `HPS_High_Pressure_Sodium_1920K_SFH_Alix`, `HPS_High_Pressure_Sodium_2005K_F_Fisicas`, `HPS_High_Pressure_Sodium_2038K_Riba_Roja_Plaza_Ajuntament`, `HPS_High_Pressure_Sodium_2176K_Riba_Roja`, `HPS_High_Pressure_Sodium_2255K_Paraninfo_UCM`
- **metal halide** — `CMH_Ceramic_Metal_Halide_2378K_SFH_1_Mayo`, `CMH_Ceramic_Metal_Halide_2586K_SFH_Panos_H`, `CMH_Ceramic_Metal_Halide_2620K_SFH_Panos_L`, `CMH_Ceramic_Metal_Halide_2691K_SFH_Police`, `CMH_Ceramic_Metal_Halide_2829K_Almeria_Calle_Gregorio_Maranon`, `CMH_Ceramic_Metal_Halide_2832K_SFH_Eugenia`, `CMH_Ceramic_Metal_Halide_5381K_SFH_Saramago`, `CMH_Ceramic_Metal_Halide_6545K_SFH_P_General`, `MH_Metal_Halide_3436K_SFH_P_General`, `MH_Metal_Halide_3723K_SFH_Stadium`, `MH_Metal_Halide_4044K_SFH_C_Londres_`, `MH_Metal_Halide_4280K_SFH_Ferial`, `MH_Metal_Halide_4813K_SFH_Alix`, `MH_Metal_Halide_4884K_SFH_Eugenia`, `MH_Metal_Halide_5040K_SFH_Plaza`, `MH_Metal_Halide_5106K_Madrid_Paraninfo_UCM`, `MH_Metal_Halide_5494K_SFH_Lidl`, `MH_Metal_Halide_5506K_Almeria_Calle_Ronda`, `MH_Metal_Halide_5582K_SFH_Cross_Lidl`, `MH_Metal_Halide_5772K_F_Fisicas`, `MH_Metal_Halide_6075K_Madrid_Picasso_Tower`
- **warm LED** — `LED_1833K_LICA_Wetalux_Ambar_1800K`, `LED_2082K_LICA_Electric_Vintage_2200K`, `LED_2140K_LICA_IKEA_2200K`, `LED_2248K_LICA_MM_Electric_2200K`, `LED_2425K_Riba_Roja`, `LED_2584K_Riba_Roja`, `LED_2618K_LICA_Ryet_Ikea_2700K`, `LED_2695K_LICA_Radium_RL-D_2700K`, `LED_2701K_LICA_Attralux_2700K`, `LED_2771K_LICA_Philips_2700K`, `LED_2790K_Riba_Roja_Plaza_de_la_Torre`, `LED_2796K_LICA_LAES_2700K`, `LED_2810K_LICA_Vel_Light_2700K`, `LED_2870K_LICA`, `LED_2877K_LICA_Prilux_3000K`, `LED_2958K_Toledo_Philips`, `LED_2961K_Madrid_Trav_Andres_Mellado_Philips`, `LED_2977K_Madrid_LICA_Philips_75deg_offaxis`, `LED_2989K_LICA_Lexman_3000K`, `LED_3033K_Almeria_Plaza_3_Abril`, `LED_3045K_Madrid_Moncloa_Philips`, `LED_3114K_Madrid_LICA_Philips_onaxis`, `LED_3140K_Madrid_Espoz_Mina_Philips`, `LED_PC_Amber_1766K_La_Palma_Wave_Tecnica_Canaria`, `LED_PC_Amber_1901K_Wave_Tecnica_Canaria`, `LED_PC_Amber_2071K_Philips_Filtered`, `LED_Pure_Amber_1877K`, `LED_Warm_2159K_LICA_Ignialight`, `LED_streetlamp_2973K_75deg_of_axis_LICA_Philips`, `LED_streetlamp_3107K_on_axis_LICA_Philips`
- **cool LED** — `LED_23223K_LICA`, `LED_25000K_LICA`, `LED_3836K_Lexman_4000K`, `LED_3969K_Villarrubia_Ojos`, `LED_4225K_LICA`, `LED_4577K_LICA`, `LED_4606K_LICA_Alverlamp_Projector_4000K`, `LED_5945K_Lexman_6500K`, `LED_6442K_Almeria_Adif_Parking`, `LED_6770K_Madrid_Faro_Moncloa`, `LED_6801K_Madrid_F_Farmacia`, `LED_7043K_LICA_Deco_LED_7000K`, `LED_7676K_LICA`, `LED_9089K_Madrid_Moratalaz`
- **mercury vapor** — `MV_Mercury_Vapor_4075K_Riba_Roja`, `MV_Mercury_Vapor_4495K_Madrid_F_Teleco`, `MV_Mercury_Vapor_4717K_Navalmorales`
- **linear fluorescent** — `FL_Fluorescent_Lamp_3952K_SFH_Huerta`, `FL_Fluorescent_Lamp_5576K_F_Farmacia`
- **LPS** — `LPS_Low_Pressure_Sodium_1701K_LICA`
- **incandescent** — `spectrum.txt`
- **halogen** — `spectrum.txt`
- **CFL** — `CFL_Compact_Fluorescent_Lamp_2478K_LICA_Westinghouse`, `CFL_Compact_Fluorescent_Lamp_2634K_LICA`, `CFL_Compact_Fluorescent_Lamp_2776K_LICA_Philips_Master_PL_2700K`, `CFL_Compact_Fluorescent_Lamp_5782K_LICA`

</details>

The US mix uses 2010 and 2015, holds the endpoints, and omits the 2018 street-led adoption extrapolation. The unidentified DOE “other” bin is allocated in the known mix's proportions. The unresolved LED split is 50/50 warm/cool by photopic light, with all-warm/all-cool as sensitivity bounds. For the default, the [published street-light estimates](https://counterpointresearch.com/en/insights/50-million-global-street-lights-expected-connected-2023) provide an upper estimate of 18% LED in 2019 and a forecast of 45% in 2023. Convert the estimated fixture shares at equal electricity per fixture and common fixture and upward factors, with the remaining light split between HPS and metal halide in 2010 US photopic proportions. The sodium-only and held US mixtures give reference scenarios for the default, rather than a probability interval.

Each [LICA spectrum](https://guaix.fis.ucm.es/lamps_spectra) is normalized by its CIE photopic integral. The 1 nm quadrature applies the swath-averaged wavelength-dependent transmission and haze before computing DNB and received XYZ. Convert to linear sRGB and invert the renderer's channel-specific transfer for the ground light. At runtime add ground RGB and DNB responses separately with photopic shares, divide by the combined DNB response, and preserve luminance when projecting negative channels to the display gamut. The prior Paraninfo measurements below remain the reference for issue #234.

The [Natural Earth 1:50m country layer](https://www.naturalearthdata.com/downloads/50m-cultural-vectors/50m-admin-0-countries/) is rasterized to 1024 × 512. The sea and unlisted countries use the default. The CPU converts region indices to half-float RGB when the simulation date moves by roughly ten days. One linearly filtered texel blends borders (about 39 km north–south and latitude-dependent east–west). The direct map and sharp tiles share a lookup. Haze samples the blurred brightness map at its own ground point. Cloud glow assigns the color at the center of the cloud kernel to the 13 km neighborhood. The compressed index is 7,233 bytes and is requested only within 100,000 km. The fragment cost is one extra RGB lookup per city-light contribution, with GPU timing unmeasured under the no-browser limit.

### Photograph white-balance comparison

The maintainer measured the recreated views on 2026-12-25 in linear light. The airglow samples are means over the center of the line minus the sky above it. City samples use pixels between 0.12 and 0.5 of white and exclude saturated pixels. Each pair is G/R, B/R.

| Sample | Spain | USA |
| --- | --- | --- |
| Photograph airglow | 0.70, 0.12 | 1.21, 1.14 |
| Model airglow | 0.49, 0.17 | 0.49, 0.17 |
| Photograph cities | 0.43, 0.06 | 0.79, 0.50 |
| Photograph cities divided by the airglow shift relative to the model | 0.30, 0.08 | 0.32, 0.08 |

The model's cities measure 0.28, 0.03 in the Spain view and 0.32, 0.07 in the USA view. Using the airglow as a common reference suggests that camera white balance accounts for most of the apparent whiteness of the USA cities in the photograph. Airglow varies from night to night, and camera processing can involve more than simple per-channel factors. These measurements serve only as a comparison and did not inform any mixture.

### Air correction

The [VIIRS swath](https://ladsweb.modaps.eosdis.nasa.gov/archive/Document%20Archive/Science%20Data%20Product%20Documentation/GEO-LEO_DTA_User-Guide.pdf#page=6) is 3040 km wide. The [published geometry](https://ladsweb.modaps.eosdis.nasa.gov/api/v2/content/archives/Document%20Archive/Science%20Data%20Product%20Documentation/AquaMODISSNPPVIIRSL3CloudPropertiesUGV1.8Oct2019.pdf#page=66) gives a 56.28° scan edge and 70.17° view zenith edge. [EOG](https://www.frontiersin.org/journals/remote-sensing/articles/10.3389/frsen.2022.919937/full) describes averaging many zenith angles but does not provide the per-pixel retained looks. Use 256 equal midpoint weights in ground central angle from 0 to 13.89° across one half-swath, equivalent to uniform cross-track ground offsets on a sphere. Actual weights vary with orbit, filtering and geography.

For a uniform Lambertian source the existing isotropic haze formula contributes a fraction `h = 0.5 × scattering/extinction × (1 − T)` of the ground radiance. At the model ground the ozone profile is zero. The averages of direct transmission are (0.83740, 0.79009, 0.64793) and the haze fractions are (0.07855, 0.10251, 0.17387). Solving `L_sat = (mean(T) + mean(h)) × L_ground` gives RGB ground gains (1.09177, 1.12033, 1.21685).

For the spectral calibration, integrate the same clear-air density profiles to 100 km, with wavelength-dependent Rayleigh extinction, gray aerosol extinction and the model ozone cross sections interpolated between 445, 540 and 615 nm and held at the endpoints beyond that range. Average `T(λ)+h(λ)` over the swath, then normalize the received HPS spectrum by its DNB convolution. The DNB-weighted transfer is 0.92573. Integrating XYZ gives ground luminance 0.003372 and received luminance 0.003055 cd/m² per measured nW/cm²/sr, with x/y 0.4989/0.4134 and 0.5031/0.4157. Convert XYZ to linear sRGB, clamp any negative components and rescale to the original Y. The received RGB is (0.006988, 0.002173, 0.000214) in the same units. The three-channel renderer inversion gives ground RGB (0.007629, 0.002434, 0.000260), or 0.003381 in Y. The small spectral/three-channel difference reflects the renderer’s representative wavelengths.

The renderer uses that inferred ground light for direct, cloud and haze terms, including for cameras inside the air. The view-path transmission attenuates the direct term. The separate haze term uses the bounded single-scattering approximation and the blurred ground map. The bound is half the local blurred ground radiance times the extinguished fraction. In a uniform scene the RGB swath mean closes to within 0.8% with the model lookup table. This validation concerns the weighted mean represented by a composite. Individual angles can differ. [VIIRS angular measurements](https://ntrs.nasa.gov/api/citations/20210017813/downloads/1-s2.0-S0034425721002777-main.pdf) found that residential radiance often increases off nadir while dense urban centers often dim. No universal angular law is known. The inferred surface stays Lambertian.

### Pixel averaging and the two ISS views

Peak / land P99 in nW/cm²/sr. Each 49 × 49 window is centered on the named city. Coarser cells are centered nonoverlapping blocks with integer dimensions nearest the requested kilometres at the city's latitude. Radiance is area-weighted before masking coarse cell centers with [Natural Earth 1:10m land](https://github.com/nvkelso/natural-earth-vector/blob/master/geojson/ne_10m_land.geojson). Partial edge blocks are omitted. Native pixels have latitude-dependent width. Peak and P99 at 5 km depend on grid alignment and the small count of coarse cells.

| City | Native (~500 m) | 1 km | 2 km | 5 km |
| --- | ---: | ---: | ---: | ---: |
| Madrid | 233/146 | 170/130 | 131/122 | 71/70 |
| Barcelona | 248/176 | 197/158 | 157/142 | 84/84 |
| Zaragoza | 185/137 | 159/134 | 136/114 | 77/77 |
| Badajoz | 120/48 | 86/47 | 46/42 | 20/19 |
| New York | 538/253 | 384/223 | 199/193 | 99/99 |
| Las Vegas | 7536/850 | 3110/792 | 1423/803 | 457/435 |
| Atlanta | 363/224 | 287/219 | 220/202 | 136/129 |
| Paris | 147/108 | 115/96 | 82/80 | 60/60 |
| Tokyo | 492/197 | 334/177 | 163/143 | 91/90 |

The numerical PALACE line is 0.00627 cd/m² in both ISS geometries. City viewing zenith angles are 73.8° (Madrid) and 70.7° (Atlanta). Apply the following factors to the old 3000 K rectangular-band, pre-air coefficient of 0.001062 cd/m² per radiance unit.

| Step | Madrid | Atlanta |
| --- | ---: | ---: |
| Stored radiance unit | 1.000 | 1.000 |
| CIE and measured DNB response | 1.155 | 1.155 |
| 3000 K to measured HPS, before air | 2.544 | 2.544 |
| Inversion and actual view transmission plus uniform haze | 0.882 | 0.906 |
| Native / 5 km local P99 divided by PALACE line | 64.1 / 30.5 | 101.1 / 58.1 |

The previous implementation before this review gave local ratios 28.6 / 13.6 and 43.9 / 25.2. The issue comment’s whole-frame photographs give 15 and 28, and the original renderer gives 1.4 and 1.5. These use projected whole-frame land percentiles. The local calculation does not resolve differences in footprint, cloud and moonlit background, lamp epoch, attenuation at the time of photography, or camera processing and clipping. Uniform haze is the calculation’s approximation. The rendered haze uses a blurred map and can be weaker or stronger locally.


Checks: `scripts/verify-assets.mjs` (the recorded file; lights at eight cities, none at sea or in empty lands; the test fails for a mirrored, shifted or flipped map) and `scripts/verify-atmosphere.mjs` (twilight limits, ground only). On 2026-12-24, of 196 cities above 2 million people in Natural Earth, 186 reach at least 2 nW/cm2/sr within two pixels, and the lights around the cities are centered on them within 0.01 degrees on average. The other ten are dimmer, not dark: Zaozhuang, Ibadan, Amaravati, Sanaa, Aleppo, Khartoum, Kano, Pyongyang, Kyiv and Kabul.

Compared by eye with the astronaut photograph [ISS025-E-9858](https://science.nasa.gov/earth/earth-observatory/nile-river-delta-at-night-46820/) (2010-10-28) from about the same place: the Nile, its delta, the Faiyum oasis, Suez and the coast of Israel have the same shapes, and Cairo is brighter than the delta and the valley in both. The photograph is sharper, its cities whiter and its towns separate points, and also shows moonlit ground, clouds and green airglow.

### Native-resolution pilot

The 2024 Zenodo file is range-read by `scripts/fetch-city-tiles.py` with Python isolated mode and NumPy. The manifest records source, CC BY 4.0 credit and SHA-256 digests. The pilot covers approximately 11° W–5° E, 34.34–45.00° N and 92° W–76° W, 23.07–38.00° N. Its 375 nonempty files and index occupy 5,267,728 bytes. Each independent 256² file covers 1, 2, 4 or 8 times the width of a native tile. Coarsening uses exact spherical row areas. Four gutter cells come from the same raster level. Round(4096 × ln(1 + radiance)) is stored in gzip-compressed uint16. Quantization plus GPU conversion stays below 0.19% for radiance at least 0.1 nW/cm²/sr. The native data retain radiance above 400.

Selection projects native-cell displacements to find the footprint axes. The tree refines groups of siblings on visible terrain against max(minor axis, major axis / 4). Each parent remains visible until its children are resident, then blends to the children over 300 ms. The parent stays cached while its descendants are active. The shader blends finer edges toward coarser neighbors, tapers to the global texture at the region perimeter, and samples four equal-weight taps along the major axis. During transitions it also samples the parent or coarser neighbor. Coarsest views and unavailable tiles can use the global texture. Clouds and clear-air haze sample only the global texture. No browser validation was performed for this revision. The maintainer measured 0.3 ms per frame at 1920 × 1080 in Spain with the preceding pilot. Current timing remains unmeasured.

The resident plus pending compressed budget is 8 MB. Evicting a tile releases that budget immediately and aborts its request. A fixed 114-layer half-float atlas plus the page texture fit in 15,898,880 GPU bytes. The Spain and southeastern US camera plans use 87 and 114 layers and 1.31 and 2.19 MB, respectively. At 1920 × 1080 with the 24 mm lens and 36.0 × 23.9 mm sensor, Madrid, Barcelona, Lisbon, Atlanta and Jacksonville choose 2×, 4×, 1×, 2× and 1× native spacing. Miami is outside the documented southeastern camera aim. Panning to Miami with the same orbit point, lens and sensor chooses native spacing with 62 layers and 0.78 MB. When more refinement would exceed the resident limits, the planner keeps coarser coverage. The previous pilot's local P99/airglow predictions with resident tiles were 50.1 and 90.7. Those estimates remain specific to its filtering and did not use photo brightness.

### Global JPEG noise gate

The original decoder subtracted 0.02 from every stored sRGB code before conversion. For the revised decoder, multiply the unbiased linear decode by smoothstep between codes 1 and 4 out of 255. Codes 4 and above retain their original linear values. Raw-zero cells in Pacific (165–130° W, 20° S–20° N), Sahara (10–25° E, 20–27° N), and Arabian desert (44–54° E, 18–23° N) have JPEG P99 codes 0, 1 and 2, and P99.9 codes 0, 4.4 and 6. Isolated larger excursions overlap real faint lights. The gate suppresses the low-code population without subtracting from all lights. The same decoder serves ground, cloud glow and clear-air haze.

The raw comparison bins native cell centers into the 8192 × 4096 global grid exactly as the JPEG generator does, before its clipping and compression. Means use spherical area weights and 1:10m Natural Earth land-cell centers. The two regional columns refer to the requested rectangles (11° W–5° E, 35–45° N and 92° W–76° W, 24–38° N). Units are nW/cm²/sr.

| Area | Raw | Old decoder | New decoder |
| --- | ---: | ---: | ---: |
| Iberia | 0.84218 | 0.60388 | 0.83768 |
| Southeastern USA | 1.02538 | 0.74870 | 1.01290 |
| World land | 0.35973 | 0.25414 | 0.34693 |
| World sea | 0.006959 | 0.005173 | 0.007190 |

The measured regional biases are −0.53% and −1.22%, within the 5% requirement. The existing JPEG file therefore serves the pilot. A global pyramid would require static object storage with a spatial index. The previous pilot's compression estimate was 93–96 MB; the new regional payload is about 11% smaller, suggesting 83–86 MB before the index if global shrinkage is similar.

## Moonlight

Issue #213. On Earth's night side, land, sea and clouds are lit by the Moon, where it is above the horizon.

- **Strength.** From the Moon's position and phase in the model: magnitude −12.73 + 0.026 α + 4·10⁻⁹ α⁴ for the phase angle α in degrees (the law of Krisciunas and Schaefer 1991, PASP 103, 1033, as given in [arXiv:2609.07057](https://arxiv.org/pdf/2609.07057) and [arXiv:1301.0326](https://arxiv.org/pdf/1301.0326), read 2026-12-24), and the inverse square of its distance. A half Moon gives 9 % of a full one. In a lunar eclipse it fades with the part of the Sun that Earth hides from the Moon's center. The panel gives the value.
- **Color.** That of sunlight, reddened by the air when the Moon is low, as for the Sun. The Moon's reflection on the sea uses the same waves as the Sun's.
- **Brightness is real** (issue #217): a white surface under the mean full Moon has 1/400,000 of its light in sunlight. It is added day and night.
- **Limits.** The air does not scatter moonlight, so there is no blue haze or bright rim from it. The opposition surge near full Moon and the difference between waxing and waning are not in the law. Other planets and moons get no such light, and the Moon's own dark side shows no earthshine.

## Auroras

Issue #221. Rings of light around both magnetic poles ([src/aurora.mjs](../src/aurora.mjs), [src/aurora-layer.js](../src/aurora-layer.js)).

- **Place.** Auroras follow Earth's magnetic field, so the oval is laid out in magnetic coordinates and turned so that its noon side faces the Sun, while Earth rotates under it. The coordinates (quasi-dipole, at 110 km) are found by following field lines of the International Geomagnetic Reference Field, IGRF-14, for 2025 to their highest point ([scripts/build-aurora-data.mjs](../scripts/build-aurora-data.mjs), `data/aurora/magnetic.json`).
- **Shape and strength.** Energy flux of the electrons by magnetic latitude and local time from Zhang and Paxton (2008, [doi:10.1016/j.jastp.2008.03.008](https://doi.org/10.1016/j.jastp.2008.03.008)), for the Kp index of magnetic activity. The coefficients were read from a [public copy](https://github.com/habtie-phys/auroraloval) of the model, not from the paper.
- **Kp by date.** The record of GFZ Potsdam from 1932-01-01, one value every 3 hours (`data/aurora/kp.json`, CC BY 4.0; Matzka et al. 2021, [doi:10.1029/2020SW002641](https://doi.org/10.1029/2020SW002641); data [doi:10.5880/Kp.0001](https://doi.org/10.5880/Kp.0001)). Kp changes evenly between the middles of the intervals. Without a measurement (future dates, and days after the last download) a typical oval is drawn, Kp 2, the median of the record, and the panel says so. `pnpm fetch:aurora` adds newer days.
- **Glow and curtains.** The glow of the whole oval is summed along the line of sight. When a pixel covers less than about 20 km, nine curtains for each oval appear in it, thin sheets that rise along the magnetic field and are brighter seen edge-on. Green comes from oxygen from about 100 km up, red from oxygen above about 200 km, and violet from nitrogen at the lower edge in strong auroras (heights: [NOAA](https://www.swpc.noaa.gov/content/aurora-tutorial) and [NASA](https://science.nasa.gov/earth/earth-observatory/auroras-dancing-in-the-night/), whose ranges differ; read 2026-12-25).
- **Real brightness.** The whole ring is drawn, by day too. 1 mW/m2 of electrons gives 1.23 kilorayleighs of green light (Steele and McEwen 1990, quoted in [doi:10.1029/2011JA017094](https://doi.org/10.1029/2011JA017094), read 2026-12-25), which is 6·10⁻⁹ of the brightness of a white surface in sunlight. So with the exposure that suits sunlit ground no aurora is visible, as in a photograph, and nothing is drawn. At night exposures (EV −3 or less) they look as in astronauts' photographs.
- **Colors** were matched to the astronaut photographs [ISS030-E-119777](https://images.nasa.gov/details/iss030e119777), [ISS023-E-058455](https://images.nasa.gov/details/iss023e058455), [ISS007-E-06083](https://images.nasa.gov/details/iss007e06083) and [ISS003-E-6130](https://images.nasa.gov/details/iss003e6130). How much brighter a curtain is than the mean glow is an estimate.
- **Limits.** The folds, rays, patches and movement of the curtains are invented; only their place and strength follow the model. Kp is one number for the whole Earth, so sudden outbursts (substorms), and arcs seen at one place and time, are not reproduced. The field is that of 2025 for every date. Auroras do not light the ground or clouds. Other planets have none, and without WebGL 2 there are none.

Checks: `scripts/verify-aurora.mjs` (magnetic coordinates of seven stations within 0.07 degrees of latitude of the published ones; total power of the ovals; the brightest line at night lies inside the ovals of an independent model, Starkov's; Kp on dates of known storms).

## Airglow

Issue #220. Excited atoms and molecules in Earth's upper atmosphere emit light. Near the limb the line of sight passes through much more emitting air than it does looking straight down. NASA describes the glow in [ISS030-E-010008](https://images.nasa.gov/details/iss030e010008) over Spain and Portugal and [ISS030-E-055569](https://images.nasa.gov/details/iss030e055569) over the southeastern United States.

The spectrum comes from [PALACE v1.0 (Noll et al., 2025)](https://gmd.copernicus.org/articles/18/4353/2025/) and its [FITS data](https://zenodo.org/records/14064023), read 2026-12-25. The input is the climatological zenith at 100 sfu, averaged over months and hours. The unextinguished spectrum is used for the emitting shells. The PALACE atmospheric correction supplies an independent ground-level reference. Between 360 and 830 nm, lines are distributed between adjacent 1 nm bins and continua are interpolated onto the same grid. The [spectral fixture](../test/fixtures/airglow-palace.json) preserves those bins, the [CIE 1931 color matching functions](https://cie.co.at/datatable/cie-1931-colour-matching-functions-2-degree-observer), and the [SVO Johnson V response](https://svo2.cab.inta-csic.es/theory/fps/fps.php?ID=Generic/Johnson.V). The rayleigh conversion weights each bin by photon energy before integrating XYZ. The renderer retains signed linear sRGB through the sum and clips negative values at the end.

PALACE places HO₂ continuum at 81 km, visible OH at 87 km, FeO continuum at 88 km, sodium at 92 km, O₂ bands and continuum at 94 km, and the low green oxygen layer at 97 km. The higher lines are grouped at the published 250 and 300 km heights. Geocoronal H-alpha is outside these shells. Gaussian widths are 10 km for the lower groups and 100 km for both higher groups, adapted from [observed green and red oxygen thicknesses](https://doi.org/10.1029/2022JA030346). Widths assigned to the other groups are approximations. The Gaussian form follows [ICON/MIGHTI profile fitting](https://doi.org/10.1029/2023JA032070). Profiles taper to zero at four standard deviations and are normalized to their spectral columns.

PALACE gives 1.385 × 10⁻⁴ cd/m² and Johnson V 22.38 mag/arcsec² at zenith. The sea-level model gives 1.225 × 10⁻⁴ cd/m² and approximately V 22.53 mag/arcsec². The modeled V value uses the green-channel clear-air transmission over the band and the [ESO Vega zero point](https://etimecal.eso.org/observing/etc/doc/skycalc/helpskycalc.html). PALACE uses wavelength-resolved effective transmission at Paranal. The columns are used without brightness or color fitting.

The shared glow pass uses eight Gauss–Legendre samples per visible half-chord. Each sample gets its own clear-air transmission, with the far side crossing both halves of the lower atmosphere. The first intersection with Earth blocks the far emission. The atmosphere table ends at 100 km. A four-row texture caches complete near and far half-chords for the low and high group sets. Near Earth most rays use the low rows and integrate the two high groups only when the camera clips their chords. The numerical lower limb has its darkest point at the ground tangent and its brightest point at 85 km. The camera applies the existing fixed screen-space dither to contributing pixels after sRGB conversion.

For surface lighting, integrate the cosine-weighted sky radiance over the hemisphere and divide by π for Lambertian reflection. The ground and clouds use their existing moonlight albedo and the clear-air transmission on the way to the camera. Unit reflectance at the surface gives 1.75 × 10⁻⁴ cd/m². Integrated starlight and zodiacal light are omitted. The emitting layers are independent of the ground, cloud and lamp maps.

The existing `airGlow` spreads lamp light below clouds and weakens it through their opacity. The clear-air haze uses the same inferred ground radiance as the direct lights (see City lights).

The representative nightglow continues through twilight and day. Twilight enhancements, dayglow, angular variations of the emission, and waves are omitted. Auroras are separate. Scattered moonlight remains outside the model. The three added contributions together are bounded below 0.04 of an 8-bit sRGB step at automatic Earth daylight exposure.

The upper red layers use PALACE's `Or` class from `palace_var.fits` (read 2026-12-25). All 12 hourly centers from 18:30 to 05:30 are retained for each month. Each monthly curve is divided by its 18:00–06:00 mean to preserve the existing column. The shader interpolates between hourly centers and between monthly midpoints, using the Sun's longitude and a representative position on each half-chord at the 250 km layer peak. It holds each endpoint to 06:00 or 18:00 and smoothly connects them across the day, continuing the nightglow rather than simulating dayglow. Modulation fades toward unity inside the polar circles, where daily sunrise and sunset are not a reliable clock. This scales the upper bands together. Diffuse illumination uses the mean spectrum.

Across the year-averaged hourly bins, PALACE gives ranges of 0.91–1.09 of the mean for the low green layer, 0.90–1.29 for sodium, 0.92–1.20 for OH, 0.95–1.19 for the FeO continuum, 0.66–1.61 for the HO₂ continuum, and 0.81–1.12 for the 94 km O₂ group. The lower groups keep their means because their different curves cannot share one multiplier on the combined chord table. PALACE's annual mean `Or` factor at 70, 130 and 200 sfu is about 0.56, 1.44 and 2.47 relative to 100 sfu. The renderer holds solar flux at 100 sfu.

GPU reference views recreated [ISS030-E-10008](https://eol.jsc.nasa.gov/SearchPhotos/photo.pl?mission=ISS030&roll=E&frame=10008) at 2011-12-04 00:13:44 UTC, nadir 36.6° N, 13.9° W, and [ISS030-E-55569](https://eol.jsc.nasa.gov/SearchPhotos/photo.pl?mission=ISS030&roll=E&frame=55569) at 2012-01-29 05:37:28 UTC, nadir 26.1° N, 85.5° W, using the reported 24 mm lens on a 36.0 × 23.9 mm sensor and the Moon at each date. NASA metadata read 2026-12-25. The USA dark-ocean to limb ratio was 0.041 in the photograph and 0.057 in the model. Cities were much dimmer relative to the line in the model than in the photographs. At four degrees above the line, the old model at EV −3 gave (16, 0, 0), against (3, 2, 3) and (5, 5, 14) in the photographs. With the hourly factors the recreated views measure (15, 0, 0) for Spain and (13, 0, 0) for the USA. A camera infrared-cut filter could contribute to the remaining red discrepancy, but its response at these wavelengths has not been established.

## Saturn's ring shadows

Issue #192. Saturn casts its shadow on the rings, and the rings cast theirs on Saturn, both from the Sun's direction at the simulation time. The rings' brightness follows the Sun's angle and the face seen.

- **Saturn's shadow on the rings.** For each pixel of the ring, the shader works out the point's position in km from Saturn's center, then the angular radii of the Sun and of Saturn seen from that point and the angle between them. The ring's colour is multiplied by the part of the Sun's disk that Saturn leaves uncovered: the same overlap formula as the eclipse shadows (`sunCover` in [src/eclipse.mjs](../src/eclipse.mjs)), so the shadow has an umbra and a narrow penumbra. The shadow reaches farther across the rings as the Sun gets closer to the ring plane, and at the equinox, when the Sun is in the ring plane, it lies along the anti-solar direction.
- **The rings' shadow on Saturn.** For each pixel of Saturn's surface, the line toward the Sun's center is followed to the ring plane (Saturn's equator from the IAU rotation model, issue #116). Where it crosses the plane within the rings, the direct sunlight on that pixel is multiplied by exp(−τ/μ₀): τ is the rings' measured normal optical depth at that distance from Saturn's center (below, capped at τ = 5), and μ₀ is the cosine of the sunlight's angle to the ring normal, so the shadow darkens as the Sun gets lower. Only the face of Saturn on the far side of the ring plane from the Sun can be shaded. The edges of the rings' shadow are softened the same way as Saturn's shadow on the rings: the transmission is averaged over five radii spread across the Sun's disk projected through the pixel onto the rings (a half-width of t·aSun/μ₀ toward the Sun's azimuth and t·aSun across it, where t is the distance to the ring plane and aSun the Sun's angular radius; tens to a few hundred km), or across the ring radius one screen pixel spans (`fwidth`) when that is wider. So the shadow bands have a penumbra up close and do not alias from afar (`ringShadowPenumbraKm` and `sunlightThroughRings` in [src/saturn-shadow.mjs](../src/saturn-shadow.mjs)).
- **Ring optical depth for the shadow.** τ comes from the Voyager 2 PPS occultation of δ Scorpii (1981-08-26, 0.264 µm), the 50 km radial profile `EASYDATA/KM050/PS1P01.TAB` of PDS volume VG_2801 (NASA PDS Ring-Moon Systems Node, column MEDIAN_NORMAL_OPACITY, retrieved 2026-12-24). [scripts/build-saturn-ring-opacity.mjs](../scripts/build-saturn-ring-opacity.mjs) averages it in 250 km bins from 74,000 to 138,000 km, with each sample clamped to 0–5 (the file gives 99 where the rings are opaque), into [src/saturn-ring-opacity.mjs](../src/saturn-ring-opacity.mjs) (2.4 KB). The shader reads it as a 256-byte texture of 1 − exp(−τ), filtered linearly. The stored rows are in [test/fixtures/saturn-rings/ps1p01-km050.csv](../test/fixtures/saturn-rings/ps1p01-km050.csv). The check compares the C, B, Cassini division and A ring values and the B ring inner and A ring outer edges with the NASA Saturnian Rings Fact Sheet (C ring 0.05–0.35, B ring 0.4–2.5, Cassini division 0–0.1, A ring 0.4–1.0; edges 91,975 km and 136,780 km; https://nssdc.gsfc.nasa.gov/planetary/factsheet/satringfact.html, read 2026-12-24). Until 2026-12-24 the shadow used the drawn ring image's opacity, which made the C ring's shadow nearly black (see the Cassini comparison below). The drawn rings and their brightness still use the image.
- **Shadow edge.** The real penumbra at the rings is narrow: twice the Sun's angular radius seen from Saturn (695,700 km at 9.5 au, about 0.028°) times the distance behind the planet, about 100 to 140 km across the rings. Wherever that is narrower than a screen pixel, the edge is drawn as a smooth step over one pixel on each side (`fwidth` in the shader, `edgeLight` in the module), so it does not alias; where the camera is close enough to resolve the penumbra, the exact overlap value is used. Saturn's atmosphere, which in reality blurs and reddens the shadow edge, is not modeled.
- **Ring brightness.** The rings are not lit by three.js. Each ring pixel's colour is scaled by the single-scattering brightness of a layer of particles of normal optical depth τ (from the image's opacity, as above), lit at incidence μ₀ and seen at emission μ (cosines of the angles to the ring normal), with isotropic scattering: on the lit face μ₀/(μ+μ₀)·(1 − e^(−τ(1/μ+1/μ₀))), on the unlit face μ₀/(μ−μ₀)·(e^(−τ/μ) − e^(−τ/μ₀)) (Chandrasekhar, *Radiative Transfer*, 1960, single-scattering terms). The value is divided by the lit-face value at μ = μ₀ = 0.5, so the image looks as drawn at that geometry; it is capped at 1.5 for grazing views. So the lit face dims as the Sun gets lower, the thick B ring looks dark from the unlit face while the thin C ring and the Cassini division glow, and the rings go dark when the Sun is in the ring plane. Not included: multiple scattering and the real particles' phase function and albedo. The image's opacity is not measured optical depth (its source is open, issue #179). `ringBrightness` in [src/saturn-shadow.mjs](../src/saturn-shadow.mjs).
- **Saturnshine.** Sunlight reflected by Saturn's lit side also lights the rings, which keeps them faintly visible at the equinox, when the direct term is zero. At each ring point, Saturn's disk is treated as a source of flux p·Φ(α)·(R/d)² times the Sun's, with p = 0.47 Saturn's geometric albedo (Horizons physical data, the same response as the radius), Φ the Lambert phase law of the Sun–Saturn–point angle α (so rings behind the night side get none) and d the distance from Saturn's center. Saturn's center is in the ring plane, so each face is lit by the half of the disk on its side, at an effective incidence μ = 4·asin(R/d)/(3π) (the mean |sin| of elevation over a half disk); the lit-face law above gives the brightness. It adds about two dozen arithmetic operations per ring pixel (a few of them acos, sin, cos, log and exp) and no extra render pass, texture, uniform upload beyond one number, or draw call. `saturnshineBrightness` in the module. Not included: Saturn's real phase function and the shadow of the rings on the part of Saturn that lights them.
- **Inputs.** The Sun's position and Saturn's, and Saturn's orientation, as the model draws them at the simulation instant (Horizons tables and `pck00011`). The formulas are in [src/saturn-shadow.mjs](../src/saturn-shadow.mjs); `UpdateSaturnRingShadows` in [src/model_constructor.js](../src/model_constructor.js) passes the Sun's position to the shaders. Both shaders work in their mesh's own frame, so the float32 world coordinates at Saturn's distance (about 10⁶ scene units) do not move the shadow edges.
- **Approximations** (also in the Scientific skin): Saturn is a spheroid with the Horizons equatorial and polar radii (Saturn's shape, below). In its shadow on the rings the penumbra's width is off by up to 11 %. Saturnshine treats Saturn's disk as round, with the volumetric mean radius of 58,232 km. The drawn ring image, whose source is not recorded ([assets.md](assets.md), issue #179), does not line up exactly with the measured rings: its Cassini division and A ring outer edge are about 2–3 % closer to Saturn, so the shadow bands can sit a little outside the drawn ring features. Geometric positions (no light time), uniform solar disk. Light reflected by the rings onto Saturn (ring-shine) is not drawn; Saturnshine on the rings is (above).
- **Saturn's shape** (issue #204). Saturn is drawn flattened along its pole, with the equatorial radius of 60,268 km (1 bar) and the polar radius of 54,364 km that Horizons prints (`SATURN_AXES` in [src/body-radii.mjs](../src/body-radii.mjs)). The volume is that of the sphere of the mean radius, 58,232 km, drawn before; camera distances and altitudes still use the mean radius, and the rings keep their size in km. The vertices are moved when the mesh is made, so the shadows on Saturn use true surface positions. For its shadow on the rings, space is stretched along the pole by 60,268 / 54,364, which makes the spheroid a sphere, and the overlap formula is applied there. The cloud map keeps its rows on the mesh's parametric latitudes, up to about 3° from planetocentric or planetographic latitude; its own latitude convention is not recorded. Jupiter also uses an oblate spheroid. The remaining planets use spheres.
- **Readout.** With Saturn selected, the Scientific skin gives the Sun's elevation above the ring plane and which face of the rings is lit.

### Checks: `pnpm test` ([scripts/verify-saturn-shadow.mjs](../scripts/verify-saturn-shadow.mjs))

- Shadow geometry on hand-made cases: no shadow on the sunward rings, umbra behind Saturn, half light at the edge with a penumbra the width of the Sun's angular radius times the distance, the shadow's end on the anti-solar line at the half-height of Saturn's disk seen from the Sun / sin(elevation), the crossing radius of the rings' shadow and the drawn ring's outer edge.
- Saturn's radii against the stored Horizons response, and its shadow on the rings against rays traced from ring points to the Sun's disk past the spheroid: 34 points in the penumbra, with the Sun 2° to 26.7° above the ring plane, differ by at most 1.9 % of the sunlight (tolerance 5 %). With equal radii the formula gives the sphere's result.
- The Sun's elevation above the ring plane, as the model draws it, compared with JPL Horizons: quantity 15 (Sun sub-latitude on Saturn, planetodetic, relative to the dynamical equator) for Saturn (699) from the Sun's center, converted to planetocentric latitude with the radii in the Horizons header (60,268 and 54,364 km). Stored with their queries in [test/fixtures/saturn-rings-reference.json](../test/fixtures/saturn-rings-reference.json) by [scripts/fetch-saturn-rings.mjs](../scripts/fetch-saturn-rings.mjs) on 2026-12-24. Every 120 days from 2000 to 2031 (95 dates) the difference is at most 0.0017° (tolerance 0.05°).
- The Sun's crossings of the ring plane in that span, from daily Horizons rows: 2009-08-11 03:23 TT and 2025-05-06 15:30 TT. The model crosses 2.6 and 2.7 hours earlier (tolerance 1 day); Horizons' values are apparent (light time from the Sun to Saturn is about 80 minutes) and the model's geometric.
- Saturnshine: the albedo matches the Horizons response, the Lambert phase law, the inverse square, none from the night side, and a faint brightness at equinox.
- The measured optical-depth table is exactly the script's output for the stored Voyager rows (row count and checksum checked), and its ring values and edges agree with the NASA fact sheet (above).
- The rings' shadow edge on Saturn: the projected penumbra width on and off the Sun's azimuth, the five-sample average across a sharp edge (full light outside the penumbra, full shadow inside, the mean at the edge), no change on uniform rings, and the widening to one pixel.
- Ring optical depth from the image's opacity (for the ring brightness), the slant transmission exp(−τ/μ₀) of the rings' shadow, the ring brightness (image as drawn at μ = μ₀ = 0.5, dark with the Sun in the ring plane, a thick part much darker than a thin one from the unlit face, continuity at μ = μ₀) and the edge smoothing.
- The shaders contain the same formulas.

Depth: the renderer uses a logarithmic depth buffer. With the near and far planes the model needs (0.01 scene units and 60,000 au), a linear depth buffer could not tell Saturn's globe from the rings about 100 scene units behind it once the camera was about 10⁶ units away (`view Saturn from Earth`), so the far rings were drawn over the planet.

Rendered checks: the build environment has no WebGL, so the views were checked on the develop deploy in Chrome on the maintainer's computer on 2026-12-24 at 2017-06-15 and 2025-05-06: the shadow lies on the anti-solar side, the rings' shadow falls on the southern hemisphere in 2017, and at the 2025 equinox the shadow is a straight band through the rings. No console errors.

### Comparison with Hubble images

On 2026-12-24 the develop deploy was set to the dates of three Hubble images and `view Saturn from Earth` (Chrome on the maintainer's computer), and each view was compared with the published image:

| Image | Phase angle (model / Horizons S-T-O) | Saturn's shadow on the rings | Ring tilt |
| --- | --- | --- | --- |
| [Hubble WFC3, 2018-06-06](https://science.nasa.gov/asset/hubble/saturn-opposition-2018) | 2.13° / 2.1354° | thin sliver at the upper-right limb, behind the planet, in both | matches |
| [Hubble WFC3, 2019-06-20](https://science.nasa.gov/asset/hubble/saturn-2019) | 2.0° / 1.9591° | upper-right limb, in both | the published image is rotated about 8° from celestial north |
| [Hubble, 2023-10-22](https://science.nasa.gov/image-detail/hubble-saturn-oct2023-stsci-01hgxc6bfxwq6kfgxbptrn6mcq/) | 4.97° / 4.9683° | notch at the left limb, behind the planet, in both; the page's caption puts it "toward the back and left of the planet" | matches |

Before opposition (2018, 2019) the shadow is on the west side and after it (2023) on the east, as in the images. The model's screen up is ecliptic north; the position angle of Saturn's pole from ecliptic north in the model (9.1°, 14.4°, 26.8° toward east) agrees with Horizons quantity 17 (NP.ang 5.92°, 6.51°, 6.01° from celestial north, plus 3.04°, 7.74°, 20.77° between celestial and ecliptic north) within 0.15°. From Earth the phase angle is never more than about 6°, so these views show the shadow only as a sliver. This comparison found that the far rings were drawn over the planet in such distant views, which the logarithmic depth buffer above fixed.

### Comparison with Cassini images

`view Saturn from Cassini` puts the camera where Cassini was (bundled trajectories `cassini-pia*.csv`, [data/trajectories/README.md](../data/trajectories/README.md)). On 2026-12-24 the develop deploy was set to the time of four Cassini images (Chrome on the maintainer's computer) and each view was compared with the image. The captions on NASA's Photojournal give the date, distance, phase angle and the side of the rings seen, not the time or the camera's roll, so the time is the hour when Cassini's distance and phase angle match the caption, and the comparison is of what the shadows look like, not of pixel positions.

| Image (caption) | Model | Result |
| --- | --- | --- |
| [PIA08301](https://science.nasa.gov/photojournal/dim-rings/), 2006-09-27, 1.0 million km, phase 137°, 37° above the unlit side | phase 137.2° | Thin crescent on the sunward limb, crossed by the rings' shadow bands; dim unlit rings beside it. Saturn's shadow on the rings falls on the far side of the planet, outside the image's frame. Matches. |
| [PIA11640](https://science.nasa.gov/photojournal/narrow-shadow/), 2009-10-16, 1.5 million km, phase 83°, 1° above the sunlit side | phase 82.6° | Two months after the equinox, the rings' shadow is a narrow band just south of the ring line, about 1,100 km wide in the model and about 1,500 km in the image. Matches. The rings seen against the planet are dark in the image and bright in the model (ring brightness, below). |
| [PIA12763](https://science.nasa.gov/photojournal/cut-off-by-shadows/), 2011-03-08, 3.2 million km, phase 87°, just above the sunlit side | phase 87.0° | South of the ring line: a lit strip, then the C ring's grey, banded shadow, then the B ring's black shadow. With the ring image's opacity the C ring's shadow was nearly black (about 10–25 % of the sunlight). With the Voyager optical depth it lets through 45–60 %, as in the image (40–70 %). Fixed. The lit strip is relatively wider in the model: with the spherical Saturn the C ring's shadow started at 0.46 of the distance to the B ring's shadow, 0.37 in the image. The flattened Saturn (issue #204) explains only part of it: computed from the geometry of this view near the sunward side, it lowers the ratio by about 0.03. The rest is not explained. |
| [PIA20486](https://science.nasa.gov/photojournal/shadow-below/), 2016-03-19, 2.7 million km, phase 92°, 16° above the sunlit side | phase 92.5° | Half-lit planet with the north pole toward the camera, rings passing in front at the bottom, the planet's shadow on the rings beside the night limb. The rings' shadow on the southern hemisphere is mostly hidden behind the rings, in both. Matches. |

`scripts/verify-commands.mjs` checks the four phase angles (within 1°) and distances (within 5 %) against the captions. Side-by-side images: `compare-cassini-pia*.png` (not stored in the repository). Seen but not changed: at these phase angles the drawn rings are brighter than Saturn, while in the images they are darker; the ring brightness has no particle phase function (Not covered).

## Shadows of Saturn's moons

Issue #202. Titan, Rhea, Dione and Tethys cast their shadows on Saturn, from the positions of the Sun, Saturn and the moons at the simulation time.

- **Method.** For each pixel of Saturn's surface, the shader works out the part of the Sun's disk that each moon hides, with the overlap formula of the eclipse shadows (`sunCover` in [src/eclipse.mjs](../src/eclipse.mjs)), so each shadow has an umbra and a penumbra. Only the direct sunlight is scaled, together with the rings' shadow. If two moons hid the Sun from one point, their parts would be added, up to the whole disk.
- **Titan's haze.** The haze stops sunlight that grazes Titan well above the surface, so the shadow is wider than the solid body. The shadow is cast by a sphere of 2575.5 km plus the haze's effective height, about 371 km at 0.55 µm: the opaque sphere that would stop the same amount of sunlight. It is computed from the haze law that Robinson et al. (2014, [arXiv:1406.3314](https://arxiv.org/abs/1406.3314), equations 2 and 3, characteristic spectrum) fitted to Cassini/VIMS solar occultations: vertical optical depth 0.8 ± 0.4 at 200 km and 0.5 µm, scale height 55 ± 8 km, wavelength exponent −1.9 ± 0.2. Two limits: the fit covers 0.88–5 µm, so visible light is an extrapolation; and the abstract of Karkoschka and Lorenz (1997, [Icarus 125, 369](https://www.sciencedirect.com/science/article/abs/pii/S0019103596956213)), who measured Titan's shadow on Saturn in Hubble images, gives about 300 km for the altitudes probed. The height is therefore uncertain by some 70 km, 2–3 % of the shadow's radius. The haze's gradual edge (tens of km) is not drawn: the Sun's penumbra is ten times wider.
- **Small shadows.** Where a screen pixel is wider than the penumbra, the Sun's angular radius is widened to half a pixel. A shadow smaller than a pixel then fades, with the same total light removed, instead of flickering.
- **Cost.** No shadow map, render pass, texture or draw call is added. The shader rejects pixels outside a moon's penumbra with a distance test before the full formula, and it receives only the moons whose shadow reaches Saturn, so the loop ends at once when there are none.
- **When.** The moons orbit near the ring plane, so their shadows reach Saturn only around the equinoxes, for a shorter time the farther the moon is. In the Horizons samples used by the check, the axis of Titan's shadow met Saturn from 2024-11-20 to 2025-10-06, Rhea's until 2026-06-11, Dione's until 2026-11-11 and Tethys's until 2027-05-12.
- **Inputs.** The formulas are in [src/moon-shadows.mjs](../src/moon-shadows.mjs). `UpdateSaturnMoonShadows` in [src/model_constructor.js](../src/model_constructor.js) passes the moons' positions to the shader in Saturn's own frame, in km.
- **Approximations** (also in the Scientific skin). Saturn is the spheroid drawn (Saturn's shape, above) and the moons are spheres with mean radii (Titan with its haze); geometric positions (no light time); uniform solar disk. The moons follow two-body orbits, so a shadow is only as well placed as its moon (table below). Shadow times are not claimed.
- **Readout.** With Saturn selected, the Scientific skin names the moons whose shadow is on Saturn and says whether each position is validated or approximate.

### Checks: `pnpm test` ([scripts/verify-moon-shadows.mjs](../scripts/verify-moon-shadows.mjs))

The place of each shadow on Saturn is compared with the one computed from JPL Horizons vectors of the moon and the Sun relative to Saturn's center (`500@699`, geometric, ecliptic of J2000.0, TDB), retrieved on 2026-12-24 by [scripts/fetch-moon-shadows.mjs](../scripts/fetch-moon-shadows.mjs) and stored with their queries in [test/fixtures/moon-shadows-reference.json](../test/fixtures/moon-shadows-reference.json). Each moon has 10 passages with a shadow and 4 without; the model agrees on which is which.

| Moon | Passages | Largest difference on Saturn | Moon's position at the limb | Tolerance |
| --- | --- | --- | --- | --- |
| Titan | 2024-11-20 to 2025-10-06 | 1247 km | 1315 km | 1750 km |
| Rhea | 2025-04-08 to 2026-06-11 | 769 km | 442 km | 950 km |
| Dione | 2025-12-04 to 2026-11-11 | 333 km | 379 km | 550 km |
| Tethys | 2026-08-02 to 2027-05-12 | 2347 km | 2253 km | 3100 km |

When the shadow's axis passes beyond 0.9 of the way from the center to the limb of Saturn's disk seen from the Sun, the shadow falls on the limb and a small offset moves it far over the surface. For those passages the table gives the difference in the moon's position instead. All of Titan's passages are before its validation window (from 2025-11-27), so the model labels them approximate.

The check also covers the haze's effective height, hand-made cases (umbra, half light at the edge, full light outside), the agreement with `sunCover`, the light removed by shadows smaller than a pixel, and the shader's formulas.

Rendered checks on 2026-12-24, local build in Chrome (GeForce RTX 3060): Titan's shadow is on Saturn at 2025-05-15 11:00 UTC and Dione's at 2026-08-15 20:30 UTC, with no shader errors. With Titan's shadow on Saturn, a 3840x2160 view took 1.50 ms per frame with the moon shadows and 1.46 ms without (two runs each). Not measured on a phone or integrated graphics. With the flattened Saturn (issue #204), the drawn axes fitted to the rendered pixels are 60,246 and 54,375 km, Titan's shadow has a half-light radius of 2,934 km (2,947 km expected), and the same view took 1.59 and 1.74 ms per frame, against 1.60 and 1.65 ms before: no difference beyond the variation between runs.

## Not covered

- Eclipse contact times and ground tracks, transits other than the Galilean shadow transits described below, and shadows of the moons of Mars, of Saturn's moons other than Titan, Rhea, Dione and Tethys, and of any moon on Saturn's rings. The drawn rings' brightness uses the ring image's opacity, not measured optical depths, and no phase function of the ring particles, so the rings look too bright next to Saturn at Cassini's high phase angles. Ozone, clouds and dust in lunar eclipses.
- Photometry: the planets' limb darkening and brightness by phase, and the Moon's opposition surge.
- Element-orbit moons of Mars, Jupiter and Saturn. They are lit the same way where they are drawn and use two-body orbits. Their phases are not validated, and the Scientific panel does not compute them from Earth.

### Jupiter's shape

Jupiter's mesh uses a 71,492 km equatorial radius (1 bar) and a 66,854 km polar
radius, from the [Horizons 599 physical-data query](https://ssd.jpl.nasa.gov/api/horizons.api?format=text&COMMAND=%27599%27&OBJ_DATA=%27YES%27&MAKE_EPHEM=%27NO%27),
read 2026-12-25. Geometry scaling along the local pole transforms both the
vertices and the normals. The resulting surface defines the lit limb and
occlusion of moons in the depth buffer. Camera framing uses the equatorial
radius as a clearance bound. The mean radius remains available for volumetric
size comparisons. Jovian satellite shadows and eclipses are outside the current
lighting model. The texture follows the mesh's parametric latitudes.

### Shadows between Jupiter and the Galilean moons

Io, Europa, Ganymede and Callisto can each cast an umbra and penumbra on Jupiter’s
drawn spheroid. The shadow is evaluated at the surface in physical coordinates,
so the System II map offset does not turn it. The direct light uses the finite
uniform solar disk and each moon’s mean radius (Io and Europa are drawn as
three-axis bodies since issue #244. Along the long axes, the projected edges
can differ by about 6 and 1.3 km. The radius bounds for arbitrary viewing
directions are 7.91 and 1.80 km). Simultaneous covers are added and
capped at full coverage, as for Saturn. This approximates coverage when the
moons’ silhouettes overlap as seen from the same surface point.

Jupiter eclipses these moons per surface fragment. As for Saturn’s ring shadow,
stretching space along the pole turns the spheroid into a sphere. The Sun is
treated as round in stretched space, an approximation to the penumbra width.
Jovian eclipses use the angular distance from Jupiter’s limb, computed from
the ray’s miss distance in km before converting to an angle. The solar segment
is evaluated directly and Jupiter’s small contributing cap is evaluated through
the fifth power of its half chord. This avoids cancellation in the two-circle
lens formula. Across 4,097 samples per moon at the fixture’s eclipse distances,
the cap approximation differed from the exact float64 overlap by at most
`8.91e-9` of the solar disk. The float32 evaluation differed by at most
`6.83e-6` and was monotonic across each sampled penumbra.
Sunlight refracted by Jupiter’s atmosphere and sunlight reflected by Jupiter
can reach eclipsed moons in reality. The renderer omits both contributions, so
the umbra appears black. The model excludes mutual shadows between moons.

The radii and retrieval dates are recorded in `src/body-radii.mjs`. The reference
vectors and their query URLs and retrieval date are in
`test/fixtures/jupiter-shadows-reference.json` (JPL Horizons). They are geometric
Jupiter-centered ecliptic J2000 vectors, in km, at TDB epochs. The corresponding
UTC labels refer to the same model instant. Earth-observed predictions include
roughly 35–52 minutes of light time and require a date-specific correction before
comparison. Within coverage, the [Galilean tables](galilean-orbits.md) give measured shadow and eclipse contact differences against Horizons geometry. Outside coverage, the extrapolated states give approximate shadows.
