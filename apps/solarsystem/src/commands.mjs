// Scene control shared by the on-screen controls and the terminal (issue #27).
//
// The terminal does not talk to a server: every command runs here, in the page, and acts on the
// same scene, camera controls, followed body, simulation clock and interface mode as the buttons.
// `createController` holds that one set of actions; `execute` is the terminal front end and
// `bindControls` wires the page's buttons to the same actions, so the two cannot drift apart.
//
// Nothing in this file needs a browser: the scene, camera controls, clock and mode are passed in,
// which is how scripts/verify-commands.mjs runs it under Node.
//
// context = {
//   scene, camera, cameraControls     THREE scene / camera and a CameraControls-like object
//   escala                            scene scale (Earth radius in scene units)
//   launchCamera(name)                select a named Artemis II camera
//   follow(object)                    remember the selected body (keeps it in view while it moves)
//   followed()                        the selected body or null
//   mode: { get(), set(name) }        interface skin; set returns the new mode or null if unknown
//   clock: { now(), set(ms), parse(text), describe(ms) }   simulation time (UTC milliseconds)
//   pageHref()                        optional: the page's address, for `link` and the copy control
//   copyText(text)                    optional: copies text to the clipboard; returns a Promise
//   positionStatus(name)              optional: data status of a body's position at the current
//                                     simulation time ({status, notes}, see src/illumination.mjs)
//   ephemerides()                     optional: loadEphemerides() result, or null while loading
//   goToGround(descend)               optional: the camera to the selected place on Earth (LC-39B)
//   prepareLaunch(ms)                 optional: during the flight to LC-39B move the clock to `ms`, and hold it
//                                     there until the camera has arrived and the Artemis II rocket is loaded
//   sceneUnitsPerAu                   scene units per au (the scene's scale), for imported trajectories
//   trajectorySource: { pick(), fetch(url) }   optional: where trajectory files come from (#71).
//                                     pick() opens a file picker; both resolve to {name, text}
//                                     (pick() to null when nothing was chosen).
//   createLabel(text, color)          optional: a text label Object3D for the scene
//   clearFollow()                     optional: deselect (an unloaded trajectory was selected)
//   onTrajectoryChange(message)       optional: called after a trajectory load, failure or unload
//   hooks: { ... }                    effects that need the browser (see HOOKS below)
// }
//
// HOOKS (all optional; a missing hook answers that the command is unavailable here):
//   postProcessing(on), solarFilter(on), sunspotFilter(on), venusAtmosphere(shown), referenceSphere(),
//   splineEditor(open), exposure() (the camera's, src/exposure-control.js). sunspotFilter(true) returns the text that describes the drawn list, or a
//   Promise of it (the sunspot lists are loaded on demand, src/sunspots.mjs).
import { ORBIT_BODIES, ORBIT_CATEGORIES, categoryFromWord } from './orbit-categories.mjs';
import * as THREE from 'three';
import { sceneLink } from './mode.mjs';
import { phaseAngle, illuminatedFraction, combinedPositionStatus, phaseQualifier } from './illumination.mjs';
import { importTrajectory, createTrajectoryLayer, describeTrajectory, dateInside, problemText, formatJdTdb, labelOf, EXAMPLE_TRAJECTORY, EXAMPLE_ELEMENTS, IMPORTED, PROPAGATED, INTERPOLATION_TEXT } from './trajectory-layer.mjs';
import { closestApproach, describeClosestApproach, closestDateArgument, closestApproachBodies } from './closest-approach.mjs';

/** On-screen travel buttons (element id -> body name in the scene). */
export const TRAVEL_BUTTONS = [
    ['Sol', 'Sun'], ['Mercurio', 'Mercury'], ['Venus', 'Venus'], ['Tierra', 'Earth'],
    ['Luna', 'Moon'], ['Estacion', 'ISS'], ['Marte', 'Mars'], ['Jupiter', 'Jupiter'], ['Saturno', 'Saturn'],
    ['Urano', 'Uranus'], ['Neptuno', 'Neptune']
];

/** Bodies whose orbit lines `hide orbits` / `show orbits` toggle, by category (src/orbit-categories.mjs). */
export { ORBIT_BODIES };

/**
 * `hide <category> orbits` or `show <category> orbits`, with the category singular or plural
 * (`hide asteroid orbits`, `hide asteroids orbits`): { category, visible }, or null for any other line.
 */
export function orbitCategoryCommand(command) {
    const m = /^(hide|show) (.+) orbits$/.exec(command);
    const category = m ? categoryFromWord(m[2]) : null;
    return category === null ? null : { category: category, visible: m[1] == 'show' };
}

