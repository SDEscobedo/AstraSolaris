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
 *   approximate   two-body orbit from Horizons osculating elements at one epoch (every date)
 *   missing       no ephemeris data (the scene hides these bodies)
 * Names keep their input order within each group.
 * @returns {{tabulated:string[], extrapolated:string[], approximate:string[], missing:string[]}}
 */
export function positionSources(eph, names, jdTdb) {
  const out = { tabulated: [], extrapolated: [], approximate: [], missing: [] };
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
 *   state     'covered'      every displayed body from Horizons tables inside coverage
 *             'mixed'        inside coverage, but some bodies approximate or without data
 *             'approximate'  outside coverage: tabulated bodies are extrapolated
 *   status    full text, every group named (Scientific panel)
 *   brief     plain-language text (Normal panel)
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
  const approximate = 'APPROXIMATE at every date (two-body orbit from Horizons elements at one epoch, not validated): '
    + list(s.approximate) + '.';
  const hidden = 'No ephemeris data (hidden): ' + list(s.missing) + '.';

  const status = [], brief = [], line = [];
  if (outside) {
    status.push('Outside data coverage (' + covered + ').', extrapolated);
    brief.push('Approximate positions: this date is outside the data (' + c.start + ' to ' + c.stop + ').');
    line.push('OUTSIDE DATA COVERAGE (' + covered + '). ' + extrapolated);
  }
  if (s.tabulated.length) {
    status.push('From ' + tables + ', interpolated at this instant: ' + list(s.tabulated) + '.');
    line.push('Positions from ' + tables + ': ' + list(s.tabulated) + '.');
  }
  if (s.approximate.length) {
    status.push(approximate);
    line.push(approximate);
  }
  if (!outside) {
    brief.push(s.approximate.length === 0 ? 'Positions from NASA JPL Horizons data.'
      : s.tabulated.length === 0 ? 'Approximate positions: ' + list(s.approximate) + '.'
      : 'Positions from NASA JPL Horizons data. Approximate: ' + list(s.approximate) + '.');
  } else if (s.approximate.length) {
    brief.push('Approximate at every date: ' + list(s.approximate) + '.');
  }
  if (s.missing.length) {
    status.push(hidden);
    brief.push('No position data for: ' + list(s.missing) + ' (hidden).');
    line.push(s.missing.length + ' bod' + (s.missing.length === 1 ? 'y' : 'ies') + ' without ephemeris data hidden.');
  }

  const state = outside ? 'approximate' : (s.approximate.length || s.missing.length) ? 'mixed' : 'covered';
  return { state, status: status.join(' '), brief: brief.join(' '), line: line.join(' '), sources: s };
}

const bodyName = (horizonsName) => horizonsName.replace(/\s*\(.*\)\s*$/, '');

/**
 * Origin of a body's displayed position, as the scene actually uses it (issue #46).
 *
 * The scene adds each body's state to the displayed position of the body it is relative to.
 * Jupiter, Saturn, Uranus, Neptune and Pluto are drawn at their system barycenters, so a moon
 * whose data are relative to the parent's body center (e.g. Io, 500@599) is placed about the
 * parent's system barycenter (Jupiter Barycenter, 5) in the scene. The center–barycenter offset
 * of the parent is not modeled. For every other body the data origin is the scene origin.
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
