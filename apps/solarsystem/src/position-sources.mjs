// Where each displayed body's position comes from at one instant (issue #45).
//
// The simulation panel and the terminal `date` command both describe the data behind the
// positions on screen. They take the wording from here, so they cannot disagree, and the
// approximate bodies are named instead of being covered by a general "JPL Horizons tables".
// SOLAR-SYSTEM-MODEL.md: Scientific mode must expose data provenance and active approximations.
//
// Pure functions of the loaded ephemerides (src/ephemeris.mjs); no DOM or three.js.

/**
 * Sort body names by the sampling mode their own position uses at jdTdb.
 *   tabulated     interpolated from JPL Horizons state tables inside their coverage
 *   extrapolated  two-body propagation from the nearest table boundary (outside coverage)
 *   validated     two-body orbit from Horizons osculating elements, inside the window where it
 *                 was checked against Horizons positions (issue #87, moon-validation.json)
 *   approximate   the same orbit at any other date
 *   missing       no ephemeris data (the scene hides these bodies)
 * Names keep their input order within each group.
 * @returns {{tabulated:string[], extrapolated:string[], validated:string[], approximate:string[], missing:string[]}}
 */
export function positionSources(eph, names, jdTdb) {
  const out = { tabulated: [], extrapolated: [], validated: [], approximate: [], missing: [] };
  for (const name of names) {
    const body = eph && eph.bodies[name];
    if (!body) { out.missing.push(name); continue; }
    const mode = body.stateAt(jdTdb).mode;
    (out[mode] || out.missing).push(name);
  }
  return out;
}

/** Distinct Horizons ephemeris sources (e.g. DE441, mar099) of the named tabulated bodies. */
function tableSources(eph, names) {
  return [...new Set(names.map((n) => eph.bodies[n].data.target.source).filter(Boolean))];
}

const list = (names) => names.join(', ');

/**
 * Data status of the displayed positions at jdTdb, as text for the interface.
 *   state     'covered'      every displayed body from Horizons tables inside coverage, or a
 *                            moon orbit inside its validation window
 *             'mixed'        inside coverage, but some bodies approximate or without data
 *             'approximate'  outside coverage: tabulated bodies are extrapolated
 *   status    full text, every group named (Scientific panel)
 *   brief     plain-language text (Normal panel)
 *   briefParts the same as message ids and values, for the Spanish interface (model-i18n.mjs)
 *   line      text for the terminal `date` command (bodies without data counted, not listed)
 * @param names  bodies placed from the ephemerides in the scene
 */
export function describePositionSources(eph, names, jdTdb) {
  const s = positionSources(eph, names, jdTdb);
  const c = eph.manifest.coverage;
  const covered = c.start + ' to ' + c.stop + ' ' + c.timeScale;
  const outside = s.extrapolated.length > 0;
  const side = jdTdb < c.startJdTdb ? c.start : c.stop;
  const tables = 'JPL Horizons tables (' + list(tableSources(eph, s.tabulated)) + ', covered ' + covered + ')';
  const extrapolated = 'APPROXIMATE (two-body extrapolation from the Horizons state at ' + side
    + ', not validated; errors grow with distance from the coverage boundary): ' + list(s.extrapolated) + '.';
  const approximate = 'APPROXIMATE at this date (two-body orbit from Horizons elements at one epoch, outside its validation window): '
    + list(s.approximate) + '.';
  const tol = eph.moonValidation ? eph.moonValidation.tolerance.fractionOfDistance * 100 : null;
  const validated = 'Two-body orbit from Horizons elements, within ' + tol + ' % of Horizons positions at this date (validation window): '
    + list(s.validated) + '.';
  const hidden = 'No ephemeris data (hidden): ' + list(s.missing) + '.';

  const status = [], brief = [], line = [], briefParts = [];
  if (outside) {
    status.push('Outside data coverage (' + covered + ').', extrapolated);
    brief.push('Approximate positions: this date is outside the data (' + c.start + ' to ' + c.stop + ').');
    briefParts.push({ id: 'briefOutside', vars: { start: c.start, stop: c.stop } });
    line.push('OUTSIDE DATA COVERAGE (' + covered + '). ' + extrapolated);
  }
  if (s.tabulated.length) {
    status.push('From ' + tables + ', interpolated at this instant: ' + list(s.tabulated) + '.');
    line.push('Positions from ' + tables + ': ' + list(s.tabulated) + '.');
    const galilean = s.tabulated.filter((name) => eph.bodies[name].data.kind === 'galilean-state-vectors');
    if (galilean.length) {
      const detail = 'Four-node Hermite interpolation of Galilean states, within 6 km at off-grid checks: ' + list(galilean) + '.';
      status.push(detail);
      line.push(detail);
    }
  }
  if (s.validated.length) {
    status.push(validated);
    line.push(validated);
  }
  if (s.approximate.length) {
    status.push(approximate);
    line.push(approximate);
  }
  if (!outside) {
    brief.push(s.approximate.length === 0 ? 'Positions from NASA JPL Horizons data.'
      : s.tabulated.length === 0 ? 'Approximate positions: ' + list(s.approximate) + '.'
      : 'Positions from NASA JPL Horizons data. Approximate: ' + list(s.approximate) + '.');
    briefParts.push(s.approximate.length === 0 ? { id: 'briefHorizons', vars: {} }
      : s.tabulated.length === 0 ? { id: 'briefApproxOnly', vars: { list: s.approximate.slice() } }
      : { id: 'briefHorizonsApprox', vars: { list: s.approximate.slice() } });
  } else if (s.approximate.length) {
    brief.push('Approximate at this date: ' + list(s.approximate) + '.');
    briefParts.push({ id: 'briefApproxAtDate', vars: { list: s.approximate.slice() } });
  }
  if (s.missing.length) {
    status.push(hidden);
    brief.push('No position data for: ' + list(s.missing) + ' (hidden).');
    briefParts.push({ id: 'briefMissing', vars: { list: s.missing.slice() } });
    line.push(s.missing.length + ' bod' + (s.missing.length === 1 ? 'y' : 'ies') + ' without ephemeris data hidden.');
  }

  const state = outside ? 'approximate' : (s.approximate.length || s.missing.length) ? 'mixed' : 'covered';
  return { state, status: status.join(' '), brief: brief.join(' '), briefParts, line: line.join(' '), sources: s };
}

