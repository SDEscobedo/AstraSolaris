// Trajectory import, step 3 (issue #71): load a trajectory file into the scene and describe it.
//
// importTrajectory() runs the parser (#69, src/trajectory.mjs) and the transform into the model
// frame (#70, src/trajectory-transform.mjs) and refuses a file with errors. createTrajectoryLayer()
// turns an accepted trajectory into three.js objects: the path, the samples (first and last
// marked), and a marker at the position for the simulation instant. describeTrajectory() gives the
// text for both skins and the terminal.
//
// No DOM: the scene objects are plain three.js, so scripts/verify-commands.mjs runs this under
// Node. Scene text labels (canvas sprites) are made by an optional `createLabel` callback from
// the page. Documentation: docs/trajectory-import.md, "Loading a trajectory in the model".
//
// Display conventions
//   - The path is drawn in the scene's Sun-centered frame: every point is where the object was at
//     that instant, evaluated with the same transform as the marker. Bodies move meanwhile, so
//     the path of a flyby does not curve around a planet as drawn at one instant; the marker and
//     the planet meet at the time of the encounter.
//   - Between samples the path follows the trajectory's own interpolation (cubic Hermite with
//     velocities, cubic Lagrange without), sampled finely enough to look smooth. Nothing is drawn
//     or extrapolated outside the samples.
//   - Path, sample dots and marker are display aids: unlit, a fixed size on screen.

import * as THREE from 'three';
import { parseTrajectory } from './trajectory.mjs';
import { prepareTrajectory, INTERPOLATION, TRAJECTORY_MODE } from './trajectory-transform.mjs';
import { toScene, jdToUnixMs } from './ephemeris.mjs';

/** The word that labels an imported object everywhere it appears. */
export const IMPORTED = 'imported';

/** The example bundled with the model (a copy of test/fixtures/trajectory/juno-earth-flyby-2013.csv). */
export const EXAMPLE_TRAJECTORY = {
    path: '../data/trajectories/juno-earth-flyby-2013.csv',
    title: 'Example: Juno Earth flyby, 2013-10-09 18:20 to 20:20 TDB (JPL Horizons, Juno_merged; Earth-centered, 10-minute samples)',
};

/** Largest file the loader reads (characters). */
export const MAX_TRAJECTORY_CHARS = 20e6;

/** Points drawn per path at most; each sample interval gets 1 to 32 of them. */
const PATH_POINTS = 4000;

const COLORS = { path: 0xffb020, samples: 0xffd27a, start: 0x4fd18b, stop: 0xff5c5c, marker: 0xffffff };

export const INTERPOLATION_TEXT = {
    [INTERPOLATION.HERMITE]: 'cubic Hermite (positions and velocities)',
    [INTERPOLATION.LAGRANGE]: 'cubic Lagrange through four samples (positions only)',
    [INTERPOLATION.NONE]: 'none (one sample: only that instant)',
};

/** Calendar date of a TDB Julian Date, "2013-10-09 18:20:00.000 TDB". */
export function formatJdTdb(jd) {
    // Rounded to the millisecond: JD 2456575.347222222 is 20:20:00.000, not 20:19:59.999.
    const d = new Date(Math.round(jdToUnixMs(jd)));
    return isNaN(d.getTime()) ? 'JD ' + jd + ' TDB' : d.toISOString().replace('T', ' ').replace('Z', ' TDB');
}

/** UTC instant (ms since 1970) of a TDB Julian Date, with the model's time scale. */
export function tdbJdToUtcMs(timeScale, jd) {
    const tdbMs = jdToUnixMs(jd);
    let utc = tdbMs;
    // TDB - UTC changes by milliseconds per day at most, so three passes converge.
    for (let k = 0; k < 3; k++) utc = tdbMs - timeScale.fromUnixMs(utc).tdbMinusUtc * 1000;
    return utc;
}

/** How an imported object is named in the panel and in the scene: "Juno (spacecraft) · imported". */
export function importedLabel(displayName) {
    return displayName + ' · ' + IMPORTED;
}

