// main.js — wires the scene, data and UI together.

import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

import { fetchWeather, fetchLocalWeather, buildGrid, LON_COLS } from './weather.js';
import { applyProfile } from './comfort.js';
import {
  createBaseSphere,
  createAtmosphere,
  createBorders,
  createStars,
  createHeatmapLayer,
  createEmojiLayer,
  createLocationMarker,
  isLand,
  latLonToVec3,
  vec3ToLatLon,
  GLOBE_RADIUS,
} from './globe.js';

import { renderPresets, highlightPreset, matchPreset, toleranceWord } from './ui.js';
import {
  t,
  getLang,
  setLang,
  langName,
  onLangChange,
  applyStaticTranslations,
  LANGS,
} from './i18n.js';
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
const borders = createBorders();
const heatmap = createHeatmapLayer();
const emojis = createEmojiLayer(); // coarse global emojis (zoomed out)
const emojisLocal = createEmojiLayer(); // dense region emojis (zoomed in)
const marker = createLocationMarker(); // "you are here" pin

world.add(
  baseSphere,
  atmosphere,
  borders,
  heatmap.mesh,
  emojis.group,
  emojisLocal.group,
  marker
);
marker.visible = false;

// ---- App state ------------------------------------------------------------
const grid = buildGrid();
let rawGlobal = []; // undecorated global weather samples
let rawLocal = []; // undecorated dense local samples (around the user)
let emojiSubset = []; // decimated global grid for emoji sprites
let localEmojiSubset = []; // decimated local grid for emoji sprites
let decoratedAll = []; // global + local, decorated, for hover lookups
let userLoc = null; // { lat, lon } once located
let profile = { cold: 0.4, heat: 0.4 };
let spinning = true;

// Coarse global emojis: decimate the grid (every other row & col) AND keep only
// land points, so the zoomed-out view is a clean scatter over the continents.
function pickGlobalEmojis(points, cols) {
  return points.filter((p, i) => {
    const row = Math.floor(i / cols);
    const col = i % cols;
    return row % 2 === 0 && col % 2 === 0 && isLand(p.lat, p.lon);
  });
}

// Dense region emojis (revealed on zoom): every land point, no decimation.
function pickLocalEmojis(points) {
  return points.filter((p) => isLand(p.lat, p.lon));
}

// Recompute colours/emojis for the current profile and push to the layers.
function restyle() {
  const dGlobal = applyProfile(rawGlobal, profile);
  const dLocal = applyProfile(rawLocal, profile);
  heatmap.update(dGlobal, dLocal);

  emojis.update(applyProfile(emojiSubset, profile));
  if (localEmojiSubset.length) {
    emojisLocal.update(applyProfile(localEmojiSubset, profile));
  }

  // Local points first so the denser data wins ties when hovering.
  decoratedAll = dLocal.concat(dGlobal);
}

// ---- Data loading ---------------------------------------------------------
const loader = document.getElementById('loader');
const dataSourceEl = document.getElementById('dataSource');

let lastSource = null; // remember so the data-source line can be re-translated

function renderDataSource(source) {
  lastSource = source;
  if (!source) return;
  dataSourceEl.innerHTML = {
    live: t('src.live'),
    cache: t('src.live') + t('src.cached'),
    demo: t('src.demo'),
    error: t('src.error'),
  }[source];
}

async function loadWeather(force = false) {
  loader.hidden = false;
  loader.querySelector('.loader__text').textContent = t('loader');
  try {
    const { points, source } = await fetchWeather(grid, { force });
    rawGlobal = points;
    emojiSubset = pickGlobalEmojis(points, LON_COLS);

    // Build emoji sprites once (positions are fixed), then style for profile.
    emojis.build(applyProfile(emojiSubset, profile));
    restyle();

    renderDataSource(source);

    // Re-load local detail too if we already know where the user is.
    if (userLoc) loadLocal(userLoc.lat, userLoc.lon, force);
  } catch (err) {
    console.error(err);
    renderDataSource('error');
  } finally {
    loader.hidden = true;
  }
}

// Fetch + display the dense local patch around a location.
async function loadLocal(lat, lon, force = false) {
  try {
    const { points } = await fetchLocalWeather(lat, lon, { force });
    rawLocal = points;
    localEmojiSubset = pickLocalEmojis(points);
    emojisLocal.build(applyProfile(localEmojiSubset, profile));
    restyle();
    applyEmojiLOD();
  } catch (err) {
    console.warn('[GudWeather] local detail failed:', err.message);
  }
}

