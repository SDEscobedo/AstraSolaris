import * as THREE from 'three';

// Split the existing glTF at the gaps beside the 4.2 m core radius. Its
// materials are shared across the three bodies, so the split is by triangle.
const CORE_EDGE_M = 4.22;
const BOOSTER_TOP_M = 55;
const BOOSTER_AXES_M = [-6.17, 6.21];
const PIVOT_HEIGHT_M = 27;
// Time after separation, outward displacement (m), aft displacement (m),
// and outward tilt (deg). These are presentation keys fit by eye to the
// receding silhouettes in NASA's SLS switched camera feed about T+127–137.
// They describe a short view relative to the tracked SLS, not falling trajectories.
const DEPARTURE = [
    [0, 0, 0, 0],
    [1, 3, 4, 1],
    [2, 9, 15, 2.5],
    [4, 22, 50, 5],
    [7, 45, 130, 8],
    [10, 70, 235, 10],
    [14, 110, 420, 12]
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
const TILT_AXIS = new THREE.Vector3(0, 1, 0);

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
    const stages = BOOSTER_AXES_M.map((x) => {
        const pivot = new THREE.Vector3(x, 0, PIVOT_HEIGHT_M);
        const ripple = new THREE.Mesh(rippleShape, new THREE.MeshBasicMaterial({
            color: 0xb9e3f6, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide
        }));
        ripple.visible = false;
        return { pivot, group: new THREE.Group(), ripple };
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

    const relative = new THREE.Quaternion(), tilt = new THREE.Quaternion();
    const modelCenter = new THREE.Vector3(0, 0, modelCenterM);
    const anchor = new THREE.Vector3(), velocity = new THREE.Vector3();
    const radial = new THREE.Vector3(), trackAxis = new THREE.Vector3(), tangent = new THREE.Vector3();
    const world = new THREE.Vector3(), cameraTarget = new THREE.Vector3(), cameraSide = new THREE.Vector3();
    const cameraUp = new THREE.Vector3(), startNose = new THREE.Vector3(), landingNose = new THREE.Vector3();
    const joinPose = new THREE.Quaternion(), worldPose = new THREE.Quaternion(), inverse = new THREE.Quaternion();
    const descentCamera = new THREE.PerspectiveCamera(48, 1, unitsPerM);
    const splashElapsed = BOOSTER_SPLASHDOWN_S - separationS;
    let cameraAvailable = false;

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
        const outward = THREE.MathUtils.lerp(a[1], b[1], fraction);
        const aft = THREE.MathUtils.lerp(a[2], b[2], fraction);
        const angle = THREE.MathUtils.degToRad(THREE.MathUtils.lerp(a[3], b[3], fraction));
        relative.copy(currentAttitude).invert().multiply(releaseAttitude);
        for (const [i, { group, pivot }] of stages.entries()) {
            const sign = i === 0 ? -1 : 1;
            group.visible = true;
            group.position.copy(pivot).sub(modelCenter);
            group.position.x += sign * outward;
            group.position.z -= aft;
            group.position.applyQuaternion(relative).add(modelCenter);
            group.quaternion.copy(relative).multiply(tilt.setFromAxisAngle(TILT_AXIS, sign * angle));
        }
    }

    function updateDescent(elapsed, currentAttitude, releaseAttitude, descent) {
        const [endTime, endOut, endAft, endTilt] = DEPARTURE[DEPARTURE.length - 1];
        const [prevTime, prevOut, prevAft] = DEPARTURE[DEPARTURE.length - 2];
        const duration = splashElapsed - JOIN;
        const time = Math.min(elapsed - JOIN, duration);
        const seaRadius = descent.seaRadius;
        const contactRadius = seaRadius + CONTACT_CENTER_M * unitsPerM;
        const entryRate = -DISPLAY_ENTRY_SPEED_KM_S * 1000 * unitsPerM;
        inverse.copy(currentAttitude).invert();

        for (const [i, { group, pivot, ripple }] of stages.entries()) {
            const sign = i === 0 ? -1 : 1;
            // Join exactly at the last short-separation key and continue in an Earth-centered
            // arc independently of the current SLS position. The endpoint is out over water.
            anchor.copy(pivot).sub(modelCenter);
            anchor.x += sign * endOut;
            anchor.z -= endAft;
            anchor.applyQuaternion(releaseAttitude).multiplyScalar(unitsPerM).add(descent.anchor);
            velocity.set(sign * (endOut - prevOut), 0, -(endAft - prevAft)).divideScalar(endTime - prevTime)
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
            joinPose.copy(releaseAttitude).multiply(tilt.setFromAxisAngle(TILT_AXIS, sign * THREE.MathUtils.degToRad(endTilt)));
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

    return { update, camera, joinSeconds: JOIN };
}