/** "Juno (spacecraft)" -> "Juno": one word for `goto` and `target` (letters, digits, hyphens). */
export function sceneNameFor(displayName, taken = () => false) {
    const words = String(displayName || '').replace(/\([^)]*\)/g, ' ').match(/[A-Za-z0-9]+/g) || [];
    let name = words.join('-').slice(0, 32).replace(/-+$/, '') || 'Trajectory';
    if (!/^[A-Za-z]/.test(name)) name = 'Trajectory-' + name;
    if (taken(name)) name = name.slice(0, 28) + '-' + IMPORTED;
    return name;
}

/**
 * Parse and transform a trajectory file. Nothing is accepted when the parser or the transform
 * reports an error.
 * @param {{name?: string, text: string}} file
 * @param {object} eph  loadEphemerides() result
 * @param {(name: string) => boolean} taken  true when a scene object already has this name
 * @returns {{ok: boolean, fileName: string, stage?: string, errors: object[], warnings: object[],
 *            trajectory?: object, displayName?: string, sceneName?: string}}
 */
export function importTrajectory(file, eph, taken = () => false) {
    const fileName = (file && file.name) || 'trajectory file';
    const text = file ? file.text : undefined;
    if (typeof text === 'string' && text.length > MAX_TRAJECTORY_CHARS) {
        return { ok: false, fileName, stage: 'read', warnings: [],
            errors: [{ code: 'file-too-large', message: `The file has ${text.length} characters; the model reads at most ${MAX_TRAJECTORY_CHARS}.` }] };
    }
    const parsed = parseTrajectory(text);
    if (parsed.errors.length) return { ok: false, fileName, stage: 'parse', errors: parsed.errors, warnings: parsed.warnings, metadata: parsed.metadata };
    const prepared = prepareTrajectory(parsed, eph);
    if (prepared.errors.length) return { ok: false, fileName, stage: 'transform', errors: prepared.errors, warnings: parsed.warnings, metadata: parsed.metadata };
    const m = parsed.metadata;
    // Spec, warning missing-object: a trajectory without OBJECT_NAME or OBJECT_ID is named after the file.
    const displayName = m.object.name || (m.object.id != null ? 'NAIF ' + m.object.id : fileName.replace(/\.[^.]*$/, ''));
    return { ok: true, fileName, errors: [], warnings: parsed.warnings, trajectory: prepared.trajectory,
        displayName, sceneName: sceneNameFor(displayName, taken) };
}

function pointsObject(positions, origin, color, size) {
    const arr = new Float32Array(positions.length * 3);
    positions.forEach((p, i) => { arr[3 * i] = p[0] - origin[0]; arr[3 * i + 1] = p[1] - origin[1]; arr[3 * i + 2] = p[2] - origin[2]; });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    return new THREE.Points(geometry, new THREE.PointsMaterial({ color, size, sizeAttenuation: false, depthWrite: false }));
}

/**
 * Scene objects for an imported trajectory.
 * @param {object} imported      importTrajectory() result with ok === true
 * @param {number} unitsPerAu    scene units per au (the scene's existing scale)
 * @param {(text: string, color: number) => THREE.Object3D} [createLabel]  optional text label
 * @returns {{object: THREE.Object3D, path: THREE.Object3D, update(jdTdb: number): object,
 *            setVisible(visible: boolean): void, dispose(): void}}
 */
