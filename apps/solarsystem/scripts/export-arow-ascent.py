"""Export position/velocity fields from archived NASA AROW launch snapshots."""
import csv
from datetime import datetime, timezone
from pathlib import Path
import sys

import spiceypy as spice

REVISION = "42188c043ea5a53c24438d35f1ea81b9b7ecb1a7"
SOURCE = f"https://github.com/2s0ckz/Artemis-II-Trajectory-Archive/tree/{REVISION}/arow_launch"
FIRST = datetime.fromisoformat("2026-04-01T22:35:12+00:00")
FIRST_ORBIT = datetime.fromisoformat("2026-04-01T22:43:34+00:00")
LAST_ORBIT = datetime.fromisoformat("2026-04-01T23:13:56+00:00")
LAST = datetime.fromisoformat("2026-04-01T22:43:35+00:00")
FEET_TO_KM = 0.0003048

def export(directory, output, early_orbit=False):
    import json

    start, stop = (FIRST_ORBIT, LAST_ORBIT) if early_orbit else (FIRST, LAST)
    name = "OrionICPS" if early_orbit else "ArtemisII"
    note = ("Early Earth orbit before the first archive gap." if early_orbit
            else "First airborne sample is about 21 seconds after liftoff.")
    with output.open("w", newline="") as stream:
        stream.write(f"""# FORMAT: astra-trajectory/1
# OBJECT_NAME: {name}
# TIME_SCALE: UTC
# TIME_FORMAT: ISO8601
# REFERENCE_FRAME: ECLIPJ2000
# ORIGIN: 399
# X_DISPLAY_PATH: earth-relative
# CORRECTION: NONE
# POSITION_UNITS: km
# VELOCITY_UNITS: km/s
# SOURCE: NASA AROW GCS flight snapshots, mirrored at the pinned archive revision
# SOURCE_URL: {SOURCE}
# RETRIEVED: 2026-12-27
# COMMENT: {note} Archived position and velocity only.
""")
        writer = csv.writer(stream, lineterminator="\n")
        writer.writerow(("time", "x", "y", "z", "vx", "vy", "vz"))
        for path in sorted(directory.glob("arow_gcs_*.txt")):
            record = json.loads(path.read_text())
            fields = [record[f"Parameter_{key}"] for key in (2003, 2004, 2005, 2009, 2010, 2011)]
            instant = datetime.strptime(fields[0]["Time"], "%Y:%j:%H:%M:%S.%f").replace(tzinfo=timezone.utc)
            if not start <= instant <= stop:
                continue
            if any(field["Status"] != "Good" or field["Time"] != fields[0]["Time"] for field in fields):
                raise ValueError(f"Inconsistent state vector in {path}")
            state = [float(field["Value"]) * FEET_TO_KM for field in fields]
            rotated = [*spice.mxv(rotation, state[:3]), *spice.mxv(rotation, state[3:])]
            writer.writerow([instant.isoformat(timespec="milliseconds").replace("+00:00", "Z"), *(f"{v:.10f}" for v in rotated)])

rotation = spice.pxform("J2000", "ECLIPJ2000", 0)
if __name__ == "__main__":
    export(Path(sys.argv[1]), Path(sys.argv[2]), "--early-orbit" in sys.argv[3:])
