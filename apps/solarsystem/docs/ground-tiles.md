# Ground tiles: from space to Launch Complex 39B

A prototype (issue #241) of a smooth descent from space to Launch Complex 39B, Kennedy Space Center. In the terminal, `goto LC-39B` flies there from wherever the camera is, in about a minute, and `jump to LC-39B` places the camera at the end. This page is about the ground and the flight; the structures on it are in [launch-pad.md](launch-pad.md). Trees and distant buildings are flat, as in the photographs.

## How it works

| Part | File |
| --- | --- |
| Which tiles are drawn, how much detail, the path of the camera (plain numbers, tested in Node) | [src/ground-tiles.mjs](../src/ground-tiles.mjs) |
| Drawing, memory and loading | [src/ground-layer.js](../src/ground-layer.js) |
| Decoding, outside the page's thread | [src/ground-worker.js](../src/ground-worker.js), built to `build/ground-worker.js` |
| The part of the globe that the tiles replace | [src/ground-region.js](../src/ground-region.js) |
| The descent, and a camera that turns with Earth | [src/ground-view.js](../src/ground-view.js) |

**Levels.** A square of 12° around the pad is cut into tiles of 256 × 256 pixels in 14 levels, from 2.6 km to 0.32 m per pixel; each level is twice as sharp as the one before and covers less ground. A tile is replaced by its four finer ones when the camera is near enough for its pixels to look larger than 1.5 screen pixels.

**No jumps.** In the last 30 % of its distance each tile turns gradually into the coarser one, in height (vertex shader) and in color (fragment shader). Beyond it, the coarser one turns into the next in the same way. What is shown thus depends on the distance alone, and tiles of different levels look the same where they meet or are exchanged ([Strugar 2010](https://doi.org/10.1080/2151237X.2009.10129287)). A tile that arrives late appears over half a second, over the coarser one, which stays until then.

**No jitter.** The center of each tile is subtracted from the camera's position in 64-bit JavaScript numbers. The graphics card only adds small differences from that center, with a series for the sine of small angles: its own `sin()` may be wrong by 1e-7, which is 0.6 m on Earth and opened cracks between tiles.

**Bounded work.** All the tiles are drawn in one call. Memory for 128 groups of four tiles is reserved when the camera first comes near (64 where a card has fewer than 512 layers): about 200 MB, or 100 MB. The worker unpacks the files; the page sends the result in pieces of at most 70 kB, for at most 1.2 ms and 600 kB per frame, less when frames are late; a computer that draws only a few frames per second sends more in each. The files for the camera's places 0.6 to 4 seconds ahead on the path are requested early.

**Less detail before late frames.** Every distance above is multiplied by a detail between 0.25 and 1. It falls when frames take more than 21 ms, or when more groups are wanted than are reserved, and comes back slowly. Because it changes the distances, detail goes and comes by the same gradual change.

**The same light.** The tiles use the globe's own material: its shader with the tile's place, height, color and water in place of the globe's. Eclipses, air, moonlight, city lights, sea glint and exposure are therefore the same code. The path through the air is measured from the camera's height, because positions from Earth's center are too coarse in 32 bits.

**Joining the globe.** The globe leaves out its pixels inside the square while the tiles are drawn. At the edge the tiles have the globe's color, and lie on its flat triangles, up to 359 m under the curved surface; both change to the real ones over the next 1.5° to 1.8°. On a larger scale (15 km) the region has the colors of the globe's own map.

**Depth.** The picture's depth buffer reaches from the camera to the farthest stars. three.js writes log2(1 + *w*) for a distance *w* in scene units of 1,276 km, whose steps are never finer than those at 1 unit: 1.7 m with 24 bits, so structures would flicker. The page now writes log2(1 + 10⁶ *w*) instead (`installFineDepth` in [src/camera-exposure.js](../src/camera-exposure.js)). The steps are then about two millionths of the distance everywhere: 1 mm at 400 m. Far away they are 1.6 times as large as before. It is one more multiplication per corner, in the lines that every material already shares, so everything in the scene still agrees about what is in front. The other way, a second pass in meters over the finished picture as for the space station, was not taken: the ground could not hide the structures or receive their shadow without being drawn twice.

**Shadow and shade.** The ground takes the shadow of the structures ([launch-pad.md](launch-pad.md)). In it, and on steep ground turned away from the Sun, the light of the sky remains.

**Clouds.** The cloud layer is a flat shell. It thins out for a camera that comes within 6 km above it, so that it is not cut by a line. There are no clouds seen from below.

## Files

`app/textures/ground-tiles/manifest.json` lists the groups; each `<level>-<x>-<y>.bin` is four tiles: `GRD1`, five lengths (32-bit, little endian), a gzip part and four WebP pictures. The gzip part has, for each tile, the lowest height and the step (32-bit floats, m), then for each tile 35 × 35 heights (16-bit, as differences along the row) and 132 × 132 bytes of water. Pictures have a border of 4 pixels from their neighbors. 417 files, 9.0 MB; one descent downloads about 6 MB.

## Sources

`python3 -I scripts/build-ground-tiles.py <raw folder> <output folder>` downloads the sources (no account; about 0.4 GB kept) and makes the files. The manifest lists every scene used.

| Source | Date | Resolution | Used for | Licence |
| --- | --- | --- | --- | --- |
| [NASA Blue Marble Next Generation](https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/base-topography-bathymetry), topography and bathymetry, tile B1 | December 2004 | 500 m | Color far from the Cape, with the large-scale color of the globe's map | NASA imagery, free to use; credit NASA Earth Observatory |
| Copernicus Sentinel-2 L2A, orbit R097, tiles T17R, from the [Microsoft Planetary Computer](https://planetarycomputer.microsoft.com/dataset/sentinel-2-l2a) | 6 February 2026 | 10 m | Color up to about 100 km from the pad, and the sea near the coast | [Free and open](https://sentinels.copernicus.eu/documents/247904/690755/Sentinel_Data_Legal_Notice); "Contains modified Copernicus Sentinel data 2026" |
| [USDA NAIP](https://planetarycomputer.microsoft.com/dataset/naip) aerial photographs | 30 July 2025, else 15 May 2025 | 0.3 m | Color up to about 7 km from the pad, on land | Public domain (USDA) |
| [USDA NAIP](https://planetarycomputer.microsoft.com/dataset/naip) aerial photographs | 9 January 2023, else 14 January 2022 | 0.3 m and 0.6 m | The ground under the towers' flat pictures and shadows, with colors matched to 2025 around each area | Public domain (USDA) |
| [USGS 3DEP](https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer) bare-ground elevation; at the pad the lidar project FL_Peninsular_FDEM_2018_D19_DRRA | At the pad: November 2018 to January 2020 | 1 m at the pad | Heights (NAVD 88, taken as height above the model's spheroid) | Public domain (USGS) |

The photographs have no calibration. Their values are turned into reflectance with a curve per color, from the medians against the Sentinel-2 image on even ground (rms 0.023 red, 0.017 green, 0.017 blue). Above 0.80 of the photograph's scale there is too little even ground; the curve goes on with its mean slope. The two are of different seasons, summer and winter, so grass and marsh are only approximately right.

**Flat towers.** In the photographs of 2025 the lightning towers, the water tower and the spheres lie on the ground beside their feet, with the shadow of about 11 in the morning. Where the page draws the structure itself, both are taken out: the ground there comes from the photographs of 2023 or 2022, in which they lie elsewhere. What no year shows, under the spheres and in part of the flame trench, is filled smoothly from its edge. The shadows of small things, and the flat pictures of the service structures between the trench and the west side, remain.

**An old survey.** For cells of 5 m (level 12) the elevation service answers with an older survey in which the pad is flat, 4 m above the sea instead of 15.5 m. That level is now the mean of cells of 2.5 m.

## Measuring

`PLAYWRIGHT_MODULE=<playwright> node scripts/measure-descent.mjs <dist>` flies the descent at 1920 × 1080 and prints the time between frames; its header lists the options for a slower processor, no tiles, another graphics driver and pictures. `scripts/verify-ground.mjs`, part of `pnpm test`, checks the files, the joins between tiles, the levels, the path and the bounds without a browser.

Measured on 25 and 26 December 2026 with an RTX 3060, Chrome, 1920 × 1080, 2699 frames per descent, on the prototype without structures:

| Processor | Tiles | Descents | Frames over 25 ms |
| --- | --- | --- | --- |
| Normal | with | 2 | 0 and 0 |
| Normal | without | 2 | 0 and 0 |
| Six times slower | with | 4 | 0, 0.48, 0.19 and 0 % |
| Six times slower | without | 4 | 0, 0, 0.04 and 0 % |

With the structures and the mobile launcher (10 April 2026, one descent each, about 2485 frames): none over 25 ms at normal speed; six times slower, 3 (0.12 %), the longest 67 ms, when the structures are made at a height of 1,600 km.

With NASA's rocket (25 March 2026, three descents of about 2487 frames, files on the same computer): none over 25 ms at normal speed, the longest 16.8 ms. Six times slower, 81 (3.4 %), the longest 67 ms; but other programs used the processor then: minutes later, one descent with the rocket had 318 and one without it, on 1 July 2025, had 287. So this does not say what the rocket costs a slow processor.

A weaker graphics card has not been measured.

## Limits

- One place, one date: the ground does not follow the simulation date, seasons or tides.
- Trees, and buildings outside the pad, are flat pictures with the shadows of the hour of the flight.
- By night the city lights are those of the globe, 460 m per pixel, and their own files load during the descent.
- Browsers without WebGL 2, `OffscreenCanvas` or `DecompressionStream` keep the globe's map.
