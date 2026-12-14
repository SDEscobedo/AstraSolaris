// Issue #113. Reading the VizieR answer for the Yale Bright Star Catalogue (CDS V/50), shared by
// scripts/fetch-sky.mjs, which writes data/sky/bsc5.json, and scripts/verify-sky.mjs, which checks it.

export const BSC_QUERY = 'https://vizier.idia.ac.za/viz-bin/asu-tsv?-source=V/50/catalog&-out.max=unlimited'
  + '&-out=HR,Name,HD,RAJ2000,DEJ2000,Vmag,pmRA,pmDE,SpType&-sort=HR';

/** Rows of a VizieR ASU TSV answer: header names, then one object per data line. */
export function parseAsuTsv(text) {
  const lines = text.split('\n');
  const meta = lines.filter((l) => l.startsWith('#'));
  const body = lines.filter((l) => l.length > 0 && !l.startsWith('#'));
  const names = body[0].split('\t');
  // body[1] holds the units and body[2] the dashes.
  const rows = body.slice(3).map((l) => {
    const cells = l.split('\t');
    const o = {};
    names.forEach((n, i) => { o[n] = cells[i] === undefined ? '' : cells[i]; });
    return o;
  });
  return { meta, names, rows };
}

/** "hh mm ss.s" to degrees. */
export function hmsToDeg(s) {
  const [h, m, sec] = s.trim().split(/\s+/).map(Number);
  return (h + m / 60 + sec / 3600) * 15;
}

/** "+dd mm ss" to degrees (the sign applies to the whole angle, also for -00). */
export function dmsToDeg(s) {
  const t = s.trim();
  const sign = t[0] === '-' ? -1 : 1;
  const [d, m, sec] = t.replace(/^[+-]/, '').split(/\s+/).map(Number);
  return sign * (d + m / 60 + sec / 3600);
}

/**
 * The catalogue's Name field (10 characters): Flamsteed number (bytes 1-3), Bayer letter (4-6),
 * Bayer superscript (7) and constellation (8-10), as in the catalogue's byte-by-byte description.
 */
export function parseName(name) {
  const n = name.padEnd(10, ' ');
  return {
    flamsteed: n.slice(0, 3).trim(),
    bayer: n.slice(3, 6).trim(),
    superscript: n.slice(6, 7).trim(),
    constellation: n.slice(7, 10).trim(),
  };
}

const round = (x, d) => Number(x.toFixed(d));

/** The star list of the JSON file from the parsed answer. Rows without a position are left out. */
export function buildStars(rows) {
  const stars = [];
  for (const r of rows) {
    if (!r.RAJ2000.trim() || !r.DEJ2000.trim() || !r.Vmag.trim()) continue;
    const nm = parseName(r.Name);
    stars.push([
      Number(r.HR),
      round(hmsToDeg(r.RAJ2000), 5),
      round(dmsToDeg(r.DEJ2000), 5),
      Number(r.Vmag),
      r.pmRA.trim() ? Number(r.pmRA) : 0,
      r.pmDE.trim() ? Number(r.pmDE) : 0,
      r.SpType.trim().charAt(0),
      nm.flamsteed, nm.bayer + nm.superscript, nm.constellation,
    ]);
  }
  return stars;
}

