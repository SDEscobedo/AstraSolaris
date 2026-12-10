import * as THREE from 'three';
import CameraControls from 'camera-controls';
import * as MC from './model_constructor.js';
import {PostProcessing, UpdatePostProcessingEffect, CloseGui} from './effects.js';
import * as GE from './geometry_editor.js';
import { MODES, DEFAULT_MODE, normalizeMode, modeFromSearch, urlWithMode } from './mode.mjs';

var Postprocess = false;
var LineEditing = false;

// ---------------------------------------------------------------------------------------------
// Simulation clock. One instant (UTC milliseconds) drives every body; it runs at real-time rate
// from the chosen start. Ephemeris lookups use the same instant converted to TDB.
const sim = { baseMs: Date.now(), basePerf: performance.now(), held: false };
let EPHEMERIS = null;            // result of MC.LoadEphemerides()
let ephemerisError = null;       // set if the data could not be loaded
let lastSummary = null;          // sampling modes used in the last frame
let panelUpdatedAt = 0;

function simNowMs(){
    if (sim.held) return sim.baseMs;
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
    sim.baseMs = ms;
    sim.basePerf = performance.now();
}

/** Parse an ISO-like UTC date ("2035-01-01", "2035-01-01T12:00", "...Z"); NaN if invalid. */
function parseUtc(text){
    const t = String(text).trim();
    if (!/^[+-]?\d{4,6}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?)?Z?$/.test(t)) return NaN;
    let iso = t.replace(' ', 'T');
    if (iso.length <= 10 || /^[+-]\d{6}-\d{2}-\d{2}$/.test(iso)) iso += 'T00:00:00';
    if (!iso.endsWith('Z')) iso += 'Z';
    return Date.parse(iso);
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
    followed = object;
    object.getWorldPosition(followLast);
    selectedName = object.name;
    const label = document.getElementById("sel_body");
    if (label) label.textContent = object.name;
}

function updateFollow(){
    if (followed == null) return;
    followed.getWorldPosition(_fv);
    const dx = _fv.x - followLast.x, dy = _fv.y - followLast.y, dz = _fv.z - followLast.z;
    if (dx === 0 && dy === 0 && dz === 0) return;
    cameraControls.getTarget(_ft);
    const jump = Math.hypot(dx, dy, dz) > 0.1 * Math.max(_ft.distanceTo(camera.position), 1);
    cameraControls.moveTo(_ft.x + dx, _ft.y + dy, _ft.z + dz, !jump);
    followLast.copy(_fv);
}

let camera, scene, renderer, cameraControls,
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
    MODES.forEach(function (name) {
        const button = document.getElementById("mode_" + name);
        if (button) button.setAttribute("aria-pressed", String(name === m));
    });
    if (updateUrl && window.history && window.history.replaceState){
        try { window.history.replaceState(window.history.state, "", urlWithMode(window.location.href, m)); }
        catch (e) { /* e.g. file:// URLs; the mode still changes */ }
    }
    return m;
}

function InitModeSwitch(){
    // Opening mode from ?mode=normal|scientific; Normal by default. The URL is left as given.
    SetMode(modeFromSearch(window.location.search), false);
    MODES.forEach(function (name) {
        const button = document.getElementById("mode_" + name);
        if (button) button.addEventListener('click', function () { SetMode(name); });
    });
}

 var tm = new Date();
 const clock = new THREE.Clock();

    //var mesh;
    var strDownloadMime = "image/octet-stream";
class App {

