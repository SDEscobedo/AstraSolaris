// Celestial Sphere (issue #113): the sky seen from a chosen place on Earth at a chosen date and
// time, with the stars of the Yale Bright Star Catalogue (data/sky/bsc5.json, fetched by
// scripts/fetch-sky.mjs). Positions come from src/sky-coordinates.mjs; docs/sky.md explains the
// method, its sources and its accuracy.
// Browser-bundled: no optional chaining or nullish coalescing, no globals at import time.

import * as THREE from 'three';
import { mountGalleryInfo } from './gallery-info.mjs';
import { createTimeScale } from './ephemeris.mjs';
import { parseUtc } from './utc.mjs';
import { localAxes, altAz, raDecToVector, starDirection, yearsSinceJ2000, localSiderealTime } from './sky-coordinates.mjs';
import { SKY_TEXT, PRESETS, designation, spectralTint, formatHours } from './sky-text.mjs';

const DATA = '../../data/';
const R = 1000;                       // radius of the drawn sphere (scene units)
const MIN_MS = Date.UTC(1900, 0, 1);
const MAX_MS = Date.UTC(2100, 11, 31, 23, 59);
const LABEL_LIMIT = 1.6;              // stars at least this bright get a name label
const DEG = Math.PI / 180;

let lang = 'en';
let camera, scene, renderer, starPoints, starGeometry, ground, altAzLines, eqLines;
let catalogue = null, rotation = null, timeScale = null;
let axes = null;
let yaw = 180, pitch = 35;             // looking direction: azimuth and altitude, degrees
const state = { lat: PRESETS[0].lat, lon: PRESETS[0].lon, ms: Date.now(), limit: 5.5, altAz: true, eq: false, labels: true, ground: true, preset: PRESETS[0].id };
const ui = { statusText: '' };
let labelEls = [], cardinalEls = [], selected = -1;
let starScene = null;                 // Float32Array of scene positions, 3 per star

function T(key) { return SKY_TEXT[lang][key]; }

class App {
  init() {
    readUrl();
    yaw = state.lat >= 0 ? 180 : 0;

    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x05070d);
    camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 1, R * 3);
    camera.position.set(0, 0, 0);

    renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(window.devicePixelRatio);
    renderer.setSize(window.innerWidth, window.innerHeight);
    document.body.appendChild(renderer.domElement);
    renderer.domElement.style.touchAction = 'none';

    addGround();
    buildOverlay();
    mountGalleryInfo('sky', function (l) { lang = l; renderControls(); });
    bindLook(renderer.domElement);
    window.addEventListener('resize', onWindowResize, false);

    setStatus(T('loading'));
    Promise.all([
      getJson(DATA + 'sky/bsc5.json'),
      getJson(DATA + 'orientation/iau-rotation.json'),
      getJson(DATA + 'horizons/time-scale.json'),
    ]).then(function (r) {
      catalogue = r[0];
      rotation = r[1];
      timeScale = createTimeScale(r[2]);
      buildStars();
      update();
      setStatus('');
    }).catch(function () { setStatus(T('loadError')); });

    animate();
  }
}

function getJson(url) {
  return fetch(url, { credentials: 'same-origin' }).then(function (res) {
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.json();
  });
}

// ---------------------------------------------------------------------------------------------
// Place and time in the address, so that a view can be shared: ?lat=..&lon=..&date=YYYY-MM-DDTHH:MM

function readUrl() {
  const p = new URLSearchParams(window.location.search);
  const lat = Number(p.get('lat')), lon = Number(p.get('lon'));
  if (p.get('lat') !== null && p.get('lon') !== null && validPlace(lat, lon)) {
    state.lat = lat; state.lon = lon; state.preset = presetId(lat, lon);
  }
  const d = p.get('date');
  if (d) {
    const ms = parseUtc(d);
    if (!isNaN(ms) && ms >= MIN_MS && ms <= MAX_MS) state.ms = ms;
  }
}

function writeUrl() {
  try {
    const url = new URL(window.location.href);
    url.searchParams.set('lat', String(round(state.lat, 4)));
    url.searchParams.set('lon', String(round(state.lon, 4)));
    url.searchParams.set('date', isoMinutes(state.ms));
    window.history.replaceState(window.history.state, '', url.toString());
  } catch (e) { /* file:// */ }
}

function validPlace(lat, lon) {
  return isFinite(lat) && isFinite(lon) && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180;
}

