# Launch Complex 39B: the structures

The structures on the ground of [ground-tiles.md](ground-tiles.md) (issue #241): the fixed ones of the pad, and mobile launcher 1 at the dates when it was there. No rocket and no crawler-transporter yet.

| Part | File |
| --- | --- |
| Places, sizes, shapes and dates (plain numbers) | [src/launch-pad.mjs](../src/launch-pad.mjs) |
| Drawing, light, shadow and loading | [src/pad-layer.js](../src/pad-layer.js) |
| NASA's model of the launcher, converted | `app/models/glTF/mobile_launcher_nasa.glb`, by [scripts/build-launcher-model.mjs](../scripts/build-launcher-model.mjs) |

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
- **Place.** The tower is north of the rocket and the crew access arm on its east side, as in NASA's aerial photographs of 28 June 2019 and the NAIP photograph of 30 November 2019. The axis of the rocket is 2.5 m west and 6.8 m south of the origin, from the pedestals in the lidar and the outline in that photograph, within about 1 m.
- **Color.** The file's picture has five plain dark colors. They are replaced by a dark gray base and light gray steel, by eye from the photographs of 2019.
- **Left out.** The railings, and everything that NASA's model leaves out: pipes, cables, most of the umbilicals, flags and signs.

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

At other dates the pad is empty. NASA plans to take the Artemis III short stack to the pad from 28 December 2026: a plan is not shown, and the panel says that later dates are not known. The list must be updated when it happens.

## Light

The structures use the formulas of the ground: sunlight through the air, eclipses, moonlight, the glow of the night sky, the air between them and the camera, and one exposure. Skylight is half of what the air takes from the beam, as on the ground, from the part of the sky that a surface faces; a direct sum over the model's own sky agrees within 0.02 of full sunlight. The ground below reflects a quarter of its light (estimated). The pad's floodlights are not known and not drawn: at night the structures have moonlight, the glow of the sky, and the city lights of the globe's map, sent back by the ground below them. The map's 460 m pixels do not show single lamps, so the ground glows evenly.

Shadows come from the Sun's real direction: one picture of 4096 × 4096, 0.24 m per pixel, drawn again only when the Sun has moved by 0.05° or the launcher comes or goes. The ground and the structures both read it. Its edges are about 0.5 m wide everywhere; real ones grow with the distance, to about 1.5 m under the masts.

The fixed structures are made from the numbers when the camera comes within 1,600 km, and the launcher's file (0.16 MB) is loaded then. Nothing is drawn above 60 km. The programs, the shadow's memory and the shapes are sent to the graphics card one per frame, while the pad is still too small to be seen.

## Known defects

- With the pad empty, a few white pixels show in the flame trench on some nights (seen on 27 April 2026, 04:00 UTC, not on 16 May, 05:00). The cause is not known.
- The slender mast northeast of the pad still has its flat picture and printed shadow beside it.
- The walls of the flame trench lean, as wide as the ground's cells, and the wires are hardly visible.
