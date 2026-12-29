// Sunspot filter: sunspot groups from the daily Solar Region Summary (SRS) of NOAA/SWPC and the
// U.S. Air Force, drawn on the Sun for the simulation date.
//
// Each SRS lists, in its Section I ("Regions with Sunspots"), every numbered sunspot group seen
// from Earth with its heliographic latitude, its Carrington longitude ("Lo") and its area in
// millionths of the solar hemisphere, valid at 24:00 UTC of the day before the issue date.
// scripts/fetch-sunspots.mjs downloads the archive kept by NOAA/NCEI and stores one file per year
// in data/sunspots/; this module reads those files, picks the list for an instant and draws a map.
//
// Carrington longitude is the longitude of the IAU rotation model of the Sun (pck00011.tpc,
// W = 84.176 + 14.1844 d), east-positive: scripts/verify-sunspots.mjs checks that the central
// meridian of each stored SRS agrees with the model's sub-Earth longitude. The map therefore uses
// the same layout as every other body map in the model: longitude 0 at the centre (u = 0.5), east
// longitude 90 at u = 0.75, north at the top.
//
// Browser-bundled: no optional chaining or nullish coalescing, no globals at import time.

export const SUNSPOT_DATA_BASE = './../data/sunspots/';
const DAY_MS = 86400000;
const DEG = Math.PI / 180;

/** One group of Section I: region number, latitude (deg, north +), Carrington longitude (deg), area. */
const ROW = /^\s*(\d{4,5})\s+([NS])(\d{2})([EW])(\d{2})\s+(\d{3})\s+(\d{4})\b/;
const ISSUED = /:Issued:\s*(\d{4})\s+([A-Za-z]{3})\s+(\d{1,2})\s+(\d{4})\s*UTC/;
const VALID = /Locations\s+Valid\s+at\s+(\d{1,2})\/(\d{4})Z/i;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function isoDay(ms) { return new Date(ms).toISOString().slice(0, 10); }

/**
 * Parse an SRS text. Returns { issued, valid, regions } where `issued` is the issue time (ISO),
 * `valid` the UTC date (YYYY-MM-DD) whose 24:00 the locations are valid at, and `regions` the
 * groups of Section I as { n, lat, lo, area, offset } (offset: degrees from the central meridian,
 * west positive). Throws when the text is not an SRS.
 */
export function parseSrs(text) {
  const issued = ISSUED.exec(text);
  if (!issued) throw new Error('not a Solar Region Summary: no ":Issued:" line');
  const month = MONTHS.indexOf(issued[2].slice(0, 1).toUpperCase() + issued[2].slice(1).toLowerCase());
  if (month < 0) throw new Error('unknown month ' + issued[2]);
  const hh = Number(issued[4].slice(0, 2)), mm = Number(issued[4].slice(2));
  const issuedMs = Date.UTC(Number(issued[1]), month, Number(issued[3]), hh, mm);
  const lines = text.split(/\r?\n/);
  let start = -1;
  for (let i = 0; i < lines.length; i++) if (/^I\.\s+Regions with Sunspots/i.test(lines[i])) { start = i; break; }
  if (start < 0) throw new Error('no Section I ("Regions with Sunspots")');
  const valid = VALID.exec(lines[start]);
  // Locations are valid at 24:00 UTC of the day before the issue date ("31/2400Z" in a report
  // issued on the 1st), which is 00:00 UTC of the issue date. The header names the day.
  const issueDayMs = Date.UTC(Number(issued[1]), month, Number(issued[3]));
  let validDayMs = issueDayMs - DAY_MS, hour = 24;
  if (valid) {
    hour = Number(valid[2].slice(0, 2));
    for (let k = 0; k < 4; k++) {
      const c = issueDayMs - k * DAY_MS;
      if (new Date(c).getUTCDate() === Number(valid[1])) { validDayMs = c; break; }
    }
  }
  const validMs = validDayMs + hour * 3600000;
  const regions = [];
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i];
    if (/^I[A-Z]*\.|^II\./.test(line)) break;     // IA. (H-alpha plages) or II. (returning regions)
    const m = ROW.exec(line);
    if (!m) continue;
    const lat = (m[2] === 'N' ? 1 : -1) * Number(m[3]);
    const offset = (m[4] === 'W' ? 1 : -1) * Number(m[5]);
    // Lo is printed 000 to 360; 360 is longitude 0.
    regions.push({ n: Number(m[1]), lat: lat, lo: Number(m[6]) % 360, area: Number(m[7]), offset: offset });
  }
  return {
    issued: new Date(issuedMs).toISOString(),
    valid: isoDay(validDayMs),
    validMs: validMs,
    regions: regions,
  };
}

/**
 * Carrington longitude of the central meridian seen from Earth, from the regions of one SRS:
 * each region gives Lo - offset (offset west positive). Returns the circular mean, or null when
 * there are no regions.
 */
export function centralMeridian(regions) {
  if (!regions.length) return null;
  let s = 0, c = 0;
  for (const r of regions) { const l = (r.lo - r.offset) * DEG; s += Math.sin(l); c += Math.cos(l); }
  const mean = Math.atan2(s, c) / DEG;
  return (mean + 360) % 360;
}

/** Compact row stored in data/sunspots/YYYY.json: [region number, latitude, Carrington longitude, area]. */
export function packRegion(r) { return [r.n, r.lat, r.lo, r.area]; }
export function unpackRegion(a) { return { n: a[0], lat: a[1], lo: a[2], area: a[3] }; }