function presetId(lat, lon) {
  for (let i = 0; i < PRESETS.length; i++) {
    if (Math.abs(PRESETS[i].lat - lat) < 1e-4 && Math.abs(PRESETS[i].lon - lon) < 1e-4) return PRESETS[i].id;
  }
  return 'custom';
}

function round(x, d) { const f = Math.pow(10, d); return Math.round(x * f) / f; }

function isoMinutes(ms) {
  return new Date(ms).toISOString().slice(0, 16);
}

// ---------------------------------------------------------------------------------------------
// Scene. Axes: +x east, +y up (zenith), -z north, so azimuth 0 (north) is straight ahead of an
// unturned three.js camera.

function toScene(v) {
  return [
    v[0] * axes.east[0] + v[1] * axes.east[1] + v[2] * axes.east[2],
    v[0] * axes.up[0] + v[1] * axes.up[1] + v[2] * axes.up[2],
    -(v[0] * axes.north[0] + v[1] * axes.north[1] + v[2] * axes.north[2]),
  ];
}

function sceneOfAltAz(azDeg, altDeg, r) {
  const a = azDeg * DEG, h = altDeg * DEG;
  return new THREE.Vector3(Math.cos(h) * Math.sin(a) * r, Math.sin(h) * r, -Math.cos(h) * Math.cos(a) * r);
}

function addGround() {
  const geo = new THREE.SphereGeometry(R * 0.97, 96, 24, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2);
  ground = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0x141a14, side: THREE.BackSide }));
  scene.add(ground);
  // Altitude circles every 15 degrees and azimuth lines every 30 degrees, fixed to the observer.
  const pts = [];
  for (let alt = 15; alt < 90; alt += 15) {
    for (let az = 0; az < 360; az += 2) pts.push(sceneOfAltAz(az, alt, R * 0.99), sceneOfAltAz(az + 2, alt, R * 0.99));
  }
  for (let az = 0; az < 360; az += 30) {
    for (let alt = 0; alt < 80; alt += 2) pts.push(sceneOfAltAz(az, alt, R * 0.99), sceneOfAltAz(az, alt + 2, R * 0.99));
  }
  altAzLines = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts),
    new THREE.LineBasicMaterial({ color: 0x3a5a7a, transparent: true, opacity: 0.55 }));
  scene.add(altAzLines);
  const hz = [];
  for (let az = 0; az < 360; az += 1) hz.push(sceneOfAltAz(az, 0, R * 0.985), sceneOfAltAz(az + 1, 0, R * 0.985));
  scene.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(hz),
    new THREE.LineBasicMaterial({ color: 0x8fb08f })));
  eqLines = new THREE.LineSegments(new THREE.BufferGeometry(),
    new THREE.LineBasicMaterial({ color: 0x9a5a2a, transparent: true, opacity: 0.6 }));
  scene.add(eqLines);
}

const STAR_VERTEX = [
  'attribute float size;',
  'attribute float alpha;',
  'uniform float uScale;',
  'varying vec3 vColor;',
  'varying float vAlpha;',
  'void main() {',
  '  vColor = color;',
  '  vAlpha = alpha;',
  '  gl_PointSize = size * uScale;',
  '  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);',
  '}',
].join('\n');

const STAR_FRAGMENT = [
  'varying vec3 vColor;',
  'varying float vAlpha;',
  'void main() {',
  '  vec2 p = gl_PointCoord - vec2(0.5);',
  '  float d = length(p) * 2.0;',
  '  if (d > 1.0) discard;',
  '  float a = vAlpha * (1.0 - smoothstep(0.35, 1.0, d));',
  '  gl_FragColor = vec4(vColor, a);',
  '}',
].join('\n');

function buildStars() {
  const n = catalogue.stars.length;
  starGeometry = new THREE.BufferGeometry();
  starGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  const color = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const c = spectralTint(catalogue.stars[i][6]);
    color[3 * i] = c[0]; color[3 * i + 1] = c[1]; color[3 * i + 2] = c[2];
  }
  starGeometry.setAttribute('color', new THREE.BufferAttribute(color, 3));
  starGeometry.setAttribute('size', new THREE.BufferAttribute(new Float32Array(n), 1));
  starGeometry.setAttribute('alpha', new THREE.BufferAttribute(new Float32Array(n), 1));
  const material = new THREE.ShaderMaterial({
    uniforms: { uScale: { value: 1 } },
    vertexShader: STAR_VERTEX,
    fragmentShader: STAR_FRAGMENT,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
  });
  starPoints = new THREE.Points(starGeometry, material);
  starPoints.frustumCulled = false;
  scene.add(starPoints);
  applyMagnitudeLimit();

  const layer = document.getElementById('sky-labels');
  labelEls = [];
  for (let i = 0; i < n; i++) {
    const s = catalogue.stars[i];
    if (s[3] > LABEL_LIMIT) continue;
    const name = designation(s[7], s[8], s[9]);
    if (!name) continue;
    const e = document.createElement('div');
    e.className = 'sky-label';
    e.textContent = name;
    layer.appendChild(e);
    labelEls.push({ index: i, el: e });
  }
}

