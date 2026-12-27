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
const END = DEPARTURE[DEPARTURE.length - 1][0];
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

function setOpacity(materials, opacity) {
    for (const material of materials) {
        const transparent = opacity < 1;
        if (material.transparent !== transparent) {
            material.transparent = transparent;
            material.depthWrite = !transparent;
            material.needsUpdate = true;
        }
        material.opacity = opacity;
    }
}

export function createArtemisBoosters(model, modelCenterM) {
    model.updateMatrixWorld(true);
    const stages = BOOSTER_AXES_M.map((x) => {
        const pivot = new THREE.Vector3(x, 0, PIVOT_HEIGHT_M);
        return { pivot, group: new THREE.Group(), materials: [] };
    });
    const meshes = [];
    model.traverse((child) => { if (child.isMesh) meshes.push(child); });
    for (const mesh of meshes) {
        const geometry = mesh.geometry;
        const [core, left, right] = splitIndexes(mesh);
        if (!left.length && !right.length) continue;
        for (const [i, indexes] of [left, right].entries()) {
            if (!indexes.length) continue;
            const { pivot, group, materials } = stages[i];
            const material = mesh.material.clone();
            const piece = new THREE.Mesh(subset(geometry, indexes), material);
            piece.matrixAutoUpdate = false;
            piece.matrix.copy(mesh.matrixWorld);
            const shift = new THREE.Matrix4().makeTranslation(-pivot.x, -pivot.y, -pivot.z);
            piece.matrix.premultiply(shift);
            group.add(piece);
            materials.push(material);
        }
        mesh.geometry = subset(geometry, core);
        geometry.dispose();
    }
    for (const { group, pivot } of stages) {
        group.position.copy(pivot);
        model.add(group);
    }

    const relative = new THREE.Quaternion(), tilt = new THREE.Quaternion();
    const modelCenter = new THREE.Vector3(0, 0, modelCenterM);
    function update(elapsed, currentAttitude, releaseAttitude) {
        if (elapsed < 0) {
            for (const { group, pivot, materials } of stages) {
                group.visible = true;
                group.position.copy(pivot);
                group.quaternion.identity();
                setOpacity(materials, 1);
            }
            return;
        }
        if (elapsed >= END) {
            for (const { group } of stages) group.visible = false;
            return;
        }
        const right = DEPARTURE.findIndex(([time]) => time > elapsed);
        const a = DEPARTURE[right - 1], b = DEPARTURE[right];
        const fraction = (elapsed - a[0]) / (b[0] - a[0]);
        const outward = THREE.MathUtils.lerp(a[1], b[1], fraction);
        const aft = THREE.MathUtils.lerp(a[2], b[2], fraction);
        const angle = THREE.MathUtils.lerp(a[3], b[3], fraction) * Math.PI / 180;
        const opacity = 1 - THREE.MathUtils.smoothstep(elapsed, 12, END);
        relative.copy(currentAttitude).invert().multiply(releaseAttitude);
        for (const [i, { group, pivot, materials }] of stages.entries()) {
            const sign = i === 0 ? -1 : 1;
            group.visible = true;
            group.position.copy(pivot).sub(modelCenter);
            group.position.x += sign * outward;
            group.position.z -= aft;
            group.position.applyQuaternion(relative).add(modelCenter);
            group.quaternion.copy(relative).multiply(tilt.setFromAxisAngle(TILT_AXIS, sign * angle));
            setOpacity(materials, opacity);
        }
    }

    return { update };
}
