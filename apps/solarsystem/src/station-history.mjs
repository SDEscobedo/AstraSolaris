// Past orbits of the International Space Station (issue #224, docs/station.md).
//
// data/station/orbits.bin holds the station's orbit from its launch as one SGP4 element set after another,
// each valid from its epoch to the next one's. scripts/build-station-history.mjs fits them to the
// trajectory of JPL Horizons. The file: 'ISS1', number of sets, end of the last one (Unix hours), then 8
// columns of 32-bit integers, little-endian, in the units of a TLE (COLUMNS).
//
// Browser-bundled: no optional chaining or nullish coalescing, no globals at import time.
import { parseElements } from './station-orbit.mjs';

export const HISTORY_URL = './../data/station/orbits.bin';
const HOUR_MS = 3600000, DAY_MS = 86400000;
/** Epoch (Unix hours); inclination, node, argument of perigee, mean anomaly (1e-4 degrees); eccentricity (1e-7); mean motion (1e-8 rev/day); drag term B* (1e-9). */
export const COLUMNS = ['epoch', 'inclination', 'node', 'eccentricity', 'perigee', 'anomaly', 'motion', 'drag'];

const pad = (x, n, c) => { let s = String(x); while (s.length < n) s = (c || ' ') + s; return s; };
const fixed = (x, digits, width) => pad((x / Math.pow(10, digits)).toFixed(digits), width);

/** The TLE of a set, so that it is read as the current one is. */
export function setToTle(set) {
  const ms = set.epoch * HOUR_MS, year = new Date(ms).getUTCFullYear();
  const day = (ms - Date.UTC(year, 0, 1)) / DAY_MS + 1;
  // B* as .ddddd x 10^e
  let drag = Math.abs(set.drag) * 1e-9, e = 0;
  if (drag > 0) { e = Math.floor(Math.log(drag) / Math.LN10) + 1; if (e < -9) { drag = 0; e = 0; } }
  let digits = Math.round(drag / Math.pow(10, e) * 1e5);
  if (digits > 99999) { digits = 10000; e++; }
  const bstar = (set.drag < 0 ? '-' : ' ') + pad(digits, 5, '0') + (e < 0 ? '-' : '+') + Math.abs(e);
  const lines = ['1 25544U 98067A   ' + pad(year % 100, 2, '0') + pad(day.toFixed(8), 12, '0') + '  .00000000  00000+0 ' + bstar + ' 0  999',
    '2 25544 ' + fixed(set.inclination, 4, 8) + ' ' + fixed(set.node, 4, 8) + ' ' + pad(set.eccentricity, 7, '0') + ' ' + fixed(set.perigee, 4, 8) + ' ' + fixed(set.anomaly, 4, 8) + ' ' + fixed(set.motion, 8, 11) + '    0'];
  return lines.map((l) => {
    let s = 0;
    for (let i = 0; i < 68; i++) { const c = l.charAt(i); if (c >= '0' && c <= '9') s += Number(c); else if (c === '-') s++; }
    return l + (s % 10);
  }).join('\n');
}

/** Reads the file. Returns { startMs, endMs, count, at(ms) }; `at` gives the elements for an instant, or null outside the range. */
export function readHistory(buffer) {
  const view = new DataView(buffer);
  if (buffer.byteLength < 12 || view.getUint32(0, false) !== 0x49535331) return null;      // 'ISS1'
  const count = view.getUint32(4, true), endMs = view.getUint32(8, true) * HOUR_MS;
  if (!count || buffer.byteLength !== 12 + 4 * COLUMNS.length * count) return null;
  const get = (column, i) => view.getInt32(12 + 4 * (column * count + i), true);
  const startMs = get(0, 0) * HOUR_MS;
  const kept = {};                                  // sets already read, by index
  function at(ms) {
    if (!(ms >= startMs && ms <= endMs)) return null;
    let a = 0, b = count;
    while (b - a > 1) { const m = (a + b) >> 1; if (get(0, m) * HOUR_MS <= ms) a = m; else b = m; }
    if (!kept[a]) {
      const set = {};
      COLUMNS.forEach((name, k) => { set[name] = get(k, a); });
      const elements = parseElements(setToTle(set));
      if (!elements) return null;
      elements.past = true;
      elements.untilMs = a + 1 < count ? get(0, a + 1) * HOUR_MS : endMs;
      kept[a] = elements;
    }
    return kept[a];
  }
  return { startMs, endMs, count, at };
}
