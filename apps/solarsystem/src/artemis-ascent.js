import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { toScene } from './ephemeris.mjs';
import { GROUND_RADIUS_KM, PAD, frameAt } from './ground-tiles.mjs';
import { placeAt, verticalAlong } from './earth-shape.mjs';
import { LAUNCHER_AT, ROCKET } from './launch-pad.mjs';
import { createArtemisBoosters } from './artemis-boosters.js';
import { BOOSTER_SEPARATION_S, createLaunchPlume } from './launch-plume.js';
import { CORE_RADIUS_M, createOnboardClose } from './onboard-close.js';
import { createDroneCamera } from './drone-camera.js';
import { AirLight } from './model_constructor.js';
import { createSkyLight } from './sky-lit.js';
import { createLaunchCloud } from './launch-cloud.js';
import { createLaunchTrail } from './launch-trail.js';
import { TRAIL_TO_S } from './smoke-trail.mjs';
import { EARTH_RATE as PAD_RATE, POLE as POLE_OF_DATE, ascentPath, backFrom, fromPad } from './ascent-path.mjs';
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
// The core's four engines, 9.3 MN, on the some 870 t left when the boosters go; fitted with their motion.
const CORE_PUSH_MPS2 = 10.7;
const TANGENT_STEP_MS = 50;
const MODEL_HEIGHT_M = 96.5; // docs/launch-pad.md, measured geometry of this glTF.
const localFrame = frameAt(PAD.lat, PAD.lon);

