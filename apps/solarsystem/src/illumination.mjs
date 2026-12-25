// Sunlight geometry for the Solar System model (issue #28).
//
// Pure functions with no Three.js dependency, shared by the browser bundle (src/astra.js,
// src/model_constructor.js) and the Node test (scripts/verify-illumination.mjs).
//
// Conventions (same as src/ephemeris.mjs)
//   - Time argument: Julian Date in TDB.
//   - Positions in au, ecliptic of J2000.0. Heliocentric means relative to the Sun's center
//     (Horizons 500@10), which is the origin of the scene.
//   - All quantities are geometric: no light-time or aberration correction.
//
// The rendered lighting uses one point light placed at the Sun's center (sunScenePosition), so
// the day side, terminator and phase of every body come from the same model positions that are
// evaluated here. These functions compute the same geometry as numbers, for the Scientific skin
// and for the comparison against JPL Horizons and USNO phase times.

const RAD = Math.PI / 180;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => Math.sqrt(dot(a, a));

/** The Sun's center in the heliocentric ecliptic frame: the origin, by definition of the data. */
export const SUN_HELIOCENTRIC = Object.freeze([0, 0, 0]);

/**
 * Where the scene's sunlight must be: the Sun's center, converted with the same mapping as body
 * positions (`toScene` from src/ephemeris.mjs and the au-to-scene factor).
 */
export function sunScenePosition(toScene, sceneUnitsPerAu) {
  const p = toScene(SUN_HELIOCENTRIC);
  return [p[0] * sceneUnitsPerAu, p[1] * sceneUnitsPerAu, p[2] * sceneUnitsPerAu];
}

/** Name of the body a data file is relative to, e.g. "Earth (399)" -> "Earth"; "Sun (10)" -> "Sun". */
export function centerBodyName(data) {
  return data.center.name.replace(/\s*\(.*\)\s*$/, '');
}

/**
 * Heliocentric position (au, ecliptic J2000) of a body at jdTdb from the loaded ephemerides.
 *
 * Bodies tabulated relative to the Sun are used as they are. A body tabulated relative to another
 * body (the Moon, relative to Earth) is added to that body's heliocentric position at the same
 * instant. Moons that only have two-body elements in their parent's equator frame are not in the
 * ecliptic frame; for them the parent's position is returned with `parentOnly: true`.
 *
 * @returns {{r:number[], modes:string[], parentOnly:boolean, via:string[]}|null}
 */
export function heliocentricState(eph, name, jdTdb, depth = 0) {
  if (name === 'Sun') return { r: SUN_HELIOCENTRIC.slice(), modes: [], parentOnly: false, via: [] };
  const body = eph.bodies[name];
  if (!body || depth > 4) return null;
  const d = body.data;
  const center = centerBodyName(d);
  if (d.kind !== 'tabulated-state-vectors' && d.kind !== 'galilean-state-vectors') {
    const parent = heliocentricState(eph, center, jdTdb, depth + 1);
    if (!parent) return null;
    return { r: parent.r, modes: parent.modes.concat('approximate'), parentOnly: true, via: [center].concat(parent.via) };
  }
  const st = body.stateAt(jdTdb);
  if (d.center.command === '500@10') return { r: st.r, modes: [st.mode], parentOnly: false, via: [] };
  const parent = heliocentricState(eph, center, jdTdb, depth + 1);
  if (!parent) return null;
  return { r: add(parent.r, st.r), modes: parent.modes.concat(st.mode), parentOnly: parent.parentOnly, via: [center].concat(parent.via) };
}

/** Unit vector from a body toward the Sun's center. */
export function sunDirection(rHelio) {
  const s = sub(SUN_HELIOCENTRIC, rHelio);
  const n = norm(s);
  return [s[0] / n, s[1] / n, s[2] / n];
}

/**
 * Phase angle in degrees: the Sun–target–observer angle at the target (Horizons "S-T-O").
 * Any frame works if all three positions are in it (au or scene units).
 * Returns null when the angle is undefined: the target is at the Sun's center (the Sun itself,
 * which is the light source and has no phase) or at the observer's position.
 */
export function phaseAngle(target, observer, sun = SUN_HELIOCENTRIC) {
  const toSun = sub(sun, target), toObs = sub(observer, target);
  const d = norm(toSun) * norm(toObs);
  if (!(d > 0)) return null;
  const c = dot(toSun, toObs) / d;
  return Math.acos(Math.max(-1, Math.min(1, c))) / RAD;
}

/**
 * Illuminated fraction of a sphere's apparent disk at phase angle `alphaDeg`: (1 + cos α) / 2.
 * This is the ratio of the lit area of the disk to the whole disk for a sphere lit by a distant
 * point source, which is the geometry the renderer draws.
 */
export function illuminatedFraction(alphaDeg) {
  return (1 + Math.cos(alphaDeg * RAD)) / 2;
}

/**
 * Sunlight irradiance relative to its value at 1 au (inverse-square law), from the physical
 * heliocentric distance in au. The renderer does not scale brightness with this value: it shows
 * every body with the same light intensity (a visually normalized presentation).
 */
