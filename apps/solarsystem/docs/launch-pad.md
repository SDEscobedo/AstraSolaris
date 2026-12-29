# Launch Complex 39B: the structures

The structures on the ground of [ground-tiles.md](ground-tiles.md) (issue #241): the fixed ones of the pad, and mobile launcher 1 and the Artemis rockets (issue #243) at the dates when they were there. No launch, flame, crawler-transporter or floodlights.

| Part | File |
| --- | --- |
| Places, sizes, shapes and dates (plain numbers) | [src/launch-pad.mjs](../src/launch-pad.mjs) |
| Drawing, light, shadow and loading | [src/pad-layer.js](../src/pad-layer.js) |
| NASA's model of the launcher, converted | `app/models/glTF/mobile_launcher_nasa.glb`, by [scripts/build-launcher-model.mjs](../scripts/build-launcher-model.mjs) |
| NASA's model of the rocket, simplified, with its detail in pictures | `app/models/glTF/sls_block1_nasa.glb`, by the four steps in [scripts/rocket-model](../scripts/rocket-model) |

## Places and sizes

Places are in meters east and north of 28.62722° N, 80.62083° W; heights are above sea level (NAVD 88). They are measured in the lidar point cloud of 7 February 2019 ([USGS 3DEP](https://registry.opendata.aws/usgs-lidar/), `FL_Peninsular_FDEM_Brevard_2018`, 14 points per square meter, public domain, read on 2026-12-26). The launcher was not at the pad that day. The NAIP photographs lean and are up to about 3 m off, so they only place what is newer than the lidar.

| Structure | Dimensions | Source | Estimated |
| --- | --- | --- | --- |
| Three lightning towers | Tops at 181.0 m (all three), about 179 m above their own ground; steel up to 151 m, three legs 25 to 27 m apart at the ground; platforms at 37, 77, 117, 143 and 151 m | Lidar. NASA: [594 feet](https://www3.nasa.gov/centers/kennedy/pdf/226684main_LPS-08.pdf) (181.1 m), which agrees if it counts from sea level; steel and fiberglass | Pattern and thickness of the bars, the platform at 37 m |
| Wires | A catenary system between the masts and nine conductors to the ground | [NTRS 20120004207](https://ntrs.nasa.gov/api/citations/20120004207/downloads/20120004207.pdf) | Sag of 8 m, width of 25 mm, places on the ground |
| Water tower | Top at 85.1 m; tank 12.6 m across; five legs | Lidar | Width of the central pipe, form of the tank's underside (photographs) |
| Liquid oxygen sphere | 21.0 m across, center at 13.2 m | Lidar, sphere fitted | Number of legs |
| Old liquid hydrogen sphere | 21.4 m across, center at 13.3 m | Lidar; NASA: [21.4 m](https://ntrs.nasa.gov/citations/20220004276) | Number of legs |
| New liquid hydrogen sphere | 25.3 m across, 28.0 m high, 15 legs | [NASA and DOE, 2021](https://www.energy.gov/sites/default/files/2021-10/new-lh2-sphere.pdf); place from the photograph of 2025 | Place within 2 m, height of the center |
| Flame trench | 17.5 m wide, floor at 2.9 m, pad at 15.6 m | Lidar; NASA: [58 feet wide, 42 feet high](https://www.nasa.gov/reference/launch-complex-39b/) | |
| Flame deflector | Crest at 15.6 m, 12 m south of the origin, sloping to the north | Lidar | South side, which the lidar does not see well |
| Bridge of pipes, open steel beside the trench, pedestals | Outlines and tops | Lidar | Everything inside: floors, bars, pipes |
| 34 buildings and tanks | Outline and roof as a box | Lidar | |
| Two large water pipes | Center lines | Lidar | Diameter 2.2 m, supports not drawn |

Colors are estimated from photographs. The structures are those of 2019 to 2025 at every date.

## The mobile launcher

NASA's model "Mobile Launcher (assembled)" ([NASA-3D-Resources](https://github.com/nasa/NASA-3D-Resources), free and without copyright).

- **Scale.** The file has no unit. Its floors are 12.2 units apart and its tower is 24.4 wide; the [fact sheet](https://www.nasa.gov/wp-content/uploads/2021/04/final_-_mobile_launcher_1_fact_sheet.pdf) gives 20 and 40 feet, so one unit is 0.5 m. The rest then agrees: height 123 m (about 400 feet), deck at 14.7 m (47 feet), base 49.5 by 42 m (165 by 135 feet).
- **Place.** The tower is north of the rocket and the crew access arm on its east side, as in NASA's aerial photographs of 28 June 2019 and the NAIP photograph of 30 November 2019. The axis of the rocket is 1.7 m west and 6.8 m south of the origin, within about 0.5 m. South: from the pedestals in the lidar and the outline in that photograph. West: in NASA's photograph [KSC-20220318-PH-KLS03_0091](https://images.nasa.gov/details/KSC-20220318-PH-KLS03_0091), taken from the middle of the flame trench, the axis is over the middle of the trench (1.6 m west in the lidar). The pedestals alone gave 2.4 m, used until issue #243.
- **Color.** The file's picture has five plain dark colors. They are replaced by a dark gray base and light gray steel, by eye from the photographs of 2019.
- **Left out.** The railings, and everything that NASA's model leaves out: pipes, cables, flags and signs. The umbilicals, which it also leaves out, are drawn apart (see "Umbilicals").

### Dates

From arrival to first motion away. Where NASA gives only the day, noon at the pad is used. The sources of each visit are in `LAUNCHER_VISITS`.

| At the pad | For |
| --- | --- |
| 2018-08-31 to 2018-09-07 | First tests |
| 2019-06-27 to 2019-08-30, 2019-09-10 to 2019-12-19 | Tests; away for Hurricane Dorian |
| 2020-10-20 to 2020-10-30 (day of arrival at the Vehicle Assembly Building) | Tests for Artemis I |
| 2022-03-18 08:15 to 2022-04-25 23:54 UTC, 2022-06-06 to 2022-07-02 08:12, 2022-08-17 11:30 to 2022-09-27 03:21, 2022-11-04 12:30 to 2022-12-08 11:40 | Artemis I, launched on 2022-11-16 |
| 2023-08-17 to 2024-10-03 04:09 | Tests for Artemis II |
| 2026-01-17 23:42 to 2026-02-25 14:38, 2026-03-20 15:21 to 2026-04-16 12:11 | Artemis II, launched on 2026-04-01 |

The list also says which visits had a rocket: those for Artemis I and Artemis II, until the liftoffs below. At other dates the pad is empty. NASA plans to take the Artemis III short stack to the pad from 28 December 2026: a plan is not shown, and the panel says that later dates are not known. The list must be updated when it happens.

## The rocket

Space Launch System, Block 1, with Orion: a simple shape, with NASA's detail in its pictures. 79,313 triangles instead of 12 million, and 1.43 MB.

**Source.** [NASA-3D-Resources](https://github.com/nasa/NASA-3D-Resources), "3D Models/Space Launch System Block 1/Block 1 (GNC markings scanline).7z.001" and ".002" (free and without copyright), retrieved 2026-12-26. Its 3ds Max scene is complete, with colors and markings; the 14 MB archive beside it is a poorer export, without the tanks, the booster cases and the abort tower. The original is not in the repository.

| File | Bytes | SHA-256 |
| --- | --- | --- |
| `.7z.001` | 41,943,040 | `1bc56a750515f7b6796442f4e5a798b0b4bf0ce84967afce9746aaa5c0d4b8ba` |
| `.7z.002` | 32,450,432 | `b5e5714df0b4b1e8bcb87dffbe25852e4145ab3f7b36dc90e720d6a203ae6b59` |

**To make it again.** In an empty work folder: unpack the archive with 7z; unpack the `.max` file in it, also with 7z, into `streams/`; put its pictures in `textures/`. Then run the four steps in the order that their first lines give: `read_scene.py`, `bake_maps.py` (Blender 5.3; about 4 minutes with a graphics card), `make_maps.py`, `pack-model.mjs`.

**What is shape and what is picture.** The core stage with Orion, and each booster, are bodies turned about their axes, with the profile of the original within 2 cm. What stands out by more than about 10 cm keeps its own shape, at most 1 cm off (2 cm at the engines): feed line, tunnels, struts, attachments, engines, nozzles, abort motors. Rings, seams, bolts, ribs and small boxes are in the pictures. The profile leaves out the intertank's ribs.

| Part | Color and markings | Normals | Roughness, metalness | Occlusion |
| --- | --- | --- | --- | --- |
| Core stage, cone, Orion and its adapters, abort tower | Picture, 1.1 to 2 cm per pixel | Picture, the same | Picture, half as fine | Picture, half as fine |
| Boosters | Picture, 2 cm per pixel | Picture, the same | Picture, half as fine | Picture, half as fine |
| Parts that keep their shape | One color each | From the shape | One value for foam, one for paint, one for metal | None |

There are three sets: color and normals of 2048 × 2048 pixels, and one picture of 1024 × 1024 with occlusion, roughness and metalness in red, green and blue, as glTF has them. They take about 145 MB on the graphics card. The normals lean to the right and up as seen from outside, so the file needs no tangents.

| Size | Model | NASA |
| --- | --- | --- |
| Height, from the nozzles to the tip | 96.5 m, 1.8 % short, not stretched | [322.4 feet](https://www.nasa.gov/wp-content/uploads/2022/03/sls-reference-guide-2022-v2-508-0.pdf) (98.3 m) |
| Booster: height | 53.4 m | 177 feet (54.1 m) |

**On the launcher.** The boosters' skirts stand on the launcher's posts, 16.5 m above the pad. The boosters are east and west, the tower north. The crew access arm then reaches the crew module's level by itself.

**Crew access arm.** NASA's countdown swings it away [8 minutes before the liftoff](https://www.nasa.gov/general/nasa-releases-artemis-ii-moon-mission-launch-countdown/). On 1 April 2026 the count was held at T−10 minutes; NASA's [log of the day](https://www.nasa.gov/blogs/missions/2026/04/01/live-artemis-ii-launch-day-updates) reports no hold after it went on, so the arm leaves Orion at 22:27:12 UTC, reckoned from the liftoff at 22:35:12. It turns eastward about its hinge at the tower's southeast corner and comes to lie along the tower's east side, the white room past the north corner, as in the photograph of its test [KSC-20180821-PH_CSH01_0005](https://images.nasa.gov/details/KSC-20180821-PH_CSH01_0005); in the photograph of the engines' start [NHQ202604010213](https://images.nasa.gov/details/NHQ202604010213), from the west, it is behind the tower. NASA's [film of a retraction](https://images.nasa.gov/details/KSC-20220110-MH-GEB01-0001-ML_White_Room_Retract_Test-3294802) is a time lapse: the 60 s that the swing takes here are estimated. The arm stays there until the launcher leaves. At all other dates, Artemis I's launch included, it is drawn against the rocket.

**Umbilicals.** NASA's launcher model has none, so `src/umbilicals.mjs` draws them from numbers: 3,748 triangles in six parts, nothing to download. [NASA's fact sheet](https://www.nasa.gov/sites/default/files/atoms/files/fs-2018-02-250-ksc-ml_umbilical_fact_sheet.pdf) names them, their levels on the tower and what each does at the launch; NASA's [film of their release test](https://images.nasa.gov/details/KSC-20210819-MH-FMX01-0001-Umbilical_Retract_and_Release_Test-3285584) of 2021 shows the ways they go and gives the times, within about half a second.

| Arm | Level in the fact sheet | Drawn at, over the pad | At the liftoff | Time |
| --- | --- | --- | --- | --- |
| Orion service module | 280 ft | 92 m | Tilts up against the tower | 3 s |
| Upper stage | About 240 ft | 88 m | Swings west | 3.2 s |
| Core forward skirt | 180 ft | 78 m | Swings west | 3 s |
| Stabilizer | 200 ft | 75 m | Drops | 2 s |
| Core intertank | 140 ft | 60 m | Swings west | 3.8 s |
| Tail service masts, two | Deck | 22 m | Their frames draw back into the hoods, which are in NASA's model | 1.3 s |

The heights are those of the parts of the rocket's model that the arms join; the levels, counted from the deck (14.7 m), are floors of the tower and differ from them by up to 8 m. Shapes, hinges, colors and the places of the plates are estimated from the film and from photographs ([KSC-20190222-PH_FWM01_0067](https://images.nasa.gov/details/KSC-20190222-PH_FWM01_0067), [KSC-20180316-PH_JBS01_0133](https://images.nasa.gov/details/KSC-20180316-PH_JBS01_0133)). They are at the rocket while one stands on the launcher, for both flights, and at the tower otherwise. The four small umbilicals at the boosters' skirts are not drawn. `scripts/verify-ground.mjs` checks that no arm touches the climbing rocket or the tower.

**Markings.** Those of NASA's model, of a design before the flights: flags, round NASA emblems and black and white targets. The same rocket is shown for both flights, and it is **exactly neither**:

| | Artemis I | Artemis II | Model |
| --- | --- | --- | --- |
| Red NASA name on the boosters | Faces away from the core, east and west | Turned toward the south | None |
| "America 250" on the boosters | No | Yes | None |
| Foam at the top of the core and below the intertank | Nearly white | Yellow | Yellow |
| Round emblems on the cone | Yes | Gray discs | None |
| [Strakes](https://ntrs.nasa.gov/citations/20260004348) beside the forward supports | No | Yes | One, only in the onboard camera's view |
| Photographs | [KSC-20220318-PH-KLS03_0079](https://images.nasa.gov/details/KSC-20220318-PH-KLS03_0079), [KSC-20220421-PH-JBS01_0035](https://images.nasa.gov/details/KSC-20220421-PH-JBS01_0035) | [KSC-20260225-PH-CSH01-0039](https://images.nasa.gov/details/KSC-20260225-PH-CSH01-0039), [KSC-20260210-PH-JBS01-0115](https://images.nasa.gov/details/KSC-20260210-PH-JBS01-0115) | |

**Color.** White paint is assumed to reflect 0.78. The orange of the core (0.34, 0.10, 0.04 in red, green and blue), the yellow of the cone and that of the lighter foam are their ratios to it in the daylight photograph of 25 February 2026 listed above, which NASA may have processed: an estimate. Other parts keep the model's colors, scaled to the same white.

**Corrected from photographs.** NASA's model has deep yellow ribs between the tanks. In the daylight photograph KSC-20260210-PH-JBS01-0115 the intertank is nearly smooth and orange, 0.90, 0.85 and 0.90 of the tanks' red, green and blue, with a yellow band under it and one over it. So it is drawn; the bands' heights (43.1 to 44.5 m and 50.9 to 52.2 m above the model's zero) are read from the photographs, within about 0.5 m, and the ribs keep an eighth of their relief (estimated). The fine level lines of the sprayed foam are seen in the same photograph; their depth is estimated and their places are random.

**Shine.** The Sun's highlight (GGX) and the reflection of the sky and the ground are added to the pad's light for the rocket only. Paint reflects 0.04 straight on, the usual value for a refractive index of 1.5; bare metal has the reflectance of iron (0.56, 0.57, 0.58). The roughness values are estimated from how the photographs look, not measured: foam 0.95, booster paint 0.5, dark and colored parts 0.7, Orion and its adapters 0.4, metal 0.45. Foam has almost no mirror reflection (estimated). Metal is only the nozzles and some fittings: in the photographs Orion and its adapters are white, so they are paint. Windows are not in the model. Occlusion dims only the light of the sky, the ground and the night, never the Sun. Where a pixel holds many bumps the surface becomes rougher, so that highlights do not flicker far away.

**Liftoffs.** Artemis I: [2022-11-16, 1:47 a.m. EST](https://www.nasa.gov/blogs/missions/2022/11/16/artemis-i-liftoff/), 06:47 UTC. Artemis II: [2026-04-01, 6:35 p.m. EDT](https://www.nasa.gov/news-release/liftoff-nasa-launches-astronauts-on-historic-artemis-moon-mission/), 22:35 UTC. NASA gives the minute. Artemis I uses its first second, and Artemis II uses the AROW archive's 22:35:12 UTC launch epoch. After liftoff the launcher stands alone, without the damage and soot of the launch.

**Against the photographs** the real rocket also has seams and patches in the foam and vertical bands on the cone.

## Light

The structures use the formulas of the ground: sunlight through the air, eclipses, moonlight, the glow of the night sky, the air between them and the camera, and one exposure. Skylight is half of what the air takes from the beam, as on the ground, from the part of the sky that a surface faces; a direct sum over the model's own sky agrees within 0.02 of full sunlight. The ground below reflects a quarter of its light (estimated). The pad's floodlights are not known and not drawn: at night the structures have moonlight, the glow of the sky, and the city lights of the globe's map, sent back by the ground below them. The map's 460 m pixels do not show single lamps, so the ground glows evenly.

Shadows come from the Sun's real direction: one picture of 4096 × 4096, 0.24 m per pixel, drawn again only when the Sun has moved by 0.05° or the launcher or its rocket comes or goes. The ground and the structures both read it. Its edges are about 0.5 m wide everywhere; real ones grow with the distance, to about 1.5 m under the masts.

The fixed structures are made from the numbers when the camera comes within 1,600 km, and the files of the launcher (0.16 MB) and of the rocket (1.43 MB) are loaded then, one after the other. The browser decodes the rocket's pictures outside the page's main thread, one after the other, and they are sent to the graphics card in strips of 256 rows, one per frame; then its shaders are prepared, one per frame, and its shadow is drawn once unseen. If the rocket's file is missing, the launcher stands alone and the panel says so without naming the rocket. Nothing is drawn above 60 km. The programs, the shadow's memory and the shapes are sent to the graphics card one per frame, while the pad is still too small to be seen.

## Known defects

- With the pad empty, a few white pixels show in the flame trench on some nights (seen on 27 April 2026, 04:00 UTC, not on 16 May, 05:00). The cause is not known.
- The slender mast northeast of the pad still has its flat picture and printed shadow beside it.
- The walls of the flame trench lean, as wide as the ground's cells, and the wires are hardly visible.

## Artemis II flight replay

Open [Go to Artemis II launch](../app/solarsystem.html?date=2026-04-01T22:34:50Z&body=LC-39B&launch=1) to position the camera at LC-39B shortly before liftoff. This shortcut prepares the launch view at its starting time before letting the clock advance at one second per second. In the terminal, `goto Artemis II Launch` goes to the same moment with the flight of `goto LC-39B`. The date moves during the first part of the flight, in whole days and without whole years, so that the Earth keeps its lit side toward the Sun (`src/date-sweep.mjs`). The clock then waits until the camera has arrived. The same flight mesh stands on the launcher before and during the first frame of ascent. With the clock running, it leaves the pad automatically at 22:35:12 UTC on April 1, 2026. Visit the pad at the same simulation time from any other entry point to see the same event. The view pans to follow the rocket from the same ground position. Drag or scroll to take control of the camera. The rocket uses Earth-centered position and velocity snapshots from [NASA AROW, archived at revision 42188c0](https://github.com/2s0ckz/Artemis-II-Trajectory-Archive/tree/42188c043ea5a53c24438d35f1ea81b9b7ecb1a7/arow_launch). The archive gives the launch second and identifies the position and velocity channels as Earth-centered J2000 in feet and feet per second. NASA's [launch report](https://www.nasa.gov/news-release/liftoff-nasa-launches-astronauts-on-historic-artemis-moon-mission/) confirms the minute.

Cubic Hermite interpolation moves the rocket between the archived state vectors. The first airborne snapshot is at 22:35:33.050 UTC. Before that, the stack rises vertically through NASA’s nominal tower-clear milestone at T+9 s and 598 ft, then goes to the first AROW sample. `src/ascent-path.mjs` turns the samples into meters east, north and up of AROW's last position on the pad, about the Earth's pole of 2026 and square to the flattened Earth: the first sample is then 21 m east and 12 m north of the pad. The path is drawn from the model's pad, with nothing shifted or faded: the Earth has its true shape and rotation ([lighting.md](lighting.md#the-earths-shape)), so the samples stay within 50 m of it (`scripts/verify-earth-shape.mjs`). `scripts/verify-ascent.mjs` checks that the nose and the way it flies stay within 7° up to separation. The nose stays vertical through clearance and eases toward the first sampled attitude. From the first airborne snapshot onward, orientation uses spherical interpolation of archived NASA AROW quaternions (body +X forward, scalar first, body-to-J2000). The body axes were checked against the prelaunch vertical and the first airborne velocity vector. The model shows the core and upper stack through the nominal core separation time at T+8:15 in [NASA's preflight timeline](https://www.nasa.gov/wp-content/uploads/2026/01/artemis-ii-press-kit.pdf#page=13). The two solid boosters are separate meshes during the jettison sequence. [NASA’s post-flight report](https://ntrs.nasa.gov/citations/20260004347) gives actual booster separation at T+2:07 (the replay uses T+2:07.5, from the film's clock) and main engine cutoff at T+8:01 with core separation seconds later. The current model uses the nominal core-stage end time.

The event heights in the preflight figure are planning values. The replay imposes its nominal T+9 s and 182.27 m tower-clear anchor. As checks on the displayed track, at nominal max Q (T+71 s) the model shows the middle of the rocket at about 13.7 km, while the press-kit figure lists 42,091 ft (12.83 km). At booster separation the model shows about 47.5 km, while the preflight figure lists 155,958 ft (47.54 km) at T+129 s. These comparisons use both different data products and potentially different altitude datums. No event is snapped to the press-kit height after tower clearance.

The [early Earth orbit](../app/solarsystem.html?mode=scientific&date=2026-04-01T22:44:34Z&body=Earth&trajectory=/data/trajectories/artemis-ii-early-orbit.csv) uses AROW samples between 22:44:33.007 and 23:13:54.871 UTC, ending at the first long archive gap. The [Orion trajectory](../app/solarsystem.html?mode=scientific&date=2026-04-02T01:58:22Z&body=Earth&trajectory=/data/trajectories/artemis-ii-orion.csv) uses NASA/JSC's reconstructed Best Estimated Trajectory revision F and gapfill from the [NASA PDS archive](https://naif.jpl.nasa.gov/pub/naif/pds/pds4/artemis2/artemis2_spice/spice_kernels/spk/). It starts at about 01:58:21 UTC on April 2 and ends at 23:53:25 UTC on April 10. Both paths use the file's Earth-centered ECLIPJ2000 sample geometry, drawn relative to Earth's position at the simulation time. The marker and closest-approach calculations retain the normal conversion into the Solar System model frame. The three views cover distinct time windows.

To regenerate the AROW files, download the pinned raw snapshots for the relevant interval, then run `python apps/solarsystem/scripts/export-arow-ascent.py <snapshot-directory> <output.csv>` using SpiceyPy 8.4.0. Add `--early-orbit` for the orbit segment or `--attitude <output.json>` to export the matched ascent quaternions (NASA AROW channels 2012–2015) in Three.js scene and model axes. The script uses six NASA channels with status Good and matching timestamps, the exact feet-to-km conversion, and SPICE's J2000-to-ECLIPJ2000 frame transform. The Orion exporter takes the named `art002_rec_260402_260410_jsc_bet_revf.bsp` and `art002_rec_260402_260410_jsc_bet_revf_gapfill.bsp` from the PDS directory, followed by an output filename. It samples at up to 300 s, using smaller steps when three within-step position checks of the Hermite approximation differ from the kernel by over 50 m.

### Flight cameras

In the Solar System terminal, `camera` lists the views. Use `camera onboard` during the Artemis II launch window to mount the rendering camera on the SLS mesh and look aft. The camera sits on the core beside a booster, with the sky at the left; its place, lens (32°) and aim are fitted to NASA's onboard film (see "Booster separation" below), and its near surroundings have pictures of their own ("Close to the onboard camera"). The same feed was shown [by bTV](https://btvnovinite.bg/predavania/btv-svetat/balgarska-sleda-v-kosmosa-kameri-na-nash-inzhener-zasneha-kljuchovi-momenti-ot-artemis-2.html). The camera uses the replayed vehicle transform. The same simulated rocket, launcher, terrain and lighting appear in its view. Use `camera boosters` to see both boosters from across the separation plane, then follow them through their estimated ocean descent. Use `camera drone` for the drone camera (below). Use `camera pad` to return to LC-39B or `camera free` to resume the external camera without pad tracking. Camera changes leave the simulation clock in place.

The visible nozzle plume uses the simulation clock. The four core plumes begin at the [NASA press kit](https://www.nasa.gov/wp-content/uploads/2026/01/artemis-ii-press-kit.pdf#page=12) nominal RS-25 startup time, T−6.36 s (22:35:05.640 UTC in this replay). They grow toward full intensity by T−1 s, following the approximate timing in the [Artemis II reference guide](https://www.nasa.gov/wp-content/uploads/2026/01/a2-reference-guide-012825.pdf#page=53). The ramp shape is a visual estimate. The stack stays on the launcher until T+0, when the booster flames appear and ascent begins. The booster flames travel with the departing meshes at T+2:07 and fade out over the next 12 seconds and the four core jets end at T+8:01, using the event times in the [NASA SLS flight report](https://ntrs.nasa.gov/citations/20260004347).

#### Close to the onboard camera

The lens is 5 cm over the core's foam: in the film the core's edge falls away 8.7° beside it, as a cylinder of this size does from that height. The rocket's own pictures, of 1 to 2 cm per pixel, are far too coarse there. `src/onboard-close.js` adds three surfaces with finer ones. They are fetched when `camera onboard` is first used and drawn in no other view; until they arrive, the rocket is seen as before.

| Surface | Detail | From |
| --- | --- | --- |
| Side of the east booster that faces the camera | 2 to 2.5 mm per pixel at the top, coarser with distance as the camera sees it | NASA's model, baked again: bolts, joints, marks. Faint clouds and runs in the paint are estimated |
| Sprayed foam of the core | 0.1 to 1 mm per pixel, one piece of foam repeated at four sizes | Made up after the film: brown foam, and smoother, lighter foam along the strake |
| Strake beside the camera | 0.4 mm per pixel at the near end | Outline, seam and fasteners read off a film frame from before the launch, flattened with the fitted camera; relief and stains estimated |

The strake measures 2.2 m on the film. NASA gives a length of approximately [seven feet five inches](https://www.nasa.gov/directorates/esdmd/common-exploration-systems-development-division/space-launch-system/from-supercomputers-to-wind-tunnels-nasas-road-to-artemis-ii/) (2.26 m), which the model takes. Only this one is drawn, and only in this view.

To make the pictures again, after step 1 of the rocket's model: `blender -b --factory-startup --python bake_close.py -- <work folder>` (about a minute and a half with a graphics card), then `python3 -I make_close.py <work folder> ../../app/textures/launch`, both in `scripts/rocket-model`.

#### Exhaust plumes

Each plume is a volume, marched along the line of sight (`src/launch-plume.js`), and depends only on the simulation clock. Its light is in the model's unit, where 1 is a sunlit white surface ([lighting.md](lighting.md)), and goes through the camera's exposure like everything else (`src/plume-light.mjs`, checked by `scripts/verify-plume.mjs`).

- **Brightness of the boosters.** Alumina particles give most of the light of a solid motor's plume. The model takes them at alumina's melting point, 2,327 K, near the nozzle, with the apparent emissivity of 0.8 that an optically thick plume approaches ([LMSC-HREC TR D697900](https://ntrs.nasa.gov/citations/19800015868), p. 5). Planck's law then gives about 53 times a sunlit white surface: at a daylight exposure the camera shows it white, and only the thinner, cooler edge keeps its orange color.
- **Shape.** The width at sea level follows a full-scale static test, about 90 ft at 285 ft behind the nozzle ([AIAA 95-2590](https://ntrs.nasa.gov/citations/19960016118), p. 3). The luminous length (150 m), the cooling along the plume, the eddies, their speed, the whipping of the jet and the widening in thin air are estimates. The light falls with height, as the measured radiation of the Shuttle's plumes did ([NTRS 19850008666](https://ntrs.nasa.gov/citations/19850008666)); by how much is estimated.
- **Light on the surroundings.** The same formula gives the strength of four lamps along each booster's plume, which light the rocket, the launcher, the pad and the ground. At sea level one whole plume lights a white surface like the Sun does from about 100 m. The part of a plume below the launcher's deck lights nothing. The core stage and the boosters shade the rocket itself, as cylinders; nothing else throws a shadow in this light.
- **Camera.** The glare around the plumes follows the Stiles–Holladay law for the eye, 10 E/θ², of which a lens is taken to spread 0.3 (estimated). The automatic exposure stops down by the plumes' light where the camera is: about two stops for the onboard camera, nearly nothing at the pad's view. During the launch it is always that of daylight on Earth, also when the camera looks up. While a booster burns, light that overexposes one color spills into the others (estimated), so strong orange light turns white as in a photograph.
- **RS-25.** Hydrogen's flame is nearly transparent. Its faint column and the bright spots behind the shocks are display estimates; they light nothing around them.

#### Exhaust cloud

The steam and smoke that leave the flame trench are 380 billows whose place, size and thickness follow from the time since liftoff alone (`src/launch-cloud.mjs`, checked by `scripts/verify-cloud.mjs`), so the replay can run backwards. A larger bank goes north, the way the [flame deflector](https://www.nasa.gov/wp-content/uploads/2026/01/a2-reference-guide-012825.pdf#page=23) sends the exhaust, a smaller one south, and a little rises around the launcher. Steam of the core's engines appears from T−6 s and is a bank about 140 m long when the rocket starts to move; the boosters' cloud follows from T+0 and drives it on, and all of it has thinned out by T+4 min 20 s. In three frames of the launch film, the lightning towers, spheres and water tower give the camera within 2 pixels. They show the boosters' ignition and the rocket about 25 m and 71 m up, which the replay reaches at T+3.1 s and T+5.4 s. On the trench's line the cloud then reaches 196, 360 and 474 m north and 81, 120 and 151 m south of the pad, and is 52, 97 and 131 m high; the check holds the billows within 30 m of that. The brown dust that the first blast sweeps out of the north end is placed by the same frames. The later reach, growth, drift and thickness are estimates: this is no fluid simulation, and the wind of that day is not used.

A worker (`src/cloud-worker.js`) gathers the billows every half second of the simulation into a grid of 56 × 128 × 32 cells that fits the cloud, with the sunlight and sky light that reach each cell, and works out the cloud's shadow on the ground. `src/launch-cloud.js` marches through the grid and carves lumps of several sizes, which swell with the cloud. It is lit by the Sun through the air, the sky, and the boosters' plumes; the part of the plumes inside the trench shines out of its north end (estimated). The shadow falls on the ground and the structures. As a viewing aid the cloud parts within about 260 m of the camera, or the pad's view would show nothing else after about T+15 s.

#### Smoke trail

The boosters' alumina smoke stays where the nozzles passed, along the path of the replay, until T+124 s (`src/smoke-trail.mjs`, checked by `scripts/verify-trail.mjs`). How much light it takes follows from the propellant (two times 499 t in 126 s, 30 % of it alumina), the rocket's speed and the smoke's width. Its width in time and height, the light that a kilogram takes, the wind that bends it and the time in which it thins out (130 s) are estimates; that day's wind is not used. `src/launch-trail.js` draws the stretches between up to 200 places as parts of a cone, beginning along the flame, the farthest first, with the lumps of the exhaust cloud, in the Sun's light at each height, the sky's and the flame's. The core's engines leave none: their exhaust is water vapor. Its shadow on the ground, the sea and the structures is a line of 48 points along the way that shadows fall, worked out with the trail (`trailShade`): place, half width, light taken, height. The shaders read it without any extra picture; the edge widens with the height, for the Sun is a disk, so the shadow of the high, thin part only dims the light. Its lumps are made up and are not those of the smoke. It falls on the ground tiles and the pad, not on the globe beyond them.

#### Drone camera

`camera drone` flies along with the rocket (`src/drone-camera.js`): it starts 260 m away, a little higher than the rocket's middle and south of it, and swings 20° to each side in two and a half minutes. Dragging turns it around the rocket; the wheel, or two fingers, moves it from 35 m to 20 km away. It never goes under the ground. Its place follows from the simulation time and the user's turns alone, so it works with the clock stopped or running backwards. The page's own camera waits where it was and gets the mouse back with `camera free` or `camera pad`.

#### Sound

The launch is heard as it would be at the camera. The sound is real: NASA put microphones around the pad on 1 April 2026 and published each one. Two loops are cut from them (`scripts/launch-sound/make_loops.py`): 20 s of the boosters' roar from [pad camera sites 1](https://images.nasa.gov/details/KSC-20260401-AU-LMM01-0001-Artemis_II_Live_Launch_Coverage_Pad_CS1) and [6](https://images.nasa.gov/details/KSC-20260401-AU-LMM01-0001-Artemis_II_Live_Launch_Coverage_Pad_CS6), and 47 s from [South Beach](https://images.nasa.gov/details/KSC-20260401-AU-LMM01-0001-Artemis_II_Live_Launch_Coverage_South_Beach), kilometers away. Up to 2 km the first plays, from 8 km the second, between them both. Their microphones are mono and set their own level, so level, side and pitch come from `src/launch-sound.mjs`:

- **Delay.** The camera hears what left the rocket when sound had time to arrive: 4.4 s late at 1.5 km. The speed of sound follows the temperature of the US Standard Atmosphere 1976, averaged over both ends and the middle.
- **Loudness.** 136.1 dB at 1.48 km, [measured at Artemis I](https://par.nsf.gov/servlets/purl/10500729), falling with the square of the distance and by 0.0102 dB per km² more. The second term is fitted to the 116.6 dB at 12.1 km and 80.5 dB at 49.5 km of a [later paper](https://par.nsf.gov/servlets/purl/10655172). It is loudest 65° from the exhaust, 3 dB less 20° to each side (first paper); the floor of −12 dB is estimated. The core's engines alone, before the liftoff and after the boosters, have 19 % of the power, by their thrust.
- **Air.** Sound gets weaker with the density of the air at the rocket and at the camera (estimated) and ends between 85 and 100 km: **space is silent**.
- **Pitch.** It falls as the rocket flies away, by the Doppler effect. The beach's recording has some of that in it already, about 0.8 (estimated).
- **Side.** Each ear gets its part and a delay of up to 0.65 ms, by the camera's right side and the place where the rocket was when the sound left it.

A camera that flies with the rocket hears less and less from about T+50 s, when the rocket becomes as fast as its sound: then only what left it earlier catches up. Vibration through the rocket's body, which its crew hears, is not included, nor are wind, echoes, the sonic boom or the ground.

No loudspeaker spans the real range. 145 dB and more play at full scale, and each decibel below it as 0.6 dB; under 45 dB the sound fades out. Browsers allow sound only after a click or a key press, and the files (0.8 MB) are fetched then. The button "Turn sound on" stands in the panel during the launch. With the clock on hold there is silence. `scripts/verify-launch-sound.mjs` checks the numbers.

#### Light on the rocket

Besides the Sun and the flames, the flying rocket gets the light of the sky and of the Earth below, at every height from the pad to orbit. `src/sky-light.mjs` adds up the light from 192 directions: air lit by the Sun, with the model's own scattering tables, and behind it the ground, which reflects a quarter of its light (estimated, clouds included). The result is five colors: from above, from below, from the Sun's side, from the other side and from across. A surface mixes them by the way it faces; paint and metal also mirror them. The Sun's own light on the rocket passes through the air, so at the pad it is as dim and yellow as on the tower. With the Sun 14° high, a white surface turned away from it gets about 0.06 of full sunlight at the pad and 0.05 at 48 km, there from the Earth alone.

The sum takes about 2 ms and is only made again when the height or the Sun's angle has changed by some 2 % or 0.1°; the core and the boosters have their own. The graphics card only mixes the five colors: no extra pass, picture or shadow. `scripts/verify-sky-light.mjs` checks it against the formulas of the pad's structures. Not included: the shadow of the tower and of the rocket's own parts, the ground's shadows and colors, and the clouds' real places.

#### Booster separation

At T+2:07.5 both boosters inherit the stack's position, inertial velocity and attitude. Each then flies its own way: a push of 0.9 s from its separation motors, the thrust left in the main motor, central gravity, and drag and turning torques in air that turns with the Earth. The [Artemis II reference guide](https://www.nasa.gov/wp-content/uploads/2026/01/a2-reference-guide-012825.pdf#page=56) gives eight motors per booster at about 89 kN each for just under a second. The spent mass (100 t), the drag area (75 m²), the inertia and the exponential air are estimates.

The motion is fitted to [NASA's onboard camera film](https://images.nasa.gov/details/KSC-20260401-MH-AJN01-0001-Artemis_II_Launch_ISO_SLS_Launch_Vehicle_Camera_Switched_Feed_720p). The nose and nozzle of both boosters were read off 11 frames a second apart from T+2:08.8 and off frames half a second apart from T+2:19.4 to T+2:27.9; then one set of values for the camera, the core and the boosters was sought that puts them there. It does so within 10 pixels of the film's 1280 (root mean square); lowering the lens by 19 cm afterwards, to 5 cm over the foam, moved the boosters by 0.7 pixel on average and 4.2 at most:

- The motors push each booster outward, aft and mostly toward the sky, and leave it turning nose toward the sky at 4.6° a second. Unstable nose first, it turns faster in the thin air: side-on to the core some 8.5 s after separation, tail first after 13 s.
- The main motors still give 540 kN each, 3% of their peak, along the nose; this fades to nothing in the 12 s of the flame.
- The core flies on at 10.7 m/s², about its four engines' 9.3 MN on 870 t.

Several of these values trade against each other: the film shows the motion, not the forces. Both boosters are given the same motion, mirrored; in the film the turn of one lags a little behind the other's. AROW's snapshots a minute apart hide the drop in thrust, so the replay adds a point at separation, reckoned back from the next snapshot with the core's push (`backFrom` in `src/ascent-path.mjs`). `scripts/verify-ascent.mjs` checks the turn. The later fall is not on the film: there the boosters settle across the wind, nozzle end ahead, by the same estimated air torques. The calculated sea-level crossings drive the impact timing, positions, and illustrative ripples.
