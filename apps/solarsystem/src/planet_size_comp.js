import * as THREE from 'three';
import { mountGalleryInfo } from './gallery-info.mjs';
import { planetSizeLayout, formatKm } from './planet-sizes.mjs';
import { bodyName } from './model-i18n.mjs';
			

let container;

let camera, cameraTarget, scene, renderer;

class App{

    init() {

        container = document.createElement( 'div' );
        document.body.appendChild( container );
    
        camera = new THREE.PerspectiveCamera(35, window.innerWidth / window.innerHeight, 0.1, 10 );
        camera.position.set( 2.5, 0, 2.5 );
    
        cameraTarget = new THREE.Vector3( 0, -0.4, 0.5 * 0.5);
    
        scene = new THREE.Scene();
        scene.background = new THREE.Color( 0x16161a );
        scene.fog = new THREE.Fog( 0x72645b, 1, 20);
    
        // Ground
    
        const plane = new THREE.Mesh(
            new THREE.PlaneBufferGeometry( 40, 40 ),
            new THREE.MeshPhongMaterial( { color: 0x999999, specular: 0x101010 } )
        );
        plane.rotation.x = - Math.PI / 2;
        plane.position.y = - 0.5;
        scene.add( plane );
    
        plane.receiveShadow = true;
    
    
    
        //Planets
        const layout = CreatePlanets();
        mountGalleryInfo('planet_size_comp', function (lang) { RenderLegend(layout, lang); });
        
        
    
        // Lights
    
        scene.add( new THREE.HemisphereLight( 0x443333, 0x111122 ) );
    
        addShadowedLight( 1, 1, 1, 0xffffff, 0.7 );
        addShadowedLight( 0.5, 1, - 1, 0xffaa00, 0.6 );
    
        // renderer
    
        renderer = new THREE.WebGLRenderer( { antialias: true } );
        renderer.setPixelRatio( window.devicePixelRatio );
        renderer.setSize( window.innerWidth, window.innerHeight );
        renderer.outputEncoding = THREE.sRGBEncoding;
    
        renderer.shadowMap.enabled = true;
    
    
        container.appendChild( renderer.domElement );
    
    
        window.addEventListener( 'resize', onWindowResize, false );
    
        animate();
    }
}


function addShadowedLight( x, y, z, color, intensity ) {

    const directionalLight = new THREE.DirectionalLight( color, intensity );
    directionalLight.position.set( x, y, z );
    scene.add( directionalLight );

    directionalLight.castShadow = true;

    const d = 1;
    directionalLight.shadow.camera.left = - d;
    directionalLight.shadow.camera.right = d;
    directionalLight.shadow.camera.top = d;
    directionalLight.shadow.camera.bottom = - d;

    directionalLight.shadow.camera.near = 1;
    directionalLight.shadow.camera.far = 4;

    directionalLight.shadow.bias = - 0.002;

}

function onWindowResize() {

    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();

    renderer.setSize( window.innerWidth, window.innerHeight );

}

function animate() {

    requestAnimationFrame( animate );

    render();
}

function render() {

    const timer = Date.now() * 0.0003;

    camera.position.x = Math.cos( timer / 5 ) * 1.35;
    camera.position.z = Math.sin( timer / 5 ) * 1.35;

    camera.lookAt( cameraTarget );

    renderer.render( scene, camera );

}

// Every sphere has the body's mean radius on one scale (src/planet-sizes.mjs, issue #111).
const UNITS_PER_EARTH_RADIUS = 0.01;
const GAP = 0.05;
const GROUND_Y = -0.5;
// Saturn's ring is drawn for recognition: outer radius 2.326 Saturn radii, not from a cited source.
const RING_OUTER_SATURN_RADII = 2.326;

