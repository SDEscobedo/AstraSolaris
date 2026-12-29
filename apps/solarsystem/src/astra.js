import * as THREE from 'three';
import CameraControls from 'camera-controls';
import * as MC from './model_constructor.js';
import {PostProcessing, UpdatePostProcessingEffect, CloseGui} from './effects.js';
import * as GE from './geometry_editor.js';
import { MODES, DEFAULT_MODE, normalizeMode, modeFromSearch, urlWithMode, TRAJECTORY_PARAM, ELEMENTS_PARAM } from './mode.mjs';
import { siteForMode } from '../../../packages/shared/src/sites.mjs';
import { parseUtc } from './utc.mjs';
import { createController } from './commands.mjs';
import { createTerminalSession } from './terminal.mjs';
import { API_BASE, bodyFromSearch, bibliographyLink, objectSlug, formatAuthors, formatVenue, doiUrl } from './bibliography.mjs';
import { describePositionSources, sceneOrigin, describeElementMoon } from './position-sources.mjs';
import { eclipseState, describeEclipse } from './eclipse.mjs';
import { sunElevationDeg, describeSaturnRings } from './saturn-shadow.mjs';
import { saturnMoonShadows, describeMoonShadows, jupiterMoonShadows, JUPITER_SHADOW_MOONS } from './moon-shadows.mjs';
import { describeAtmosphere, describeCityLights, describeMoonlight } from './atmosphere.mjs';
import { phaseAngle, illuminatedFraction, heliocentricState, relativeIrradiance, phaseFromBody, positionStatus, combinedPositionStatus, phaseQualifier } from './illumination.mjs';
import { createStation } from './station.js';
import { installRealLight, createCamera } from './camera-exposure.js';
import { createExposure } from './exposure-control.js';
import { createFlight } from './station-flight.mjs';
import { createGround } from './ground-layer.js';
import { createGroundView } from './ground-view.js';
import { describeGround } from './ground-tiles.mjs';
import { describeStation } from './station-orbit.mjs';
import { EXAMPLE_TRAJECTORY, EXAMPLE_ELEMENTS } from './trajectory-layer.mjs';
import { closestApproachBodies } from './closest-approach.mjs';
import { runScriptUrl, SCRIPT_PARAM, answerLine } from './script-runner.mjs';
import { dateSweep } from './date-sweep.mjs';
import { createArtemisAscent, nearArtemisLiftoff } from './artemis-ascent.js';
import { createLaunchSound } from './launch-sound.js';
import { detectLanguage, saveLanguage, withLanguage, normalizeLanguage } from '../../../packages/shared/src/i18n.mjs';
import { localizeStatic, message as modelMessage, briefText, bodyName, joinNames } from './model-i18n.mjs';
import { SUNSPOT_DATA_BASE, listFor, yearsFor, drawSunspotMap, describeSunspots } from './sunspots.mjs';

var Postprocess = false;
var LineEditing = false;

// ---------------------------------------------------------------------------------------------
// Simulation clock. One instant (UTC milliseconds) drives every body; it runs at real-time rate
// from the chosen start. Ephemeris lookups use the same instant converted to TDB.
const sim = { baseMs: Date.now(), basePerf: performance.now(), held: false };
let EPHEMERIS = null;            // result of MC.LoadEphemerides()
let ephemerisError = null;       // set if the data could not be loaded
let panelUpdatedAt = 0;
let artemisAscent = null;
let launchSound = null;
let artemisLoadStarted = false;
let artemisManualView = false;
let artemisPreparing = false;
let launchDate = null;           // the date on its way to the launch: { at, clock, wait }, or null
let artemisCamera = null;

function simNowMs(){
    if (sim.held || artemisPreparing) return sim.baseMs;
    return sim.baseMs + (performance.now() - sim.basePerf);
}

/** Hold the simulation clock at the current instant, or let it run at the real-time rate again. */
function setSimHeld(held){
    const ms = simNowMs();
    sim.held = held;
    sim.baseMs = ms;
    sim.basePerf = performance.now();
}

function setSimTime(ms){
    artemisPreparing = false;
    launchDate = null;
    sim.baseMs = ms;
    sim.basePerf = performance.now();
}

/** Date and time to the millisecond with a time-scale label, e.g. "2030-01-01 00:00:00.000 TDB". */
function formatPrecise(ms, label){
    const d = new Date(ms);
    if (isNaN(d.getTime())) return "invalid date";
    return d.toISOString().replace('T', ' ').replace('Z', ' ' + label);
}

function formatUtc(ms){
    const d = new Date(ms);
    if (isNaN(d.getTime())) return "invalid date";
    return d.toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' UTC');
}

// Follow the body selected with the travel buttons, goto, jump to or target, so it stays in
// view while it moves along its orbit.
let followed = null;
let selectedName = null;
const followLast = new THREE.Vector3();
const _fv = new THREE.Vector3();
const _ft = new THREE.Vector3();

function follow(object){
    UseArtemisCamera(null);
    if (artemisPreparing && object !== groundView.object) setSimTime(sim.baseMs);
    flight = null;
    if (groundView && object !== groundView.object) groundView.leave();
    followed = object;
    object.getWorldPosition(followLast);
    selectedName = object.name;
    biblioChoice = null;
    const label = document.getElementById("sel_body");
    // An imported trajectory is labeled as such ("Juno (spacecraft) (imported)").
    if (label) label.textContent = SelectedLabel();
    UpdateBibliography();
}

/** Deselect (the selected imported trajectory was removed); the camera stays where it is. */
function clearFollow(){
    flight = null;
    groundView.leave();
    followed = null;
    selectedName = null;
    const label = document.getElementById("sel_body");
    if (label) label.textContent = SelectedLabel();
    UpdateBibliography();
}

/** The selected body in the interface language; an imported trajectory keeps its own label. */
function SelectedLabel(){
    if (followed == null) return T("none");
    if (followed.UserData && followed.UserData.station){
        const status = followed.UserData.status();
        const note = { loading: "stationLoading", offline: "stationOffline", date: "stationDate", before: "stationBefore" }[status];
        return T("stationName") + (note ? ". " + T(note) : "");
    }
    if (followed.UserData && followed.UserData.ground) return T("groundName");
    return followed.UserData && followed.UserData.imported ? followed.UserData.label : bodyName(followed.name, LANG);
}

// The flight to the space station (`goto ISS`): { path, t }, or null. Ends if the user moves the
// camera, selects something else or the station has no position at a new date.
let flight = null;

/** The station's close view and the camera, from Earth's center. */
function StationView(){
    const view = station.object.UserData.closeView(), earth = scene.getObjectByName("Earth system");
    if (!view || !earth) return null;
    return { earth: earth.position, position: view.position.sub(earth.position), target: view.target.sub(earth.position) };
}

function FlyToStation(){
    const view = StationView();
    if (view) flight = { path: createFlight(camera.position.clone().sub(view.earth), camera.getWorldDirection(new THREE.Vector3()), view), t: 0 };
}

function updateFlight(delta){
    const view = StationView();
    if (!view) { flight = null; return; }
    flight.t += Math.min(delta, 0.05);        // a slow frame delays the flight instead of making it jump
    const at = flight.path.at(flight.t, view), p = at.position.add(view.earth), q = at.target.add(view.earth);
    cameraControls.setLookAt(p.x, p.y, p.z, q.x, q.y, q.z, false);
    cameraControls.update(0);
    if (at.done) flight = null;
}

function updateFollow(delta){
    if (followed == null) return;
    if (followed === groundView.object){
        groundView.update(delta);
        followed.getWorldPosition(followLast);
        return;
    }
    followed.getWorldPosition(_fv);
    if (flight){
        updateFlight(delta);
        followLast.copy(_fv);
        return;
    }
    const dx = _fv.x - followLast.x, dy = _fv.y - followLast.y, dz = _fv.z - followLast.z;
    if (dx === 0 && dy === 0 && dz === 0) return;
    cameraControls.getTarget(_ft);
    // The camera flies along with the space station: any lag would leave it far behind (issue #211).
    if (followed === station.object){
        cameraControls.moveTo(_ft.x + dx, _ft.y + dy, _ft.z + dz, false);
        cameraControls.update(0);
        followLast.copy(_fv);
        return;
    }
    const jump = Math.hypot(dx, dy, dz) > 0.1 * Math.max(_ft.distanceTo(camera.position), 1);
    cameraControls.moveTo(_ft.x + dx, _ft.y + dy, _ft.z + dz, !jump);
    followLast.copy(_fv);
}

