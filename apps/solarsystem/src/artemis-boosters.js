import * as THREE from 'three';

// Split the existing glTF at the gaps beside the 4.2 m core radius. Its
// materials are shared across the three bodies, so the split is by triangle.
const CORE_EDGE_M = 4.22;
const BOOSTER_TOP_M = 55;
const BOOSTER_AXES_M = [-6.17, 6.21];
const PIVOT_HEIGHT_M = 27;
// Time after separation, nozzle offset (m), and nose direction in stack axes.
// Near-side image positions and visible body lengths from NASA's SLS switched feed
// around T+127–137 are fitted to the estimated onboard lens. Depth before the nose
// enters the frame and the opposite booster are visual estimates. The last two
// keys extend the observed recession into the separately estimated ocean descent.
const DEPARTURE = [
    [0, 0, 0, 0, 0, 0, 1],
    [0.5, 1.3, -0.2, -2, -0.012, 0.025, 1],
    [1, 5, -0.1, -6, -0.025, 0.051, 0.998],
    [2, 19.5, -0.2, -15, -0.05, 0.102, 0.994],
    [3, 29.3, -2.8, -24, -0.075, 0.153, 0.985],
    [4, 47.8, -2.4, -34, -0.1, 0.203, 0.974],
    [5, 57.4, -1.1, -41, -0.124, 0.253, 0.959],
    [6, 64.7, 1, -46.7, -0.148, 0.301, 0.942],
    [7, 77.1, 3.4, -59.5, -0.202, 0.324, 0.924],
    [8, 84.7, 5.9, -68.7, -0.246, 0.33, 0.911],
    [9, 96.2, 10.7, -83.5, -0.262, 0.319, 0.911],
    [10, 120.5, 18.1, -114.5, -0.243, 0.301, 0.922],
    [12, 154, 26, -158, -0.24, 0.3, 0.923],
    [14, 190, 34, -205, -0.23, 0.3, 0.926]
];
const JOIN = DEPARTURE[DEPARTURE.length - 1][0];
// Nominal label in NASA's preflight SLS flight profile (p. 8). This is an
// illustrative endpoint for both boosters; no measured impact fixes are available.
export const BOOSTER_SPLASHDOWN_S = 6 * 60 + 10;
const VIEW_AFTER_CONTACT_S = 2;
const DISPLAY_RANGE_KM = 420;
const DISPLAY_ENTRY_SPEED_KM_S = 0.45;
const CONTACT_CENTER_M = 27;
const NOSE = new THREE.Vector3(0, 0, 1);
const NOZZLE_HEIGHTS_M = [1.97, 2.1];

function splitIndexes(mesh) {
    const position = mesh.geometry.getAttribute('position');
    const index = mesh.geometry.index;
    const full = index.array;
    // The source packer uses normalized signed 16-bit model positions.
    const scale = position.normalized ? 32767 : 1;
    const buckets = [[], [], []];
    const point = new THREE.Vector3();
    const points = [];
    for (let i = 0; i < position.count; i++) {
        point.fromBufferAttribute(position, i).divideScalar(scale).applyMatrix4(mesh.matrixWorld);
        points.push(point.x, point.z);
    }
    for (let i = 0; i < full.length; i += 3) {
        const a = full[i] * 2, b = full[i + 1] * 2, c = full[i + 2] * 2;
        const x = (points[a] + points[b] + points[c]) / 3;
        const z = (points[a + 1] + points[b + 1] + points[c + 1]) / 3;
        const body = z <= BOOSTER_TOP_M && Math.abs(x) > CORE_EDGE_M ? (x < 0 ? 1 : 2) : 0;
        buckets[body].push(full[i], full[i + 1], full[i + 2]);
    }
    return buckets;
}

function subset(source, indexes) {
    const geometry = new THREE.BufferGeometry();
    for (const name in source.attributes) geometry.setAttribute(name, source.attributes[name]);
    geometry.setIndex(new THREE.BufferAttribute(new source.index.array.constructor(indexes), 1));
    return geometry;
}

function cubic(start, finish, startRate, finishRate, duration, elapsed) {
    const t = elapsed / duration, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * start + (t3 - 2 * t2 + t) * duration * startRate
        + (-2 * t3 + 3 * t2) * finish + (t3 - t2) * duration * finishRate;
}

