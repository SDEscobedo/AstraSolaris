import { CITY_REGION_WIDTH, CITY_REGION_HEIGHT, cityRegionNames, cityMapRGB, decodeCityRegions } from './city-color.mjs';
import { jupiterMapOffset } from './jupiter-spot.mjs';
//import { XRHitTestTrackableType } from 'three';
import * as THREE from 'three';
import { Lensflare, LensflareElement } from 'three/examples/jsm/objects/Lensflare';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader';
import { elementsFromState, loadEphemerides, tdbJdToUtcMs, toScene, unixMsToJd } from './ephemeris.mjs';
import { airglowReflection } from './airglow.mjs';
import { CreateAurora } from './aurora-layer.js';
import { createStarField } from './star-field.js';
import { exposureUniform, MOST_LIGHT } from './camera-exposure.js';
import { BODY_ALBEDO } from './body-albedo.mjs';
import { FULL_MOON_LIGHT, SUN_DISK, moonPhaseFactor } from './photometry.mjs';
import { meshRotation, earthMeshRotation } from './orientation.mjs';
import { sunScenePosition } from './illumination.mjs';
import { ECLIPSE_PAIRS, AU_KM, EARTH_SHADOW_RADIUS_KM, UMBRA_MAGNITUDES, MOON_PHASE, moonShade, eclipseBodies, shaderInputs, sunCover } from './eclipse.mjs';
import { SATURN_RADIUS_KM, SATURN_EQUATOR_KM, SATURN_POLE_KM, SATURN_STRETCH, SUN_RADIUS_KM, RING_OUTER_SATURN_RADII, SATURN_GEOMETRIC_ALBEDO, RING_TAU_MAX } from './saturn-shadow.mjs';
import { SATURN_SHADOW_MOONS, saturnMoonShadows, JUPITER_SHADOW_MOONS, JUPITER_SHADOW_AXES, JUPITER_STRETCH, jupiterMoonShadows } from './moon-shadows.mjs';
import { RING_TAU, RING_TAU_START_KM, RING_TAU_STEP_KM } from './saturn-ring-opacity.mjs';
import { groundRegion, GROUND_HOLE, GROUND_HOLE_PARS } from './ground-region.js';
import { createCityTiles, CITY_TILE_GLSL } from './city-tiles.mjs';
import { EARTH_RADIUS_KM, AIR_TOP_RADIUS_KM, AIR_GLSL, TABLE_W, TABLE_H, MULTI_SIZE, buildTransmittanceTable, buildMultiTable, SURFACE_SIZE, buildSurfaceTable, sunSeenThroughAir, toScreen, SEA_ROUGHNESS, moonlight } from './atmosphere.mjs';
import { sceneRadius as SceneRadius, isMarkerBody, MARKER_SCENE_RADIUS, GIANT_RADII, JUPITER_AXES, MOON_AXES, shapeEllipsoid, drawnRadiusKm } from './body-radii.mjs';
import { TO_ROUND, roundAlong, shapeEarth } from './earth-shape.mjs';
import { orbitVisibleByDefault } from './orbit-categories.mjs';
import { localOrbitLine } from './orbit-line.mjs';
import { BARYCENTRIC_SYSTEMS, barycenterOffset, systemPaths, barycentricParent, add3 } from './barycentric.mjs';


const GRADTORAD = Math.PI/180;
const axisY = new THREE.Vector3(0,1,0);
//const axisZ = new THREE.Vector3(0,0,1);
const origin = new THREE.Vector3(0,0,0);

 // Body positions come from JPL Horizons data in data/horizons/ (see PROVENANCE.md there and
 // src/ephemeris.mjs). The tables in data/*_run.csv supply sizes, obliquity and appearance;
 // their orbital-element columns are no longer used for placement.
 const EPHEMERIS_BASE = "./../data/horizons/";
 var EPH = null;            // loaded ephemerides (see LoadEphemerides)
 // Issue #116. IAU rotation models (pole and prime meridian) of the drawn bodies, from NAIF's
 // pck00011.tpc (scripts/fetch-orientation.mjs, src/orientation.mjs). Null until loaded or if absent.
 const ORIENTATION_URL = "./../data/orientation/iau-rotation.json";
 var ORIENT = null;
 var SceneUA = 1;           // scene units per au, set by CreatePlanets
 const dynamicBodies = [];  // bodies positioned from the ephemerides each frame

 // Issue #166. Pluto and Charon are drawn about their common barycenter (src/barycentric.mjs).
 const PATH_POINTS = 360;   // vertices of an orbit drawn about a barycenter

 load_papa_parse();

 /** Load the Horizons ephemerides; resolves to the object returned by loadEphemerides(). */
 export function LoadEphemerides(base = EPHEMERIS_BASE){
    fetch(ORIENTATION_URL).then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
    }).then(function (data) { ORIENT = data; }, function (err) {
        console.error("Rotation models unavailable (" + ORIENTATION_URL + "): " + err);
    });
    return loadEphemerides(function (file) {
        return fetch(base + file).then(function (res) {
            if (!res.ok) throw new Error(file + ": HTTP " + res.status);
            return res.json();
        });
    }).then(function (eph) {
        EPH = eph;
        return eph;
    });
 }



/**
 * The cloud map's opacity stands for a cloud this many times as deep. With the opacity as it is, the whole
 * Earth was too dark (docs/lighting.md, "Earth's brightness").
 */
const CLOUD_DEPTH = 2.0;

/** Largest size of the Sun's glare, that of an exposure 16 times daylight; its picture has no finer detail to show. */
const MOST_GLARE = 4;

/**
 * The Sun's surface. Without a filter it has its real brightness, 46,000 times a sunlit white surface; with
 * a filter's picture (map) it is shown as that picture, whatever the exposure.
 */
export function SunMaterial(map){
    const material = new THREE.MeshStandardMaterial(map ? {color: 0x000000, emissiveMap: map, emissive: 0xFFFFFF, defines: {STANDARD: '', SCREEN_COLOR: '', MATTE: ''}}
        : {color: 0x000000, emissive: 0xFFFFFF});
    if (!map) material.userData.sunlight = true;
    return material;
}

/** Sets the brightness of the Sun's surface and of its light for the exposure. */
export function UpdateExposure(scene){
    const sun = scene.getObjectByName('Sun'), light = scene.getObjectByName('sunligth');
    if (light) light.intensity = exposureUniform.value;
    if (sun && sun.material.userData.sunlight) sun.material.emissiveIntensity = Math.min(MOST_LIGHT, SUN_DISK * exposureUniform.value);
}

/** Gives a body's material its published albedo (src/body-albedo.mjs, issue #217); its map is read as linear light. */
export function GiveAlbedo(material, name){
    const known = BODY_ALBEDO[name];
    if (material.map) material.map.encoding = THREE.sRGBEncoding;
    // Earth's is that of its ground, clouds and air together (docs/lighting.md).
    if (name !== 'Earth') material.color.fromArray(known ? known.gain : [1, 1, 1]);
    material.defines = Object.assign({ STANDARD: '' }, material.defines, { MATTE: '' });
    material.needsUpdate = true;
}

/** The real stars (src/star-field.js). */
export function AddStars(scene){ scene.add(createStarField('./../data/sky/bsc5.json')); }

 export function CreateSun(EarthScale,scene,UA){

    // Photosphere radius from Horizons (body-radii.mjs); the crown sprite is 180 solar radii wide.
    const SunRadius = SceneRadius('Sun', 109.076, EarthScale, UA);
    const geometrySun = new THREE.SphereBufferGeometry( SunRadius, 100, 100 );
    const geometryCrown = new THREE.PlaneBufferGeometry( 180 * SunRadius, 180 * SunRadius );
    //const textureSun = new THREE.TextureLoader().load('textures/heliographic_negative_bw2.jpg');
    const textureCrown = new THREE.TextureLoader().load('./../app/textures/lensflare/star_flare.png');
    //const materialSun = new THREE.MeshStandardMaterial({emissiveMap : textureSun,emissive: 0xFFFFFF,emissiveIntensity:1});
    const materialSun = SunMaterial(null);
    const materialCrown = new THREE.MeshStandardMaterial({color: 0x000000, emissiveMap : textureCrown, alphaMap:textureCrown, emissive: 0xFFFFFF,emissiveIntensity:1,transparent:true,opacity:1,defines:{STANDARD:'',SCREEN_COLOR:'',MATTE:''}});
    const sun = new THREE.Mesh(geometrySun, materialSun);
    const crown = new THREE.Mesh(geometryCrown, materialCrown);
    sun.name = 'Sun';
    sun.UserData = {Radius : SunRadius};
    crown.name = 'crown';
    sun.position.set(0,0,0);
    sun.add(crown); 

     // Sunlight (issue #28, docs/lighting.md). The only light in the scene: a point light at the
     // Sun's center, which UpdateBodyPositions places at the Sun's physical position each frame.
     // Every lit surface (MeshStandardMaterial) is shaded from the direction from that surface
     // point to the Sun, so the day side, terminator and phase follow the model positions at the
     // simulation instant, whatever the camera, zoom or interface skin. There is no ambient,
     // hemisphere or fill light: night sides are unlit.
     // PointLight(color, intensity, distance, decay): the intensity is the camera's exposure and decay the
     // distance at which sunlight is 1, one au; it weakens with the square of the distance
     // (src/camera-exposure.js, issue #217). The light casts no shadow maps; eclipse shadows on Earth and the
     // Moon are computed in their materials from physical positions (UpdateEclipseShadows, issue #117).
     const sunlight = new THREE.PointLight( 0xFFFFFF, 1, 0, UA );
     sunlight.position.set( 0, 0, 0 );
     sunlight.castShadow = false;
     sunlight.name = 'sunligth';
     sun.add( sunlight );

     // lensflares
     const textureLoader = new THREE.TextureLoader();

     //const textureFlare0 = textureLoader.load( 'textures/lensflare/lensflare0.png' );
     const textureFlare3 = textureLoader.load( './../app/textures/lensflare/lensflare3.png' );


     const glare = materialCrown.emissive;   // the crown's color (UpdateSunGlare)
     const lensflare = new Lensflare();
                 //lensflare.addElement( new LensflareElement( textureFlare0, 700, 0, light.color ) );
                 lensflare.addElement( new LensflareElement( textureFlare3, 60, 0.6, glare ) );
                 lensflare.addElement( new LensflareElement( textureFlare3, 70, 0.7, glare ) );
                 lensflare.addElement( new LensflareElement( textureFlare3, 120, 0.9, glare ) );
                 lensflare.addElement( new LensflareElement( textureFlare3, 70, 1, glare ) );
                 lensflare.name = 'LensFlare'
                 lensflare.visible = false; //Default mode
                 sunlight.add( lensflare );
    scene.add(sun);
 }

 export function CreatePlanets(EarthScale,UA,scene, urlPlanets = "./../data/planets_run.csv", OrbitColor = 0x4E4E4E){

    SceneUA = UA;
    const urlMoons = "./../data/moons_run.csv";
    
    Papa.parse(urlMoons, {
        download: true,
        dynamicTyping: false,
        header: true,
        error: function(error) {
            console.log("Error found:", error);
        },
        complete: function(results) { 
             //Moons data      
             const MoonsData = results.data;

    //Import orbit parameters 
    Papa.parse(urlPlanets, {
        download: true,
        dynamicTyping: false,
        header: true,
        error: function(error) {
            console.log("Error found: ", error);
        },
        complete: function(results) { 
             //Parámetros orbitales
             const loader = new THREE.TextureLoader();
             for(var i=0;i < results.data.length;i++){

                const EcRadius = Number(results.data[i]["Relative_Ecuatorial_Radius"]); //Radius

                if (EcRadius <= 0 && isMarkerBody(results.data[i]["Name"])){
                    // Placed from Horizons, but Horizons gives no radius (issue #128): a fixed-size
                    // wireframe marker, a display symbol and not the body's size.
                    const MarkerMaterial = new THREE.MeshBasicMaterial( {color: 0xB0B0B0, wireframe: true} );
                    const marker = CreatePlanet( 0, MARKER_SCENE_RADIUS, EarthScale, UA, results.data[i]["Name"], OrbitColor,
                        MarkerMaterial, undefined, "", 1, false);
                    const body = marker.getObjectByName(results.data[i]["Name"]);
                    body.geometry.dispose();
                    body.geometry = new THREE.OctahedronBufferGeometry(MARKER_SCENE_RADIUS);
                    body.UserData = Object.assign({}, body.UserData, {Marker : true});
                    scene.add(marker);
                }
                if (EcRadius > 0){
                // Position and orbit come from the Horizons ephemerides (UpdateBodyPositions).
                const OB = Number(results.data[i]["Obliquity"]) * GRADTORAD; //Obliquity
    
                const NAM = results.data[i]["Name"]; //Name
                const textureUrl = results.data[i]["TextureFile"]; //Texture image of planet
                const Modelurl = results.data[i]["Model"]; //Model .glb
                const ModelScale = Number(results.data[i]["ModelScale"]); //Model .glb;
                
                
                var NormalMapUrl, textureNormal, SpecularMapUrl, textureSpecular, claudsTextureUrl, textureClouds
                if(NAM == "Earth"){
                    NormalMapUrl = results.data[i]["NormalMap"]; //Normal map of planet surface
                    textureNormal = new THREE.TextureLoader().load(NormalMapUrl);
                    SpecularMapUrl = results.data[i]["SpecularMap"]; //Normal map of planet surface
                    textureSpecular = new THREE.TextureLoader().load(SpecularMapUrl);
                    claudsTextureUrl = results.data[i]["claudsTexture"]; //Normal map of planet surface
                    textureClouds = new THREE.TextureLoader().load(claudsTextureUrl);
                }
                var PlanetMaterial;
                if (textureUrl != ""){
                    loader.load(textureUrl, function ( texture ) {
                        // Create the material when the texture is loaded                                
                        if (NAM === "Jupiter") texture.wrapS = THREE.RepeatWrapping;
                        texture.needsUpdate = true;
                        var planet;
                        if(NAM != "Earth"){ 
                            PlanetMaterial = new THREE.MeshStandardMaterial( {map: texture} );
                            planet = CreatePlanet( OB,
                                SceneRadius(NAM, EcRadius, EarthScale, UA),
                                EarthScale, UA, NAM, OrbitColor,
                                PlanetMaterial, MoonsData,
                                false);
                        }
                        else{
    
                            const AtmosMaterial =  new THREE.MeshStandardMaterial({color:0xFFFFFF, alphaMap : textureClouds,opacity: 1,transparent: true,defines:{STANDARD:'',MATTE:''}});
                            PlanetMaterial = new THREE.MeshStandardMaterial( {map : texture,
                                normalMap:textureNormal,
                                normalScale: new THREE.Vector2(0.05,0),
                                roughnessMap:textureSpecular,
                                roughness:0.75});
                                planet = CreatePlanet( OB,
                                SceneRadius(NAM, EcRadius, EarthScale, UA),
                                EarthScale, UA, NAM, 
                                OrbitColor, PlanetMaterial, 
                                MoonsData, Modelurl, ModelScale, 
                                true, AtmosMaterial);
                        }

                        scene.add(planet);
                        },
                    undefined,
                    function ( err ) {
                        console.error( "texture: " + textureUrl + ' An error happened. ' + err);
                        }
                    );
                }
                else{
                    PlanetMaterial = new THREE.MeshStandardMaterial( {color: 0xFFFFFF} );
                    const planet = CreatePlanet( OB,
                        SceneRadius(NAM, EcRadius, EarthScale, UA),
                        EarthScale, UA, NAM, OrbitColor,
                        PlanetMaterial, MoonsData,
                        Modelurl, ModelScale,
                        false);
                        scene.add(planet);
                }
                }
            }
        }
        });
    }}
    );  
 }
 
 function CreateRing(SaturnScale){
    const textureRing = new THREE.TextureLoader().load('textures/saturn_rings_black2.png');
    const materialRing = new THREE.MeshBasicMaterial({map : textureRing,transparent:true});
    materialRing.defines = { REAL_LIGHT: '' };   // its color is light, not a screen value
    textureRing.encoding = THREE.sRGBEncoding;
    // The ring image fills the disk: its edge is RING_OUTER_SATURN_RADII mean Saturn radii
    // (src/saturn-shadow.mjs, which the ring shadows use).
    const geometryRing = new THREE.CylinderBufferGeometry((RING_OUTER_SATURN_RADII * SaturnScale),(RING_OUTER_SATURN_RADII * SaturnScale),0.001,95);
    const ring = new THREE.Mesh(geometryRing, materialRing);
    ring.name = "Saturn ring";
    InstallRingShadowShader(materialRing);
    textureRing.anisotropy = 16;
    //ring.rotation.x = 1/2;
    //ring.castShadow = true;
    //ring.reciveShadow = true;
    ring.position.set(0,0,0);
    return ring;
 }
 
 function CreateSatellitesOf(EarthScale,UA,planet, MoonsData, OrbitColor =  0x3E4E4E){
    
    for(var i=0; i < MoonsData.length ; i++){
            
            const EcRadius = Number(MoonsData[i]["Relative_Ecuatorial_Radius"]); //Radius
            
        
        if ( MoonsData[i]["Moon of"]  + " system" == planet.name && EcRadius > 0){
            
            // Position and orbit come from the Horizons ephemerides (UpdateBodyPositions).
            const OB = Number(MoonsData[i]["Obliquity"]) * GRADTORAD; //Obliquity
            const NAM = MoonsData[i]["Name"]; //Name
            const TextureUrl = MoonsData[i]["TextureFile"]; 
            const NormalMapUrl = MoonsData[i]["NormalMap"]; 
            const bumpMapUrl = MoonsData[i]["bumpMap"]; 
            const bumpScale = Number(MoonsData[i]["bumpScale"]); 
            const DisplacementMap = MoonsData[i]["displacementMap"]; 
            const dispScale = Number(MoonsData[i]["displacementScale"]); 
            const dispBias = Number(MoonsData[i]["displacementBias"]); 
            const Modelurl = MoonsData[i]["Model"]; //Model .glb
            const ModelScale = Number(MoonsData[i]["ModelScale"]); //Model scale factor
        
            // Every moon is placed in the parent system's untilted frame: the Moon is tabulated in
            // the ecliptic frame, and the moons with elements relative to the parent's body equator
            // are rotated to the ecliptic with the parent's pole by the ephemeris (issue #87).
            const container = planet;
            
            
            if (TextureUrl != ""){
                const loader = new THREE.TextureLoader();

                // load texture
                loader.load(
                    TextureUrl,
                    function ( texture ) {
                        texture.needsUpdate = true;
                        const MoonMaterial = new THREE.MeshStandardMaterial( {
                            map: texture
                        } );
                        
                        if (NormalMapUrl != ""){
                            const loaderNormal = new THREE.TextureLoader();
                            loaderNormal.load(NormalMapUrl, function (NormalTexture) {
                                NormalTexture.needsUpdate = true;
                                MoonMaterial.normalMap =  NormalTexture;
                                MoonMaterial.normalScale = new THREE.Vector2(0.05,0.05);
                            });
                        }

                        if (DisplacementMap != ""){
                            const loaderDisp = new THREE.TextureLoader();
                            loaderDisp.load(DisplacementMap, function (DispTexture) {
                                DispTexture.needsUpdate = true;
                                MoonMaterial.displacementMap =  DispTexture;
                                MoonMaterial.displacementScale = dispScale;
                                MoonMaterial.displacementBias = dispBias;
                            });
                        }
                        
                        if (bumpMapUrl != ""){
                            const loaderBump = new THREE.TextureLoader();
                            
                            loaderBump.load(bumpMapUrl, function (bumpTexture) {
                                bumpTexture.needsUpdate = true;
                                MoonMaterial.bumpMap =  bumpTexture;
                                MoonMaterial.bumpScale = bumpScale;
                                container.add(CreatePlanet( OB,
                                    SceneRadius(NAM, EcRadius, EarthScale, UA),
                                    EarthScale, UA, NAM, OrbitColor, MoonMaterial,
                                    undefined, Modelurl, ModelScale,
                                    false));
                            });
                        
                        } else {
                            container.add(CreatePlanet( OB,
                                SceneRadius(NAM, EcRadius, EarthScale, UA),
                                EarthScale, UA, NAM, OrbitColor, MoonMaterial,
                                undefined, Modelurl, ModelScale,
                                false));
    
                            console.log("Creating " + NAM);
                        }

                         
                        
                       
                        
                    },
                    undefined,
                    function ( err ) {
                        console.error( 'An error happened:' + err );
                    }
                );




            }
            else{
                const MoonMaterialColor = new THREE.MeshStandardMaterial( {color: 0xFFFFFF} );
                
                container.add(CreatePlanet( OB, SceneRadius(NAM, EcRadius, EarthScale, UA),
                     EarthScale, UA, NAM, OrbitColor, MoonMaterialColor,
                    undefined, Modelurl, ModelScale,
                    false));
                console.log("Crating " + NAM);
                
            }
        }
        
    } 
}

