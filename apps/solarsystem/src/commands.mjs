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
//   follow(object)                    remember the selected body (keeps it in view while it moves)
//   followed()                        the selected body or null
//   mode: { get(), set(name) }        interface skin; set returns the new mode or null if unknown
//   clock: { now(), set(ms), parse(text), describe(ms) }   simulation time (UTC milliseconds)
//   pageHref()                        optional: the page's address, for `link` and the copy control
//   copyText(text)                    optional: copies text to the clipboard; returns a Promise
//   positionStatus(name)              optional: data status of a body's position at the current
//                                     simulation time ({status, notes}, see src/illumination.mjs)
//   hooks: { ... }                    effects that need the browser (see HOOKS below)
// }
//
// HOOKS (all optional; a missing hook answers that the command is unavailable here):
//   postProcessing(on), solarFilter(on), venusAtmosphere(shown), referenceSphere(),
//   splineEditor(open)
import * as THREE from 'three';
import { sceneLink } from './mode.mjs';
import { phaseAngle, illuminatedFraction, combinedPositionStatus, phaseQualifier } from './illumination.mjs';

/** On-screen travel buttons (element id -> body name in the scene). */
export const TRAVEL_BUTTONS = [
    ['Sol', 'Sun'], ['Mercurio', 'Mercury'], ['Venus', 'Venus'], ['Tierra', 'Earth'],
    ['Luna', 'Moon'], ['Marte', 'Mars'], ['Jupiter', 'Jupiter'], ['Saturno', 'Saturn'],
    ['Urano', 'Uranus'], ['Neptuno', 'Neptune']
];

/** Bodies whose orbit lines `hide orbits` / `show orbits` toggle. */
export const ORBIT_BODIES = [
    'Mercury', 'Venus', 'Earth', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune', 'Moon',
    'Io', 'Europa', 'Ganymede', 'Callisto', 'Mimas', 'Ceres', 'Pluto', 'Enceladus', 'Phobos', 'Deimos'
];

/** Every terminal command, for help text and for the verification script. */
export const COMMANDS = [
    'mode', 'mode normal', 'mode scientific',
    'date', 'date now', 'date YYYY-MM-DD[THH:MM[:SS]]', 'link',
    'goto <object>', 'jump to <object>', 'target <object>', 'view <object> from <object>',
    'approach', 'away', 'zoom', '-zoom', 'around', '-around',
    'post processor on', 'post processor off',
    'filters', 'solar filter on', 'solar filter off',
    'create spline', 'close spline editor', 'create reference sphere',
    'hide venus atmosphere', 'show venus atmosphere',
    'hide lens flares', 'show lens flares',
    'hide orbits', 'show orbits', 'hide <object>', 'show <object>',
    'load xyz', 'clear'
];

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
        const pos = new THREE.Vector3();
        object.getWorldPosition(pos);
        ctx.cameraControls.setTarget(pos.x, pos.y, pos.z, true);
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
        return sceneLink(ctx.pageHref ? ctx.pageHref() : 'https://example.invalid/', {
            mode: ctx.mode.get(), simTimeMs: ctx.clock.now(), body: sel ? sel.name : null
        });
    }

    function setOrbits(visible) {
        ORBIT_BODIES.forEach(function (body) {
            const orbit = named('OrbitOf' + body);
            if (orbit) orbit.visible = visible;
        });
    }

    function setVisible(name, visible) {
        const object = named(name);
        if (object == undefined) return null;
        object.visible = visible;
        return object;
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

        } else if (COMMAND.match(/^view \S+ from \S+$/)) {

            // view <object> from <object>: the phase of a body as seen from another one
            SplitArray = COMMAND.split(" ");
            Target = named(SplitArray[1]);
            Object3D = named(SplitArray[3]);
            if (Target == undefined || Object3D == undefined) return "\r\n Object not found.";
            if (Target === Object3D) return "\r\n Choose two different objects.";
            const alpha = viewFrom(Target, Object3D);
            if (alpha === null) {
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

        } else if (COMMAND.match(/goto .*/)) {

            SplitArray = COMMAND.split(" ");
            if (SplitArray.length > 1) {
                Target = goToName(SplitArray[1], true);
                response = Target ? "\r\n Traveling to " + Target.name : "\r\n Object not found.";
            }

        } else if (COMMAND.match(/jump to .*/)) {

            SplitArray = COMMAND.split(" ");
            if (SplitArray.length > 2) {
                Target = goToName(SplitArray[2], false);
                response = Target ? "\r\n Jumping to " + Target.name : "\r\n Object not found.";
            }

        } else if (COMMAND.match(/target .*/)) {

            SplitArray = COMMAND.split(" ");
            if (SplitArray.length > 1) {
                Target = named(SplitArray[1]);
                if (Target != undefined) {
                    setTarget(Target);
                    response = "\r\n Target set to " + Target.name;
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
            response = "\r\n (1) solar filter";

        } else if (COMMAND == "solar filter on") {
            if (!hooks.solarFilter) return unavailable("solar filter");
            hooks.solarFilter(true);
            response = "\r\n solar filter applied. STEREO Heliographic data.";

        } else if (COMMAND == "solar filter off") {
            if (!hooks.solarFilter) return unavailable("solar filter");
            hooks.solarFilter(false);
            response = "\r\n solar filter removed.";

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

            response = "\r\n not implemented fucntion";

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
        on('sim_copy_link', function () {
            const done = function (text) {
                if (!copyButton) return;
                copyButton.textContent = text;
                setTimeout(function () { copyButton.textContent = 'Copy scene link'; }, 1500);
            };
            if (!ctx.copyText) return done('Copy failed');
            ctx.copyText(currentSceneLink()).then(function () { done('Copied'); }, function () { done('Copy failed'); });
        });
    }

    return { sceneLink: currentSceneLink, execute, goPlanet, goToName, setTarget, viewFrom, setDate, setDateNow, setOrbits, setVisible, sceneState, bindControls };
}