export function relativeIrradiance(rHelio) {
  const d = norm(rHelio);
  return 1 / (d * d);
}

/** Ecliptic longitude (degrees, 0..360) of a vector in the ecliptic J2000 frame. */
export function eclipticLongitude(v) {
  return ((Math.atan2(v[1], v[0]) / RAD) % 360 + 360) % 360;
}

/**
 * Geocentric ecliptic longitude of the Moon minus that of the Sun, in degrees (0..360), from
 * model positions: 0 at New Moon, 90 at First Quarter, 180 at Full Moon, 270 at Last Quarter.
 */
export function moonSunLongitudeDifference(eph, jdTdb) {
  const moonGeo = eph.bodies.Moon.stateAt(jdTdb).r;
  const earth = eph.bodies.Earth.stateAt(jdTdb).r;
  const sunGeo = sub(SUN_HELIOCENTRIC, earth);
  return ((eclipticLongitude(moonGeo) - eclipticLongitude(sunGeo)) % 360 + 360) % 360;
}

/**
 * Phase of `target` seen from `observer` at jdTdb, from model positions. Null when it is
 * undefined (no data, an approximate moon, or the target is the Sun).
 * @returns {{phaseAngle:number, illuminated:number, irradiance:number, approximate:boolean}|null}
 */
export function phaseFromBody(eph, target, observer, jdTdb) {
  const t = heliocentricState(eph, target, jdTdb);
  const o = heliocentricState(eph, observer, jdTdb);
  if (!t || !o || t.parentOnly) return null;
  const alpha = phaseAngle(t.r, o.r);
  if (alpha === null) return null;
  return {
    phaseAngle: alpha,
    illuminated: illuminatedFraction(alpha),
    irradiance: relativeIrradiance(t.r),
    approximate: t.modes.concat(o.modes).some((m) => m !== 'tabulated') || o.parentOnly,
  };
}

/**
 * Data status of a body's position at jdTdb, following its chain of centers to the Sun (for
 * the Moon: Moon -> Earth -> Sun; for Io: Io -> Jupiter -> Sun), so that a phase computed from
 * it can be labelled (SOLAR-SYSTEM-MODEL.md: label approximate values).
 *   status 'tabulated'    every link interpolated from Horizons tables inside their coverage
 *   status 'validated'    some link is a moon's two-body orbit inside its validation window
 *                         (within the tolerance of Horizons positions there, issue #87), none approximate
 *   status 'approximate'  some link is a two-body extrapolation outside coverage, or a moon's
 *                         two-body orbit outside its validation window
 *   status 'unknown'      not an ephemeris body (or the data are not loaded): no data status
 * The Sun is the frame origin and counts as tabulated.
 * @returns {{status:string, notes:string[]}}
 */
export function positionStatus(eph, name, jdTdb) {
  if (name === 'Sun') return { status: 'tabulated', notes: [] };
  if (!eph) return { status: 'unknown', notes: ['ephemeris data not loaded'] };
  const notes = [];
  let approximate = false;
  let n = name;
  for (let guard = 0; n !== 'Sun' && guard < 5; guard++) {
    const b = eph.bodies[n];
    if (!b) return { status: 'unknown', notes: [`${n}: no ephemeris data`] };
    const mode = b.stateAt(jdTdb).mode;
    if (mode === 'extrapolated') notes.push(`${n}: outside data coverage, two-body extrapolation`);
    else if (mode === 'approximate') { approximate = true; notes.push(`${n}: two-body orbit from Horizons elements at one epoch, outside its validation window`); }
    else if (mode === 'validated') notes.push(`${n}: two-body orbit from Horizons elements, inside its validation window`);
    if (mode === 'extrapolated') approximate = true;
    n = centerBodyName(b.data);
  }
  if (n !== 'Sun') return { status: 'unknown', notes: [`${name}: position chain does not reach the Sun`] };
  return { status: approximate ? 'approximate' : notes.length ? 'validated' : 'tabulated', notes };
}

/** Combined status of several bodies' positions (target and observer of a phase). */
export function combinedPositionStatus(statuses) {
  // A shared link (the Moon's position goes through Earth's) is listed once.
  const notes = [...new Set(statuses.flatMap((s) => s.notes))];
  const status = statuses.some((s) => s.status === 'unknown') ? 'unknown'
    : statuses.some((s) => s.status === 'approximate') ? 'approximate'
      : statuses.some((s) => s.status === 'validated') ? 'validated' : 'tabulated';
  return { status, notes };
}

/** Text qualifying a phase computed from positions with this combined status. */
export function phaseQualifier(st) {
  if (st.status === 'tabulated') return 'from JPL Horizons positions (interpolated tables).';
  if (st.status === 'validated') return 'from JPL Horizons positions and data checked against them: ' + st.notes.join('; ') + '.';
  if (st.status === 'approximate') return 'APPROXIMATE, not validated: ' + st.notes.join('; ') + '.';
  return 'from scene positions only, not validated: ' + (st.notes.join('; ') || 'no data status') + '.';
}
