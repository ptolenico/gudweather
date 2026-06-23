// main.js — wires the scene, data and UI together.

import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

import {
  fetchWeather,
  fetchLocalWeather,
  buildGrid,
  LON_COLS,
  LOCAL_SPAN,
  LOCAL_STEP,
} from './weather.js';
import { applyProfile, comfortEmoji, comfortVerdict, scoreFromRGB } from './comfort.js';
import {
  createBaseSphere,
  createAtmosphere,
  createBorders,
  createStars,
  createHeatmapLayer,
  createEmojiLayer,
  createCityLayer,
  createLocationMarker,
  isLand,
  latLonToVec3,
  vec3ToLatLon,
  GLOBE_RADIUS,
} from './globe.js';
import CITIES from './cities.json'; // [name, lat, lon, isCapital], sorted by population

const LOCAL_COLS = Math.round((LOCAL_SPAN * 2) / LOCAL_STEP) + 1;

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
  0.01, // small near plane so close zoom doesn't clip through the globe
  100
);
camera.position.set(0, 0.6, 3.2);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.rotateSpeed = 0.6;
controls.minDistance = 1.12; // allow close zoom, but stay outside the surface
controls.maxDistance = 6;
controls.enablePan = false;
controls.zoomSpeed = 0.6;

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
const cities = createCityLayer(); // city name labels (deep zoom)
const marker = createLocationMarker(); // "you are here" pin

world.add(
  baseSphere,
  atmosphere,
  borders,
  heatmap.mesh,
  emojis.group,
  emojisLocal.group,
  cities.group,
  marker
);
marker.visible = false;
cities.group.visible = false;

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
let dayIndex = 0; // forecast day: 0 today, 1 tomorrow, 2 day after
let localStride = 3; // current decimation of the local emoji grid (zoom-driven)

// Coarse global emojis: decimate the grid (every other row & col) AND keep only
// land points, so the zoomed-out view is a clean scatter over the continents.
function pickGlobalEmojis(points, cols) {
  return points.filter((p, i) => {
    const row = Math.floor(i / cols);
    const col = i % cols;
    return row % 2 === 0 && col % 2 === 0 && isLand(p.lat, p.lon);
  });
}

// Region emojis: keep land points on a grid decimated by `stride` (smaller
// stride = denser), so density graduates smoothly as you zoom in.
function pickLocalEmojis(points, cols, stride) {
  return points.filter((p, i) => {
    const row = Math.floor(i / cols);
    const col = i % cols;
    return row % stride === 0 && col % stride === 0 && isLand(p.lat, p.lon);
  });
}

// Rebuild the region emoji sprites for the current stride/day.
function rebuildLocalEmojis() {
  localEmojiSubset = pickLocalEmojis(rawLocal, LOCAL_COLS, localStride);
  emojisLocal.build(applyProfile(localEmojiSubset, profile, dayIndex));
}

// Recompute colours/emojis for the current profile + day and push to layers.
function restyle() {
  const dGlobal = applyProfile(rawGlobal, profile, dayIndex);
  const dLocal = applyProfile(rawLocal, profile, dayIndex);
  heatmap.update(dGlobal, dLocal);

  emojis.update(applyProfile(emojiSubset, profile, dayIndex));
  if (localEmojiSubset.length) {
    emojisLocal.update(applyProfile(localEmojiSubset, profile, dayIndex));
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
    emojis.build(applyProfile(emojiSubset, profile, dayIndex));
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
    rebuildLocalEmojis();
    restyle();
    applyZoomLOD();
  } catch (err) {
    console.warn('[GudWeather] local detail failed:', err.message);
  }
}

// ---- Geolocation + fly-to -------------------------------------------------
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
  setSpinning(false);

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
const CITY_DIST = 1.55; // show city labels only when fairly close
let emojiOn = true; // master emoji toggle state
let focusRegion = null; // { lat, lon } the dense detail is currently loaded for
let cityKey = ''; // guards rebuilding city labels every frame
const centerRay = new THREE.Raycaster();
const CENTER = new THREE.Vector2(0, 0);

