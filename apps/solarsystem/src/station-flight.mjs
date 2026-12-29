// The camera's flight to the space station (`goto ISS`, docs/station.md).
//
// Camera controls ease toward a fixed point; the station moves with Earth at 30 km/s, is 99 m across
// and may be behind Earth. So the flight is computed around Earth's center, which moves too: the
// camera's height and its angle to the station shrink together, by equal factors in equal times, so
// it never goes through Earth and slows down as it arrives.
import * as THREE from 'three';

const TURN_END = 0.45;                  // part of the flight in which the view turns to the station

const smooth = (x) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };

/** The turn from unit vector `a` to unit vector `b`: axis and angle. */
function turn(a, b) {
    const axis = a.clone().cross(b), angle = Math.atan2(axis.length(), a.dot(b));
    if (axis.length() < 1e-9) axis.set(0, 1, 0).cross(a);     // same or opposite: any perpendicular axis will do
    if (axis.length() < 1e-9) axis.set(1, 0, 0);
    return { axis: axis.normalize(), angle };
}

/**
 * @param {THREE.Vector3} camera   position at the start, from Earth's center
 * @param {THREE.Vector3} looking  view direction at the start
 * @param {{position: THREE.Vector3, target: THREE.Vector3}} view   the end, from Earth's center
 */
export function createFlight(camera, looking, view) {
    const end = view.position.distanceTo(view.target);
    const folds = Math.log(Math.max(1, camera.distanceTo(view.position) / end)) + 3;   // the last 3 within the final distance
    const seconds = Math.min(8, 1.5 + 0.3 * folds);
    const r0 = camera.length(), around = turn(view.position.clone().normalize(), camera.clone().normalize());
    // The view is off the station by this turn at the start, and by less and less of it afterwards.
    const aside = turn(view.target.clone().sub(camera).normalize(), looking.clone().normalize());
    return {
        seconds,
        /** Camera and target at `t` seconds, from Earth's center; `now` is the end as it is by then. */
        at(t, now) {
            const s = Math.min(1, t / seconds), last = Math.exp(-folds);
            const left = s < 1 ? (Math.exp(-folds * smooth(s)) - last) / (1 - last) : 0;     // 1 to 0
            if (left === 0) return { position: now.position.clone(), target: now.target.clone(), done: true };
            const r1 = now.position.length();
            const position = now.position.clone().applyAxisAngle(around.axis, around.angle * left).multiplyScalar((r1 + (r0 - r1) * left) / r1);
            const target = now.target.clone().sub(position).applyAxisAngle(aside.axis, aside.angle * (1 - smooth(s / TURN_END))).add(position);
            return { position, target, done: false };
        }
    };
}