function applyMagnitudeLimit() {
  if (!starGeometry) return;
  const size = starGeometry.getAttribute('size'), alpha = starGeometry.getAttribute('alpha');
  for (let i = 0; i < catalogue.stars.length; i++) {
    const v = catalogue.stars[i][3];
    const on = v <= state.limit;
    size.array[i] = on ? Math.max(1.8, 1.6 + 1.25 * (6.5 - v)) : 0;
    alpha.array[i] = on ? Math.min(1, Math.max(0.25, 0.3 + 0.14 * (6.5 - v))) : 0;
  }
  size.needsUpdate = true;
  alpha.needsUpdate = true;
}

/** Recompute every position for the current place and time. */
function update() {
  if (!catalogue) return;
  const t = timeScale.fromUnixMs(state.ms);
  axes = localAxes(rotation, t.jdTdb, state.lat, state.lon);
  const years = yearsSinceJ2000(t.jdTdb);
  const pos = starGeometry.getAttribute('position');
  starScene = pos.array;
  let visible = 0;
  for (let i = 0; i < catalogue.stars.length; i++) {
    const s = catalogue.stars[i];
    const v = toScene(starDirection(s[1], s[2], s[4], s[5], years));
    pos.array[3 * i] = v[0] * R; pos.array[3 * i + 1] = v[1] * R; pos.array[3 * i + 2] = v[2] * R;
    if (v[1] > 0 && s[3] <= state.limit) visible++;
  }
  pos.needsUpdate = true;
  state.visible = visible;
  state.lst = localSiderealTime(axes);

  // Equatorial grid of J2000: declination circles every 15 degrees, hour circles every 2 hours.
  const pts = [];
  const push = function (ra, dec) {
    const v = toScene(raDecToVector(ra, dec));
    pts.push(new THREE.Vector3(v[0] * R * 0.992, v[1] * R * 0.992, v[2] * R * 0.992));
  };
  for (let dec = -75; dec <= 75; dec += 15) {
    for (let ra = 0; ra < 360; ra += 3) { push(ra, dec); push(ra + 3, dec); }
  }
  for (let ra = 0; ra < 360; ra += 30) {
    for (let dec = -80; dec < 80; dec += 3) { push(ra, dec); push(ra, dec + 3); }
  }
  eqLines.geometry.dispose();
  eqLines.geometry = new THREE.BufferGeometry().setFromPoints(pts);

  altAzLines.visible = state.altAz;
  eqLines.visible = state.eq;
  ground.visible = state.ground;
  updateSelection();
  updateReadout();
  writeUrl();
}

// ---------------------------------------------------------------------------------------------
// Looking around: drag to turn, wheel or pinch to zoom, click a star for its details.

function bindLook(canvas) {
  const pointers = {};
  let start = null, pinch = 0;
  canvas.addEventListener('pointerdown', function (e) {
    pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
    start = { moved: 0 };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', function (e) {
    const p = pointers[e.pointerId];
    if (!p) return;
    const ids = Object.keys(pointers);
    if (ids.length === 2) {
      p.x = e.clientX; p.y = e.clientY;
      const a = pointers[ids[0]], b = pointers[ids[1]];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch && d > 0) zoom(pinch / d);
      pinch = d;
      if (start) start.moved = 100;
      return;
    }
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    if (start) start.moved += Math.abs(dx) + Math.abs(dy);
    const k = camera.fov / window.innerHeight;
    yaw = ((yaw - dx * k) % 360 + 360) % 360;
    pitch = Math.max(-89, Math.min(89, pitch + dy * k));
  });
  canvas.addEventListener('pointerup', function (e) {
    if (start && start.moved < 6 && Object.keys(pointers).length === 1) pick(e.clientX, e.clientY);
    delete pointers[e.pointerId];
    if (Object.keys(pointers).length < 2) pinch = 0;
    if (Object.keys(pointers).length === 0) start = null;
  });
  canvas.addEventListener('pointercancel', function (e) { delete pointers[e.pointerId]; pinch = 0; start = null; });
  canvas.addEventListener('wheel', function (e) {
    e.preventDefault();
    zoom(Math.exp(e.deltaY * 0.001));
  }, { passive: false });
}

