import * as THREE from 'three';
import { boosterTailoff } from './launch-plume.js';

// Split the existing glTF at the gaps beside the 4.2 m core radius. Its
// materials are shared across the three bodies, so the split is by triangle.
const CORE_EDGE_M = 4.22;
const BOOSTER_TOP_M = 55;
const BOOSTER_AXES_M = [-6.17, 6.21];
const PIVOT_HEIGHT_M = 27;
const BOOSTER_RADIUS_M = 1.85;
const BOOSTER_HALF_LENGTH_M = BOOSTER_TOP_M - PIVOT_HEIGHT_M;
const CLEARANCE_BLEND_M = 20;
// Approximate forces in SI units. NASA's Artemis II Reference Guide (p. 50)
// gives eight 89 kN separation motors per booster and a burn just under 1 s.
const SEPARATION_BURN_S = 0.9;
const SEPARATION_THRUST_N = 8 * 89000;
const SPENT_MASS_KG = 100000;
// Illustrative residual main-motor thrust: 1% of NASA's 16 MN nominal peak.
// The visible flame sets the fade window, not a measured thrust curve.
const RESIDUAL_THRUST_N = 160000;
const AFT_CANT_RAD = THREE.MathUtils.degToRad(15);
const EARTH_MU = 3.986004418e14;
const SEA_LEVEL_DENSITY = 1.225;
const DENSITY_SCALE_HEIGHT_M = 7500;
const EFFECTIVE_DRAG_AREA_M2 = 75;
const STEP_S = 0.1;
const VIEW_AFTER_CONTACT_S = 2;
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

// Integrate in inertial Earth-centered axes. Air corotates with the model Earth.
export function propagateBooster(position, velocity, separationAxis, noseAxis, seaRadius, earthSpin) {
    const path = [{ position: position.clone(), velocity: velocity.clone() }];
    const airVelocity = new THREE.Vector3(), acceleration = new THREE.Vector3();
    const middlePosition = new THREE.Vector3(), middleVelocity = new THREE.Vector3();
    const contactRadius = seaRadius + CONTACT_CENTER_M;

    function forces(point, speed, separationAcceleration, residualAcceleration) {
        const radius = point.length();
        const altitude = Math.max(0, radius - seaRadius);
        const density = SEA_LEVEL_DENSITY * Math.exp(-altitude / DENSITY_SCALE_HEIGHT_M);
        airVelocity.crossVectors(earthSpin, point).negate().add(speed);
        return acceleration.copy(point).multiplyScalar(-EARTH_MU / (radius ** 3))
            .addScaledVector(airVelocity, -0.5 * density * EFFECTIVE_DRAG_AREA_M2 * airVelocity.length() / SPENT_MASS_KG)
            .addScaledVector(separationAxis, separationAcceleration)
            .addScaledVector(noseAxis, residualAcceleration);
    }

    let impactTime = Infinity;
    for (let i = 0; i < 600 / STEP_S; i++) {
        const separationAcceleration = i < Math.round(SEPARATION_BURN_S / STEP_S)
            ? SEPARATION_THRUST_N / SPENT_MASS_KG : 0;
        const residualAcceleration = RESIDUAL_THRUST_N / SPENT_MASS_KG * boosterTailoff((i + 0.5) * STEP_S);
        middlePosition.copy(position).addScaledVector(velocity, STEP_S / 2);
        middleVelocity.copy(velocity).addScaledVector(forces(position, velocity, separationAcceleration, residualAcceleration), STEP_S / 2);
        position.addScaledVector(middleVelocity, STEP_S);
        velocity.addScaledVector(forces(middlePosition, middleVelocity, separationAcceleration, residualAcceleration), STEP_S);
        path.push({ position: position.clone(), velocity: velocity.clone() });
        const radius = position.length();
        if (radius <= contactRadius && impactTime === Infinity) {
            const previousRadius = path[i].position.length();
            impactTime = (i + (previousRadius - contactRadius) / (previousRadius - radius)) * STEP_S;
        }
        if (radius < seaRadius - CONTACT_CENTER_M) break;
    }
    return { path, impactTime };
}

