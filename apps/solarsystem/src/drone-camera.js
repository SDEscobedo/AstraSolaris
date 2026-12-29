// A camera that flies along with the Artemis II rocket (docs/launch-pad.md, "Drone camera"): it keeps its place beside the
// rocket, moves slowly around it, and is turned and moved nearer with the mouse or the fingers. Its place follows from
// the simulation time and the user's turns alone, so it also works with the clock stopped or running backwards.
import * as THREE from 'three';

/** From the rocket: angle from the east, to the left, and over the horizon; m. */
const START = { around: -98, over: 6, far: 260 };
const NEAREST_M = 35, FARTHEST_M = 20000, LOWEST_M = 12;
const RAD = Math.PI / 180;

/** pole: the Earth's, in the scene's axes. element: receives the mouse. */
export function createDroneCamera(pole, unitsPerM, element) {
    const camera = new THREE.PerspectiveCamera(45, 1, unitsPerM), held = new Map(), at = Object.assign({}, START);
    const east = new THREE.Vector3(), north = new THREE.Vector3(), aim = new THREE.Vector3(), out = new THREE.Vector3(), nose = new THREE.Vector3();
    let active = false, spread = 0;
    const nearer = (factor) => { at.far = Math.min(FARTHEST_M, Math.max(NEAREST_M, at.far * factor)); };
    const fingers = () => { const [a, b] = [...held.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };

    element.addEventListener('pointerdown', (event) => {
        if (!active) return;
        held.set(event.pointerId, { x: event.clientX, y: event.clientY });
        if (held.size === 2) spread = fingers();
    });
    window.addEventListener('pointermove', (event) => {
        const from = held.get(event.pointerId);
        if (!active || !from) return;
        const x = event.clientX - from.x, y = event.clientY - from.y;
        from.x = event.clientX; from.y = event.clientY;
        if (held.size === 1) {
            at.around -= 0.3 * x;
            at.over = Math.min(88, Math.max(-88, at.over + 0.3 * y));
        } else if (held.size === 2) {
            const now = fingers();
            if (now > 0 && spread > 0) nearer(spread / now);
            spread = now;
        }
    });
    ['pointerup', 'pointercancel'].forEach((type) => window.addEventListener(type, (event) => held.delete(event.pointerId)));
    element.addEventListener('wheel', (event) => {
        if (!active) return;
        event.preventDefault();
        nearer(Math.exp(0.0012 * Math.max(-300, Math.min(300, event.deltaY * (event.deltaMode === 1 ? 33 : 1)))));
    }, { passive: false });

    return {
        /** Takes the mouse, from the first place; or gives it back. */
        use(on) {
            if (on) Object.assign(at, START);
            active = on;
            held.clear();
        },
        /** rocket: its object, middle at its place; up: the vertical there; high: of its place, m over the sea; seconds from liftoff. */
        place(rocket, up, high, seconds, reference) {
            east.crossVectors(pole, up).normalize();
            north.crossVectors(up, east);
            // A slow way around, 20° to each side in two minutes and a half.
            const around = (at.around + 20 * Math.sin(2 * Math.PI * Math.max(0, seconds) / 150)) * RAD, over = at.over * RAD;
            nose.set(0, 0, 1).applyQuaternion(rocket.quaternion);
            // A little under the rocket's middle, for the flame is part of the picture.
            aim.copy(rocket.position).addScaledVector(nose, -0.08 * Math.min(at.far, 400) * THREE.MathUtils.smoothstep(seconds, 2, 14) * unitsPerM);
            out.copy(east).multiplyScalar(Math.cos(around) * Math.cos(over)).addScaledVector(north, Math.sin(around) * Math.cos(over)).addScaledVector(up, Math.sin(over));
            camera.position.copy(aim).addScaledVector(out, at.far * unitsPerM);
            // Not under the ground.
            const low = LOWEST_M - (high + at.far * Math.sin(over));
            if (low > 0) camera.position.addScaledVector(up, low * unitsPerM);
            camera.up.copy(up);
            camera.lookAt(aim);
            if (camera.aspect !== reference.aspect || camera.far !== reference.far) {
                camera.aspect = reference.aspect;
                camera.far = reference.far;
                camera.updateProjectionMatrix();
            }
            camera.near = unitsPerM;
            camera.updateProjectionMatrix();
            camera.updateMatrixWorld(true);
            return camera;
        }
    };
}