function zoom(f) {
  camera.fov = Math.max(10, Math.min(110, camera.fov * f));
  camera.updateProjectionMatrix();
}

const _v = new THREE.Vector3();

function project(x, y, z) {
  _v.set(x, y, z).project(camera);
  if (_v.z > 1 || _v.x < -1.2 || _v.x > 1.2 || _v.y < -1.2 || _v.y > 1.2) return null;
  return { x: (_v.x + 1) / 2 * window.innerWidth, y: (1 - _v.y) / 2 * window.innerHeight };
}

function pick(cx, cy) {
  if (!starScene) return;
  let best = -1, bestD = 14;
  for (let i = 0; i < catalogue.stars.length; i++) {
    if (catalogue.stars[i][3] > state.limit) continue;
    if (state.ground && starScene[3 * i + 1] < 0) continue;
    const p = project(starScene[3 * i], starScene[3 * i + 1], starScene[3 * i + 2]);
    if (!p) continue;
    const d = Math.hypot(p.x - cx, p.y - cy);
    if (d < bestD) { bestD = d; best = i; }
  }
  selected = best;
  updateSelection();
}

function num(x, d) {
  const txt = x.toFixed(d);
  return lang === 'es' ? txt.replace('.', ',') : txt;
}

function updateSelection() {
  const box = ui.selection;
  if (!box) return;
  if (selected < 0 || !axes) { box.style.display = 'none'; return; }
  const s = catalogue.stars[selected];
  const t = timeScale.fromUnixMs(state.ms);
  const h = altAz(starDirection(s[1], s[2], s[4], s[5], yearsSinceJ2000(t.jdTdb)), axes);
  const name = designation(s[7], s[8], s[9]);
  box.innerHTML = '';
  box.appendChild(el('strong', null, name || ('HR ' + s[0])));
  [
    T('magnitudeShort') + ': ' + num(s[3], 2),
    T('altitude') + ': ' + num(h.alt, 1) + '°',
    T('azimuth') + ': ' + num(h.az, 1) + '°',
    T('catalogue') + ': HR ' + s[0],
  ].forEach(function (line) { box.appendChild(el('div', null, line)); });
  box.style.display = 'block';
}

// ---------------------------------------------------------------------------------------------
// Controls

const STYLE = [
  '#sky-panel { position: absolute; top: 10px; right: 10px; width: 270px; max-height: calc(100% - 20px); overflow: auto; z-index: 3;',
  '  background: rgba(10, 14, 24, 0.86); color: #dde4ee; border: 1px solid #33405a; border-radius: 6px; font: 13px/1.35 sans-serif; padding: 8px 10px; }',
  '#sky-panel summary { cursor: pointer; font-weight: bold; }',
  '#sky-panel label { display: block; margin: 6px 0 2px; }',
  '#sky-panel input[type=number], #sky-panel select, #sky-panel input[type=datetime-local], #sky-panel input[type=range] { width: 100%; box-sizing: border-box; }',
  '#sky-panel input[type=number], #sky-panel select, #sky-panel input[type=datetime-local] { background: #111827; color: #dde4ee; border: 1px solid #33405a; border-radius: 3px; padding: 3px; }',
  '#sky-panel button { background: #1e2a40; color: #dde4ee; border: 1px solid #33405a; border-radius: 3px; padding: 3px 6px; margin: 3px 3px 0 0; cursor: pointer; }',
  '#sky-panel .row { display: flex; gap: 6px; }',
  '#sky-panel .row > div { flex: 1; }',
  '#sky-panel label.check { display: flex; align-items: center; gap: 6px; margin: 4px 0; }',
  '#sky-panel .readout { margin-top: 8px; border-top: 1px solid #33405a; padding-top: 6px; }',
  '#sky-panel .status { color: #f0c070; }',
  '#sky-labels { position: absolute; left: 0; top: 0; width: 100%; height: 100%; pointer-events: none; overflow: hidden; z-index: 2; }',
  '.sky-label { position: absolute; color: #c8d4e8; font: 11px sans-serif; transform: translate(6px, -50%); white-space: nowrap; text-shadow: 0 0 3px #000; }',
  '.sky-cardinal { position: absolute; color: #f0c070; font: bold 16px sans-serif; transform: translate(-50%, -100%); text-shadow: 0 0 3px #000; }',
  '#sky-selection { position: absolute; left: 10px; bottom: 10px; z-index: 3; display: none; background: rgba(10, 14, 24, 0.86); color: #dde4ee;',
  '  border: 1px solid #33405a; border-radius: 6px; font: 13px/1.4 sans-serif; padding: 6px 10px; }',
  '@media (max-width: 640px) { #sky-panel { width: calc(100% - 20px); top: auto; bottom: 10px; max-height: 45%; } #sky-selection { bottom: auto; top: 60px; } }',
].join('\n');

