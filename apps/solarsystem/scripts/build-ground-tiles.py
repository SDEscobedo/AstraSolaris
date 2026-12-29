"""Build the ground tiles around Launch Complex 39B (issue #241, docs/ground-tiles.md).

    mkdir /tmp/ground-raw
    python3 -I scripts/build-ground-tiles.py /tmp/ground-raw app/textures/ground-tiles

The first argument is an existing folder for the downloads (about 1 GB, reused by later runs), the second
the output folder. Needs NumPy, SciPy and Pillow. No account or key is used. Sources and licenses are in
docs/assets.md.

Every color is a reflectance: the part of the light that the ground gives back, 0 to 1, coded with the
sRGB curve in 8 bits. Three sources, from coarse to sharp, are joined with the same map of weights at
every level, so a level never shows another place or another color than the next one:
  NASA Blue Marble 2004-12 (500 m), the same picture as the model's globe;
  Copernicus Sentinel-2 L2A, one pass on 2026-02-06 (10 m, surface reflectance);
  USDA NAIP aerial photographs of 2025 (0.3 m). Their values are not reflectances: they are turned into
  them with a curve per color, taken from the same Sentinel-2 pass on even land.
The page draws the pad's towers and spheres (src/launch-pad.mjs): their flat pictures and printed shadows are taken out
of the photographs of 2025, with the same ground in the NAIP photographs of 2023 and 2022 (see "Flat towers").
Heights: USGS 3DEP bare-earth elevation (1 m lidar of 2018-2020 near the pad), above NAVD 88.
"""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import gzip
import hashlib
import io
import json
import math
import struct
import subprocess
import sys

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

Image.MAX_IMAGE_PIXELS = None
RAW, OUT = Path(sys.argv[1]), Path(sys.argv[2])
APP = Path(__file__).resolve().parent.parent / 'app'

# The pad: Kennedy Space Center Launch Complex 39B (docs/ground-tiles.md gives the source).
LAT0, LON0 = 28.62722222, -80.62083333
SPAN = 12.0             # degrees covered, centered on the pad
LEVELS = 14             # level 0 has 2 x 2 tiles; a tile of level n is SPAN / 2^(n+1) degrees wide
SIZE, GUTTER, CELLS = 256, 4, 32
WIDTH = SIZE + 2 * GUTTER
FULL = 3                # levels that cover the whole region
RADIUS = 5.0            # tiles around the pad on the other levels
RADIUS_FINEST = 6.0     # and on the three sharpest
QUALITY = 82
R_KM = 6371.0084
KM = math.pi / 180 * R_KM
GLOBE_SEGMENTS = (400, 200)     # Earth's mesh in src/model_constructor.js
EDGE_DEG = 1.5                  # heights go down to that mesh over this distance from the edge
S2_DAY = '20260206'
AGENT = 'Mozilla/5.0 (compatible; tile-fetch/1.0)'
PC = 'https://planetarycomputer.microsoft.com/api'
DEM = 'https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage'
BLUE_MARBLE = 'https://assets.science.nasa.gov/content/dam/science/esd/eo/images/bmng/bmng-topography-bathymetry/december/world.topo.bathy.200412.3x21600x21600.B1.jpg'


def tile_deg(level):
    return SPAN / 2 ** (level + 1)


def fetch(url, body=None, suffix='.bin'):
    path = RAW / (hashlib.sha256((url + (body or '')).encode()).hexdigest()[:24] + suffix)
    if not path.exists():
        command = ['curl', '-fsSL', '-A', AGENT, '--retry', '6', '--retry-all-errors', '--max-time', '240', '-o', str(path) + '.part', url]
        if body:
            command[1:1] = ['-H', 'content-type: application/json', '-d', body]
        subprocess.run(command, check=True)
        if suffix == '.npz':        # most of the pixels outside a satellite's pass are empty
            a = np.load(str(path) + '.part', allow_pickle=False)
            np.savez_compressed(path, a=a)
            Path(str(path) + '.part').unlink()
        else:
            Path(str(path) + '.part').rename(path)
    return path


