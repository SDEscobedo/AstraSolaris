import { J2000_JD_TDB } from './orientation.mjs';

// System II west longitude, already unwrapped by Project Pluto (read 2026-12-25).
// Preserve its revolution count: some intervals span more than half a turn.
// https://mail.projectpluto.com/grs_lon.txt
export const SPOT_MEASUREMENTS = [
  [2451879.5, 76],  // 2000-12-01
  [2453430.5, 98],  // 2005-03-01
  [2455479.5, 156], // 2010-10-10
  [2457357.5, 236], // 2015-12-01
  [2458270.5, 288], // 2018-06-01
  [2459062.5, 339], // 2020-08-01
  [2459305.5, 357], // 2021-04-01
  [2459884.5, 386], // 2022-11-01
  [2460310.5, 410], // 2024-01-01
  [2460584.5, 421], // 2024-10-01
  [2461010.5, 439], // 2025-12-01
];

// Sky & Telescope prediction (read 2026-12-25), continued from December's turn.
// https://skyandtelescope.org/stargazing-and-observing/interactive-stargazing-tools/transit-times-of-jupiters-great-red-spot/
const FORECAST_JD = 2461192.5; // 2026-06-01
const FORECAST_L2 = 360 + 91;
const FORECAST_DAYS = 365; // Model choice: cap the extrapolation at one year.
const DRIFT_PER_DAY = 1.75 / (365.25 / 12);

export const MAP_SPOT_WEST = 48; // Cassini-era jupiter.jpg calibration, see docs/assets.md.

export function spotSystemII(jdTdb) {
  const first = SPOT_MEASUREMENTS[0];
  if (jdTdb <= first[0]) return first[1];

  for (let i = 1; i <= SPOT_MEASUREMENTS.length; i++) {
    const [start, from] = SPOT_MEASUREMENTS[i - 1];
    const [end, to] = i < SPOT_MEASUREMENTS.length ? SPOT_MEASUREMENTS[i] : [FORECAST_JD, FORECAST_L2];
    if (jdTdb <= end) return from + (to - from) * (jdTdb - start) / (end - start);
  }

  return FORECAST_L2 + DRIFT_PER_DAY * Math.min(jdTdb - FORECAST_JD, FORECAST_DAYS);
}

// W2 = 43.30 + 870.270 d, W3 = 284.95 + 870.536 d (TDB days since J2000).
// NASA PDS https://atmos.nmsu.edu/jsdap/encyclopediawork.html and NAIF pck00011.tpc
// (BODY599_PM for System III), read 2026-12-25. West longitude gains W3 - W2.
export function systemIIToIII(west, jdTdb) {
  const longitude = west + (284.95 - 43.30) + 0.266 * (jdTdb - J2000_JD_TDB);
  return ((longitude % 360) + 360) % 360;
}

export function jupiterSpotWest(jdTdb) {
  return systemIIToIII(spotSystemII(jdTdb), jdTdb);
}

// u increases east. To show the old texel at a more westerly surface point,
// sample farther east than that point's unshifted u. RepeatWrapping closes the seam.
export function jupiterMapOffset(jdTdb) {
  return (jupiterSpotWest(jdTdb) - MAP_SPOT_WEST) / 360;
}