let station = null;   // the International Space Station (src/station.js)
let ground = null, groundView = null;   // the ground at Launch Complex 39B and the camera there (src/ground-layer.js, src/ground-view.js)
let darkroom = null, exposure = null;   // the camera (src/camera-exposure.js) and its exposure (src/exposure-control.js)
let camera, scene, renderer, cameraControls, controller,
escala, UA;

// ---------------------------------------------------------------------------------------------
// Interface mode (Normal / Scientific skin). Only <html data-mode> and the switch change; the
// scene, camera controls, followed body and simulation clock are not touched.
let mode = DEFAULT_MODE;

function SetMode(next, updateUrl = true){
    const m = normalizeMode(next);
    if (m == null) return null;
    mode = m;
    document.documentElement.dataset.mode = m;
    // The title link leads to the site for this mode: public site (Normal) or scientific site (Scientific).
    const siteLink = document.getElementById("site_link");
    if (siteLink) siteLink.setAttribute("href", siteForMode(m).url);
    MODES.forEach(function (name) {
        const button = document.getElementById("mode_" + name);
        if (button) button.setAttribute("aria-pressed", String(name === m));
    });
    if (updateUrl && window.history && window.history.replaceState){
        try { window.history.replaceState(window.history.state, "", urlWithMode(window.location.href, m)); }
        catch (e) { /* e.g. file:// URLs; the mode still changes */ }
    }
    UpdateBibliography();
    return m;
}

// ---------------------------------------------------------------------------------------------
// Interface language (issue #108, PROJECT.md "Languages"): English or Spanish, from ?lang=, the
// saved choice or the browser. Terminal commands and replies, and the generated scientific
// readouts, stay in English.
let LANG = 'en';

function T(id, vars){ return modelMessage(LANG, id, vars); }

function SetLanguage(next, updateUrl){
    const lang = normalizeLanguage(next) || 'en';
    LANG = lang;
    document.documentElement.lang = lang;
    localizeStatic(document.body, lang);
    ['en', 'es'].forEach(function (name) {
        const button = document.getElementById("lang_" + name);
        if (button) button.setAttribute("aria-pressed", String(name === lang));
    });
    const help = document.getElementById("terminal_help");
    if (help) help.setAttribute("href", lang === "es" ? "astra_commands_reference.html" : "astra_commands_reference_en.html");
    // Text the model set earlier: write it again in this language.
    const label = document.getElementById("sel_body");
    if (label) label.textContent = SelectedLabel();
    const hold = document.getElementById("sim_hold");
    if (hold) hold.textContent = sim.held ? T("run") : T("hold");
    const save = document.getElementById("saveLink");
    if (save) save.textContent = T("saveImage");
    const copy = document.getElementById("biblio_copy");
    if (copy) copy.textContent = T("copyLink");
    const closest = document.getElementById("traj_closest_body");
    if (closest) Array.prototype.forEach.call(closest.options, function (o) { o.textContent = bodyName(o.value, lang); });
    panelUpdatedAt = 0;
    biblioShown = undefined;
    UpdateBibliography();
    if (updateUrl){
        saveLanguage(lang, window);
        if (window.history && window.history.replaceState){
            try { window.history.replaceState(window.history.state, "", withLanguage(window.location.href, lang)); }
            catch (e) { /* e.g. file:// URLs; the language still changes */ }
        }
    }
    return lang;
}

function InitLanguage(){
    ['en', 'es'].forEach(function (name) {
        const button = document.getElementById("lang_" + name);
        if (button) button.addEventListener('click', function () { SetLanguage(name, true); });
    });
    SetLanguage(detectLanguage(window), false);
}

function InitModeSwitch(){
    // Opening mode from ?mode=normal|scientific; Normal by default. The URL is left as given.
    // The Normal / Scientific buttons are wired with the other controls (controller.bindControls).
    SetMode(modeFromSearch(window.location.search), false);
}

 var tm = new Date();
 const clock = new THREE.Clock();

    //var mesh;
    var strDownloadMime = "image/octet-stream";
class App {

    init() {

        InitModeSwitch();
        InitLanguage();

        escala = 5 //Earth size (refference for all celestial bodies)
        
        UA = 23454.8 * escala //Astronomical Unit (Mean distance from Earth to Sun)
        

        CameraControls.install( { THREE: THREE } );

        // Init scene
        scene = new THREE.Scene();
        scene.name = "Solar System";
	    scene.background = new THREE.Color( 'black' );


	    //CAMERA
	    camera = new THREE.PerspectiveCamera(
		60,
		window.innerWidth/window.innerHeight,
		0.01,
		60000*UA
        );
        camera.position.set(0,UA,3 * UA);
        

        //screenshots
        var saveLink = document.createElement('div');
        saveLink.style.position = 'absolute';
        saveLink.style.top = '10px';
        saveLink.style.width = '100%';
        saveLink.style.color = 'white !important';
        saveLink.style.textAlign = 'center';
        saveLink.innerHTML =
            '<button type="button" id="saveLink">' + T("saveImage") + '</button>';
        document.body.appendChild(saveLink);
        document.getElementById("saveLink").addEventListener('click', saveAsImage);

        //render
        // Logarithmic depth (issue #192 follow-up): with near = 0.01 and far = 60,000 au, a linear
        // depth buffer cannot separate surfaces about 100 scene units apart (Saturn's far rings and
        // its globe) when the camera is about 10^6 units away, as in `view Saturn from Earth`, so
        // the rings behind Saturn were drawn over it.
        renderer = new THREE.WebGLRenderer({
            preserveDrawingBuffer: true,
            // The picture is smoothed where it is made (src/camera-exposure.js), which needs WebGL 2.
            antialias: !window.WebGL2RenderingContext,
            logarithmicDepthBuffer: true
        });
        renderer.setSize(window.innerWidth, window.innerHeight);
        renderer.setPixelRatio( window.devicePixelRatio );
        installRealLight();
        darkroom = createCamera(renderer);
        document.body.appendChild(renderer.domElement);

        //CRATE SOLAR SYSTEM MODEL
        //Add stars and sun
        MC.AddStars(scene);
        MC.CreateSun(escala,scene,UA);

        // Simulation start: ?date=YYYY-MM-DD[THH:MM[:SS]] (UTC) in the page URL, otherwise now.
        const startupParams = new URLSearchParams(window.location.search);
        const startParam = startupParams.get('date');
        if (startParam){
            const ms = parseUtc(startParam);
            if (!isNaN(ms)) {
                setSimTime(ms);
                artemisPreparing = startupParams.get('launch') === '1'
                    && startupParams.get('body') === 'LC-39B' && nearArtemisLiftoff(ms);
            } else console.warn("Ignoring invalid date parameter: " + startParam);
        }

        // Body positions: JPL Horizons ephemerides (data/horizons/)
        MC.LoadEphemerides().then(function (eph) {
            EPHEMERIS = eph;
            FillClosestBodies(eph);
            // ?trajectory=<path on this site>: load an astra-trajectory/1 file (tests, demos; issue #71).
            // ?elements=<path on this site>: propagate an astra-elements/1 file the same way (issue #86).
            // One trajectory is shown at a time, so when both are given the elements are loaded.
            const search = new URLSearchParams(window.location.search);
            const trajectoryParam = search.get(ELEMENTS_PARAM) || search.get(TRAJECTORY_PARAM);
            const trajectoryLoaded = trajectoryParam
                ? controller.loadTrajectoryUrl(trajectoryParam).then(function (text) { console.info(text.trim()); })
                : Promise.resolve();
            // ?script=<path on this site>: run an Astra script once the data (and trajectory) are in (#90).
            trajectoryLoaded.then(StartScript, StartScript);
        }).catch(function (err) {
            ephemerisError = err;
            if (artemisPreparing && !launchDate) setSimTime(sim.baseMs);
            console.error("Ephemeris data unavailable: " + err);
            StartScript();
        });
        InitSimPanel();

        //Add planets with natural satellites
        MC.CreatePlanets(escala,UA,scene);
        //Add dwarf planets with natural satellites
        MC.CreatePlanets(escala,UA,scene,"./../data/dwarf_planets_run.csv", 0x5E4E4E);
        station = createStation(scene, UA, CreateLabel);
        exposure = createExposure(scene, UA);
        
        

        //camera controls
        cameraControls = new CameraControls( camera, renderer.domElement );
        cameraControls.dampingFactor = 0.05;
        cameraControls.draggingDampingFactor=0.25;
        cameraControls.verticalDragToForward = true;
        ground = createGround(renderer);
        groundView = createGroundView(scene, camera, cameraControls);
        ['mousedown', 'touchstart', 'wheel'].forEach(function (type) {
            renderer.domElement.addEventListener(type, function () {
                if (artemisCamera === 'drone') return;
                flight = null;
                groundView.stop();
                if (artemisAscent && artemisAscent.flying && followed === groundView.object) {
                    artemisManualView = true;
                    groundView.stopTracking(false);
                }
            }, { passive: true });
        });

        
        // Terminal and on-screen controls (travel menu, mode switch, date) share one controller,
        // so a command and its button act on the same scene state.
        controller = createController({
            scene: scene,
            camera: camera,
            cameraControls: cameraControls,
            escala: escala,
            follow: follow,
            flyToStation: FlyToStation,
            goToGround: function (descend) { groundView.start(descend); },
            launchCamera: SelectArtemisCamera,
            prepareLaunch: PrepareArtemisLaunch,
            followed: function () { return followed; },
            mode: { get: function () { return mode; }, set: SetMode },
            clock: { now: simNowMs, set: setSimTime, parse: parseUtc, describe: DescribeSimTime },
            pageHref: function () { return window.location.href; },
            uiText: function (id) { return T(id); },
            copyText: function (text) {
                return (navigator.clipboard && navigator.clipboard.writeText)
                    ? navigator.clipboard.writeText(text) : Promise.reject(new Error("no clipboard"));
            },
            positionStatus: PositionStatusNow,
            // Imported trajectories (issue #71): same scale as the bodies, files from a picker or this site.
            ephemerides: function () { return EPHEMERIS; },
            sceneUnitsPerAu: UA,
            trajectorySource: { pick: PickTrajectoryFile, fetch: FetchTrajectory },
            createLabel: CreateLabel,
            clearFollow: clearFollow,
            onTrajectoryChange: RenderTrajectoryChange,
            hooks: {
                exposure: function () { return exposure; },
                postProcessing: function (on) {
                    Postprocess = on;
                    if (on) PostProcessing(renderer); else CloseGui();
                },
                solarFilter: function (on) {
                    const sun = scene.getObjectByName('Sun'), crown = scene.getObjectByName('crown');
                    SUNSPOTS.on = false;
                    if (on) {
                        const textureSun = new THREE.TextureLoader().load('textures/heliographic_negative_bw2.jpg');
                        sun.material = MC.SunMaterial(textureSun);
                    } else {
                        sun.material = MC.SunMaterial(null);
                    }
                    crown.material.opacity = on ? 0.3 : 1;
                },
                // Sunspot groups of the daily Solar Region Summary for the simulation date (src/sunspots.mjs).
                sunspotFilter: function (on) {
                    const sun = scene.getObjectByName('Sun'), crown = scene.getObjectByName('crown');
                    SUNSPOTS.on = on;
                    crown.material.opacity = on ? 0.3 : 1;
                    if (!on) {
                        sun.material = MC.SunMaterial(null);
                        return undefined;
                    }
                    sun.material = MC.SunMaterial(SunspotTexture());
                    SUNSPOTS.shown = undefined;
                    return UpdateSunspots(simNowMs());
                },
                venusAtmosphere: function (shown) {
                    const file = shown ? 'textures/4k_venus_atmosphere.jpg' : 'textures/venus_magellan_usgs.jpg';
                    const material = new THREE.MeshStandardMaterial({map: new THREE.TextureLoader().load(file)});
                    MC.GiveAlbedo(material, shown ? 'Venus' : 'Venus surface');
                    scene.getObjectByName('Venus').material = material;
                },
                referenceSphere: function () { MC.SkyReference(100*UA, scene); },
                splineEditor: function (open) {
                    if (open){
                        const InitialPoint = new THREE.Vector3();
                        cameraControls.getPosition(InitialPoint);
                        GE.InitLineEditor(scene, camera, renderer, document, cameraControls, escala, InitialPoint);
                    } else {
                        GE.CloseLineEditor();
                    }
                    LineEditing = open;
                }
            }
        });
        controller.bindControls(document);
        InitTrajectoryPanel();
        InitBibliography();

        animate();
    }

