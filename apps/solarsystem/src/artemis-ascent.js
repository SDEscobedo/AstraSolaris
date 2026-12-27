import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { toScene } from './ephemeris.mjs';
import { GROUND_RADIUS_KM, PAD, frameAt } from './ground-tiles.mjs';
import { LAUNCHER_AT, ROCKET } from './launch-pad.mjs';
import { parseTrajectory } from './trajectory.mjs';
import { prepareTrajectory } from './trajectory-transform.mjs';

// NASA announces 22:35 UTC; 22:35:12 is the epoch reported by the AROW archive.
// The preview ends at core separation, T+495 s in NASA's preflight press kit (p. 13).
const LIFTOFF = Date.parse('2026-04-01T22:35:12Z');
const CORE_SEPARATION_MS = LIFTOFF + 495000;
const PRELOAD_MS = 120000;
// AROW's 22:30:31.875 prelaunch state (fields 2003–2005 and 2009–2011).
// Position and J2000 north were rotated into ECLIPJ2000 with the exporter's SPICE transform.
// Pad rate is (x*vy - y*vx)/(x*x + y*y) from the same snapshot's J2000 state.
const AROW_PAD_TIME = Date.parse('2026-04-01T22:30:31.875Z');
const AROW_PAD_KM = [304.0103849936, 6341.3128368111, 560.5785325048];
const POLE = new THREE.Vector3().fromArray(toScene([0, 0.3977771559319137, 0.9174820620691818]));
const PAD_RATE = 7.293849308465958e-5;
export const nearArtemisLiftoff = (ms) => ms >= LIFTOFF - PRELOAD_MS && ms <= CORE_SEPARATION_MS;
// NASA Artemis II press kit, p. 13: tower clear at T+9 s, 598 ft and 81 mph.
const TOWER_CLEAR_MS = LIFTOFF + 9000;
const TOWER_CLEAR_M = 598 * 0.3048;
const TOWER_CLEAR_MPS = 81 * 0.44704;
const TANGENT_STEP_MS = 50;
const MODEL_HEIGHT_M = 96.5; // docs/launch-pad.md, measured geometry of this glTF.
const localFrame = frameAt(PAD.lat, PAD.lon);

/** Cubic interpolation with endpoint rates expressed in distance per millisecond. */
function hermite(start, end, speed0, speed1, duration, elapsed) {
    const u = elapsed / duration;
    return start + u * (duration * speed0 + u * (3 * (end - start) - duration * (2 * speed0 + speed1)
        + u * (2 * (start - end) + duration * (speed0 + speed1))));
}

