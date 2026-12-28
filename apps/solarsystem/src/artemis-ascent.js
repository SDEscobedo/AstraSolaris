import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { toScene } from './ephemeris.mjs';
import { GROUND_RADIUS_KM, PAD, frameAt } from './ground-tiles.mjs';
import { LAUNCHER_AT, ROCKET } from './launch-pad.mjs';
import { createArtemisBoosters } from './artemis-boosters.js';
import { BOOSTER_SEPARATION_S, createLaunchPlume } from './launch-plume.js';
import { createLaunchCloud } from './launch-cloud.js';
import { createLaunchTrail } from './launch-trail.js';
import { TRAIL_TO_S } from './smoke-trail.mjs';
import { EARTH_RATE as PAD_RATE, POLE as POLE_OF_DATE, ascentPath, fromPad } from './ascent-path.mjs';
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
const POLE = new THREE.Vector3().fromArray(toScene(POLE_OF_DATE));
export const nearArtemisLiftoff = (ms) => ms >= LIFTOFF - PRELOAD_MS && ms <= CORE_SEPARATION_MS;
// NASA Artemis II press kit, p. 13: tower clear at T+9 s, 598 ft and 81 mph.
const TOWER_CLEAR_MS = LIFTOFF + 9000;
const TOWER_CLEAR_M = 598 * 0.3048;
const TOWER_CLEAR_MPS = 81 * 0.44704;
const TANGENT_STEP_MS = 50;
const MODEL_HEIGHT_M = 96.5; // docs/launch-pad.md, measured geometry of this glTF.
const localFrame = frameAt(PAD.lat, PAD.lon);

