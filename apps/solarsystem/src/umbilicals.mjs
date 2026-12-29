/**
 * The arms that join the launcher's tower and deck to the rocket until the liftoff, and how they let go (docs/launch-pad.md,
 * "Umbilicals"). NASA's launcher model has none of them. Meters from the rocket's axis and the pad's surface: x east, y north,
 * z up. No three.js: the page and the checks in scripts/ use the same shapes and motions.
 *
 * Which arms there are, and their part of the rocket: NASA's fact sheet FS-2021-08-727-KSC. Which way they go and how long they
 * take: NASA's film of their release test of 2021 (KSC-20210819-MH-FMX01-0001), within about half a second. Shapes, hinges and
 * the places of the plates are estimated from that film and from NASA's photographs.
 */
import { shape, launcherVisit } from './launch-pad.mjs';

const FRAME = [0.30, 0.31, 0.31], PALE = [0.58, 0.58, 0.56], HOSE = [0.42, 0.13, 0.08], CABLE = [0.09, 0.09, 0.09], GOLD = [0.50, 0.36, 0.08];
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const rad = (degrees) => degrees * Math.PI / 180;

/** A girder of open steel from a to b, its height and width at each end, with a face of diagonals on every side. */
function girder(s, a, b, high, wide, bays, bar = 0.13) {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]), side = [(b[1] - a[1]) / length, (a[0] - b[0]) / length];
  const ring = (k) => {
    const t = k / bays, p = mix(a, b, t), h = (high[0] + (high[1] - high[0]) * t) / 2, w = (wide[0] + (wide[1] - wide[0]) * t) / 2;
    return [[-w, -h], [w, -h], [w, h], [-w, h]].map(([u, v]) => [p[0] + side[0] * u, p[1] + side[1] * u, p[2] + v]);
  };
  const first = ring(0), last = ring(bays);
  first.forEach((p, i) => s.bar(p, last[i], bar * 1.4, FRAME));
  for (let k = 0; k <= bays; k++) {
    const here = ring(k), next = k < bays ? ring(k + 1) : null;
    here.forEach((p, i) => { const j = (i + 1) % 4; s.bar(p, here[j], bar, FRAME); if (next) s.bar(k % 2 ? p : here[j], k % 2 ? next[j] : next[i], bar * 0.8, FRAME); });
  }
}
/** A hose that hangs between two points. */
function hose(s, a, b, sag, radius, tint, parts = 7) {
  const at = (t) => { const p = mix(a, b, t); return [p[0], p[1], p[2] - 4 * sag * t * (1 - t)]; };
  for (let i = 0; i < parts; i++) s.tube(at(i / parts), at((i + 1) / parts), radius, radius, tint, 6);
}
/** A plate that touches the rocket's skin, whose radius there is given, on its north (1) or south (-1) side. Returns the points on its back. */
function plate(s, [x, z], skin, wide, high, tint = PALE, side = 1) {
  const out = [x / skin, side * Math.sqrt(skin * skin - x * x) / skin], along = [-side * out[1], side * out[0]];
  const p = (u, d) => [out[0] * (skin + d) + along[0] * u, out[1] * (skin + d) + along[1] * u], w = wide / 2;
  s.prism([p(-w, 0.03), p(-w, 0.25), p(w, 0.25), p(w, 0.03)], z - high / 2, z + high / 2, tint);
  return (u, v) => [...p(u, 0.25), z + v];
}

/** An arm that swings about an upright hinge at the tower and comes to lie along its south face, pointing west. */
function swinging({ hinge, tip, skin, z, high, wide, bays, seconds, name, pipes, head = 0 }) {
  const y = Math.sqrt(skin * skin - tip * tip), way = [tip - hinge[0], y - hinge[1]], length = Math.hypot(way[0], way[1]), unit = way.map((v) => v / length);
  return {
    name, seconds, axis: 'z', pivot: [hinge[0], hinge[1], z], angle: -Math.PI - Math.atan2(way[1], way[0]), slide: [0, 0, 0],
    draw(s) {
      const a = [hinge[0], hinge[1], z], b = [hinge[0] + unit[0] * (length - 1.3), hinge[1] + unit[1] * (length - 1.3), z], across = [unit[1], -unit[0]];
      const on = plate(s, [tip, z], skin, 1.3, 1.5);
      girder(s, a, b, high, wide, bays);
      s.tube([a[0], a[1], z - high[0] / 2 - 0.3], [a[0], a[1], z + high[0] / 2 + 0.3], 0.28, 0.28, FRAME, 10);
      // The pipes inside the girder, and their hoses to the plate.
      const shift = (p, u, v) => [p[0] + across[0] * u, p[1] + across[1] * u, p[2] + v];
      pipes.forEach(([u, v, radius, tint], i) => {
        const end = shift(b, u, v * high[1] / high[0]);
        s.tube(shift(a, u, v), end, radius, radius, tint, 8);
        hose(s, end, on(u * 0.7, v * 0.4), 0.25 + 0.1 * i, radius * 0.8, i % 2 ? CABLE : HOSE, 5);
      });
      [-1, 1].forEach((u) => s.bar(shift(b, u * wide[1] / 2, -high[1] / 2), on(u * 0.5, -0.6), 0.1, FRAME));
      if (!head) return;
      // The upper stage's arm carries a tall frame at its end, with the hoses' net.
      const foot = [-1, 1].map((u) => shift(b, u * wide[1] / 2, high[1] / 2)), back = [-1, 1].map((u) => shift(mix(b, a, 0.2), u * wide[1] / 2, high[1] / 2));
      foot.forEach((p, i) => { const top = [p[0], p[1], p[2] + head]; s.bar(p, top, 0.14, FRAME); s.bar(top, back[i], 0.12, FRAME); s.bar(top, on(i ? 0.5 : -0.5, 0.6), 0.08, CABLE); });
      s.bar(shift(foot[0], 0, head), shift(foot[1], 0, head), 0.14, FRAME);
    }
  };
}