/** How many days before the simulation time a list may be used when no nearer one is stored. */
export const MAX_LIST_AGE_DAYS = 7;

/**
 * The SRS whose locations are valid nearest to `ms` (UTC milliseconds): lists are valid at 24:00
 * UTC of their day. `days` maps YYYY-MM-DD (the valid day) to packed rows. When the nearest day
 * has no list, the day before or after is used, then the latest list up to MAX_LIST_AGE_DAYS
 * before: the archive has gaps, and the newest reports reach it a day or two late, so the model's
 * present would otherwise show no spots. Returns { day, offsetHours (simulation time minus the
 * list's valid time), regions } or null.
 */
export function listFor(days, ms, maxAgeDays) {
  const maxAge = maxAgeDays === undefined ? MAX_LIST_AGE_DAYS : maxAgeDays;
  // The list of day D is valid at the start of D + 1: the nearest one is D = round(ms / day) - 1.
  const nearest = Math.round(ms / DAY_MS) * DAY_MS - DAY_MS;
  const tries = [0, -DAY_MS, DAY_MS];
  for (let k = 2; k <= maxAge; k++) tries.push(-k * DAY_MS);
  for (const t of tries) {
    const key = isoDay(nearest + t);
    if (days[key]) {
      return { day: key, offsetHours: (ms - (nearest + t + DAY_MS)) / 3600000, regions: days[key].map(unpackRegion) };
    }
  }
  return null;
}

/** Years whose files are needed to pick the list for `ms` (a neighbouring or older list can be in another year). */
export function yearsFor(ms) {
  const y = [];
  for (const t of [-(MAX_LIST_AGE_DAYS + 1) * DAY_MS, 0, DAY_MS]) {
    const year = new Date(ms + t).getUTCFullYear();
    if (y.indexOf(year) < 0) y.push(year);
  }
  return y;
}

/**
 * Angular radius (degrees, seen from the Sun's centre) of a spherical cap whose area is `area`
 * millionths of the solar hemisphere: a cap of angular radius t covers 2 pi R^2 (1 - cos t), and a
 * hemisphere 2 pi R^2, so cos t = 1 - area * 1e-6.
 */
export function capRadiusDeg(area) {
  return Math.acos(1 - Math.max(0, area) * 1e-6) / DEG;
}

/** Texture coordinates of a Carrington longitude and latitude in the model's map layout (see top). */
export function carringtonToUv(lo, lat) {
  const u = (((0.5 + lo / 360) % 1) + 1) % 1;
  return { u: u, v: 0.5 + lat / 180 };
}

export const PHOTOSPHERE_COLOR = '#ffffff';
export const PENUMBRA_COLOR = '#a8743c';
export const UMBRA_COLOR = '#3b210c';
/** Fraction of a drawn spot's radius that is umbra (a display choice, not a measured ratio). */
export const UMBRA_RADIUS_FRACTION = 0.45;

/**
 * Draw the regions on a 2D canvas context of `width` x `height` (an equirectangular map in the
 * model's layout). Each group is drawn as one round spot with the group's total area, at the
 * group's position; a spot near a map edge is drawn on both sides. A spot is stretched east-west
 * by 1 / cos(latitude), as a circle on the sphere is on this projection. `minRadiusPx` keeps the
 * smallest groups visible. Returns the number of spots drawn.
 */
export function drawSunspotMap(g, width, height, regions, minRadiusPx) {
  const minR = minRadiusPx === undefined ? 3 : minRadiusPx;
  g.fillStyle = PHOTOSPHERE_COLOR;
  g.fillRect(0, 0, width, height);
  let drawn = 0;
  for (const r of regions) {
    const uv = carringtonToUv(r.lo, r.lat);
    const x = uv.u * width, y = (1 - uv.v) * height;
    const t = capRadiusDeg(r.area);
    const ry = Math.max(minR, t / 180 * height);
    const rx = Math.max(minR, (t / 360 * width) / Math.max(0.05, Math.cos(r.lat * DEG)));
    for (const dx of [0, -width, width]) {
      const cx = x + dx;
      if (cx + rx < 0 || cx - rx > width) continue;
      g.fillStyle = PENUMBRA_COLOR;
      g.beginPath(); g.ellipse(cx, y, rx, ry, 0, 0, 2 * Math.PI); g.fill();
      g.fillStyle = UMBRA_COLOR;
      g.beginPath(); g.ellipse(cx, y, rx * UMBRA_RADIUS_FRACTION, ry * UMBRA_RADIUS_FRACTION, 0, 0, 2 * Math.PI); g.fill();
    }
    drawn++;
  }
  return drawn;
}

/**
 * Terminal text for the list shown at `ms`, from the index of data/sunspots/ and the picked list
 * (or null). Terminal replies stay in English (PROJECT.md, "Languages").
 */
export function describeSunspots(index, list, ms) {
  if (list) {
    const n = list.regions.length;
    const age = list.offsetHours >= 36 ? ' (' + (list.offsetHours / 24).toFixed(1) + ' days before the simulation time: no newer list is stored)' : '';
    return 'NOAA/USAF Solar Region Summary for ' + list.day + ' 24:00 UTC' + age + ': ' +
      (n === 0 ? 'no numbered sunspot groups.' : n + ' sunspot group' + (n === 1 ? '' : 's') + '.');
  }
  const day = isoDay(ms);
  if (index && (day < index.first || day > index.last)) {
    return 'No Solar Region Summary for ' + day + ': the stored lists cover ' + index.first + ' to ' + index.last + '.';
  }
  return 'No Solar Region Summary for ' + day + ' in the stored lists.';
}
