// The camera at Launch Complex 39B (issue #241): the flight of `goto LC-39B`, and a camera that then stays with
// the turning Earth. The path of the descent is in src/ground-tiles.mjs, in Earth's own frame. The flight begins
// where the camera is: what separates it from the path (height, by equal factors; angle around Earth; direction
// of view; zoom) shrinks to nothing during the first seconds, while the descent gathers speed.
import * as THREE from 'three';
import { PAD, AIM_KM, DESCENT, GROUND_RADIUS_KM, frameAt, descentAt, descentPoint } from './ground-tiles.mjs';
import { TO_ROUND, placeAt } from './earth-shape.mjs';

// The descent begins during the way to the path, so that the camera does not pause between them. It does not wait
// for tiles: coarser ones are drawn until the sharp ones arrive.
const JOIN = 5;                     // s of the path, at least, where the camera joins it: its first seconds hardly move
const BEGIN = 0.4;                  // part of the way to the path after which the descent begins
const GATHER_SECONDS = 3;           // to its full speed
const LEVEL_SECONDS = 1.5;          // to bring the horizon level if the flight is stopped on its way to the path
const smooth = (x) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };
const LEAST_KM = 0.09;              // nearest the camera comes to the point it looks at
const LOWEST = 88 * Math.PI / 180;  // lowest angle of the camera above that point, from the vertical

