# Textures and meshes

Issue #115. Where every texture and mesh under `app/textures/` and `app/models/` comes from, under
which licence, what kind of image it is, and how its alignment was checked.
`scripts/verify-assets.mjs` (part of `pnpm test`) checks that every file the Solar System model loads
has a row here with a source and a licence, that every file under those folders is listed, that the
downloaded maps still have their recorded SHA-256 and that the maps listed as checked are aligned.

## How a map is placed on a body

The model draws each body as a three.js sphere with an equirectangular map: the left edge of the
image is longitude 180° W, the centre is longitude 0, longitude increases to the right (east) and the
top edge is the north pole. Since issue #116 the sphere is turned by the IAU rotation model
(`data/orientation/iau-rotation.json`), so a map drawn this way shows each feature at its IAU
longitude, provided the map uses the IAU prime meridian and east-positive longitudes.

The USGS maps below are requested from the USGS Astrogeology Planetary Map Server (WMS 1.1.1,
EPSG:4326, `bbox=-180,-90,180,90`). Such a request returns exactly that layout: left edge 180° W,
east to the right, north up, in the server's planetocentric, east-positive coordinates. Areas
without data are black. `scripts/fetch-textures.mjs` downloads them and copies each layer's title
and abstract, which name the mission and the credit, into `test/fixtures/textures/sources.json`.

## Licences