def search(collection, bbox, **more):
    body = json.dumps(dict(collections=[collection], bbox=bbox, limit=250, **more))
    return json.loads(fetch(PC + '/stac/v1/search', body, '.json').read_bytes())['features']


class Window:
    """Pixels of a level: x east from the west edge, y south from the north edge, in tiles."""
    def __init__(self, level, x0, y0, x1, y1):
        self.level, self.x0, self.y0, self.x1, self.y1 = level, x0, y0, x1, y1
        self.deg = tile_deg(level) / SIZE
        self.w, self.h = (x1 - x0) * SIZE + 2 * GUTTER, (y1 - y0) * SIZE + 2 * GUTTER
        self.west = LON0 - SPAN / 2 + x0 * tile_deg(level) - GUTTER * self.deg
        self.north = LAT0 + SPAN / 2 - y0 * tile_deg(level) + GUTTER * self.deg
        self.lon = self.west + (np.arange(self.w) + 0.5) * self.deg
        self.lat = self.north - (np.arange(self.h) + 0.5) * self.deg

    def blocks(self, size=1024):
        for y in range(0, self.h, size):
            for x in range(0, self.w, size):
                w, h = min(size, self.w - x), min(size, self.h - y)
                yield x, y, w, h, (self.west + x * self.deg, self.north - (y + h) * self.deg, self.west + (x + w) * self.deg, self.north - y * self.deg)


def satellite(window, items, collection, query, bands):
    """The first item with data at each pixel: (values float32 [h, w, bands], valid [h, w])."""
    out, valid = np.zeros((window.h, window.w, bands), np.float32), np.zeros((window.h, window.w), bool)
    jobs = []
    for x, y, w, h, box in window.blocks():
        for item in items:
            b = item['bbox']
            if b[0] < box[2] and b[2] > box[0] and b[1] < box[3] and b[3] > box[1]:
                url = f"{PC}/data/v1/item/bbox/{','.join('%.9f' % v for v in box)}/{w}x{h}.npy?collection={collection}&item={item['id']}&{query}&dst_crs=epsg:4326&resampling=average&reproject=bilinear"
                jobs.append((x, y, w, h, url))
    with ThreadPoolExecutor(8) as pool:
        files = list(pool.map(lambda j: fetch(j[4], None, '.npz'), jobs))
    for (x, y, w, h, _), file in zip(jobs, files):
        a = np.load(file, allow_pickle=False)['a']
        good = (a[bands] > 0) & (a[:bands] > 0).any(0) & ~valid[y:y + h, x:x + w]
        out[y:y + h, x:x + w][good] = np.moveaxis(a[:bands], 0, -1)[good]
        valid[y:y + h, x:x + w] |= good
    return out, valid


S2_QUERY = 'assets=B04&assets=B03&assets=B02&assets=B08&asset_as_band=true'
def sentinel(window, items):
    v, ok = satellite(window, items, 'sentinel-2-l2a', S2_QUERY, 4)
    return np.clip((v - 1000) / 10000, 0, 1), ok      # offset of processing baseline 04.00 and later


def naip(window, items):
    return satellite(window, items, 'naip', 'assets=image&asset_bidx=image%7C1,2,3,4', 4)


def to_linear(c):
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def to_srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def bilinear(image, x, y):
    """image [h, w, ...] at pixel-center coordinates x (columns) and y (rows), one per axis."""
    h, w = image.shape[:2]
    x, y = np.clip(x, 0, w - 1.001), np.clip(y, 0, h - 1.001)
    i, j = x.astype(int), y.astype(int)
    a, b = (x - i).astype(np.float32), (y - j).astype(np.float32)
    extra = (None,) * (image.ndim - 2)
    a, b = a[(None, slice(None)) + extra], b[(slice(None), None) + extra]
    rows0 = image[j][:, i] * (1 - a) + image[j][:, i + 1] * a
    rows1 = image[j + 1][:, i] * (1 - a) + image[j + 1][:, i + 1] * a
    return rows0 * (1 - b) + rows1 * b


