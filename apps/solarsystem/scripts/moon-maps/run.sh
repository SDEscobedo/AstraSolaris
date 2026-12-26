#!/bin/sh
# Rebuild the four maps from the sources (about 3.5 GB on disk, some 25 minutes on 4 cores plus downloads).
# Run in an empty folder, outside the repository, that holds scripts/ (these .py files), data/sources.json as sources.json, and
# work/ with data/north.json and data/bruneton.json (= test/fixtures/atmosphere-source.json).
# final/<Moon>.jpg becomes app/textures/<moon>_natural.jpg; then record its SHA-256 in test/fixtures/textures/sources.json, run
# scripts/build-albedos.mjs and scripts/fetch-textures.mjs --alignment io europa ganymede callisto. Method: docs/assets.md.
# Python 3 with numpy scipy pillow rasterio.
set -e; export OMP_NUM_THREADS=4; P="${PYTHON:-python3} -I"; mkdir -p work prev final sheets dl/s_lbl
$P scripts/fetch_sources.py
$P scripts/europa_labels.py dl/pages/galileo_items.json dl/s_lbl/eur
$P scripts/europa_fetch.py; $P scripts/europa_voyager_fetch.py; $P scripts/fetch_raw.py dl/opus
$P scripts/reduce.py io_merge=dl/usgs_io/Io_GalileoSSI-Voyager_Global_Mosaic_ClrMerge_1km.tif=8192 europa_bw=dl/usgs_europa/Europa_Voyager_GalileoSSI_global_mosaic_500m.tif=8192 gan_bw=dl/usgs_ganymede/Ganymede_Voyager_GalileoSSI_global_mosaic_1km.tif=8192 cal_bw=dl/usgs_callisto/Callisto_Voyager_GalileoSSI_global_mosaic_1km.tif=8192
$P scripts/navigate.py
$P scripts/europa_bands.py; $P scripts/raw_bands.py Io Ganymede Callisto
$P scripts/build.py
$P scripts/verify_maps.py
$P scripts/contrast.py        # contrast at named places against single calibrated images
$P scripts/lightcurve.py Io Europa Ganymede Callisto