export function createArtemisBoosters(model, modelCenterM, unitsPerM, separationS) {
    model.updateMatrixWorld(true);
    const rippleShape = new THREE.RingGeometry(0.76, 1, 48);
    const stages = BOOSTER_AXES_M.map((x, index) => {
        const pivot = new THREE.Vector3(x, 0, PIVOT_HEIGHT_M);
        const ripple = new THREE.Mesh(rippleShape, new THREE.MeshBasicMaterial({
            color: 0xb9e3f6, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide
        }));
        ripple.visible = false;
        return { pivot, group: new THREE.Group(), ripple,
            sign: index === 0 ? -1 : 1, nozzleZ: NOZZLE_HEIGHTS_M[index] - PIVOT_HEIGHT_M };
    });
    const meshes = [];
    model.traverse((child) => { if (child.isMesh) meshes.push(child); });
    for (const mesh of meshes) {
        const geometry = mesh.geometry;
        const [core, left, right] = splitIndexes(mesh);
        if (!left.length && !right.length) continue;
        for (const [i, indexes] of [left, right].entries()) {
            if (!indexes.length) continue;
            const { pivot, group } = stages[i];
            const piece = new THREE.Mesh(subset(geometry, indexes), mesh.material);
            piece.matrixAutoUpdate = false;
            piece.matrix.copy(mesh.matrixWorld);
            const shift = new THREE.Matrix4().makeTranslation(-pivot.x, -pivot.y, -pivot.z);
            piece.matrix.premultiply(shift);
            group.add(piece);
        }
        mesh.geometry = subset(geometry, core);
        geometry.dispose();
    }
    for (const { group, pivot, ripple } of stages) {
        group.position.copy(pivot);
        model.add(group, ripple);
    }

    const relative = new THREE.Quaternion(), fittedRotation = new THREE.Quaternion();
    const offset = new THREE.Vector3(), previousOffset = new THREE.Vector3(), fittedNose = new THREE.Vector3();
    const fit = new Float64Array(DEPARTURE[0].length);
    const modelCenter = new THREE.Vector3(0, 0, modelCenterM);
    const anchor = new THREE.Vector3(), velocity = new THREE.Vector3();
    const radial = new THREE.Vector3(), trackAxis = new THREE.Vector3(), tangent = new THREE.Vector3();
    const world = new THREE.Vector3(), cameraTarget = new THREE.Vector3(), cameraSide = new THREE.Vector3();
    const cameraUp = new THREE.Vector3(), startNose = new THREE.Vector3(), landingNose = new THREE.Vector3();
    const joinPose = new THREE.Quaternion(), worldPose = new THREE.Quaternion(), inverse = new THREE.Quaternion();
    const descentCamera = new THREE.PerspectiveCamera(48, 1, unitsPerM);
    const splashElapsed = BOOSTER_SPLASHDOWN_S - separationS;
    let cameraAvailable = false;

    function fitPose(stage, sample, position, rotation) {
        const { sign, nozzleZ } = stage;
        fittedNose.set(sign * sample[4], sample[5], sample[6]).normalize();
        position.set(sign * sample[1], sample[2], sample[3])
            .addScaledVector(fittedNose, -nozzleZ);
        position.z += nozzleZ;
        rotation.setFromUnitVectors(NOSE, fittedNose);
    }

    function update(elapsed, currentAttitude, releaseAttitude, descent) {
        cameraAvailable = elapsed >= 0 && elapsed < splashElapsed + VIEW_AFTER_CONTACT_S;
        for (const { ripple } of stages) ripple.visible = false;
        if (elapsed < 0) {
            for (const { group, pivot } of stages) {
                group.visible = true;
                group.position.copy(pivot);
                group.quaternion.identity();
            }
            return;
        }
        if (!cameraAvailable) {
            for (const { group } of stages) group.visible = false;
            return;
        }
        if (elapsed >= JOIN) {
            updateDescent(elapsed, currentAttitude, releaseAttitude, descent);
            return;
        }
        const right = DEPARTURE.findIndex(([time]) => time > elapsed);
        const a = DEPARTURE[right - 1], b = DEPARTURE[right];
        const fraction = (elapsed - a[0]) / (b[0] - a[0]);
        for (let component = 1; component < fit.length; component++) {
            fit[component] = THREE.MathUtils.lerp(a[component], b[component], fraction);
        }
        relative.copy(currentAttitude).invert().multiply(releaseAttitude);
        for (const stage of stages) {
            const { group, pivot } = stage;
            fitPose(stage, fit, offset, fittedRotation);
            group.visible = true;
            group.position.copy(pivot).sub(modelCenter).add(offset)
                .applyQuaternion(relative).add(modelCenter);
            group.quaternion.copy(relative).multiply(fittedRotation);
        }
    }

    function updateDescent(elapsed, currentAttitude, releaseAttitude, descent) {
        const end = DEPARTURE[DEPARTURE.length - 1];
        const previous = DEPARTURE[DEPARTURE.length - 2];
        const duration = splashElapsed - JOIN;
        const time = Math.min(elapsed - JOIN, duration);
        const seaRadius = descent.seaRadius;
        const contactRadius = seaRadius + CONTACT_CENTER_M * unitsPerM;
        const entryRate = -DISPLAY_ENTRY_SPEED_KM_S * 1000 * unitsPerM;
        inverse.copy(currentAttitude).invert();

        for (const stage of stages) {
            const { group, pivot, ripple } = stage;
            // Continue from the last footage-based key in an independent Earth-centered arc.
            fitPose(stage, previous, previousOffset, fittedRotation);
            fitPose(stage, end, offset, fittedRotation);
            anchor.copy(pivot).sub(modelCenter).add(offset)
                .applyQuaternion(releaseAttitude).multiplyScalar(unitsPerM).add(descent.anchor);
            velocity.subVectors(offset, previousOffset).divideScalar(end[0] - previous[0])
                .applyQuaternion(releaseAttitude).multiplyScalar(unitsPerM).add(descent.velocity);
            const startRadius = anchor.length();
            radial.copy(anchor).divideScalar(startRadius);
            const rise = velocity.dot(radial);
            tangent.copy(velocity).addScaledVector(radial, -rise);
            const angularRate = tangent.length() / startRadius;
            trackAxis.crossVectors(radial, tangent).normalize();

            const angle = cubic(0, DISPLAY_RANGE_KM * 1000 * unitsPerM / seaRadius, angularRate, 0, duration, time);
            const radius = cubic(startRadius, contactRadius, rise, entryRate, duration, time)
                + entryRate * Math.min(0.2, Math.max(0, elapsed - splashElapsed));
            radial.applyAxisAngle(trackAxis, angle);
            world.copy(radial).multiplyScalar(radius).add(descent.origin);
            group.position.copy(world).sub(descent.stackPosition).applyQuaternion(inverse).divideScalar(unitsPerM).add(modelCenter);
            joinPose.copy(releaseAttitude).multiply(fittedRotation);
            startNose.copy(NOSE).applyQuaternion(joinPose);
            landingNose.copy(radial).negate();
            worldPose.setFromUnitVectors(startNose, landingNose).multiply(joinPose);
            group.quaternion.copy(joinPose).slerp(worldPose, THREE.MathUtils.smoothstep(time, 0, duration)).premultiply(inverse);
            group.visible = radius >= seaRadius - CONTACT_CENTER_M * unitsPerM;
            if (elapsed >= splashElapsed) {
                const impactAge = (elapsed - splashElapsed) / VIEW_AFTER_CONTACT_S;
                ripple.visible = true;
                ripple.scale.setScalar(8 + 48 * impactAge);
                ripple.material.opacity = 0.72 * (1 - impactAge);
                world.copy(radial).multiplyScalar(seaRadius + unitsPerM).add(descent.origin);
                ripple.position.copy(world).sub(descent.stackPosition).applyQuaternion(inverse).divideScalar(unitsPerM).add(modelCenter);
                ripple.quaternion.setFromUnitVectors(NOSE, radial).premultiply(inverse);
            }
        }
    }

    function camera(reference, earth) {
        if (!cameraAvailable) return null;
        const booster = stages[1].group;
        booster.getWorldPosition(cameraTarget);
        earth.getWorldPosition(cameraUp);
        cameraUp.subVectors(cameraTarget, cameraUp).normalize();
        // Hold the view above the water even as the mesh passes below sea level.
        cameraSide.copy(cameraTarget).negate();
        cameraSide.addScaledVector(cameraUp, -cameraSide.dot(cameraUp));
        if (cameraSide.lengthSq() < 1e-8) cameraSide.set(0, 1, 0).cross(cameraUp);
        cameraSide.normalize();
        descentCamera.position.copy(cameraTarget).addScaledVector(cameraUp, 100 * unitsPerM)
            .addScaledVector(cameraSide, 245 * unitsPerM);
        descentCamera.up.copy(cameraUp);
        descentCamera.lookAt(cameraTarget);
        if (descentCamera.aspect !== reference.aspect || descentCamera.far !== reference.far || descentCamera.near !== unitsPerM) {
            descentCamera.aspect = reference.aspect;
            descentCamera.far = reference.far;
            descentCamera.near = unitsPerM;
            descentCamera.updateProjectionMatrix();
        }
        return descentCamera;
    }

    return { update, camera, joinSeconds: JOIN, plumeMounts: stages.map(({ group, nozzleZ }) => ({ group, nozzleZ })) };
}
