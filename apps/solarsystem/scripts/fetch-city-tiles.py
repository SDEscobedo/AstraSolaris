"""Build the city-light pilot using HTTP ranges. Run with python3 -I and NumPy.

Arguments: an existing scratch range-cache directory and an existing output directory.
"""
from pathlib import Path
import gzip
import hashlib
import json
import math
import struct
import subprocess
import sys
import zlib

import numpy as np
from concurrent.futures import ThreadPoolExecutor
SOURCE = (
    'https://zenodo.org/api/records/17294744/files/'
    'nightlights.average_viirs.v21_m_500m_s_20240101_20241231_go_epsg4326_v20250904.tif/content'
)
cache = Path(sys.argv[1])
out = Path(sys.argv[2])

def fetch_range(offset, size):
    path = cache / f'{offset}-{size}.bin'
    if path.exists():
        return path.read_bytes()
    data = subprocess.check_output([
        'curl', '-fLsS', '-A', 'ResearchClient/1.0', '--max-filesize', str(size),
        '--max-time', '45', '--retry', '5', '--retry-max-time', '65',
        '-r', f'{offset}-{offset + size - 1}', f'{SOURCE}?range={offset}',
    ])
    if len(data) != size:
        raise ValueError(f'Unexpected range length at {offset}: {len(data)} != {size}')
    path.write_bytes(data)
    return data

header = fetch_range(0, 65536)
if header[:4] != b'II*\0':
    raise ValueError('Expected the little-endian classic TIFF')

types = {1: ('B', 1), 3: ('H', 2), 4: ('I', 4), 12: ('d', 8)}
ifd, = struct.unpack_from('<I', header, 4)
count, = struct.unpack_from('<H', header, ifd)
tags = {}
for index in range(count):
    entry = ifd + 2 + index * 12
    tag, kind, length, position = struct.unpack_from('<HHII', header, entry)
    if kind not in types:
        continue
    form, size = types[kind]
    tags[tag] = (form, size, entry + 8 if length * size <= 4 else position)

def value(tag, index=0):
    form, size, position = tags[tag]
    start = position + index * size
    data = header[start:start + size] if start + size <= len(header) else fetch_range(start, size)
    return struct.unpack('<' + form, data)[0]

width = value(256)
tile_width, tile_height = value(322), value(323)
resolution = value(33550)
origin_lon, origin_lat = value(33922, 3), value(33922, 4)
if value(258) != 16 or value(339) != 2 or value(259) != 8 or (317 in tags and value(317) != 1):
    raise ValueError('Unexpected source sample format, compression or predictor')

SIZE = 256
LEVELS = (1, 2, 4, 8)
SCALE = 4096

def source_tile(index):
    offset, size = value(324,index), value(325,index)
    if size == 0:
        return np.zeros((tile_height,tile_width), dtype=np.int16)
    tile = np.frombuffer(zlib.decompress(fetch_range(offset,size)), '<i2').reshape(tile_height,tile_width)
    return tile.clip(0)

def region(bounds):
    west, south, east, north = bounds
    x = math.floor((west-origin_lon)/resolution + 1e-8)
    y = math.floor((origin_lat-north)/resolution)
    nx = math.ceil(((east-origin_lon)/resolution-x)/SIZE - 1e-8)
    ny = math.ceil(((origin_lat-south)/resolution-y)/SIZE - 1e-8)
    xx, yy = x+nx*SIZE, y+ny*SIZE
    across = math.ceil(width/tile_width)
    indices = [(i,j) for j in range(y//tile_height, (yy-1)//tile_height+1) for i in range(x//tile_width, (xx-1)//tile_width+1)]
    data = np.zeros((ny*SIZE,nx*SIZE),dtype=np.int16)
    with ThreadPoolExecutor(3) as pool:
        tiles = pool.map(source_tile, (j*across+i for i,j in indices))
        for (i,j), tile in zip(indices,tiles):
            x0,x1 = max(x,i*tile_width),min(xx,(i+1)*tile_width)
            y0,y1 = max(y,j*tile_height),min(yy,(j+1)*tile_height)
            data[y0-y:y1-y,x0-x:x1-x] = tile[y0-j*tile_height:y1-j*tile_height,x0-i*tile_width:x1-i*tile_width]
    return data, origin_lon+x*resolution, origin_lat-y*resolution, nx, ny

def pyramid(data, north):
    """Average radiance using exact spherical row areas before quantizing."""
    edges = np.deg2rad(north-np.arange(data.shape[0]+1)*resolution)
    weights = -np.diff(np.sin(edges))
    for f in LEVELS:
        h,w = (n//f for n in data.shape)
        sums = (data*weights[:,None]).reshape(h,f,w,f).sum(axis=(1,3))
        avg = sums/(f*weights.reshape(h,f).sum(axis=1)[:,None])
        yield np.pad(np.rint(np.log1p(avg)*SCALE).astype('<u2'), 4, mode='edge')

def encode(level, x, y):
    start_x, start_y = x * SIZE, y * SIZE
    part = level[start_y:start_y + SIZE + 8, start_x:start_x + SIZE + 8]
    return gzip.compress(part.tobytes(), compresslevel=9, mtime=0)

areas = []
entries = []
for name, bounds in [('iberia',(-11,35,5,45)), ('southeast',(-92,24,-76,38))]:
    data, west, north, nx, ny = region(bounds)
    areas.append(dict(name=name, west=west, north=north, nx=nx, ny=ny))
    for lod, level in enumerate(pyramid(data,north)):
        h,w = (n - 8 for n in level.shape)
        px,py = math.ceil(w / SIZE), math.ceil(h / SIZE)
        level = np.pad(level, ((0,py*SIZE-h),(0,px*SIZE-w)), mode='edge')
        for j in range(py):
            for i in range(px):
                if not level[j*SIZE+4:(j+1)*SIZE+4,i*SIZE+4:(i+1)*SIZE+4].any():
                    continue
                file = f'{name}-{lod}-{i}-{j}.gz'
                binary = encode(level,i,j)
                (out/file).write_bytes(binary)
                entries.append(dict(file=file,area=len(areas)-1,lod=lod,x=i,y=j,bytes=len(binary),
                    sha256=hashlib.sha256(binary).hexdigest()))
manifest = dict(source=SOURCE,credit='Earth Observation Group, Payne Institute for Public Policy; GeoTIFF by T. Hengl',
    license='CC BY 4.0',resolution=resolution,areas=areas,tiles=entries)
(out/'manifest.json').write_text(json.dumps(manifest,separators=(',',':'))+'\n')
print('Payload bytes', sum(t['bytes'] for t in entries)+(out/'manifest.json').stat().st_size)