    init() {

        InitModeSwitch();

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
            '<button href="#" id="saveLink">Capturar imagen</button>';
        document.body.appendChild(saveLink);
        document.getElementById("saveLink").addEventListener('click', saveAsImage);

        //render
        renderer = new THREE.WebGLRenderer({
            preserveDrawingBuffer: true,
            antialias: true
        });
        renderer.setSize(window.innerWidth, window.innerHeight);
        renderer.setPixelRatio( window.devicePixelRatio );
        document.body.appendChild(renderer.domElement);

        //CRATE SOLAR SYSTEM MODEL
        //Add stars and sun
        MC.AddStars(UA, scene);
        MC.CreateSun(escala,scene);

        // Simulation start: ?date=YYYY-MM-DD[THH:MM[:SS]] (UTC) in the page URL, otherwise now.
        const startParam = new URLSearchParams(window.location.search).get('date');
        if (startParam){
            const ms = parseUtc(startParam);
            if (!isNaN(ms)) setSimTime(ms);
            else console.warn("Ignoring invalid date parameter: " + startParam);
        }

        // Body positions: JPL Horizons ephemerides (data/horizons/)
        MC.LoadEphemerides().then(function (eph) {
            EPHEMERIS = eph;
        }).catch(function (err) {
            ephemerisError = err;
            console.error("Ephemeris data unavailable: " + err);
        });
        InitSimPanel();

        //Add planets with natural satellites
        MC.CreatePlanets(escala,UA,scene);
        //Add dwarf planets with natural satellites
        MC.CreatePlanets(escala,UA,scene,"./../data/dwarf_planets_run.csv", 0x5E4E4E);
        
        

        //camera controls
        cameraControls = new CameraControls( camera, renderer.domElement );
        cameraControls.dampingFactor = 0.05;
        cameraControls.draggingDampingFactor=0.25;
        cameraControls.verticalDragToForward = true;

        
        //Travel Menu
        const buttonSol = document.getElementById( "Sol");
        buttonSol.addEventListener( 'click', function () {

            GoPlanet(scene.getObjectByName('Sun'));

        }, false );

        const buttonMer = document.getElementById( "Mercurio");        
        buttonMer.addEventListener( 'click', function () {
            
            GoPlanet(scene.getObjectByName('Mercury'));

        }, false );

        const buttonVen = document.getElementById( "Venus");        
        buttonVen.addEventListener( 'click', function () {
            
            GoPlanet(scene.getObjectByName('Venus'));

        }, false );

        const buttonTi = document.getElementById( "Tierra");        
        buttonTi.addEventListener( 'click', function () {
            
            GoPlanet(scene.getObjectByName('Earth'));

        }, false );

        const buttonLu = document.getElementById( "Luna");        
        buttonLu.addEventListener( 'click', function () {
            
            GoPlanet(scene.getObjectByName('Moon'));

        }, false );

        const buttonMar = document.getElementById( "Marte");        
        buttonMar.addEventListener( 'click', function () {
            
            GoPlanet(scene.getObjectByName('Mars'));

        }, false );

        const buttonJup = document.getElementById( "Jupiter");        
        buttonJup.addEventListener( 'click', function () {
            
            GoPlanet(scene.getObjectByName('Jupiter'));

        }, false );

        const buttonSat = document.getElementById( "Saturno");        
        buttonSat.addEventListener( 'click', function () {
            
            GoPlanet(scene.getObjectByName('Saturn'));

        }, false );

        const buttonUr = document.getElementById( "Urano");        
        buttonUr.addEventListener( 'click', function () {
            
            GoPlanet(scene.getObjectByName('Uranus'));

        }, false );

        const buttonNe = document.getElementById( "Neptuno");        
        buttonNe.addEventListener( 'click', function () {
            
            GoPlanet(scene.getObjectByName('Neptune'));

        }, false );

        animate();
    }

    /** Switch the interface skin; returns the new mode, or null for an unknown name. */
    SetMode(name){
        return SetMode(name);
    }

    GetMode(){
        return mode;
    }

    /** Snapshot of the state a mode switch must preserve (used for verification). */
    SceneState(){
        const target = new THREE.Vector3();
        cameraControls.getTarget(target);
        return {
            mode: mode,
            selected: followed ? followed.name : null,
            camera: camera.position.toArray(),
            target: target.toArray(),
            zoom: camera.zoom,
            simMs: simNowMs()
        };
    }

