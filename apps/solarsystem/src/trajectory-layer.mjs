// Trajectory import, step 3 (issue #71): load a trajectory file into the scene and describe it.
//
// importTrajectory() runs the parser (#69, src/trajectory.mjs) and the transform into the model
// frame (#70, src/trajectory-transform.mjs) and refuses a file with errors. createTrajectoryLayer()
// turns an accepted trajectory into three.js objects: the path, the samples (first and last
// marked), and a marker at the position for the simulation instant. describeTrajectory() gives the
// text for both skins and the terminal.
//
// Orbital elements (issue #86): an astra-elements/1 file (src/elements.mjs, detected by its
// FORMAT line) goes through the same function. It is propagated with the two-body model of #85
// (src/propagate.mjs) over its validity range, epoch ± VALIDITY.displayDays, at a step that keeps
// the drawn path smooth; the samples then take the same transform and layer as an imported file
// and are labeled "propagated (two-body)" instead of "imported".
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
import { toScene, jdToUnixMs, tdbJdToUtcMs } from './ephemeris.mjs';
import { parseElements, FORMAT_NAME as ELEMENTS_FORMAT } from './elements.mjs';
import { propagateElements, orbitConstants, VALIDITY } from './propagate.mjs';

/** The word that labels an imported object everywhere it appears. */
export const IMPORTED = 'imported';

/** The words that label a path propagated from orbital elements (issue #86) everywhere it appears. */
export const PROPAGATED = 'propagated (two-body)';

/** Bundled orbital elements (a copy of test/fixtures/elements/bennu-2021-01-01.elements). */
export const EXAMPLE_ELEMENTS = {
    path: '../data/trajectories/bennu-2021-01-01.elements',
    title: 'Example: 101955 Bennu, osculating elements of 2021-01-01 TDB (JPL Horizons, ORX_merged_DE424), propagated with the two-body model',
};

/** Largest step between propagated points (days), and points per orbital period at least. */
export const PROPAGATION_STEP_DAYS = 1;
export const PROPAGATION_POINTS_PER_PERIOD = 200;
/** Most propagated points per path; the step grows past PROPAGATION_STEP_DAYS / ... when needed. */
export const MAX_PROPAGATED_POINTS = 20000;

/** The example bundled with the model (a copy of test/fixtures/trajectory/juno-earth-flyby-2013.csv). */
export const EXAMPLE_TRAJECTORY = {
    path: '../data/trajectories/juno-earth-flyby-2013.csv',
    title: 'Example: Juno Earth flyby, 2013-10-09 18:20 to 20:20 TDB (JPL Horizons, Juno_merged; Earth-centered, 10-minute samples)',
};

/** Largest file the loader reads (characters). */
export const MAX_TRAJECTORY_CHARS = 20e6;

/** Points drawn per path at most; each sample interval gets 1 to 32 of them. */
const PATH_POINTS = 4000;

const COLORS = { path: 0xffb020, propagatedPath: 0x6cc4ff, samples: 0xffd27a, start: 0x4fd18b, stop: 0xff5c5c, marker: 0xffffff };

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

/** UTC instant (ms since 1970) of a TDB Julian Date, with the model's time scale (now in src/ephemeris.mjs). */
export { tdbJdToUtcMs };

/**
 * How a loaded object is named in the panel and in the scene: "Juno (spacecraft) · imported",
 * or "Bennu · propagated (two-body)" with kind PROPAGATED.
 */
export function importedLabel(displayName, kind = IMPORTED) {
    return displayName + ' · ' + kind;
}

/** The label of an importTrajectory() result: imported or propagated. */
export function labelOf(imported) {
    return importedLabel(imported.displayName, imported.kind || IMPORTED);
}

/** True when the text is an astra-elements file: its FORMAT line, before the column header, names that format. */
export function isElementsText(text) {
    if (typeof text !== 'string') return false;
    const lines = text.replace(/^\uFEFF/, '').split(/\r\n|\n|\r/);
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim();
        if (line === '' || line === '#') continue;
        if (line.charAt(0) !== '#') return false;            // the column header: no FORMAT line before it
        const m = /^#\s*FORMAT\s*:\s*(.*)$/i.exec(line);
        if (m) return m[1].trim().toLowerCase().split('/')[0] === ELEMENTS_FORMAT;
    }
    return false;
}

