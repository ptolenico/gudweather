// main.js — wires the scene, data and UI together.

import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

import {
  fetchWeather,
  fetchLocalWeather,
  fetchForecast,
  syntheticWeather,
  buildGrid,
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
  createTapMarker,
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
const tapMarker = createTapMarker(); // reticle dropped where the user taps

world.add(
  baseSphere,
  atmosphere,
  borders,
  heatmap.mesh,
  emojis.group,
  emojisLocal.group,
  cities.group,
  marker,
  tapMarker
);
marker.visible = false;
tapMarker.visible = false;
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
let forecastReady = false; // has the (lazy) daily forecast been merged into rawGlobal?
let forecastPending = false; // a forecast fetch is in flight

// Global emojis: keep every land grid point so the zoomed-out planet always has
// a generous, even scatter of comfort faces (decimating it left far-out views
// looking sparse). Center-clearing + constant on-screen sizing keep it readable.
function pickGlobalEmojis(points) {
  return points.filter((p) => isLand(p.lat, p.lon));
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
  // The dense local patch carries current-only data; for future days we paint
  // the coarse global forecast everywhere instead (so it stays consistent and we
  // never have to fetch daily for the patch). "Today" layers the detail on top.
  const useLocal = dayIndex === 0;
  const dLocal = useLocal ? applyProfile(rawLocal, profile, dayIndex) : [];
  heatmap.update(dGlobal, dLocal);

  emojis.update(applyProfile(emojiSubset, profile, dayIndex));
  if (useLocal && localEmojiSubset.length) {
    emojisLocal.update(applyProfile(localEmojiSubset, profile, dayIndex));
  }

  // Local points first so the denser data wins ties when hovering.
  decoratedAll = dLocal.concat(dGlobal);
}

// Merge a daily-forecast result (aligned to the global grid order) onto the
// current points: keep each point's own day-0 reading, fill days 1..n.
function mergeForecast(base, daily) {
  const n = Math.min(base.length, daily.length);
  for (let i = 0; i < n; i++) {
    const today = (base[i].days && base[i].days[0]) || base[i];
    base[i].days = [today, ...daily[i].days.slice(1)];
  }
}

// Lazily fetch the 3-day forecast the first time it's needed (or again after a
// Refresh). Cheap no-op if it's already loaded / in flight.
async function ensureForecast(force = false) {
  if ((forecastReady && !force) || forecastPending || !rawGlobal.length) return;
  forecastPending = true;
  try {
    const { points } = await fetchForecast(grid, { force });
    if (points.length && rawGlobal.length) {
      mergeForecast(rawGlobal, points);
      forecastReady = true;
      if (dayIndex > 0) restyle(); // we're already looking at a future day
    }
  } catch (err) {
    console.warn('[GudWeather] forecast load failed:', err.message);
  } finally {
    forecastPending = false;
  }
}

// ---- Data loading ---------------------------------------------------------
const loader = document.getElementById('loader');
const dataSourceEl = document.getElementById('dataSource');

let lastSource = null; // remember so the data-source line can be re-translated

function renderDataSource(source) {
  lastSource = source;
  if (!source) return;
  dataSourceEl.innerHTML = {
    loading: t('src.loading'),
    live: t('src.live'),
    cache: t('src.live') + t('src.cached'),
    demo: t('src.demo'),
    error: t('src.error'),
  }[source];
}

// Paint the globe immediately with a synthetic climate so the heatmap + emojis
// are there the instant the page opens, instead of waiting on the network. The
// real data quietly replaces it the moment loadWeather() resolves.
function firstPaint() {
  rawGlobal = syntheticWeather(grid);
  emojiSubset = pickGlobalEmojis(rawGlobal);
  emojis.build(applyProfile(emojiSubset, profile, dayIndex));
  restyle();
  loader.hidden = true;
}

async function loadWeather(force = false) {
  // The globe is already painted (firstPaint / previous data), so we never blank
  // it behind the full-screen loader — just show a tiny "updating…" note.
  if (!rawGlobal.length) {
    loader.hidden = false;
    loader.querySelector('.loader__text').textContent = t('loader');
  }
  renderDataSource('loading');
  try {
    const { points, source } = await fetchWeather(grid, { force });
    rawGlobal = points;
    forecastReady = false; // fresh current data — daily must be (re)merged
    emojiSubset = pickGlobalEmojis(points);

    // Build emoji sprites once (positions are fixed), then style for profile.
    emojis.build(applyProfile(emojiSubset, profile, dayIndex));
    restyle();

    renderDataSource(source);

    // If the user is already looking at a future day, pull the forecast now.
    if (dayIndex > 0) ensureForecast(force);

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
  // A small float above the surface — enough to read as a pin without drifting
  // off its spot as the globe tilts.
  marker.position.copy(latLonToVec3(lat, lon, GLOBE_RADIUS * 1.02));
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
// Reveal city dots + labels as soon as the user starts zooming in (this is also
// where auto-spin pauses, so labels never smear past on a spinning globe).
const LABELS_DIST = ZOOM_DETAIL_DIST;
let emojiOn = true; // master emoji toggle state
let focusRegion = null; // { lat, lon } the dense detail is currently loaded for
let cityKey = ''; // guards re-selecting city labels every frame
const centerRay = new THREE.Raycaster();
const CENTER = new THREE.Vector2(0, 0);
const _cdir = new THREE.Vector3(); // scratch: a city's world-space direction
const _ndc = new THREE.Vector3(); // scratch: a sprite projected to clip space
const _invWorld = new THREE.Quaternion(); // scratch: inverse of the world spin

// Cities ranked by importance once, up front. CITIES is population-sorted, so a
// city's index is its population rank; capitals get a big rank "bonus" so the
// world's capitals always surface first and regional cities fill in as you zoom.
const CAP_BONUS = 220;
const RANKED_CITIES = CITIES.map((c, i) => ({
  n: c[0],
  lat: c[1],
  lon: c[2],
  cap: !!c[3],
  imp: i - (c[3] ? CAP_BONUS : 0),
})).sort((a, b) => a.imp - b.imp);

function isZoomedIn() {
  return camera.position.length() < ZOOM_DETAIL_DIST;
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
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
// emoji density, centre-clearing and the city labels.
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
  // The dense patch is current-only, so it only shows on "Today".
  const showLocal = emojiOn && zoomed && rawLocal.length > 0 && dayIndex === 0;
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

  // Keep the centre of the view clear so the globe under your gaze is readable.
  if (emojis.group.visible) clearCenterEmojis(emojis);
  if (emojisLocal.group.visible) clearCenterEmojis(emojisLocal);

  updateCities(dist);
}

// Fade emojis that sit near the centre of the screen so whatever you're looking
// at is never hidden behind a face. A smooth ramp avoids any popping as you pan.
const CLEAR_IN = 0.13; // within this NDC radius of centre: fully cleared
const CLEAR_OUT = 0.27; // beyond this: fully opaque
function clearCenterEmojis(layer) {
  for (const s of layer.group.children) {
    if (!s.visible) continue;
    _ndc.copy(s.position).applyQuaternion(world.quaternion).project(camera);
    const r = Math.hypot(_ndc.x, _ndc.y);
    s.material.opacity = clamp((r - CLEAR_IN) / (CLEAR_OUT - CLEAR_IN), 0, 1);
  }
}

// The lat/lon at the centre of the screen (the point on the globe the camera
// faces), in the globe's own un-spun frame.
function viewCenterLatLon() {
  _invWorld.copy(world.quaternion).invert();
  _cdir.copy(camera.position).normalize().applyQuaternion(_invWorld);
  return vec3ToLatLon(_cdir);
}

// Choose which city dots + labels to show for the current view. Capitals rank
// first (so they're always shown), regional cities fill in as you zoom; labels
// are kept apart by a minimum angular separation so they never pile up. Driven
// by the centre of the view, so labels follow you anywhere — not just "home".
function updateCities(dist) {
  if (dist >= LABELS_DIST) {
    cities.group.visible = false;
    cityKey = '';
    return;
  }
  cities.group.visible = true;

  const camDir = camera.position.clone().normalize();
  // The globe's horizon (dot product) for this distance; only cities in front
  // of it are visible. Bias a touch inward so labels don't cling to the rim.
  const horizon = clamp(1 / dist + 0.05, 0.3, 0.97);

  // Zoom progress: 0 at the reveal distance, 1 fully zoomed in. More cities and
  // tighter spacing the closer you get, so detail grows smoothly.
  const p = clamp((LABELS_DIST - dist) / (LABELS_DIST - controls.minDistance), 0, 1);
  const budget = Math.round(lerp(10, 60, p));
  const minSep = lerp(7, 1.5, p); // degrees between kept labels
  const labelScale = clamp(dist * 0.0042, 0.0034, 0.0072);
  const dotScale = clamp(dist * 0.0026, 0.0021, 0.0044);

  // Re-select only when the view centre or zoom tier meaningfully changes;
  // otherwise keep sizes steady (cheap) and let the per-frame cull handle drift.
  const c = viewCenterLatLon();
  const key = `${Math.round(c.lat)},${Math.round(c.lon)},${budget},${minSep.toFixed(1)}`;
  if (key !== cityKey) {
    cityKey = key;
    const sel = [];
    for (const ct of RANKED_CITIES) {
      _cdir.copy(latLonToVec3(ct.lat, ct.lon, 1)).applyQuaternion(world.quaternion);
      if (_cdir.dot(camDir) < horizon) continue; // off-view / far side
      if (sel.some((s) => angDist(s, ct) < minSep)) continue; // too near a kept label
      sel.push(ct);
      if (sel.length >= budget) break;
    }
    cities.update(sel, labelScale, dotScale);
  } else {
    cities.setScale(labelScale, dotScale);
  }

  // Hide pairs that drift onto the far side between re-selections.
  cities.cull(camDir, world.quaternion, horizon - 0.05);
}

function angDist(a, b) {
  let dlon = Math.abs(a.lon - b.lon);
  if (dlon > 180) dlon = 360 - dlon;
  return Math.hypot(a.lat - b.lat, dlon);
}

// When zoomed in and the view has settled, load detail for whatever region is
// at the centre of the screen — so detail follows you anywhere, not just home.
const FOCUS_SNAP = 8; // degrees: snap patch centres to a grid for cache reuse
function snapTo(v, step) {
  return Math.round(v / step) * step;
}
function refreshFocusDetail() {
  if (!isZoomedIn() || dayIndex !== 0) return; // future days use the global field
  centerRay.setFromCamera(CENTER, camera);
  const hit = centerRay.intersectObject(baseSphere, false)[0];
  if (!hit) return;
  const local = world.worldToLocal(hit.point.clone());
  const c = vec3ToLatLon(local);
  // Snap the patch centre to a grid so nudging around a region reuses the same
  // cached patch instead of firing a fresh fetch for every small pan.
  const lat = snapTo(c.lat, FOCUS_SNAP);
  const lon = snapTo(c.lon, FOCUS_SNAP);
  if (focusRegion && angDist(focusRegion, { lat, lon }) < 1) return; // same cell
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
  // Pull the daily forecast the first time a future day is opened (it merges in
  // and re-renders when it lands; until then we gracefully show today's field).
  if (dayIndex > 0) ensureForecast();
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
let tapHideTimer = null;
let tipX = 0; // screen point the readout is anchored to
let tipY = 0;
let tapActive = false; // a touch reading (box + reticle) is currently shown

// Remember the screen point + arm the picker for it. The actual on-screen
// placement happens in positionTooltip(), once the box has real dimensions.
function aimTooltip(clientX, clientY) {
  pointer.x = (clientX / window.innerWidth) * 2 - 1;
  pointer.y = -(clientY / window.innerHeight) * 2 + 1;
  tipX = clientX;
  tipY = clientY;
  pointerOnScreen = true;
}

// Lay the (now-populated) readout beside its anchor point without letting it
// run off any edge: prefer the right of the point, flip to the left when it
// wouldn't fit (the old fixed right-offset got clipped near the right edge),
// and clamp vertically so it's always fully readable — important on phones.
function positionTooltip(x, y) {
  const pad = 8; // keep this far from the viewport edges
  const gap = 14; // breathing room between the anchor point and the box
  const w = tooltip.offsetWidth;
  const h = tooltip.offsetHeight;

  let left = x + gap;
  if (left + w > window.innerWidth - pad) left = x - gap - w; // flip to the left
  left = Math.max(pad, Math.min(left, window.innerWidth - w - pad));

  // Sit just below the point, flipping above when there isn't room — so the box
  // never lands on the tapped spot itself (and hides its reticle).
  let top = y + gap;
  if (top + h > window.innerHeight - pad) top = y - gap - h;
  top = Math.max(pad, Math.min(top, window.innerHeight - h - pad));

  tooltip.style.left = `${left}px`;
  tooltip.style.top = `${top}px`;
}

// Tear down the whole readout (box + tap reticle) in one place.
function hideReadout() {
  pointerOnScreen = false;
  tapActive = false;
  tooltip.hidden = true;
  tapMarker.visible = false;
}

// Drop the reticle on the globe at a screen point so the tap has a precise,
// geographic anchor. Lives on the world group, so it sticks to that spot as the
// globe turns. Returns false if the tap missed the planet.
function placeTapMarker(clientX, clientY) {
  pointer.x = (clientX / window.innerWidth) * 2 - 1;
  pointer.y = -(clientY / window.innerHeight) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
  const hit = raycaster.intersectObject(baseSphere, false)[0];
  if (!hit) {
    tapMarker.visible = false;
    return false;
  }
  const local = world.worldToLocal(hit.point.clone());
  const { lat, lon } = vec3ToLatLon(local);
  tapMarker.position.copy(latLonToVec3(lat, lon, GLOBE_RADIUS * 1.01));
  tapMarker.scale.setScalar(clamp(camera.position.length() * 0.016, 0.014, 0.028));
  tapMarker.visible = true;
  return true;
}

// Mouse: the tooltip simply tracks the cursor as it hovers the globe.
window.addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse') return; // touch is handled by tap, below
  aimTooltip(e.clientX, e.clientY);
});
window.addEventListener('pointerleave', () => {
  hideReadout();
});

// Touch: a tap (not a drag) reveals the readout where you pressed; it lingers a
// few seconds then fades. Dragging to spin/zoom never triggers it.
let touchStart = null;
window.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse' || e.target !== canvas) return; // ignore UI taps
  touchStart = { x: e.clientX, y: e.clientY };
  // The moment a finger lands to pan/zoom (or to re-tap), clear the old reading
  // so it never sits there obstructing the view mid-gesture.
  hideReadout();
});
window.addEventListener('pointerup', (e) => {
  if (e.pointerType === 'mouse' || !touchStart) return;
  const moved = Math.hypot(e.clientX - touchStart.x, e.clientY - touchStart.y);
  touchStart = null;
  if (moved > 12) return; // that was a drag to rotate, not a tap
  if (!placeTapMarker(e.clientX, e.clientY)) return; // tapped empty space
  aimTooltip(e.clientX, e.clientY);
  tapActive = true;
  clearTimeout(tapHideTimer);
  tapHideTimer = setTimeout(hideReadout, 4500);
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

  // Now the box has its real size, place it so it never spills off an edge.
  positionTooltip(tipX, tipY);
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
let wasZoomedIn = false; // tracks zoom-in transitions for the one-shot spin pause

function animate() {
  requestAnimationFrame(animate);
  const now = performance.now();
  const dt = now - prevFrame;
  prevFrame = now;

  if (flyAnim) flyAnim(now);
  // Hold the drift while a tap reading is on screen so its reticle (which sticks
  // to the globe) stays put under the readout box; resumes when it's dismissed.
  else if (spinning && !tapActive) world.rotation.y += 0.00035; // gentle drift

  // Ease rotation sensitivity with zoom: gentle drags up close, faster far out.
  const d = camera.position.length();
  controls.rotateSpeed = clamp(((d - controls.minDistance) / 5) * 0.5 + 0.1, 0.1, 0.6);
  controls.update();

  // Zooming in to inspect a region auto-pauses the spin *once*, on the moment
  // you cross into the zoomed-in view (region detail only loads while the view
  // is still). After that the spin button stays under your control — so you can
  // keep the globe turning even while located/zoomed in, and re-enabling it
  // sticks instead of being forced back off every frame.
  const zoomedNow = isZoomedIn();
  if (zoomedNow && !wasZoomedIn && spinning && !flyAnim) setSpinning(false);
  wasZoomedIn = zoomedNow;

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

// On phones, start with the control panel tucked away so the globe is the star.
if (window.matchMedia('(max-width: 560px)').matches) {
  panel.classList.add('panel--collapsed');
  panelShow.hidden = false;
}

firstPaint(); // instant synthetic globe — no waiting on the network
animate();
loadWeather().then(() => requestLocation());
