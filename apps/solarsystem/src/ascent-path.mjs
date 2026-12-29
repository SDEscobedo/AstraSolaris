// The path of Artemis II from its pad, from NASA AROW's snapshots (docs/launch-pad.md, "Artemis II flight replay").
import { EARTH_E2 } from './earth-shape.mjs';
// Pure functions: no three.js. In: Earth-centered positions and velocities, km and km/s, axes ECLIPJ2000. Out: meters
// east, north and up of the vehicle's place on the pad, on the turning Earth.

/** Turn of the Earth, rad/s. */
export const EARTH_RATE = 7.2921159e-5;
/** AROW's last position on the pad. */
const PAD_MS = Date.parse('2026-04-01T22:30:31.875Z'), PAD_KM = [304.0103849936, 6341.3128368111, 560.5785325048];
const RAD = Math.PI / 180, OBLIQUITY = 23.4392911 * RAD;

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.sqrt(dot(a, a)); return a.map((v) => v / l); };
/** Turned about a unit vector. */
function turn(k, angle, v) {
  const c = Math.cos(angle), s = Math.sin(angle), x = cross(k, v), d = dot(k, v) * (1 - c);
  return v.map((p, i) => p * c + x[i] * s + k[i] * d);
}
/**
 * The Earth's pole on the launch day, by the IAU 1976 precession: 0.15° from the pole of 2000. About the pole of 2000
 * the pad would be 0.37 km off after the five minutes between its last position and the first one in flight.
 */
export const POLE = (() => {
  const T = 0.2625, theta = 2004.3109 * T / 3600 * RAD, zeta = 2306.2181 * T / 3600 * RAD;
  const x = Math.sin(theta) * Math.cos(zeta), y = -Math.sin(theta) * Math.sin(zeta), z = Math.cos(theta);
  return [x, y * Math.cos(OBLIQUITY) + z * Math.sin(OBLIQUITY), -y * Math.sin(OBLIQUITY) + z * Math.cos(OBLIQUITY)];
})();
/** Axes at the pad: up is square to the flattened Earth. */
const AXES = (() => {
  const sine = dot(unit(PAD_KM), POLE), latitude = Math.atan(sine / Math.sqrt(1 - sine * sine) / (1 - EARTH_E2));
  const out = unit(PAD_KM.map((v, i) => v - POLE[i] * dot(PAD_KM, POLE))), up = out.map((v, i) => Math.cos(latitude) * v + Math.sin(latitude) * POLE[i]);
  const east = unit(cross(POLE, up));
  return [east, cross(up, east), up];
})();

/** Place, m, and velocity over the ground, m/s, of a snapshot { ms, r, v }. */
export function fromPad({ ms, r, v }) {
  const back = -EARTH_RATE * (ms - PAD_MS) / 1000, spin = cross(POLE, r);
  const place = turn(POLE, back, r).map((x, i) => x - PAD_KM[i]), speed = turn(POLE, back, v.map((x, i) => x - EARTH_RATE * spin[i]));
  return { ms, p: AXES.map((a) => 1000 * dot(a, place)), v: AXES.map((a) => 1000 * dot(a, speed)) };
}

/**
 * The point at an earlier time ms, on the way back from a snapshot { ms, r, v } under gravity and an even push, m/s²,
 * along the unit vector nose. Where the boosters leave, between two snapshots a minute apart, the push drops at once.
 */
export function backFrom(snapshot, nose, push, ms) {
  const t = (snapshot.ms - ms) / 1000, { r, v } = snapshot, middle = r.map((x, i) => x - v[i] * t / 2), pull = -398600.4418 / dot(middle, middle) ** 1.5;
  const a = middle.map((x, i) => pull * x + push / 1000 * nose[i]);
  return fromPad({ ms, r: r.map((x, i) => x - v[i] * t + a[i] * t * t / 2), v: v.map((x, i) => x - a[i] * t) });
}

/** Path through snapshots and earlier points { ms, p, v }: cubic between them, with their velocities. Returns the place at a time. */
export function ascentPath(points) {
  return (ms) => {
    let i = 0;
    while (i < points.length - 2 && ms >= points[i + 1].ms) i++;
    const a = points[i], b = points[i + 1], T = (b.ms - a.ms) / 1000, u = Math.min(1, Math.max(0, (ms - a.ms) / (b.ms - a.ms))), w = 1 - u;
    return a.p.map((p, k) => {
      // From rest sideways, off the tower: a power of the time that never swings back.
      const way = b.p[k] - p, power = b.v[k] * T / way;
      if (k < 2 && a.v[k] === 0 && power > 1) return p + way * u ** power;
      return p * (1 + 2 * u) * w * w + b.p[k] * u * u * (3 - 2 * u) + T * u * w * (a.v[k] * w - b.v[k] * u);
    });
  };
}