export function CreateArtificialSatellites(EarthScale,UA,planet,SatelliteData, OrbitColor = 0x2E4E4E){
    
    for(var i=0; i < MoonsData.length ; i++){
        
        if ( MoonsData[i]["Moon of"] == planet.name && EcRadius > 0){
            
            const EC = Number(MoonsData[i]["Eccentricity"]) ; //Eccentricity
            const IN = Number(MoonsData[i]["Inclination"]) * GRADTORAD; //Inclination
            const OM = Number(MoonsData[i]["L_ascending_node"]) * GRADTORAD; //Longitud of ascending node
            const W = Number(MoonsData[i]["Argument_of_periapsis"]) * GRADTORAD; //Argument of periapsis
            const A = Number(MoonsData[i]["Orbit_semimajor_axis_[UA]"]); //Semi-major axis
            const NAM = MoonsData[i]["Name"]; //Name
            const Modelurl = MoonsData[i]["Model"]; //Model .glb
            const ModelScale = Number(MoonsData[i]["ModelScale"]); //Model .glb;
            
           
            if (Modelulr != ""){
             
                        planet.add(CreatePlanet( EC, IN, OM, W, A * UA , OB, 0,
                            EcRadius * EarthScale,
                            EarthScale, UA, NAM,
                            OrbitColor, 0.7, undefined,
                            undefined, Modelurl, ModelScale,
                            false));

                        console.log("Creating " + NAM);
            }else{
                console.log("No model found for " + NAM);
            }
        }
        
    } 
}

export function CreateOrbits(UA,scene){
    //Import orbit parameters
    
    const urlPlanets = "https://raw.githubusercontent.com/SDEscobedo/AstraSolaris/master/data/planets_run.csv";
    
    Papa.parse(urlPlanets, {
        download: true,
        dynamicTyping: false,
        header: true,
        error: function(error) {
            console.log("Error found:", error);
        },
        complete: function(results) { 
             //Parámetros orbitales
             for(var i=0;i < results.data.length;i++){
               
                const EC = Number(results.data[i]["Eccentricity"]); //Eccentricity
                const IN = Number(results.data[i]["Inclination"]) ; //Inclination
                const OM = Number(results.data[i]["L_ascending_node"]) ; //Longitud of ascending node
                const W = Number(results.data[i]["Argument_of_periapsis"]); //Argument of periapsis
                const A = Number(results.data[i]["Orbit_semimajor_axis_[UA]"]); //Semi-major axis
                const NA = results.data[i]["Name"]; //Name
                scene.add(CreateOsculOrbit2(0,0,0,EC,IN,OM,W,A*UA,NA, 0x4E4E4E));
                }
        }
        });

}


export function SkyReference(radius, scene, center = new THREE.Vector3(0,0,0)){
    var i;
    let Group = new THREE.Group();
    
    //paralelos
    for (i=0;i < 18; i++){
    const curve = new THREE.EllipseCurve(
        0,  0,            // ax, aY
        radius, radius,           // xRadius, yRadius
        0,  2 * Math.PI,  // aStartAngle, aEndAngle
        false,            // aClockwise
        0                 // aRotation
    );
    

    const points = curve.getPoints( 50 );
    const geometry = new THREE.BufferGeometry().setFromPoints( points );

    var color1;
    if (i==0) color1 =  0xe64949;
    else color1 =  0x101010;
    const material = new THREE.LineBasicMaterial( { color : color1} );
    
    // Create the final object to add to the scene
    const ellipse = new THREE.Line( geometry, material );
    ellipse.rotation.y += 10*i / 180 * Math.PI;

    Group.add(ellipse); 

    }

    //Meridianos
    for (i=0;i < 9; i++){
        const h = radius * Math.sin(10*i / 180* Math.PI);
        const r = radius * Math.cos(10*i / 180* Math.PI);
        const curve = new THREE.EllipseCurve(
            0,  0,            // ax, aY
            r, r,           // xRadius, yRadius
            0,  2 * Math.PI,  // aStartAngle, aEndAngle
            false,            // aClockwise
            0                 // aRotation
        );
        
    
        const points = curve.getPoints( 50 );
        const geometry = new THREE.BufferGeometry().setFromPoints( points );
        
        var color2;
        if (i==0) color2 =  0xe64949;
        else color2 =  0x101010;
        const material = new THREE.LineBasicMaterial( { color : color2 } );
        
        // Create the final object to add to the scene
        const ellipse = new THREE.Line( geometry, material );
        ellipse.rotation.x = 90 / 180* Math.PI;
        const ellipse2 = ellipse.clone();
        ellipse.position.set(0,h,0);
        ellipse2.position.set(0,-h,0);

    
        Group.add(ellipse); 
        Group.add(ellipse2); 
    
        }
        Group.position.set(center.x,center.y,center.z);
        Group.name = 'reference sphere'
        scene.add(Group);
}

export function CreateReferenceGeometry(UA, scene){
    
    var materialX = new THREE.LineBasicMaterial({color: 'green'});
    var materialY = new THREE.LineBasicMaterial({color: 'red'});
    var materialZ = new THREE.LineBasicMaterial({color: 'yellow'});

    var pointsX = [];
    pointsX.push( new THREE.Vector3( 0, 0, 0 ) );
    pointsX.push( new THREE.Vector3( 10*UA, 0, 0 ) );
    var geometryX = new THREE.BufferGeometry().setFromPoints( pointsX );

    var pointsY = [];
    pointsY.push( new THREE.Vector3( 0, 0, 0 ) );
    pointsY.push( new THREE.Vector3( 0, 10*UA, 0 ) );
    var geometryY = new THREE.BufferGeometry().setFromPoints( pointsY );

    var pointsZ = [];
    pointsZ.push( new THREE.Vector3( 0, 0, 0 ) );
    pointsZ.push( new THREE.Vector3( 0, 0, 10*UA ) );    
    var geometryZ = new THREE.BufferGeometry().setFromPoints( pointsZ );
    
    var lineEquinoxX = new THREE.Line( geometryX, materialX );
    var lineEquinoxY= new THREE.Line( geometryY, materialY );
    var lineEquinoxZ = new THREE.Line( geometryZ, materialZ );

    scene.add( lineEquinoxX );
    scene.add( lineEquinoxY );
    scene.add( lineEquinoxZ );
}

export function CreateOsculOrbit2(X,Y,Z,EC,IN,OM,W,A,Name, Color){
 
  //osculator orbit
  const Orbit_Line = new THREE.EllipseCurve(
    -EC * A, 0,          // ax, aY (center at focus)
    A, A * Math.sqrt( 1 - Math.pow( EC , 2 ) ), // xRadius (semieje mayor), yRadius (semieje menor)
    0,  2 * Math.PI,  // aStartAngle, aEndAngle
    false,            // aClockwise
    0//W  - 90 / 180* Math.PI // aRotation argument of periapsis
    );

var points = Orbit_Line.getPoints( 5000 );
var geometryOrbit = new THREE.BufferGeometry().setFromPoints( points );

var materialOrbit = new THREE.LineBasicMaterial( { color : Color } );

// Create the final object to add to the scene
var oscul2 = new THREE.Line( geometryOrbit, materialOrbit );
oscul2.name = "OrbitOf" + Name;
oscul2.rotation.x = 90 / 180 * Math.PI ;
oscul2.rotation.z = -W - OM ; //- 90 / 180* Math.PI // aRotation argument of periapsis
oscul2.rotateOnAxis(new THREE.Vector3(Math.cos(OM),Math.sin(OM),0),1 * IN); //Inclinación al rededor del eje de nodos

oscul2.position.x  = X;
oscul2.position.z  = Y;
oscul2.position.y  = Z;
return oscul2;
}