/** element: receives the mouse for the drone camera. */
export async function createArtemisAscent(eph, earth, unitsPerAu, element) {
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
    const coreSky = createSkyLight(POLE), boosterSky = createSkyLight(POLE), skyPlace = new THREE.Vector3(), earthPlace = new THREE.Vector3();
    const drone = createDroneCamera(POLE, unitsPerM, element), droneUp = new THREE.Vector3();
    let secondsNow = 0;
    const plume = createLaunchPlume(model, boosters.plumeMounts, coreSky, boosterSky);

    const close = createOnboardClose(model, boosters.plumeMounts[1].group, boosters.plumeMounts[1].group.position.clone(), coreSky, boosterSky);

    // The pad's axes, east, north and up in meters, on the turning Earth. sea: the sea level there, from the Earth's center.
    const sea = new THREE.Vector3().fromArray(placeAt(PAD.lat, PAD.lon)).multiplyScalar(1000 * unitsPerM);
    const pad = new THREE.Group(), axes = [localFrame.east, localFrame.north, localFrame.up].map((v) => new THREE.Vector3().fromArray(v));
    pad.matrixAutoUpdate = false;
    pad.matrix.makeBasis(...axes).scale(new THREE.Vector3(unitsPerM, unitsPerM, unitsPerM)).setPosition(sea);
    earth.add(pad);
    const cloud = createLaunchCloud(pad), trail = createLaunchTrail(pad, cloud.lumps);

    // On the core beside a booster, looking aft with the sky at the left. Place, lens and aim are fitted to NASA's onboard
    // film along with the boosters' motion (docs/launch-pad.md, "Booster separation"); the lens is 5 cm over the foam, as
    // the film's horizon on the core says.
    const lensAngle = Math.atan2(1.42, 4.16), lensFromAxis = CORE_RADIUS_M + 0.05;
    const lensNear = 0.05 * unitsPerM;
    const onboard = new THREE.PerspectiveCamera(32, 1, lensNear);
    onboard.position.set(lensFromAxis * Math.cos(lensAngle), lensFromAxis * Math.sin(lensAngle), 53.7 - MODEL_HEIGHT_M / 2).multiplyScalar(unitsPerM);
    onboard.up.set(4.16, 1.42, 0).normalize();
    onboard.lookAt(new THREE.Vector3(0.0845, -0.0636, -1).multiplyScalar(unitsPerM).add(onboard.position));
    object.add(onboard);

    function onboardCamera(reference) {
        close.show(true);
        if (onboard.aspect !== reference.aspect || onboard.far !== reference.far || onboard.near !== lensNear) {
            onboard.aspect = reference.aspect;
            onboard.far = reference.far;
            onboard.near = lensNear;
            onboard.updateProjectionMatrix();
        }
        return onboard;
    }


    const origin = new THREE.Vector3(), center = new THREE.Vector3(), up = new THREE.Vector3();
    const east = new THREE.Vector3(), north = new THREE.Vector3();
    const basis = new THREE.Matrix4(), padRotation = new THREE.Quaternion();
    let flying = false;
    const padCenter = new THREE.Vector3(), padRelative = new THREE.Vector3();
    const spin = new THREE.Quaternion();
    const separationMs = LIFTOFF + 1000 * BOOSTER_SEPARATION_S;
    const separationAttitude = attitudeAt(separationMs, new THREE.Quaternion());
    const release = {
        // The vertical, and the height above the sea in m, of a place in m from the Earth's center.
        overSea(place) {
            const { up, high } = verticalAlong([place.x / 1000, place.y / 1000, place.z / 1000], POLE.toArray());
            return { up, high: 1000 * high };
        },
        origin, stackPosition: object.position,
        anchor: new THREE.Vector3(), velocity: new THREE.Vector3(),
        earthSpin: POLE.clone().multiplyScalar(PAD_RATE), bodySpin: new THREE.Vector3()
    };
    const previousReleasePosition = new THREE.Vector3();
    let releaseReady = false;
    const ground = sea.clone();
    ground.addScaledVector(new THREE.Vector3().fromArray(localFrame.east), LAUNCHER_AT[0] * unitsPerM);
    ground.addScaledVector(new THREE.Vector3().fromArray(localFrame.north), LAUNCHER_AT[1] * unitsPerM);
    ground.addScaledVector(new THREE.Vector3().fromArray(localFrame.up),
        (LAUNCHER_AT[2] + ROCKET.foot + MODEL_HEIGHT_M / 2) * unitsPerM);

    // On the pad, clear of the tower, then NASA's snapshots, with the drop in thrust where the boosters leave.
    const snapshots = table.split('\n').filter((line) => /^\d/.test(line)).map((line) => {
        const [time, ...n] = line.split(',');
        return { ms: Date.parse(time), r: n.slice(0, 3).map(Number), v: n.slice(3, 6).map(Number) };
    });
    // The reverse of toScene.
    const toEcliptic = ({ x, y, z }) => [-x, z, y];
    const next = snapshots.find(({ ms }) => ms > separationMs);
    const place = ascentPath([
        { ms: LIFTOFF, p: [0, 0, 0], v: [0, 0, 0] },
        { ms: TOWER_CLEAR_MS, p: [0, 0, TOWER_CLEAR_M], v: [0, 0, TOWER_CLEAR_MPS] },
        ...snapshots.map(fromPad),
        backFrom(next, toEcliptic(new THREE.Vector3(0, 0, 1).applyQuaternion(attitudeAt((separationMs + next.ms) / 2, new THREE.Quaternion()))), CORE_PUSH_MPS2, separationMs)
    ].sort((a, b) => a.ms - b.ms));
    const earBack = new THREE.Matrix4(), earPlace = new THREE.Vector3(), earRight = new THREE.Vector3();
    const down = new THREE.Vector3(), padBack = new THREE.Matrix4();

    /**
     * Place from the Earth's center at a time, on the Earth as it stands now, the time of the pad's axes.
     */
    function positionAt(sampleMs, out) {
        const [x, y, z] = place(sampleMs);
        return out.copy(padRelative).addScaledVector(east, x * unitsPerM).addScaledVector(north, y * unitsPerM).addScaledVector(up, z * unitsPerM);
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

    function prepareRelease(ms) {
        // Places on the Earth as it stands now, turned back to the release; then its
        // rotation is added to recover inertial velocity from the finite difference.
        const frameAngle = PAD_RATE * (separationMs - ms) / 1000;
        const at = (sampleMs, out) => positionAt(sampleMs, out).applyAxisAngle(POLE, frameAngle);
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
            positionAt(at, place);
            attitudeAt(at, turn);
            tail.set(0, 0, -MODEL_HEIGHT_M / 2 * unitsPerM).applyQuaternion(turn);
            if (at >= firstAttitudeMs) tail.applyAxisAngle(POLE, PAD_RATE * (ms - at) / 1000);
            samples.push([t, ...place.add(tail).add(origin).applyMatrix4(back).toArray()]);
        }
        return samples;
    }

    function droneCamera(reference) {
        earth.getWorldPosition(earthPlace);
        const { up: vertical, high } = verticalAlong(skyPlace.subVectors(object.position, earthPlace).multiplyScalar(0.001 / unitsPerM).toArray(), POLE.toArray());
        return drone.place(object, droneUp.fromArray(vertical), 1000 * high, secondsNow, reference);
    }

    /** Where a camera is and its right side, in the pad's axes, m: for the sound. */
    function earOf(view) {
        pad.updateWorldMatrix(true, false);
        view.updateWorldMatrix(true, false);
        earBack.copy(pad.matrixWorld).invert();
        return { place: earPlace.setFromMatrixPosition(view.matrixWorld).applyMatrix4(earBack).toArray(), right: earRight.setFromMatrixColumn(view.matrixWorld, 0).transformDirection(earBack).toArray() };
    }

    function lightPlume() {
        const tables = AirLight();
        earth.getWorldPosition(earthPlace);
        coreSky.update(tables, object.position, earthPlace, unitsPerM);
        boosterSky.update(tables, boosters.plumeMounts[0].group.getWorldPosition(skyPlace), earthPlace, unitsPerM);
        // The sphere that touches the sea at the pad, so that its vertical there is the pad's.
        const radius = earth.geometry.parameters.radius;
        plume.light(center.copy(sea).applyMatrix4(earth.matrixWorld).addScaledVector(up, -radius), radius, padCenter.distanceTo(center) - MODEL_HEIGHT_M / 2 * unitsPerM, unitsPerM);
        const { lamps, clear } = plume.summary();
        cloud.light(lamps, clear);
        trail.light(lamps);
    }

    function update(ms) {
        close.show(false);
        object.visible = nearArtemisLiftoff(ms);
        flying = object.visible && ms >= LIFTOFF;
        secondsNow = (ms - LIFTOFF) / 1000;
        plume.update(secondsNow);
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
        positionAt(ms, object.position).add(origin);
        attitudeAt(ms, object.quaternion);
        trail.update((ms - LIFTOFF) / 1000, true, cloud.toSun, down.set(0, 0, -1).applyQuaternion(object.quaternion).transformDirection(padBack.copy(pad.matrixWorld).invert()));
        if (!releaseReady && ms >= separationMs) prepareRelease(ms);
        boosters.update((ms - separationMs) / 1000, object.quaternion, separationAttitude, release);
        object.updateMatrixWorld(true);
        lightPlume();
    }

    return { object, update, earOf, place: (seconds) => place(LIFTOFF + 1000 * seconds), get seconds() { return secondsNow; }, prepareLight: (view) => { cloud.prepare(view); trail.prepare(view); return plume.prepare(view, object.visible); }, onboardCamera, droneCamera, useDrone: drone.use, boosterCamera: (reference) => boosters.camera(reference, earth), get flying() { return flying && object.visible; } };
}
