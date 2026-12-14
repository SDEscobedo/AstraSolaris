// Information panel of the Gallery pages (issue #110, PROJECT.md "Gallery" and "Languages").
//
// Each public Gallery item declares here, in English and Spanish, what it teaches, how to use it,
// its sources and its simplifications, and where its code is. mountGalleryInfo() replaces the
// page's #info block with the panel and an EN / ES switch. The website's Gallery cards show the
// same title and summary (sites.mjs GALLERY and apps/website/src/i18n/es.json), and
// scripts/verify-i18n.mjs checks that they match.
// Browser-safe: no optional chaining or nullish coalescing, no DOM access at import time.

import { detectLanguage, saveLanguage, withLanguage, normalizeLanguage } from '../../../packages/shared/src/i18n.mjs';

export const CODE_BASE = 'https://github.com/SDEscobedo/AstraSolaris/blob/develop/';

const GLOSSARY = 'https://ssd.jpl.nasa.gov/glossary/';

/** Panel labels. */
export const PANEL_TEXT = {
  en: {
    about: 'About this page',
    teaches: 'What it shows',
    howTo: 'How to use it',
    sources: 'Sources',
    simplifications: 'Simplifications',
    code: 'Source code',
    site: 'AstraSolaris',
    language: 'Language',
  },
  es: {
    about: 'Sobre esta página',
    teaches: 'Qué muestra',
    howTo: 'Cómo usarla',
    sources: 'Fuentes',
    simplifications: 'Simplificaciones',
    code: 'Código fuente',
    site: 'AstraSolaris',
    language: 'Idioma',
  },
};

/**
 * file -> { code: [repository paths], sources: [{ url, en, es }], en: {...}, es: {...} }
 * Each language has title, summary (the Gallery card text), teaches, howTo and
 * simplifications (a list).
 */