    /** Switch the interface skin; returns the new mode, or null for an unknown name. */
    SetMode(name){
        return SetMode(name);
    }

    GetMode(){
        return mode;
    }

    /** Snapshot of the state a mode switch or a command must preserve (used for verification). */
    SceneState(){
        return controller.sceneState();
    }

    /** The descent to Launch Complex 39B: seconds since it began to move (null: not moving), and the tiles drawn and loaded (scripts/measure-descent.mjs). */
    GroundState(){
        return Object.assign({ time: groundView.time(), flying: groundView.flying() }, ground.stats);
    }

    /** Run a terminal command in the page; returns the text to print. */
    CommandExecute(COMMAND){
        return controller.execute(COMMAND);
    }
}
    

/** The drone camera takes the mouse from the page's own camera. */
function UseArtemisCamera(name) {
    if (artemisAscent && (name === 'drone' || artemisCamera === 'drone')) artemisAscent.useDrone(name === 'drone');
    artemisCamera = name;
    if (cameraControls) cameraControls.enabled = name !== 'drone';
}

function SelectArtemisCamera(name) {
    if (name === 'onboard' || name === 'boosters' || name === 'drone') {
        if (!nearArtemisLiftoff(simNowMs())) return "\r\n The Artemis II cameras are available near the launch on 2026-04-01 at 22:35 UTC.";
        if (!artemisAscent) return "\r\n The Artemis II rocket is still loading. Try camera onboard when the launch is ready.";
        UseArtemisCamera(name);
        if (name === "drone") return "\r\n Camera: drone, flying along with Artemis II. Drag to turn around it, use the wheel to go nearer.";
        return name === "boosters" ? "\r\n Camera: Artemis II boosters, beginning at separation." : "\r\n Camera: Artemis II onboard.";
    }
    UseArtemisCamera(null);
    if (name === 'pad') {
        artemisManualView = false;
        if (controller.goToName('LC-39B', false) == null) return "\r\n Launch Complex 39B is still loading.";
        return "\r\n Camera: LC-39B pad.";
    }
    artemisManualView = true;
    groundView.stopTracking(false);
    return "\r\n Camera: free view.";
}

// The date moves when the camera has left its place and turned to the Earth: after this part of the way to the
// path of the descent, and for these seconds, so that it is there long before the ground is near.
const DATE_AFTER = 0.45, DATE_SECONDS = 6;

/**
 * `goto Artemis II Launch`, once its flight has begun: the date goes to `ms` on the way, and the clock waits there
 * until the camera is at the pad and the rocket is loaded.
 */
function PrepareArtemisLaunch(ms) {
    const from = simNowMs();
    groundView.stopTracking(false);
    if (sim.held) document.getElementById('sim_hold').click();      // a held clock would never reach the liftoff
    setSimTime(from);
    artemisPreparing = true;
    launchDate = { at: dateSweep(from, ms), clock: 0, wait: DATE_AFTER * groundView.approachSeconds() };
}

function MoveLaunchDate(delta) {
    launchDate.clock += Math.min(delta, 0.05);                      // as the flight (src/ground-view.js)
    const part = (launchDate.clock - launchDate.wait) / DATE_SECONDS;
    sim.baseMs = launchDate.at(part);
    if (part < 1) return;
    launchDate = null;
    const status = document.getElementById('artemis_status');
    if (ephemerisError || status.dataset.state === 'failed') setSimTime(sim.baseMs);
    else if (artemisAscent) status.dataset.state = 'loading';       // until the camera arrives
}

async function LoadArtemisAscent(earth) {
    artemisLoadStarted = true;
    const status = document.getElementById('artemis_status');
    status.dataset.state = 'loading';
    try {
        artemisAscent = await createArtemisAscent(EPHEMERIS, earth, UA, renderer.domElement);
        scene.add(artemisAscent.object);
        launchSound = createLaunchSound(artemisAscent.place, document.getElementById('launch_sound'));
        status.dataset.state = artemisPreparing ? 'loading' : 'ready';
    } catch (error) {
        status.dataset.state = 'failed';
        if (artemisPreparing && !launchDate) setSimTime(sim.baseMs);
        console.warn('Artemis II ascent could not be loaded:', error);
    }
}