def exact(ids, wanted):
    found = [f for f in ids if wanted(f['id'])]
    assert found, 'no images found'
    return sorted(found, key=lambda f: f['id'])


print('images')
s2 = exact(search('sentinel-2-l2a', [-83, 26.8, -79.5, 31], datetime='2026-02-06/2026-02-07'), lambda i: f'_{S2_DAY}T' in i and '_R097_' in i and '_T17R' in i)
box = [LON0 - 0.12, LAT0 - 0.12, LON0 + 0.12, LAT0 + 0.12]
naip25 = exact(search('naip', box, datetime='2025-01-01/2025-12-31'), lambda i: '_030_2025' in i)
naip25.sort(key=lambda f: ('20250730' not in f['id'], f['id']))      # the flight of July first
print(len(s2), 'Sentinel-2 scenes,', len(naip25), 'NAIP quarter quads')

# --- Blue Marble and the globe's water mask, on the whole region ---------------------------------------
marble = Image.open(fetch(BLUE_MARBLE, None, '.jpg'))
STEP = 90 / 21600
mx, my = int((LON0 - SPAN / 2 + 90) / STEP) - 8, int((90 - LAT0 - SPAN / 2) / STEP) - 8
mn = int(SPAN / STEP) + 20
marble = np.asarray(marble.crop((mx, my, mx + mn, my + mn)), np.float32) / 255
marble = to_linear(marble).astype(np.float32)
sea_map = Image.open(APP / 'textures/8k_earth_specular_map.tif').convert('L')
SX = 360 / sea_map.size[0]
sx, sy = int((LON0 - SPAN / 2 + 180) / SX) - 4, int((90 - LAT0 - SPAN / 2) / SX) - 4
sea_map = np.asarray(sea_map.crop((sx, sy, sx + int(SPAN / SX) + 10, sy + int(SPAN / SX) + 10)), np.float32) / 255


def like_globe(image):
    """Blue Marble's detail with the large-scale color of the globe's own map, so that the region does not show from space."""
    globe = Image.open(APP / 'textures/earth_blue_NASA_2.jpg').convert('RGB')
    s = 360 / globe.size[0]
    lon, lat = (np.arange(image.shape[1]) + mx + 0.5) * STEP - 90, 90 - (np.arange(image.shape[0]) + my + 0.5) * STEP
    x0, y0 = int((lon[0] + 180) / s) - 4, int((90 - lat[0]) / s) - 4
    n = int(SPAN / s) + 16
    globe = to_linear(np.asarray(globe.crop((x0, y0, x0 + n, y0 + n)), np.float32) / 255).astype(np.float32)
    globe = bilinear(globe, (lon + 180) / s - 0.5 - x0, (90 - lat) / s - 0.5 - y0)
    # Blue Marble's own sea: much bluer than any land. The water map is 5 km wide and misses the coast.
    sea = smooth(3.0, 8.0, image[..., 2] / np.maximum(1e-4, image[..., 0])).astype(np.float32)
    out = np.zeros_like(image)
    # Sea and land apart: their colors differ at the coast. Land is nearly right in Blue Marble; its sea is drawn from
    # the depth, and needs the larger change.
    for part, most in ((sea, 10), (1 - sea, 1.6)):
        # The means are of pixels that are all sea or all land; the few others only where there are none near.
        pure = np.where(ndimage.minimum_filter(part, 5) > 0.95, 1, 1e-4).astype(np.float32)
        for k in range(3):
            # Means of about 15 km: twice the globe map's pixels.
            mean = lambda v: ndimage.gaussian_filter(v * pure, 15 / (STEP * KM))
            out[..., k] += part * image[..., k] * np.clip(mean(globe[..., k]) / np.maximum(1e-6, mean(image[..., k])), 1 / most, most)
    return out.astype(np.float32)


def from_marble(window):
    x, y = (window.lon + 90) / STEP - 0.5 - mx, (90 - window.lat) / STEP - 0.5 - my
    k = window.deg / STEP
    image = marble if k <= 1 else ndimage.gaussian_filter(marble, (0.4 * k, 0.4 * k, 0))
    x2, y2 = (window.lon + 180) / SX - 0.5 - sx, (90 - window.lat) / SX - 0.5 - sy
    return bilinear(image, x, y), bilinear(sea_map, x2, y2)


