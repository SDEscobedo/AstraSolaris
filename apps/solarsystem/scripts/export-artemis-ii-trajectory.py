import csv
import sys

import numpy as np
import spiceypy as spice

main, gapfill, output = sys.argv[1:]
target, earth = -24, 399
frame = "ECLIPJ2000"
spice.furnsh(gapfill)
spice.furnsh(main)
coverage = list(spice.spkcov(main, target))
edges = sorted(set(coverage + list(spice.spkcov(gapfill, target))))

def state(t):
    return spice.spkez(target, t, frame, "NONE", earth)[0]

def interpolate(left, right, width, u):
    return ((2*u**3 - 3*u**2 + 1)*left[:3]
            + (u**3 - 2*u**2 + u)*width*left[3:]
            + (-2*u**3 + 3*u**2)*right[:3]
            + (u**3 - u**2)*width*right[3:])

def sample(start, end, left, right):
    width = end - start
    error = max(np.linalg.norm(state(start+width*u)[:3] - interpolate(left, right, width, u))
                for u in (0.25, 0.5, 0.75))
    if error <= 0.05:
        yield end, right
        return
    if width <= 0.125:
        raise RuntimeError(f"Discontinuity at ET {start}: {error:.3f} km")
    mid = (start+end)/2
    middle = state(mid)
    yield from sample(start, mid, left, middle)
    yield from sample(mid, end, middle, right)

with open(output, "w", newline="") as out:
    out.write("""# FORMAT: astra-trajectory/1
# OBJECT_NAME: Orion
# OBJECT_ID: -24
# TIME_SCALE: TDB
# TIME_FORMAT: JD
# REFERENCE_FRAME: ECLIPJ2000
# ORIGIN: 399
# X_DISPLAY_PATH: earth-relative
# CORRECTION: NONE
# POSITION_UNITS: km
# VELOCITY_UNITS: km/s
# SOURCE: NASA/JSC Best Estimated Trajectory revF, NASA PDS NAIF SPICE archive, including revF gapfill
# SOURCE_URL: https://naif.jpl.nasa.gov/pub/naif/pds/pds4/artemis2/artemis2_spice/spice_kernels/spk/
# RETRIEVED: 2026-12-27
# COMMENT: Orion reconstructed post-separation coast through entry. Pre-coverage launch and ascent are unavailable in this product.
""")
    writer = csv.writer(out, lineterminator="\n")
    writer.writerow(("time","x","y","z","vx","vy","vz"))
    def write(t, vector):
        writer.writerow([f"{2451545 + t/86400:.14f}", *(f"{v:.10f}" for v in vector)])
    previous = edges[0]
    left = state(previous)
    write(previous, left)
    for start, end in zip(edges, edges[1:]):
        for current in np.linspace(start, end, int(np.ceil((end-start)/300))+1)[1:]:
            right = state(current)
            for t, vector in sample(previous, current, left, right):
                write(t, vector)
            previous, left = current, right
