// The "Moons without tabulated states" section of data/horizons/PROVENANCE.md (issue #87).
//
// Written by scripts/fetch-horizons.mjs with the rest of PROVENANCE.md and by
// scripts/verify-moons.mjs --write; verify-moons.mjs checks that the file holds exactly this text,
// so the stated poles, tolerance and windows cannot drift from the data files.

const TITLE = '## Moons without tabulated states';

const jdToDate = (jd) => new Date((jd - 2440587.5) * 86400000).toISOString().slice(0, 10);
const days = (d) => (d >= 0 ? '+' : '−') + Math.abs(d).toFixed(1);

/**
 * @param {object} a
 * @param {object[]} a.moons       moons.json moons
 * @param {object|null} a.poles    poles.json
 * @param {object|null} a.validation moon-validation.json
 * @param {number} a.epochJd       elements epoch (JD TDB)
 * @param {number} a.fitHalfSpanDays span of the mean-longitude fit either side of the epoch
 * @returns {string[]} lines, starting with the section title and ending with an empty line
 */
export function moonProvenanceLines({ moons: allMoons, poles, validation, epochJd, fitHalfSpanDays }) {
  const moons = allMoons.filter((moon) => !['Io', 'Europa', 'Ganymede', 'Callisto'].includes(moon.name));
  const lines = [TITLE, ''];
  lines.push(`The moons in this section use a two-body orbit. See [Galilean ephemerides](../../docs/galilean-orbits.md) for Io, Europa, Ganymede and Callisto. Osculating elements come from Horizons at JD ${epochJd} TDB (${jdToDate(epochJd)}), relative to the parent's body equator and node of date (REF_PLANE=BODY). The mean-longitude rate is fitted to Horizons elements ${fitHalfSpanDays} days either side of that epoch.`, '');
  lines.push('| Moon | Horizons target | Center | Source | Frame | Fitted mean-longitude rate (deg/d) |');
  lines.push('| --- | --- | --- | --- | --- | --- |');
  for (const m of moons) lines.push(`| ${m.name} | ${m.target.name} | ${m.center.name} | ${m.target.source || ''} | ${m.frame} | ${m.meanLongitudeRate.value.toFixed(6)} |`);
  lines.push('', 'Queries and the sampled elements are stored in [moons.json](moons.json).', '');

  if (!poles) {
    lines.push('The parent pole orientation is not available (no poles.json): these orbits are placed in the parent\'s displayed equatorial plane and labeled approximate at every date.', '');
    return lines;
  }
  lines.push('### Parent poles', '');
  lines.push(`The model rotates each moon's position and orbit from the parent's body equator of date to the ecliptic of J2000.0 with the pole Horizons uses for REF_PLANE=BODY. In the Horizons manual (${poles.frameDefinition.url}, section "Body equator and node of date", retrieved ${poles.frameDefinition.retrieved.slice(0, 10)}) that frame has its z axis along the body's spin pole in ICRF coordinates, from the IAU Working Group on Cartographic Coordinates and Rotational Elements models, and its x axis along the node of the body's equator on the ICRF equator. The manual's text is quoted in poles.json.`, '');
  lines.push(`The pole is measured, not typed: for one moon of each parent, Horizons states in the body frame (REF_PLANE=BODY) and in ICRF (REF_PLANE=FRAME) at the same instants, every ${poles.parents[0].step} from ${jdToDate(poles.parents[0].samples[0][0])} to ${jdToDate(poles.parents[0].samples[poles.parents[0].samples.length - 1][0])}, give the rotation between the frames; its z axis is the pole. A straight line in time is fitted to the pole's right ascension and declination. The ecliptic of J2000.0 is the ICRF rotated about its x axis by ${poles.ecliptic.obliquityArcsec} arcseconds (same manual page). Stored in [poles.json](poles.json) with both query URLs per parent.`, '');
  lines.push('| Parent | Measured with | RA at J2000.0 (deg) | RA rate (deg/day) | Dec at J2000.0 (deg) | Dec rate (deg/day) | Largest fit residual (deg) |');
  lines.push('| --- | --- | --- | --- | --- | --- | --- |');
  for (const p of poles.parents) {
    const f = p.fit;
    lines.push(`| ${p.parent} | ${p.via.name}, ${p.via.source} | ${f.ra0Deg} | ${f.raRateDegPerDay} | ${f.dec0Deg} | ${f.decRateDegPerDay} | ${Math.max(f.raMaxResidualDeg, f.decMaxResidualDeg)} |`);
  }
  lines.push('');

  if (!validation) {
    lines.push('No validation windows (no moon-validation.json): these positions are labeled approximate at every date.', '');
    return lines;
  }
  lines.push('### Validation windows', '');
  lines.push(`Tolerance: ${validation.tolerance.text}. ${validation.method} The positions were retrieved ${validation.reference.retrieved.slice(0, 10)} (${validation.reference.file}); \`node scripts/verify-moons.mjs\` (part of \`pnpm test\`) recomputes the windows and prints the errors at 14 dates from 2000 to 2031. Inside its window a moon is labeled validated; at every other date it is labeled approximate.`, '');
  lines.push('| Moon | Window (TDB) | Days from the epoch | Largest error inside (km) | Largest error inside (fraction of distance) |');
  lines.push('| --- | --- | --- | --- | --- |');
  for (const m of moons) {
    const w = validation.moons[m.name];
    if (!w) { lines.push(`| ${m.name} | none | | | |`); continue; }
    const edge = (lim) => (lim ? ' (end of samples)' : '');
    lines.push(`| ${m.name} | ${jdToDate(w.startJdTdb)} to ${jdToDate(w.stopJdTdb)} | ${days(w.startJdTdb - epochJd)}${edge(w.limitedBySamples.start)} to ${days(w.stopJdTdb - epochJd)}${edge(w.limitedBySamples.stop)} | ${w.maxErrorKm} | ${(w.maxErrorFraction * 100).toFixed(2)} % |`);
  }
  lines.push('');
  return lines;
}

/** Replace the moon section of a PROVENANCE.md text (up to the next "## " heading). */
export function replaceMoonSection(markdown, lines) {
  const start = markdown.indexOf(TITLE);
  if (start < 0) throw new Error('PROVENANCE.md has no moon section');
  const next = markdown.indexOf('\n## ', start + TITLE.length);
  const end = next < 0 ? markdown.length : next + 1;
  return markdown.slice(0, start) + lines.join('\n') + '\n' + markdown.slice(end);
}

/** The moon section as it stands in a PROVENANCE.md text. */
export function currentMoonSection(markdown) {
  const start = markdown.indexOf(TITLE);
  if (start < 0) return null;
  const next = markdown.indexOf('\n## ', start + TITLE.length);
  return markdown.slice(start, next < 0 ? markdown.length : next + 1);
}