/** Every terminal command, for help text and for the verification script. */
export const COMMANDS = [
    'mode', 'mode normal', 'mode scientific',
    'date', 'date now', 'date YYYY-MM-DD[THH:MM[:SS]]', 'link',
    'goto <object>', 'goto Artemis II Launch', 'jump to <object>', 'target <object>', 'view <object> from <object>',
    'camera', 'camera onboard', 'camera boosters', 'camera drone', 'camera pad', 'camera free',
    'approach', 'away', 'zoom', '-zoom', 'around', '-around',
    'post processor on', 'post processor off',
    'filters', 'solar filter on', 'solar filter off', 'sunspot filter on', 'sunspot filter off',
    'exposure', 'exposure auto', 'exposure lock', 'exposure <EV>',
    'create spline', 'close spline editor', 'create reference sphere',
    'hide venus atmosphere', 'show venus atmosphere',
    'hide lens flares', 'show lens flares',
    'hide orbits', 'show orbits',
    'hide planet orbits', 'show planet orbits', 'hide moon orbits', 'show moon orbits',
    'hide dwarf planet orbits', 'show dwarf planet orbits', 'hide asteroid orbits', 'show asteroid orbits',
    'hide comet orbits', 'show comet orbits',
    'hide <object>', 'show <object>',
    'load xyz', 'unload', 'closest <object>', 'clear'
];

/** Where `goto Artemis II Launch` and the page's launch link begin: 22 s before the liftoff at 22:35:12 UTC. */
export const LAUNCH_VIEW_MS = Date.parse('2026-04-01T22:34:50Z');

/** `goto Artemis II Launch`; the name of the event is read in any case. */
const isLaunchCommand = (command) => command.startsWith('goto ') && /^goto artemis ii launch$/i.test(command);

/** Problems listed in the terminal and the panel at most; the rest are counted. */
const MAX_LISTED = 10;