function isZoomedIn() {
  return camera.position.length() < ZOOM_DETAIL_DIST;
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

// Desired local-grid stride for a given orbit distance. Up close the visible
// patch is small but each sprite is large, so keep emojis sparse to avoid a
// cluttered wall — bigger stride = fewer, more comfortably spaced emojis.
function strideFor(dist) {
  if (dist > 2.2) return 5;
  if (dist > 1.7) return 4;
  return 3;
}

// One place that reconciles every zoom-dependent layer each frame: which emoji
// layer is visible, how big sprites are (steady on-screen size), the region
// emoji density, and the city labels.
function applyZoomLOD() {
  const dist = camera.position.length();
  const zoomed = isZoomedIn();

  // Scale sprites with distance so their on-screen size stays roughly constant
  // (and modest — big emojis up close were overwhelming).
  const emScale = clamp(dist * 0.013, 0.012, 0.05);
  emojis.setScale(emScale);
  emojisLocal.setScale(emScale);
  marker.scale.setScalar(clamp(dist * 0.012, 0.011, 0.02));

  // Prefer the dense region layer when zoomed in; fall back to the coarse
  // global emojis when zoomed out or while the region detail is still loading.
  const showLocal = emojiOn && zoomed && rawLocal.length > 0;
  emojisLocal.group.visible = showLocal;
  emojis.group.visible = emojiOn && !showLocal;

  // Graduate region emoji density as zoom changes.
  if (showLocal) {
    const s = strideFor(dist);
    if (s !== localStride) {
      localStride = s;
      rebuildLocalEmojis();
      emojisLocal.setScale(emScale);
    }
  }

  updateCities(dist);
  cullCities();
}

// Pick the cities inside the focused region and (re)build labels when the
// region or zoom level meaningfully changes. Labels are kept apart by a minimum
// angular separation (biggest city wins) so they don't pile on top of each other.
function updateCities(dist) {
  const show = dist < CITY_DIST && focusRegion;
  cities.group.visible = !!show;
  if (!show) {
    cityKey = '';
    return;
  }
  const cityScale = clamp(dist * 0.004, 0.0035, 0.0065);
  const radius = clamp((dist - 1.0) * 14, 2.5, 9);
  const minSep = clamp(radius * 0.7, 2.2, 6); // keep labels spaced apart
  const key = `${focusRegion.lat.toFixed(1)},${focusRegion.lon.toFixed(1)},${radius.toFixed(0)}`;
  if (key === cityKey) {
    cities.setScale(cityScale);
    return;
  }
  cityKey = key;
  const sel = [];
  for (const c of CITIES) {
    const pos = { lat: c[1], lon: c[2] };
    if (angDist(focusRegion, pos) > radius) continue;
    if (sel.some((s) => angDist(s, pos) < minSep)) continue; // too close to a kept label
    sel.push({ n: c[0], lat: c[1], lon: c[2], cap: c[3] });
    if (sel.length >= 12) break; // CITIES is population-sorted, so these are the biggest
  }
  cities.update(sel, cityScale);
}

// Hide labels that have rotated to the side/back of the globe.
function cullCities() {
  if (!cities.group.visible) return;
  const camDir = camera.position.clone().normalize();
  for (const sp of cities.group.children) {
    const wp = sp.position.clone().applyQuaternion(world.quaternion).normalize();
    sp.visible = wp.dot(camDir) > 0.88;
  }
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

document.getElementById('refresh').addEventListener('click', () => loadWeather(true));
document.getElementById('locate').addEventListener('click', requestLocation);

// ---- Floating toggles: spin + emojis (heatmap is always on) ----------------
const spinBtn = document.getElementById('spinBtn');
const emojiBtn = document.getElementById('emojiBtn');

function setSpinning(on) {
  spinning = on;
  spinBtn.classList.toggle('fbtn--on', on);
  spinBtn.querySelector('.fbtn__icon').textContent = on ? '⏸' : '▶';
  spinBtn.querySelector('.fbtn__label').textContent = on ? t('spin.pause') : t('spin.play');
}
function setEmojis(on) {
  emojiOn = on;
  emojiBtn.classList.toggle('fbtn--on', on);
  applyZoomLOD();
}
spinBtn.addEventListener('click', () => setSpinning(!spinning));
emojiBtn.addEventListener('click', () => setEmojis(!emojiOn));

// ---- Hide / show the control panel ----------------------------------------
const panel = document.getElementById('panel');
const panelShow = document.getElementById('panelShow');
document.getElementById('panelToggle').addEventListener('click', () => {
  panel.classList.add('panel--collapsed');
  panelShow.hidden = false;
});
panelShow.addEventListener('click', () => {
  panel.classList.remove('panel--collapsed');
  panelShow.hidden = true;
});

// ---- Forecast day selector ------------------------------------------------
const forecastEl = document.getElementById('forecast');
forecastEl.addEventListener('click', (e) => {
  const btn = e.target.closest('.seg__btn');
  if (!btn) return;
  dayIndex = +btn.dataset.day;
  for (const b of forecastEl.querySelectorAll('.seg__btn')) {
    b.classList.toggle('seg__btn--on', b === btn);
  }
  if (rawGlobal.length) {
    rebuildLocalEmojis();
    restyle();
  }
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
  setSpinning(spinning); // re-translate the floating spin button label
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

  // Comfort colour/emoji/verdict come from the exact rendered pixel so they
  // always agree with the map; the readings come from the nearest station.
  const px = heatmap.sample(lat, lon);
  const score = px ? scoreFromRGB(px[0], px[1], px[2]) : p.score;
  const [cr, cg, cb] = px || p.rgb;
  const emoji = px ? comfortEmoji(score) : p.emoji;
  const verdict = px ? comfortVerdict(score) : p.verdict;

  tooltip.hidden = false;
  tooltip.innerHTML = `
    <div class="tt__day">${dayName()}</div>
    <div class="tt__head"><span class="tt__swatch" style="background:rgb(${cr},${cg},${cb})"></span><span class="tt__emoji">${emoji}</span> <span class="tt__sky">${p.sky}</span></div>
    <div class="tt__verdict">${verdict}</div>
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

function dayName() {
  return t(['day.today', 'day.tomorrow', 'day.after'][dayIndex]);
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
  else if (spinning) world.rotation.y += 0.00035; // gentle, slow drift

  // Ease rotation sensitivity with zoom: gentle drags up close, faster far out.
  const d = camera.position.length();
  controls.rotateSpeed = clamp(((d - controls.minDistance) / 5) * 0.5 + 0.1, 0.1, 0.6);
  controls.update();

  // Zooming in to inspect a region auto-pauses the spin (region detail only
  // loads while the view is still); zoom back out and hit ▶ to resume.
  if (spinning && !flyAnim && isZoomedIn()) setSpinning(false);

  // Track when the camera has come to rest, then load detail for the centred
  // region once (per resting spot). Spin keeps the world moving, so only count
  // stillness when auto-spin is off.
  const moved = camera.position.distanceTo(lastCamPos);
  lastCamPos.copy(camera.position);
  if (moved < 0.0015 && !spinning && !flyAnim) {
    stillMs += dt;
    if (stillMs > 280 && !focusChecked) {
      focusChecked = true;
      refreshFocusDetail();
    }
  } else {
    stillMs = 0;
    focusChecked = false;
  }

  applyZoomLOD();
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
setSpinning(true);
syncSliders();
animate();
loadWeather().then(() => requestLocation());