marble = like_globe(marble)

# --- Weights of the sources, the same at every level ---------------------------------------------------
W2 = Window(2, 0, 0, 8, 8)      # 650 m
print('weights')
_, covered = sentinel(W2, s2)
covered = ndimage.binary_closing(covered, iterations=2)
covered[:12] = covered[-12:] = False
distance = ndimage.distance_transform_edt(covered) * W2.deg * KM
# Whole near the Cape; farther out it gives way slowly, because it is of one winter day.
away = np.hypot((W2.lon - LON0)[None, :] * KM * math.cos(math.radians(LAT0)), (W2.lat - LAT0)[:, None] * KM)
open_sea = from_marble(W2)[1]
s2_weight = (smooth(2.0, 36.0, distance) * (1 - smooth(60.0, 170.0, away)) * (1 - open_sea * smooth(25.0, 90.0, away))).astype(np.float32)

W8 = Window(8, 256 - 8, 256 - 8, 256 + 8, 256 + 8)      # 10 m, 41 km across
_, covered = naip(W8, naip25)
covered = ndimage.binary_closing(np.pad(covered, 8), iterations=6)[8:-8, 8:-8]
distance = ndimage.distance_transform_edt(covered) * W8.deg * KM
# At sea the photographs show the Sun's glitter and their own edges: the satellite's picture is used there.
reference, ok1 = sentinel(W8, s2)
at_sea = (reference[..., 1] > reference[..., 3]) & ok1
at_sea = ndimage.binary_opening(at_sea, iterations=25)
offshore = ndimage.distance_transform_edt(at_sea) * W8.deg * KM
XX, YY = np.meshgrid((W8.lon - LON0) * KM * math.cos(math.radians(LAT0)), (W8.lat - LAT0) * KM)
naip_weight = (smooth(0.05, 1.0, distance) * (1 - smooth(5.5, 8.5, np.hypot(XX, YY))) * (1 - smooth(0.03, 0.4, offshore))).astype(np.float32)


def weight(image, source, window):
    x, y = (window.lon - source.west) / source.deg - 0.5, (source.north - window.lat) / source.deg - 0.5
    inside = (x >= 0)[None, :] & (x <= source.w - 1)[None, :] & (y >= 0)[:, None] & (y <= source.h - 1)[:, None]
    return bilinear(image, x, y) * inside


# --- NAIP values to reflectance ------------------------------------------------------------------------
print('calibration')
photo, ok2 = naip(W8, [f for f in naip25 if '20250730' in f['id']])
land = (reference[..., 3] > 1.3 * reference[..., 1]) | (reference[..., 1] > 0.15)
flat = ndimage.uniform_filter(reference[..., 1], 3)
rough = np.sqrt(np.maximum(0, ndimage.uniform_filter(reference[..., 1] ** 2, 3) - flat ** 2))
use = ndimage.binary_erosion(ok1 & ok2 & land, iterations=3) & (rough < 0.08 * flat + 0.002) & (reference[..., 1] > 0)
curves = []
for k in range(4):
    x, y = ndimage.uniform_filter(photo[..., k], 3)[use] / 255, ndimage.uniform_filter(reference[..., k], 3)[use]
    # Medians of equal steps of the photograph's value, so that rare bright ground counts as much as grass.
    middle, value, last = [], [], 0.80
    # Above 0.80 there is little even ground in the satellite's 10 m, and the photograph nears overexposure.
    for a in np.arange(0.1, last - 0.001, 0.02):
        inside = (x >= a) & (x < a + 0.02)
        if inside.sum() >= 400:
            middle.append(float(np.median(x[inside]))); value.append(float(np.median(y[inside])))
    middle, value = np.array(middle), np.array(value)
    # The curve: these medians, smoothed over three steps and never falling; above them goes on
    # the mean slope of the last fifth of the scale, the same length in every color so that bright ground keeps its hue.
    value = np.maximum.accumulate(np.convolve(np.pad(value, 1, 'edge'), np.ones(3) / 3, 'valid'))
    slope = (value[-1] - np.interp(middle[-1] - 0.2, middle, value)) / 0.2
    curves.append((np.append(middle, 1.0), np.append(value, value[-1] + slope * (1 - middle[-1]))))
    spread = np.sqrt(np.mean((np.interp(x, *curves[-1]) - y) ** 2))
    print('  band', 'RGBN'[k], 'reflectance', [round(float(v), 3) for v in curves[-1][1][::4]], 'rms %.4f' % spread, 'from', int(use.sum()), 'pixels')