export function createController(ctx) {
    const hooks = ctx.hooks || {};
    const tmp = new THREE.Vector3();

    function named(name) { return ctx.scene.getObjectByName(name); }

    function targetDistance() {
        ctx.cameraControls.getTarget(tmp);
        return tmp.distanceTo(ctx.camera.position);
    }

    /** Select an object, aim the camera at it and move close to it (travel buttons, goto, jump to). */
    function goPlanet(object, transition = true) {
        if (isImported(object)) updateTrajectory();
        // The space station moves at 30 km/s with Earth and is 99 m across, so the camera has its own
        // flight there (src/station-flight.mjs). Without a position it stays where it is.
        if (isStation(object)) {
            const view = object.UserData.closeView();
            ctx.follow(object);
            if (view && transition && ctx.flyToStation) ctx.flyToStation();
            else if (view) ctx.cameraControls.setLookAt(view.position.x, view.position.y, view.position.z, view.target.x, view.target.y, view.target.z, false);
            return;
        }
        // A place on the ground: a descent from space, or at once at its end, 355 m from the pad (src/ground-view.js).
        if (isGround(object)) {
            ctx.follow(object);
            ctx.goToGround(transition);
            return;
        }
        const pos = new THREE.Vector3();
        object.getWorldPosition(pos);
        ctx.follow(object);
        ctx.cameraControls.setTarget(pos.x, pos.y, pos.z, transition);
        let d = object.UserData.Radius;
        if (object.name == 'Sun') d = d * 5;
        const l = pos.distanceTo(ctx.camera.position) - (d * 2.5 + ctx.escala * 2.5);
        ctx.cameraControls.dolly(l, transition);
    }

    /** Aim the camera at an object and select it, without moving closer (target). */
    function setTarget(object) {
        if (isGround(object)) return goPlanet(object, false);     // it is behind Earth from most places
        if (isImported(object)) updateTrajectory();
        if (isStation(object) && object.UserData.status() !== 'shown') return ctx.follow(object);
        const pos = new THREE.Vector3();
        object.getWorldPosition(pos);
        ctx.cameraControls.setTarget(pos.x, pos.y, pos.z, !isStation(object));
        ctx.follow(object);
    }

    /**
     * Look at `target` as seen from `observer` (issue #28): the camera is put just above the
     * observer's surface on the line between the two centers, aimed at the target, and zoomed so
     * the target's disk fills about half of the view height. The phase shown is then the phase
     * seen from the observer's center. Returns the phase angle from scene positions, or null when
     * the target is at the Sun's center (the light source has no phase).
     */
    function viewFrom(target, observer) {
        const t = new THREE.Vector3(), o = new THREE.Vector3(), s = new THREE.Vector3();
        target.getWorldPosition(t);
        observer.getWorldPosition(o);
        const sun = named('Sun');
        if (sun) sun.getWorldPosition(s);
        const dir = t.clone().sub(o);
        const distance = dir.length();
        dir.normalize();
        const lift = (observer.UserData && observer.UserData.Radius ? observer.UserData.Radius : 0) * 1.05;
        const cam = o.clone().addScaledVector(dir, lift);
        ctx.follow(target);
        ctx.cameraControls.setLookAt(cam.x, cam.y, cam.z, t.x, t.y, t.z, false);
        const radius = target.UserData && target.UserData.Radius ? target.UserData.Radius : 0;
        const angular = Math.asin(Math.min(1, radius / Math.max(distance - lift, radius)));
        const half = (ctx.camera.fov / 2) * Math.PI / 180;
        if (angular > 0) ctx.cameraControls.zoomTo(Math.max(1, (0.5 * Math.tan(half)) / Math.tan(angular)), false);
        return phaseAngle(t.toArray(), o.toArray(), s.toArray());
    }

    function goToName(name, transition = true) {
        const object = named(name);
        if (object == undefined) return null;
        goPlanet(object, transition);
        return object;
    }

    /** Set the simulation time from a UTC date string; returns the new time or NaN if invalid. */
    function setDate(text) {
        const ms = ctx.clock.parse(text);
        if (!isNaN(ms)) ctx.clock.set(ms);
        return ms;
    }

    function setDateNow() {
        ctx.clock.set(Date.now());
        return ctx.clock.now();
    }

    /** Link to the current scene (mode, simulation time, selected body); used by `link` and the copy control. */
    function currentSceneLink() {
        const sel = ctx.followed();
        // An imported or propagated trajectory can be reopened only when it was loaded from a URL
        // of this site: ?trajectory= for a trajectory file, ?elements= for orbital elements (#86).
        const url = imported ? imported.url : null;
        const body = sel && (!isImported(sel) || url) ? sel.name : null;
        const propagated = !!(imported && imported.result.kind === PROPAGATED);
        return sceneLink(ctx.pageHref ? ctx.pageHref() : 'https://example.invalid/', {
            mode: ctx.mode.get(), simTimeMs: ctx.clock.now(), body,
            trajectory: propagated ? null : url, elements: propagated ? url : null
        });
    }

    function setOrbits(visible, bodies) {
        (bodies || ORBIT_BODIES.concat('ISS')).forEach(function (body) {
            const orbit = named('OrbitOf' + body);
            if (orbit) orbit.visible = visible;
        });
    }


    function setVisible(name, visible) {
        const object = named(name);
        if (object == undefined) return null;
        if (isImported(object)) imported.layer.setVisible(visible);   // marker and path together
        else object.visible = visible;
        return object;
    }

    // -----------------------------------------------------------------------------------------
    // Imported trajectory (issue #71). One at a time: loading another replaces it, `unload`
    // removes it. A file with errors adds nothing and leaves the loaded one as it was.
    let imported = null;       // { result, layer, url }
    let lastAttempt = null;    // last importTrajectory() result (errors and warnings for the panel)
    let lastClosest = null;    // last closest approach of the loaded trajectory (issue #72): { result, lines }

    function eph() { return ctx.ephemerides ? ctx.ephemerides() : null; }

    function isImported(object) { return !!(imported && object && object === imported.layer.object); }

    /** The International Space Station (issue #211, src/station.js). */
    function isStation(object) { return !!(object && object.UserData && object.UserData.station); }

    /** Launch Complex 39B on Earth (issue #241, src/ground-view.js). */
    function isGround(object) { return !!(object && object.UserData && object.UserData.ground); }

    function simJdTdb() {
        const e = eph();
        return e ? e.timeScale.fromUnixMs(ctx.clock.now()).jdTdb : NaN;
    }

    /** Place the imported object at the simulation instant (jdTdb, TDB; default: the clock). */
    function updateTrajectory(jdTdb) {
        if (!imported) return null;
        return imported.layer.update(jdTdb === undefined ? simJdTdb() : jdTdb);
    }

    /** Pass a load or unload answer to the page (without the listed errors and warnings, which it shows itself). */
    function notify(text) {
        if (ctx.onTrajectoryChange) {
            const lines = text.split("\r\n").filter(function (l) { return l && !/^  /.test(l); });
            ctx.onTrajectoryChange(lines.map(function (l) { return l.trim(); }).join(" "));
        }
        return text;
    }

    function listProblems(kind, list) {
        const shown = list.slice(0, MAX_LISTED).map(function (p) { return "\r\n  " + kind + " " + problemText(p); });
        if (list.length > MAX_LISTED) shown.push("\r\n  … and " + (list.length - MAX_LISTED) + " more");
        return shown.join("");
    }

    function removeImported() {
        if (!imported) return null;
        const was = imported;
        const selected = isImported(ctx.followed());
        imported = null;
        lastClosest = null;
        was.layer.dispose();
        if (selected && ctx.clearFollow) ctx.clearFollow();
        return was;
    }

    /**
     * Load trajectory text into the scene: the one function behind `load xyz`, the panel's
     * controls and the ?trajectory= link. Returns the report for the terminal.
     * @param {{name?: string, text: string}} file
     * @param {string|null} url  same-origin path the file came from, or null for a local file
     */
    function loadTrajectory(file, url = null) {
        const e = eph();
        if (!e) return notify("\r\n Ephemeris data still loading; load the trajectory again in a moment.");
        const result = importTrajectory(file, e, function (name) {
            const o = named(name);
            return o != undefined && !isImported(o);
        });
        lastAttempt = result;
        if (!result.ok) {
            const n = result.errors.length;
            return notify("\r\n Not loaded: " + result.fileName + " has " + n + " error" + (n === 1 ? "" : "s") + "; nothing was plotted."
                + listProblems("error", result.errors) + listProblems("warning", result.warnings)
                + (imported ? "\r\n The trajectory already loaded (" + labelOf(imported.result) + ") is unchanged." : ""));
        }
        const reselect = isImported(ctx.followed());
        removeImported();
        const layer = createTrajectoryLayer(result, ctx.sceneUnitsPerAu, ctx.createLabel);
        ctx.scene.add(layer.path);
        ctx.scene.add(layer.object);
        imported = { result, layer, url };
        const state = updateTrajectory();
        if (reselect) setTarget(layer.object);
        const tr = result.trajectory, m = tr.metadata;
        const d = describeTrajectory(result, state, e.timeScale);
        if (result.kind === PROPAGATED) {
            const p = tr.propagation;
            return notify("\r\n Loaded " + d.label + " from " + result.fileName + ": " + tr.samples.length + " points propagated from orbital elements, "
                + formatJdTdb(tr.startJdTdb) + " to " + formatJdTdb(tr.stopJdTdb) + " (validity range, the epoch ± " + p.validity.displayDays + " days; nothing is shown outside it)."
                + "\r\n Elements: epoch " + formatJdTdb(p.epochJdTdb) + ", " + p.model + ". Source: " + (m.source.text || m.source.url || "source not stated") + "."
                + listProblems("warning", result.warnings)
                + "\r\n " + d.now + (state && state.r ? "" : " Try: date " + dateInside(result, e.timeScale))
                + "\r\n Commands: goto " + layer.object.name + ", target " + layer.object.name + ", closest <body>, unload.");
        }
        return notify("\r\n Loaded " + d.label + " from " + result.fileName + ": " + tr.samples.length + " sample" + (tr.samples.length === 1 ? "" : "s") + ", "
            + formatJdTdb(tr.startJdTdb) + " to " + formatJdTdb(tr.stopJdTdb) + ", interpolation " + INTERPOLATION_TEXT[tr.interpolation] + "."
            + "\r\n File: " + m.frame + ", origin " + m.originName + " (" + m.origin + "), " + m.timeScale + ", " + m.positionUnit
            + (m.hasVelocity ? " and " + m.velocityUnit : "") + ". Source: " + (m.source.text || m.source.url || "source not stated") + "."
            + listProblems("warning", result.warnings)
            + "\r\n " + d.now + (state && state.r ? "" : " Try: date " + dateInside(result, e.timeScale))
            + "\r\n Commands: goto " + layer.object.name + ", target " + layer.object.name + ", unload.");
    }

    /** `load xyz` and the panel's "Load trajectory file" control: pick a file, then load it. */
    function openTrajectoryFile() {
        if (!ctx.trajectorySource || !ctx.trajectorySource.pick) return Promise.resolve(unavailable("load xyz"));
        if (!eph()) return Promise.resolve(notify("\r\n Ephemeris data still loading; load the trajectory again in a moment."));
        let picked;
        try { picked = ctx.trajectorySource.pick(); }      // synchronously, inside the key or click event
        catch (err) { return Promise.resolve(notify("\r\n Could not open a file: " + err.message + ". Nothing loaded.")); }
        return Promise.resolve(picked).then(function (file) {
            return file ? loadTrajectory(file, null) : "\r\n No file chosen; nothing loaded.";
        }, function (err) {
            return notify("\r\n Could not read the file: " + (err && err.message ? err.message : err) + ". Nothing loaded.");
        });
    }

    /** Load a trajectory from a URL on the same site (?trajectory=, the bundled example). */
    function loadTrajectoryUrl(href) {
        if (!ctx.trajectorySource || !ctx.trajectorySource.fetch) return Promise.resolve(unavailable("trajectory loading"));
        let url, base;
        try {
            base = new URL(ctx.pageHref ? ctx.pageHref() : 'https://example.invalid/');
            url = new URL(String(href), base);
        } catch (err) {
            return Promise.resolve(notify("\r\n Invalid trajectory address: " + href + ". Nothing loaded."));
        }
        if (url.origin !== base.origin) {
            return Promise.resolve(notify("\r\n Refused: the trajectory address " + url.href + " is not on this site. Only files from the same origin are loaded; nothing loaded."));
        }
        const path = url.pathname + url.search;
        return Promise.resolve().then(function () { return ctx.trajectorySource.fetch(url.href); }).then(function (file) {
            return loadTrajectory(file, path);
        }, function (err) {
            return notify("\r\n Could not fetch " + path + ": " + (err && err.message ? err.message : err) + ". Nothing loaded.");
        });
    }

    function unloadTrajectory() {
        const was = removeImported();
        lastAttempt = null;
        if (!was) return "\r\n No imported trajectory to unload.";
        return notify("\r\n Unloaded " + labelOf(was.result) + " (trajectory removed from the scene).");
    }

    /**
     * Closest approach of the loaded trajectory to a body (issue #72): the one function behind
     * `closest <body>` and the Scientific panel's control. The result is kept for the panel until
     * another is computed or the trajectory is replaced or removed.
     * @returns {{ok: boolean, text: string, result?: object, lines?: string[]}}
     */
    function computeClosestApproach(bodyName) {
        const e = eph();
        if (!e) return { ok: false, text: "Ephemeris data still loading; try again in a moment." };
        if (!imported) return { ok: false, text: "No imported trajectory. Load one with load xyz (or the simulation panel), then: closest <body>." };
        const name = String(bodyName || "").trim();
        if (!name) return { ok: false, text: "Use: closest <body>, for example closest Earth. Bodies: " + closestApproachBodies(e).join(", ") + "." };
        const c = closestApproach(imported.result.trajectory, e, name);
        if (!c.ok) {
            const text = "No closest approach to " + name + ": " + c.error.message;
            lastClosest = { result: null, lines: [text] };
            return { ok: false, text };
        }
        const lines = describeClosestApproach(c.result, imported.result.trajectory, labelOf(imported.result));
        lastClosest = { result: c.result, lines };
        return { ok: true, text: lines.join("\r\n ") + "\r\n Show it: date " + closestDateArgument(c.result) + " (UTC), or Go to event in the Scientific panel.", result: c.result, lines };
    }

    /** Set the simulation clock to the last computed closest approach (UTC, to the millisecond). */
    function goToClosestApproach() {
        if (!lastClosest || !lastClosest.result) return null;
        ctx.clock.set(Math.round(lastClosest.result.utcMs));
        updateTrajectory();
        return ctx.clock.now();
    }

    /** Everything the panel shows about the imported trajectory at the simulation instant. */
    function trajectoryInfo(jdTdb) {
        const e = eph();
        const failed = lastAttempt && !lastAttempt.ok ? lastAttempt : null;
        const info = {
            loaded: !!imported,
            errors: failed ? failed.errors.map(problemText) : [],
            errorFile: failed ? failed.fileName : null,
            warnings: (failed || (imported && imported.result) || { warnings: [] }).warnings.map(problemText),
        };
        if (imported && e) {
            const state = updateTrajectory(jdTdb);
            Object.assign(info, describeTrajectory(imported.result, state, e.timeScale),
                { name: imported.layer.object.name, inRange: !!(state && state.r), propagated: imported.result.kind === PROPAGATED,
                  originBody: imported.result.trajectory.metadata.originName,
                  closest: !lastClosest ? null : lastClosest.result
                      ? { ok: true, body: lastClosest.result.body, lines: lastClosest.lines, utcMs: lastClosest.result.utcMs, date: closestDateArgument(lastClosest.result) }
                      : { ok: false, lines: lastClosest.lines } });
        }
        return info;
    }

    /** What a mode switch, a travel or a command must leave identical between skins and controls. */
    function sceneState() {
        const target = new THREE.Vector3();
        ctx.cameraControls.getTarget(target);
        const followed = ctx.followed();
        return {
            mode: ctx.mode.get(),
            selected: followed ? followed.name : null,
            camera: ctx.camera.position.toArray(),
            target: target.toArray(),
            zoom: ctx.camera.zoom,
            simMs: ctx.clock.now()
        };
    }

    function unavailable(name) { return "\r\n " + name + " is not available here."; }

    /** Added to goto/jump/target answers for an imported trajectory; empty for every other object. */
    function importedNote(object, transition = false) {
        if (isGround(object)) return ", Kennedy Space Center: " + (transition ? "a flight of about a minute from where the camera is. Drag or scroll to stop it" : "355 m south of the pad") + ". Ground and structures of 2018 to 2026; the mobile launcher and the Artemis rockets only at the dates when they were there";
        if (isStation(object)) {
            const status = object.UserData.status();
            return status === 'shown' ? "" : status === 'loading' ? " (its orbit data are still loading)"
                : status === 'offline' ? " (no position: its orbit data could not be downloaded)"
                : " (no position at this date: its orbit is known from its launch, 1998-11-20, to the last update of this page, and within a week of today)";
        }
        if (!isImported(object)) return "";
        const state = imported.layer.state;
        if (imported.result.kind === PROPAGATED)
            return " (" + PROPAGATED + " trajectory" + (state && state.r ? ")" : "; no data at this time, shown at the nearer end of its validity range)");
        return " (" + IMPORTED + " trajectory" + (state && state.r ? ")" : "; no data at this time, shown at the nearer end of its samples)");
    }

    /** Run one terminal command; returns the text to print. */
    function execute(COMMAND) {
        let response;
        let SplitArray, Target, Object3D;

        if (COMMAND.match(/^mode(\s|$)/)) {

            // mode | mode normal | mode scientific
            const arg = COMMAND.slice(4).trim();
            if (arg != "" && ctx.mode.set(arg) == null)
                return "\r\n Unknown mode. Use: mode normal, or mode scientific";
            response = "\r\n Mode: " + ctx.mode.get();

        } else if (COMMAND.trim() == "link") {

            // link: address that reopens this mode, simulation time and selected body
            response = "\r\n " + currentSceneLink();

        } else if (COMMAND.match(/^date(\s|$)/)) {

            // date | date now | date YYYY-MM-DD[THH:MM[:SS]]  (UTC)
            const arg = COMMAND.slice(4).trim();
            if (arg == "now") {
                setDateNow();
            } else if (arg != "") {
                if (isNaN(setDate(arg))) return "\r\n Invalid date. Use: date YYYY-MM-DD[THH:MM[:SS]] (UTC), or date now";
            }
            response = "\r\n " + ctx.clock.describe(ctx.clock.now());

        } else if (COMMAND === 'camera') {
            response = "\r\n Cameras: camera onboard, camera boosters, camera drone, camera pad, camera free.";
        } else if (/^camera (onboard|boosters|drone|pad|free)$/.test(COMMAND)) {
            response = ctx.launchCamera ? ctx.launchCamera(COMMAND.slice(7)) : unavailable("camera");
        } else if (COMMAND.match(/^view \S+ from \S+$/)) {

            // view <object> from <object>: the phase of a body as seen from another one
            SplitArray = COMMAND.split(" ");
            Target = named(SplitArray[1]);
            Object3D = named(SplitArray[3]);
            if (Target == undefined || Object3D == undefined) return "\r\n Object not found.";
            if (Target === Object3D) return "\r\n Choose two different objects.";
            if (isGround(Target) || isGround(Object3D)) return "\r\n LC-39B is a place on Earth, not a body to view: use goto LC-39B.";
            const absent = [Target, Object3D].filter(function (o) { return isStation(o) && o.UserData.status() !== 'shown'; })[0];
            if (absent) return "\r\n " + absent.name + " cannot be used" + importedNote(absent) + ".";
            if (isImported(Target))
                return "\r\n " + Target.name + " is " + (imported.result.kind === PROPAGATED ? "a " + PROPAGATED : "an " + IMPORTED) + " trajectory point: it has no disk or phase to view.";
            // Issue #192: an imported trajectory can be the observer, so the camera can stand where
            // a spacecraft was (for example Cassini) and the view compared with its images.
            const fromTrajectory = isImported(Object3D);
            if (fromTrajectory) updateTrajectory();
            const alpha = viewFrom(Target, Object3D);
            if (fromTrajectory) {
                const note = importedNote(Object3D);
                const status = ctx.positionStatus ? combinedPositionStatus([ctx.positionStatus(Target.name)]) : { status: 'unknown', notes: [] };
                response = "\r\n Viewing " + Target.name + " from " + Object3D.name + note + ", the camera at the trajectory's position. "
                    + (alpha === null ? "The target is at the Sun's center, the light source: no phase."
                        : "Phase angle " + alpha.toFixed(1) + " deg, " + (100 * illuminatedFraction(alpha)).toFixed(1) + " % of the disk lit; " + Target.name + ": " + phaseQualifier(status));
            } else if (alpha === null) {
                response = "\r\n Viewing " + Target.name + " from " + Object3D.name + ". It is at the Sun's center, the light source: no phase.";
            } else {
                // Label the value with the data status of both positions (tabulated, approximate
                // or unknown); without a status source it is reported as unvalidated.
                const status = ctx.positionStatus
                    ? combinedPositionStatus([ctx.positionStatus(Target.name), ctx.positionStatus(Object3D.name)])
                    : { status: 'unknown', notes: [] };
                response = "\r\n Viewing " + Target.name + " from " + Object3D.name + ". Phase angle "
                    + alpha.toFixed(1) + " deg, " + (100 * illuminatedFraction(alpha)).toFixed(1)
                    + " % of the disk lit, " + phaseQualifier(status);
            }

        } else if (COMMAND.match(/^closest(\s|$)/)) {

            // closest <body>: closest approach of the imported trajectory to a body (issue #72)
            response = "\r\n " + computeClosestApproach(COMMAND.slice(7)).text;

        } else if (isLaunchCommand(COMMAND)) {

            // goto Artemis II Launch: the flight of `goto LC-39B`, to the moments before the liftoff
            if (goToName('LC-39B', true) == null) return "\r\n Launch Complex 39B is still loading.";
            if (ctx.prepareLaunch) ctx.prepareLaunch(LAUNCH_VIEW_MS); else ctx.clock.set(LAUNCH_VIEW_MS);
            response = "\r\n Traveling to the Artemis II launch at LC-39B, Kennedy Space Center: a flight of about a minute from where the camera is. On the way the date moves to 22 s before liftoff, where the clock waits until the camera arrives";

        } else if (COMMAND.match(/goto .*/)) {

            SplitArray = COMMAND.split(" ");
            if (SplitArray.length > 1) {
                Target = goToName(SplitArray[1], true);
                response = Target ? "\r\n Traveling to " + Target.name + importedNote(Target, true) : "\r\n Object not found.";
            }

        } else if (COMMAND.match(/jump to .*/)) {

            SplitArray = COMMAND.split(" ");
            if (SplitArray.length > 2) {
                Target = goToName(SplitArray[2], false);
                response = Target ? "\r\n Jumping to " + Target.name + importedNote(Target) : "\r\n Object not found.";
            }

        } else if (COMMAND.match(/target .*/)) {

            SplitArray = COMMAND.split(" ");
            if (SplitArray.length > 1) {
                Target = named(SplitArray[1]);
                if (Target != undefined) {
                    setTarget(Target);
                    response = "\r\n Target set to " + Target.name + importedNote(Target);
                } else {
                    response = "\r\n Target not found.";
                }
            }

        } else if (COMMAND == "approach") {

            ctx.cameraControls.dolly(targetDistance() / 6, true);
            response = "\r\n Apporaching target.";

        } else if (COMMAND == "away") {

            ctx.cameraControls.dolly(-targetDistance() / 6, true);
            response = "\r\n Away from target.";

        } else if (COMMAND == "zoom") {
            ctx.cameraControls.zoom(ctx.camera.zoom / 2, true);
            response = "\r\n zoom in.";

        } else if (COMMAND == "-zoom") {
            ctx.cameraControls.zoom(-ctx.camera.zoom / 2, true);
            response = "\r\n zoom out.";

        } else if (COMMAND == "around") {
            ctx.cameraControls.rotate(Math.PI / 2, 0, true);
            response = "\r\n Camera rotation around target enabled.";

        } else if (COMMAND == "-around") {
            ctx.cameraControls.rotate(-Math.PI / 2, 0, true);
            response = "\r\n Camera rotation around target enabled.";

        } else if (COMMAND == "post processor on") {
            if (!hooks.postProcessing) return unavailable("post processor");
            hooks.postProcessing(true);
            response = "\r\n post processor on";

        } else if (COMMAND == "post processor off") {
            if (!hooks.postProcessing) return unavailable("post processor");
            hooks.postProcessing(false);
            response = "\r\n post processor off";

        } else if (COMMAND == "filters") {
            response = "\r\n (1) solar filter\r\n (2) sunspot filter";

        } else if (COMMAND == "solar filter on") {
            if (!hooks.solarFilter) return unavailable("solar filter");
            hooks.solarFilter(true);
            response = "\r\n solar filter applied. STEREO Heliographic data.";

        } else if (COMMAND == "solar filter off") {
            if (!hooks.solarFilter) return unavailable("solar filter");
            hooks.solarFilter(false);
            response = "\r\n solar filter removed.";

        } else if (COMMAND == "sunspot filter on") {
            // Sunspot groups of NOAA/USAF's daily Solar Region Summary for the simulation date.
            if (!hooks.sunspotFilter) return unavailable("sunspot filter");
            const text = hooks.sunspotFilter(true);
            const reply = function (t) { return "\r\n sunspot filter applied. " + (typeof t === "string" && t ? t : "NOAA/USAF Solar Region Summary data."); };
            if (text && typeof text.then === "function") return text.then(reply, function () { return reply(""); });
            response = reply(text);

        } else if (COMMAND == "sunspot filter off") {
            if (!hooks.sunspotFilter) return unavailable("sunspot filter");
            hooks.sunspotFilter(false);
            response = "\r\n sunspot filter removed.";

        } else if (COMMAND == "create spline") {
            if (!hooks.splineEditor) return unavailable("spline editor");
            hooks.splineEditor(true);
            response = "\r\n spline editor opened";

        } else if (COMMAND == "close spline editor") {
            if (!hooks.splineEditor) return unavailable("spline editor");
            hooks.splineEditor(false);
            response = "\r\n spline editor opened";

        } else if (COMMAND == "create reference sphere") {

            if (named('reference sphere') == undefined) {
                if (!hooks.referenceSphere) return unavailable("reference sphere");
                hooks.referenceSphere();
                response = "\r\n reference sphere created";
            } else {
                named('reference sphere').visible = true;
                response = "\r\n reference sphere already existed: shown.";
            }

        } else if (COMMAND == "hide venus atmosphere") {
            if (!hooks.venusAtmosphere) return unavailable("venus atmosphere");
            hooks.venusAtmosphere(false);
            response = "\r\n Venus atmosphere hidden";

        } else if (COMMAND == "show venus atmosphere") {
            if (!hooks.venusAtmosphere) return unavailable("venus atmosphere");
            hooks.venusAtmosphere(true);
            response = "\r\n Venus atmosphere shown";

        } else if (/^exposure( |$)/.test(COMMAND)) {
            // Exposure of the camera (issue #217): automatic, held as it is, or a value (EV at ISO 100).
            const camera = hooks.exposure ? hooks.exposure() : null, word = COMMAND.slice(9).trim();
            if (!camera) return unavailable("exposure");
            if (word === "auto") camera.setAuto();
            else if (word === "lock") camera.lock();
            else if (/^[+-]?\d+(\.\d+)?$/.test(word)) camera.set(Number(word));
            else if (word !== "") return "\r\n Use: exposure auto, exposure lock, or exposure <EV>, for example exposure 12.";
            response = (camera.auto ? "\r\n exposure automatic, now EV " : "\r\n exposure fixed at EV ") + camera.ev.toFixed(1);

        } else if (COMMAND == "hide lens flares") {
            setVisible('LensFlare', false);
            response = "\r\n Lens flares off";

        } else if (COMMAND == "show lens flares") {
            setVisible('LensFlare', true);
            response = "\r\n Lens flares on";

        } else if (COMMAND == "clear") {

            // As before: prints nothing (it does not clear the scrollback).
            response = "";

        } else if (COMMAND == "hide orbits") {

            setOrbits(false);
            response = "\r\n orbits hidden";

        } else if (COMMAND == "show orbits") {

            setOrbits(true);
            response = "\r\n orbits shown";

        } else if (orbitCategoryCommand(COMMAND) !== null) {

            const orbits = orbitCategoryCommand(COMMAND);
            setOrbits(orbits.visible, ORBIT_CATEGORIES[orbits.category]);
            response = "\r\n " + orbits.category + " orbits " + (orbits.visible ? "shown" : "hidden");

        } else if (COMMAND.match(/hide .*/)) {

            SplitArray = COMMAND.split(" ");
            if (SplitArray.length > 1) {
                SplitArray.shift();
                Object3D = setVisible(SplitArray.join(" "), false);
                response = Object3D ? "\r\n" + Object3D.name + " hiden" : "\r\n Object not found.";
            }

        } else if (COMMAND.match(/show .*/)) {

            SplitArray = COMMAND.split(" ");
            if (SplitArray.length > 1) {
                SplitArray.shift();
                Object3D = setVisible(SplitArray.join(" "), true);
                response = Object3D ? "\r\n" + Object3D.name + " shown" : "\r\n Object not found.";
            }

        } else if (COMMAND == "load xyz") {

            // Opens a file picker and loads an astra-trajectory/1 file (issue #71). The answer
            // arrives when the file has been read: a Promise of the text to print.
            return openTrajectoryFile();

        } else if (COMMAND.trim() == "unload") {

            response = unloadTrajectory();

        } else {
            response = "\r\n Unknown command <<" + COMMAND + ">>";
        }
        return response;
    }

    /**
     * Wire the page's buttons to the same actions the terminal uses: the travel buttons, the
     * Normal/Scientific switch and the Normal skin's date controls. `doc` needs getElementById.
     */
    function bindControls(doc) {
        const on = function (id, handler) {
            const element = doc.getElementById(id);
            if (element) element.addEventListener('click', handler, false);
        };
        TRAVEL_BUTTONS.forEach(function (pair) {
            on(pair[0], function () { goToName(pair[1], true); });
        });
        ['normal', 'scientific'].forEach(function (name) {
            on('mode_' + name, function () { ctx.mode.set(name); });
        });
        const dateInput = doc.getElementById('sim_date');
        const showTime = function () {
            if (dateInput) dateInput.value = new Date(ctx.clock.now()).toISOString().slice(0, 16);
        };
        on('sim_set', function () { if (dateInput) setDate(dateInput.value); });
        on('sim_now', function () { setDateNow(); showTime(); });
        const copyButton = doc.getElementById('sim_copy_link');
        on('traj_load', function () { openTrajectoryFile(); });
        on('traj_example', function () { loadTrajectoryUrl(EXAMPLE_TRAJECTORY.path); });
        on('traj_example_elements', function () { loadTrajectoryUrl(EXAMPLE_ELEMENTS.path); });
        on('traj_unload', function () { unloadTrajectory(); });
        on('traj_closest_run', function () {
            const select = doc.getElementById('traj_closest_body');
            computeClosestApproach(select ? select.value : '');
        });
        on('traj_closest_go', function () { goToClosestApproach(); });
        on('sim_copy_link', function () {
            // ctx.uiText(id, english) gives the button's text in the interface language (issue #108).
            const say = function (id, english) { return ctx.uiText ? ctx.uiText(id, english) : english; };
            const done = function (text) {
                if (!copyButton) return;
                copyButton.textContent = text;
                setTimeout(function () { copyButton.textContent = say('copySceneLink', 'Copy scene link'); }, 1500);
            };
            if (!ctx.copyText) return done(say('copyFailed', 'Copy failed'));
            ctx.copyText(currentSceneLink()).then(function () { done(say('copied', 'Copied')); }, function () { done(say('copyFailed', 'Copy failed')); });
        });
    }

    return { sceneLink: currentSceneLink, execute, goPlanet, goToName, setTarget, viewFrom, setDate, setDateNow, setOrbits, setVisible, sceneState, bindControls,
        loadTrajectory, openTrajectoryFile, loadTrajectoryUrl, unloadTrajectory, updateTrajectory, trajectoryInfo,
        closestApproach: computeClosestApproach, goToClosestApproach,
        isImported: function (name) { return isImported(named(name)); } };
}
