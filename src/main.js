// main.js — wires the scene, data and UI together.

import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

import { fetchWeather, buildGrid, LON_COLS } from './weather.js';
import { applyProfile } from './comfort.js';
import {
  createBaseSphere,
  createAtmosphere,
  createCoastlines,
  createStars,
  createHeatmapLayer,
  createEmojiLayer,
  latLonToVec3,
  vec3ToLatLon,
  GLOBE_RADIUS,
} from './globe.js';
import { renderPresets, highlightPreset, matchPreset, toleranceWord } from './ui.js';
import './style.css';

// ---- Scene setup ----------------------------------------------------------
const canvas = document.getElementById('globe');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x070b1c);

const camera = new THREE.PerspectiveCamera(
  45,
  window.innerWidth / window.innerHeight,
  0.1,
  100
);
camera.position.set(0, 0.6, 3.2);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.rotateSpeed = 0.6;
controls.minDistance = 1.4;
controls.maxDistance = 6;
controls.enablePan = false;

scene.add(new THREE.AmbientLight(0x8899bb, 0.9));
const sun = new THREE.DirectionalLight(0xffffff, 1.1);
sun.position.set(5, 3, 5);
scene.add(sun);

scene.add(createStars());

// Everything that should spin together lives in one group.
const world = new THREE.Group();
scene.add(world);

const baseSphere = createBaseSphere();
const atmosphere = createAtmosphere();
const coastlines = createCoastlines();
const heatmap = createHeatmapLayer();
const emojis = createEmojiLayer();

world.add(baseSphere, atmosphere, coastlines, heatmap.mesh, emojis.group);

// ---- App state ------------------------------------------------------------
const grid = buildGrid();
let rawPoints = []; // undecorated weather samples
let dataMap = new Map(); // "lat|lon" -> decorated point (for hover)
let emojiSubset = []; // decimated grid for emoji sprites
let profile = { cold: 0.4, heat: 0.4 };
let spinning = true;

// Decimate the grid (every other row & column) so emojis aren't a cluttered wall.
function pickEmojiPoints(points) {
  return points.filter((_, i) => {
    const row = Math.floor(i / LON_COLS);
    const col = i % LON_COLS;
    return row % 2 === 0 && col % 2 === 0;
  });
}

function keyFor(lat, lon) {
  return `${lat}|${lon}`;
}

// Recompute colours/emojis for the current profile and push to the layers.
function restyle() {
  const decorated = applyProfile(rawPoints, profile);
  dataMap = new Map(decorated.map((p) => [keyFor(p.lat, p.lon), p]));
  heatmap.update(decorated);

  const subsetDecorated = applyProfile(emojiSubset, profile);
  emojis.update(subsetDecorated);
}

// ---- Data loading ---------------------------------------------------------
const loader = document.getElementById('loader');
const dataSourceEl = document.getElementById('dataSource');

async function loadWeather(force = false) {
  loader.hidden = false;
  loader.querySelector('.loader__text').textContent = 'Sniffing the planet’s vibes…';
  try {
    const { points, source } = await fetchWeather(grid, { force });
    rawPoints = points;
    emojiSubset = pickEmojiPoints(points);

    // Build emoji sprites once (positions are fixed), then style for profile.
    emojis.build(applyProfile(emojiSubset, profile));
    restyle();

    const LIVE = 'live data · <a href="https://open-meteo.com" target="_blank" rel="noopener">Open-Meteo</a>';
    dataSourceEl.innerHTML = {
      live: LIVE,
      cache: `${LIVE} (cached)`,
      demo: '⚠️ rate-limited — showing a synthetic demo planet, try Refresh in a minute',
    }[source];
  } catch (err) {
    console.error(err);
    dataSourceEl.textContent = 'Could not load weather 😬';
  } finally {
    loader.hidden = true;
  }
}

// ---- UI wiring ------------------------------------------------------------
const coldSlider = document.getElementById('cold');
const heatSlider = document.getElementById('heat');
const coldVal = document.getElementById('coldVal');
const heatVal = document.getElementById('heatVal');
const presetsEl = document.getElementById('presets');