/**
 * TDB instants for the drawn path of an element set: the validity range, epoch ± VALIDITY.displayDays,
 * every PROPAGATION_STEP_DAYS or 1/PROPAGATION_POINTS_PER_PERIOD of the period if that is shorter,
 * evenly spaced so both ends and (for an even count) the epoch are included.
 */
export function propagationTimes(elements) {
    const k = orbitConstants(elements);
    const span = 2 * VALIDITY.displayDays;
    const step = Math.min(PROPAGATION_STEP_DAYS, k.periodDays / PROPAGATION_POINTS_PER_PERIOD);
    const n = Math.min(MAX_PROPAGATED_POINTS, Math.max(2, Math.ceil(span / step)));
    const start = elements.epochJdTdb - VALIDITY.displayDays;
    const times = [];
    for (let i = 0; i <= n; i++) times.push(start + span * i / n);
    return times;
}

/** "Juno (spacecraft)" -> "Juno", "101955 Bennu (1999 RQ36)" -> "Bennu": one word for `goto` and `target` (letters, digits, hyphens). */
export function sceneNameFor(displayName, taken = () => false) {
    let words = String(displayName || '').replace(/\([^)]*\)/g, ' ').match(/[A-Za-z0-9]+/g) || [];
    // A minor planet's number ("101955 Bennu") is left out when a name with letters follows it.
    const firstNamed = words.findIndex((w) => /[A-Za-z]/.test(w));
    if (firstNamed > 0) words = words.slice(firstNamed);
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
    if (isElementsText(text)) return importElements(fileName, text, eph, taken);
    const parsed = parseTrajectory(text);
    if (parsed.errors.length) return { ok: false, fileName, stage: 'parse', errors: parsed.errors, warnings: parsed.warnings, metadata: parsed.metadata };
    const prepared = prepareTrajectory(parsed, eph);
    if (prepared.errors.length) return { ok: false, fileName, stage: 'transform', errors: prepared.errors, warnings: parsed.warnings, metadata: parsed.metadata };
    const m = parsed.metadata;
    // Spec, warning missing-object: a trajectory without OBJECT_NAME or OBJECT_ID is named after the file.
    const displayName = m.object.name || (m.object.id != null ? 'NAIF ' + m.object.id : fileName.replace(/\.[^.]*$/, ''));
    return { ok: true, kind: IMPORTED, fileName, errors: [], warnings: parsed.warnings, trajectory: prepared.trajectory,
        displayName, sceneName: sceneNameFor(displayName, taken) };
}

/**
 * An astra-elements file (issue #86): parse (#84), propagate over the validity range (#85), then
 * the same transform as a trajectory file. Nothing is accepted when any step reports an error.
 */
function importElements(fileName, text, eph, taken) {
    const parsed = parseElements(text);
    if (parsed.errors.length) return { ok: false, kind: PROPAGATED, fileName, stage: 'parse', errors: parsed.errors, warnings: parsed.warnings, metadata: parsed.metadata };
    let times;
    try { times = propagationTimes(parsed.elements); }
    catch (err) { times = null; }
    const propagated = times ? propagateElements(parsed, times)
        : { errors: [{ code: 'unsupported-orbit', message: 'The orbital period could not be computed from these elements; only elliptic orbits can be propagated.' }], warnings: [] };
    const warnings = parsed.warnings.concat(propagated.warnings || []);
    if (propagated.errors.length) return { ok: false, kind: PROPAGATED, fileName, stage: 'propagate', errors: propagated.errors, warnings, metadata: parsed.metadata };
    const prepared = prepareTrajectory(propagated, eph);
    if (prepared.errors.length) return { ok: false, kind: PROPAGATED, fileName, stage: 'transform', errors: prepared.errors, warnings, metadata: parsed.metadata };
    const m = parsed.metadata;
    const displayName = m.object.name || (m.object.id != null ? 'NAIF ' + m.object.id : fileName.replace(/\.[^.]*$/, ''));
    return { ok: true, kind: PROPAGATED, fileName, errors: [], warnings, trajectory: prepared.trajectory,
        elements: parsed.elements, elementsMetadata: m, displayName, sceneName: sceneNameFor(displayName, taken) };
}