def photo_reflectance(v):
    return np.stack([np.interp(v[..., k] / 255, *c) for k, c in enumerate(curves)], -1).astype(np.float32)


def water(reflectance, soft=0.12):
    """1 on water: green is brighter than near infrared (McFeeters 1996)."""
    g, n = reflectance[..., 1], reflectance[..., 3]
    return smooth(-soft, soft, (g - n) / np.maximum(1e-4, g + n))


# --- Flat towers ---------------------------------------------------------------------------------------
# In a photograph from an airplane a tower lies on the ground beside its foot, and so does its shadow. In another year both lie
# elsewhere. Areas in meters east and north of the pad, drawn by hand on the photographs: what is taken out of the ones of
# 2025, and what cannot be used in the others for the same reason.
def strip(x0, y0, x1, y1):
    return [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]


OUT_2025 = [strip(-196, 44, -122, 82), strip(-380, 48, -180, 78), strip(40, 20, 142, 55), strip(-152, -140, -88, -103), strip(-338, -138, -145, -106),
            strip(33, 96, 112, 130), strip(-48, 52, 40, 134), strip(-10.5, -84, 8, -14), strip(-434, 229, -408, 260), strip(340, 214, 362, 245), strip(192, 300, 222, 335)]
NOT_2023 = [strip(-158, 48, -92, 77), [(-160, 70), (-135, 70), (-82, 290), (-106, 290)], strip(108, 22, 190, 52), [(118, 45), (142, 45), (184, 265), (164, 265)],
            strip(-118, -145, -46, -103), [(-120, -110), (-92, -110), (-46, 112), (-68, 112)], strip(62, 98, 138, 134), [(88, 118), (116, 118), (134, 225), (110, 225)],
            strip(-11, 30, 11, 66), strip(-11, -14, 9, 4)]
NOT_2022 = [strip(-153, 48, -52, 86), [(-160, 60), (-130, 60), (-212, 300), (-240, 300)], strip(110, 15, 230, 55), [(105, 40), (150, 40), (65, 215), (45, 215)],
            strip(-116, -145, -18, -100), [(-122, -105), (-95, -105), (-160, 95), (-185, 95)], strip(55, 95, 152, 135), strip(-12, -20, 12, 66)]
# Where every year shows a structure: filled from the edge. The spheres' feet, and the trench under the bridge and the deflector.
SMOOTH = [[(x + r * math.cos(t / 8 * math.pi), y + r * math.sin(t / 8 * math.pi)) for t in range(16)] for x, y, r in ((-400, 245, 12.5), (371.4, 229.5, 12.5), (233, 316.5, 14.5))] + [strip(-10, -16, 7, 64)]


def drawn(window, areas):
    image = Image.new('L', (window.w, window.h))
    draw_on = ImageDraw.Draw(image)
    for area in areas:
        draw_on.polygon([((LON0 + x / (1000 * KM * math.cos(math.radians(LAT0))) - window.west) / window.deg - 0.5, (window.north - LAT0 - y / (1000 * KM)) / window.deg - 0.5) for x, y in area], fill=1)
    return np.asarray(image, bool)


OTHERS = []