function animate() {

        const delta = clock.getDelta();
	    const elapsed = clock.getElapsedTime();
        const updated = cameraControls.update( delta );
        
        requestAnimationFrame(animate);
        if (launchDate) MoveLaunchDate(delta);
        const ms = simNowMs();
        const t = EPHEMERIS ? EPHEMERIS.timeScale.fromUnixMs(ms) : null;
        MC.SolarSystemUpdate(scene, camera, { ms: ms, jdTdb: t ? t.jdTdb : undefined });
        controller.updateTrajectory(t ? t.jdTdb : NaN);
        const launchWindow = t && nearArtemisLiftoff(ms);
        const launchStatus = document.getElementById('artemis_status');
        if (launchStatus.hidden === Boolean(launchWindow)) launchStatus.hidden = document.getElementById('launch_sound_row').hidden = !launchWindow;
        if (launchWindow && !artemisLoadStarted) {
            const earth = scene.getObjectByName('Earth');
            if (earth && earth.isMesh) LoadArtemisAscent(earth);
        }
        if (artemisAscent) artemisAscent.update(ms);
        station.update(ms);
        groundView.prepare();
        updateFollow(delta);
        if (artemisAscent && artemisAscent.flying && followed === groundView.object) {
            if (!artemisManualView) groundView.trackAscent(artemisAscent.object.position);
        } else {
            groundView.stopTracking(true);
            if (!artemisAscent || !artemisAscent.flying) artemisManualView = false;
        }
        if (artemisCamera && !nearArtemisLiftoff(ms)) UseArtemisCamera(null);
        const flightView = artemisCamera && !artemisPreparing && artemisAscent && artemisAscent.object.visible
            ? artemisCamera === 'onboard' ? artemisAscent.onboardCamera : artemisCamera === 'drone' ? artemisAscent.droneCamera : artemisAscent.boosterCamera
            : null;
        const view = (flightView && flightView(camera)) || camera;
        ground.update(scene, view, delta, view === camera ? groundView.ahead : null, ms, artemisAscent && artemisAscent.object.visible);
        // Ground sets its normal near plane. Restore the flight camera's close-focus plane.
        if (view !== camera) {
            flightView(camera);
            MC.UpdateAtmosphere(scene, view, t.jdTdb);
        }
        if (artemisAscent && launchStatus.dataset.state === 'loading'
            && !launchDate && (!artemisPreparing || (followed === groundView.object && !groundView.flying() && (groundView.stopped() || ground.launchReady())))) {
            if (artemisPreparing) setSimTime(ms);
            launchStatus.dataset.state = 'ready';
        }
        if (launchSound) launchSound.update(artemisAscent.seconds, launchWindow ? artemisAscent.earOf(view) : null, view !== camera, sim.held || artemisPreparing);
        TrackCameraRest();
        const now = performance.now();
        if (now - panelUpdatedAt > 250) { UpdateSimPanel(ms, t); panelUpdatedAt = now; }
        if (SUNSPOTS.on && !SUNSPOTS.pending && SunspotKey(ms) !== SUNSPOTS.checked) UpdateSunspots(ms);
        if (LineEditing === true) GE.SplinesRenderSetup();
        const plumeLight = artemisAscent ? artemisAscent.prepareLight(view) : 0;
        const flame = artemisAscent && artemisAscent.object.visible ? plumeLight : null;
        station.prepare(view, renderer.domElement.height);
        exposure.update(delta, now, EPHEMERIS !== null, view, flame);
        MC.UpdateExposure(scene);
        const flares = scene.getObjectByName("LensFlare");
        // Lens flares and the effects read the screen, so the scene is drawn straight to it.
        darkroom.take(function (target) {
            if (Postprocess === true) UpdatePostProcessingEffect(scene,view);
            else renderer.render(scene, view);
            station.render(renderer, view, target);
        }, Postprocess === true || !!(flares && flares.visible));
        
}

// ---------------------------------------------------------------------------------------------
// Sunspot filter: the sunspot groups of NOAA/USAF's daily Solar Region Summary (data/sunspots/,
// scripts/fetch-sunspots.mjs), drawn on a map in the Sun's Carrington frame. The Sun mesh turns
// with the IAU rotation model, whose longitudes are Carrington longitudes, so the spots stay on the
// right meridians as the Sun rotates. The map is redrawn when the simulation reaches another list.
const SUNSPOT_MAP_WIDTH = 4096;
const SUNSPOTS = { on: false, index: null, indexRequest: null, years: {}, canvas: null, texture: null,
    shown: undefined, checked: undefined, pending: false };

/** Which list an instant uses: lists are valid at 24:00 UTC, so the nearest one changes at 12:00 UTC. */
function SunspotKey(ms){ return Math.round(ms / 86400000); }

function SunspotTexture(){
    if (!SUNSPOTS.texture){
        SUNSPOTS.canvas = document.createElement('canvas');
        SUNSPOTS.canvas.width = SUNSPOT_MAP_WIDTH;
        SUNSPOTS.canvas.height = SUNSPOT_MAP_WIDTH / 2;
        drawSunspotMap(SUNSPOTS.canvas.getContext('2d'), SUNSPOTS.canvas.width, SUNSPOTS.canvas.height, []);
        SUNSPOTS.texture = new THREE.CanvasTexture(SUNSPOTS.canvas);
    }
    return SUNSPOTS.texture;
}

function SunspotJson(file){
    return fetch(SUNSPOT_DATA_BASE + file, { credentials: "same-origin" }).then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status + " for " + file);
        return res.json();
    });
}

/** The stored lists (days) that an instant may use: its year and, near New Year, the next or previous one. */
function SunspotDays(ms){
    if (!SUNSPOTS.indexRequest) SUNSPOTS.indexRequest = SunspotJson("index.json").then(function (index) { SUNSPOTS.index = index; return index; });
    return SUNSPOTS.indexRequest.then(function (index) {
        const years = yearsFor(ms).filter(function (y) { return index.years[String(y)]; });
        return Promise.all(years.map(function (y) {
            if (!SUNSPOTS.years[y]) SUNSPOTS.years[y] = SunspotJson(index.years[String(y)].file).then(function (d) { return d.days; });
            return SUNSPOTS.years[y];
        }));
    }).then(function (parts) { return Object.assign.apply(null, [{}].concat(parts)); });
}

/** Draw the list for `ms` if it is not the one shown; resolves to the terminal text that describes it. */
function UpdateSunspots(ms){
    SUNSPOTS.pending = true;
    SUNSPOTS.checked = SunspotKey(ms);
    return SunspotDays(ms).then(function (days) {
        const list = listFor(days, ms);
        const key = list ? list.day : "none";
        if (SUNSPOTS.on && key !== SUNSPOTS.shown){
            SunspotTexture();
            drawSunspotMap(SUNSPOTS.canvas.getContext('2d'), SUNSPOTS.canvas.width, SUNSPOTS.canvas.height, list ? list.regions : []);
            SUNSPOTS.texture.needsUpdate = true;
            SUNSPOTS.shown = key;
        }
        return describeSunspots(SUNSPOTS.index, list, ms);
    }, function (error) {
        console.warn("Sunspot lists could not be loaded: " + error.message);
        SUNSPOTS.indexRequest = null;
        return "The sunspot lists could not be loaded (" + error.message + ").";
    }).then(function (text) { SUNSPOTS.pending = false; return text; });
}

// ---------------------------------------------------------------------------------------------
// Astra scripts from the page address (?script=, issue #90; src/script-runner.mjs). Each line goes
// through the terminal's controller. Before each line the page waits until the scene has been
// redrawn and the camera has stopped moving (or 5 s have passed), as a person typing would.
let frameNumber = 0;
let cameraQuietFrames = 0;
let lastCameraZoom = 1;
const lastCameraPosition = new THREE.Vector3();
const _rt = new THREE.Vector3();
let scriptStarted = false;

/** Count frames in which the camera moved less than 1e-4 of its distance to the target. */
function TrackCameraRest(){
    cameraControls.getTarget(_rt);
    const distance = Math.max(_rt.distanceTo(camera.position), 1e-9);
    const moved = camera.position.distanceTo(lastCameraPosition) / distance;
    const zoomed = Math.abs(camera.zoom - lastCameraZoom) / Math.max(camera.zoom, 1e-9);
    cameraQuietFrames = (!flight && !groundView.flying() && moved < 1e-4 && zoomed < 1e-4) ? cameraQuietFrames + 1 : 0;
    lastCameraPosition.copy(camera.position);
    lastCameraZoom = camera.zoom;
    frameNumber++;
}

/** Resolves when two frames have been drawn and the camera has been still for three. */
function WaitForScene(){
    const startFrame = frameNumber, started = performance.now();
    return new Promise(function (resolve) {
        const poll = function () {
            if ((frameNumber - startFrame >= 2 && cameraQuietFrames >= 3) || performance.now() - started > 5000) resolve();
            else requestAnimationFrame(poll);
        };
        requestAnimationFrame(poll);
    });
}

function FetchScriptText(url){
    return fetch(url, { credentials: "same-origin", headers: { Accept: "text/plain" } }).then(function (res) {
        if (res.url && new URL(res.url).origin !== window.location.origin) throw new Error("redirected to another site");
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.text();
    });
}