    CommandExecute(COMMAND){
        var response, curr_line;
    
        if ( COMMAND.match(/^mode(\s|$)/)) {

            // mode | mode normal | mode scientific
            const arg = COMMAND.slice(4).trim();
            if (arg != "" && SetMode(arg) == null)
                return "\r\n Unknown mode. Use: mode normal, or mode scientific";
            response = "\r\n Mode: " + mode;

        } else if ( COMMAND.match(/^date(\s|$)/)) {

            // date | date now | date YYYY-MM-DD[THH:MM[:SS]]  (UTC)
            const arg = COMMAND.slice(4).trim();
            if (arg == "now") {
                setSimTime(Date.now());
            } else if (arg != "") {
                const ms = parseUtc(arg);
                if (isNaN(ms)) return "\r\n Invalid date. Use: date YYYY-MM-DD[THH:MM[:SS]] (UTC), or date now";
                setSimTime(ms);
            }
            response = "\r\n " + DescribeSimTime(simNowMs());

        } else if ( COMMAND.match(/goto .*/)) {
            
            // find target
            const SplitArray = COMMAND.split(" ");
            var Target;
            if (SplitArray.length > 1) {
                Target = scene.getObjectByName(SplitArray[1]);
                if (Target != undefined){
                    GoPlanet(Target, true);
                    response = "\r\n Traveling to " + Target.name; 
                }
                else{
                    response = "\r\n Object not found."; 
                }
            }
    
        } else if ( COMMAND.match(/jump to .*/)) {
            
            // find target
            const SplitArray = COMMAND.split(" ");
            var Target;
            if (SplitArray.length > 2) {
                Target = scene.getObjectByName(SplitArray[2]);
                if (Target != undefined){
                    GoPlanet(Target, false);
                    response = "\r\n Jumping to " + Target.name;
                }
                else{
                    response = "\r\n Object not found."; 
                }
            }
    
        } else if ( COMMAND.match(/target .*/)) {
            
                // find target
                const SplitArray = COMMAND.split(" ");
                var Target;
                if (SplitArray.length > 1) {
                    Target = scene.getObjectByName(SplitArray[1]);
                    if (Target != undefined){
                        var pos =  new THREE.Vector3();
                        Target.getWorldPosition(pos);
                        cameraControls.setTarget(pos.x,pos.y,pos.z, true)
                        follow(Target);
                        response = "\r\n Target set to " + Target.name; 
                    }
                    else{
                        response = "\r\n Target not found."; 
                    }
                }
    
        } else if ( COMMAND == "approach") {
            
            var tar = new THREE.Vector3();
            cameraControls.getTarget( tar );
            const l = tar.distanceTo(camera.position)/6;
            cameraControls.dolly(l, true );
            response = "\r\n Apporaching target.";   
    
        } else if ( COMMAND == "away") {
            
            var tar = new THREE.Vector3();
            cameraControls.getTarget( tar );
            const l = tar.distanceTo(camera.position)/6;
            cameraControls.dolly(-l, true );
            response = "\r\n Away from target.";    
    
        } else if ( COMMAND == "zoom") {
            cameraControls.zoom( camera.zoom / 2, true )
            response = "\r\n zoom in.";  
    
        } else if ( COMMAND == "-zoom") {
            cameraControls.zoom( -camera.zoom / 2, true )
            response = "\r\n zoom out.";    
          
        } else if ( COMMAND == "around") {
            cameraControls.rotate( Math.PI/2, 0, true )
            response = "\r\n Camera rotation around target enabled."; 
    
        } else if ( COMMAND == "-around") {
            cameraControls.rotate( -Math.PI/2, 0, true )
            response = "\r\n Camera rotation around target enabled."; 
          
        } else if ( COMMAND == "post processor on") {
            Postprocess = true;
            PostProcessing(renderer);
            response = "\r\n post processor on";  
    
        } else if ( COMMAND == "post processor off") {
            Postprocess = false;
            CloseGui();
            response = "\r\n post processor off";  
    
        } else if ( COMMAND == "filters") {
            response = "\r\n (1) solar filter";  
    
        } else if ( COMMAND == "solar filter on") {
            //cargar textura solar
            const textureSun = new THREE.TextureLoader().load('textures/heliographic_negative_bw2.jpg');
            scene.getObjectByName('Sun').material = new THREE.MeshStandardMaterial({emissiveMap : textureSun,emissive: 0xFFFFFF,emissiveIntensity:1});
            //ocultar la corona
            scene.getObjectByName('crown').material.opacity = 0.3;
            //crown.visible = false;
            response = "\r\n solar filter applied. STEREO Heliographic data.";  
          
        } else if ( COMMAND == "solar filter off") {
    
        scene.getObjectByName('Sun').material =  new THREE.MeshStandardMaterial({color:0xFFFFFF, emissive: 0xFFFFFF, emissiveIntensity:1});
        //mostrar la corona
        scene.getObjectByName('crown').material.opacity = 1;
        //crown.visible = true;
        response = "\r\n solar filter removed."; 
    
        } else if ( COMMAND == "create spline") {
        var InitialPoint = new THREE.Vector3();
        cameraControls.getPosition(InitialPoint);
        GE.InitLineEditor(scene, camera, renderer, document, cameraControls, escala, InitialPoint);
        LineEditing = true;
        response = "\r\n spline editor opened";  
    
        } else if ( COMMAND == "close spline editor") {
        GE.CloseLineEditor();
        LineEditing = false;
        response = "\r\n spline editor opened";  
        
        } else if ( COMMAND == "create reference sphere") {
    
            const sph = scene.getObjectByName('reference sphere');
            if (sph == undefined){
                MC.SkyReference(100*UA,scene);
                response = "\r\n reference sphere created";  
            }
            else{
                sph.visible = true;
                response = "\r\n reference sphere already existed: shown.";  
            }
          
        } else if ( COMMAND == "hide venus atmosphere") {
            const NewVenusSurface = new THREE.TextureLoader().load('textures/8k_venus_surface.jpg');
            scene.getObjectByName('Venus').material = new THREE.MeshStandardMaterial({map: NewVenusSurface});
            response = "\r\n Venus atmosphere hidden";  
          
        } else if ( COMMAND == "show venus atmosphere") {
            scene.getObjectByName('Venus').material = new THREE.MeshStandardMaterial({map:new THREE.TextureLoader().load('textures/4k_venus_atmosphere.jpg')});
            response = "\r\n Venus atmosphere shown";  
    
        } else if ( COMMAND == "hide lens flares") {
            scene.getObjectByName('LensFlare').visible = false;
            response = "\r\n Lens flares off";  
    
        } else if ( COMMAND == "show lens flares") {
            scene.getObjectByName('LensFlare').visible = true;
            response = "\r\n Lens flares on";  
    
        
    
        } else if ( COMMAND == "clear") {
          curr_line = "";
        
        } else if ( COMMAND == "hide orbits") {
            
            /*for(var i = 1;scene.children.length;i++){
                const item = scene.children[i];
                console.log(item);*/
                //if ( item.name.match(/OrbitOf.*/)) {
                  /*       item.visible = false;
                           console.log("hiden orbit of " + item.name);
                        }
            }*/
            
            
            scene.getObjectByName('OrbitOfMercury').visible=false;   
            scene.getObjectByName('OrbitOfVenus').visible=false;
            scene.getObjectByName('OrbitOfEarth').visible = false;
            scene.getObjectByName('OrbitOfMars').visible=false;
            scene.getObjectByName('OrbitOfJupiter').visible = false;
            scene.getObjectByName('OrbitOfSaturn').visible = false;
            scene.getObjectByName('OrbitOfUranus').visible = false;
            scene.getObjectByName('OrbitOfNeptune').visible = false;
            scene.getObjectByName('OrbitOfMoon').visible = false;
            scene.getObjectByName('OrbitOfIo').visible=false;   
            scene.getObjectByName('OrbitOfEuropa').visible=false;   
            scene.getObjectByName('OrbitOfGanymede').visible=false;   
            scene.getObjectByName('OrbitOfCallisto').visible=false;   
            scene.getObjectByName('OrbitOfMimas').visible=false;   
            scene.getObjectByName('OrbitOfCeres').visible=false;   
            scene.getObjectByName('OrbitOfPluto').visible=false;   
            scene.getObjectByName('OrbitOfEnceladus').visible=false;   
            scene.getObjectByName('OrbitOfPhobos').visible=false;   
            scene.getObjectByName('OrbitOfDeimos').visible=false;   
            
            response = "\r\n orbits hidden";  
    
        } else if ( COMMAND == "show orbits") {
    
            scene.getObjectByName('OrbitOfMercury').visible=true;
            scene.getObjectByName('OrbitOfVenus').visible=true;
            scene.getObjectByName('OrbitOfEarth').visible = true;
            scene.getObjectByName('OrbitOfMars').visible=true;
            scene.getObjectByName('OrbitOfJupiter').visible = true;
            scene.getObjectByName('OrbitOfSaturn').visible = true;
            scene.getObjectByName('OrbitOfUranus').visible = true;
            scene.getObjectByName('OrbitOfNeptune').visible = true;
            scene.getObjectByName('OrbitOfMoon').visible = true;
            scene.getObjectByName('OrbitOfIo').visible=true;   
            scene.getObjectByName('OrbitOfEuropa').visible=true;   
            scene.getObjectByName('OrbitOfGanymede').visible=true;   
            scene.getObjectByName('OrbitOfCallisto').visible=true;
            scene.getObjectByName('OrbitOfMimas').visible=true;   
            scene.getObjectByName('OrbitOfCeres').visible=true;
            scene.getObjectByName('OrbitOfPluto').visible=true; 
            scene.getObjectByName('OrbitOfEnceladus').visible=true;
            scene.getObjectByName('OrbitOfPhobos').visible=true;
            scene.getObjectByName('OrbitOfDeimos').visible=true;
            
            response = "\r\n orbits shown"; 
            
        } else if ( COMMAND.match(/hide .*/)) {
        
            // find target
            const SplitArray = COMMAND.split(" ");
            var Object;
            if (SplitArray.length > 1) {
                SplitArray.shift();
                const ObjectName = SplitArray.join(" ");
                Object = scene.getObjectByName(ObjectName);
                if (Object != undefined){
                    Object.visible = false;
                    response =  "\r\n" + Object.name + " hiden"; 
                }
                else{
                    response = "\r\n Object not found."; 
                }
            }
    
        } else if ( COMMAND.match(/show .*/)) {
        
            // find target
            const SplitArray = COMMAND.split(" ");
            var Object;
            if (SplitArray.length > 1) {
                SplitArray.shift();
                const ObjectName = SplitArray.join(" ");
                Object = scene.getObjectByName(ObjectName);
                if (Object != undefined){
                    Object.visible = true;
                    response =  "\r\n" + Object.name + " shown"; 
                }
                else{
                    response = "\r\n Object not found."; 
                }
            }
       
        } else if ( COMMAND == "load xyz") {
    
        /*// creating input on-the-fly
        var input = document.createElement("input");
        input.attr("type", "file");
        // add onchange handler if you wish to get the file :)
        input.trigger("click"); // opening dialog
        //return false; // avoiding navigation
        var file = document.getElementById("file").files[0];
    
        //scene.add(GE.LoadXYZ(file));*/
    
        response = "\r\n not implemented fucntion";
            
        } else {
            curr_line = COMMAND;
            response = "\r\n Unknown command <<" + curr_line + ">>";  
        }
        return response;
    }
}
    