function CreatePlanets(){
    const load = function (file) { return new THREE.TextureLoader().load('../../app/textures/' + file); };
    const materials = {
        Mercury: new THREE.MeshStandardMaterial({ map: load('8k_mercury.jpg') }),
        Venus: new THREE.MeshStandardMaterial({ map: load('4k_venus_atmosphere.jpg') }),
        Earth: new THREE.MeshStandardMaterial({ map: load('earth_blue_NASA_2.jpg'), normalMap: load('earth_normal_2048.jpg'),
            normalScale: new THREE.Vector2(0.05, 0), roughnessMap: load('earth_specular_2048_g.jpg'), roughness: 0.5 }),
        Moon: new THREE.MeshStandardMaterial({ map: load('moon.jpg'), normalMap: load('moon_normal.jpg'), normalScale: new THREE.Vector2(0.05, 0.05) }),
        Mars: new THREE.MeshStandardMaterial({ map: load('mars.jpg') }),
        Jupiter: new THREE.MeshStandardMaterial({ map: load('jupiter.jpg') }),
        Saturn: new THREE.MeshStandardMaterial({ map: load('8k_saturn.jpg') }),
        Uranus: new THREE.MeshStandardMaterial({ map: load('2k_uranus.jpg') }),
        Neptune: new THREE.MeshStandardMaterial({ map: load('2k_neptune.jpg') }),
    };
    const layout = planetSizeLayout(UNITS_PER_EARTH_RADIUS, GAP);
    const last = layout[layout.length - 1];
    const shift = cameraTarget.z - (last.z + last.radius - layout[0].radius) / 2;
    layout.forEach(function (body) {
        const segments = Math.max(32, Math.round(body.radius * 2000));
        const mesh = new THREE.Mesh(new THREE.SphereBufferGeometry(body.radius, Math.min(segments, 256), Math.min(segments, 256)), materials[body.name]);
        mesh.name = body.name;
        mesh.position.set(0, GROUND_Y + body.radius, body.z + shift);
        mesh.castShadow = true;
        scene.add(mesh);
        if (body.name === 'Earth'){
            const clouds = new THREE.Mesh(new THREE.SphereBufferGeometry(body.radius * 1.001, 100, 100),
                new THREE.MeshStandardMaterial({ color: 0xFFFFFF, alphaMap: load('8k_earth_clouds.jpg'), opacity: 1, transparent: true }));
            clouds.position.copy(mesh.position);
            scene.add(clouds);
        }
        if (body.name === 'Saturn'){
            const ringTexture = load('saturn_rings_black2.png');
            ringTexture.anisotropy = 16;
            const outer = RING_OUTER_SATURN_RADII * body.radius;
            const ring = new THREE.Mesh(new THREE.CylinderBufferGeometry(outer, outer, 0.001, 95),
                new THREE.MeshBasicMaterial({ map: ringTexture, transparent: true }));
            ring.position.copy(mesh.position);
            ring.castShadow = true;
            scene.add(ring);
        }
    });
    return layout;
}

const LEGEND_TEXT = {
    en: { heading: 'Mean radius', scale: 'One scale for every sphere: Earth’s radius is {earth} km. The gaps between the bodies are not to scale.' },
    es: { heading: 'Radio medio', scale: 'Una sola escala para todas las esferas: el radio de la Tierra es {earth} km. Las separaciones entre los cuerpos no están a escala.' },
};

/** Names and mean radii in the reader's language, with the scale note. */
function RenderLegend(layout, lang){
    let legend = document.getElementById('size_legend');
    if (!legend){
        legend = document.createElement('div');
        legend.id = 'size_legend';
        legend.setAttribute('style', 'position:absolute;left:10px;bottom:10px;max-width:320px;background:rgba(0,0,0,.55);color:#eee;font:13px/1.4 sans-serif;padding:8px 12px;border-radius:6px');
        document.body.appendChild(legend);
    }
    const text = LEGEND_TEXT[lang === 'es' ? 'es' : 'en'];
    const rows = layout.map(function (b) {
        return '<tr><td>' + bodyName(b.name, lang) + '</td><td style="text-align:right;padding-left:12px">' + formatKm(b.km, lang) + ' km</td></tr>';
    }).join('');
    const earth = layout.filter(function (b) { return b.name === 'Earth'; })[0];
    legend.innerHTML = '<table><thead><tr><th></th><th style="text-align:right;padding-left:12px">' + text.heading + '</th></tr></thead><tbody>' + rows + '</tbody></table>'
        + '<p style="margin:6px 0 0">' + text.scale.replace('{earth}', formatKm(earth.km, lang)) + '</p>';
}

export { App }