function StartScript(){
    const param = new URLSearchParams(window.location.search).get(SCRIPT_PARAM);
    if (!param || scriptStarted) return;
    scriptStarted = true;
    runScriptUrl(param, {
        pageHref: window.location.href,
        fetchText: FetchScriptText,
        importModule: function (url) { return import(url); },
        execute: function (line) { return controller.execute(line); },
        settle: WaitForScene,
        onUpdate: RenderScriptPanel
    }).then(function (state) {
        state.results.forEach(function (r) { console.info("Astra script line " + r.line + ": " + r.text + " -> " + answerLine(r.answer)); });
        console.info("Astra script " + state.path + ": " + state.message);
    });
}

/** Scientific panel: which script ran, how, and each line's answer. */
function RenderScriptPanel(state){
    const section = el("script_section");
    if (!section) return;
    section.hidden = false;
    section.dataset.status = state.status;
    const kind = state.kind === "javascript" ? "compiled JavaScript" : (state.kind === "astra" ? "terminal script source" : "");
    el("script_name").textContent = state.path + (kind ? " (" + kind + ")" : "");
    const how = state.compiler ? "Terminal profile of Astra " + state.spec + ", terminal script compiler " + state.compiler + ". " : "";
    const progress = state.status === "running" ? "Running: " + state.results.length + " of " + state.total + " commands done." : state.message;
    el("script_status").textContent = how + (progress || "Loading\u2026");
    const list = el("script_results");
    list.textContent = "";
    state.results.forEach(function (r) {
        const li = document.createElement("li");
        const answer = answerLine(r.answer);
        li.textContent = "line " + r.line + ": " + r.text + (answer ? " \u2192 " + (answer.length > 160 ? answer.slice(0, 159) + "\u2026" : answer) : "");
        list.appendChild(li);
    });
    const errors = el("script_errors");
    errors.hidden = state.errors.length === 0;
    errors.textContent = "";
    state.errors.forEach(function (e) {
        const li = document.createElement("li");
        li.textContent = e;
        errors.appendChild(li);
    });
}

function saveAsImage() {
        var imgData, imgNode;

        try {
            var strMime = "image/jpeg";
            imgData = renderer.domElement.toDataURL(strMime);

            saveFile(imgData.replace(strMime, strDownloadMime), "Astra_Solaris_Screenshot.jpg");

        } catch (e) {
            console.log(e);
            return;
        }

}

var saveFile = function (strData, filename) {
    var link = document.createElement('a');
    if (typeof link.download === 'string') {
        document.body.appendChild(link); //Firefox requires the link to be in the body
        link.download = filename;
        link.href = strData;
        link.click();
        document.body.removeChild(link); //remove the link when done
    } else {
        location.replace(uri);
    }
}    
    

// ---------------------------------------------------------------------------------------------
// Simulation time and data-status panel (#sim_panel in app/solarsystem.html)

function coverageText(){
    const c = EPHEMERIS.manifest.coverage;
    return c.start + " to " + c.stop + " " + c.timeScale;
}

/** One-line description of the simulation time and the data used for positions. */
function DescribeSimTime(ms){
    let text = formatUtc(ms);
    if (ephemerisError) return text + ". Ephemeris data unavailable; bodies are hidden.";
    if (!EPHEMERIS) return text + ". Ephemeris data still loading.";
    const t = EPHEMERIS.timeScale.fromUnixMs(ms);
    text += " (TDB = UTC + " + t.tdbMinusUtc.toFixed(3) + " s). ";
    const tr = controller ? controller.trajectoryInfo(t.jdTdb) : null;
    return text + PositionSources(t.jdTdb).line + (tr && tr.loaded ? " " + tr.brief : "");
}

/**
 * Data status of the displayed positions at jdTdb (Julian Date, TDB): which bodies come from the
 * Horizons tables and which are approximate, named (src/position-sources.mjs). Evaluated for the
 * given instant, so `date` describes the date it has just set, not the last frame drawn.
 */
function PositionSources(jdTdb){
    let names = MC.DynamicBodyNames();
    if (names.length === 0) names = Object.keys(EPHEMERIS.bodies);   // scene still being built
    return describePositionSources(EPHEMERIS, names, jdTdb);
}

function el(id){ return document.getElementById(id); }

function InitSimPanel(){
    if (!el("sim_panel")) return;
    const input = el("sim_date");
    const toInput = function (ms) { return new Date(ms).toISOString().slice(0, 16); };
    input.value = toInput(simNowMs());
    // "Set" and "Now" of the Normal skin are wired in controller.bindControls.

    // Scientific skin: exact entry in UTC or TDB (to the millisecond), fixed steps and a clock hold.
    const exact = el("sim_exact"), scaleSel = el("sim_exact_scale"), msg = el("sim_exact_msg");
    const fill = function () {
        const ms = simNowMs();
        if (scaleSel.value === "TDB" && EPHEMERIS)
            exact.value = formatPrecise(ms + EPHEMERIS.timeScale.fromUnixMs(ms).tdbMinusUtc * 1000, "").trim();
        else
            exact.value = formatPrecise(ms, "").trim();
    };
    const setFromScale = function (ms, scale) {
        // TDB -> UTC: TDB - UTC changes by milliseconds per day at most, so two passes converge.
        if (scale === "TDB"){
            if (!EPHEMERIS) return false;
            let utc = ms;
            for (let k = 0; k < 3; k++) utc = ms - EPHEMERIS.timeScale.fromUnixMs(utc).tdbMinusUtc * 1000;
            ms = utc;
        }
        setSimTime(ms);
        return true;
    };
    el("sim_exact_set").addEventListener('click', function () {
        const ms = parseUtc(exact.value);
        if (isNaN(ms)) { msg.textContent = T("dateInvalid"); return; }
        if (!setFromScale(ms, scaleSel.value)) { msg.textContent = T("tdbNeedsData"); return; }
        msg.textContent = "";
        fill();
    });
    scaleSel.addEventListener('change', fill);
    const step = function (sign) {
        const size = Number(el("sim_step").value);
        setSimTime(simNowMs() + sign * size * 1000);
        fill();
    };
    el("sim_step_back").addEventListener('click', function () { step(-1); });
    el("sim_step_fwd").addEventListener('click', function () { step(1); });
    // To the right is brighter, which is a lower exposure value.
    el("sim_exposure_slider").addEventListener('input', function () { exposure.set(-Number(this.value)); ShowExposure(); });
    el("sim_exposure_auto").addEventListener('click', function () { if (exposure.auto) exposure.lock(); else exposure.setAuto(); ShowExposure(); });
    const hold = el("sim_hold");
    hold.addEventListener('click', function () {
        const held = !sim.held;
        setSimHeld(held);
        hold.textContent = held ? T("run") : T("hold");
        hold.setAttribute("aria-pressed", String(held));
        fill();
    });
    el("sim_exact_now").addEventListener('click', function () { setSimTime(Date.now()); fill(); });
    // Fill when the Scientific skin is first shown or the data finish loading.
    document.getElementById("mode_scientific").addEventListener('click', fill);
    fill();
}

// Finer stretches of a table (issue #133, Apophis at its 2029 Earth flyby), for the data-source text.
function segmentText(d){
    const segs = d.segments || [];
    let text = "";
    for (let k = 0; k < segs.length; k++){
        const g = segs[k];
        text += " (" + g.stepSize + " steps from " + jdTdbDate(g.start) + " to " + jdTdbDate(g.stop) + " TDB)";
    }
    return text;
}

function jdTdbDate(jd){
    return new Date((jd - 2440587.5) * 86400000).toISOString().slice(0, 16).replace("T", " ");
}

/**
 * Data source and coverage of one body, as used for its position (plain text).
 * Everything comes from the loaded Horizons files; nothing is stated that the data do not say.
 */
function DescribeBodyData(name, t){
    if (!name) return "Select a body to see its data source and coverage.";
    if (name === "Sun") return "Sun: fixed at the frame origin (not a tabulated body). Radius from the model table.";
    if (ephemerisError) return name + ": ephemeris data unavailable.";
    if (!EPHEMERIS) return name + ": ephemeris still loading.";
    const eph = EPHEMERIS.bodies[name];
    if (!eph) return name + ": no ephemeris data; not positioned from Horizons (hidden or fixed in its parent frame).";
    const d = eph.data;
    const c = EPHEMERIS.manifest.coverage;
    if (d.kind === "galilean-state-vectors"){
        const inside = t && eph.covers(t.jdTdb);
        return name + ": JPL Horizons " + d.target.source + " geometric states, relative to " + OriginText(name)
            + ". Four-node Hermite interpolation, " + d.step + " d steps. Retrieved " + d.retrieved.slice(0, 10)
            + ". Coverage " + coverageText() + (inside ? ". Off-grid check: within 6 km of Horizons."
                : "; approximate two-body extrapolation outside coverage.");
    }
    if (d.kind === "tabulated-state-vectors"){
        const inside = t && t.jdTdb >= c.startJdTdb && t.jdTdb <= c.stopJdTdb;
        return name + ": " + d.target.name + " (" + d.source + ", " + d.target.source + "), relative to " + OriginText(name)
            + (d.point === "system barycenter" ? "; system barycenter, not the body center" : "; body center")
            + ". Geometric states, " + d.step + " d steps" + segmentText(d) + ", cubic Hermite. Retrieved " + d.retrieved.slice(0, 10)
            + ". Coverage " + coverageText() + (inside ? "." : "; current time is OUTSIDE: approximate two-body extrapolation, not validated.");
    }
    // Moons on element orbits: source, rotation with the parent's pole and validation (issue #87).
    const moon = describeElementMoon(EPHEMERIS, name, t ? t.jdTdb : d.epochJdTdb, OriginText(name));
    return moon ? moon.data : name + ": " + d.target.name + ", relative to " + OriginText(name) + ".";
}

