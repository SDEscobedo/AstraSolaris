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
const MODEL_HEIGHT_M = 96.5; // docs/launch-pad.md, measured geometry of this glTF.
const localFrame = frameAt(PAD.lat, PAD.lon);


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

    const origin = new THREE.Vector3(), up = new THREE.Vector3(), archivalPad = new THREE.Vector3();
    const east = new THREE.Vector3(), north = new THREE.Vector3();
    const basis = new THREE.Matrix4(), padRotation = new THREE.Quaternion();
    let flying = false;
    const padVector = new THREE.Vector3().fromArray(toScene(AROW_PAD_KM)).multiplyScalar(1000 * unitsPerM);
    const padCenter = new THREE.Vector3(), target = new THREE.Vector3(), direction = new THREE.Vector3();
    const fromAu = (r, out) => out.fromArray(toScene(r)).multiplyScalar(unitsPerAu);
    const ground = new THREE.Vector3().fromArray(localFrame.up).multiplyScalar(earth.geometry.parameters.radius);
    ground.addScaledVector(new THREE.Vector3().fromArray(localFrame.east), LAUNCHER_AT[0] * unitsPerM);
    ground.addScaledVector(new THREE.Vector3().fromArray(localFrame.north), LAUNCHER_AT[1] * unitsPerM);
    ground.addScaledVector(new THREE.Vector3().fromArray(localFrame.up),
        (LAUNCHER_AT[2] + ROCKET.foot + MODEL_HEIGHT_M / 2) * unitsPerM);

    function update(ms, jd) {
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
        const evalJd = Math.max(jd, track.startJdTdb);
        const sample = track.stateAt(evalJd);
        if (!sample.r || !sample.v) { object.visible = false; return; }
        const earthState = eph.bodies.Earth.stateAt(evalJd);
        fromAu(sample.r.map((v, i) => v - earthState.r[i]), target);
        earth.getWorldPosition(origin);
        target.add(origin);
        // Align the tracked pad and the model's spherical pad through tower clearance.
        // Fade out this display offset by the nominal booster-separation milestone.
        const surfaceBlend = 1 - THREE.MathUtils.smoothstep(ms - LIFTOFF, firstMs - LIFTOFF, 129000);
        const baselineTime = Math.max(ms, firstMs);
        archivalPad.copy(padVector).applyAxisAngle(POLE, PAD_RATE * (baselineTime - AROW_PAD_TIME) / 1000);
        archivalPad.add(origin).sub(padCenter);
        target.addScaledVector(archivalPad, -surfaceBlend);

        // Before the first airborne point, estimate a smooth lift from the rendered LC-39B stack.
        const initial = THREE.MathUtils.clamp((ms - LIFTOFF) / (firstMs - LIFTOFF), 0, 1);
        object.position.copy(padCenter).lerp(target, initial * initial);
        // Flight direction approximates pitch. The archived state here supplies position and
        // velocity only; this display does not solve attitude or individual stage trajectories.
        fromAu(sample.v.map((v, i) => v - earthState.v[i]), direction).normalize();
        const pitch = THREE.MathUtils.smoothstep(ms - LIFTOFF, 9000, 45000);
        direction.lerpVectors(up, direction, pitch).normalize();
        object.quaternion.setFromUnitVectors(up, direction).multiply(padRotation);
        object.updateMatrixWorld(true);
    }

    return { object, update, get flying() { return flying && object.visible; } };
}