- **USGS Astrogeology map server.** The maps are produced from NASA mission data by USGS, DLR or
  ASU, as each abstract says. The USGS record of the Ceres mosaic lists "Access constraints: None"
  and "Use constraints: Please cite authors"
  (https://astrogeology.usgs.gov/search/map/ceres_dawn_fc_global_mosaic_400m). Each row gives the
  credit from the layer's abstract; keep it with the file.
- **Solar System Scope.** "Distributed under Attribution 4.0 International license: You may use,
  adapt, and share these textures for any purpose, even commercially." The page also says that the
  textures are "based on NASA elevation and imagery data" and that unmapped "gaps" are "filled with
  fictional terrain" (https://www.solarsystemscope.com/textures/, read 2026-12-14). Credit:
  Solar System Scope, CC BY 4.0. Each file marked SSS below has the same SHA-256 as the file of the
  same name at `https://www.solarsystemscope.com/textures/download/<name>` (checked 2026-12-14).
- **NASA Scientific Visualization Studio.** The CGI Moon Kit page (https://svs.gsfc.nasa.gov/4720)
  credits "NASA's Scientific Visualization Studio" (Ernie Wright, Noah Petro) and states no licence;
  it links to NASA's reproduction guidelines.
- **NAIF server (SPICE kernels).** The Phobos and Deimos shapes come from the Mars Express shape
  kernels (DSK) that the ESA SPICE Service distributes, each with a vertex-facet `.OBJ` export, at
  https://naif.jpl.nasa.gov/pub/naif/MEX/kernels/dsk/. NAIF's rules: "SPICE kernels placed on the
  NAIF server may be downloaded and used by anyone"; acknowledging "the teams that provided the data
  used to make SPICE kernels" is encouraged (https://naif.jpl.nasa.gov/naif/rules.html, read
  2026-12-23). The models are built from the kernels, not redistributed copies of them. Credits are in
  the rows below and in each `.glb` file's `asset.copyright`.
- **NASA imagery.** NASA's guidelines say that NASA images "generally are not subject to copyright in
  the United States" and that "NASA should be acknowledged as the source of the material"; material of
  third parties that NASA shows is excluded (https://www.nasa.gov/nasa-brand-center/images-and-media/,
  read 2026-12-23). This applies to a file only once its NASA source is confirmed.
- **Lens flares.** `textures/lensflare/LICENSE.txt`: lensflare0–3 are from ROME "3 Dreams of Black"
  under CC BY-NC-SA 3.0 (non-commercial); hexangle.png is CC0 (hackcraft.de, OpenGameArt).

## Files

"Model" means the Solar System model (`app/solarsystem.html`); "Gallery" names a Gallery page.
"Not recorded" means the source could not be established; the files the model loads are listed
under Open gaps.

| File | Used by | Kind | Source | Licence | Alignment |
| --- | --- | --- | --- | --- | --- |
| `textures/ceres_dawn_fc_usgs.jpg` | Model: Ceres | Measured mosaic, 4096x2048 | USGS WMS layer Ceres_FC_global: Dawn Framing Camera global mosaic, DLR (Roatsch et al.), Feb 2016; credit NASA/JPL-Caltech/UCLA/MPS/DLR/IDA | USGS: no access constraints, cite the authors | WMS georeference. Occator's bright spot is at 120.3° W, 19.8° N in this map; the USGS nomenclature service places Occator at 120.67° W, 19.82° N |
| `textures/moon_lroc_wac_usgs.jpg` | Model: Moon | Measured mosaic, 4096x2048 | USGS WMS layer LROC_WAC: Lunar Reconnaissance Orbiter Wide Angle Camera mosaic by Arizona State University, 2013, edges fixed 2016 | USGS: NASA mission data, cite the authors | WMS georeference. Black near the poles are shadows and gaps in the source images |
| `textures/venus_magellan_usgs.jpg` | Model: Venus (`hide venus atmosphere`) | Measured radar mosaic, colorized, 4096x2048 | USGS WMS layer MAGELLAN_color: Magellan C-3 MIDR SAR mosaic; credit USGS/NASA/JPL Magellan Mission | USGS: NASA mission data, cite the authors | WMS georeference. Radar brightness, not visible colour |
| `textures/io_galileo_voyager_usgs.jpg` | Model: Io | Measured mosaic, 2048x1024 | USGS WMS layer SSI_VGR_color: Galileo SSI and Voyager colour mosaic by USGS | USGS: NASA mission data, cite the authors | WMS georeference |
| `textures/europa_galileo_voyager_usgs.jpg` | Model: Europa | Measured mosaic, 2048x1024 | USGS WMS layer GALILEO_VOYAGER: Galileo SSI and Voyager 1 and 2 mosaic by USGS (ISIS) | USGS: NASA mission data, cite the authors | WMS georeference. Black near the south pole: no data |
| `textures/ganymede_galileo_voyager_usgs.jpg` | Model: Ganymede | Measured mosaic, 4096x2048 | USGS WMS layer GALILEO_VOYAGER: Galileo SSI and Voyager 1 and 2 mosaic by USGS (ISIS) | USGS: NASA mission data, cite the authors | WMS georeference. Black near the south pole: no data |
| `textures/callisto_galileo_voyager_usgs.jpg` | Model: Callisto | Measured mosaic, 2048x1024 | USGS WMS layer GALILEO_VOYAGER: Galileo SSI and Voyager 1 and 2 mosaic by USGS (ISIS) | USGS: NASA mission data, cite the authors | WMS georeference. Black near the south pole: no data |
| `textures/tethys_cassini_usgs.jpg` | Model: Tethys | Measured mosaic, 2048x1024 | USGS WMS layer CASSINI: Cassini global map PIA14931, 2012; credit NASA/JPL/Space Science Institute | USGS: NASA mission data, cite the authors | WMS georeference |
| `textures/pluto_new_horizons_usgs.jpg` | Model: Pluto | Measured mosaic, 2048x1024 | USGS WMS layer NEWHORIZONS_PLUTO_MOSAIC: New Horizons global mosaic, 300 m per pixel, July 2017; credit NASA, JHUAPL, SwRI, LPI | USGS: NASA mission data, cite the authors | WMS georeference. Black south of about 38° S: not seen by New Horizons |
| `textures/8k_mercury.jpg` | Model: Mercury; Gallery: planet sizes | Map based on spacecraft data (SSS), 8192x4096 | SSS `8k_mercury.jpg` | CC BY 4.0 | Checked against USGS MESSENGER: see Alignment results |
| `textures/4k_venus_atmosphere.jpg` | Model: Venus; Gallery: planet sizes | Cloud layer (SSS), 4096x2048 | SSS `4k_venus_atmosphere.jpg` | CC BY 4.0 | Not applicable: clouds move relative to the surface |
| `textures/earth_blue_NASA_2.jpg` | Model: Earth; Gallery: planet sizes | Satellite composite, 5400x2700 | NASA Blue Marble Next Generation with Topography and Bathymetry, December 2004 (`world.topo.bathy.200412.3x5400x2700.jpg`, produced by Reto Stöckli, NASA Earth Observatory; https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/base-topography-bathymetry), with a colour adjustment (re-saved in Adobe Photoshop Express on 2020-05-31, EXIF). Identified by pixels against all twelve 2004 months (`test/fixtures/textures/sources.json`, `nasa`): after a colour fit to December the residual is 1.3 grey levels RMS, against 10.7 for January | NASA imagery (see Licences); credit NASA Earth Observatory | Checked with land and sea points: see Alignment results |
| `textures/earth_normal_2048.jpg` | Model: Earth; Gallery: planet sizes | Normal map (relief), 2048x1024 | Derived from SSS `8k_earth_normal_map.tif` (command in `test/fixtures/textures/sources.json`) | CC BY 4.0 | Same layout as the SSS Earth maps |
| `textures/earth_specular_2048_g.jpg` | Model: Earth (roughness); Gallery: planet sizes | Land and water mask, 2048x1024 | Derived from SSS `8k_earth_specular_map.tif`, inverted and resized (command in `sources.json`) | CC BY 4.0 | Same layout as the SSS Earth maps |
| `textures/8k_earth_clouds.jpg` | Model: Earth cloud layer; Gallery: planet sizes | Cloud layer, display aid (SSS), 8192x4096 | SSS `8k_earth_clouds.jpg` | CC BY 4.0 | Not applicable: one fixed cloud pattern, not the clouds of the date shown |
| `textures/mars.jpg` | Model: Mars; Gallery: planet sizes | Map based on spacecraft data (SSS), 8192x4096 | SSS `8k_mars.jpg` | CC BY 4.0 | Checked against USGS MDIM 2.1 colour: see Alignment results |
| `textures/jupiter.jpg` | Model: Jupiter; Gallery: planet sizes | Cloud bands (SSS), 4096x2048 | SSS `8k_jupiter.jpg` | CC BY 4.0 | Not applicable: no fixed surface; bands and spots drift |
| `textures/8k_saturn.jpg` | Model: Saturn; Gallery: planet sizes | Cloud bands (SSS), 4096x2048 | SSS `8k_saturn.jpg` | CC BY 4.0 | Not applicable: no fixed surface |
| `textures/2k_uranus.jpg` | Model: Uranus; Gallery: planet sizes | Cloud colour (SSS), 2048x1024 | SSS `2k_uranus.jpg` | CC BY 4.0 | Not applicable: no fixed surface |
| `textures/2k_neptune.jpg` | Model: Neptune; Gallery: planet sizes | Cloud bands (SSS), 2048x1024 | SSS `2k_neptune.jpg` | CC BY 4.0 | Not applicable: no fixed surface |
| `textures/ldem_16_uint.jpg` | Model: Moon (bump map); Gallery: texture view | Elevation (LOLA), 8-bit copy, 5760x2880 | NASA SVS CGI Moon Kit `ldem_16_uint` (5760x2880, centred on longitude 0, per https://svs.gsfc.nasa.gov/4720); identified by name and size | NASA SVS, no licence stated; NASA reproduction guidelines | Checked against USGS LROC WAC: see Alignment results |
| `textures/saturn_rings_black2.png` | Model: Saturn's ring | Ring image on a flat disk, display aid, 1024x1024 | Not recorded. No NASA page offering this image was found: NASA 3D Resources has only a Saturn globe map, which it marks "Fictional" (https://science.nasa.gov/3d-resources/saturn/, read 2026-12-23). NASA's glTF planet models (the same family as the replaced Phobos and Deimos files) are a candidate, not checked | Not recorded | Not applicable |
| `textures/heliographic_negative_bw2.jpg` | Model: Sun (`solar filter on`) | Negative heliographic map, display aid, 3000x1500 | Not recorded. Dark active-region belts on a light disk, like an inverted extreme-ultraviolet Carrington map; re-saved in Adobe Photoshop Express on 2020-05-30 (EXIF). The model's own `solar filter on` reply says "STEREO Heliographic data", and the maintainer recalls a NASA mission page ("MAVE…", 2026-12-23), so the lead is the STEREO (with SDO) heliographic maps of the STEREO Science Center (https://stereo-ssc.nascom.nasa.gov/); NASA's Sun 3D Model (`Sun_1_1391000.glb`, https://science.nasa.gov/learn/heat/resource/sun-3d-model) is another candidate. Neither could be downloaded from the build environment to compare, so the date and rotation are unknown (#179) | Not recorded | Not checked: date and rotation unknown |
| `textures/lensflare/star_flare.png` | Model: Sun glow | Glow sprite, display aid, 2048x2048 grey with alpha | Not recorded (not in `lensflare/LICENSE.txt`; no NASA source found) | Not recorded | Not applicable |
| `textures/lensflare/lensflare3.png` | Model: lens flare | Lens flare sprite, display aid | ROME "3 Dreams of Black" (`lensflare/LICENSE.txt`) | CC BY-NC-SA 3.0 | Not applicable |
| `models/glTF/phobos_dlr_hrsc_usgs.glb` | Model: Phobos | Measured shape with a USGS map, 1° grid (65,341 vertices) | Shape: DSK `PHOBOS_K275_DLR_V02` by K. Willner (DLR) from Mars Express HRSC images (Willner, Shi and Oberst 2014, Planet. Space Sci. 102, 51–59, doi:10.1016/j.pss.2013.12.006), ESA SPICE Service, NAIF server. Map: USGS WMS layer VIKING, Phobos Global Shaded Relief, "Viking-base Phobos shaded relief created by USGS" (drawn relief, not albedo). Built by `scripts/build-moon-models.mjs` | Shape: NAIF rules, free to use, credit DLR. Map: USGS, NASA mission data, cite the authors | IAU_PHOBOS frame, long axis toward Mars. Map against the shape's hillshade: see Alignment results |
| `models/glTF/deimos_thomas_viking_usgs.glb` | Model: Deimos | Measured shape with a USGS map, 2° grid (16,471 vertices) | Shape: DSK `DEIMOS_K005_THO_V02` by P. Thomas (Cornell) from Viking Orbiter images (PDS EAR-A-5-DDR-SHAPE-MODELS-V2.1; 5° grid), ESA SPICE Service, NAIF server. Map: USGS WMS layer VIKING, Deimos Global Mosaic by P. Stooke, controlled to Thomas's shape model, 2001. Built by `scripts/build-moon-models.mjs` | Shape: NAIF rules, free to use, credit P. Thomas. Map: USGS, NASA mission data, cite the authors | IAU_DEIMOS frame. Map against the shape's hillshade: see Alignment results |
| `textures/lensflare/lensflare0.png` | Not loaded (commented out) | Lens flare sprite | ROME "3 Dreams of Black" (`lensflare/LICENSE.txt`) | CC BY-NC-SA 3.0 | Not applicable |
| `textures/lensflare/lensflare1.png` | Not loaded | Lens flare sprite | ROME "3 Dreams of Black" (`lensflare/LICENSE.txt`) | CC BY-NC-SA 3.0 | Not applicable |
| `textures/lensflare/lensflare2.png` | Not loaded | Lens flare sprite | ROME "3 Dreams of Black" (`lensflare/LICENSE.txt`) | CC BY-NC-SA 3.0 | Not applicable |
| `textures/lensflare/lensflare0_alpha.png` | Not loaded | Lens flare sprite | Not recorded (not in `lensflare/LICENSE.txt`) | Not recorded | Not applicable |
| `textures/lensflare/hexangle.png` | Not loaded | Lens flare sprite | hackcraft.de, OpenGameArt (`lensflare/LICENSE.txt`) | CC0 | Not applicable |
| `textures/moon.jpg` | Gallery: texture view, planet sizes | Colour Moon map, 4096x2048 | Not recorded. Replaced in the model by `moon_lroc_wac_usgs.jpg` | Not recorded | Matches USGS LROC WAC at 0° shift (r = 0.89) |
| `textures/moon_normal.jpg` | Gallery: texture view, planet sizes | Normal map | Not recorded | Not recorded | Not checked |
| `textures/8k_earth_normal_map.tif` | Not loaded (source of `earth_normal_2048.jpg`) | Normal map (SSS), 8192x4096 | SSS `8k_earth_normal_map.tif` | CC BY 4.0 | Not applicable |
| `textures/8k_earth_specular_map.tif` | Not loaded (source of `earth_specular_2048_g.jpg`) | Water mask (SSS), 8192x4096 | SSS `8k_earth_specular_map.tif` | CC BY 4.0 | Not applicable |
| `textures/8k_mars.jpg` | Not loaded (same file as `mars.jpg`) | Map (SSS), 8192x4096 | SSS `8k_mars.jpg` | CC BY 4.0 | As `mars.jpg` |
| `textures/sun.jpg` | Not loaded | Sun surface, artistic (SSS), 4096x2048 | SSS `8k_sun.jpg` | CC BY 4.0 | Not applicable |
| `textures/lroc_color_poles_4k.jpg` | Not loaded | Colour Moon map, 4096x2048 | Not recorded. The name and size match the 2019 colour map of the NASA SVS CGI Moon Kit (https://svs.gsfc.nasa.gov/4720), not verified | Not recorded | Not checked |
| `textures/earth.jpg` | Not loaded | Earth map, 1800x900 | Not recorded | Not recorded | Not checked |
| `textures/earth2.jpg` | Not loaded | Earth map, 8192x4096 | Not recorded | Not recorded | Not checked |
| `textures/earth_blue_NASA.jpg` | Not loaded | Earth map, 5400x2700 | NASA Blue Marble Next Generation with Topography and Bathymetry, December 2004: same SHA-256 as `world.topo.bathy.200412.3x5400x2700.jpg` (checked 2026-12-23) | NASA imagery (see Licences); credit NASA Earth Observatory | As `earth_blue_NASA_2.jpg` |
| `textures/io.jpg` | Not loaded | Io map, 2880x1440 | Not recorded | Not recorded | Not checked |
| `textures/Io-bump.png` | Not loaded | Io relief, 1000x500 | Not recorded | Not recorded | Not checked |
| `textures/ceres_normal.png` | Not loaded | Ceres normal map, 2048x1024 | Not recorded | Not recorded | Not checked |
| `textures/mars2.jpg` | Not loaded | Mars image, 1332x850 | Not recorded | Not recorded | Not applicable: not a global map |
| `textures/mars3.jpg` | Not loaded | Mars map, 4096x2048 | Not recorded | Not recorded | Not checked |
| `models/glTF/Osiris_Rex.glb` | Gallery: glTF viewer | Spacecraft model | Not recorded | Not recorded | Not applicable |
| `models/glTF/ISS_stationary.glb` | Not loaded | Spacecraft model | Not recorded | Not recorded | Not applicable |
| `models/glTF/Itokawa.glb` | Not loaded | Shape model with texture | Not recorded | Not recorded | Not checked |
| `models/glTF/Vesta_1_100.glb` | Not loaded | Shape model with texture | Not recorded | Not recorded | Not checked |
| `models/stl/Bennu/Asteroid_101955_Bennu.stl` | Gallery: Bennu | Shape model | NASA 3D Resources (`models/stl/Bennu/README.md`) | "free and without copyright" (repository README) | Not applicable |
| `models/stl/Itokawa/itokawa.STL` | Not loaded | Shape model | Not recorded | Not recorded | Not checked |
| `models/stl/OsirisRex/OsirisRex-2013-comp.stl` | Not loaded | Spacecraft model | Not recorded | Not recorded | Not applicable |
| `models/textures/Bennu_Global_Mosaic.jpg` | Not loaded | Bennu map | Not recorded | Not recorded | Not checked |
| `models/textures/spaceBack.hdr` | Gallery: glTF viewer | Background environment | Not recorded | Not recorded | Not applicable |
| `models/textures/machine_shop_02_1k.hdr` | Not loaded | Environment lighting | Not recorded | Not recorded | Not applicable |

## Alignment results

`scripts/verify-assets.mjs` compares 360x180 grey previews (one pixel per degree, latitudes within
60° of the equator, weighted by the cosine of latitude; reference pixels without data are skipped).
For each longitude shift from −180° to +179° it computes the correlation; the map passes when the
best shift is within 2° of zero, the correlation is at least 0.4 and the map matches at least 0.05
better than when mirrored east-west or turned upside down. The previews and the USGS requests are
in `test/fixtures/textures/`. Results of the current files:

| Map | USGS reference layer | Best shift | r at best shift | r mirrored (best shift) | r upside down |
| --- | --- | --- | --- | --- | --- |
| `textures/8k_mercury.jpg` | MESSENGER | 0° | 0.797 | 0.295 | −0.105 |
| `textures/mars.jpg` | MDIM21_color | 0° | 0.816 | 0.323 | 0.325 |
| `textures/ldem_16_uint.jpg` (Moon relief) | LROC_WAC | −1° | 0.511 | 0.416 | 0.162 |

The Moon relief is compared with albedo, because the server offers no elevation layer; the two agree
because the dark maria lie low. Its margin over the mirrored map is the smallest of the three.

Earth's day map has no USGS reference; it passes when six desert points are all brighter than six
open-ocean points, a test that fails when the map is mirrored, shifted by 180° or turned upside down.

**Phobos and Deimos (issue #179).** `scripts/build-moon-models.mjs` samples each published shape on
a latitude-longitude grid by casting rays from the centre (both moons are star-shaped), lays the USGS
map on it by planetocentric latitude and east longitude, and writes the model in the frame the model
turns with the IAU rotation (glTF +y north pole, +x prime meridian, so IAU (x, y, z) is glTF
(x, z, −y)). It then compares a hillshade of the sampled shape (sun 45° up, the azimuth that matches
best) with the USGS map, as above. `test/fixtures/models/sources.json` records the downloads, their
SHA-256 and these results:

| Model | Shape | Map | Best shift | r at best shift | r mirrored |
| --- | --- | --- | --- | --- | --- |
| Phobos | PHOBOS_K275_DLR_V02 | VIKING shaded relief | −1° | 0.303 | 0.125 |
| Deimos | DEIMOS_K005_THO_V02 | VIKING mosaic (Stooke) | −1° | 0.319 | 0.284 |

The Deimos mosaic shows little relief, so its margin over the mirrored map is small; Stooke drew it on
Thomas's shape model, the same model as here. The models replaced (`Phobos_1_1000.glb`,
`Deimos_1_1000.glb`) follow the file names of NASA's glTF models (`<Body>_1_<scale>.glb`, as NASA's
Sun 3D Model `Sun_1_1391000.glb`); Phobos's is NASA/JPL's "Phobos 3D Model" (NASA Solar System
Exploration resource 2358, now https://science.nasa.gov/resource/phobos-3d-model), which could not be
opened to compare. They were made for display, not in the IAU body frame: fitted to these shapes,
Phobos matched best when turned 90° about its pole (RMS distance 0.67 km against 1.26 km as loaded),
so its long axis did not point at Mars, and Deimos matched best with its pole laid in the equator
(0.35 km against 0.88 km). The new models are within 0.09 km (Phobos) and 0.05 km (Deimos) RMS of
the published shapes.

**Maps replaced by issue #115.** Measured the same way against the same USGS layers on 2026-12-14:
the earlier Europa, Ganymede and Callisto maps matched best when shifted by 180° (r = 0.67, 0.82 and
0.73, against 0.04, 0.01 and −0.18 as drawn), so the model showed those moons with every feature on
the wrong side. The earlier Io (r = 0.84), Tethys (0.45) and Moon (0.89) maps were aligned. The
earlier Pluto map matched no better at 0° than mirrored (0.40 and 0.48), and the fictional Ceres map
matched the Dawn mosaic at no shift (r ≤ 0.03), as expected of invented terrain.

## Open gaps

The model loads these files without a recorded source or licence. Issue #179 tracks finding the
source of each or replacing it.

- `textures/saturn_rings_black2.png` (#179)
- `textures/heliographic_negative_bw2.jpg` (#179)
- `textures/lensflare/star_flare.png` (#179)