export function createTrajectoryLayer(imported, unitsPerAu, createLabel) {
    const tr = imported.trajectory;
    const scene = (r) => { const v = toScene(r); return [v[0] * unitsPerAu, v[1] * unitsPerAu, v[2] * unitsPerAu]; };

    // Sample positions in the scene frame, each with its origin evaluated at the sample time.
    const samplePos = tr.samples.map((s) => scene(tr.at(s.jdTdb).r));
    // Geometry is stored relative to the first sample, so float32 vertices keep their precision
    // far from the scene origin; the group's position carries the offset in double precision.
    const origin = samplePos[0];

    const path = new THREE.Group();
    path.name = imported.sceneName + ' path';
    path.position.set(origin[0], origin[1], origin[2]);
    path.UserData = { imported: true };

    if (tr.samples.length > 1) {
        const intervals = tr.samples.length - 1;
        const steps = Math.max(1, Math.min(32, Math.floor(PATH_POINTS / intervals)));
        const pts = [];
        for (let i = 0; i < intervals; i++) {
            const a = tr.samples[i].jdTdb, b = tr.samples[i + 1].jdTdb;
            pts.push(samplePos[i]);
            for (let k = 1; k < steps; k++) pts.push(scene(tr.at(a + (b - a) * k / steps).r));
        }
        pts.push(samplePos[samplePos.length - 1]);
        const arr = new Float32Array(pts.length * 3);
        pts.forEach((p, i) => { arr[3 * i] = p[0] - origin[0]; arr[3 * i + 1] = p[1] - origin[1]; arr[3 * i + 2] = p[2] - origin[2]; });
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(arr, 3));
        const line = new THREE.Line(geometry, new THREE.LineBasicMaterial({ color: COLORS.path, transparent: true, opacity: 0.85 }));
        line.name = imported.sceneName + ' path line';
        path.add(line);
    }
    const dots = pointsObject(samplePos, origin, COLORS.samples, 3);
    dots.name = imported.sceneName + ' samples';
    path.add(dots);
    const ends = [['start', 0, COLORS.start], ['end', samplePos.length - 1, COLORS.stop]];
    for (const [label, index, color] of (samplePos.length > 1 ? ends : ends.slice(0, 1))) {
        const p = pointsObject([samplePos[index]], origin, color, 7);
        p.name = imported.sceneName + ' ' + label;
        path.add(p);
        if (createLabel) {
            const l = createLabel(samplePos.length > 1 ? (label === 'start' ? 'first sample' : 'last sample') : 'only sample', color);
            l.position.set(samplePos[index][0] - origin[0], samplePos[index][1] - origin[1], samplePos[index][2] - origin[2]);
            path.add(l);
        }
    }

    // The selectable object: goto, target, hide and show use its name. Its position is the
    // marker's; outside the samples the marker is hidden and the object stays at the nearer end.
    const object = new THREE.Group();
    object.name = imported.sceneName;
    object.UserData = { Radius: 0, imported: true, label: importedLabel(imported.displayName) };
    const inRange = new THREE.Group();
    inRange.name = imported.sceneName + ' marker';
    const marker = pointsObject([[0, 0, 0]], [0, 0, 0], COLORS.marker, 9);
    inRange.add(marker);
    if (createLabel) {
        const l = createLabel(object.UserData.label, COLORS.marker);
        inRange.add(l);
    }
    object.add(inRange);
    object.position.set(origin[0], origin[1], origin[2]);

    let last = { r: null, mode: TRAJECTORY_MODE.OUT_OF_RANGE, jdTdb: NaN };
    function update(jdTdb) {
        last = tr.at(jdTdb);
        if (last.r) {
            const p = scene(last.r);
            object.position.set(p[0], p[1], p[2]);
            inRange.visible = true;
        } else {
            const end = Number.isFinite(jdTdb) && jdTdb > tr.stopJdTdb ? samplePos[samplePos.length - 1] : samplePos[0];
            object.position.set(end[0], end[1], end[2]);
            inRange.visible = false;
        }
        object.updateMatrixWorld(true);
        return last;
    }

    function dispose() {
        for (const root of [path, object]) {
            root.traverse((o) => {
                if (o.geometry) o.geometry.dispose();
                if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); }
            });
            if (root.parent) root.parent.remove(root);
        }
    }

    return {
        object, path, update, dispose,
        get state() { return last; },
        setVisible(visible) { object.visible = visible; path.visible = visible; },
    };
}

const num = (x) => (Math.abs(x) >= 1e-3 || x === 0 ? x.toFixed(6) : x.toExponential(4));

/**
 * Text for the panel (both skins) and the terminal.
 * @param {object} imported  importTrajectory() result with ok === true
 * @param {object} state     trajectory.at() result for the simulation instant
 * @param {object} timeScale eph.timeScale (for UTC equivalents)
 * @returns {{brief: string, now: string, lines: string[], sourceUrl: string|null, label: string, originText: string}}
 */