/**
 * Origin of a body's position as placed in the scene. Moons of Jupiter and Saturn have data
 * relative to the planet's center, but the planet is drawn at its system barycenter and the moon
 * is placed about that point (issue #46), so both are named.
 */
function OriginText(name){
    const o = sceneOrigin(EPHEMERIS, name);
    if (!o) return "unknown origin";
    if (!o.barycentric) return o.origin;
    return o.origin + " in the scene (data relative to " + o.dataOrigin + "; " + o.parent
        + " is drawn at its system barycenter and the center-to-barycenter offset is not modeled)";
}

/** Origin and frame that apply to the selected body's displayed position. */
function DescribeBodyFrame(name){
    if (EPHEMERIS && name && EPHEMERIS.bodies[name]){
        const d = EPHEMERIS.bodies[name].data;
        const au = d.kind === "tabulated-state-vectors" || d.kind === "galilean-state-vectors";
        const moon = au ? null : describeElementMoon(EPHEMERIS, name, d.epochJdTdb, OriginText(name));
        return (moon ? moon.frame : "Frame: " + (d.frame || "ecliptic of J2000.0")) + " · origin: " + OriginText(name) + " · units: " + (au ? "au, au/day" : "au, deg") + " · time scale: TDB";
    }
    return "Frame: ecliptic of J2000.0 · origin: Sun center (Moon: Earth center) · units: au, au/day · time scale: TDB";
}

/** Data status of a body's position at the current simulation time (labels for phases). */
function PositionStatusNow(name){
    const jd = EPHEMERIS ? EPHEMERIS.timeScale.fromUnixMs(simNowMs()).jdTdb : 0;
    // ISS: checked against Horizons in scripts/verify-station.mjs.
    if (name === "ISS" && station.state) return { status: "validated", notes: [station.elements.past ? "ISS: past orbit, SGP4 elements fitted to JPL Horizons" : "ISS: SGP4 orbit from CelesTrak elements, within 7 days of their epoch"] };
    return positionStatus(EPHEMERIS, name, jd);
}

const _lb = new THREE.Vector3(), _ls = new THREE.Vector3(), _lr = new THREE.Vector3(), _lp = new THREE.Vector3(), _lq = new THREE.Quaternion();
const pct = function (k) { return (100 * k).toFixed(1) + " %"; };

/**
 * Sunlight geometry for the selected body (issue #28), from model positions at this instant:
 * phase angle and lit fraction of the disk seen from the camera and from Earth's center, and the
 * inverse-square irradiance from the physical distance to the Sun.
 */
function DescribeIllumination(name, t){
    const base = "Lighting: one point light at the Sun's center; no ambient or fill light.";
    if (!name || name === "Sun") return base + " Select a body to see its phase.";
    const body = scene.getObjectByName(name), sun = scene.getObjectByName("Sun");
    if (!body || !sun) return base;
    body.getWorldPosition(_lb);
    sun.getWorldPosition(_ls);
    const parts = [base];
    const aCam = phaseAngle(_lb.toArray(), camera.position.toArray(), _ls.toArray());
    if (aCam !== null)
        parts.push(name + " from the camera: phase angle " + aCam.toFixed(2) + "°, " + pct(illuminatedFraction(aCam)) + " of the disk lit, "
            + phaseQualifier(combinedPositionStatus([t ? positionStatus(EPHEMERIS, name, t.jdTdb) : { status: 'unknown', notes: [] }])));
    if (EPHEMERIS && t){
        if (name !== "Earth"){
            const p = phaseFromBody(EPHEMERIS, name, "Earth", t.jdTdb);
            if (p) parts.push("From Earth's center: " + p.phaseAngle.toFixed(2) + "°, " + pct(p.illuminated) + ", "
                + phaseQualifier(combinedPositionStatus([positionStatus(EPHEMERIS, name, t.jdTdb), positionStatus(EPHEMERIS, "Earth", t.jdTdb)])));
        }
        const h = heliocentricState(EPHEMERIS, name, t.jdTdb);
        if (h){
            const d = Math.hypot(h.r[0], h.r[1], h.r[2]);
            parts.push("Sunlight " + relativeIrradiance(h.r).toPrecision(3) + " × its value at 1 au (inverse square, "
                + d.toFixed(3) + " au" + (h.parentOnly ? ", " + h.via[0] + "'s distance" : "") + "); drawn so, times the camera's exposure.");
        }
        // Eclipse shadows (issue #117): shown for Earth and the Moon, and for any body while one is on.
        const ecl = eclipseState(EPHEMERIS, t.jdTdb);
        const active = ecl && ecl.some(function (s){ return s.kind !== "none"; });
        if (name === "Earth" || name === "Moon" || active) parts.push(describeEclipse(ecl));
    }
    if (name === "Earth") parts.push(describeAtmosphere(), T("airglow"), describeCityLights(), describeMoonlight(MC.MoonlightNow()), scene.getObjectByName("Earth aurora").userData.describe());   // issues #206, #209, #213, #221
    // Saturn's ring shadows (issue #192): the Sun's elevation above the drawn ring plane.
    if (name === "Saturn"){
        const ring = scene.getObjectByName("Saturn ring");
        let elevation = null;
        if (ring){
            ring.getWorldPosition(_lr);
            ring.getWorldQuaternion(_lq);
            elevation = sunElevationDeg(_ls.clone().sub(_lr).toArray(), _lp.set(0, 1, 0).applyQuaternion(_lq).toArray());
        }
        parts.push(describeSaturnRings(elevation));
        // Shadows of its moons on Saturn (issue #202).
        if (EPHEMERIS && t) parts.push(describeMoonShadows(saturnMoonShadows(EPHEMERIS, t.jdTdb)));
    }
    if (name === "Jupiter" || JUPITER_SHADOW_MOONS.includes(name)){
        const state = EPHEMERIS && t ? jupiterMoonShadows(EPHEMERIS, t.jdTdb) : null;
        if (state){
            const names = function (key){
                const moons = state.moons.filter(function (m){ return m[key]; }).map(function (m){ return m.name; });
                return moons.length ? joinNames(moons, LANG) : T("none");
            };
            parts.push(T("jupiterMoonShadows", { transits: names("reaches"), eclipses: names("eclipsed") }));
        } else parts.push(T("jupiterMoonShadowsUnavailable"));
    }
    return parts.join(" ");
}

/** The exposure in the panel. A higher exposure value (EV) is a darker picture. */
function ShowExposure(){
    const value = el("sim_exposure"), button = el("sim_exposure_auto");
    if (!value || !exposure) return;
    value.textContent = "EV " + exposure.ev.toFixed(1);
    button.setAttribute("aria-pressed", String(exposure.auto));
    el("sim_exposure_slider").value = -exposure.ev;
}