function CreatePlanet(OB,Radius,EarthScale,UA,Name,OrbitColor,PlanetMaterial, MoonsData, Modelurl, ModelScale, Atmosphere, AtmosMaterial = undefined){
//Planet (moon, object)
const Planet = new THREE.Group();
 const parameters = {
    Radius : Name === "Jupiter" ? Radius * JUPITER_AXES.equatorialKm / GIANT_RADII.Jupiter.km : Radius,
    Obliquity : OB
 }
 Planet.UserData = parameters;

 // Body frame (issue #116). UpdateBodyOrientations turns it each frame to the body's IAU rotation
 // model (pole and prime meridian, src/orientation.mjs): local +y on the north pole, local +x on
 // the prime meridian. The mesh, Saturn's ring and glTF models sit in it. A body without an IAU
 // model keeps the identity and the table's obliquity tilt (body.rotation.x), flagged TableTilt
 // so that it is dropped once a model applies.
 const SpinAxisFrame = new THREE.Group();
 SpinAxisFrame.name = Name + " body frame";
 // Issue #166: a body drawn about its system barycenter sits in a frame offset from the group's
 // origin (the barycenter) by UpdateBodyPositions; its own orbit about the barycenter is a path.
 const barycentric = BARYCENTRIC_SYSTEMS[Name];
 var CenterFrame = null;
 var bodyPath = null;
 if (barycentric){
     CenterFrame = new THREE.Group();
     CenterFrame.name = Name + " center frame";
     CenterFrame.add(SpinAxisFrame);
     Planet.add(CenterFrame);
     bodyPath = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial( { color : OrbitColor } ));
     bodyPath.name = "OrbitOf" + Name;
     bodyPath.frustumCulled = false;
     bodyPath.visible = orbitVisibleByDefault(Name);   // only planet and moon orbits show at first
     Planet.add(bodyPath);
 } else {
     Planet.add(SpinAxisFrame);
 }

  // Orbit line: osculating two-body ellipse from the ephemeris state, filled in by
  // UpdateBodyPositions. Its vertices are in the parent's frame (heliocentric for planets).
  var geometryOrbit = new THREE.BufferGeometry();
  var materialOrbit = new THREE.LineBasicMaterial( { color : OrbitColor } );
  var oscul = new THREE.Line( geometryOrbit, materialOrbit );
  oscul.name = "OrbitOf" + (barycentric ? barycentric.label : Name);
  oscul.frustumCulled = false;
  // Only planet and moon orbits show when the page opens (src/orbit-categories.mjs); the terminal's
  // show|hide <category> orbits commands change the rest.
  oscul.visible = orbitVisibleByDefault(barycentric ? barycentric.label : Name);

  //Vectors of orbital parameters (directions and lengths set by UpdateBodyPositions)
  const periapsisVector = new THREE.ArrowHelper(new THREE.Vector3(1,0,0),origin,1,0xffff);
  periapsisVector.name = Name + " orbit periapsis";
  periapsisVector.visible = false;
  oscul.add(periapsisVector);

  //NodeLines
  const nodesVector = new THREE.ArrowHelper(new THREE.Vector3(1,0,0),origin,1,0xBfff);
  nodesVector.name = Name + " orbit line of nodes";
  nodesVector.visible = false;
  oscul.add(nodesVector);

if (Modelurl != ""){
    //load Model

    const loader = new GLTFLoader();
    loader.load(
        Modelurl,
        // called when the resource is loaded
        function ( gltf ) {
            
            // ModelScale is km per model unit (data/moons_run.csv); km go to scene units on the
            // same scale as the distances (issue #127).
            if (ModelScale == 0) ModelScale = 1;
            gltf.scene.children[0].scale.multiplyScalar(ModelScale * UA / AU_KM);
            const body = gltf.scene.children[0];
            body.traverse(function (o){ if (o.isMesh) GiveAlbedo(o.material, Name); });
            body.name = Name;
            body.UserData = parameters;
            //orientation of planet polar axis
            if (OB > 0) { body.rotation.x = OB; body.TableTilt = true; }
            const polaraxis = new THREE.ArrowHelper(axisY,body.position,2*Radius,0xffff);
            polaraxis.name = Name + " polar axis";
            polaraxis.visible = false;
            body.add(polaraxis);
            SpinAxisFrame.add(body);
        },

        // called while loading is progressing
        function ( xhr ) {

            console.log( ( xhr.loaded / xhr.total * 100 ) + '% loaded' );

        },
        // called when loading has errors
        function ( error ) {

            console.log( Modelurl + ' An error happened' + error);

        }
    );

}
else{

    // Earth's limb is seen against its thin air: 100 segments would leave corners 3 km deep, 400 leave 0.2 km.
    const segments = Name == "Earth" ? [400, 200] : [100, 100];
    const geometryPlanet = new THREE.SphereBufferGeometry(Radius, segments[0], segments[1]);
    // Saturn is drawn flattened along its pole (local y; issue #204). The vertices are moved, not the
    // mesh scaled, so its local frame stays in km and the shadow shaders read true surface positions.
    if (Name == "Saturn") geometryPlanet.scale(SATURN_EQUATOR_KM / SATURN_RADIUS_KM, SATURN_POLE_KM / SATURN_RADIUS_KM, SATURN_EQUATOR_KM / SATURN_RADIUS_KM);
    if (Name === "Jupiter") {
        const mean = GIANT_RADII.Jupiter.km;
        const equator = JUPITER_AXES.equatorialKm / mean;
        geometryPlanet.scale(equator, JUPITER_AXES.polarKm / mean, equator);
    }
    if (Name === "Earth") { shapeEarth(geometryPlanet.attributes.position.array, Radius); geometryPlanet.computeBoundingSphere(); }
    // Io and Europa are longer toward Jupiter (issue #244); Jupiter's tide pulls them out.
    if (MOON_AXES[Name]) {
        shapeEllipsoid(geometryPlanet.attributes.position.array, geometryPlanet.attributes.normal.array, Radius, MOON_AXES[Name], drawnRadiusKm(Name));
        geometryPlanet.computeBoundingSphere();
    }
    if (PlanetMaterial.isMeshStandardMaterial) GiveAlbedo(PlanetMaterial, Name);
    InstallJupiterShadowShader(PlanetMaterial, Name);
    const body = new THREE.Mesh(geometryPlanet, PlanetMaterial)
    body.name = Name;
    body.UserData = parameters;

    //orientation of planet polar axis
    if (OB > 0){
        body.rotation.x = OB;
        body.TableTilt = true;
    }
    if (Name == "Saturn"){
        // The ring lies in the equatorial plane (local x-z plane of the body frame).
        const ring = CreateRing(Radius);
        if (OB > 0) { ring.rotation.x = OB; ring.TableTilt = true; }
        SpinAxisFrame.add(ring);
    }
    const polaraxis = new THREE.ArrowHelper(axisY,body.position,2*Radius,0xffff);
    polaraxis.name = Name + " polar axis";
    polaraxis.visible = false;
    body.add(polaraxis);

    if (Atmosphere === true){
        const geometryAtmos = new THREE.SphereBufferGeometry( Radius + 0.001 * Radius, 400, 200 );
        shapeEarth(geometryAtmos.attributes.position.array, Radius, 0.001 * EARTH_RADIUS_KM);
        geometryAtmos.computeBoundingSphere();
        const Atmos = new THREE.Mesh(geometryAtmos, AtmosMaterial);
        Atmos.name =  Name + " atmosphere";
        AtmosMaterial.depthWrite = false;   // the air beyond the limb is drawn behind the clouds' edge
        body.add(Atmos);
        body.add(CreateAir(Name, Radius));
        body.add(CreateAurora(Radius, { AirUniforms: AirUniforms, HalfFloatTexture: HalfFloatTexture, AirTransmittance: () => AirTables().values }));
      }

    SpinAxisFrame.add(body);
}


  Planet.name = Name + " system";


  //Add moons (satellites) of the planet
  if (MoonsData != undefined) CreateSatellitesOf(EarthScale,UA,Planet,MoonsData);

  const Group = new THREE.Group();
  Group.add(Planet);
  Group.add(oscul);

  Group.name = "System" + Planet.name
  // Hidden until UpdateBodyPositions places it from the ephemeris; stays hidden if no data.
  Group.visible = false;
  dynamicBodies.push({ name: Name, group: Group, system: Planet, orbit: oscul,
      periapsis: periapsisVector, nodes: nodesVector, orbitJd: null,
      barycentric: barycentric || null, centerFrame: CenterFrame, bodyPath: bodyPath, pathJd: null,
      bodyFrame: SpinAxisFrame });

return Group;       
}

const _dir = new THREE.Vector3();
/**
 * Write the osculating ellipse `el` (au, frame of the ephemeris) into a body's orbit line. The line
 * is placed at the body's position at the time of the refresh and its vertices are relative to it
 * (src/orbit-line.mjs, issue #168), so that float32 vertices stay precise where the camera is.
 */
function SetOrbitLine(item, el, segments){
    const line = localOrbitLine(el, segments, el.E || 0, SceneUA);
    const geometry = item.orbit.geometry;
    // Reuse the existing GPU buffer when the vertex count is unchanged.
    let attr = geometry.getAttribute('position');
    if (attr !== undefined && attr.array.length === line.vertices.length){
        attr.array.set(line.vertices);
        attr.needsUpdate = true;
    } else {
        geometry.setAttribute('position', new THREE.BufferAttribute(line.vertices, 3));
    }
    geometry.computeBoundingSphere();
    item.orbit.position.set(line.origin[0], line.origin[1], line.origin[2]);
    // The periapsis and line-of-nodes helpers start at the focus (the parent's center).
    item.periapsis.position.set(line.focus[0], line.focus[1], line.focus[2]);
    item.nodes.position.set(line.focus[0], line.focus[1], line.focus[2]);
    const P = toScene(el.P);
    item.periapsis.setDirection(_dir.set(P[0], P[1], P[2]).normalize());
    item.periapsis.setLength(el.a * (1 - el.e) * SceneUA);
    const N = toScene(el.node);
    item.nodes.setDirection(_dir.set(N[0], N[1], N[2]).normalize());
    item.nodes.setLength(el.a * SceneUA);
}

/** Write a path (au, frame of the ephemeris, relative to the group's origin) into an orbit line. */
function SetPathLine(line, pts){
    const geometry = line.geometry;
    let attr = geometry.getAttribute('position');
    const reuse = attr !== undefined && attr.array.length === pts.length * 3;
    const arr = reuse ? attr.array : new Float32Array(pts.length * 3);
    for (let k = 0; k < pts.length; k++){
        const v = toScene(pts[k]);
        arr[3 * k] = v[0] * SceneUA; arr[3 * k + 1] = v[1] * SceneUA; arr[3 * k + 2] = v[2] * SceneUA;
    }
    if (reuse) attr.needsUpdate = true;
    else geometry.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    geometry.computeBoundingSphere();
}

/** Names of the bodies placed from the ephemerides, in creation order. */
export function DynamicBodyNames(){
    return dynamicBodies.map(function (item) { return item.name; });
}

/**
 * Place every body at the simulation instant jdTdb (Julian Date, TDB) from the ephemerides.
 * Positions are evaluated in au and scaled to scene units only here. Planets, Ceres, Vesta and
 * Pluto are heliocentric (the Sun is at the scene origin); moons are relative to their parent.
 * Returns a summary of the sampling modes used, for labelling in the interface.
 */
export function UpdateBodyPositions(jdTdb, scene){
    const summary = { loaded: EPH != null, tabulated: [], extrapolated: [], validated: [], approximate: [], missing: [] };
    if (EPH == null) return summary;
    // The Sun, and with it the sunlight, at the Sun's center in the same frame and scale as the
    // bodies. The planet tables are relative to the Sun's center (Horizons 500@10), so this is the
    // frame origin; it is set here so that light and bodies always share one mapping.
    const sun = scene ? scene.getObjectByName("Sun") : undefined;
    if (sun != undefined){
        const s = sunScenePosition(toScene, SceneUA);
        sun.position.set(s[0], s[1], s[2]);
    }
    // Issue #166: offsets of the bodies drawn about their system barycenter (au, or null).
    const offsets = {};
    for (const name in BARYCENTRIC_SYSTEMS) offsets[name] = barycenterOffset(EPH, name, jdTdb);
    for (const item of dynamicBodies){
        const eph = EPH.bodies[item.name];
        if (eph == undefined){
            item.group.visible = false;
            summary.missing.push(item.name);
            continue;
        }
        const st = eph.stateAt(jdTdb);
        summary[st.mode].push(item.name);
        const cfg = item.barycentric && EPH.bodies[item.barycentric.barycenter] ? item.barycentric : null;
        const parent = barycentricParent(item.name);
        if (cfg){
            // The group sits at the barycenter; the body's frame is offset from it.
            const baryEph = EPH.bodies[cfg.barycenter];
            const pb = toScene(baryEph.stateAt(jdTdb).r);
            item.system.position.set(pb[0] * SceneUA, pb[1] * SceneUA, pb[2] * SceneUA);
            const off = toScene(offsets[item.name] || [0, 0, 0]);
            item.centerFrame.position.set(off[0] * SceneUA, off[1] * SceneUA, off[2] * SceneUA);
            UpdateBarycentricPaths(item, jdTdb);
            // The orbit line around the Sun is the barycenter's.
            if (item.orbitJd === null || Math.abs(jdTdb - item.orbitJd) > item.orbitRefresh){
                const el = baryEph.elementsAt(jdTdb);
                item.orbitRefresh = Math.min(1, (2 * Math.PI / el.n) / 100);
                SetOrbitLine(item, el, 4096);
                item.orbitJd = jdTdb;
            }
            item.group.visible = true;
            continue;
        }
        const off = parent && offsets[parent] ? offsets[parent] : null;
        const p = toScene(off ? add3(st.r, off) : st.r);
        item.system.position.set(p[0] * SceneUA, p[1] * SceneUA, p[2] * SceneUA);
        if (parent){
            // Its orbit line, about the barycenter, is drawn with the parent's (UpdateBarycentricPaths).
            item.group.visible = true;
            continue;
        }

        // Refresh the orbit line when the osculating ellipse may have changed visibly:
        // after 1 % of an orbital period (at most a day), or after a jump in time.
        // Element orbits (moons) are one fixed ellipse; the parent's pole moves too slowly to show.
        const galilean = eph.data.kind === 'galilean-state-vectors';
        const fixedEllipse = st.mode === 'approximate' || st.mode === 'validated';
        if (item.orbitJd === null || (galilean && item.orbit.visible && item.orbitJd !== jdTdb) || (!fixedEllipse && Math.abs(jdTdb - item.orbitJd) > item.orbitRefresh)
            || (item.orbitMode !== st.mode)){
            const el = galilean ? elementsFromState(st.r, st.v, eph.mu) : eph.elementsAt(jdTdb);
            item.orbitRefresh = Math.min(1, (2 * Math.PI / el.n) / 100);
            const heliocentric = eph.data.center && eph.data.center.command === '500@10';
            SetOrbitLine(item, el, heliocentric ? 4096 : galilean ? 256 : 1024);
            item.orbitJd = jdTdb;
            item.orbitMode = st.mode;
        }
        item.group.visible = true;
    }
    return summary;
}