/** Positions (scene units) relative to `origin`, as float32 vertices. */
function relativeTo(positions, origin) {
    const arr = new Float32Array(positions.length * 3);
    positions.forEach((p, i) => { arr[3 * i] = p[0] - origin[0]; arr[3 * i + 1] = p[1] - origin[1]; arr[3 * i + 2] = p[2] - origin[2]; });
    return arr;
}

// Issue #168: the path is re-centered on the marker when the marker is farther than this from the
// path's local origin. Within 0.05 au (5,864 scene units) of that origin a float32 vertex is within
// 0.0005 units (under 1 km) of its value; the vertices are rewritten each time the marker has moved
// that far.
export const RECENTER_AU = 0.05;

function pointsObject(positions, origin, color, size) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(relativeTo(positions, origin), 3));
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
function earthRelativePath(tr) {
    return tr.metadata.origin === 399 && tr.metadata.extensions && tr.metadata.extensions.X_DISPLAY_PATH === 'earth-relative';
}

export function createTrajectoryLayer(imported, unitsPerAu, createLabel) {
    const tr = imported.trajectory;
    // A propagated path (issue #86) is drawn in its own color, without a dot per computed point
    // (they are the model's, not values from a file), and its ends mark the validity range.
    const propagated = imported.kind === PROPAGATED;
    const scene = (r) => { const v = toScene(r); return [v[0] * unitsPerAu, v[1] * unitsPerAu, v[2] * unitsPerAu]; };

    const earthRelative = earthRelativePath(tr);
    const pathPosition = (jd) => {
        const r = tr.at(jd).r;
        if (!earthRelative) return scene(r);
        const center = tr.originAt(jd);
        return scene(r.map((value, i) => value - center[i]));
    };
    const samplePos = tr.samples.map((s) => pathPosition(s.jdTdb));
    // Geometry is stored relative to a local origin, so float32 vertices keep their precision far
    // from the scene origin; the group's position carries the offset in double precision. The origin
    // starts at the first sample and follows the marker (recenter, issue #168).
    let origin = samplePos[0];
    const pieces = [];   // { object, abs }: geometry objects and their vertices in scene units
    const labels = [];   // { label, abs }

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
            for (let k = 1; k < steps; k++) pts.push(pathPosition(a + (b - a) * k / steps));
        }
        pts.push(samplePos[samplePos.length - 1]);
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(relativeTo(pts, origin), 3));
        const line = new THREE.Line(geometry, new THREE.LineBasicMaterial({ color: propagated ? COLORS.propagatedPath : COLORS.path, transparent: true, opacity: 0.85 }));
        line.name = imported.sceneName + ' path line';
        path.add(line);
        pieces.push({ object: line, abs: pts });
    }
    if (!propagated) {
        const dots = pointsObject(samplePos, origin, COLORS.samples, 3);
        dots.name = imported.sceneName + ' samples';
        path.add(dots);
        pieces.push({ object: dots, abs: samplePos });
    }
    const ends = [['start', 0, COLORS.start], ['end', samplePos.length - 1, COLORS.stop]];
    for (const [label, index, color] of (samplePos.length > 1 ? ends : ends.slice(0, 1))) {
        const p = pointsObject([samplePos[index]], origin, color, 7);
        p.name = imported.sceneName + ' ' + label;
        path.add(p);
        pieces.push({ object: p, abs: [samplePos[index]] });
        if (createLabel) {
            const l = createLabel(propagated ? (label === 'start' ? 'start of validity range' : 'end of validity range')
                : samplePos.length > 1 ? (label === 'start' ? 'first sample' : 'last sample') : 'only sample', color);
            l.position.set(samplePos[index][0] - origin[0], samplePos[index][1] - origin[1], samplePos[index][2] - origin[2]);
            path.add(l);
            labels.push({ label: l, abs: samplePos[index] });
        }
    }

    // The selectable object: goto, target, hide and show use its name. Its position is the
    // marker's; outside the samples the marker is hidden and the object stays at the nearer end.
    const object = new THREE.Group();
    object.name = imported.sceneName;
    object.UserData = { Radius: 0, imported: true, propagated, label: labelOf(imported) };
    const inRange = new THREE.Group();
    inRange.name = imported.sceneName + ' marker';
    const marker = pointsObject([[0, 0, 0]], [0, 0, 0], COLORS.marker, 9);
    inRange.add(marker);
    if (createLabel) {
        const l = createLabel(object.UserData.label, COLORS.marker);
        inRange.add(l);
    }
    object.add(inRange);
    object.position.fromArray(scene(tr.at(tr.startJdTdb).r));

    /** Move the path's local origin to `o` (scene units) and rewrite its vertices relative to it. */
    function recenter(o) {
        origin = o;
        path.position.set(o[0], o[1], o[2]);
        for (const piece of pieces) {
            const attr = piece.object.geometry.getAttribute('position');
            attr.array.set(relativeTo(piece.abs, o));
            attr.needsUpdate = true;
            piece.object.geometry.computeBoundingSphere();
        }
        for (const l of labels) l.label.position.set(l.abs[0] - o[0], l.abs[1] - o[1], l.abs[2] - o[2]);
        path.updateMatrixWorld(true);
    }

    let last = { r: null, mode: TRAJECTORY_MODE.OUT_OF_RANGE, jdTdb: NaN };
    function update(jdTdb) {
        last = tr.at(jdTdb);
        if (earthRelative && Number.isFinite(jdTdb)) {
            const center = scene(tr.originAt(jdTdb));
            path.position.set(center[0] + origin[0], center[1] + origin[1], center[2] + origin[2]);
            path.updateMatrixWorld(true);
        }
        if (last.r) {
            const p = scene(last.r);
            object.position.set(p[0], p[1], p[2]);
            if (!earthRelative && Math.hypot(p[0] - origin[0], p[1] - origin[1], p[2] - origin[2]) > RECENTER_AU * unitsPerAu) recenter(p);
            inRange.visible = true;
        } else {
            const atEnd = Number.isFinite(jdTdb) && jdTdb > tr.stopJdTdb;
            const end = atEnd ? tr.stopJdTdb : tr.startJdTdb;
            if (earthRelative && Number.isFinite(jdTdb)) {
                const point = samplePos[atEnd ? samplePos.length - 1 : 0];
                const center = scene(tr.originAt(jdTdb));
                object.position.set(point[0] + center[0], point[1] + center[1], point[2] + center[2]);
            } else object.position.fromArray(scene(tr.at(end).r));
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
        get origin() { return origin; },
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
    if (imported.kind === PROPAGATED) return describePropagated(imported, state, timeScale);
    const tr = imported.trajectory, m = tr.metadata;
    const label = labelOf(imported);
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
    const displayFrame = earthRelativePath(tr) ? 'relative to Earth at the simulation time' : 'in the Sun-centered frame';
    lines.push('Display: path ' + displayFrame + ', finely sampled along the interpolation; dots mark the samples, green the first and red the last. Path and marker are unlit display aids of fixed screen size.');
    const url = src.url && /^https?:\/\//i.test(src.url) ? src.url : null;
    return { brief, now, lines, sourceUrl: url, label, originText: m.originName + ' (NAIF ' + m.origin + ')' };
}

const utcText = (timeScale, jd) => new Date(tdbJdToUtcMs(timeScale, jd)).toISOString().replace('T', ' ').replace('Z', ' UTC');
const kmText = (x) => Math.round(x).toLocaleString('en-US').replace(/,/g, ' ');

/** The validity range of a propagated path: its first and last computed instants (TDB JD). */
export function validityRange(imported) {
    const tr = imported.trajectory;
    return { startJdTdb: tr.startJdTdb, stopJdTdb: tr.stopJdTdb, days: VALIDITY.displayDays };
}

/** describeTrajectory() for a path propagated from orbital elements (issue #86). */
function describePropagated(imported, state, timeScale) {
    const tr = imported.trajectory, p = tr.propagation, em = imported.elementsMetadata;
    const label = labelOf(imported);
    const n = tr.samples.length;
    const range = formatJdTdb(tr.startJdTdb) + ' to ' + formatJdTdb(tr.stopJdTdb);
    const stepDays = (tr.stopJdTdb - tr.startJdTdb) / (n - 1);

    let now;
    if (state && state.r) {
        now = state.mode === TRAJECTORY_MODE.SAMPLE
            ? 'At the simulation time: propagated point ' + (state.sample + 1) + ' of ' + n + ', computed with the two-body model.'
            : 'At the simulation time: cubic Hermite interpolation between propagated points ' + (state.between[0] + 1) + ' and ' + (state.between[1] + 1) + ' of ' + n + ' (two-body states).';
    } else {
        const where = state && Number.isFinite(state.jdTdb) ? (state.jdTdb < tr.startJdTdb ? 'before the validity range' : 'after the validity range') : 'simulation time unknown';
        now = 'No data at the simulation time (' + where + '): the path is propagated only over its validity range, ' + range + '. Nothing is shown outside it.';
    }
    const position = state && state.r
        ? 'Position: (' + state.r.map(num).join(', ') + ') au, ecliptic J2000, from the Sun center, TDB JD ' + state.jdTdb.toFixed(6) + '.'
        : null;
    const brief = state && state.r
        ? label + ': shown at the simulation time, computed from orbital elements with a two-body model, valid ' + range + '.'
        : label + ': no data at this time. Its validity range runs from ' + range + '.';

    const src = em.source;
    const v = p.validity;
    const lines = [
        'Propagated trajectory: ' + imported.displayName + (em.object.id != null ? ' (NAIF ' + em.object.id + ')' : '')
            + ' · file ' + imported.fileName + ' · terminal name ' + imported.sceneName,
        'Elements: osculating, epoch ' + formatJdTdb(p.epochJdTdb) + ' (JD ' + p.epochJdTdb + ' TDB) · frame ' + em.frame + ' · center ' + em.centerName + ' (NAIF ' + em.center + ')'
            + ' · period ' + p.periodDays.toFixed(2) + ' d',
        'GM: ' + p.gmKm3S2.toExponential(11) + ' km^3/s^2 (file: ' + em.gm.value + ' ' + em.gm.unit + ') · source: ' + (p.gmSource || 'not stated'),
        'Model: ' + p.model + '. Assumes a ' + p.assumptions + '.',
        'Validity range: ' + range + ' (' + utcText(timeScale, tr.startJdTdb) + ' to ' + utcText(timeScale, tr.stopJdTdb) + '), the epoch ± ' + v.displayDays + ' days.'
            + ' Measured against JPL Horizons for ' + v.measuredFor + ': under ' + kmText(v.toleranceKm) + ' km within ' + v.withinDays + ' days of the epoch, under '
            + kmText(v.displayToleranceKm) + ' km within ' + v.displayDays + ' days. Other objects were not measured.',
        'Source: ' + (src.text || (src.url ? 'query URL below' : 'source not stated')) + (src.retrieved ? ' · retrieved ' + src.retrieved : ''),
        'Path: ' + n + ' propagated points every ' + stepDays.toFixed(3) + ' d, cubic Hermite between them; placed in the model frame (ecliptic J2000, Sun center, au, TDB).',
        now,
    ];
    if (position) lines.push(position);
    lines.push('Display: path in the Sun-centered frame; green marks the start and red the end of the validity range. Path and marker are unlit display aids of fixed screen size.');
    const url = src.url && /^https?:\/\//i.test(src.url) ? src.url : null;
    return { brief, now, lines, sourceUrl: url, label, originText: tr.metadata.originName + ' (NAIF ' + tr.metadata.origin + ')' };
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