function UpdateSimPanel(ms, t){
    const panel = el("sim_panel");
    if (!panel) return;
    el("sim_time").textContent = formatUtc(ms);
    ShowExposure();
    const tr = UpdateTrajectoryPanel(t);
    if (tr && tr.loaded && selectedName === tr.name){
        // The selected object is the imported trajectory: its own data, not a body's.
        const kind = tr.propagated ? "propagated (two-body)" : "imported";
        if (el("sim_light")) el("sim_light").textContent = "Lighting: not computed for an " + (tr.propagated ? "orbit propagated from elements" : "imported trajectory") + " point (no disk or phase).";
        el("sim_body_data").textContent = tr.label + ": " + kind + " trajectory, not a model body. " + tr.now + " Details under Trajectory below.";
        el("sim_frame").textContent = "Frame: ecliptic of J2000.0 · origin: Sun center (file origin " + tr.originText + ", converted with the model's ephemeris) · units: au · time scale: TDB";
    } else if (artemisAscent && followed === artemisAscent.object) {
        el("sim_body_data").textContent = "Artemis II SLS: NASA AROW flight positions and velocities. Initial lift and pitch are estimated. The SLS stack is shown as one model until core separation.";
        el("sim_frame").textContent = "Frame: ecliptic of J2000.0 · source origin: Earth center · units: km, km/s · time scale: UTC";
        if (el("sim_light")) el("sim_light").textContent = "Lighting: direct sunlight in the Solar System scene.";
    } else if (followed != null && followed === station.object){
        const label = el("sel_body"), text = SelectedLabel();
        if (label && label.textContent !== text) label.textContent = text;
        if (el("sim_light")) el("sim_light").textContent = "Lighting: sunlight through Earth's air at the edge of its shadow, and daylight reflected by Earth; in the dark the station is black.";
        el("sim_body_data").textContent = describeStation(station.elements, station.state, ms, station.sunlight());
        el("sim_frame").textContent = "Frame: ecliptic of J2000.0 · origin: Earth center (from TEME, IAU 1976 precession and main nutation terms) · units: km, km/s · time scale: UTC";
    } else if (followed != null && followed === groundView.object){
        if (el("sim_light")) el("sim_light").textContent = DescribeIllumination("Earth", t);
        el("sim_body_data").textContent = describeGround(ms, ground.rocketMissing());
        el("sim_frame").textContent = DescribeBodyFrame("Earth");
    } else {
        if (el("sim_light")) el("sim_light").textContent = DescribeIllumination(selectedName, t);
        el("sim_body_data").textContent = DescribeBodyData(selectedName, t);
        el("sim_frame").textContent = DescribeBodyFrame(selectedName);
    }
    el("sim_clock").textContent = sim.held ? T("clockHeld") : T("clockRunning");
    const status = el("sim_status");
    // Plain-language status for the Normal skin; the full status is shown in Scientific.
    const brief = el("sim_status_brief") || { textContent: "" };
    if (ephemerisError){
        panel.dataset.state = "unavailable";
        el("sim_scale").textContent = "";
        status.textContent = "Ephemeris data unavailable: bodies are hidden. (" + ephemerisError.message + ")";
        brief.textContent = T("unavailableBrief");
        return;
    }
    if (!EPHEMERIS || !t){
        panel.dataset.state = "loading";
        status.textContent = "Loading JPL Horizons ephemeris…";
        brief.textContent = T("loadingBrief");
        return;
    }
    el("sim_scale").textContent = formatPrecise(ms, "UTC") + " · " + formatPrecise(ms + t.tdbMinusUtc * 1000, "TDB")
        + " · JD " + t.jdTdb.toFixed(6) + " TDB · TDB − UTC = " + t.tdbMinusUtc.toFixed(3) + " s"
        + (t.beforeLeapTable ? " · before 1972: leap-second table does not apply" : "");
    const d = PositionSources(t.jdTdb);
    panel.dataset.state = d.state;
    status.textContent = d.status;
    brief.textContent = LANG === "en" || !d.briefParts ? d.brief : briefText(LANG, d.briefParts);
}

// ---------------------------------------------------------------------------------------------
// Imported trajectory (#traj_section in the simulation panel; issue #71). Loading, removing and
// the scene objects are in the controller (src/commands.mjs, src/trajectory-layer.mjs); here are
// the browser parts: the file picker, same-origin fetch, text labels and the panel text. File
// content is only ever written with textContent.

/** Open the file picker; resolves to {name, text}, or null when the picker is dismissed. */
function PickTrajectoryFile(){
    const input = el("traj_file");
    if (!input) throw new Error("no file input on this page");
    return new Promise(function (resolve, reject) {
        const done = function () { input.removeEventListener('change', onChange); input.removeEventListener('cancel', onCancel); };
        const onCancel = function () { done(); resolve(null); };
        const onChange = function () {
            done();
            const file = input.files && input.files[0];
            if (!file) return resolve(null);
            const reader = new FileReader();
            reader.onload = function () { resolve({ name: file.name, text: String(reader.result) }); };
            reader.onerror = function () { reject(reader.error || new Error("the file could not be read")); };
            reader.readAsText(file);
        };
        input.addEventListener('change', onChange);
        input.addEventListener('cancel', onCancel);
        input.value = "";            // so the same file can be chosen again (reload)
        input.click();               // in the same key or click event, as browsers require
    });
}

/** Fetch a trajectory file from this site; resolves to {name, text}. */
function FetchTrajectory(url){
    return fetch(url, { credentials: "same-origin", headers: { Accept: "text/csv, text/plain" } }).then(function (res) {
        if (res.url && new URL(res.url).origin !== window.location.origin) throw new Error("redirected to another site");
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.text().then(function (text) {
            const name = decodeURIComponent(new URL(res.url || url, window.location.href).pathname.split("/").pop() || "trajectory");
            return { name: name, text: text };
        });
    });
}

/** Text label that keeps its size on screen, drawn up and to the right of its position. */
function CreateLabel(text, color){
    const canvas = document.createElement("canvas");
    const g = canvas.getContext("2d");
    const font = "26px sans-serif";
    g.font = font;
    const w = Math.ceil(g.measureText(text).width) + 14, h = 36;
    canvas.width = w; canvas.height = h;
    g.font = font;
    g.fillStyle = "rgba(20, 24, 28, 0.72)";
    g.fillRect(0, 0, w, h);
    g.fillStyle = "#" + color.toString(16).padStart(6, "0");
    g.textBaseline = "middle";
    g.fillText(text, 7, h / 2 + 1);
    const texture = new THREE.CanvasTexture(canvas);
    texture.minFilter = THREE.LinearFilter;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, sizeAttenuation: false, depthTest: false, transparent: true }));
    const height = 0.028;
    sprite.scale.set(height * w / h, height, 1);
    sprite.center.set(-0.06, -0.35);
    sprite.renderOrder = 10;
    return sprite;
}

let trajectoryMessage = "";

function fillList(id, items, heading){
    const list = el(id);
    if (!list) return;
    list.textContent = "";
    list.hidden = items.length === 0;
    if (!items.length) return;
    const head = document.createElement("li");
    head.className = "traj-head";
    head.textContent = heading;
    list.appendChild(head);
    items.slice(0, 10).forEach(function (text) {
        const li = document.createElement("li");
        li.textContent = text;
        list.appendChild(li);
    });
    if (items.length > 10){
        const li = document.createElement("li");
        li.textContent = "… and " + (items.length - 10) + " more";
        list.appendChild(li);
    }
}

/** After a load, a failed load or an unload: message, errors and warnings (changed only then). */
function RenderTrajectoryChange(message){
    trajectoryMessage = /^Loaded /.test(message) ? "" : message;
    const info = controller.trajectoryInfo();
    fillList("traj_errors", info.errors, "Errors in " + info.errorFile + " (nothing was plotted):");
    fillList("traj_warnings", info.warnings, "Warnings:");
    UpdateTrajectoryPanel(EPHEMERIS ? EPHEMERIS.timeScale.fromUnixMs(simNowMs()) : null);
    // The section is at the end of the panel, which scrolls in the Scientific skin: show the result.
    const section = el("traj_section");
    if (section && section.scrollIntoView) section.scrollIntoView({ block: "nearest" });
}

function InitTrajectoryPanel(){
    if (el("traj_example")) el("traj_example").title = EXAMPLE_TRAJECTORY.title;
    if (el("traj_example_elements")) el("traj_example_elements").title = EXAMPLE_ELEMENTS.title;
}

/** Panel text for the imported trajectory at this instant; returns the controller's info. */
function UpdateTrajectoryPanel(t){
    const section = el("traj_section");
    if (!section || !controller) return null;
    const info = controller.trajectoryInfo(t ? t.jdTdb : undefined);
    section.dataset.state = info.loaded ? (info.inRange ? "shown" : "no-data") : (info.errors.length ? "error" : "none");
    // Issue #86: a path computed from orbital elements is labeled propagated, in both skins.
    section.dataset.kind = info.loaded && info.propagated ? "propagated" : "imported";
    if (el("traj_tag")) el("traj_tag").textContent = info.loaded && info.propagated ? T("tagPropagated") : T("tagImported");
    el("traj_unload").hidden = !info.loaded;
    el("traj_msg").textContent = trajectoryMessage;
    el("traj_msg").hidden = !trajectoryMessage;
    el("traj_brief").textContent = info.loaded ? info.brief : T("noTrajectory");
    const sci = el("traj_sci");
    if (info.loaded){
        if (sci.childNodes.length !== info.lines.length) {
            sci.textContent = "";
            info.lines.forEach(function () { sci.appendChild(document.createElement("div")); });
        }
        info.lines.forEach(function (line, i) { sci.childNodes[i].textContent = line; });
    } else {
        sci.textContent = T("noTrajectoryScientific");
    }
    const link = el("traj_source_link");
    link.hidden = !(info.loaded && info.sourceUrl);
    if (info.loaded && info.sourceUrl) link.href = info.sourceUrl;
    UpdateClosestPanel(info);
    return info;
}