const bodyName = (horizonsName) => horizonsName.replace(/\s*\(.*\)\s*$/, '');

/**
 * Origin of a body's displayed position, as the scene actually uses it (issue #46).
 *
 * The scene adds each body's state to the displayed position of the body it is relative to.
 * Jupiter, Saturn, Uranus and Neptune are drawn at their system barycenters, so a moon
 * whose data are relative to the parent's body center (e.g. Io, 500@599) is placed about the
 * parent's system barycenter (Jupiter Barycenter, 5) in the scene. The center–barycenter offset
 * of the parent is not modeled. Pluto is drawn at its own center (issue #140), offset from the Pluto
 * system barycenter at which its group sits (issue #166), so Charon's origin is Pluto's center. For
 * every other body the data origin is the scene origin.
 *
 * @returns {{origin:string, dataOrigin:string, barycentric:boolean, parent:string|null}|null}
 *   origin      origin used in the scene, as a Horizons name (e.g. "Jupiter Barycenter (5)")
 *   dataOrigin  origin of the data (Horizons center name, e.g. "Jupiter (599)")
 *   barycentric true when the two differ because the parent is drawn at its barycenter
 *   parent      scene name of the parent body when barycentric (e.g. "Jupiter"), else null
 */
export function sceneOrigin(eph, name) {
  const body = eph && eph.bodies[name];
  if (!body) return null;
  const dataOrigin = body.data.center.name;
  const parentName = bodyName(dataOrigin);
  const parent = eph.bodies[parentName];
  if (parent && parent.data.point === 'system barycenter') {
    return { origin: parent.data.target.name, dataOrigin, barycentric: true, parent: parentName };
  }
  return { origin: dataOrigin, dataOrigin, barycentric: false, parent: null };
}

const jdDate = (jd) => new Date((jd - 2440587.5) * 86400000).toISOString().slice(0, 10);

/**
 * Data and frame text for a moon on a two-body element orbit (issue #87), for the Scientific
 * panel: where the elements come from, how they are rotated to the ecliptic and whether the date
 * is inside the moon's validation window. Null for any other body.
 * @returns {{data:string, frame:string}|null}
 */
export function describeElementMoon(eph, name, jdTdb, originText) {
  const body = eph && eph.bodies[name];
  if (!body || body.data.kind === 'tabulated-state-vectors' || !body.data.elements) return null;
  const d = body.data;
  const retrieved = d.retrieved || (eph.moonsMeta && eph.moonsMeta.retrieved);
  const head = name + ': ' + d.target.name + ' (' + d.target.source + '), relative to ' + originText
    + '. Two-body orbit from osculating elements at JD ' + d.epochJdTdb + ' TDB (' + d.frame + ')';
  const retrievedText = ' Retrieved ' + (retrieved ? String(retrieved).slice(0, 10) : 'date not recorded') + '.';
  if (!body.pole) {
    return {
      data: head + ', placed in the parent\'s displayed equatorial plane. Approximate at every date, not validated.' + retrievedText,
      frame: 'Frame: ' + d.frame + ' (parent pole not available)',
    };
  }
  const rotated = ', rotated to the ecliptic of J2000.0 with ' + body.pole.parent + '\'s pole as Horizons uses it.';
  const w = body.validation;
  const tol = eph.moonValidation ? eph.moonValidation.tolerance.fractionOfDistance * 100 : null;
  const span = w ? jdDate(w.startJdTdb) + ' to ' + jdDate(w.stopJdTdb) + ' TDB' : null;
  const mode = body.stateAt(jdTdb).mode;
  const status = mode === 'validated'
    ? ' Validated at this date: within ' + tol + ' % of Horizons positions from ' + span + '.'
    : w ? ' APPROXIMATE at this date: outside the window checked against Horizons (' + span + ', within ' + tol + ' %).'
      : ' APPROXIMATE at every date: no window met the tolerance.';
  return { data: head + rotated + status + retrievedText, frame: 'Frame: ecliptic of J2000.0 (elements in ' + d.frame + ', rotated with ' + body.pole.parent + '\'s pole)' };
}