export function describeTrajectory(imported, state, timeScale) {
    const tr = imported.trajectory, m = tr.metadata;
    const label = importedLabel(imported.displayName);
    const n = tr.samples.length;
    const range = formatJdTdb(tr.startJdTdb) + ' to ' + formatJdTdb(tr.stopJdTdb);
    const sample = (i) => 'sample ' + (i + 1) + ' of ' + n + ' (line ' + tr.samples[i].line + ')';

    let now;
    if (state && state.mode === TRAJECTORY_MODE.SAMPLE) {
        now = 'At the simulation time: ' + sample(state.sample) + ', the value in the file.';
    } else if (state && state.mode === TRAJECTORY_MODE.INTERPOLATED) {
        now = 'At the simulation time: interpolated between ' + sample(state.between[0]) + ' and sample ' + (state.between[1] + 1) + ' (' + INTERPOLATION_TEXT[tr.interpolation].split(' (')[0] + ').';
    } else {
        const where = state && Number.isFinite(state.jdTdb) ? (state.jdTdb < tr.startJdTdb ? 'before the first sample' : 'after the last sample') : 'simulation time unknown';
        now = 'No data at the simulation time (' + where + '): the trajectory has samples only from ' + range + '. Nothing is extrapolated.';
    }
    const position = state && state.r
        ? 'Position: (' + state.r.map(num).join(', ') + ') au, ecliptic J2000, from the Sun center, TDB JD ' + state.jdTdb.toFixed(6) + '.'
        : null;

    const brief = state && state.r
        ? label + ': shown at the simulation time, from ' + n + ' sample' + (n === 1 ? '' : 's') + '.'
        : label + ': no data at this time. Its samples run from ' + range + '.';

    const units = m.positionUnit + (m.hasVelocity ? ', ' + m.velocityUnit : ' (no velocities)');
    const src = m.source;
    const utc = (jd) => new Date(tdbJdToUtcMs(timeScale, jd)).toISOString().replace('T', ' ').replace('Z', ' UTC');
    const lines = [
        'Imported trajectory: ' + imported.displayName + (m.object.id != null ? ' (NAIF ' + m.object.id + ')' : '')
            + ' · file ' + imported.fileName + ' · terminal name ' + imported.sceneName,
        'File metadata: frame ' + m.frame + ' (' + m.frameName + ') · origin ' + m.originName + ' (NAIF ' + m.origin + ') · time scale '
            + m.timeScale + ', ' + m.timeFormat + ' · units ' + units + ' · correction ' + m.correction + ' (geometric)',
        'Source: ' + (src.text || (src.url ? 'query URL below' : 'source not stated')) + (src.retrieved ? ' · retrieved ' + src.retrieved : ''),
        'Samples: ' + n + ', ' + range + ' (' + utc(tr.startJdTdb) + ' to ' + utc(tr.stopJdTdb) + ')',
        'Interpolation: ' + INTERPOLATION_TEXT[tr.interpolation] + '; no extrapolation. Placed in the model frame (ecliptic J2000, Sun center, au, TDB); origin from the '
            + tr.originSource + '.',
        now,
    ];
    if (position) lines.push(position);
    lines.push('Display: path in the Sun-centered frame, finely sampled along the interpolation; dots mark the samples, green the first and red the last. Path and marker are unlit display aids of fixed screen size.');
    const url = src.url && /^https?:\/\//i.test(src.url) ? src.url : null;
    return { brief, now, lines, sourceUrl: url, label, originText: m.originName + ' (NAIF ' + m.origin + ')' };
}

/** UTC `date` argument for an instant inside the samples (the first sample, rounded up to the second). */
export function dateInside(imported, timeScale) {
    const tr = imported.trajectory;
    let ms = Math.ceil(tdbJdToUtcMs(timeScale, tr.startJdTdb) / 1000) * 1000;
    const stopMs = tdbJdToUtcMs(timeScale, tr.stopJdTdb);
    if (ms > stopMs) ms = Math.floor(stopMs);
    return new Date(ms).toISOString().replace(/\.000Z$/, '');
}

/** "line 7: message" for a parser or transform problem. */
export function problemText(p) {
    return (p.line ? 'line ' + p.line + ': ' : '') + p.message;
}
