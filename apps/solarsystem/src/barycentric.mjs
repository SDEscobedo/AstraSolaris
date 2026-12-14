// Bodies drawn about the center of mass of their system (issue #166).
//
// Pluto's table is its body center (Horizons 999, issue #140) and Charon's elements are relative to
// that center. The Pluto system barycenter (Horizons 9) lies about 2,130 km from Pluto's center,
// outside Pluto. The scene puts Pluto's group, and its orbit line around the Sun, at the barycenter
// table, offsets Pluto from it by the difference of the two tables, and offsets Charon by the same
// amount. Pluto's and Charon's orbits about the barycenter are drawn as the paths the model gives
// them over one orbit of Charon. Pure functions on the loaded ephemerides (src/ephemeris.mjs);
// checked by scripts/verify-barycentric.mjs. Positions are in au, ecliptic of J2000.0.

/**
 * `barycenter`: tabulated heliocentric table of the system barycenter. `label`: name of the orbit
 * line around the Sun in the scene, OrbitOf + label (see ORBIT_BODIES in src/commands.mjs).
 * `moons`: element moons relative to the body's center, drawn about the barycenter.
 */
export const BARYCENTRIC_SYSTEMS = {
  Pluto: { barycenter: 'PlutoBarycenter', label: 'Pluto-Charon barycenter', moons: ['Charon'] }
};

const TABULATED = 'tabulated';
const ZERO = [0, 0, 0];

export function sub3(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
export function add3(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }

/**
 * Offset of the body's center from its system barycenter at jd (TDB): its own table minus the
 * barycenter table, both relative to the Sun's center. Outside the coverage of either table, where
 * each is a separate two-body extrapolation, the difference is not meaningful and the result is
 * null: the scene then draws the body at the barycenter (labelled approximate, as every
 * extrapolated position).
 */
export function barycenterOffset(eph, name, jd) {
  const cfg = BARYCENTRIC_SYSTEMS[name];
  const own = eph.bodies[name];
  const bary = cfg ? eph.bodies[cfg.barycenter] : undefined;
  if (own === undefined || bary === undefined) return null;
  const b = own.stateAt(jd);
  const c = bary.stateAt(jd);
  if (b.mode !== TABULATED || c.mode !== TABULATED) return null;
  return sub3(b.r, c.r);
}

/**
 * Paths about the barycenter over one orbit of the first moon, centered on jd: `body` for the body
 * itself, `moons[name]` for each moon, with points + 1 vertices each (the last repeats the first
 * instant plus one period). `inside` is false when the offset is not available at some vertex; the
 * body's path is then a single point at the barycenter and each moon's path is its path about the
 * body. Returns null when the system or its first moon has no data.
 */
export function systemPaths(eph, name, jd, points) {
  const cfg = BARYCENTRIC_SYSTEMS[name];
  if (!cfg) return null;
  const moons = cfg.moons.filter(function (m) { return eph.bodies[m] !== undefined; });
  if (moons.length === 0) return null;
  const period = 2 * Math.PI / eph.bodies[moons[0]].elementsAt(jd).n;
  const out = { period: period, body: [], moons: {}, inside: true };
  moons.forEach(function (m) { out.moons[m] = []; });
  for (let k = 0; k <= points; k++) {
    const t = jd + period * (k / points - 0.5);
    const off = barycenterOffset(eph, name, t);
    if (off === null) out.inside = false;
    const o = off || ZERO;
    out.body.push(o);
    moons.forEach(function (m) { out.moons[m].push(add3(eph.bodies[m].stateAt(t).r, o)); });
  }
  if (!out.inside) out.body = [ZERO, ZERO];
  return out;
}

/** The system a moon is drawn about, by moon name (e.g. Charon -> Pluto), or null. */
export function barycentricParent(moon) {
  for (const name in BARYCENTRIC_SYSTEMS) {
    if (BARYCENTRIC_SYSTEMS[name].moons.indexOf(moon) >= 0) return name;
  }
  return null;
}