const TOWER = 13.5;     // Hinges, north of the axis: the tower's steel begins at 14.4.
export const UMBILICALS = [
  swinging({ name: 'Core stage intertank umbilical', hinge: [5, TOWER], tip: -1.9, skin: 4.45, z: 60, high: [2.0, 1.3], wide: [1.2, 1.1], bays: 9, seconds: 3.8, pipes: [[-0.25, -0.3, 0.24, PALE], [0.25, -0.35, 0.16, HOSE], [0.1, 0.4, 0.1, CABLE]] }),
  swinging({ name: 'Core stage forward skirt umbilical', hinge: [-1, TOWER], tip: -2.4, skin: 4.45, z: 77.6, high: [1.7, 1.2], wide: [1.1, 1.0], bays: 8, seconds: 3, pipes: [[-0.2, -0.3, 0.2, PALE], [0.25, 0.2, 0.1, CABLE]] }),
  swinging({ name: 'Upper stage umbilical', hinge: [5, TOWER], tip: -1.1, skin: 2.8, z: 87.6, high: [2.2, 1.6], wide: [1.3, 1.2], bays: 9, seconds: 3.2, head: 1.7, pipes: [[-0.3, -0.5, 0.2, PALE], [0.3, -0.5, 0.2, PALE], [0, 0.5, 0.14, GOLD]] }),
  {
    name: 'Orion service module umbilical', seconds: 3, axis: 'x', pivot: [-3.4, TOWER, 92.4], angle: rad(-80), slide: [0, 0, 0],
    draw(s) {
      const a = [-3.4, TOWER, 92.4], b = [-2.4, 5.4, 92.4], on = plate(s, [-1.2, 93.0], 2.85, 0.9, 0.9);
      girder(s, a, b, [1.0, 0.8], [1.2, 1.0], 6, 0.11);
      s.tube([a[0] - 0.9, a[1], a[2]], [a[0] + 0.9, a[1], a[2]], 0.2, 0.2, FRAME, 8);
      [-0.3, 0, 0.3].forEach((u, i) => { s.tube([a[0] + u, a[1], a[2] + 0.1], [b[0] + u, b[1], b[2] + 0.1], 0.09, 0.09, HOSE, 6); hose(s, [b[0] + u, b[1], b[2] + 0.1], on(-u, 0.15 * (i - 1)), 0.35 + 0.12 * i, 0.09, HOSE); });
    }
  },
  {
    name: 'Vehicle stabilizer', seconds: 2, axis: 'x', pivot: [0, 13.8, 74.6], angle: rad(86), slide: [0, 0, 0],
    draw(s) {
      [-1, 1].forEach((e) => {
        const end = plate(s, [e * 1.5, 74.9], 4.45, 0.7, 0.6, FRAME)(0, 0);
        s.bar([e * 2.4, 13.8, 74.6], end, 0.42, FRAME);
        s.bar([-e * 0.6, 13.8, 74.6], mix([e * 2.4, 13.8, 74.6], end, 0.62), 0.24, FRAME);
      });
      s.tube([-2.9, 13.8, 74.6], [2.9, 13.8, 74.6], 0.2, 0.2, FRAME, 8);
      s.bar([-1.9, 7.6, 74.8], [1.9, 7.6, 74.8], 0.24, FRAME);
    }
  },
  {
    // The frames between the hooded masts on the deck, which the launcher's model has, and the engine section.
    name: 'Tail service mast umbilicals', seconds: 1.3, axis: 'x', pivot: [0, -7.4, 22.4], angle: rad(38), slide: [0, -2.6, 0],
    draw(s) {
      [-1, 1].forEach((e) => {
        const on = plate(s, [e * 2.1, 22.5], 4.4, 1.3, 1.5, PALE, -1), base = (u, v) => [e * 2.1 + u, -7.4, 22.4 + v];
        [[-0.5, -0.6], [0.5, -0.6], [0.5, 0.6], [-0.5, 0.6]].forEach(([u, v]) => s.bar(base(u, v), on(u, v), 0.13, PALE));
        [-0.5, 0.5].forEach((u) => s.bar(base(u, -0.6), on(u, 0.6), 0.1, PALE));
        hose(s, base(0, 0.1), on(0, 0.1), 0.2, 0.2, PALE, 5);
      });
    }
  }
];

/** The triangles of an arm at the rocket: { position, normal, color }. */
export function umbilicalShape(arm) { const s = shape(); arm.draw(s); return s.done(); }

/** Part of its way that an arm has gone at an instant: 0 at the rocket, 1 at the tower, where it also stays while no rocket stands there. */
export function umbilicalAway(arm, ms) {
  const visit = launcherVisit(ms);
  if (!visit || !visit.rocket) return 1;
  if (visit.liftoffMs === null) return 0;
  const t = Math.min(1, Math.max(0, (ms - visit.liftoffMs) / (1000 * arm.seconds)));
  return t * t * (3 - 2 * t);
}

/** Where an arm is, after that part of its way: a matrix of 16 numbers, column after column. */
export function umbilicalPlace(arm, part) {
  const c = Math.cos(arm.angle * part), s = Math.sin(arm.angle * part), [x, y, z] = arm.pivot, [dx, dy, dz] = arm.slide.map((v) => v * part);
  return arm.axis === 'z' ? [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, x - c * x + s * y + dx, y - s * x - c * y + dy, dz, 1]
    : [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, dx, y - c * y + s * z + dy, z - s * y - c * z + dz, 1];
}