/**
 * Issue #166. Orbit lines of a barycentric body and its moons about the system barycenter
 * (systemPaths in src/barycentric.mjs), refreshed after a day of simulation time or a jump.
 */
function UpdateBarycentricPaths(item, jdTdb){
    if (item.pathJd !== null && Math.abs(jdTdb - item.pathJd) < 1) return;
    item.pathJd = jdTdb;
    const paths = systemPaths(EPH, item.name, jdTdb, PATH_POINTS);
    if (paths === null) return;
    SetPathLine(item.bodyPath, paths.body);
    for (const m in paths.moons){
        const moon = dynamicBodies.filter(function (d){ return d.name === m; })[0];
        if (moon != undefined) SetPathLine(moon.orbit, paths.moons[m]);
    }
}

// ---------------------------------------------------------------------------------------------
// Eclipse shadows (issue #117, src/eclipse.mjs, docs/lighting.md "Eclipse shadows").
// Earth's and the Moon's surfaces are darkened by the fraction of the Sun's disk that the other body
// hides, seen from each surface point. The fraction is computed per pixel from the physical
// positions (km, relative to the receiver's center) and mean radii, with the same formulas as
// sunCover() and circleOverlapArea() in src/eclipse.mjs. Only the sunlight (direct light) is
// scaled. Spheres, uniform solar disk. In Earth's umbra the Moon gets the red light that Earth's air
// bends into it (umbraLight() in src/eclipse.mjs, issue #216).

const glslVec3 = (v) => 'vec3( ' + v.map((x) => x.toFixed(3)).join(', ') + ' )';
const UMBRA_GLSL = [0, 1, 2, 3, 4].map((i) => glslVec3(UMBRA_MAGNITUDES.map((c) => c[i])));

export const ECLIPSE_GLSL = [
    'uniform vec3 eclCenter;',
    'uniform float eclKmPerUnit;',
    'uniform vec3 eclSun;',
    'uniform float eclSunRadius;',
    'uniform vec3 eclOcc;',
    'uniform float eclOccRadius;',
    'uniform float eclOn;',
    'uniform float eclBodyRadius;',
    'uniform float eclPhase;', // the Moon's brightness by phase
    'uniform float eclMoon;',
    'varying vec3 vEclWorld;',
    'float eclOverlap( float r1, float r2, float d ) {',
    '    if ( d >= r1 + r2 ) return 0.0;',
    '    float rMin = min( r1, r2 ); float rMax = max( r1, r2 );',
    '    if ( d <= rMax - rMin ) return PI * rMin * rMin;',
    '    float c1 = clamp( ( d * d + r1 * r1 - r2 * r2 ) / ( 2.0 * d * r1 ), -1.0, 1.0 );',
    '    float c2 = clamp( ( d * d + r2 * r2 - r1 * r1 ) / ( 2.0 * d * r2 ), -1.0, 1.0 );',
    '    float k = ( - d + r1 + r2 ) * ( d + r1 - r2 ) * ( d - r1 + r2 ) * ( d + r1 + r2 );',
    '    return r1 * r1 * acos( c1 ) + r2 * r2 * acos( c2 ) - 0.5 * sqrt( max( 0.0, k ) );',
    '}',
    'float eclSunlight() {',
    '    if ( eclOn < 0.5 ) return 1.0;',
    '    vec3 p = ( vEclWorld - eclCenter ) * eclKmPerUnit;',
    '    vec3 toSun = eclSun - p; vec3 toOcc = eclOcc - p;',
    '    float ds = length( toSun ); float dOcc = length( toOcc );',
    '    if ( dOcc >= ds ) return 1.0;',
    '    float aSun = asin( min( 1.0, eclSunRadius / ds ) );',
    '    float aOcc = asin( min( 1.0, eclOccRadius / dOcc ) );',
    '    float sep = atan( length( cross( toSun, toOcc ) ), dot( toSun, toOcc ) );',
    '    return 1.0 - min( 1.0, eclOverlap( aSun, aOcc, sep ) / ( PI * aSun * aSun ) );',
    '}',
    // Direct sunlight, and on the Moon the light in Earth's umbra (linear).
    'vec3 eclColor( float light ) {',
    '    if ( eclOn < 0.5 || eclMoon < 0.5 || light >= 1.0 ) return vec3( light );',
    '    vec3 p = ( vEclWorld - eclCenter ) * eclKmPerUnit;',
    '    vec3 toSun = eclSun - p; vec3 toOcc = eclOcc - p;',
    '    float sep = atan( length( cross( toSun, toOcc ) ), dot( toSun, toOcc ) );',
    '    float x = clamp( sep / ( asin( eclBodyRadius / length( toOcc ) ) - asin( eclSunRadius / length( toSun ) ) ), 0.0, 1.0 );',
    '    vec3 lost = ' + UMBRA_GLSL.reduceRight((sum, k) => '( ' + sum + ' * x + ' + k + ' )') + ';',
    '    return vec3( light ) + ( 1.0 - light ) * pow( vec3( 10.0 ), - 0.4 * lost );',
    '}',
    // The Moon's shading, moonShade() in src/eclipse.mjs.
    'float moonShade( vec3 n, vec3 toSun, vec3 toEye ) {',
    '    float mu0 = dot( n, toSun ); if ( mu0 <= 0.0 ) return 0.0;',
    '    float a = degrees( acos( clamp( dot( toSun, toEye ), -1.0, 1.0 ) ) );',
    '    float l = max( 0.0, ' + MOON_PHASE.reduceRight((sum, k) => '( ' + sum + ' * a + ' + k.toFixed(8) + ' )', '0.0') + ' );',
    '    return 2.0 * l * mu0 / ( mu0 + max( dot( n, toEye ), 0.0 ) ) + ( 1.0 - l ) * mu0;',
    '}'
].join('\n');

const eclipseUniforms = {};

function EclipseUniforms(receiver){
    if (!eclipseUniforms[receiver]){
        eclipseUniforms[receiver] = {
            eclCenter: { value: new THREE.Vector3() },
            eclKmPerUnit: { value: 1 },
            eclSun: { value: new THREE.Vector3() },
            eclSunRadius: { value: 1 },
            eclOcc: { value: new THREE.Vector3() },
            eclOccRadius: { value: 1 },
            eclOn: { value: 0 },
            eclBodyRadius: { value: 1 },
            eclPhase: { value: 1 },
            eclMoon: { value: receiver === 'Moon' ? 1 : 0 }
        };
    }
    return eclipseUniforms[receiver];
}

/** Adds the eclipse factor to a lit material of a receiving body (once). */
function InstallEclipseShader(material, uniforms){
    if (!material || !material.isMeshStandardMaterial || material.userData.eclipse) return;
    material.userData.eclipse = true;
    material.onBeforeCompile = function (shader){
        Object.keys(uniforms).forEach(function (k){ shader.uniforms[k] = uniforms[k]; });
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vEclWorld;')
            .replace('#include <project_vertex>', '#include <project_vertex>\nvEclWorld = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;');
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', '#include <common>\n' + ECLIPSE_GLSL)
            .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nfloat eclLight = eclSunlight(); vec3 eclTint = eclColor( eclLight );\nreflectedLight.directDiffuse *= eclTint;\nreflectedLight.directSpecular *= eclTint;'
                // The Moon: its own law.
                + '\n#if NUM_POINT_LIGHTS > 0\nif ( eclMoon > 0.5 ) {\n    vec3 toSun = pointLights[ 0 ].position - geometry.position; float nearness = pointLights[ 0 ].decay / length( toSun );\n    reflectedLight.directDiffuse = diffuseColor.rgb * pointLights[ 0 ].color * ( nearness * nearness * eclPhase * moonShade( geometry.normal, normalize( toSun ), geometry.viewDir ) ) * eclTint;\n    reflectedLight.directSpecular = vec3( 0.0 );\n}\n#endif');
    };
    material.needsUpdate = true;
}

const _eclCenter = new THREE.Vector3(), _toCamera = new THREE.Vector3(), _toSun = new THREE.Vector3();
let moonPhaseShown = -1;

/** Updates the eclipse inputs of Earth and the Moon for the simulation instant. */
export function UpdateEclipseShadows(jdTdb, scene, camera){
    const bodies = EPH ? eclipseBodies(EPH, jdTdb) : null;
    ECLIPSE_PAIRS.forEach(function (pair){
        const u = EclipseUniforms(pair.receiver);
        const body = scene ? scene.getObjectByName(pair.receiver) : undefined;
        if (!body || !bodies){ u.eclOn.value = 0; return; }
        body.traverse(function (o){
            if (!o.isMesh) return;
            (Array.isArray(o.material) ? o.material : [o.material]).forEach(function (m){ InstallEclipseShader(m, u); });
        });
        const inp = shaderInputs(bodies, pair, toScene);
        body.getWorldPosition(_eclCenter);
        u.eclCenter.value.copy(_eclCenter);
        u.eclKmPerUnit.value = AU_KM / SceneUA;
        if (pair.receiver === 'Moon' && camera){
            const a = _toCamera.copy(camera.position).sub(_eclCenter).angleTo(_toSun.fromArray(inp.sun)) * 180 / Math.PI;
            if (Math.abs(a - moonPhaseShown) > 0.2){ moonPhaseShown = a; u.eclPhase.value = moonPhaseFactor(a, moonShade); }
        }
        u.eclSun.value.set(inp.sun[0], inp.sun[1], inp.sun[2]);
        u.eclSunRadius.value = inp.sunRadius;
        u.eclOcc.value.set(inp.occluder[0], inp.occluder[1], inp.occluder[2]);
        u.eclOccRadius.value = inp.occluderRadius;
        u.eclBodyRadius.value = inp.bodyRadius;
        u.eclOn.value = 1;
    });
}

// ---------------------------------------------------------------------------------------------
// Earth's atmosphere glow (issue #206, src/atmosphere.mjs, docs/lighting.md "Earth's atmosphere").
// The surface and the clouds are seen through the air in front of them (in their own materials), and
// a shell at the top of the air draws the rim beyond the limb. Each mesh works in its own local
// frame, in km: world coordinates in float32 are only good to about 10 km at Earth's distance, more
// than the height of the densest air. The camera and the Sun are passed in that frame from float64.

let airTables = null;
const _airV = new THREE.Vector3(), _airM = new THREE.Matrix4();
const airRound = new THREE.Vector3().fromArray(TO_ROUND), airPole = new THREE.Vector3(0, 1, 0);     // src/earth-shape.mjs
const airSunWorld = new THREE.Vector3(), airMoonWorld = new THREE.Vector3();
let airMoonlight = 0;   // relative to the mean full Moon
let airReady = false;
const airExposure = { value: new THREE.Vector2(1, 1) };

function HalfFloatTexture(values, width, height){
    const half = new Uint16Array(values.length);
    for (let i = 0; i < values.length; i++) half[i] = THREE.DataUtils.toHalfFloat(values[i]);
    const texture = new THREE.DataTexture(half, width, height, THREE.RGBAFormat, THREE.HalfFloatType);
    texture.minFilter = texture.magFilter = THREE.LinearFilter;
    texture.generateMipmaps = false;
    texture.needsUpdate = true;
    return texture;
}

const airCityColor = { value: null };
let cityRegions = null;
let cityRegionRequest = false;
let cityColorDay = -Infinity;

// Precolor the low-resolution index grid on the CPU. Hardware linear filtering blends borders.
function UpdateCityColor(jd, nearby){
    if (nearby && !cityRegionRequest){
        cityRegionRequest = true;
        fetch('./../app/textures/city-regions.bin')
            .then(response => {
                if (!response.ok) throw new Error('City region map unavailable');
                return response.arrayBuffer();
            })
            .then(buffer => {
                cityRegions = decodeCityRegions(buffer);
                cityColorDay = -Infinity;
            })
            .catch(() => {}); // The one-pixel world texture remains usable.
    }
    const day = Math.max(0, Math.min(22 * 365.25, jd - 2451910.5));
    if (Math.abs(cityColorDay - day) < 10 && day !== 0 && day !== 22 * 365.25) return;
    if (cityColorDay === day) return;
    cityColorDay = day;
    const year = 2001 + day / 365.25;
    const colors = cityRegionNames.map(region => cityMapRGB(region, year)
        .map(value => THREE.DataUtils.toHalfFloat(value)));
    const width = cityRegions ? CITY_REGION_WIDTH : 1;
    const height = cityRegions ? CITY_REGION_HEIGHT : 1;
    const current = airCityColor.value;
    if (!current || current.image.width !== width){
        if (current) current.dispose();
        airCityColor.value = HalfFloatTexture(new Float32Array(width * height * 4), width, height);
        airCityColor.value.wrapS = THREE.RepeatWrapping;
    }
    const values = airCityColor.value.image.data;
    for (let i = 0; i < width * height; i++){
        const color = colors[cityRegions ? cityRegions[i] : 0];
        values[i * 4] = color[0];
        values[i * 4 + 1] = color[1];
        values[i * 4 + 2] = color[2];
    }
    airCityColor.value.needsUpdate = true;
}

/** The air's tables for src/sky-light.mjs. */
export function AirLight(){ return AirTables().light; }

function AirTables(){
    if (!airTables){
        const sunlight = buildTransmittanceTable(), multi = buildMultiTable(sunlight);
        airTables = {
            sunlight: HalfFloatTexture(sunlight, TABLE_W, TABLE_H),
            multi: HalfFloatTexture(multi, MULTI_SIZE, MULTI_SIZE),
            values: sunlight,
            light: { sunlight: sunlight, multi: multi },
            front: function (surfaceKm){
                return HalfFloatTexture(buildSurfaceTable(sunlight, multi, surfaceKm), SURFACE_SIZE[0], SURFACE_SIZE[1] * SURFACE_SIZE[2]);
            }
        };
    }
    return airTables;
}