let restyleQueued = false;
function queueRestyle() {
  if (restyleQueued) return;
  restyleQueued = true;
  requestAnimationFrame(() => {
    restyleQueued = false;
    if (rawPoints.length) restyle();
  });
}

function syncSliders() {
  const cold = +coldSlider.value;
  const heat = +heatSlider.value;
  profile = { cold: cold / 100, heat: heat / 100 };
  coldVal.textContent = toleranceWord(cold);
  heatVal.textContent = toleranceWord(heat);
  highlightPreset(presetsEl, matchPreset(cold, heat));
  queueRestyle();
}

coldSlider.addEventListener('input', syncSliders);
heatSlider.addEventListener('input', syncSliders);

renderPresets(presetsEl, (p) => {
  coldSlider.value = p.cold;
  heatSlider.value = p.heat;
  syncSliders();
});

document.getElementById('emojiToggle').addEventListener('change', (e) => {
  emojis.group.visible = e.target.checked;
});
document.getElementById('heatToggle').addEventListener('change', (e) => {
  heatmap.mesh.visible = e.target.checked;
});
document.getElementById('spinToggle').addEventListener('change', (e) => {
  spinning = e.target.checked;
});
document.getElementById('refresh').addEventListener('click', () => loadWeather(true));

document.getElementById('panelToggle').addEventListener('click', () => {
  document.getElementById('panel').classList.toggle('panel--collapsed');
});

// ---- Hover tooltip --------------------------------------------------------
const tooltip = document.getElementById('tooltip');
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let pointerOnScreen = false;

function onPointerMove(e) {
  pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
  pointer.y = -(e.clientY / window.innerHeight) * 2 + 1;
  tooltip.style.left = `${e.clientX}px`;
  tooltip.style.top = `${e.clientY}px`;
  pointerOnScreen = true;
}
window.addEventListener('pointermove', onPointerMove);
window.addEventListener('pointerleave', () => {
  pointerOnScreen = false;
  tooltip.hidden = true;
});

function snap(value, step, min) {
  return Math.round((value - min) / step) * step + min;
}

function updateTooltip() {
  if (!pointerOnScreen || !rawPoints.length) {
    tooltip.hidden = true;
    return;
  }
  raycaster.setFromCamera(pointer, camera);
  const hit = raycaster.intersectObject(baseSphere, false)[0];
  if (!hit) {
    tooltip.hidden = true;
    return;
  }
  // Bring the hit point back into the (rotating) world's local space.
  const local = world.worldToLocal(hit.point.clone());
  const { lat, lon } = vec3ToLatLon(local);

  // Snap to the nearest grid sample.
  const sLat = snap(lat, 7, -58);
  let sLon = snap(lon, 8, -180);
  if (sLon >= 180) sLon -= 360;
  const p = dataMap.get(keyFor(sLat, sLon));
  if (!p) {
    tooltip.hidden = true;
    return;
  }

  tooltip.hidden = false;
  tooltip.innerHTML = `
    <div class="tt__head"><span class="tt__emoji">${p.emoji}</span> <span class="tt__sky">${p.sky}</span></div>
    <div class="tt__verdict">${p.verdict}</div>
    <div class="tt__grid">
      <span>🌡️ feels</span><b>${fmt(p.apparentTemp, '°C')}</b>
      <span>🌡️ actual</span><b>${fmt(p.temp, '°C')}</b>
      <span>💧 humidity</span><b>${fmt(p.humidity, '%')}</b>
      <span>💨 wind</span><b>${fmt(p.wind, ' km/h')}</b>
      <span>📊 pressure</span><b>${fmt(p.pressure, ' hPa')}</b>
    </div>`;
}

function fmt(v, unit) {
  if (v == null || Number.isNaN(v)) return '—';
  return `${Math.round(v)}${unit}`;
}

// ---- Render loop ----------------------------------------------------------
function animate() {
  requestAnimationFrame(animate);
  if (spinning) world.rotation.y += 0.0012;
  controls.update();
  updateTooltip();
  renderer.render(scene, camera);
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ---- Go -------------------------------------------------------------------
syncSliders();
animate();
loadWeather();