function buildOverlay() {
  const style = document.createElement('style');
  style.textContent = STYLE;
  document.head.appendChild(style);
  const labels = document.createElement('div');
  labels.id = 'sky-labels';
  document.body.appendChild(labels);
  cardinalEls = ['N', 'E', 'S', 'W'].map(function (k, i) {
    const e = document.createElement('div');
    e.className = 'sky-cardinal';
    labels.appendChild(e);
    return { key: k, az: i * 90, el: e };
  });
  ui.panel = document.createElement('details');
  ui.panel.id = 'sky-panel';
  ui.panel.open = window.innerWidth > 640;
  document.body.appendChild(ui.panel);
  ui.selection = document.createElement('div');
  ui.selection.id = 'sky-selection';
  document.body.appendChild(ui.selection);
  renderControls();
}

function el(tag, attrs, text) {
  const e = document.createElement(tag);
  if (attrs) Object.keys(attrs).forEach(function (k) { e.setAttribute(k, attrs[k]); });
  if (text !== undefined) e.textContent = text;
  return e;
}

function renderControls() {
  const p = ui.panel;
  if (!p) return;
  const open = p.open;
  p.innerHTML = '';
  p.open = open;
  p.appendChild(el('summary', null, T('controls')));

  p.appendChild(el('label', { for: 'sky-preset' }, T('preset')));
  const sel = el('select', { id: 'sky-preset' });
  PRESETS.forEach(function (pr) { sel.appendChild(el('option', { value: pr.id }, pr[lang])); });
  sel.appendChild(el('option', { value: 'custom' }, T('custom')));
  sel.value = state.preset;
  sel.addEventListener('change', function () {
    for (let i = 0; i < PRESETS.length; i++) {
      if (PRESETS[i].id !== sel.value) continue;
      state.lat = PRESETS[i].lat; state.lon = PRESETS[i].lon; state.preset = sel.value;
      ui.lat.value = String(state.lat); ui.lon.value = String(state.lon);
      setStatus('');
      update();
    }
  });
  p.appendChild(sel);

  const row = el('div', { class: 'row' });
  const latBox = el('div'), lonBox = el('div');
  latBox.appendChild(el('label', { for: 'sky-lat' }, T('latitude')));
  ui.lat = el('input', { id: 'sky-lat', type: 'number', min: '-90', max: '90', step: '0.01' });
  ui.lat.value = String(round(state.lat, 4));
  latBox.appendChild(ui.lat);
  lonBox.appendChild(el('label', { for: 'sky-lon' }, T('longitude')));
  ui.lon = el('input', { id: 'sky-lon', type: 'number', min: '-180', max: '180', step: '0.01' });
  ui.lon.value = String(round(state.lon, 4));
  lonBox.appendChild(ui.lon);
  row.appendChild(latBox); row.appendChild(lonBox);
  p.appendChild(row);
  const placeChanged = function () {
    const lat = Number(ui.lat.value), lon = Number(ui.lon.value);
    if (ui.lat.value === '' || ui.lon.value === '' || !validPlace(lat, lon)) { setStatus(T('badPlace')); return; }
    setStatus('');
    state.lat = lat; state.lon = lon; state.preset = presetId(lat, lon);
    sel.value = state.preset;
    update();
  };
  ui.lat.addEventListener('change', placeChanged);
  ui.lon.addEventListener('change', placeChanged);
  const locate = el('button', { type: 'button' }, T('myLocation'));
  locate.addEventListener('click', function () {
    if (!navigator.geolocation) { setStatus(T('noLocation')); return; }
    setStatus(T('locating'));
    navigator.geolocation.getCurrentPosition(function (pos) {
      ui.lat.value = String(round(pos.coords.latitude, 4));
      ui.lon.value = String(round(pos.coords.longitude, 4));
      placeChanged();
    }, function () { setStatus(T('noLocation')); }, { maximumAge: 600000, timeout: 15000 });
  });
  p.appendChild(locate);

  p.appendChild(el('label', { for: 'sky-time' }, T('time')));
  ui.time = el('input', { id: 'sky-time', type: 'datetime-local', min: '1900-01-01T00:00', max: '2100-12-31T23:59' });
  ui.time.value = isoMinutes(state.ms);
  ui.time.addEventListener('change', function () { setTime(parseUtc(ui.time.value)); });
  p.appendChild(ui.time);
  const steps = el('div');
  [['now', 0], ['hourBack', -3600000], ['hourForward', 3600000], ['dayBack', -86400000], ['dayForward', 86400000]].forEach(function (b) {
    const btn = el('button', { type: 'button' }, T(b[0]));
    btn.addEventListener('click', function () { setTime(b[1] === 0 ? Date.now() : state.ms + b[1]); });
    steps.appendChild(btn);
  });
  p.appendChild(steps);

  const magLabel = el('label', { for: 'sky-mag' }, T('magnitude') + ': ' + num(state.limit, 1));
  p.appendChild(magLabel);
  const mag = el('input', { id: 'sky-mag', type: 'range', min: '1', max: '8', step: '0.5' });
  mag.value = String(state.limit);
  mag.addEventListener('input', function () {
    state.limit = Number(mag.value);
    magLabel.textContent = T('magnitude') + ': ' + num(state.limit, 1);
    applyMagnitudeLimit();
    update();
  });
  p.appendChild(mag);

  [['altAz', 'altAzGrid'], ['eq', 'equatorialGrid'], ['labels', 'labels'], ['ground', 'ground']].forEach(function (c) {
    const wrap = el('label', { class: 'check' });
    const box = el('input', { type: 'checkbox' });
    box.checked = state[c[0]];
    box.addEventListener('change', function () { state[c[0]] = box.checked; update(); });
    wrap.appendChild(box);
    wrap.appendChild(document.createTextNode(T(c[1])));
    p.appendChild(wrap);
  });

  ui.readout = el('div', { class: 'readout' });
  p.appendChild(ui.readout);
  ui.status = el('div', { class: 'status', role: 'status' });
  ui.status.textContent = ui.statusText;
  p.appendChild(ui.status);
  cardinalEls.forEach(function (c) { c.el.textContent = T('cardinals')[c.key]; });
  updateReadout();
  updateSelection();
}