export async function createArtemisAscent(eph, earth, unitsPerAu) {
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const [table, rocket] = await Promise.all([
        fetch('../data/trajectories/artemis-ii-ascent.csv').then((response) => {
            if (!response.ok) throw new Error('AROW trajectory HTTP ' + response.status);
            return response.text();
        }),
        loader.loadAsync('models/glTF/sls_block1_nasa.glb'),
    ]);
    const result = prepareTrajectory(parseTrajectory(table), eph);
    if (result.errors.length) throw new Error(result.errors[0].message);
    const track = result.trajectory;
    const firstMs = Date.parse(track.samples[0].timeText);
    const unitsPerM = earth.geometry.parameters.radius / (1000 * GROUND_RADIUS_KM);
    const object = new THREE.Group();
    object.visible = false;
    object.name = 'Artemis II SLS';
    object.UserData = { Radius: MODEL_HEIGHT_M * unitsPerM / 2 };
    const model = rocket.scene;
    object.add(model);
    model.scale.setScalar(unitsPerM);
    model.position.z = -MODEL_HEIGHT_M * unitsPerM / 2;

    const origin = new THREE.Vector3(), up = new THREE.Vector3(), padOffset = new THREE.Vector3();
    const east = new THREE.Vector3(), north = new THREE.Vector3();
    const basis = new THREE.Matrix4(), padRotation = new THREE.Quaternion();
    let flying = false;
    const padVector = new THREE.Vector3().fromArray(toScene(AROW_PAD_KM)).multiplyScalar(1000 * unitsPerM);
    const padCenter = new THREE.Vector3(), padRelative = new THREE.Vector3();
    const first = new THREE.Vector3(), firstRate = new THREE.Vector3();
    const before = new THREE.Vector3(), after = new THREE.Vector3(), direction = new THREE.Vector3();
    const lift = TOWER_CLEAR_M * unitsPerM;
    const liftRate = TOWER_CLEAR_MPS * unitsPerM / 1000;
    const fromAu = (r, out) => out.fromArray(toScene(r)).multiplyScalar(unitsPerAu);
    const ground = new THREE.Vector3().fromArray(localFrame.up).multiplyScalar(earth.geometry.parameters.radius);
    ground.addScaledVector(new THREE.Vector3().fromArray(localFrame.east), LAUNCHER_AT[0] * unitsPerM);
    ground.addScaledVector(new THREE.Vector3().fromArray(localFrame.north), LAUNCHER_AT[1] * unitsPerM);
    ground.addScaledVector(new THREE.Vector3().fromArray(localFrame.up),
        (LAUNCHER_AT[2] + ROCKET.foot + MODEL_HEIGHT_M / 2) * unitsPerM);

    // Evaluate each point in the same instantaneous Earth-fixed axes when taking a tangent.
    // Rotating both evaluations to frameMs removes Earth's spin from the pitch estimate.
    function observed(sampleMs, frameMs, out) {
        const jd = eph.timeScale.fromUnixMs(sampleMs).jdTdb;
        const sample = track.at(jd);
        const earthState = eph.bodies.Earth.stateAt(jd);
        fromAu(sample.r.map((value, i) => value - earthState.r[i]), out);
        out.applyAxisAngle(POLE, PAD_RATE * (frameMs - sampleMs) / 1000);
        const blend = 1 - THREE.MathUtils.smoothstep(sampleMs - LIFTOFF, firstMs - LIFTOFF, 129000);
        return out.addScaledVector(padOffset, blend);
    }

    function positionAt(sampleMs, frameMs, out) {
        if (sampleMs >= firstMs) return observed(sampleMs, frameMs, out);
        if (sampleMs <= TOWER_CLEAR_MS) {
            const height = hermite(0, lift, 0, liftRate, TOWER_CLEAR_MS - LIFTOFF, sampleMs - LIFTOFF);
            return out.copy(padRelative).addScaledVector(up, height);
        }
        const duration = firstMs - TOWER_CLEAR_MS;
        const elapsed = sampleMs - TOWER_CLEAR_MS;
        const u = elapsed / duration;
        const u2 = u * u;
        // Start the downrange motion at tower clearance with zero horizontal rate.
        // Arrive at the first airborne point with the same position and tangent as the AROW track.
        return out.copy(padRelative)
            .addScaledVector(up, lift * (1 - 3 * u2 + 2 * u2 * u) + liftRate * duration * u * (1 - u) * (1 - u))
            .addScaledVector(first, u2 * (3 - 2 * u))
            .addScaledVector(firstRate, duration * u2 * (u - 1));
    }

    function update(ms) {
        object.visible = nearArtemisLiftoff(ms);
        flying = object.visible && ms >= LIFTOFF;
        if (!object.visible) return;
        earth.updateWorldMatrix(true, false);
        padCenter.copy(ground).applyMatrix4(earth.matrixWorld);
        east.fromArray(localFrame.east).transformDirection(earth.matrixWorld);
        north.fromArray(localFrame.north).transformDirection(earth.matrixWorld);
        up.fromArray(localFrame.up).transformDirection(earth.matrixWorld);
        padRotation.setFromRotationMatrix(basis.makeBasis(east, north, up));
        if (!flying) {
            object.position.copy(padCenter);
            object.quaternion.copy(padRotation);
            object.updateMatrixWorld(true);
            return;
        }

        earth.getWorldPosition(origin);
        padRelative.copy(padCenter).sub(origin);
        padOffset.copy(padVector).applyAxisAngle(POLE, PAD_RATE * (ms - AROW_PAD_TIME) / 1000);
        padOffset.subVectors(padRelative, padOffset);
        const beforeMs = Math.max(LIFTOFF, ms - TANGENT_STEP_MS);
        const afterMs = Math.min(CORE_SEPARATION_MS, ms + TANGENT_STEP_MS);
        if (beforeMs < firstMs && afterMs > TOWER_CLEAR_MS) {
            observed(firstMs, ms, first);
            observed(firstMs + TANGENT_STEP_MS, ms, firstRate).sub(first).divideScalar(TANGENT_STEP_MS);
            first.sub(padRelative);
        }

        positionAt(ms, ms, object.position).add(origin);
        positionAt(beforeMs, ms, before);
        positionAt(afterMs, ms, after);
        direction.subVectors(after, before);
        if (ms <= TOWER_CLEAR_MS || direction.lengthSq() === 0) direction.copy(up);
        object.quaternion.setFromUnitVectors(up, direction.normalize()).multiply(padRotation);
        object.updateMatrixWorld(true);
    }

    return { object, update, get flying() { return flying && object.visible; } };
}