/** Uniforms of one mesh; its camera and Sun are set just before each draw. */
function AirUniforms(mesh, kmPerUnit, surfaceKm, front){
    const u = {
        airTable: { value: AirTables().sunlight },
        airMulti: { value: AirTables().multi },
        airFront: { value: front ? AirTables().front(surfaceKm) : null },
        airCam: { value: new THREE.Vector3() },
        airSun: { value: new THREE.Vector3(1, 0, 0) },
        airSunSeen: { value: new THREE.Vector4(1, 0, 0, 0) },
        airLamps: { value: null },
        airCityColor: airCityColor,
        airglowDiffuse: { value: new THREE.Vector3() },
        airMoon: { value: new THREE.Vector4(1, 0, 0, 0) },
        airExposure: airExposure,
        airKmPerUnit: { value: kmPerUnit },
        airOn: { value: 0 },
        airSurface: { value: surfaceKm }   // radius of the surface seen through the air
    };
    mesh.onBeforeRender = function (renderer, scene, camera){
        _airM.copy(mesh.matrixWorld).invert();
        u.airCam.value.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(_airM).multiply(airRound).multiplyScalar(kmPerUnit);
        _airV.copy(airSunWorld).applyMatrix4(_airM).multiply(airRound);
        u.airSun.value.copy(_airV).normalize();
        _airV.multiplyScalar(kmPerUnit).sub(u.airCam.value);
        const distance = _airV.length();
        u.airSunSeen.value.set(_airV.x / distance, _airV.y / distance, _airV.z / distance, SUN_RADIUS_KM / distance);
        _airV.copy(airMoonWorld).applyMatrix4(_airM).multiply(airRound).normalize();
        u.airMoon.value.set(_airV.x, _airV.y, _airV.z, FULL_MOON_LIGHT * airMoonlight);
        u.airOn.value = airReady && renderer.capabilities.isWebGL2 ? 1 : 0;   // the tables need WebGL 2
    };
    return u;
}

const AIR_VERTEX = '#include <project_vertex>\nvAirLocal = transformed * vec3( ' + TO_ROUND.map(function (x) { return x.toFixed(9); }).join(', ') + ' );';

/**
 * The air beyond the limb: the far side of a shell at the top of the air, hidden by the planet's
 * depth. Two draws: the first dims and reddens what is behind (Sun, Moon, stars), the second adds
 * the scattered light.
 */
function CreateAir(name, radius){
    const kmPerUnit = EARTH_RADIUS_KM / radius;
    const geometry = new THREE.SphereBufferGeometry(radius * AIR_TOP_RADIUS_KM / EARTH_RADIUS_KM, 400, 200);
    geometry.scale(1 / TO_ROUND[0], 1 / TO_ROUND[1], 1 / TO_ROUND[2]);
    const shells = new THREE.Group();
    shells.name = name + " air";
    [
        { src: THREE.ZeroFactor, dst: THREE.SrcColorFactor, color: 'airOverSky( through, normalize( p - airCam ) )' },
        { src: THREE.OneFactor, dst: THREE.OneFactor, color: 'airLightHere( light, through, normalize( p - airCam ) ) + airExposure.y * airCityHaze( nearest + toP * max( 0.0, dot( airCam, toP ) ), through )' }
    ].forEach(function (pass){
        const material = new THREE.ShaderMaterial({
            side: THREE.BackSide, transparent: true, depthWrite: false,
            blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: pass.src, blendDst: pass.dst,
            vertexShader: [
                '#include <common>', '#include <logdepthbuf_pars_vertex>', 'varying vec3 vAirLocal;',
                'void main() {', '#include <begin_vertex>', AIR_VERTEX, '#include <logdepthbuf_vertex>', '}'
            ].join('\n'),
            fragmentShader: [
                '#include <common>', '#include <logdepthbuf_pars_fragment>', AIR_GLSL,
                'void main() {', '#include <logdepthbuf_fragment>',
                'if ( airOn < 0.5 ) discard;',
                'vec3 p = vAirLocal * airKmPerUnit; vec3 light, through, hit;',
                // Behind the planet: the depth test would drop these pixels only after all the work.
                'vec3 toP = normalize( p - airCam ); vec3 nearest = p - dot( p, toP ) * toP;',
                'float low = length( nearest ); float pixel = fwidth( low );',
                'if ( dot( p, toP ) > 0.0 && dot( airCam, toP ) < 0.0 && low < AIR_R ) {',
                '    if ( low < AIR_R - 1.0 - 2.0 * pixel ) discard;',
                // A pixel on the limb: its part beyond the planet sees the air just above the ground.
                '    p += nearest * ( AIR_R / low - 1.0 );', '}',
                'airAlong( p, false, light, through, hit );',
                'gl_FragColor = vec4( ' + pass.color + ', 1.0 );', '#include <encodings_fragment>', '}'
            ].join('\n')
        });
        const shell = new THREE.Mesh(geometry, material);
        material.uniforms = AirUniforms(shell, kmPerUnit, EARTH_RADIUS_KM);
        if (pass.src === THREE.OneFactor) material.uniforms.airLamps.value = CityLights();
        shells.add(shell);
    });
    return shells;
}

/** City lights (issue #209): one gray channel, loaded once. Black until it arrives. */
let cityLights = null;
function CityLights(){
    if (cityLights === null){
        cityLights = new THREE.TextureLoader().load('./../app/textures/earth_night_lights_2024.jpg');
        cityLights.format = THREE.LuminanceFormat;
        cityLights.anisotropy = 4;
    }
    return cityLights;
}

/** The air in front of a lit surface (once), after the eclipse shader is installed. */
function InstallAirShader(mesh, kmPerUnit){
    const material = mesh.material;
    if (!material || !material.isMeshStandardMaterial || !material.userData.eclipse || material.userData.air) return;
    material.userData.air = true;
    const uniforms = AirUniforms(mesh, kmPerUnit, mesh.geometry.parameters.radius * kmPerUnit, true), eclipse = material.onBeforeCompile;
    uniforms.airLamps.value = CityLights();
    const detail = material.roughnessMap ? createCityTiles() : null;
    if (detail) {
        Object.assign(uniforms, detail.uniforms, { groundOn: groundRegion.on, groundEdges: groundRegion.edges });
        const before = mesh.onBeforeRender;
        mesh.onBeforeRender = function (renderer, scene, camera) {
            before.apply(this, arguments);
            if (uniforms.airOn.value > 0) detail.update(renderer, mesh, camera, uniforms.airSun.value, mesh.geometry.parameters.radius);
        };
    }
    uniforms.airglowDiffuse.value.fromArray(airglowReflection(uniforms.airSurface.value));
    material.onBeforeCompile = function (shader){
        eclipse(shader);
        Object.keys(uniforms).forEach(function (k){ shader.uniforms[k] = uniforms[k]; });
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vAirLocal;')
            .replace('#include <project_vertex>', AIR_VERTEX);
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', '#include <common>\n' + AIR_GLSL + (detail ? CITY_TILE_GLSL + GROUND_HOLE_PARS : ''))
            .replace('#include <map_fragment>', (detail ? GROUND_HOLE : '') + '#include <map_fragment>')
            // The roughness map is 0 on water, which alone would be a perfect mirror.
            .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nfloat airSea = 0.0; vec3 airCity = vec3( 0.0 );\n#ifdef USE_ROUGHNESSMAP\nairCity = airLampLight( texture2D( airLamps, vUv ).rgb );\n' + (detail ? 'airCity = cityDetail( vUv, airCity );\n' : '') + 'airCity *= texture2D( airCityColor, vUv ).rgb;\nairSea = 1.0 - texelRoughness.g;\nroughnessFactor = max( roughnessFactor, ' + SEA_ROUGHNESS.toFixed(4) + ' );\n#elif defined( USE_ALPHAMAP )\ndiffuseColor.a = 1.0 - pow( 1.0 - min( diffuseColor.a, 1.0 ), ' + CLOUD_DEPTH.toFixed(2) + ' );\n// Real clouds are some km deep; this flat shell thins out for a camera that comes within 6 km, instead of being cut by the near plane.\ndiffuseColor.a *= smoothstep( 1.5, 6.0, length( airCam ) - airSurface );\nairCity = airGlow( vUv, diffuseColor.a );\n#endif')
            .replace('#include <tonemapping_fragment>', 'if ( airOn > 0.5 && gl_FragColor.a > 0.004 ) gl_FragColor.rgb = airOverSurface( diffuseColor.rgb, reflectedLight.directDiffuse / max( diffuseColor.rgb, vec3( 1e-6 ) ) / airExposure.x, reflectedLight.directSpecular / airExposure.x, eclLight, airSea, airCity );\n#include <tonemapping_fragment>');
    };
    material.needsUpdate = true;
}

const _airCam = new THREE.Vector3(), _airEarth = new THREE.Vector3();

/**
 * The Sun's glare (crown and lens flares) is made in the camera by the light that reaches it, so it has
 * that light's color and goes out when Earth hides the Sun. With less light the crown shrinks: light
 * spread as 1 / angle^2 keeps the same brightness at an angle smaller by the square root. While it is dimmed it is drawn after
 * the air, which would dim it twice.
 */
function UpdateSunGlare(scene, camera, earth, kmPerUnit){
    const crown = scene.getObjectByName("crown");
    if (!crown || !crown.material || !camera) return;
    earth.getWorldPosition(_airEarth);
    camera.getWorldPosition(_airCam).sub(_airEarth).multiplyScalar(kmPerUnit);
    _airV.copy(airSunWorld).sub(_airEarth).multiplyScalar(kmPerUnit);
    const light = EarthSunlight(_airCam.toArray(), _airV.toArray());
    const most = Math.max(light[0], light[1], light[2]);
    crown.material.emissive.setRGB.apply(crown.material.emissive, most > 0 ? toScreen(light.map(function (v){ return v / most; })) : [0, 0, 0]);
    crown.scale.setScalar(Math.min(MOST_GLARE, Math.max(1e-3, Math.sqrt(most * exposureUniform.value))));
    crown.renderOrder = light[2] < 0.999 ? 1 : 0;
}

/** Part of the Sun's light (red, green, blue) at a point near Earth, past it and through its air; km from its center, along the scene's axes. */
export function EarthSunlight(at, sun){
    const pole = airPole.toArray();
    return sunSeenThroughAir(AirTables().values, roundAlong(at, pole), roundAlong(sun, pole));
}

/** Updates the Sun's position for Earth's air, and the Sun's glare. Runs after UpdateEclipseShadows. */
export function UpdateAtmosphere(scene, camera, jd){
    const sun = scene ? scene.getObjectByName("Sun") : undefined;
    const earth = scene ? scene.getObjectByName("Earth") : undefined;
    airReady = !!(sun && earth);
    if (!airReady) return;
    sun.updateWorldMatrix(true, false);
    sun.getWorldPosition(airSunWorld);
    const kmPerUnit = AU_KM / SceneUA;
    InstallAirShader(earth, kmPerUnit);
    const clouds = earth.getObjectByName("Earth atmosphere");
    if (clouds) InstallAirShader(clouds, kmPerUnit);
    airPole.set(0, 1, 0).transformDirection(earth.matrixWorld);
    earth.getWorldPosition(_airEarth);
    camera.getWorldPosition(_airV);
    UpdateCityColor(jd, _airV.distanceTo(_airEarth) * kmPerUnit < 100000);
    airExposure.value.set(exposureUniform.value * Math.pow(SceneUA / _airEarth.distanceTo(airSunWorld), 2), exposureUniform.value);
    UpdateMoonlight(scene, earth, kmPerUnit);
    UpdateSunGlare(scene, camera, earth, kmPerUnit);
}

/** Direction and strength of the Moon's light on Earth (issue #213); none while Earth's shadow covers the Moon. */
let moonEclipseTransmission = 0;
export function MoonEclipseTransmission(){ return moonEclipseTransmission; }
function UpdateMoonlight(scene, earth, kmPerUnit){
    const moon = scene.getObjectByName("Moon");
    airMoonlight = moonEclipseTransmission = 0;
    if (!moon) return;
    moon.updateWorldMatrix(true, false);
    moon.getWorldPosition(airMoonWorld);
    earth.getWorldPosition(_airEarth);
    const toEarth = _airV.copy(_airEarth).sub(airMoonWorld).multiplyScalar(kmPerUnit);
    const toSun = _airCam.copy(airSunWorld).sub(airMoonWorld).multiplyScalar(kmPerUnit);
    const cover = sunCover([0, 0, 0], toSun.toArray(), SUN_RADIUS_KM, toEarth.toArray(), EARTH_SHADOW_RADIUS_KM);
    moonEclipseTransmission = 1 - cover.fraction;
    airMoonlight = moonlight(toSun.angleTo(toEarth) * 180 / Math.PI, toEarth.length()) * moonEclipseTransmission;
}
export function MoonlightNow(){ return airMoonlight; }

// ---------------------------------------------------------------------------------------------
// Saturn's ring shadows and ring brightness (issue #192, src/saturn-shadow.mjs, docs/lighting.md
// "Saturn's ring shadows").
// The ring is darkened by the fraction of the Sun's disk that Saturn hides seen from each ring point
// (the eclipse overlap formula, with Saturn's center as the occluder), and Saturn's direct sunlight
// is dimmed by the drawn ring's opacity where the line to the Sun crosses the ring plane. Both
// shaders work in their mesh's own (local) frame, so that the float32 world coordinates at Saturn's
// distance (about 10^6 scene units) do not move the shadow edges; the Sun's position and the ring
// plane are passed in that frame, in km, from float64 on the CPU.

// Overlap of two circles, circleOverlapArea in src/eclipse.mjs.
const SS_OVERLAP_GLSL = [
    'float ssOverlap( float r1, float r2, float d ) {',
    '    if ( d >= r1 + r2 ) return 0.0;',
    '    float rMin = min( r1, r2 ); float rMax = max( r1, r2 );',
    '    if ( d <= rMax - rMin ) return PI * rMin * rMin;',
    '    float c1 = clamp( ( d * d + r1 * r1 - r2 * r2 ) / ( 2.0 * d * r1 ), -1.0, 1.0 );',
    '    float c2 = clamp( ( d * d + r2 * r2 - r1 * r1 ) / ( 2.0 * d * r2 ), -1.0, 1.0 );',
    '    float k = ( - d + r1 + r2 ) * ( d + r1 - r2 ) * ( d - r1 + r2 ) * ( d + r1 + r2 );',
    '    return r1 * r1 * acos( c1 ) + r2 * r2 * acos( c2 ) - 0.5 * sqrt( max( 0.0, k ) );',
    '}'
].join('\n');

