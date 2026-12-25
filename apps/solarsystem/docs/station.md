# International Space Station

Issue #211. Code: `src/station-orbit.mjs` (orbit, no three.js), `src/station.js` (drawing). Checks:
`scripts/verify-station.mjs`.

## Position

- **Model:** SGP4 (`satellite.js` 4.1.4, MIT) with the US Space Force elements that CelesTrak
  distributes for catalog number 25544:
  <https://celestrak.org/NORAD/elements/gp.php?CATNR=25544&FORMAT=TLE>.
- **Download:** by the visitor's browser, only when the simulation date is within 8 days of today, at
  most once every 2 hours (CelesTrak's limit); kept in the browser's local storage. After a failure
  it tries again in 10 minutes, and uses the kept elements while they are valid.
- **Frame:** TEME of date to the ecliptic of J2000.0, with the IAU 1976 precession and the main
  nutation terms. The result is added to Earth's position in the scene.
- **Range:** within 7 days of the epoch of the elements. At other dates the station is not drawn, and
  the panel and the terminal say why.

Compared with JPL Horizons (target -125544, 84 states, elements of 2026-12-24):

| Time from the epoch | Largest difference |
|---|---|
| 1 day | under 1 km |
| 3 days | under 2 km |
| 7 days | under 7 km |

Horizons' states after the epoch are predictions too. An engine burn after the epoch adds error that
neither knows.

## Drawing

- **Far:** a dot of fixed size and one revolution of the orbit, shown within 300 scene units
  (60 Earth radii) of the station. The dot is hidden when Earth is in between. Its label is hidden at
  first, as no other body has one: `show ISS label` and `hide ISS label` in the terminal.
- **Near:** NASA's 3D model at true size (99 m across). It is downloaded (4.3 MB) when the station
  would be 3 pixels tall, and replaces the dot from 10 pixels.
- **Second pass:** the scene's near plane is 12.8 km from the camera, so the model is drawn after the
  main picture, in meters from the camera. Nothing of the scene can pass in front of it, except Earth,
  which is checked.
- **Attitude:** level flight, the same side to Earth. The real one varies by a few degrees and changes
  for maneuvers.
- **Solar arrays:** they face the Sun squarely at every moment (`arrayAngles`). Both outer trusses turn
  about the station's long axis until the wings' masts are perpendicular to the Sun; then each of the 8
  wings turns about its mast. The model file keeps these joints as the nodes `ALPHA_PORT`, `ALPHA_STBD`
  and `WING_1A` to `WING_4B`, at the hinges of NASA's file. The real arrays are sometimes parked,
  feathered or offset, for dockings, spacewalks or drag; no public orbit data tells when. Of the two
  truss positions that face the Sun, the one with the truss radiators pointing away from it is used (an
  assumption; no source was found). The radiators are edge-on to the Sun either way.
- **Light:** the Sun, dimmed and reddened by Earth's air at the edge of the shadow (as in
  `docs/lighting.md`); daylight reflected by Earth, 0.26 of sunlight at most (albedo 0.3).

Display aids and limits: a fill light of 5 % so that the station can be seen in Earth's shadow; metal
drawn at most 35 % metallic, because there is no surrounding picture for it to reflect; the parts cast
no shadows on each other; the large radiators of the inner truss do not turn; the radiators keep the brown-gray of
NASA's texture, while photographs show them nearly white; visiting ships are not drawn.

## 3D model

`app/models/glTF/iss_igoal_nasa.glb`: 194,793 triangles, 4.3 MB, from NASA's IGOAL model (2.7 million
triangles, 96 MB) in <https://github.com/nasa/NASA-3D-Resources>. `scripts/build-station-model.mjs`
makes it; the file's checksum is in `test/fixtures/station/model.json`.