// The archived stack samples do not resolve the clearance transient. Preserve
// each booster's own side while their axial extents overlap the core. Ease out
// the lateral correction once the entire booster has passed the core nozzles.
export function preserveBoosterClearance(position, axis, attachedX, coreHeightM) {
    const side = Math.sign(attachedX);
    const forwardReach = BOOSTER_HALF_LENGTH_M * Math.abs(axis.z)
        + BOOSTER_RADIUS_M * Math.hypot(axis.x, axis.y);
    const lateralReach = BOOSTER_HALF_LENGTH_M * Math.abs(axis.x)
        + BOOSTER_RADIUS_M * Math.hypot(axis.y, axis.z);
    const clearance = Math.max(Math.abs(attachedX), CORE_EDGE_M + lateralReach);
    const overlap = THREE.MathUtils.smoothstep(position.z + forwardReach, -CLEARANCE_BLEND_M, 0);
    const beyondNose = 1 - THREE.MathUtils.smoothstep(
        position.z - forwardReach, coreHeightM, coreHeightM + CLEARANCE_BLEND_M
    );
    position.x += side * Math.max(0, clearance - side * position.x) * overlap * beyondNose;
}

export function createArtemisBoosters(model, modelCenterM, unitsPerM) {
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

    const modelCenter = new THREE.Vector3(0, 0, modelCenterM);
    const radial = new THREE.Vector3(), world = new THREE.Vector3();
    const cameraTarget = new THREE.Vector3(), cameraSide = new THREE.Vector3();
    const cameraUp = new THREE.Vector3(), otherBooster = new THREE.Vector3();
    const releaseViewSide = new THREE.Vector3(), boosterOrientation = new THREE.Quaternion();
    const startNose = new THREE.Vector3(), flightNose = new THREE.Vector3();
    const velocity = new THREE.Vector3(), airVelocity = new THREE.Vector3();
    const localNose = new THREE.Vector3();
    const worldPose = new THREE.Quaternion(), inverse = new THREE.Quaternion();
    const descentCamera = new THREE.PerspectiveCamera(48, 1, unitsPerM);
    let cameraAvailable = false, releaseViewWeight = 0;

    function initialize(release, releaseAttitude) {
        const noseAxis = NOSE.clone().applyQuaternion(releaseAttitude);
        for (const stage of stages) {
            const offset = stage.pivot.clone().sub(modelCenter).applyQuaternion(releaseAttitude);
            const position = release.anchor.clone().divideScalar(unitsPerM).add(offset);
            const speed = release.velocity.clone().divideScalar(unitsPerM)
                .add(new THREE.Vector3().crossVectors(release.bodySpin, offset));
            // Model the rated motor impulse in a symmetric outward-and-aft direction.
            // Individual motor vectors and the actual impulse are unavailable.
            const separationAxis = new THREE.Vector3(stage.sign * Math.cos(AFT_CANT_RAD), 0, -Math.sin(AFT_CANT_RAD))
                .applyQuaternion(releaseAttitude);
            stage.trajectory = propagateBooster(position, speed, separationAxis, noseAxis, release.seaRadius / unitsPerM, release.earthSpin);
        }
    }

    function update(elapsed, currentAttitude, releaseAttitude, release) {
        cameraAvailable = false;
        releaseViewWeight = 1 - THREE.MathUtils.smoothstep(elapsed, 1, 5);
        for (const { ripple } of stages) ripple.visible = false;
        if (elapsed < 0) {
            for (const { group, pivot } of stages) {
                group.visible = true;
                group.position.copy(pivot);
                group.quaternion.identity();
            }
            return;
        }
        if (!stages[0].trajectory) initialize(release, releaseAttitude);
        inverse.copy(currentAttitude).invert();
        startNose.copy(NOSE).applyQuaternion(releaseAttitude);
        for (const { group, pivot, ripple, trajectory } of stages) {
            const { path, impactTime } = trajectory;
            const sample = Math.min(elapsed / STEP_S, path.length - 1);
            const index = Math.floor(sample);
            const a = path[index], b = path[Math.min(index + 1, path.length - 1)];
            world.copy(a.position).lerp(b.position, sample - index);
            const radius = world.length() * unitsPerM;
            radial.copy(world).normalize();
            group.position.copy(world).multiplyScalar(unitsPerM).add(release.origin)
                .sub(release.stackPosition).applyQuaternion(inverse).divideScalar(unitsPerM).add(modelCenter);

            // Approximate attitude by gradually aligning with air-relative velocity
            // during descent. Post-release attitude measurements are unavailable.
            velocity.copy(a.velocity).lerp(b.velocity, sample - index);
            airVelocity.crossVectors(release.earthSpin, world).negate().add(velocity);
            flightNose.copy(airVelocity).normalize();
            const alignment = THREE.MathUtils.smoothstep(elapsed, 4, 100);
            worldPose.setFromUnitVectors(startNose, flightNose).multiply(releaseAttitude);
            group.quaternion.copy(releaseAttitude).slerp(worldPose, alignment).premultiply(inverse);
            localNose.copy(NOSE).applyQuaternion(group.quaternion);
            preserveBoosterClearance(group.position, localNose, pivot.x, 2 * modelCenterM);
            group.visible = radius >= release.seaRadius - CONTACT_CENTER_M * unitsPerM;
            cameraAvailable = cameraAvailable || group.visible || elapsed < impactTime + VIEW_AFTER_CONTACT_S;
            const impactAge = (elapsed - impactTime) / VIEW_AFTER_CONTACT_S;
            if (impactAge >= 0 && impactAge < 1) {
                ripple.visible = true;
                ripple.scale.setScalar(8 + 48 * impactAge);
                ripple.material.opacity = 0.72 * (1 - impactAge);
                world.copy(radial).multiplyScalar(release.seaRadius + unitsPerM).add(release.origin);
                ripple.position.copy(world).sub(release.stackPosition).applyQuaternion(inverse).divideScalar(unitsPerM).add(modelCenter);
                ripple.quaternion.setFromUnitVectors(NOSE, radial).premultiply(inverse);
            }
        }
    }

    function camera(reference, earth) {
        if (!cameraAvailable) return null;
        stages[0].group.getWorldPosition(cameraTarget);
        stages[1].group.getWorldPosition(otherBooster);
        const spacing = cameraTarget.distanceTo(otherBooster);
        cameraTarget.lerp(otherBooster, 0.5);
        earth.getWorldPosition(cameraUp);
        cameraUp.subVectors(cameraTarget, cameraUp).normalize();
        // Hold the view above the water even as the mesh passes below sea level.
        cameraSide.copy(cameraUp).cross(otherBooster.sub(cameraTarget));
        cameraSide.addScaledVector(cameraUp, -cameraSide.dot(cameraUp));
        if (cameraSide.lengthSq() < 1e-8) cameraSide.set(0, 1, 0).cross(cameraUp);
        cameraSide.normalize();
        // Choose the cross-track view on the sunlit side of the vehicles.
        if (cameraSide.dot(cameraTarget) > 0) cameraSide.negate();
        // Look across the separation plane at jettison so the core cannot
        // obscure one booster in this view. Blend into the ocean-following view.
        stages[0].group.getWorldQuaternion(boosterOrientation);
        releaseViewSide.copy(NOSE).applyQuaternion(boosterOrientation).cross(otherBooster).normalize();
        if (releaseViewSide.dot(cameraSide) < 0) releaseViewSide.negate();
        cameraSide.lerp(releaseViewSide, releaseViewWeight).normalize();
        descentCamera.position.copy(cameraTarget).addScaledVector(cameraUp, 100 * unitsPerM * (1 - releaseViewWeight))
            .addScaledVector(cameraSide, Math.max(125 * unitsPerM, 2.1 * spacing / Math.min(1, reference.aspect)));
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

    return { update, camera, plumeMounts: stages.map(({ group, nozzleZ }) => ({ group, nozzleZ })) };
}