// ---- Geolocation + fly-to -------------------------------------------------
const spinToggleEl = () => document.getElementById('spinToggle');

function requestLocation() {
  if (!navigator.geolocation) {
    console.warn('[GudWeather] geolocation unavailable');
    return;
  }
  navigator.geolocation.getCurrentPosition(
    (pos) => onLocation(pos.coords.latitude, pos.coords.longitude),
    (err) => console.warn('[GudWeather] geolocation denied/failed:', err.message),
    { enableHighAccuracy: false, timeout: 8000, maximumAge: 10 * 60 * 1000 }
  );
}

function onLocation(lat, lon) {
  userLoc = { lat, lon };
  marker.position.copy(latLonToVec3(lat, lon, GLOBE_RADIUS * 1.06));
  marker.visible = true;
  flyToLatLon(lat, lon);
  focusRegion = { lat, lon };
  loadLocal(lat, lon);
}

// Camera fly-to: slerp the camera direction onto the target location while
// easing the orbit distance inward. Disables auto-spin so the target holds.
const IDENTITY_Q = new THREE.Quaternion();
let flyAnim = null;

function flyToLatLon(lat, lon, distance = 1.85, duration = 1700) {
  spinning = false;
  spinToggleEl().checked = false;

  const startPos = camera.position.clone();
  const startDir = startPos.clone().normalize();
  const startDist = startPos.length();
  const endDir = latLonToVec3(lat, lon, 1)
    .applyQuaternion(world.quaternion)
    .normalize();
  const qFull = new THREE.Quaternion().setFromUnitVectors(startDir, endDir);
  const t0 = performance.now();

  flyAnim = (now) => {
    const t = Math.min(1, (now - t0) / duration);
    const e = easeInOut(t);
    const q = new THREE.Quaternion().slerpQuaternions(IDENTITY_Q, qFull, e);
    const dir = startDir.clone().applyQuaternion(q);
    const dist = startDist + (distance - startDist) * e;
    camera.position.copy(dir.multiplyScalar(dist));
    camera.lookAt(0, 0, 0);
    if (t >= 1) flyAnim = null;
  };
}

function easeInOut(t) {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}

// ---- Zoom level-of-detail -------------------------------------------------
// Closer than this orbit distance counts as "zoomed in": we swap the coarse
// global emojis for the dense region layer and load region-specific detail.
const ZOOM_DETAIL_DIST = 2.6;
let emojiOn = true; // master emoji toggle state
let focusRegion = null; // { lat, lon } the dense detail is currently loaded for
const centerRay = new THREE.Raycaster();
const CENTER = new THREE.Vector2(0, 0);

function isZoomedIn() {
  return camera.position.length() < ZOOM_DETAIL_DIST;
}

// Show coarse emojis when zoomed out, dense region emojis when zoomed in.
function applyEmojiLOD() {
  const zoomed = isZoomedIn();
  emojis.group.visible = emojiOn && !zoomed;
  emojisLocal.group.visible = emojiOn && zoomed && rawLocal.length > 0;
}

function angDist(a, b) {
  let dlon = Math.abs(a.lon - b.lon);
  if (dlon > 180) dlon = 360 - dlon;
  return Math.hypot(a.lat - b.lat, dlon);
}

