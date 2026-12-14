// Gallery page Bennu Asteroid (issue #114): NASA's shape model of 101955 Bennu shown at the size
// JPL Horizons gives for it, with a 100 m scale bar and a table of sourced facts.
// Sources and the reason for the scaling are in src/bennu-facts.mjs.
import * as THREE from 'three';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader';
import CameraControls from 'camera-controls';
import { mountGalleryInfo } from './gallery-info.mjs';
import { BENNU, SCALE_BAR_M, meshStats, scaleToRadius, bennuFacts } from './bennu-facts.mjs';

// The NASA 3D Resources file "Asteroid 101955 Bennu.stl" (binary STL, coordinates in km).
const SHAPE_URL = '../../app/models/stl/Bennu/Asteroid_101955_Bennu.stl';

const clock = new THREE.Clock();
let camera, scene, renderer, cameraControls;
let lang = 'en';
let modelSizeKm = null;
let barLabel = null;
const barEnd = new THREE.Vector3();

class App
{
    init() {
        const container = document.createElement( 'div' );
        document.body.appendChild( container );

        // Scene units are kilometers, the units of the shape file.
        camera = new THREE.PerspectiveCamera( 35, window.innerWidth / window.innerHeight, 0.01, 20 );
        camera.position.set( 1.6, 0.6, 1.6 );

        scene = new THREE.Scene();
        scene.background = new THREE.Color( 0x16161a );

        renderer = new THREE.WebGLRenderer( { antialias: true } );
        renderer.setPixelRatio( window.devicePixelRatio );
        renderer.setSize( window.innerWidth, window.innerHeight );
        renderer.outputEncoding = THREE.sRGBEncoding;
        renderer.shadowMap.enabled = true;
        container.appendChild( renderer.domElement );

        CameraControls.install( { THREE: THREE } );
        cameraControls = new CameraControls( camera, renderer.domElement );
        cameraControls.minDistance = 0.4;
        cameraControls.maxDistance = 6;
        cameraControls.setTarget( 0, 0, 0, false );

        scene.add( new THREE.HemisphereLight( 0x777777, 0x222233, 0.6 ) );
        addShadowedLight( 1, 1, 1, 0xffffff, 1.2 );

        barLabel = document.createElement( 'div' );
        barLabel.setAttribute( 'style', 'position:absolute;color:#fff;font:12px sans-serif;text-shadow:0 0 3px #000;pointer-events:none;transform:translate(-50%,-150%)' );
        barLabel.textContent = SCALE_BAR_M + ' m';
        document.body.appendChild( barLabel );

        mountGalleryInfo( 'bennu', function ( next ) { lang = next; renderFacts(); } );

        new STLLoader().load( SHAPE_URL, function ( geometry ) {
            const stats = meshStats( geometry.attributes.position.array );
            const scale = scaleToRadius( stats, BENNU.radiusKm );
            modelSizeKm = stats.size.map( function ( s ) { return s * scale; } );

            geometry.computeVertexNormals();
            const asteroid = new THREE.Mesh( geometry, new THREE.MeshStandardMaterial( { color: 0x5a5753, roughness: 1, metalness: 0 } ) );
            // Center the model at the origin, then scale it to the Horizons radius.
            asteroid.scale.setScalar( scale );
            asteroid.position.set(
                - scale * ( stats.min[0] + stats.max[0] ) / 2,
                - scale * ( stats.min[1] + stats.max[1] ) / 2,
                - scale * ( stats.min[2] + stats.max[2] ) / 2 );
            asteroid.castShadow = true;
            asteroid.receiveShadow = true;
            scene.add( asteroid );

            addGroundAndBar( - scale * ( stats.max[1] - stats.min[1] ) / 2 );
            renderFacts();
        }, undefined, function () {
            renderFacts( true );
        } );

        renderFacts();
        window.addEventListener( 'resize', onWindowResize, false );
        animate();
    }
}

function addGroundAndBar( groundY ) {
    const ground = new THREE.Mesh( new THREE.PlaneBufferGeometry( 4, 4 ), new THREE.MeshStandardMaterial( { color: 0x333333, roughness: 1 } ) );
    ground.rotation.x = - Math.PI / 2;
    ground.position.y = groundY - 0.002;
    ground.receiveShadow = true;
    scene.add( ground );

    // The scale bar: SCALE_BAR_M meters long, on the ground in front of the asteroid.
    const length = SCALE_BAR_M / 1000;
    const bar = new THREE.Mesh( new THREE.BoxBufferGeometry( length, 0.004, 0.008 ), new THREE.MeshBasicMaterial( { color: 0xffffff } ) );
    const z = BENNU.radiusKm * 1.5;
    bar.position.set( 0, groundY + 0.002, z );
    scene.add( bar );
    [ - length / 2, length / 2 ].forEach( function ( x ) {
        const tick = new THREE.Mesh( new THREE.BoxBufferGeometry( 0.003, 0.02, 0.003 ), bar.material );
        tick.position.set( x, groundY + 0.01, z );
        scene.add( tick );
    } );
    barEnd.set( 0, groundY + 0.004, z );
}

function renderFacts( failed ) {
    let panel = document.getElementById( 'bennu_facts' );
    if ( ! panel ) {
        panel = document.createElement( 'div' );
        panel.id = 'bennu_facts';
        panel.setAttribute( 'style', 'position:absolute;left:10px;bottom:10px;max-width:340px;background:rgba(0,0,0,.55);color:#eee;font:13px/1.4 sans-serif;padding:8px 12px;border-radius:6px' );
        document.body.appendChild( panel );
    }
    const facts = bennuFacts( lang, modelSizeKm );
    const rows = facts.rows.map( function ( r ) {
        return '<tr><td>' + r[0] + '</td><td style="text-align:right;padding-left:12px">' + r[1] + '</td></tr>';
    } ).join( '' );
    const note = failed
        ? ( lang === 'es' ? 'No se pudo cargar el modelo de forma.' : 'The shape model could not be loaded.' )
        : '';
    panel.innerHTML = '<strong>' + facts.title + '</strong><table>' + rows + '</table>' + ( note ? '<p>' + note + '</p>' : '' );
}

function addShadowedLight( x, y, z, color, intensity ) {
    const light = new THREE.DirectionalLight( color, intensity );
    light.position.set( x, y, z );
    light.castShadow = true;
    const d = 0.6;
    light.shadow.camera.left = - d;
    light.shadow.camera.right = d;
    light.shadow.camera.top = d;
    light.shadow.camera.bottom = - d;
    light.shadow.camera.near = 0.5;
    light.shadow.camera.far = 4;
    light.shadow.mapSize.set( 2048, 2048 );
    light.shadow.bias = - 0.0005;
    scene.add( light );
}

function onWindowResize() {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize( window.innerWidth, window.innerHeight );
}

function placeBarLabel() {
    if ( ! modelSizeKm ) { barLabel.style.display = 'none'; return; }
    const p = barEnd.clone().project( camera );
    barLabel.style.display = p.z < 1 ? 'block' : 'none';
    barLabel.style.left = ( ( p.x + 1 ) / 2 * window.innerWidth ) + 'px';
    barLabel.style.top = ( ( 1 - p.y ) / 2 * window.innerHeight ) + 'px';
}

function animate() {
    requestAnimationFrame( animate );
    cameraControls.update( clock.getDelta() );
    placeBarLabel();
    renderer.render( scene, camera );
}

export { App }