def without_towers(value, window):
    """value: reflectance of the photographs of 2025 (R, G, B, near infrared)."""
    if window.deg * KM * 1000 > 25 or not OTHERS:
        return value
    out, left = value.copy(), drawn(window, OUT_2025)
    left |= drawn(window, SMOOTH)
    if not left.any():
        return value
    whole = left.copy()
    for items, bad, fits in OTHERS:
        v, ok = naip(window, items)
        good = left & ok & ~drawn(window, bad + SMOOTH)
        for area, fit in zip(OUT_2025, fits):
            here = good & drawn(window, [area])
            out[here] = np.clip(np.concatenate([v[here] / 255, np.ones((here.sum(), 1), np.float32)], 1) @ fit, 0.005, 0.7)
        left &= ~good
    if left.any():
        # Laplace's equation from the edge: no detail is made up.
        part = np.where(left[..., None], 0, out)
        for size in (64, 32, 16, 8, 4, 2, 1):
            w = ndimage.gaussian_filter((~left).astype(np.float32), size)
            fill = np.stack([ndimage.gaussian_filter(part[..., k], size) / np.maximum(1e-6, w) for k in range(4)], -1)
            use_it = left & (w > 0.02)
            out[use_it] = fill[use_it]
    # A soft edge, 1.5 m wide.
    soft = ndimage.gaussian_filter(whole.astype(np.float32), max(0.3, 1.5 / (window.deg * KM * 1000)))[..., None]
    return value * (1 - soft) + out * soft


def prepare_others():
    w = Window(11, 2048 - 4, 2048 - 4, 2048 + 4, 2048 + 4)      # 1.3 m
    value, ok = naip(w, naip25)
    value = photo_reflectance(value)
    taken = drawn(w, OUT_2025 + SMOOTH)
    for year, bad in ((2023, NOT_2023), (2022, NOT_2022)):
        items = exact(search('naip', box, datetime=f'{year}-01-01/{year}-12-31'), lambda i: f'_{year}0' in i)
        other, ok2 = naip(w, items)
        usable = ok & ok2 & ~ndimage.binary_dilation(taken | drawn(w, bad), iterations=3)
        fits = []
        for area in OUT_2025:
            # The colors of that year against those of 2025 on the ground around the area: another season, another Sun.
            here = usable & (ndimage.distance_transform_edt(~drawn(w, [area])) < 45)
            a = np.concatenate([other[here] / 255, np.ones((here.sum(), 1), np.float32)], 1)
            fit = np.linalg.solve(a.T @ a + 1e-3 * len(a) * np.diag([1, 1, 1, 1, 0]), a.T @ value[here])
            fits.append(fit.astype(np.float32))
            print('  flat towers', year, 'area at', area[0], 'pixels', int(here.sum()), 'rms %.3f' % np.sqrt(np.mean((a @ fit - value[here]) ** 2)))
        OTHERS.append((items, bad, fits))


prepare_others()


def picture(window):
    color, sea = from_marble(window)
    w = weight(s2_weight, W2, window)
    if w.max() > 0:
        v, ok = sentinel(window, s2)
        w = np.where(ok, w, 0)[..., None]
        color = color * (1 - w) + v[..., :3] * w
        sea = sea * (1 - w[..., 0]) + water(v) * w[..., 0]
    w = weight(naip_weight, W8, window)
    if w.max() > 0:
        v, ok = naip(window, naip25)
        # A thin gap between two photographs is filled from its edge.
        near = ndimage.distance_transform_edt(~ok, return_distances=False, return_indices=True) if not ok.all() else None
        if near is not None:
            v = v[near[0], near[1]]
        v = without_towers(photo_reflectance(v), window)
        w = w[..., None]
        color = color * (1 - w) + v[..., :3] * w
        sea = sea * (1 - w[..., 0]) + water(v) * w[..., 0]
    if window.deg * KM * 1000 < 25:
        # Concrete is nearly as bright in green as in near infrared, and was taken for water in part. The photographs show no
        # open water inside the pad's perimeter road.
        sea = np.where(drawn(window, [[(-200, -390), (200, -390), (390, -170), (430, 220), (200, 385), (-210, 385), (-430, 220), (-370, -170)]]), 0, sea)
    return color, sea