export async function createArtemisAscent(eph, earth, unitsPerAu) {
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const files = '../data/trajectories/';
    const get = async (name) => {
        const response = await fetch(files + name);
        if (!response.ok) throw new Error(name + ': HTTP ' + response.status);
        return response;
    };
    const [table, attitudeFile, rocket] = await Promise.all([
        get('artemis-ii-ascent.csv').then((response) => response.text()),
        get('artemis-ii-ascent-attitude.json').then((response) => response.json()),
        loader.loadAsync('models/glTF/sls_block1_nasa.glb'),
    ]);
    const result = prepareTrajectory(parseTrajectory(table), eph);
    if (result.errors.length) throw new Error(result.errors[0].message);
    const track = result.trajectory;
    const attitude = attitudeFile.samples.map(([time, ...q]) => ({ ms: Date.parse(time), q: new THREE.Quaternion().fromArray(q).normalize() }));
    if (attitude.length !== track.samples.length || attitude.some((sample, index) => Math.abs(sample.ms - Date.parse(track.samples[index].timeText)) > 50)) {
        throw new Error('AROW attitude and trajectory snapshots do not match');
    }
    const firstMs = Date.parse(track.samples[0].timeText);
    const secondMs = Date.parse(track.samples[1].timeText);
    const firstAttitudeMs = attitude[0].ms;
    const unitsPerM = earth.geometry.parameters.radius / (1000 * GROUND_RADIUS_KM);
    const object = new THREE.Group();
    object.visible = false;
    object.name = 'Artemis II SLS';
    object.UserData = { Radius: MODEL_HEIGHT_M * unitsPerM / 2 };
    const model = rocket.scene;
    const boosters = createArtemisBoosters(model, MODEL_HEIGHT_M / 2, unitsPerM);
    object.add(model);
    model.scale.setScalar(unitsPerM);
    model.position.z = -MODEL_HEIGHT_M * unitsPerM / 2;
    const plume = createLaunchPlume(model, boosters.plumeMounts);

    // The pad's axes, east, north and up in meters, on the turning Earth.
    const pad = new THREE.Group(), axes = [localFrame.east, localFrame.north, localFrame.up].map((v) => new THREE.Vector3().fromArray(v));
    pad.matrixAutoUpdate = false;
    pad.matrix.makeBasis(...axes).scale(new THREE.Vector3(unitsPerM, unitsPerM, unitsPerM)).setPosition(axes[2].clone().multiplyScalar(earth.geometry.parameters.radius));
    earth.add(pad);
    const cloud = createLaunchCloud(pad), trail = createLaunchTrail(pad, cloud.lumps);

    // Opposite-side core mount, looking aft. The switched onboard footage
    // shows the sky toward the left and the core in the foreground at right.
    const lensNear = 0.08 * unitsPerM;
    const onboard = new THREE.PerspectiveCamera(56, 1, lensNear);
    onboard.position.set(-3.65, 3.2, 44 - MODEL_HEIGHT_M / 2).multiplyScalar(unitsPerM);
    onboard.lookAt(new THREE.Vector3(-6, 0.4, -22 - MODEL_HEIGHT_M / 2).multiplyScalar(unitsPerM));
    object.add(onboard);

    function onboardCamera(reference) {
        if (onboard.aspect !== reference.aspect || onboard.far !== reference.far || onboard.near !== lensNear) {
            onboard.aspect = reference.aspect;
            onboard.far = reference.far;
            onboard.near = lensNear;
            onboard.updateProjectionMatrix();
        }
        return onboard;
    }


    const origin = new THREE.Vector3(), up = new THREE.Vector3();
    const east = new THREE.Vector3(), north = new THREE.Vector3();
    const basis = new THREE.Matrix4(), padRotation = new THREE.Quaternion();
    let flying = false;
    const padCenter = new THREE.Vector3(), padRelative = new THREE.Vector3();
    const spin = new THREE.Quaternion();
    const separationMs = LIFTOFF + 1000 * BOOSTER_SEPARATION_S;
    const separationAttitude = attitudeAt(separationMs, new THREE.Quaternion());
    const release = {
        seaRadius: earth.geometry.parameters.radius, origin, stackPosition: object.position,
        anchor: new THREE.Vector3(), velocity: new THREE.Vector3(),
        earthSpin: POLE.clone().multiplyScalar(PAD_RATE), bodySpin: new THREE.Vector3()
    };
    const previousReleasePosition = new THREE.Vector3();
    let releaseReady = false;
    const fromAu = (r, out) => out.fromArray(toScene(r)).multiplyScalar(unitsPerAu);
    const ground = new THREE.Vector3().fromArray(localFrame.up).multiplyScalar(earth.geometry.parameters.radius);
    ground.addScaledVector(new THREE.Vector3().fromArray(localFrame.east), LAUNCHER_AT[0] * unitsPerM);
    ground.addScaledVector(new THREE.Vector3().fromArray(localFrame.north), LAUNCHER_AT[1] * unitsPerM);
    ground.addScaledVector(new THREE.Vector3().fromArray(localFrame.up),
        (LAUNCHER_AT[2] + ROCKET.foot + MODEL_HEIGHT_M / 2) * unitsPerM);

    // On the pad, clear of the tower, then NASA's snapshots.
    const place = ascentPath([
        { ms: LIFTOFF, p: [0, 0, 0], v: [0, 0, 0] },
        { ms: TOWER_CLEAR_MS, p: [0, 0, TOWER_CLEAR_M], v: [0, 0, TOWER_CLEAR_MPS] },
        ...table.split('\n').filter((line) => /^\d/.test(line)).map((line) => {
            const [time, ...n] = line.split(',');
            return fromPad({ ms: Date.parse(time), r: n.slice(0, 3).map(Number), v: n.slice(3, 6).map(Number) });
        })
    ]);
    const down = new THREE.Vector3(), padBack = new THREE.Matrix4();

    /**
     * Place from the Earth's center at a time, on the Earth as it stands at frameMs, the time of the pad's axes.
     * The model's Earth is a sphere, on which the pad is 18 km from its place on the flattened Earth. The path keeps to
     * the pad until a minute after the boosters leave; the 18 km go afterwards, before the orbit's own track takes over.
     */
    function positionAt(sampleMs, frameMs, out) {
        const [x, y, z] = place(sampleMs);
        out.copy(padRelative).addScaledVector(east, x * unitsPerM).addScaledVector(north, y * unitsPerM).addScaledVector(up, z * unitsPerM);
        const part = THREE.MathUtils.smoothstep(sampleMs, separationMs + 60000, CORE_SEPARATION_MS);
        if (part > 0) {
            out.lerp(verticalAt(sampleMs).applyAxisAngle(POLE, PAD_RATE * (frameMs - sampleMs) / 1000), part);
        }
        return out;
    }

    function attitudeAt(ms, out) {
        if (ms <= TOWER_CLEAR_MS) return out.copy(padRotation);
        if (ms < firstAttitudeMs) {
            // Begin with the vertical stack and ease into the first recorded body attitude.
            spin.setFromAxisAngle(POLE, PAD_RATE * (ms - firstAttitudeMs) / 1000).multiply(attitude[0].q);
            return out.copy(padRotation).slerp(spin, THREE.MathUtils.smoothstep(ms, TOWER_CLEAR_MS, firstAttitudeMs));
        }
        const end = attitude.findIndex((sample) => sample.ms > ms);
        if (end < 0) return out.copy(attitude[attitude.length - 1].q);
        const left = attitude[end - 1], right = attitude[end];
        return out.copy(left.q).slerp(right.q, (ms - left.ms) / (right.ms - left.ms));
    }

    /** From the Earth's center to the archived place. */
    function verticalAt(ms) {
        const jd = eph.timeScale.fromUnixMs(ms).jdTdb, center = eph.bodies.Earth.stateAt(jd).r;
        return fromAu(track.at(jd).r.map((value, i) => value - center[i]), new THREE.Vector3());
    }
    // Set roll from the local vertical at separation and the reference image's
    // limb angle. The camera remains rigidly mounted throughout the replay.
    const cameraVertical = verticalAt(separationMs)
        .applyQuaternion(separationAttitude.clone().invert())
        .applyQuaternion(onboard.quaternion.clone().invert());
    onboard.rotateZ(Math.atan2(cameraVertical.y, cameraVertical.x) - THREE.MathUtils.degToRad(160));

    function prepareRelease(ms) {
        // Places on the Earth as it stands now, turned back to the release; then its
        // rotation is added to recover inertial velocity from the finite difference.
        const frameAngle = PAD_RATE * (separationMs - ms) / 1000;
        const at = (sampleMs, out) => positionAt(sampleMs, ms, out).applyAxisAngle(POLE, frameAngle);
        at(separationMs, release.anchor);
        at(separationMs - TANGENT_STEP_MS, previousReleasePosition);
        at(separationMs + TANGENT_STEP_MS, release.velocity)
            .sub(previousReleasePosition).multiplyScalar(1000 / (2 * TANGENT_STEP_MS))
            .add(new THREE.Vector3().crossVectors(release.earthSpin, release.anchor));

        const start = attitudeAt(separationMs - TANGENT_STEP_MS, new THREE.Quaternion());
        const end = attitudeAt(separationMs + TANGENT_STEP_MS, new THREE.Quaternion());
        end.multiply(start.invert());
        release.bodySpin.set(end.x, end.y, end.z)
            .multiplyScalar(Math.sign(end.w) * 1000 / TANGENT_STEP_MS);
        releaseReady = true;
    }

    /** The way of the nozzles in the pad's axes, m: the same at every time, so it is worked out once. */
    function trailSamples(ms) {
        const samples = [], back = new THREE.Matrix4().copy(pad.matrixWorld).invert(), turn = new THREE.Quaternion(), tail = new THREE.Vector3(), place = new THREE.Vector3();
        for (let t = 0; t <= TRAIL_TO_S + 12; t += 0.25) {
            const at = LIFTOFF + 1000 * t;
            positionAt(at, ms, place);
            attitudeAt(at, turn);
            tail.set(0, 0, -MODEL_HEIGHT_M / 2 * unitsPerM).applyQuaternion(turn);
            if (at >= firstAttitudeMs) tail.applyAxisAngle(POLE, PAD_RATE * (ms - at) / 1000);
            samples.push([t, ...place.add(tail).add(origin).applyMatrix4(back).toArray()]);
        }
        return samples;
    }

    function lightPlume() {
        earth.getWorldPosition(origin);
        plume.light(origin, earth.geometry.parameters.radius, padCenter.distanceTo(origin) - MODEL_HEIGHT_M / 2 * unitsPerM, unitsPerM);
        const { lamps, clear } = plume.summary();
        cloud.light(lamps, clear);
        trail.light(lamps);
    }

    function update(ms) {
        object.visible = nearArtemisLiftoff(ms);
        flying = object.visible && ms >= LIFTOFF;
        plume.update((ms - LIFTOFF) / 1000);
        cloud.update((ms - LIFTOFF) / 1000, object.visible);
        if (!flying) trail.update(-1, false);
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
            boosters.update(-1);
            object.updateMatrixWorld(true);
            lightPlume();
            return;
        }

        earth.getWorldPosition(origin);
        padRelative.copy(padCenter).sub(origin);
        if (!trail.ready) trail.setPath(trailSamples(ms));
        positionAt(ms, ms, object.position).add(origin);
        attitudeAt(ms, object.quaternion);
        trail.update((ms - LIFTOFF) / 1000, true, cloud.toSun, down.set(0, 0, -1).applyQuaternion(object.quaternion).transformDirection(padBack.copy(pad.matrixWorld).invert()));
        if (!releaseReady && ms >= separationMs) prepareRelease(ms);
        boosters.update((ms - separationMs) / 1000, object.quaternion, separationAttitude, release);
        object.updateMatrixWorld(true);
        lightPlume();
    }

    return { object, update, prepareLight: (view) => { cloud.prepare(view); trail.prepare(view); return plume.prepare(view, object.visible); }, onboardCamera, boosterCamera: (reference) => boosters.camera(reference, earth), get flying() { return flying && object.visible; } };
}