export const GALLERY_INFO = {
  orbital_elements: {
    code: ['apps/solarsystem/src/orbital_elements.js', 'apps/solarsystem/src/orbit-geometry.mjs', 'apps/solarsystem/src/orbital-elements-text.mjs', 'apps/solarsystem/app/gallery/orbital_elements.html'],
    sources: [
      { url: GLOSSARY + 'semimajor_axis.html', en: 'JPL Solar System Dynamics glossary: semi-major axis', es: 'Glosario de JPL Solar System Dynamics: semieje mayor' },
      { url: GLOSSARY + 'eccentricity.html', en: 'JPL glossary: eccentricity', es: 'Glosario de JPL: excentricidad' },
      { url: GLOSSARY + 'inclination.html', en: 'JPL glossary: inclination', es: 'Glosario de JPL: inclinación' },
      { url: GLOSSARY + 'node.html', en: 'JPL glossary: longitude of the ascending node', es: 'Glosario de JPL: longitud del nodo ascendente' },
      { url: GLOSSARY + 'asc_node.html', en: 'JPL glossary: ascending node', es: 'Glosario de JPL: nodo ascendente' },
      { url: GLOSSARY + 'line_of_nodes.html', en: 'JPL glossary: line of nodes', es: 'Glosario de JPL: línea de nodos' },
      { url: GLOSSARY + 'arg_peri.html', en: 'JPL glossary: argument of perihelion', es: 'Glosario de JPL: argumento del perihelio' },
      { url: GLOSSARY + 'true_anomaly.html', en: 'JPL glossary: true anomaly', es: 'Glosario de JPL: anomalía verdadera' },
      { url: GLOSSARY + 'ma.html', en: 'JPL glossary: mean anomaly', es: 'Glosario de JPL: anomalía media' },
    ],
    en: {
      title: 'Orbital Elements',
      summary: 'Keplerian elements define an elliptical orbit. Change each element and watch the orbit respond in real time.',
      teaches: 'How the six classical orbital elements are defined: the semi-major axis and eccentricity give the size and shape of the ellipse, the inclination, the longitude of the ascending node and the argument of periapsis give its orientation, and the true anomaly gives the body’s place on it.',
      howTo: 'Move a slider, or click an element, to see what it measures: its angle or length is highlighted in its color and its definition appears below the sliders. Tick the box to let the body move, faster near periapsis as Kepler’s second law says. Drag to turn the view and scroll to zoom.',
      simplifications: ['The orbit is an ideal two-body ellipse around a focus, with no perturbations.', 'Distances are in arbitrary units; the page shows definitions, not a real orbit.', 'The definitions use a general reference plane and direction; for planets these are the ecliptic and the vernal equinox, and periapsis is called perihelion.'],
    },
    es: {
      title: 'Elementos orbitales',
      summary: 'Los elementos keplerianos definen una órbita elíptica. Cambia cada elemento y mira cómo responde la órbita en tiempo real.',
      teaches: 'Cómo se definen los seis elementos orbitales clásicos: el semieje mayor y la excentricidad dan el tamaño y la forma de la elipse; la inclinación, la longitud del nodo ascendente y el argumento del periapsis dan su orientación; y la anomalía verdadera da la posición del cuerpo en ella.',
      howTo: 'Mueve un deslizador, o haz clic en un elemento, para ver qué mide: su ángulo o su longitud se resalta con su color y su definición aparece bajo los deslizadores. Marca la casilla para que el cuerpo se mueva, más rápido cerca del periapsis, como dice la segunda ley de Kepler. Arrastra para girar la vista y usa la rueda para acercarte.',
      simplifications: ['La órbita es una elipse ideal de dos cuerpos alrededor de un foco, sin perturbaciones.', 'Las distancias están en unidades arbitrarias; la página muestra definiciones, no una órbita real.', 'Las definiciones usan un plano y una dirección de referencia generales; para los planetas son la eclíptica y el equinoccio vernal, y el periapsis se llama perihelio.'],
    },
  },
  planet_size_comp: {
    code: ['apps/solarsystem/src/planet_size_comp.js', 'apps/solarsystem/src/planet-sizes.mjs', 'apps/solarsystem/src/body-radii.mjs', 'apps/solarsystem/app/gallery/planet_size_comp.html'],
    sources: [
      { url: 'https://ssd.jpl.nasa.gov/horizons/', en: 'NASA JPL Horizons: volumetric mean radius in each body’s physical data (retrieved 2026-12-12 and 2026-12-14)', es: 'NASA JPL Horizons: radio medio volumétrico en los datos físicos de cada cuerpo (obtenidos el 2026-12-12 y el 2026-12-14)' },
    ],
    en: {
      title: 'Planet Sizes',
      summary: 'The planets side by side, so you can compare their real sizes.',
      teaches: 'How the sizes of the planets and the Moon compare with each other and with Earth: Jupiter’s radius is about 11 times Earth’s, and the Moon’s about a quarter of it.',
      howTo: 'The view turns slowly around the row of bodies. The table lists each body’s mean radius.',
      simplifications: ['Each body is a sphere with its volumetric mean radius; the flattening of the giant planets is not shown.', 'All spheres share one scale, but the gaps between them are equal and not to scale.', 'Saturn’s ring is drawn for recognition and its size is not to scale.', 'The surface maps are illustrations.'],
    },
    es: {
      title: 'Tamaños de los planetas',
      summary: 'Los planetas uno al lado del otro, para comparar sus tamaños reales.',
      teaches: 'Cómo se comparan los tamaños de los planetas y de la Luna entre sí y con la Tierra: el radio de Júpiter es unas 11 veces el de la Tierra, y el de la Luna, cerca de una cuarta parte.',
      howTo: 'La vista gira despacio alrededor de la fila de cuerpos. La tabla da el radio medio de cada cuerpo.',
      simplifications: ['Cada cuerpo es una esfera con su radio medio volumétrico; no se muestra el achatamiento de los planetas gigantes.', 'Todas las esferas comparten una escala, pero las separaciones entre ellas son iguales y no están a escala.', 'El anillo de Saturno se dibuja para reconocerlo y su tamaño no está a escala.', 'Los mapas de superficie son ilustraciones.'],
    },
  },
  sky: {
    code: ['apps/solarsystem/src/sky.js', 'apps/solarsystem/app/gallery/sky.html'],
    sources: [
      { url: GLOSSARY + 'ecliptic_plane.html', en: 'JPL glossary: ecliptic plane', es: 'Glosario de JPL: plano de la eclíptica' },
      { url: GLOSSARY + 'verneq.html', en: 'JPL glossary: vernal equinox', es: 'Glosario de JPL: equinoccio vernal' },
    ],
    en: {
      title: 'Celestial Sphere',
      summary: 'A prototype celestial map for finding stars in the sky.',
      teaches: 'The celestial sphere: the sky drawn on a sphere around the observer, with reference circles to locate directions.',
      howTo: 'Drag to look around and scroll to zoom.',
      simplifications: ['This is a prototype: the stars are random points, not a star catalog.'],
    },
    es: {
      title: 'Esfera celeste',
      summary: 'Un prototipo de mapa celeste para encontrar estrellas en el cielo.',
      teaches: 'La esfera celeste: el cielo dibujado sobre una esfera alrededor del observador, con círculos de referencia para ubicar direcciones.',
      howTo: 'Arrastra para mirar alrededor y usa la rueda para acercarte.',
      simplifications: ['Es un prototipo: las estrellas son puntos al azar, no un catálogo estelar.'],
    },
  },
  bennu: {
    code: ['apps/solarsystem/src/bennu.js', 'apps/solarsystem/src/bennu-facts.mjs', 'apps/solarsystem/app/gallery/bennu.html'],
    sources: [
      { url: 'https://github.com/nasa/NASA-3D-Resources/tree/11ebb4ee043715aefbba6aeec8a61746fad67fa7/3D%20Printing/Asteroid%20101955%20Bennu', en: 'NASA 3D Resources: Asteroid 101955 Bennu shape model', es: 'NASA 3D Resources: modelo de forma del asteroide 101955 Bennu' },
      { url: 'https://ssd.jpl.nasa.gov/api/horizons.api?format=text&COMMAND=%27101955%3B%27&OBJ_DATA=%27YES%27&MAKE_EPHEM=%27NO%27', en: 'JPL Horizons: physical parameters of 101955 Bennu', es: 'JPL Horizons: parámetros físicos de 101955 Bennu' },
    ],
    en: {
      title: 'Bennu Asteroid',
      summary: 'A 3D model of the near-Earth asteroid Bennu, also suited to 3D printing.',
      teaches: 'The shape and size of the near-Earth asteroid Bennu, a small rubble-pile body visited by NASA’s OSIRIS-REx spacecraft: about half a kilometer across, next to a 100 m scale bar.',
      howTo: 'Drag to look around the asteroid and scroll to zoom. The table lists Bennu’s radius, rotation period and albedo from JPL Horizons.',
      simplifications: [
        'The model shows the shape only, in a uniform gray, with no surface map.',
        'The shape file is about 6% larger than the radius Horizons lists, so the page scales it to that radius.',
        'The asteroid does not rotate, and its spin axis is not marked.',
      ],
    },
    es: {
      title: 'Asteroide Bennu',
      summary: 'Un modelo 3D del asteroide cercano a la Tierra Bennu, apto también para impresión 3D.',
      teaches: 'La forma y el tamaño del asteroide cercano a la Tierra Bennu, un cuerpo pequeño de escombros visitado por la nave OSIRIS-REx de la NASA: mide cerca de medio kilómetro, junto a una barra de escala de 100 m.',
      howTo: 'Arrastra para mirar alrededor del asteroide y usa la rueda para acercarte. La tabla da el radio, el periodo de rotación y el albedo de Bennu según JPL Horizons.',
      simplifications: [
        'El modelo muestra solo la forma, en un gris uniforme, sin mapa de superficie.',
        'El archivo de forma es cerca de un 6 % más grande que el radio que da Horizons, así que la página lo escala a ese radio.',
        'El asteroide no gira y su eje de rotación no está marcado.',
      ],
    },
  },
};

