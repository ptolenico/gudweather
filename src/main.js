// main.js — wires the scene, data and UI together.

import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

import { currentWeather, dailyWeather, syntheticWeather, rateLimitedUntil } from './weather.js';
import { GLOBAL_GRID, regionGrid, landNodes, buildField, sampleFields } from './field.js';
import {
  applyProfile,
  comfortScore,
  comfortEmoji,
  comfortVerdict,
  conditionEmoji,
  scoreToRGB,
} from './comfort.js';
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
  LAND,
  latLonToVec3,
  vec3ToLatLon,
  GLOBE_RADIUS,
} from './globe.js';
import CITIES from './cities.json'; // [name, lat, lon, isCapital], sorted by population

import { renderPresets, highlightPreset, matchPreset, toleranceWord } from './ui.js';
import {
  t,
  timeAgo,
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
controls.dampingFactor = 0.15; // a short glide, without lagging the finger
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
const worldNodes = landNodes(GLOBAL_GRID, LAND); // where we ask for weather
let current = []; // today's readings, one per world node
let daily = []; // multi-day outlook per world node (empty until it's needed)
let isDemo = true; // is `current` synthetic rather than real?
let updatedAt = 0; // age of the oldest reading in `current`

let region = null; // detail patch on show: { key, lat, lon, grid, points, field }
let regionWanted = ''; // key of the patch we last asked for
let worldField = null; // interpolated weather for the day on show

let profile = { cold: 0.4, heat: 0.4 };
let spinning = true;
let dayIndex = 0; // forecast day: 0 today, 1 tomorrow, 2 day after
let localStride = 3; // current decimation of the region emojis (zoom-driven)

// The day actually on the globe: a forecast day only once its data is here.
function shownDay() {
  return daily.length ? dayIndex : 0;
}

// World emojis: one per land reading, so the zoomed-out planet always has a
// generous, even scatter of comfort faces.
function styleWorldEmojis() {
  const day = shownDay();
  const points = day ? daily.map((p) => ({ ...p, ...p.days[day] })) : current;
  emojis.update(applyProfile(points.filter((p) => isLand(p.lat, p.lon)), profile));
}

// Region emojis: land readings decimated by `localStride` outwards from the
// middle of the patch (smaller stride = denser), so density follows the zoom.
function styleRegionEmojis() {
  if (!region) return;
  const { cols, rows } = region.grid;
  const onStride = (v, n) => (v - (n - 1) / 2) % localStride === 0;
  const points = region.points.filter(
    (p) =>
      onStride(p.i % cols, cols) &&
      onStride(Math.floor(p.i / cols), rows) &&
      isLand(p.lat, p.lon)
  );
  emojisLocal.update(applyProfile(points, profile));
}

// Repaint for the current tolerance profile.
function restyle() {
  heatmap.paint(profile);
  styleWorldEmojis();
  styleRegionEmojis();
}

// Rebuild the field after new readings or a change of day, then repaint.
function weatherChanged() {
  const day = shownDay();
  const points = day ? daily.map((p) => ({ i: p.i, ...p.days[day] })) : current;
  worldField = buildField(GLOBAL_GRID, points) || worldField;
  heatmap.setFields(worldField, regionField());
  restyle();
  renderDataSource();
}

// The detail patch holds current readings only, so forecast days use the world
// field everywhere.
function regionField() {
  return shownDay() === 0 && region ? region.field : null;
}

function weatherAt(lat, lon) {
  return sampleFields(worldField, regionField(), lat, lon);
}

// ---- Data loading ---------------------------------------------------------
const MINUTE = 60 * 1000;
const REFRESH_EVERY = 20 * MINUTE; // Open-Meteo itself updates every 15 min
const MIN_AGE = 5 * MINUTE; // asking again sooner only burns the daily quota
const FORECAST_AGE = 60 * MINUTE;

const loader = document.getElementById('loader');
const dataSourceEl = document.getElementById('dataSource');

let loading = false;
let loadFailed = false; // did the latest attempt to refresh fail?
let failures = 0; // failed attempts in a row
let nextLoad = Infinity; // when to refresh on our own
let forecastLoading = false;
let forecastFailed = false;
let nextForecastTry = 0;

// One line that says plainly where the numbers come from and how old they are.
function renderDataSource() {
  const when = (key) => t(key).replace('{when}', timeAgo(updatedAt));
  let text;
  if (loading) text = t('src.loading');
  else if (isDemo) text = t('src.demo');
  else if (dayIndex > 0 && forecastLoading) text = t('src.fcLoading');
  else if (dayIndex > 0 && !daily.length && forecastFailed) text = t('src.fcError');
  else if (loadFailed && Date.now() - updatedAt > REFRESH_EVERY) text = when('src.stale');
  else text = `${t('src.live')} · ${when('src.updated')}`;
  dataSourceEl.innerHTML = text;
}

// Paint the globe before the network answers: with the last real weather this
// browser saw, or else a synthetic climate (labelled as demo data).
function firstPaint() {
  const known = currentWeather.peek(worldNodes);
  if (known.complete) {
    current = known.points;
    updatedAt = known.updatedAt;
    isDemo = false;
  } else {
    current = syntheticWeather(worldNodes);
    daily = current; // the stand-in climate covers the forecast days too
  }
  weatherChanged();
  loader.hidden = true;
}

// Bring the world up to date, re-fetching readings older than maxAge.
async function loadWeather(maxAge) {
  if (loading) return;
  loading = true;
  renderDataSource();
  try {
    const fresh = await currentWeather.load(worldNodes, maxAge);
    current = fresh.points;
    updatedAt = fresh.updatedAt;
    if (isDemo) daily = []; // drop the synthetic forecast along with the rest
    isDemo = false;
    loadFailed = false;
    failures = 0;
    nextLoad = Math.max(updatedAt + REFRESH_EVERY, Date.now() + MINUTE);
  } catch (err) {
    console.warn('[GudWeather] weather load failed:', err.message);
    loadFailed = true;
    if (Date.now() < rateLimitedUntil()) {
      nextLoad = rateLimitedUntil(); // the API told us when it's worth retrying
    } else {
      nextLoad = Date.now() + Math.min(15, 2 ** failures++) * MINUTE;
    }
  }
  loading = false;
  weatherChanged();
  if (loadFailed) return;
  if (dayIndex > 0) loadForecast();
  // Refresh the detail patch too, unless a different one is already on its way.
  if (region && region.key === regionWanted) loadRegion(region.lat, region.lon, maxAge);
}

// The multi-day outlook is only fetched once a future day is opened.
async function loadForecast() {
  if (forecastLoading || isDemo) return;
  forecastLoading = true;
  renderDataSource();
  try {
    daily = (await dailyWeather.load(worldNodes, FORECAST_AGE)).points;
    forecastFailed = false;
  } catch (err) {
    console.warn('[GudWeather] forecast load failed:', err.message);
    forecastFailed = true;
    nextForecastTry = Math.max(rateLimitedUntil(), Date.now() + MINUTE);
  }
  forecastLoading = false;
  weatherChanged();
}

// Fetch + show the detail patch covering a spot. No-op if it's already there,
// unless maxAge says its readings are due a refresh.
async function loadRegion(lat, lon, maxAge = null) {
  if (isDemo) return; // never mix real detail into a made-up world
  const grid = regionGrid(lat, lon);
  const key = `${grid.lat0},${grid.lon0}`;
  if (maxAge == null && key === regionWanted) return;
  regionWanted = key;
  const nodes = landNodes(grid, LAND);
  if (!nodes.length) return; // open ocean: nothing to show
  try {
    const { points } = await currentWeather.load(nodes, maxAge ?? REFRESH_EVERY);
    if (key !== regionWanted) return; // the view has moved on; a newer patch wins
    const field = buildField(grid, points);
    if (field) region = { key, lat, lon, grid, points, field };
    weatherChanged();
  } catch (err) {
    console.warn('[GudWeather] region detail failed:', err.message);
    if (key === regionWanted) regionWanted = ''; // so the next check tries again
  }
}

// Keep an open page current: refresh when due, but only while someone's looking.
function keepFresh() {
  if (document.visibilityState !== 'visible') return;
  const now = Date.now();
  if (now >= nextLoad) loadWeather(MIN_AGE);
  else if (dayIndex > 0 && forecastFailed && now >= nextForecastTry) loadForecast();
  else if (!regionWanted && !spinning && now >= rateLimitedUntil()) refreshFocusDetail();
  renderDataSource(); // keeps "updated … ago" ticking
}
setInterval(keepFresh, 15 * 1000);
document.addEventListener('visibilitychange', keepFresh);
window.addEventListener('online', () => {
  if (loadFailed) nextLoad = Math.min(nextLoad, Math.max(rateLimitedUntil(), Date.now()));
  keepFresh();
});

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
  // A small float above the surface — enough to read as a pin without drifting
  // off its spot as the globe tilts.
  marker.position.copy(latLonToVec3(lat, lon, GLOBE_RADIUS * 1.02));
  marker.visible = true;
  flyToLatLon(lat, lon);
  loadRegion(lat, lon);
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
let cityKey = ''; // guards re-selecting city labels every frame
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
  if (dist > 2.2) return 4;
  if (dist > 1.7) return 3;
  return 2;
}

