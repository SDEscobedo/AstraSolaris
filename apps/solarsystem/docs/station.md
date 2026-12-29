# International Space Station

Issues #211 and #224 (past dates). Code: `src/station-orbit.mjs` (orbit, no three.js),
`src/station-history.mjs` (past orbits), `src/station-parts.mjs` (assembly), `src/station.js` (drawing).
Checks: `scripts/verify-station.mjs`, `scripts/verify-station-history.mjs`.

## Position

- **Model:** SGP4 (`satellite.js` 4.1.4, MIT) with the US Space Force elements that CelesTrak
  distributes for catalog number 25544:
  <https://celestrak.org/NORAD/elements/gp.php?CATNR=25544&FORMAT=TLE>.
- **Download:** by the visitor's browser, only when the simulation date is within 8 days of today, at
  most once every 2 hours (CelesTrak's limit); kept in the browser's local storage. After a failure
  it tries again in 10 minutes, and uses the kept elements while they are valid.
- **Frame:** TEME of date to the ecliptic of J2000.0, with the IAU 1976 precession and the main
  nutation terms. The result is added to Earth's position in the scene.
- **Range:** these elements serve within 7 days of their epoch; before that, past orbits (below). Before
  the launch of Zarya (1998-11-20 06:40 UTC) and later than that week the station is not drawn, and the
  panel and the terminal say why.

Compared with JPL Horizons (target -125544, 84 states, elements of 2026-12-24):

| Time from the epoch | Largest difference |
|---|---|
| 1 day | under 1 km |
| 3 days | under 2 km |
| 7 days | under 7 km |

Horizons' states after the epoch are predictions too. An engine burn after the epoch adds error that
neither knows.

### Past dates

`data/station/orbits.bin` (158 KB, 4,923 sets of SGP4 elements, 1998-11-20 to 2026-12-25) is downloaded
the first time the date needs it. `scripts/build-station-history.mjs` makes it: it reads hourly states from
JPL Horizons and fits each set to as many hours as it can (at most 10 days) within 2 km. Run it again to
extend it: later dates than its end, more than a week old, have no position.

| Compared with Horizons | Median | 95 % | Largest |
|---|---|---|---|
| All 246,322 hourly states used in the fit | 0.5 km | 1.4 km | 2.0 km |
| 190 states between those hours, 19 dates from 1999 to 2026 | 0.5 km | 1.9 km | 3.3 km |
| 10 states between those hours, 1998-11-21 | 5.9 km | | 17.7 km |

In the first days, and for hours after some engine burns, Horizons' trajectory itself jumps from one hour
to the next; sets of 1 or 2 hours cover them (1,189 hours, 0.5 %), and between the hours the error is
larger. Horizons' past states come from tracking and are themselves some kilometers from the truth.

## Assembly

The model shows the parts that were in orbit at the date, at their places then. `src/station-parts.mjs`
has the table: 1 day of precision (from noon UTC), and the hour where it is known. It covers the modules,
trusses, solar arrays unfolded and folded, radiators of S1 and P1, docking adapters and their moves,
P6 on top of Z1 (2000 to 2007), Harmony and the Kibo storage module at their first places, Tranquility's
Cupola and Leonardo before their moves, Pirs (until 2021), carriers of spare parts, experiments and
roll-out arrays. Compared by eye with NASA's photographs of 1998, 2001, 2005, December 2006, June 2007
and November 2007.

Sources, read 2026-12-25: NASA's
[assembly elements](https://www.nasa.gov/international-space-station/international-space-station-assembly-elements/)
and mission pages; the Wikipedia articles of the modules and missions (moves, hours);
[Space.com, 2007-10-02](https://www.space.com/4420-space-station-primed-unfold-radiators.html) (Zarya's
arrays folded); [Spacefacts, Expedition 16](https://spacefacts.de/iss/english/exp_16.htm) (radiators);
[list of Russian spacewalks](https://suzymchale.com/ruspace/issvkd.html).

Limits:

- Visiting ships, cargo modules on visit and parts later removed (other than Pirs) are not drawn.
- NASA's file has the station of today: spare parts, small antennas and experiments on a carrier or a
  module are today's. Experiments without a known installation date appear on their launch day.
- Pirs is a turned copy of Poisk, of the same design; the roll-out arrays 2A and 3B are copies of others.
- Zarya's arrays are the three folded panels of the file laid end to end; they do not turn to the Sun.
- PMA-2 is not drawn on 10 to 12 February 2001, when it was parked on Z1. The turn of the moved
  adapters about their axis, and the height of P6 on Z1 (within about a meter), are estimates.
- S1's middle radiator is drawn open from the day S1 arrived, P1's from the day P1 arrived.
- The day of ColKa's installation (January 2021) was not checked.
- The attitude is level at every date; the young station often flew in others.
- The wings of P6 on Z1 turn about their masts only, as near to the Sun as that allows.

## Drawing

- **Far:** nothing marks the station: it is too small to be seen, as in reality. One revolution of the
  orbit and a label are hidden at first; `show orbits` and `show ISS label` in the terminal show them
  within 300 scene units (60 Earth radii) of the station. The label is hidden when Earth is in between.
- **Near:** NASA's 3D model at true size (99 m across since 2009). `goto ISS` stops 170 m away, and closer
  in proportion while the station was smaller. It is downloaded (4.7 MB) when the station
  would be 3 pixels tall, and is drawn down to 1 pixel.
- **Second pass:** the scene's near plane is 12.8 km from the camera, so the model is drawn after the
  main picture, in meters from the camera. Nothing of the scene can pass in front of it, except Earth,
  which is checked.
- **Travel:** `goto ISS` and its button fly the camera there in 2 to 8 seconds (`src/station-flight.mjs`),
  around Earth and never through it. Dragging, zooming or selecting another body ends the flight. A
  scene link starts beside the station.
- **Antialiasing:** many parts are thinner than a pixel, so the model is drawn at twice the resolution
  of the screen, only where it covers it, and then shrunk (WebGL 2 only). Above 8.3 million pixels, as
  when it fills a 4K screen, the factor falls toward 1. Textures use anisotropic filtering (8 times).
- **Attitude:** level flight, the same side to Earth. The real one varies by a few degrees and changes
  for maneuvers.
- **Solar arrays:** they face the Sun squarely at every moment (`arrayAngles`). Both outer trusses turn
  about the station's long axis until the wings' masts are perpendicular to the Sun; then each of the 8
  wings turns about its mast. The model file keeps these joints as the nodes `ALPHA_PORT`, `ALPHA_STBD`
  and `WING_1A` to `WING_4B`, at the hinges of NASA's file. The real arrays are sometimes parked,
  feathered or offset, for dockings, spacewalks or drag; no public orbit data tells when. Of the two
  truss positions that face the Sun, the one with the truss radiators pointing away from it is used (an
  assumption; no source was found). This choice is independent of the inner-truss radiator joints.
- **Light:** the Sun, dimmed and reddened by Earth's air at the edge of the shadow (as in
  `docs/lighting.md`); daylight reflected by Earth, 0.26 of sunlight at most (albedo 0.3).

- **Station shadows:** one 2048-square directional depth map in the close pass, fitted to the assembled
  station's center and bounding radius. It is allocated on the first close draw with sunlight and
  refreshed when the pose, Sun direction or assembly changes in sunlight. The map remains bound
  through eclipse to keep the shader variant stable. The normal offset is one shadow texel,
  a rendering estimate to limit self-shadow artifacts. Earthshine is outside this shadow calculation.
- **S1 and P1 radiators:** the beam and panels turn about NASA IGOAL's
  `STBD_TRRJ_GAMMA_ROT` and `PORT_TRRJ_GAMMA_ROT` pivots. Each beam stays neutral until its
  permanent cooling loop starts on STS-116. The [NASA STS-116 press kit, December 2006,
  flight days 6 and 8](https://www.nasa.gov/wp-content/uploads/2023/05/162182main-sts-116-press-kit.pdf#page=16)
  gives the port and starboard activation sequence. The model uses noon UTC on December 14 and
  16 respectively as estimates of the activation times, using the dates in the
  [NASA mission summary](https://www3.nasa.gov/centers/kennedy/pdf/167448main_Volume3-Rev06-09.pdf#page=7). The [NASA STS-113 press kit
  (updated October 25, 2002), p. 61](https://www.nasa.gov/wp-content/uploads/2023/05/spk-sts-113-press-kit.pdf#page=64)
  gives ±105° of travel. The model uses a narrower aft-facing sweep and returns smoothly through
  neutral near the edge-on solution's 180° wrap. The return region uses the 15° difference between
  the commanded limit and a quarter turn as an estimate. Near that region the panels can receive
  direct Sun. A sweep of triangle bounding boxes from the reduced IGOAL geometry at roughly 1°
  increments found possible overlap with Bishop around +39.5° on P1. With Bishop present the port
  beam stops at +38°, an estimated clearance limit. This is a geometric approximation of pointing, with no joint telemetry, thermal
  controller, rate limit or verified clearance for visiting vehicles and external payloads.
- **Array backs:** rear-facing warm texels on the legacy photovoltaic blankets transmit a fraction
  of the incident sunlight, scaled by the cosine of incidence, Earth eclipse and camera exposure.
  The effective linear RGB transmission (0.13, 0.035, 0.009) is matched to the supplied NASA
  `p2007b.jpg` measurement (sRGB 0.47, 0.24, 0.12) by rescaling the previous render in linear
  light. The warm-texel mask and the original red texture channel modulate the transmission
  to retain the cell grid. These are visual estimates. The photos have unknown exposure and white
  balance and do not measure transmission. The model uses diffuse transmission and omits internal
  scattering detail and self-occlusion of the transmitted term.

- **Moonlight:** direct moonlight uses the phase and inverse-square distance law in
  [lighting.md](lighting.md#moonlight), Earth's occultation of the Moon from the ISS, and the
  same lunar-eclipse attenuation as Earth's night side. Earth reflects moonlight with the
  same approximation as for reflected sunlight. Both terms apply at all times. At mean full
  Moon, a white matte surface normal to the light reaches about 0.66 linear at EV −3.
  Automatic exposure stays daylight based. The Moon has no station shadow map.

Display aids and limits: metal is drawn at most 35% metallic because there is no surrounding
picture for it to reflect. Visiting ships and their red and green navigation lights belong to
issue #227. The station's floodlights beside its cameras are omitted.

## 3D model

`app/models/glTF/iss_igoal_nasa.glb`: 198,756 triangles, 4,715,704 bytes, from NASA's IGOAL model (2.7 million
triangles, 96 MB) in <https://github.com/nasa/NASA-3D-Resources>. `scripts/build-station-model.mjs`
makes it, and gives the radiators the reflectance of their white coating Z-93, 0.86
([NASA](https://ntrs.nasa.gov/api/citations/20080031037/downloads/20080031037.pdf)), because NASA's file
draws the large ones with the texture of the solar cells; the file's checksum is in `test/fixtures/station/model.json`.