const STYLE = '#info.gallery-info{max-width:640px;left:50%;transform:translateX(-50%);text-align:left;background:rgba(0,0,0,.55);border-radius:6px;padding:8px 12px;font-size:13px;line-height:1.4;-moz-user-select:text;-webkit-user-select:text;user-select:text;pointer-events:auto}'
  + '#info.gallery-info h1{font-size:16px;margin:0 0 4px;display:flex;justify-content:space-between;align-items:center;gap:8px}'
  + '#info.gallery-info p{margin:4px 0}#info.gallery-info h2{font-size:13px;margin:8px 0 2px}'
  + '#info.gallery-info ul{margin:2px 0;padding-left:18px}#info.gallery-info summary{cursor:pointer}'
  + '#info.gallery-info .lang-switch button{font:inherit;font-size:12px;padding:1px 6px;margin-left:2px;cursor:pointer;background:transparent;color:inherit;border:1px solid rgba(255,255,255,.5);border-radius:3px}'
  + '#info.gallery-info .lang-switch button[aria-pressed="true"]{background:rgba(255,255,255,.25)}';

function escapeHtml(text) {
  return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Panel HTML for a page in a language. */
export function panelHtml(file, lang) {
  const info = GALLERY_INFO[file];
  if (!info) throw new Error('No Gallery information for ' + file);
  const l = lang === 'es' ? 'es' : 'en';
  const text = info[l], labels = PANEL_TEXT[l];
  const button = function (code) {
    return '<button type="button" data-lang="' + code + '" lang="' + code + '" aria-pressed="' + (code === l) + '">' + code.toUpperCase() + '</button>';
  };
  const sources = info.sources.map(function (s) {
    return '<li><a href="' + escapeHtml(s.url) + '" target="_blank" rel="noopener">' + escapeHtml(s[l]) + '</a></li>';
  }).join('');
  const simplifications = text.simplifications.map(function (s) { return '<li>' + escapeHtml(s) + '</li>'; }).join('');
  const code = info.code.map(function (path) {
    return '<li><a href="' + escapeHtml(CODE_BASE + path) + '" target="_blank" rel="noopener">' + escapeHtml(path) + '</a></li>';
  }).join('');
  return '<h1><span>' + escapeHtml(text.title) + '</span>'
    + '<span class="lang-switch" role="group" aria-label="' + labels.language + '" translate="no">' + button('en') + button('es') + '</span></h1>'
    + '<p>' + escapeHtml(text.summary) + '</p>'
    + '<details><summary>' + labels.about + '</summary>'
    + '<h2>' + labels.teaches + '</h2><p>' + escapeHtml(text.teaches) + '</p>'
    + '<h2>' + labels.howTo + '</h2><p>' + escapeHtml(text.howTo) + '</p>'
    + '<h2>' + labels.sources + '</h2><ul>' + sources + '</ul>'
    + '<h2>' + labels.simplifications + '</h2><ul>' + simplifications + '</ul>'
    + '<h2>' + labels.code + '</h2><ul>' + code + '</ul>'
    + '</details>'
    + '<p><a href="/" target="_blank" rel="noopener">' + labels.site + '</a></p>';
}

/**
 * Replaces the page's #info block with the panel in the reader's language and wires the switch.
 * onChange(lang) is called after each switch, for pages with text of their own.
 */
export function mountGalleryInfo(file, onChange, win) {
  const w = win || window;
  const doc = w.document;
  const root = doc.getElementById('info');
  if (!root) return null;
  if (!doc.getElementById('gallery-info-style')) {
    const style = doc.createElement('style');
    style.id = 'gallery-info-style';
    style.textContent = STYLE;
    doc.head.appendChild(style);
  }
  root.className = 'gallery-info';
  let open = false;
  const render = function (lang, save) {
    const details = root.querySelector('details');
    if (details) open = details.open;
    root.innerHTML = panelHtml(file, lang);
    root.querySelector('details').open = open;
    doc.documentElement.lang = lang;
    doc.title = 'AstraSolaris - ' + GALLERY_INFO[file][lang].title;
    Array.prototype.forEach.call(root.querySelectorAll('[data-lang]'), function (b) {
      b.addEventListener('click', function () { render(b.getAttribute('data-lang'), true); });
    });
    if (save) {
      saveLanguage(lang, w);
      try { w.history.replaceState(w.history.state, '', withLanguage(w.location.href, lang)); } catch (e) { /* file:// */ }
    }
    if (onChange) onChange(lang);
  };
  const lang = normalizeLanguage(detectLanguage(w)) || 'en';
  render(lang, false);
  return { language: function () { return doc.documentElement.lang; }, setLanguage: function (l) { render(normalizeLanguage(l) || 'en', true); } };
}