# --- Heights -------------------------------------------------------------------------------------------
def globe_height(lon, lat):
    """Height (m) of the globe's flat triangles relative to the sphere, <= 0."""
    dx, dy = 360 / GLOBE_SEGMENTS[0], 180 / GLOBE_SEGMENTS[1]
    i, j = np.floor((lon + 180) / dx), np.floor((90 - lat) / dy)

    def unit(lo, la):
        lo, la = np.radians(lo), np.radians(la)
        return np.stack([np.cos(la) * np.cos(lo), np.sin(la), -np.cos(la) * np.sin(lo)], -1)
    west, north = i * dx - 180, 90 - j * dy
    p = unit(lon, lat)
    B, D = unit(west, north), unit(west + dx, north - dy)       # the diagonal of each cell
    out = np.full(lon.shape, -1.0)
    for other in (unit(west + dx, north), unit(west, north - dy)):
        n = np.cross(D - B, other - B)
        r = (n * B).sum(-1) / (n * p).sum(-1)
        # The mesh is convex: of the two planes the lower one is the triangle that holds the point.
        out = np.where(out < 0, r, np.minimum(out, r))
    return (out - 1) * R_KM * 1000


def heights(level, x0, y0, x1, y1):
    """Heights (m) at the corners of the cells, with one more around: [rows, columns]."""
    # For cells of 5 m the service answers with an older survey in which the pad is flat: there, the mean of cells of 2.5 m.
    if level == 12:
        fine = elevation(level, x0, y0, x1, y1, 2)
        return (fine[::2, ::2] + fine[1::2, ::2] + fine[::2, 1::2] + fine[1::2, 1::2]) / 4
    return elevation(level, x0, y0, x1, y1, 1)


def elevation(level, x0, y0, x1, y1, parts):
    d = tile_deg(level) / CELLS
    w, h = parts * ((x1 - x0) * CELLS + 3), parts * ((y1 - y0) * CELLS + 3)
    west, north = LON0 - SPAN / 2 + x0 * tile_deg(level) - 1.5 * d, LAT0 + SPAN / 2 - y0 * tile_deg(level) + 1.5 * d
    d /= parts
    out = np.zeros((h, w), np.float32)
    for y in range(0, h, 1000):
        for x in range(0, w, 1000):
            m, n = min(1000, w - x), min(1000, h - y)
            box = (west + x * d, north - (y + n) * d, west + (x + m) * d, north - y * d)
            url = DEM + f"?bbox={','.join('%.10f' % v for v in box)}&bboxSR=4326&imageSR=4326&size={m},{n}&format=tiff&pixelType=F32&noData=-9999&interpolation=RSP_BilinearInterpolation&adjustAspectRatio=false&f=image"
            a = np.asarray(Image.open(fetch(url, None, '.tif')), np.float32)
            assert a.shape == (n, m), a.shape
            out[y:y + n, x:x + m] = a
    out[~np.isfinite(out) | (out < -50) | (out > 3000)] = 0        # the sea has no data
    lon, lat = np.meshgrid(west + (np.arange(w) + 0.5) * d, north - (np.arange(h) + 0.5) * d)
    inside = SPAN / 2 - np.maximum(np.abs(lon - LON0), np.abs(lat - LAT0))
    e = smooth(0, EDGE_DEG, inside)
    return np.where(e < 1, globe_height(lon, lat) * (1 - e) + out * e, out)