const RING_SHADOW_GLSL = [
    'uniform vec3 ssSun;',
    'uniform float ssKmPerUnit;',
    'uniform float ssSunRadius;',
    'uniform float ssPlanetRadius;',
    'uniform float ssEquator;',
    'uniform float ssStretch;',
    'uniform float ssOn;',
    'varying vec3 vSsLocal;',
    SS_OVERLAP_GLSL,
    'float ssSunlightOnRing() {',
    '    if ( ssOn < 0.5 ) return 1.0;',
    '    vec3 p = vSsLocal * ssKmPerUnit;',
    '    vec3 toSun = ssSun - p; vec3 toOcc = - p;',
    // Stretched along the pole (local y), the flattened Saturn is a sphere of its equatorial radius.
    '    toSun.y *= ssStretch; toOcc.y *= ssStretch;',
    '    float ds = length( toSun ); float dOcc = length( toOcc );',
    '    float aSun = asin( min( 1.0, ssSunRadius / ds ) );',
    '    float aOcc = asin( min( 1.0, ssEquator / dOcc ) );',
    '    float sep = atan( length( cross( toSun, toOcc ) ), dot( toSun, toOcc ) );',
    '    float light = 1.0 - min( 1.0, ssOverlap( aSun, aOcc, sep ) / ( PI * aSun * aSun ) );',
    // Edge smoothing (edgeLight in src/saturn-shadow.mjs): where the penumbra is narrower than a
    // pixel, a smooth step one pixel either side of the edge instead of an aliased line.
    '    float g = sep - aOcc;',
    '    float w = fwidth( g );',
    '    if ( w > aSun ) light = smoothstep( - w, w, g );',
    '    return light;',
    '}',
    // Ring brightness (ringBrightness in src/saturn-shadow.mjs): single scattering, lit or unlit face.
    'uniform vec3 ssCam;',
    'uniform float ssLight;', // sunlight at Saturn times the camera's exposure
    'float ssScatter( float mu, float mu0, float tau, bool same ) {',
    '    if ( same ) return mu0 / ( mu + mu0 ) * ( 1.0 - exp( - tau * ( 1.0 / mu + 1.0 / mu0 ) ) );',
    '    if ( abs( mu - mu0 ) < 1e-4 ) return tau / mu * exp( - tau / mu );',
    '    return mu0 / ( mu - mu0 ) * ( exp( - tau / mu ) - exp( - tau / mu0 ) );',
    '}',
    'float ssRingBrightness( float alpha ) {',
    '    if ( ssOn < 0.5 ) return 1.0;',
    '    vec3 s = normalize( ssSun - vSsLocal * ssKmPerUnit );',
    '    vec3 v = normalize( ssCam - vSsLocal );',
    '    float mu0 = abs( s.y );',
    '    if ( mu0 < 1e-6 ) return 0.0;',
    '    float mu = max( abs( v.y ), 0.01 );',
    '    float tau = max( min( 5.0, - log( 1.0 - clamp( alpha, 0.0, 0.999 ) ) ), 1e-4 );',
    '    float ref = 0.5 * ( 1.0 - exp( - 4.0 * tau ) );',
    '    return min( 1.5, ssScatter( mu, mu0, tau, s.y * v.y > 0.0 ) / ref );',
    '}',
    // Saturnshine (saturnshineBrightness in src/saturn-shadow.mjs): a few terms, no extra pass or texture.
    'uniform float ssAlbedo;',
    'float ssSaturnshine( float alpha ) {',
    '    if ( ssOn < 0.5 ) return 0.0;',
    '    vec3 p = vSsLocal * ssKmPerUnit;',
    '    float d = length( p );',
    '    float ph = acos( clamp( dot( p, ssSun ) / ( d * length( ssSun ) ), -1.0, 1.0 ) );',
    '    float phi = ( sin( ph ) + ( PI - ph ) * cos( ph ) ) / PI;',
    '    float q = ssPlanetRadius / d;',
    '    float flux = ssAlbedo * phi * q * q;',
    '    float muS = 4.0 * asin( min( 1.0, q ) ) / ( 3.0 * PI );',
    '    vec3 v = normalize( ssCam - vSsLocal );',
    '    float mu = max( abs( v.y ), 0.01 );',
    '    float tau = max( min( 5.0, - log( 1.0 - clamp( alpha, 0.0, 0.999 ) ) ), 1e-4 );',
    '    float ref = 0.5 * ( 1.0 - exp( - 4.0 * tau ) );',
    '    return flux * min( 1.5, ssScatter( mu, muS, tau, true ) / ref );',
    '}'
].join('\n');

// Shadows of the moons on Saturn (issue #202, src/moon-shadows.mjs, docs/lighting.md "Shadows of
// Saturn's moons"): moonCover and sunlightPastMoons, in the frame of the rings' shadow on Saturn. The
// moons whose shadow reaches Saturn come first in msMoon (center and radius, km); msCount is their
// number, so the loop ends at once when there are none. No extra pass, texture or draw call.
function MoonShadowGlsl(slots, jupiter){
    return [
        SS_OVERLAP_GLSL,
        'uniform vec4 msMoon[ ' + slots + ' ];',
        'uniform float msCount;',
        'float msSunlightPastMoons() {',
        '    if ( msCount < 0.5 ) return 1.0;',
        '    vec3 p = vSsLocal * ssKmPerUnit;',
        jupiter ? '    p += msStretch * dot( p, msPole ) * msPole;' : '',
        '    vec3 toSun = ssSun - p;',
        '    float ds = length( toSun );',
        '    vec3 dir = toSun / ds;',
        // Width of a screen pixel across the sunlight (the derivatives stay outside the loop's branches).
        '    vec3 q = p - dot( p, dir ) * dir;',
        '    float pixel = max( length( dFdx( q ) ), length( dFdy( q ) ) );',
        jupiter ? '    if ( msOblateness > 0.0 && dot( p + msOblateness * dot( p, msPole ) * msPole, toSun ) <= 0.0 ) return 1.0;' : '',
        '    float covered = 0.0;',
        '    for ( int i = 0; i < ' + slots + '; i ++ ) {',
        '        if ( float( i ) >= msCount ) break;',
        '        vec3 toMoon = msMoon[ i ].xyz - p;',
        '        float along = dot( toMoon, dir );',
        '        if ( along <= 0.0 ) continue;',
        '        float miss = length( cross( toMoon, dir ) );',
        jupiter ? '        if ( msStretch > 0.0 ) return jovianEclipseLight( ssSunRadius / ds, msMoon[ i ].w, miss, along );' : '',
        '        float aSun = max( ssSunRadius / ds, 0.5 * pixel / along );',
        '        if ( miss >= ( msMoon[ i ].w + along * aSun ) * 1.001 ) continue;',
        '        float aMoon = asin( min( 1.0, msMoon[ i ].w / length( toMoon ) ) );',
        '        covered += min( 1.0, ssOverlap( aSun, aMoon, atan( miss, along ) ) / ( PI * aSun * aSun ) );',
        '    }',
        '    return 1.0 - min( 1.0, covered );',
        '}'
    ].join('\n');
}
const MOONS_ON_PLANET_GLSL = MoonShadowGlsl(SATURN_SHADOW_MOONS.length, false);

const RINGS_ON_PLANET_GLSL = [
    'uniform vec3 ssSun;',
    'uniform vec3 ssPole;',
    'uniform float ssKmPerUnit;',
    'uniform float ssSunRadius;',
    'uniform sampler2D ssRingTau;',
    'uniform float ssRingTauStart;',
    'uniform float ssRingTauSpan;',
    'uniform float ssOn;',
    'varying vec3 vSsLocal;',
    'float ssRingTransmission( float r, float mu ) {',
    '    float u = ( r - ssRingTauStart ) / ssRingTauSpan;',
    '    if ( u < 0.0 || u >= 1.0 ) return 1.0;',
    '    float a = texture2D( ssRingTau, vec2( u, 0.5 ) ).r;',
    '    return exp( - min( 5.0, - log( 1.0 - clamp( a, 0.0, 0.999 ) ) ) / mu );',
    '}',
    'float ssSunlightThroughRings() {',
    '    vec3 p = vSsLocal * ssKmPerUnit;',
    '    vec3 dir = normalize( ssSun - p );',
    '    float den = dot( dir, ssPole );',
    '    float mu = max( abs( den ), 1e-6 );',
    '    float t = - dot( p, ssPole ) / ( den < 0.0 ? - mu : mu );',
    '    vec3 c = p + t * dir;',
    '    float r = length( c );',
    '    float pixel = fwidth( r );',
    '    if ( ssOn < 0.5 || abs( den ) < 1e-6 || t <= 0.0 ) return 1.0;',
    '    vec3 s = dir - den * ssPole;',
    '    float cs = dot( c, s ) / max( r * length( s ), 1e-6 );',
    '    float aSun = ssSunRadius / length( ssSun - p );',
    '    float w = max( t * aSun * sqrt( cs * cs / ( mu * mu ) + 1.0 - cs * cs ), 0.5 * pixel );',
    '    return 0.2 * ( ssRingTransmission( r - 0.8 * w, mu ) + ssRingTransmission( r - 0.4 * w, mu ) + ssRingTransmission( r, mu )',
    '        + ssRingTransmission( r + 0.4 * w, mu ) + ssRingTransmission( r + 0.8 * w, mu ) );',
    '}'
].join('\n');

/**
 * The rings' measured normal optical depth (src/saturn-ring-opacity.mjs, Voyager 2 PPS) as a
 * 256x1 texture of opacity 1 - exp(-tau) in bytes, linearly filtered: texel k is the bin centred
 * on RING_TAU_START_KM + (k + 0.5) * RING_TAU_STEP_KM.
 */
function RingOpticalDepthTexture(){
    const bytes = new Uint8Array(RING_TAU.length);
    RING_TAU.forEach(function (tau, k){ bytes[k] = Math.round(255 * (1 - Math.exp(-Math.min(RING_TAU_MAX, tau)))); });
    const texture = new THREE.DataTexture(bytes, RING_TAU.length, 1, THREE.LuminanceFormat, THREE.UnsignedByteType);
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearFilter;
    texture.generateMipmaps = false;
    texture.needsUpdate = true;
    return texture;
}

const ringShadowUniforms = {
    ssSun: { value: new THREE.Vector3() },
    ssKmPerUnit: { value: 1 },
    ssSunRadius: { value: SUN_RADIUS_KM },
    ssPlanetRadius: { value: SATURN_RADIUS_KM },
    ssEquator: { value: SATURN_EQUATOR_KM },
    ssStretch: { value: SATURN_STRETCH },
    ssCam: { value: new THREE.Vector3() },
    ssAlbedo: { value: SATURN_GEOMETRIC_ALBEDO },
    ssLight: { value: 1 },
    ssOn: { value: 0 }
};
const ringsOnPlanetUniforms = {
    ssSun: { value: new THREE.Vector3() },
    ssPole: { value: new THREE.Vector3(0, 1, 0) },
    ssKmPerUnit: { value: 1 },
    ssSunRadius: { value: SUN_RADIUS_KM },
    ssRingTau: { value: null },
    ssRingTauStart: { value: RING_TAU_START_KM },
    ssRingTauSpan: { value: RING_TAU.length * RING_TAU_STEP_KM },
    msMoon: { value: SATURN_SHADOW_MOONS.map(function (){ return new THREE.Vector4(); }) },
    msCount: { value: 0 },
    ssOn: { value: 0 }
};

function SsVertex(vertexShader){
    return vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vSsLocal;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvSsLocal = transformed;');
}

/**
 * The ring material (unlit by three.js): its colour is scaled by the single-scattering brightness of
 * the face seen (ssRingBrightness) times the sunlight Saturn leaves (ssSunlightOnRing), plus the light
 * of Saturn's lit disk (ssSaturnshine).
 */
function InstallRingShadowShader(material){
    material.extensions = { derivatives: true };   // fwidth for the edge smoothing (WebGL1)
    material.onBeforeCompile = function (shader){
        Object.keys(ringShadowUniforms).forEach(function (k){ shader.uniforms[k] = ringShadowUniforms[k]; });
        shader.vertexShader = SsVertex(shader.vertexShader);
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', '#include <common>\n' + RING_SHADOW_GLSL)
            .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb *= ssLight * ( ssRingBrightness( diffuseColor.a ) * ssSunlightOnRing() + ssSaturnshine( diffuseColor.a ) );');
    };
    material.needsUpdate = true;
}

/** The shadows of the rings and the moons on Saturn's lit material (once): only the direct sunlight is scaled. */
function InstallRingsOnPlanetShader(material){
    if (!material || !material.isMeshStandardMaterial || material.userData.ringShadow) return;
    material.userData.ringShadow = true;
    material.extensions = { derivatives: true };   // fwidth for the shadow-edge filter (WebGL1)
    material.onBeforeCompile = function (shader){
        Object.keys(ringsOnPlanetUniforms).forEach(function (k){ shader.uniforms[k] = ringsOnPlanetUniforms[k]; });
        shader.vertexShader = SsVertex(shader.vertexShader);
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', '#include <common>\n' + RINGS_ON_PLANET_GLSL + '\n' + MOONS_ON_PLANET_GLSL)
            .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nfloat ssRingLight = ssSunlightThroughRings() * msSunlightPastMoons();\nreflectedLight.directDiffuse *= ssRingLight;\nreflectedLight.directSpecular *= ssRingLight;');
    };
    material.needsUpdate = true;
}

// Independent uniforms per receiver. A zero count bypasses the fragment geometry entirely.
function JupiterShadowUniforms(){
    return {
        ssSun: { value: new THREE.Vector3() },
        ssKmPerUnit: { value: 1 },
        ssSunRadius: { value: SUN_RADIUS_KM },
        msPole: { value: new THREE.Vector3() },
        msStretch: { value: 0 },
        msOblateness: { value: 0 },
        msMoon: { value: JUPITER_SHADOW_MOONS.map(function (){ return new THREE.Vector4(); }) },
        msCount: { value: 0 }
    };
}

const jupiterShadowUniforms = new Map(['Jupiter'].concat(JUPITER_SHADOW_MOONS).map(function (name){
    return [name, JupiterShadowUniforms()];
}));

// Same large-occluder geometry as jovianEclipseLight in moon-shadows.mjs.
const JOVIAN_ECLIPSE_GLSL = [
    'float jovianEclipseLight( float aSun, float radius, float miss, float along ) {',
    '    if ( along <= 0.0 ) return 1.0;',
    '    float distance = sqrt( miss * miss + along * along );',
    '    float tangent = sqrt( ( distance - radius ) * ( distance + radius ) );',
    '    float delta = asin( clamp( ( miss - radius ) * ( miss + radius ) / ( miss * tangent + along * radius ), -1.0, 1.0 ) );',
    '    if ( delta <= -aSun ) return 0.0;',
    '    if ( delta >= aSun ) return 1.0;',
    '    float aOcc = asin( radius / distance );',
    '    float separation = aOcc + delta;',
    '    float x = clamp( ( delta * ( separation + aOcc ) + aSun * aSun ) / ( 2.0 * separation * aSun ), -1.0, 1.0 );',
    '    float y = sqrt( max( 0.0, 1.0 - x * x ) );',
    '    float q = y * aSun / aOcc;',
    '    float cap = y * y * q * ( 2.0 / 3.0 + q * q / 5.0 );',
    '    return clamp( 1.0 - ( acos( x ) - x * y + cap ) / PI, 0.0, 1.0 );',
    '}'
].join('\n');