export function createGroundView(scene, camera, controls) {
    const pad = frameAt(PAD.lat, PAD.lon), object = new THREE.Object3D(), next = new THREE.PerspectiveCamera();
    const padUp = new THREE.Vector3().fromArray(pad.up), padNorth = new THREE.Vector3().fromArray(pad.north);
    const target = new THREE.Vector3(), position = new THREE.Vector3(), up = new THREE.Vector3(), north = new THREE.Vector3();
    const before = new THREE.Matrix4(), back = new THREE.Matrix4(), toUp = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0);
    const direction = new THREE.Vector3(), pose = new THREE.Quaternion(), look = new THREE.Matrix4(), ONE = new THREE.Quaternion(), part = new THREE.Quaternion();
    let earth = null, flight = null, held = null, drift = 0, level = null;
    let trackedTarget = null, stopped = false;
    object.name = PAD.name;

    /** Puts the place on the globe once Earth is there. */
    function prepare() {
        if (earth) return true;
        const body = scene.getObjectByName('Earth');
        if (!body || !body.isMesh) return false;
        earth = body;
        const unitsPerKm = body.geometry.parameters.radius / GROUND_RADIUS_KM;
        object.UserData = { ground: true, Radius: 0, unitsPerKm: unitsPerKm };
        object.position.copy(padPoint).multiplyScalar(unitsPerKm);
        body.add(object);
        return true;
    }

    /** On the path of the descent, in Earth's frame: the place (km), and the direction of view with the pad's north up. */
    const onPath = (t) => new THREE.Vector3().fromArray(descentPoint(descentAt(t), pad, AIM_KM));
    const padPoint = new THREE.Vector3().fromArray(placeAt(PAD.lat, PAD.lon, AIM_KM));
    // Heights and angles around the Earth are those of round places (src/earth-shape.mjs), where it is a sphere.
    const shape = new THREE.Vector3().fromArray(TO_ROUND), padRound = padPoint.clone().multiply(shape), base = padRound.length();
    // North and the vertical give the same picture on the path, but north also serves right above the pad.
    const facing = (from) => new THREE.Quaternion().setFromRotationMatrix(look.lookAt(from, padPoint, padNorth));

    /** What separates the camera from the path, and the time of the path at which it joins it. */
    function approach() {
        earth.updateWorldMatrix(true, false);
        camera.updateMatrixWorld();
        const from = camera.getWorldPosition(new THREE.Vector3()).applyMatrix4(back.copy(earth.matrixWorld).invert()).divideScalar(object.UserData.unitsPerKm);
        const round = from.clone().multiply(shape), high = Math.max(LEAST_KM, round.length() - base), apart = round.angleTo(padRound);
        // From a low place far away, the flight rises first.
        const join = Math.max(high, Math.min(DESCENT.fromKm, 0.5 * apart * base));
        let t = JOIN;
        while (t < DESCENT.seconds && onPath(t).multiply(shape).length() - base > join) t += 0.05;
        const start = onPath(t).multiply(shape), way = start.clone().normalize(), here = round.clone().normalize();
        const axis = way.clone().cross(here), angle = Math.atan2(axis.length(), way.dot(here));
        if (axis.length() < 1e-12) axis.copy(padNorth);
        const factor = Math.log(high / (start.length() - base));
        const turned = new THREE.Quaternion().setFromRotationMatrix(back).multiply(camera.getWorldQuaternion(new THREE.Quaternion()));
        const aside = facing(from).invert().multiply(turned);
        return { t: t, factor: factor, axis: axis.normalize(), angle: angle, aside: aside, zoom: camera.zoom, seconds: Math.min(16, 5 + 0.8 * Math.abs(factor) + 3 * angle) };
    }

    /** Camera, point it looks at and its vertical, in the scene: `clock` seconds after the start, at time `t` of the path. */
    function place(clock, t) {
        const from = flight.from, left = from ? 1 - smooth(clock / from.seconds) : 0;
        const p = onPath(t);
        if (left > 0) {
            const high = (p.multiply(shape).length() - base) * Math.exp(from.factor * left);
            p.normalize().applyAxisAngle(from.axis, from.angle * left).multiplyScalar(base + high).divide(shape);
        }
        position.copy(p).multiplyScalar(object.UserData.unitsPerKm).applyMatrix4(earth.matrixWorld);
        target.copy(object.position).applyMatrix4(earth.matrixWorld);
        up.copy(padUp);
        if (left > 0) {
            // It turns to the pad earlier than it gets there.
            pose.copy(facing(p)).multiply(part.copy(ONE).slerp(from.aside, 1 - smooth(clock / (0.7 * from.seconds))));
            direction.set(0, 0, -1).applyQuaternion(pose).transformDirection(earth.matrixWorld);
            target.copy(position).addScaledVector(direction, p.distanceTo(padPoint) * object.UserData.unitsPerKm);
            up.set(0, 1, 0).applyQuaternion(pose);
        }
        up.transformDirection(earth.matrixWorld);
        return left;
    }
    /** Seconds of the path per second: the descent gathers speed while the camera joins it. */
    const rate = () => flight.moving ? smooth(flight.run / GATHER_SECONDS) : 0;
    function azimuth(matrix) {
        up.copy(padUp).transformDirection(matrix);
        north.copy(padNorth).transformDirection(matrix).applyQuaternion(toUp.setFromUnitVectors(up, Y));
        return Math.atan2(north.x, north.z);
    }
    function turnUp() {
        camera.up.copy(up);
        controls.updateCameraUp();
    }

    return {
        object: object,
        prepare: prepare,
        /** Starts the flight from where the camera is; or, without it, puts the camera at its end. */
        start(descend) {
            if (!prepare()) return false;
            if (!held) held = { near: controls.minDistance, polar: controls.maxPolarAngle };
            const from = descend ? approach() : null;
            flight = { from: from, clock: 0, t: from ? from.t : DESCENT.seconds, run: 0, moving: false };
            level = null;
            stopped = false;
            this.update(0);
            return true;
        },
        /** The user takes the camera. */
        stop() {
            if (flight) stopped = true;
            if (flight && flight.from && flight.clock < flight.from.seconds) level = { t: 0, up: new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion).transformDirection(back.copy(earth.matrixWorld).invert()) };
            flight = null;
        },
        flying() { return flight !== null; },
        /** True when the user ended the last flight on its way: the camera may be far from the pad. */
        stopped() { return stopped; },
        /** Seconds the flight takes from where the camera was to the path of the descent; 0 without one. */
        approachSeconds() { return flight && flight.from ? flight.from.seconds : 0; },
        /** Seconds since the descent began to move, or null: for scripts/measure-descent.mjs. */
        time() { return flight && flight.moving ? flight.t : null; },
        /** Turn the pad camera toward the ascending rocket without moving the eye. */
        trackAscent(point) {
            if (!earth || !held || flight) return;
            controls.getPosition(position);
            controls.getTarget(target);
            const distance = position.distanceTo(target);
            if (!trackedTarget) trackedTarget = target.clone().applyMatrix4(back.copy(earth.matrixWorld).invert());
            controls.maxPolarAngle = Math.PI;
            direction.copy(point).sub(position).normalize();
            target.copy(position).addScaledVector(direction, distance);
            controls.setLookAt(position.x, position.y, position.z, target.x, target.y, target.z, false);
            controls.update(0);
        },
        /** Restore the ground aim after the event, unless the viewer has taken the controls. */
        stopTracking(restore) {
            if (!trackedTarget) return;
            if (restore) {
                controls.getPosition(position);
                target.copy(trackedTarget).applyMatrix4(earth.matrixWorld);
                controls.maxPolarAngle = Math.max(LOWEST, position.clone().sub(target).angleTo(camera.up));
                controls.setLookAt(position.x, position.y, position.z, target.x, target.y, target.z, false);
                controls.update(0);
            }
            trackedTarget = null;
        },
        /** Another body is selected: the camera is an ordinary one again. */
        leave() {
            trackedTarget = null;
            flight = null;
            level = null;
            if (!held) return;
            controls.getPosition(position);
            controls.getTarget(target);
            controls.minDistance = held.near;
            controls.maxPolarAngle = held.polar;
            held = null;
            camera.up.set(0, 1, 0);
            controls.updateCameraUp();
            controls.setLookAt(position.x, position.y, position.z, target.x, target.y, target.z, false);
        },
        /** After Earth has moved, before the picture is drawn. */
        update(delta) {
            if (!earth || !held) return;
            earth.updateWorldMatrix(true, false);
            if (flight) {
                const step = Math.min(delta, 0.05);      // a slow frame delays the flight instead of making it jump
                flight.clock += step;
                if (!flight.from || flight.clock > BEGIN * flight.from.seconds) {
                    flight.moving = true;
                    flight.run += step;
                    flight.t += step * rate();
                }
                const left = place(flight.clock, flight.t);
                controls.zoomTo(flight.from ? 1 + (flight.from.zoom - 1) * left : 1, false);
                turnUp();
                controls.minDistance = 0;
                controls.maxPolarAngle = Math.PI;
                controls.setLookAt(position.x, position.y, position.z, target.x, target.y, target.z, false);
                if (flight.t >= DESCENT.seconds && left === 0) {
                    flight = null;
                    controls.minDistance = LEAST_KM * object.UserData.unitsPerKm;
                    controls.maxPolarAngle = LOWEST;
                }
            } else {
                // The camera turns with Earth: what it looks at stays the same place on the ground.
                back.copy(before).invert();
                controls.getTarget(target).applyMatrix4(back).applyMatrix4(earth.matrixWorld);
                drift += azimuth(earth.matrixWorld) - azimuth(before);
                azimuth(earth.matrixWorld);
                if (level) {
                    level.t += Math.min(delta, 0.05);
                    controls.getPosition(position);
                    const done = smooth(level.t / LEVEL_SECONDS);
                    up.copy(level.up).lerp(padUp, done).transformDirection(earth.matrixWorld);
                    turnUp();
                    controls.setLookAt(position.x, position.y, position.z, target.x, target.y, target.z, false);
                    if (done === 1) level = null;
                } else {
                    turnUp();
                    controls.moveTo(target.x, target.y, target.z, false);
                }
                // A turn about the vertical, of 2e-9 of a circle per frame, is made when it can be seen.
                if (Math.abs(drift) > 2e-4) { controls.rotate(Math.atan2(Math.sin(drift), Math.cos(drift)), 0, false); drift = 0; }
            }
            before.copy(earth.matrixWorld);
            controls.update(0);
        },
        /** A camera where the flight will be, to load what it will see; null when there is no flight. */
        ahead(seconds) {
            if (!flight) return null;
            place(flight.clock + seconds, flight.t + seconds * rate());
            next.position.copy(position);
            next.up.copy(up);
            next.lookAt(target);
            next.projectionMatrix.copy(camera.projectionMatrix);
            return next;
        }
    };
}