# --- Tiles ---------------------------------------------------------------------------------------------
def around(level):
    n = 2 ** level
    reach = n if level <= 9 else 8
    return max(0, n // 2 - reach), min(n, n // 2 + reach)


def wanted_groups():
    """Groups of four tiles, named by the tile that they replace; the first one replaces the globe."""
    wanted = {(-1, 0, 0)}
    for level in range(1, LEVELS):
        lo, hi = around(level)
        half = 2 ** (level - 1)
        radius = (RADIUS_FINEST if level >= LEVELS - 3 else RADIUS) / 2
        for x in range(lo, hi):
            for y in range(lo, hi):
                dx, dy = max(x - half, half - x - 1, 0), max(y - half, half - y - 1, 0)
                if (level <= FULL or math.hypot(dx, dy) < radius) and (level - 2, x >> 1, y >> 1) in wanted:
                    wanted.add((level - 1, x, y))
    return wanted


def half_size(a):
    return (a[::2, ::2] + a[1::2, ::2] + a[::2, 1::2] + a[1::2, 1::2]) / 4


wanted = wanted_groups()
OUT.mkdir(parents=True, exist_ok=True)
index, total = [], 0
for level in range(LEVELS):
    mine = sorted(g for g in wanted if g[0] == level - 1)
    xs, ys = [2 * g[1] for g in mine], [2 * g[2] for g in mine]
    x0, y0, x1, y1 = min(xs), min(ys), max(xs) + 2, max(ys) + 2
    window = Window(level, x0, y0, x1, y1)
    color, sea = picture(window)
    code = np.round(to_srgb(color) * 255).astype(np.uint8)
    high = heights(level, x0, y0, x1, y1)
    size = 0
    for up, gx, gy in mine:
        head, body, webps = [], [], []
        for q in range(4):
            tx, ty = 2 * gx + q % 2 - x0, 2 * gy + q // 2 - y0
            z = high[ty * CELLS:(ty + 1) * CELLS + 3, tx * CELLS:(tx + 1) * CELLS + 3]
            low, step = float(z.min()), max(0.01, float(z.max() - z.min()) / 32000)
            coded = np.round((z - low) / step).astype(np.int16)
            head.append(struct.pack('<2f', low, step))
            body.append(np.diff(coded, axis=1, prepend=0).astype('<i2').tobytes())
            s = half_size(sea[ty * SIZE:(ty + 1) * SIZE + 2 * GUTTER, tx * SIZE:(tx + 1) * SIZE + 2 * GUTTER])
            body.append((np.round(np.clip(s, 0, 1) * 15) * 17).astype(np.uint8).tobytes())
            c = code[ty * SIZE:(ty + 1) * SIZE + 2 * GUTTER, tx * SIZE:(tx + 1) * SIZE + 2 * GUTTER]
            f = io.BytesIO()
            Image.fromarray(c).save(f, 'WEBP', quality=QUALITY, method=6)
            webps.append(f.getvalue())
        packed = gzip.compress(b''.join(head + body), 9, mtime=0)
        data = b'GRD1' + struct.pack('<5I', len(packed), *map(len, webps)) + packed + b''.join(webps)
        (OUT / f'{up + 1}-{gx}-{gy}.bin').write_bytes(data)
        index.append([up + 1, gx, gy, len(data), round(float(max(high[(2 * gy - y0) * CELLS:(2 * gy - y0 + 2) * CELLS + 3, (2 * gx - x0) * CELLS:(2 * gx - x0 + 2) * CELLS + 3].max(), 0)), 1)])
        size += len(data)
    total += size
    print('level', level, '%.2f m' % (window.deg * KM * 1000), len(mine), 'groups', '%.2f MB' % (size / 1e6), 'heights %.1f to %.1f m' % (high.min(), high.max()), flush=True)
manifest = dict(format='astra-ground/1', place='Launch Complex 39B, Kennedy Space Center', lat=LAT0, lon=LON0, span=SPAN, levels=LEVELS, size=SIZE, gutter=GUTTER,
    cells=CELLS, bytes=total, globeSegments=list(GLOBE_SEGMENTS), groupColumns=['level', 'x', 'y', 'bytes', 'highest m'],
    naipReflectance={'RGBN'[k]: [[round(float(a), 4), round(float(b), 4)] for a, b in zip(*c)] for k, c in enumerate(curves)},
    sentinel2=[f['id'] for f in s2], naip=[f['id'] for f in naip25], groups=index)
# Of all the files one after another, by level, x and y.
digest = hashlib.sha256()
for row in sorted(index):
    digest.update((OUT / '{}-{}-{}.bin'.format(*row)).read_bytes())
manifest['sha256'] = digest.hexdigest()
(OUT / 'manifest.json').write_text(json.dumps(manifest, separators=(',', ':')) + '\n')
print('total %.2f MB in %d groups' % (total / 1e6, len(index)))