// When zoomed in and the view has settled, load detail for whatever region is
// at the centre of the screen — so detail follows you anywhere, not just home.
function refreshFocusDetail() {
  if (!isZoomedIn()) return;
  centerRay.setFromCamera(CENTER, camera);
  const hit = centerRay.intersectObject(baseSphere, false)[0];
  if (!hit) return;
  const local = world.worldToLocal(hit.point.clone());
  const { lat, lon } = vec3ToLatLon(local);
  if (focusRegion && angDist(focusRegion, { lat, lon }) < 6) return; // covered
  focusRegion = { lat, lon }; // set first so we don't re-trigger while loading
  loadLocal(lat, lon);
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
    if (rawGlobal.length) restyle();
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

function onPresetPick(p) {
  coldSlider.value = p.cold;
  heatSlider.value = p.heat;
  syncSliders();
}
renderPresets(presetsEl, onPresetPick);

document.getElementById('emojiToggle').addEventListener('change', (e) => {
  emojiOn = e.target.checked;
  applyEmojiLOD();
});
document.getElementById('heatToggle').addEventListener('change', (e) => {
  heatmap.mesh.visible = e.target.checked;
});
document.getElementById('spinToggle').addEventListener('change', (e) => {
  spinning = e.target.checked;
});
document.getElementById('refresh').addEventListener('click', () => loadWeather(true));
document.getElementById('locate').addEventListener('click', requestLocation);

document.getElementById('panelToggle').addEventListener('click', () => {
  document.getElementById('panel').classList.toggle('panel--collapsed');
});

// ---- Language switcher ----------------------------------------------------
const langsEl = document.getElementById('langs');

function buildLangSwitcher() {
  langsEl.innerHTML = '';
  for (const code of LANGS) {
    const btn = document.createElement('button');
    btn.className = 'lang';
    btn.dataset.code = code;
    btn.textContent = langName(code);
    btn.addEventListener('click', () => setLang(code));
    langsEl.appendChild(btn);
  }
  highlightLang();
}

function highlightLang() {
  for (const btn of langsEl.querySelectorAll('.lang')) {
    btn.classList.toggle('lang--on', btn.dataset.code === getLang());
  }
}

// When the language changes, re-render everything that's generated in JS.
onLangChange(() => {
  highlightLang();
  renderPresets(presetsEl, onPresetPick);
  syncSliders(); // refreshes tolerance words + re-highlights the active preset
  renderDataSource(lastSource);
  if (rawGlobal.length) restyle(); // re-translate verdicts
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

// Nearest decorated sample to a lat/lon (angular-ish distance with lon wrap).
function nearestPoint(lat, lon) {
  let best = null;
  let bestD = Infinity;
  for (const p of decoratedAll) {
    let dlon = Math.abs(p.lon - lon);
    if (dlon > 180) dlon = 360 - dlon;
    const d = (p.lat - lat) ** 2 + dlon ** 2;
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return best;
}

function updateTooltip() {
  if (!pointerOnScreen || !decoratedAll.length) {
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

  const p = nearestPoint(lat, lon);
  if (!p) {
    tooltip.hidden = true;
    return;
  }

  tooltip.hidden = false;
  tooltip.innerHTML = `
    <div class="tt__head"><span class="tt__emoji">${p.emoji}</span> <span class="tt__sky">${p.sky}</span></div>
    <div class="tt__verdict">${p.verdict}</div>
    <div class="tt__grid">
      <span>${t('tt.feels')}</span><b>${fmt(p.apparentTemp, '°C')}</b>
      <span>${t('tt.actual')}</span><b>${fmt(p.temp, '°C')}</b>
      <span>${t('tt.humidity')}</span><b>${fmt(p.humidity, '%')}</b>
      <span>${t('tt.wind')}</span><b>${fmt(p.wind, ' km/h')}</b>
      <span>${t('tt.pressure')}</span><b>${fmt(p.pressure, ' hPa')}</b>
    </div>`;
}

function fmt(v, unit) {
  if (v == null || Number.isNaN(v)) return '—';
  return `${Math.round(v)}${unit}`;
}

// ---- Render loop ----------------------------------------------------------
const lastCamPos = new THREE.Vector3();
let stillMs = 0;
let focusChecked = false;
let prevFrame = performance.now();

function animate() {
  requestAnimationFrame(animate);
  const now = performance.now();
  const dt = now - prevFrame;
  prevFrame = now;

  if (flyAnim) flyAnim(now);
  else if (spinning) world.rotation.y += 0.0012;
  controls.update();

  // Track when the camera has come to rest, then load detail for the centred
  // region once (per resting spot). Spin keeps the world moving, so only count
  // stillness when auto-spin is off.
  const moved = camera.position.distanceTo(lastCamPos);
  lastCamPos.copy(camera.position);
  if (moved < 0.0015 && !spinning && !flyAnim) {
    stillMs += dt;
    if (stillMs > 550 && !focusChecked) {
      focusChecked = true;
      refreshFocusDetail();
    }
  } else {
    stillMs = 0;
    focusChecked = false;
  }

  applyEmojiLOD();
  updateTooltip();
  renderer.render(scene, camera);
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ---- Go -------------------------------------------------------------------
applyStaticTranslations();
buildLangSwitcher();
syncSliders();
animate();
loadWeather().then(() => requestLocation());