function animate() {

        const delta = clock.getDelta();
	    const elapsed = clock.getElapsedTime();
        const updated = cameraControls.update( delta );
        
        requestAnimationFrame(animate);
        const ms = simNowMs();
        const t = EPHEMERIS ? EPHEMERIS.timeScale.fromUnixMs(ms) : null;
        lastSummary = MC.SolarSystemUpdate(scene, camera, { ms: ms, jdTdb: t ? t.jdTdb : undefined });
        updateFollow();
        const now = performance.now();
        if (now - panelUpdatedAt > 250) { UpdateSimPanel(ms, t); panelUpdatedAt = now; }
        if (LineEditing === true) GE.SplinesRenderSetup();
        renderer.render(scene, camera);
        if (Postprocess === true) UpdatePostProcessingEffect(scene,camera);
        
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
    

//terminal & commands



function GoPlanet(object, transition = true){
       
        var pos = new THREE.Vector3(); 
        object.getWorldPosition(pos);
        follow(object);
       
        cameraControls.setTarget(
            pos.x, 
            pos.y, 
            pos.z, 
            transition
        );
        var d = object.UserData.Radius;
       
        if (object.name == 'Sun') d = d * 5;
        const l = pos.distanceTo(camera.position) - (d * 2.5 + escala * 2.5);
        cameraControls.dolly(l, transition );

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
    const c = EPHEMERIS.manifest.coverage;
    if (t.jdTdb >= c.startJdTdb && t.jdTdb <= c.stopJdTdb)
        text += "Positions: JPL Horizons tables (covered " + coverageText() + ").";
    else
        text += "OUTSIDE DATA COVERAGE (" + coverageText() + "): planet and Moon positions are APPROXIMATE (two-body extrapolation, not validated).";
    return text;
}

function el(id){ return document.getElementById(id); }

function InitSimPanel(){
    if (!el("sim_panel")) return;
    const input = el("sim_date");
    const toInput = function (ms) { return new Date(ms).toISOString().slice(0, 16); };
    input.value = toInput(simNowMs());
    el("sim_set").addEventListener('click', function () {
        const ms = parseUtc(input.value);
        if (!isNaN(ms)) setSimTime(ms);
    });
    el("sim_now").addEventListener('click', function () {
        setSimTime(Date.now());
        input.value = toInput(simNowMs());
    });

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
        if (isNaN(ms)) { msg.textContent = "Invalid date. Use YYYY-MM-DD hh:mm:ss.sss"; return; }
        if (!setFromScale(ms, scaleSel.value)) { msg.textContent = "TDB entry needs the ephemeris data (not loaded)."; return; }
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
    const hold = el("sim_hold");
    hold.addEventListener('click', function () {
        const held = !sim.held;
        setSimHeld(held);
        hold.textContent = held ? "Run" : "Hold";
        hold.setAttribute("aria-pressed", String(held));
        fill();
    });
    el("sim_exact_now").addEventListener('click', function () { setSimTime(Date.now()); fill(); });
    // Fill when the Scientific skin is first shown or the data finish loading.
    document.getElementById("mode_scientific").addEventListener('click', fill);
    fill();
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
    if (d.kind === "tabulated-state-vectors"){
        const inside = t && t.jdTdb >= c.startJdTdb && t.jdTdb <= c.stopJdTdb;
        return name + ": " + d.target.name + " (" + d.source + ", " + d.target.source + "), relative to " + d.center.name
            + (d.point === "system barycenter" ? "; system barycenter, not the body center" : "; body center")
            + ". Geometric states, " + d.step + " d steps, cubic Hermite. Retrieved " + d.retrieved.slice(0, 10)
            + ". Coverage " + coverageText() + (inside ? "." : "; current time is OUTSIDE: approximate two-body extrapolation, not validated.");
    }
    return name + ": " + d.target.name + " (" + d.target.source + "), relative to " + d.center.name
        + ". Two-body orbit from osculating elements at JD " + d.epochJdTdb + " TDB (" + d.frame + "). "
        + "Approximate at every date, not validated. Retrieved " + d.retrieved.slice(0, 10) + ".";
}

/** Origin and frame that apply to the selected body's displayed position. */
function DescribeBodyFrame(name){
    if (EPHEMERIS && name && EPHEMERIS.bodies[name]){
        const d = EPHEMERIS.bodies[name].data;
        const au = d.kind === "tabulated-state-vectors";
        return "Frame: " + d.frame + " · origin: " + d.center.name + " · units: " + (au ? "au, au/day" : "au, deg") + " · time scale: TDB";
    }
    return "Frame: ecliptic of J2000.0 · origin: Sun center (Moon: Earth center) · units: au, au/day · time scale: TDB";
}

function UpdateSimPanel(ms, t){
    const panel = el("sim_panel");
    if (!panel) return;
    el("sim_time").textContent = formatUtc(ms);
    el("sim_body_data").textContent = DescribeBodyData(selectedName, t);
    el("sim_frame").textContent = DescribeBodyFrame(selectedName);
    el("sim_clock").textContent = sim.held ? "held" : "running at 1 s per s";
    const status = el("sim_status");
    // Plain-language status for the Normal skin; the full status is shown in Scientific.
    const brief = el("sim_status_brief") || { textContent: "" };
    if (ephemerisError){
        panel.dataset.state = "unavailable";
        el("sim_scale").textContent = "";
        status.textContent = "Ephemeris data unavailable: bodies are hidden. (" + ephemerisError.message + ")";
        brief.textContent = "Position data unavailable: bodies are hidden.";
        return;
    }
    if (!EPHEMERIS || !t){
        panel.dataset.state = "loading";
        status.textContent = "Loading JPL Horizons ephemeris…";
        brief.textContent = "Loading position data…";
        return;
    }
    el("sim_scale").textContent = formatPrecise(ms, "UTC") + " · " + formatPrecise(ms + t.tdbMinusUtc * 1000, "TDB")
        + " · JD " + t.jdTdb.toFixed(6) + " TDB · TDB − UTC = " + t.tdbMinusUtc.toFixed(3) + " s"
        + (t.beforeLeapTable ? " · before 1972: leap-second table does not apply" : "");
    const c = EPHEMERIS.manifest.coverage;
    if (t.jdTdb < c.startJdTdb || t.jdTdb > c.stopJdTdb){
        panel.dataset.state = "approximate";
        const side = t.jdTdb < c.startJdTdb ? c.start : c.stop;
        status.textContent = "Outside data coverage (" + coverageText() + "). Positions of the planets, Ceres, Vesta, Pluto and the Moon are APPROXIMATE: two-body extrapolation from the Horizons state at " + side + ". Not validated; errors grow with distance from the coverage boundary.";
        brief.textContent = "Approximate positions: this date is outside the data (" + c.start + " to " + c.stop + ").";
    } else if (lastSummary && lastSummary.missing.length > 0) {
        panel.dataset.state = "approximate";
        status.textContent = "No ephemeris data for: " + lastSummary.missing.join(", ") + " (hidden). Other positions from JPL Horizons tables, covered " + coverageText() + ".";
        brief.textContent = "No position data for: " + lastSummary.missing.join(", ") + " (hidden).";
    } else {
        panel.dataset.state = "covered";
        status.textContent = "Positions from JPL Horizons tables (" + EPHEMERIS.bodies.Earth.data.target.source + ", covered " + coverageText() + "), interpolated at this instant.";
        brief.textContent = "Planet and Moon positions from NASA JPL Horizons data; other moons approximate.";
    }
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

    
export { App }