const JUPITER_SHADOW_GLSL = [
    'uniform vec3 ssSun;',
    'uniform float ssKmPerUnit;',
    'uniform float ssSunRadius;',
    'uniform vec3 msPole;',
    'uniform float msStretch;',
    'uniform float msOblateness;',
    'varying vec3 vSsLocal;',
    JOVIAN_ECLIPSE_GLSL,
    MoonShadowGlsl(JUPITER_SHADOW_MOONS.length, true)
].join('\n');

function InstallJupiterShadowShader(material, name){
    const uniforms = jupiterShadowUniforms.get(name);
    if (!uniforms || !material.isMeshStandardMaterial) return;
    material.extensions = { derivatives: true };
    material.onBeforeCompile = function (shader){
        Object.assign(shader.uniforms, uniforms);
        shader.vertexShader = SsVertex(shader.vertexShader);
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', '#include <common>\n' + JUPITER_SHADOW_GLSL)
            .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nfloat msLight = msSunlightPastMoons();\nreflectedLight.directDiffuse *= msLight;\nreflectedLight.directSpecular *= msLight;');
    };
}

const _ssSun = new THREE.Vector3(), _ssQ = new THREE.Quaternion(), _ssQb = new THREE.Quaternion();

const _msMoon = new THREE.Vector3();

/** Pack active moon centers in the receiver's local frame, in km. */
function SetTransitUniforms(planet, state, uniforms){
    uniforms.msCount.value = 0;
    if (!state) return;
    const transits = state.moons.filter(function (m){ return m.reaches; });
    if (!transits.length) return;
    planet.getWorldQuaternion(_ssQb).invert();
    transits.forEach(function (m, i){
        _msMoon.fromArray(toScene(m.r)).applyQuaternion(_ssQb);
        uniforms.msMoon.value[i].set(_msMoon.x, _msMoon.y, _msMoon.z, m.radius);
    });
    uniforms.msCount.value = transits.length;
}

export function UpdateSaturnMoonShadows(jdTdb, scene){
    const planet = scene ? scene.getObjectByName("Saturn") : undefined;
    SetTransitUniforms(planet, EPH && planet ? saturnMoonShadows(EPH, jdTdb) : null, ringsOnPlanetUniforms);
}

function UpdateJupiterMoonShadows(jdTdb, scene){
    const state = EPH ? jupiterMoonShadows(EPH, jdTdb) : null;
    jupiterShadowUniforms.forEach(function (u){ u.msCount.value = 0; });
    if (!state) return;
    const planet = scene.getObjectByName('Jupiter');
    const u = jupiterShadowUniforms.get('Jupiter');
    if (planet) SetTransitUniforms(planet, state, u);
    if (u.msCount.value){
        u.ssSun.value.fromArray(toScene(state.sun)).applyQuaternion(_ssQb);
        u.msPole.value.fromArray(toScene(state.pole)).applyQuaternion(_ssQb);
        u.ssKmPerUnit.value = AU_KM / SceneUA;
        u.msOblateness.value = JUPITER_STRETCH * JUPITER_STRETCH - 1;
    }
    const stretch = function (v, pole){
        return v.addScaledVector(pole, (JUPITER_STRETCH - 1) * v.dot(pole));
    };
    state.moons.forEach(function (m){
        if (!m.eclipsed) return;
        const moon = scene.getObjectByName(m.name);
        if (!moon) return;
        const u = jupiterShadowUniforms.get(m.name);
        moon.getWorldQuaternion(_ssQb).invert();
        const pole = u.msPole.value.fromArray(toScene(state.pole)).applyQuaternion(_ssQb);
        _msMoon.fromArray(toScene(m.r)).applyQuaternion(_ssQb);
        u.ssSun.value.fromArray(toScene(state.sun)).applyQuaternion(_ssQb).sub(_msMoon);
        stretch(u.ssSun.value, pole);
        stretch(_msMoon.negate(), pole);
        u.msMoon.value[0].set(_msMoon.x, _msMoon.y, _msMoon.z, JUPITER_SHADOW_AXES.equator);
        u.ssKmPerUnit.value = AU_KM / SceneUA;
        u.msStretch.value = JUPITER_STRETCH - 1;
        u.msCount.value = 1;
    });
}

/**
 * Updates the inputs of Saturn's ring shadows from the scene: the Sun's center in the ring's and in
 * Saturn's local frames (km) and the ring plane's normal in Saturn's frame. The scene positions are
 * the model's at the simulation instant (UpdateBodyPositions, UpdateBodyOrientations run first).
 */
export function UpdateSaturnRingShadows(scene, camera){
    const sun = scene ? scene.getObjectByName("Sun") : undefined;
    const ring = scene ? scene.getObjectByName("Saturn ring") : undefined;
    const planet = scene ? scene.getObjectByName("Saturn") : undefined;
    if (!sun || !ring || !planet){
        ringShadowUniforms.ssOn.value = 0; ringsOnPlanetUniforms.ssOn.value = 0; return;
    }
    const kmPerUnit = AU_KM / SceneUA;
    sun.updateWorldMatrix(true, false);
    ring.updateWorldMatrix(true, false);
    planet.updateWorldMatrix(true, false);
    sun.getWorldPosition(_ssSun);
    ring.worldToLocal(ringShadowUniforms.ssSun.value.copy(_ssSun)).multiplyScalar(kmPerUnit);
    ringShadowUniforms.ssKmPerUnit.value = kmPerUnit;
    // Camera in the ring's frame (scene units), for which face is seen and at what angle.
    if (camera) ring.worldToLocal(camera.getWorldPosition(ringShadowUniforms.ssCam.value));
    ringShadowUniforms.ssLight.value = exposureUniform.value * Math.pow(SceneUA / ring.getWorldPosition(_msMoon).length(), 2);
    ringShadowUniforms.ssOn.value = camera ? 1 : 0;

    InstallRingsOnPlanetShader(planet.material);
    planet.worldToLocal(ringsOnPlanetUniforms.ssSun.value.copy(_ssSun)).multiplyScalar(kmPerUnit);
    // Ring normal (the ring mesh's local +y) in Saturn's local frame, from the rotations only.
    ring.getWorldQuaternion(_ssQ);
    planet.getWorldQuaternion(_ssQb);
    ringsOnPlanetUniforms.ssPole.value.set(0, 1, 0).applyQuaternion(_ssQ).applyQuaternion(_ssQb.invert()).normalize();
    ringsOnPlanetUniforms.ssKmPerUnit.value = kmPerUnit;
    if (!ringsOnPlanetUniforms.ssRingTau.value) ringsOnPlanetUniforms.ssRingTau.value = RingOpticalDepthTexture();
    ringsOnPlanetUniforms.ssOn.value = 1;
}

const _rotation = new THREE.Matrix4();

/** Set an object's rotation from a 3x3 matrix given as rows. */
function SetRotationRows(object, R){
    _rotation.set(R[0][0], R[0][1], R[0][2], 0,
                  R[1][0], R[1][1], R[1][2], 0,
                  R[2][0], R[2][1], R[2][2], 0,
                  0, 0, 0, 1);
    object.quaternion.setFromRotationMatrix(_rotation);
}

/**
 * Turn the Sun and every body with an IAU rotation model to its orientation at jdTdb (issue #116):
 * the pole and prime meridian of data/orientation/iau-rotation.json, evaluated in TDB. The Earth turns by its sidereal time.
 */
export function UpdateBodyOrientations(jdTdb, scene){
    if (ORIENT == null) return;
    const obliquity = (EPH && EPH.poles) ? EPH.poles.ecliptic.obliquityArcsec : undefined;
    const sun = scene.getObjectByName("Sun");
    if (sun != undefined && ORIENT.bodies.Sun) SetRotationRows(sun, meshRotation(ORIENT.bodies.Sun, ORIENT.systems, jdTdb, obliquity));
    for (const item of dynamicBodies){
        const model = ORIENT.bodies[item.name];
        if (!model) continue;
        const frame = item.bodyFrame;
        for (const child of frame.children){
            if (child.TableTilt){ child.rotation.set(0, 0, 0); child.TableTilt = false; }
        }
        SetRotationRows(frame, item.name === "Earth" && EPH ? earthMeshRotation(jdTdb, unixMsToJd(tdbJdToUtcMs(EPH.timeScale, jdTdb)), obliquity)
            : meshRotation(model, ORIENT.systems, jdTdb, obliquity));
    }
}

export function SolarSystemUpdate(scene, camera, sim){
    var summary = (sim && sim.jdTdb !== undefined) ? UpdateBodyPositions(sim.jdTdb, scene) : null;
    if (sim && sim.jdTdb !== undefined){
        UpdateEclipseShadows(sim.jdTdb, scene, camera);
        UpdateAtmosphere(scene, camera, sim.jdTdb);
        const aurora = scene.getObjectByName("Earth aurora");
        if (aurora) aurora.userData.setTime(sim.ms);
        UpdateBodyOrientations(sim.jdTdb, scene);
        const jupiter = scene.getObjectByName("Jupiter");
        if (jupiter && jupiter.material.map) jupiter.material.map.offset.x = jupiterMapOffset(sim.jdTdb);
        UpdateSaturnRingShadows(scene, camera);
        UpdateSaturnMoonShadows(sim.jdTdb, scene);
        UpdateJupiterMoonShadows(sim.jdTdb, scene);
    }
    scene.getObjectByName("crown").lookAt(new THREE.Vector3(camera.position.x, camera.position.y, camera.position.z));

    return summary;
}