function setTime(ms) {
  if (isNaN(ms) || ms < MIN_MS || ms > MAX_MS) { setStatus(T('outOfRange')); return; }
  setStatus('');
  state.ms = ms;
  if (ui.time) ui.time.value = isoMinutes(ms);
  update();
}

function setStatus(text) {
  ui.statusText = text;
  if (ui.status) ui.status.textContent = text;
}

function updateReadout() {
  if (!ui.readout) return;
  ui.readout.innerHTML = '';
  if (state.lst === undefined) return;
  ui.readout.appendChild(el('div', null, T('lst') + ': ' + formatHours(state.lst)));
  ui.readout.appendChild(el('div', null, T('visible') + ': ' + state.visible.toLocaleString(lang === 'es' ? 'es' : 'en')));
}

// ---------------------------------------------------------------------------------------------

function onWindowResize() {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
}

function animate() {
  requestAnimationFrame(animate);
  camera.lookAt(sceneOfAltAz(yaw, pitch, 1));
  if (starPoints) starPoints.material.uniforms.uScale.value = window.devicePixelRatio * Math.min(2.5, Math.sqrt(70 / camera.fov));
  renderer.render(scene, camera);
  placeLabels();
}

function placeLabels() {
  for (let i = 0; i < cardinalEls.length; i++) {
    const c = cardinalEls[i];
    const v = sceneOfAltAz(c.az, 1, R);
    const p = project(v.x, v.y, v.z);
    c.el.style.display = p ? 'block' : 'none';
    if (p) { c.el.style.left = p.x + 'px'; c.el.style.top = p.y + 'px'; }
  }
  for (let i = 0; i < labelEls.length; i++) {
    const L = labelEls[i];
    const k = L.index;
    let show = state.labels && !!starScene && catalogue.stars[k][3] <= state.limit && !(state.ground && starScene[3 * k + 1] < 0);
    let p = null;
    if (show) { p = project(starScene[3 * k], starScene[3 * k + 1], starScene[3 * k + 2]); show = !!p; }
    L.el.style.display = show ? 'block' : 'none';
    if (show) { L.el.style.left = p.x + 'px'; L.el.style.top = p.y + 'px'; }
  }
}

export { App };