// The largest a sprite floating at `radius` may be without looming on screen:
// close to the ground, what matters is the distance to the sprite itself.
function nearCap(screenSize, radius) {
  return screenSize * Math.max(0.01, camera.position.length() - radius);
}

// One place that reconciles every zoom-dependent layer each frame: which emoji
// layer is visible, how big sprites are (steady on-screen size), the region
// emoji density, centre-clearing and the city labels.
function applyZoomLOD() {
  const dist = camera.position.length();
  const zoomed = isZoomedIn();

  // Scale sprites with distance so their on-screen size stays roughly constant
  // (and modest — big emojis up close were overwhelming).
  const emScale = Math.min(clamp(dist * 0.013, 0.012, 0.05), nearCap(0.035, 1.05));
  emojis.setScale(emScale);
  emojisLocal.setScale(emScale);
  marker.scale.setScalar(Math.min(clamp(dist * 0.012, 0.011, 0.02), nearCap(0.03, 1.02)));

  // Prefer the dense region layer when zoomed in; fall back to the coarse
  // global emojis when zoomed out or while the region detail is still loading.
  // The dense patch is current-only, so it only shows on "Today".
  const showLocal = emojiOn && zoomed && !!region && shownDay() === 0;
  emojisLocal.group.visible = showLocal;
  emojis.group.visible = emojiOn && !showLocal;

  // Graduate region emoji density as zoom changes.
  if (showLocal) {
    const s = strideFor(dist);
    if (s !== localStride) {
      localStride = s;
      styleRegionEmojis();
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
  const labelScale = Math.min(clamp(dist * 0.0042, 0.0034, 0.0072), nearCap(0.012, 1));
  const dotScale = Math.min(clamp(dist * 0.0026, 0.0021, 0.0044), nearCap(0.0074, 1));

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
function refreshFocusDetail() {
  if (!isZoomedIn() || dayIndex !== 0) return; // future days use the world field
  const c = viewCenterLatLon();
  loadRegion(c.lat, c.lon);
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
    restyle();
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

document.getElementById('refresh').addEventListener('click', () => loadWeather(MIN_AGE));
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
  if (dayIndex > 0) loadForecast();
  weatherChanged(); // shows today's weather until the forecast has landed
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
  renderDataSource();
  setSpinning(spinning); // re-translate the floating spin button label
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
// globe turns. Returns false if there's nothing to read there (space, open sea).
function placeTapMarker(clientX, clientY) {
  pointer.x = (clientX / window.innerWidth) * 2 - 1;
  pointer.y = -(clientY / window.innerHeight) * 2 + 1;
  const spot = pointedLatLon();
  if (!spot || !weatherAt(spot.lat, spot.lon)) return false;
  const { lat, lon } = spot;
  tapMarker.position.copy(latLonToVec3(lat, lon, GLOBE_RADIUS * 1.01));
  tapMarker.scale.setScalar(
    Math.min(clamp(camera.position.length() * 0.016, 0.014, 0.028), nearCap(0.045, 1.01))
  );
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
  if (!placeTapMarker(e.clientX, e.clientY)) return; // nothing to read there
  aimTooltip(e.clientX, e.clientY);
  tapActive = true;
  clearTimeout(tapHideTimer);
  tapHideTimer = setTimeout(hideReadout, 4500);
});

// The spot on the globe under the pointer, or null if it's off the planet.
function pointedLatLon() {
  raycaster.setFromCamera(pointer, camera);
  const hit = raycaster.intersectObject(baseSphere, false)[0];
  // Bring the hit point back into the (rotating) world's local space.
  return hit ? vec3ToLatLon(world.worldToLocal(hit.point.clone())) : null;
}

function updateTooltip() {
  const spot = pointerOnScreen ? pointedLatLon() : null;
  const p = spot && weatherAt(spot.lat, spot.lon);
  if (!p) {
    tooltip.hidden = true;
    return;
  }

  // Same field, same formula as the heatmap — so the colour, the verdict and
  // the numbers can't contradict each other.
  const score = comfortScore(p, profile);
  const day = t(['day.today', 'day.tomorrow', 'day.after'][shownDay()]);

  tooltip.hidden = false;
  tooltip.innerHTML = `
    <div class="tt__day">${day}${isDemo ? ` · ${t('tt.demo')}` : ''}</div>
    <div class="tt__head"><span class="tt__swatch" style="background:rgb(${scoreToRGB(score)})"></span><span class="tt__emoji">${comfortEmoji(score)}</span> <span class="tt__sky">${conditionEmoji(p.weatherCode, p.isDay)}</span></div>
    <div class="tt__verdict">${comfortVerdict(score)}</div>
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

// ---- Render loop ----------------------------------------------------------
const lastCamPos = new THREE.Vector3();
let stillMs = 0;
let focusChecked = false;
let prevFrame = performance.now();
let wasZoomedIn = false; // tracks zoom-in transitions for the one-shot spin pause

function animate() {
  requestAnimationFrame(animate);
  const now = performance.now();
  const dt = Math.min(100, now - prevFrame); // no leaps after a background tab
  prevFrame = now;

  if (flyAnim) flyAnim(now);
  // Hold the drift while a tap reading is on screen so its reticle (which sticks
  // to the globe) stays put under the readout box; resumes when it's dismissed.
  else if (spinning && !tapActive) world.rotation.y += 0.000021 * dt; // gentle drift

  // Make the ground keep pace with the finger at every zoom level: a drag of one
  // screen height turns the globe by exactly the stretch of surface on screen.
  const altitude = camera.position.length() - GLOBE_RADIUS;
  const visible = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * altitude;
  controls.rotateSpeed = visible / (2 * Math.PI);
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
  if (moved < 0.0005 * altitude && !spinning && !flyAnim) {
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

firstPaint(); // instant globe — no waiting on the network
animate();
loadWeather(REFRESH_EVERY).then(() => requestLocation());