// Closest approach (issue #72): the Scientific readout of the same values as `closest <body>`.
let closestSelectedFor = null;     // trajectory the body choice was defaulted for

/** Bodies the closest approach can use: those whose center the model tabulates. */
function FillClosestBodies(eph){
    const select = el("traj_closest_body");
    if (!select) return;
    select.textContent = "";
    closestApproachBodies(eph).forEach(function (name) {
        const option = document.createElement("option");
        option.value = name; option.textContent = bodyName(name, LANG);
        select.appendChild(option);
    });
    select.value = "Earth";
}

function UpdateClosestPanel(info){
    const box = el("traj_closest");
    if (!box) return;
    box.hidden = !info.loaded;
    if (!info.loaded) { closestSelectedFor = null; return; }
    // Default the body to the file's origin body when the model tabulates it (Earth for a geocentric file).
    const select = el("traj_closest_body");
    if (closestSelectedFor !== info.name + "|" + info.originBody){
        closestSelectedFor = info.name + "|" + info.originBody;
        const origin = String(info.originBody || "").replace(/ (center|barycenter)$/i, "");
        if (Array.prototype.some.call(select.options, function (o) { return o.value === origin; })) select.value = origin;
    }
    const out = el("traj_closest_out");
    const lines = info.closest ? info.closest.lines : ["Choose a body and Compute: time (TDB and UTC), distance, altitude and relative speed at the closest approach within the samples."];
    if (out.childNodes.length !== lines.length) {
        out.textContent = "";
        lines.forEach(function () { out.appendChild(document.createElement("div")); });
    }
    lines.forEach(function (line, i) { if (out.childNodes[i].textContent !== line) out.childNodes[i].textContent = line; });
    el("traj_closest_go").hidden = !(info.closest && info.closest.ok);
}

// ---------------------------------------------------------------------------------------------
// Object-linked bibliography (#biblio_panel, Scientific skin; issue #30). Papers come from
// /api/bibliography/<body> (Netlify Function + Netlify Database). The panel follows the selected
// body; before any selection it shows the body named by ?body=<name> (shareable link). Fetching
// and rendering never touch the scene, camera or clock.
let initialBody = null;            // ?body=<name> from the page URL
let biblioChoice = null;           // body chosen in the panel that is not (yet) in the scene
let biblioShown = null;            // body whose list is rendered (or being fetched)
const biblioCache = new Map();     // slug -> Promise of { status, data }

function bibliographyBody(){
    return biblioChoice || selectedName || initialBody;
}

function fetchBibliography(slug){
    if (!biblioCache.has(slug)){
        const request = fetch(API_BASE + encodeURIComponent(slug), { headers: { Accept: "application/json" } })
            .then(function (res) {
                return res.json().catch(function () { return null; }).then(function (data) { return { status: res.status, data: data }; });
            })
            .catch(function (err) { return { status: 0, data: null, error: err }; });
        biblioCache.set(slug, request);
        // Do not keep failures, so a later selection retries.
        request.then(function (r) { if (r.status !== 200 && r.status !== 404) biblioCache.delete(slug); });
    }
    return biblioCache.get(slug);
}

function renderPaper(paper){
    const li = document.createElement("li");
    const title = document.createElement("div");
    title.className = "b-title";
    title.textContent = paper.title;
    const meta = document.createElement("div");
    meta.className = "b-meta";
    const venue = formatVenue(paper);
    meta.textContent = formatAuthors(paper.authors) + " (" + (paper.year || "n.d.") + ")" + (venue ? ". " + venue + ". " : ". ");
    const link = document.createElement("a");
    link.href = paper.url || doiUrl(paper.doi);
    link.target = "_blank";
    link.rel = "noopener";
    link.textContent = "https://doi.org/" + paper.doi;
    meta.appendChild(link);
    const why = document.createElement("div");
    why.className = "b-why";
    why.textContent = paper.relevance;
    li.appendChild(title);
    li.appendChild(meta);
    li.appendChild(why);
    return li;
}

/** The bodies with a curated list, from the panel's buttons: "Mars, Phobos, Jupiter or Europa". */
function CuratedBodiesText(joiner){
    const names = Array.prototype.map.call(document.querySelectorAll("[data-biblio-body]"), function (b) { return b.dataset.biblioBody; });
    return joinNames(names, LANG, joiner);
}

function UpdateBibliography(){
    const panel = el("biblio_panel");
    if (!panel || mode !== "scientific") return;
    const name = bibliographyBody();
    if (name === biblioShown) return;
    biblioShown = name;
    const list = el("biblio_list"), status = el("biblio_status"), foot = el("biblio_foot");
    document.querySelectorAll("[data-biblio-body]").forEach(function (b) {
        b.setAttribute("aria-pressed", String(b.dataset.biblioBody === name));
    });
    list.textContent = "";
    foot.hidden = true;
    el("biblio_body").textContent = name ? bodyName(name, LANG) : T("noBodySelected");
    const slug = objectSlug(name);
    if (!slug){
        status.textContent = T("biblioSelect", { list: CuratedBodiesText("or") });
        return;
    }
    status.textContent = T("biblioLoading", { name: bodyName(name, LANG) });
    fetchBibliography(slug).then(function (r) {
        if (biblioShown !== name) return;   // the selection changed meanwhile
        if (r.status === 200 && r.data && Array.isArray(r.data.papers)){
            r.data.papers.forEach(function (paper) { list.appendChild(renderPaper(paper)); });
            status.textContent = T(r.data.count === 1 ? "biblioCountOne" : "biblioCount", { count: r.data.count, name: bodyName(r.data.object.name, LANG) });
            const share = bibliographyLink(window.location.href, r.data.object.name);
            el("biblio_link").href = share;
            el("biblio_json").href = API_BASE + encodeURIComponent(slug);
            foot.hidden = false;
        } else if (r.status === 404){
            status.textContent = T("biblioNone", { name: bodyName(name, LANG), list: CuratedBodiesText("and") });
        } else {
            status.textContent = T("biblioUnavailable", { detail: r.status ? "HTTP " + r.status : T("biblioNoConnection") });
        }
    });
}

/** Select the body named in ?body=<name> once it exists in the scene and positions are loaded. */
function SelectInitialBody(name){
    const started = performance.now();
    const attempt = function () {
        if (followed != null) return;                  // the user already chose a body
        const object = scene.getObjectByName(name);
        const waiting = object && object.UserData && object.UserData.station && object.UserData.status() === "loading";
        const ready = (EPHEMERIS || ephemerisError) && object && !waiting;
        if (ready){
            // Two frames so the body has been placed at the current simulation time.
            requestAnimationFrame(function () { requestAnimationFrame(function () {
                if (followed == null && controller.goToName(name, false) == null)
                    console.warn("Body from the link not found: " + name);
            }); });
        } else if (performance.now() - started < 30000) {
            setTimeout(attempt, 250);
        } else {
            console.warn("Body from the link not found: " + name);
        }
    };
    attempt();
}

function InitBibliography(){
    if (!el("biblio_panel")) return;
    document.querySelectorAll("[data-biblio-body]").forEach(function (b) {
        b.addEventListener('click', function () {
            if (controller.goToName(b.dataset.biblioBody, true) == null){
                // Not in the scene (e.g. its model failed to load): still show the papers.
                biblioChoice = b.dataset.biblioBody;
                UpdateBibliography();
            }
        });
    });
    el("biblio_copy").addEventListener('click', function () {
        const href = el("biblio_link").href, button = el("biblio_copy");
        const done = function (text) { button.textContent = text; setTimeout(function () { button.textContent = T("copyLink"); }, 1500); };
        if (navigator.clipboard && navigator.clipboard.writeText)
            navigator.clipboard.writeText(href).then(function () { done(T("copied")); }, function () { done(T("copyFailed")); });
        else done(T("copyFailed"));
    });
    initialBody = bodyFromSearch(window.location.search);
    if (initialBody) SelectInitialBody(initialBody);
    UpdateBibliography();
}

//window
function onWindowResize() {
    // Camera frustum aspect ratio
    camera.aspect = window.innerWidth / window.innerHeight;
    // After making changes to aspect
    camera.updateProjectionMatrix();
    // Reset size
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio( window.devicePixelRatio );
}

window.addEventListener('resize', onWindowResize, false);

    
export { App, createTerminalSession }