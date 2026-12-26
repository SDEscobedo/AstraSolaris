"""Sample a map's disk brightness every degree for an equatorial observer."""
import argparse

import numpy as np
from PIL import Image

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("maps", nargs="+")
parser.add_argument("--phase", type=float, default=0, help="Sun longitude west of the observer, in degrees")
args = parser.parse_args()

latitude = np.cos(np.radians(89.75 - np.arange(360) / 2))[:, None]
longitude = (np.arange(720) + 0.5) / 2 - 180


def cosine(west):
    return np.maximum(latitude * np.cos(np.radians(longitude + west)), 0)


for path in args.maps:
    pixels = np.asarray(Image.open(path).convert("RGB").resize((720, 360), Image.Resampling.BOX)) / 255
    linear = np.where(pixels <= 0.04045, pixels / 12.92, ((pixels + 0.055) / 1.055) ** 2.4)
    luminance = linear @ [0.2126, 0.7152, 0.0722]
    flux = np.array([
        (luminance * cosine(west) * cosine(west + args.phase) * latitude).sum()
        for west in range(360)
    ])
    amplitude = 2.5 * np.log10(flux.max() / flux.min())
    print(f"{path}: Lambert at {args.phase:g}°, brightest W{flux.argmax()}, "
          f"faintest W{flux.argmin()}, amplitude {amplitude:.3f} mag, "
          f"trailing/leading {flux[270] / flux[90]:.3f}")