function load_papa_parse()
{
 /*!
	Papa Parse
	v4.1.2
c	https://github.com/mholt/PapaParse
*/
!function(e){"use strict";function t(t,r){if(r=r||{},r.worker&&S.WORKERS_SUPPORTED){var n=f();return n.userStep=r.step,n.userChunk=r.chunk,n.userComplete=r.complete,n.userError=r.error,r.step=m(r.step),r.chunk=m(r.chunk),r.complete=m(r.complete),r.error=m(r.error),delete r.worker,void n.postMessage({input:t,config:r,workerId:n.id})}var o=null;return"string"==typeof t?o=r.download?new i(r):new a(r):(e.File&&t instanceof File||t instanceof Object)&&(o=new s(r)),o.stream(t)}function r(e,t){function r(){"object"==typeof t&&("string"==typeof t.delimiter&&1==t.delimiter.length&&-1==S.BAD_DELIMITERS.indexOf(t.delimiter)&&(u=t.delimiter),("boolean"==typeof t.quotes||t.quotes instanceof Array)&&(o=t.quotes),"string"==typeof t.newline&&(h=t.newline))}function n(e){if("object"!=typeof e)return[];var t=[];for(var r in e)t.push(r);return t}function i(e,t){var r="";"string"==typeof e&&(e=JSON.parse(e)),"string"==typeof t&&(t=JSON.parse(t));var n=e instanceof Array&&e.length>0,i=!(t[0]instanceof Array);if(n){for(var a=0;a<e.length;a++)a>0&&(r+=u),r+=s(e[a],a);t.length>0&&(r+=h)}for(var o=0;o<t.length;o++){for(var f=n?e.length:t[o].length,c=0;f>c;c++){c>0&&(r+=u);var d=n&&i?e[c]:c;r+=s(t[o][d],c)}o<t.length-1&&(r+=h)}return r}function s(e,t){if("undefined"==typeof e||null===e)return"";e=e.toString().replace(/"/g,'""');var r="boolean"==typeof o&&o||o instanceof Array&&o[t]||a(e,S.BAD_DELIMITERS)||e.indexOf(u)>-1||" "==e.charAt(0)||" "==e.charAt(e.length-1);return r?'"'+e+'"':e}function a(e,t){for(var r=0;r<t.length;r++)if(e.indexOf(t[r])>-1)return!0;return!1}var o=!1,u=",",h="\r\n";if(r(),"string"==typeof e&&(e=JSON.parse(e)),e instanceof Array){if(!e.length||e[0]instanceof Array)return i(null,e);if("object"==typeof e[0])return i(n(e[0]),e)}else if("object"==typeof e)return"string"==typeof e.data&&(e.data=JSON.parse(e.data)),e.data instanceof Array&&(e.fields||(e.fields=e.data[0]instanceof Array?e.fields:n(e.data[0])),e.data[0]instanceof Array||"object"==typeof e.data[0]||(e.data=[e.data])),i(e.fields||[],e.data||[]);throw"exception: Unable to serialize unrecognized input"}function n(t){function r(e){var t=_(e);t.chunkSize=parseInt(t.chunkSize),e.step||e.chunk||(t.chunkSize=null),this._handle=new o(t),this._handle.streamer=this,this._config=t}this._handle=null,this._paused=!1,this._finished=!1,this._input=null,this._baseIndex=0,this._partialLine="",this._rowCount=0,this._start=0,this._nextChunk=null,this.isFirstChunk=!0,this._completeResults={data:[],errors:[],meta:{}},r.call(this,t),this.parseChunk=function(t){if(this.isFirstChunk&&m(this._config.beforeFirstChunk)){var r=this._config.beforeFirstChunk(t);void 0!==r&&(t=r)}this.isFirstChunk=!1;var n=this._partialLine+t;this._partialLine="";var i=this._handle.parse(n,this._baseIndex,!this._finished);if(!this._handle.paused()&&!this._handle.aborted()){var s=i.meta.cursor;this._finished||(this._partialLine=n.substring(s-this._baseIndex),this._baseIndex=s),i&&i.data&&(this._rowCount+=i.data.length);var a=this._finished||this._config.preview&&this._rowCount>=this._config.preview;if(y)e.postMessage({results:i,workerId:S.WORKER_ID,finished:a});else if(m(this._config.chunk)){if(this._config.chunk(i,this._handle),this._paused)return;i=void 0,this._completeResults=void 0}return this._config.step||this._config.chunk||(this._completeResults.data=this._completeResults.data.concat(i.data),this._completeResults.errors=this._completeResults.errors.concat(i.errors),this._completeResults.meta=i.meta),!a||!m(this._config.complete)||i&&i.meta.aborted||this._config.complete(this._completeResults),a||i&&i.meta.paused||this._nextChunk(),i}},this._sendError=function(t){m(this._config.error)?this._config.error(t):y&&this._config.error&&e.postMessage({workerId:S.WORKER_ID,error:t,finished:!1})}}function i(e){function t(e){var t=e.getResponseHeader("Content-Range");return parseInt(t.substr(t.lastIndexOf("/")+1))}e=e||{},e.chunkSize||(e.chunkSize=S.RemoteChunkSize),n.call(this,e);var r;this._nextChunk=k?function(){this._readChunk(),this._chunkLoaded()}:function(){this._readChunk()},this.stream=function(e){this._input=e,this._nextChunk()},this._readChunk=function(){if(this._finished)return void this._chunkLoaded();if(r=new XMLHttpRequest,k||(r.onload=g(this._chunkLoaded,this),r.onerror=g(this._chunkError,this)),r.open("GET",this._input,!k),this._config.chunkSize){var e=this._start+this._config.chunkSize-1;r.setRequestHeader("Range","bytes="+this._start+"-"+e),r.setRequestHeader("If-None-Match","webkit-no-cache")}try{r.send()}catch(t){this._chunkError(t.message)}k&&0==r.status?this._chunkError():this._start+=this._config.chunkSize},this._chunkLoaded=function(){if(4==r.readyState){if(r.status<200||r.status>=400)return void this._chunkError();this._finished=!this._config.chunkSize||this._start>t(r),this.parseChunk(r.responseText)}},this._chunkError=function(e){var t=r.statusText||e;this._sendError(t)}}function s(e){e=e||{},e.chunkSize||(e.chunkSize=S.LocalChunkSize),n.call(this,e);var t,r,i="undefined"!=typeof FileReader;this.stream=function(e){this._input=e,r=e.slice||e.webkitSlice||e.mozSlice,i?(t=new FileReader,t.onload=g(this._chunkLoaded,this),t.onerror=g(this._chunkError,this)):t=new FileReaderSync,this._nextChunk()},this._nextChunk=function(){this._finished||this._config.preview&&!(this._rowCount<this._config.preview)||this._readChunk()},this._readChunk=function(){var e=this._input;if(this._config.chunkSize){var n=Math.min(this._start+this._config.chunkSize,this._input.size);e=r.call(e,this._start,n)}var s=t.readAsText(e,this._config.encoding);i||this._chunkLoaded({target:{result:s}})},this._chunkLoaded=function(e){this._start+=this._config.chunkSize,this._finished=!this._config.chunkSize||this._start>=this._input.size,this.parseChunk(e.target.result)},this._chunkError=function(){this._sendError(t.error)}}function a(e){e=e||{},n.call(this,e);var t,r;this.stream=function(e){return t=e,r=e,this._nextChunk()},this._nextChunk=function(){if(!this._finished){var e=this._config.chunkSize,t=e?r.substr(0,e):r;return r=e?r.substr(e):"",this._finished=!r,this.parseChunk(t)}}}function o(e){function t(){if(b&&d&&(h("Delimiter","UndetectableDelimiter","Unable to auto-detect delimiting character; defaulted to '"+S.DefaultDelimiter+"'"),d=!1),e.skipEmptyLines)for(var t=0;t<b.data.length;t++)1==b.data[t].length&&""==b.data[t][0]&&b.data.splice(t--,1);return r()&&n(),i()}function r(){return e.header&&0==y.length}function n(){if(b){for(var e=0;r()&&e<b.data.length;e++)for(var t=0;t<b.data[e].length;t++)y.push(b.data[e][t]);b.data.splice(0,1)}}function i(){if(!b||!e.header&&!e.dynamicTyping)return b;for(var t=0;t<b.data.length;t++){for(var r={},n=0;n<b.data[t].length;n++){if(e.dynamicTyping){var i=b.data[t][n];b.data[t][n]="true"==i||"TRUE"==i?!0:"false"==i||"FALSE"==i?!1:o(i)}e.header&&(n>=y.length?(r.__parsed_extra||(r.__parsed_extra=[]),r.__parsed_extra.push(b.data[t][n])):r[y[n]]=b.data[t][n])}e.header&&(b.data[t]=r,n>y.length?h("FieldMismatch","TooManyFields","Too many fields: expected "+y.length+" fields but parsed "+n,t):n<y.length&&h("FieldMismatch","TooFewFields","Too few fields: expected "+y.length+" fields but parsed "+n,t))}return e.header&&b.meta&&(b.meta.fields=y),b}function s(t){for(var r,n,i,s=[",","	","|",";",S.RECORD_SEP,S.UNIT_SEP],a=0;a<s.length;a++){var o=s[a],h=0,f=0;i=void 0;for(var c=new u({delimiter:o,preview:10}).parse(t),d=0;d<c.data.length;d++){var l=c.data[d].length;f+=l,"undefined"!=typeof i?l>1&&(h+=Math.abs(l-i),i=l):i=l}c.data.length>0&&(f/=c.data.length),("undefined"==typeof n||n>h)&&f>1.99&&(n=h,r=o)}return e.delimiter=r,{successful:!!r,bestDelimiter:r}}function a(e){e=e.substr(0,1048576);var t=e.split("\r");if(1==t.length)return"\n";for(var r=0,n=0;n<t.length;n++)"\n"==t[n][0]&&r++;return r>=t.length/2?"\r\n":"\r"}function o(e){var t=l.test(e);return t?parseFloat(e):e}function h(e,t,r,n){b.errors.push({type:e,code:t,message:r,row:n})}var f,c,d,l=/^\s*-?(\d*\.?\d+|\d+\.?\d*)(e[-+]?\d+)?\s*$/i,p=this,g=0,v=!1,k=!1,y=[],b={data:[],errors:[],meta:{}};if(m(e.step)){var R=e.step;e.step=function(n){if(b=n,r())t();else{if(t(),0==b.data.length)return;g+=n.data.length,e.preview&&g>e.preview?c.abort():R(b,p)}}}this.parse=function(r,n,i){if(e.newline||(e.newline=a(r)),d=!1,!e.delimiter){var o=s(r);o.successful?e.delimiter=o.bestDelimiter:(d=!0,e.delimiter=S.DefaultDelimiter),b.meta.delimiter=e.delimiter}var h=_(e);return e.preview&&e.header&&h.preview++,f=r,c=new u(h),b=c.parse(f,n,i),t(),v?{meta:{paused:!0}}:b||{meta:{paused:!1}}},this.paused=function(){return v},this.pause=function(){v=!0,c.abort(),f=f.substr(c.getCharIndex())},this.resume=function(){v=!1,p.streamer.parseChunk(f)},this.aborted=function(){return k},this.abort=function(){k=!0,c.abort(),b.meta.aborted=!0,m(e.complete)&&e.complete(b),f=""}}function u(e){e=e||{};var t=e.delimiter,r=e.newline,n=e.comments,i=e.step,s=e.preview,a=e.fastMode;if(("string"!=typeof t||S.BAD_DELIMITERS.indexOf(t)>-1)&&(t=","),n===t)throw"Comment character same as delimiter";n===!0?n="#":("string"!=typeof n||S.BAD_DELIMITERS.indexOf(n)>-1)&&(n=!1),"\n"!=r&&"\r"!=r&&"\r\n"!=r&&(r="\n");var o=0,u=!1;this.parse=function(e,h,f){function c(e){b.push(e),S=o}function d(t){return f?p():("undefined"==typeof t&&(t=e.substr(o)),w.push(t),o=g,c(w),y&&_(),p())}function l(t){o=t,c(w),w=[],O=e.indexOf(r,o)}function p(e){return{data:b,errors:R,meta:{delimiter:t,linebreak:r,aborted:u,truncated:!!e,cursor:S+(h||0)}}}function _(){i(p()),b=[],R=[]}if("string"!=typeof e)throw"Input must be a string";var g=e.length,m=t.length,v=r.length,k=n.length,y="function"==typeof i;o=0;var b=[],R=[],w=[],S=0;if(!e)return p();if(a||a!==!1&&-1===e.indexOf('"')){for(var C=e.split(r),E=0;E<C.length;E++){var w=C[E];if(o+=w.length,E!==C.length-1)o+=r.length;else if(f)return p();if(!n||w.substr(0,k)!=n){if(y){if(b=[],c(w.split(t)),_(),u)return p()}else c(w.split(t));if(s&&E>=s)return b=b.slice(0,s),p(!0)}}return p()}for(var x=e.indexOf(t,o),O=e.indexOf(r,o);;)if('"'!=e[o])if(n&&0===w.length&&e.substr(o,k)===n){if(-1==O)return p();o=O+v,O=e.indexOf(r,o),x=e.indexOf(t,o)}else if(-1!==x&&(O>x||-1===O))w.push(e.substring(o,x)),o=x+m,x=e.indexOf(t,o);else{if(-1===O)break;if(w.push(e.substring(o,O)),l(O+v),y&&(_(),u))return p();if(s&&b.length>=s)return p(!0)}else{var I=o;for(o++;;){var I=e.indexOf('"',I+1);if(-1===I)return f||R.push({type:"Quotes",code:"MissingQuotes",message:"Quoted field unterminated",row:b.length,index:o}),d();if(I===g-1){var D=e.substring(o,I).replace(/""/g,'"');return d(D)}if('"'!=e[I+1]){if(e[I+1]==t){w.push(e.substring(o,I).replace(/""/g,'"')),o=I+1+m,x=e.indexOf(t,o),O=e.indexOf(r,o);break}if(e.substr(I+1,v)===r){if(w.push(e.substring(o,I).replace(/""/g,'"')),l(I+1+v),x=e.indexOf(t,o),y&&(_(),u))return p();if(s&&b.length>=s)return p(!0);break}}else I++}}return d()},this.abort=function(){u=!0},this.getCharIndex=function(){return o}}function h(){var e=document.getElementsByTagName("script");return e.length?e[e.length-1].src:""}function f(){if(!S.WORKERS_SUPPORTED)return!1;if(!b&&null===S.SCRIPT_PATH)throw new Error("Script path cannot be determined automatically when Papa Parse is loaded asynchronously. You need to set Papa.SCRIPT_PATH manually.");var t=S.SCRIPT_PATH||v;t+=(-1!==t.indexOf("?")?"&":"?")+"papaworker";var r=new e.Worker(t);return r.onmessage=c,r.id=w++,R[r.id]=r,r}function c(e){var t=e.data,r=R[t.workerId],n=!1;if(t.error)r.userError(t.error,t.file);else if(t.results&&t.results.data){var i=function(){n=!0,d(t.workerId,{data:[],errors:[],meta:{aborted:!0}})},s={abort:i,pause:l,resume:l};if(m(r.userStep)){for(var a=0;a<t.results.data.length&&(r.userStep({data:[t.results.data[a]],errors:t.results.errors,meta:t.results.meta},s),!n);a++);delete t.results}else m(r.userChunk)&&(r.userChunk(t.results,s,t.file),delete t.results)}t.finished&&!n&&d(t.workerId,t.results)}function d(e,t){var r=R[e];m(r.userComplete)&&r.userComplete(t),r.terminate(),delete R[e]}function l(){throw"Not implemented."}function p(t){var r=t.data;if("undefined"==typeof S.WORKER_ID&&r&&(S.WORKER_ID=r.workerId),"string"==typeof r.input)e.postMessage({workerId:S.WORKER_ID,results:S.parse(r.input,r.config),finished:!0});else if(e.File&&r.input instanceof File||r.input instanceof Object){var n=S.parse(r.input,r.config);n&&e.postMessage({workerId:S.WORKER_ID,results:n,finished:!0})}}function _(e){if("object"!=typeof e)return e;var t=e instanceof Array?[]:{};for(var r in e)t[r]=_(e[r]);return t}function g(e,t){return function(){e.apply(t,arguments)}}function m(e){return"function"==typeof e}var v,k=!e.document&&!!e.postMessage,y=k&&/(\?|&)papaworker(=|&|$)/.test(e.location.search),b=!1,R={},w=0,S={};if(S.parse=t,S.unparse=r,S.RECORD_SEP=String.fromCharCode(30),S.UNIT_SEP=String.fromCharCode(31),S.BYTE_ORDER_MARK="﻿",S.BAD_DELIMITERS=["\r","\n",'"',S.BYTE_ORDER_MARK],S.WORKERS_SUPPORTED=!k&&!!e.Worker,S.SCRIPT_PATH=null,S.LocalChunkSize=10485760,S.RemoteChunkSize=5242880,S.DefaultDelimiter=",",S.Parser=u,S.ParserHandle=o,S.NetworkStreamer=i,S.FileStreamer=s,S.StringStreamer=a,"undefined"!=typeof module&&module.exports?module.exports=S:m(e.define)&&e.define.amd?define(function(){return S}):e.Papa=S,e.jQuery){var C=e.jQuery;C.fn.parse=function(t){function r(){if(0==a.length)return void(m(t.complete)&&t.complete());var e=a[0];if(m(t.before)){var r=t.before(e.file,e.inputElem);if("object"==typeof r){if("abort"==r.action)return void n("AbortError",e.file,e.inputElem,r.reason);if("skip"==r.action)return void i();"object"==typeof r.config&&(e.instanceConfig=C.extend(e.instanceConfig,r.config))}else if("skip"==r)return void i()}var s=e.instanceConfig.complete;e.instanceConfig.complete=function(t){m(s)&&s(t,e.file,e.inputElem),i()},S.parse(e.file,e.instanceConfig)}function n(e,r,n,i){m(t.error)&&t.error({name:e},r,n,i)}function i(){a.splice(0,1),r()}var s=t.config||{},a=[];return this.each(function(){var t="INPUT"==C(this).prop("tagName").toUpperCase()&&"file"==C(this).attr("type").toLowerCase()&&e.FileReader;if(!t||!this.files||0==this.files.length)return!0;for(var r=0;r<this.files.length;r++)a.push({file:this.files[r],inputElem:this,instanceConfig:C.extend({},s)})}),r(),this}}y?e.onmessage=p:S.WORKERS_SUPPORTED&&(v=h(),document.body?document.addEventListener("DOMContentLoaded",function(){b=!0},!0):b=!0),i.prototype=Object.create(n.prototype),i.prototype.constructor=i,s.prototype=Object.create(n.prototype),s.prototype.constructor=s,a.prototype=Object.create(a.prototype),a.prototype.constructor=a}("undefined"!=typeof window?window:this);
}
