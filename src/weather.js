// weather.js
// Builds a grid of sample points over the globe and fills them with current
// weather from Open-Meteo (free, no API key, CORS-friendly). If the network
// is unavailable, it falls back to plausible synthetic weather so the globe is
// never empty.

const API = 'https://api.open-meteo.com/v1/forecast';

// Grid resolution. Coarser = fewer requests + faster; finer = smoother heatmap.
// ~420 points keeps a single burst under Open-Meteo's ~600 calls/minute limit.
export const LAT_STEP = 10; // degrees
export const LON_STEP = 12; // degrees
export const LAT_MIN = -58; // skip the deep south pole (no people, no data)
export const LAT_MAX = 80;
export const LON_COLS = Math.round(360 / LON_STEP);

// Cache live results in the browser so reloads don't re-hit the API.
const CACHE_PREFIX = 'gudweather:cache:v4'; // bumped: current + daily now split
const CACHE_TTL = 20 * 60 * 1000; // 20 min — weather barely moves faster

// Local (zoomed-in) grid: a dense patch around the user for country-level detail.
export const LOCAL_SPAN = 9; // degrees out from the centre in each direction
export const LOCAL_STEP = 1.5; // degrees between local samples

const CURRENT_VARS = [
  'temperature_2m',
  'relative_humidity_2m',
  'apparent_temperature',
  'wind_speed_10m',
  'surface_pressure',
  'weather_code',
  'is_day',
].join(',');

// Daily forecast for the 3-day slider (today / tomorrow / day after).
const DAILY_VARS = [
  'apparent_temperature_max',
  'apparent_temperature_min',
  'temperature_2m_max',
  'temperature_2m_min',
  'wind_speed_10m_max',
  'weather_code',
].join(',');

export const FORECAST_DAYS = 3;

/** Build the lat/lon sample grid. */
export function buildGrid() {
  const pts = [];
  for (let lat = LAT_MIN; lat <= LAT_MAX; lat += LAT_STEP) {
    // Pull longitude samples in toward the poles a touch so points don't bunch
    // up visually, but keep it simple: uniform spacing reads fine on a sphere.
    for (let lon = -180; lon < 180; lon += LON_STEP) {
      pts.push({ lat, lon });
    }
  }
  return pts;
}

/** Build a dense local grid centred on (lat, lon) for the zoomed-in view. */
export function buildLocalGrid(lat, lon, span = LOCAL_SPAN, step = LOCAL_STEP) {
  const pts = [];
  for (let dlat = -span; dlat <= span + 1e-6; dlat += step) {
    for (let dlon = -span; dlon <= span + 1e-6; dlon += step) {
      let la = lat + dlat;
      let lo = lon + dlon;
      la = Math.max(-89, Math.min(89, la));
      if (lo > 180) lo -= 360;
      if (lo < -180) lo += 360;
      pts.push({ lat: round(la), lon: round(lo) });
    }
  }
  return pts;
}

/**
 * Fetch *current* weather for the global grid (cached, with synthetic fallback).
 * The 3-day forecast is fetched separately and only on demand — see
 * fetchForecast — so the default load is smaller and paints faster.
 * @param {{force?: boolean}} opts  force=true skips the cache (Refresh button)
 * @returns {Promise<{points: object[], source: 'live'|'cache'|'demo'}>}
 */
export function fetchWeather(grid = buildGrid(), { force = false } = {}) {
  return fetchGrid(grid, `${CACHE_PREFIX}:global`, force, true, currentUrl, mapCurrent);
}

/**
 * Fetch *current* weather for a dense local grid around (lat, lon). No synthetic
 * fallback — if it can't load we simply skip the local detail layer.
 */
export function fetchLocalWeather(lat, lon, { force = false } = {}) {
  const grid = buildLocalGrid(lat, lon);
  const key = `${CACHE_PREFIX}:local:${lat.toFixed(1)}:${lon.toFixed(1)}`;
  return fetchGrid(grid, key, force, false, currentUrl, mapCurrent);
}

/**
 * Fetch the daily 3-day forecast for the global grid. Loaded lazily (only when
 * the user first opens a future day), so sessions that never use the forecast
 * never pay for it. Returns points carrying a `days` array (index 0 is the
 * daily aggregate for today; the caller keeps its own current reading for day 0).
 */
export function fetchForecast(grid = buildGrid(), { force = false } = {}) {
  return fetchGrid(grid, `${CACHE_PREFIX}:forecast`, force, false, dailyUrl, mapDaily);
}

async function fetchGrid(grid, cacheKey, force, allowSynthetic, urlFor, mapEntry) {
  if (!force) {
    const cached = readCache(cacheKey);
    if (cached) return { points: cached, source: 'cache' };
  }

  const timeout = new Promise((_, reject) =>
    setTimeout(() => reject(new Error('timeout')), 12000)
  );
  try {
    const points = await Promise.race([fetchLive(grid, urlFor, mapEntry), timeout]);
    writeCache(cacheKey, points);
    return { points, source: 'live' };
  } catch (err) {
    console.warn('[GudWeather] fetch failed:', err.message);
    const stale = readCache(cacheKey, true);
    if (stale) return { points: stale, source: 'cache' };
    if (allowSynthetic) return { points: synthetic(grid), source: 'demo' };
    return { points: [], source: 'demo' };
  }
}

function readCache(key, ignoreAge = false) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const { ts, points } = JSON.parse(raw);
    if (!ignoreAge && Date.now() - ts > CACHE_TTL) return null;
    return points;
  } catch {
    return null;
  }
}

function writeCache(key, points) {
  try {
    localStorage.setItem(key, JSON.stringify({ ts: Date.now(), points }));
  } catch {
    /* private mode / quota — caching is best-effort */
  }
}

// Open-Meteo takes comma-separated coordinate lists, so a whole batch of points
// rides in one request. Bigger batches = fewer round-trips; we cap per-call so
// the URL stays comfortably short. ~200 points keeps it well under any limit.
const MAX_PER_CALL = 200;

// Split a grid into as few *evenly sized* batches as the cap allows (even sizing
// avoids a tiny straggler request hanging off the end).
function batchify(grid) {
  const n = Math.max(1, Math.ceil(grid.length / MAX_PER_CALL));
  const per = Math.ceil(grid.length / n);
  const batches = [];
  for (let i = 0; i < grid.length; i += per) batches.push(grid.slice(i, i + per));
  return batches;
}

// Compact coordinate string (no forced trailing zeros) so more points fit per
// URL. Grid lats/lons are already whole/one-decimal degrees, so this is exact.
function coordList(batch, key) {
  return batch.map((p) => String(Math.round(p[key] * 100) / 100)).join(',');
}

const currentUrl = (lats, lons) =>
  `${API}?latitude=${lats}&longitude=${lons}&current=${CURRENT_VARS}&timezone=auto`;

const dailyUrl = (lats, lons) =>
  `${API}?latitude=${lats}&longitude=${lons}` +
  `&daily=${DAILY_VARS}&forecast_days=${FORECAST_DAYS}&timezone=auto`;

// Parse a single "current" entry into a point (day 0 only).
function mapCurrent(entry, base) {
  const c = entry.current || {};
  const today = {
    temp: c.temperature_2m,
    humidity: c.relative_humidity_2m,
    apparentTemp: c.apparent_temperature ?? c.temperature_2m,
    wind: c.wind_speed_10m,
    pressure: c.surface_pressure,
    weatherCode: c.weather_code,
    isDay: c.is_day === 1,
  };
  // days:[today] so the forecast slider gracefully falls back to today until
  // the (lazy) daily data arrives.
  return { lat: base.lat, lon: base.lon, ...today, days: [today] };
}

// Parse a single "daily" entry into a point carrying a `days` array. Future days
// use a daytime-weighted representative temperature from the max/min pair.
function mapDaily(entry, base) {
  const dy = entry.daily || {};
  const days = [];
  for (let k = 0; k < FORECAST_DAYS; k++) {
    days.push({
      temp: rep(dy.temperature_2m_max?.[k], dy.temperature_2m_min?.[k]),
      humidity: null,
      apparentTemp: rep(dy.apparent_temperature_max?.[k], dy.apparent_temperature_min?.[k]),
      wind: dy.wind_speed_10m_max?.[k],
      pressure: null,
      weatherCode: dy.weather_code?.[k],
      isDay: true,
    });
  }
  return { lat: base.lat, lon: base.lon, days };
}

async function fetchLive(grid, urlFor, mapEntry) {
  // Batches run in parallel; flatten preserves grid order across them.
  const results = await Promise.all(
    batchify(grid).map((batch) => fetchBatch(batch, urlFor, mapEntry))
  );
  const out = results.flat();
  if (!out.length) throw new Error('empty response');
  return out;
}

async function fetchBatch(batch, urlFor, mapEntry) {
  const url = urlFor(coordList(batch, 'lat'), coordList(batch, 'lon'));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    // A single coordinate returns an object; multiple return an array.
    const list = Array.isArray(data) ? data : [data];
    return list.map((entry, j) => mapEntry(entry, batch[j]));
  } finally {
    clearTimeout(timer);
  }
}

// ---- Synthetic fallback ---------------------------------------------------
// A toy climate model: warm at the equator, cold at the poles, a little hotter
// over continental longitudes, plus seasonal hemisphere tilt and noise. Good
// enough to make the visualisation feel alive when offline — and to paint the
// globe *instantly* on startup while the live data is still in flight.
export function syntheticWeather(grid = buildGrid()) {
  return synthetic(grid);
}

function synthetic(grid) {
  const month = new Date().getUTCMonth(); // 0..11
  // +1 in N-hemisphere summer (~July), -1 in winter.
  const seasonal = Math.cos(((month - 6) / 12) * Math.PI * 2);

  return grid.map((p) => {
    const latRad = (p.lat * Math.PI) / 180;
    // Base temperature by latitude.
    let temp = 30 - 55 * (Math.abs(p.lat) / 90);
    // Seasonal swing, opposite in each hemisphere, stronger at high latitudes.
    temp += seasonal * Math.sin(latRad) * 18 * -1;
    // Gentle continental warmth + wobble so it's not perfectly banded.
    temp += 6 * Math.sin((p.lon * Math.PI) / 45) * Math.cos(latRad);
    temp += (hash(p.lat, p.lon) - 0.5) * 8;

    const humidity = clamp(70 - Math.abs(p.lat) * 0.4 + (hash(p.lon, p.lat) - 0.5) * 40, 5, 100);
    const wind = clamp(4 + (hash(p.lat + 1, p.lon) ) * 22, 0, 40);
    const pressure = 1013 + (hash(p.lon + 3, p.lat) - 0.5) * 30;

    // Cheap apparent-temperature nudge: wind chill when cold, humid heat when hot.
    let apparent = temp;
    if (temp < 10) apparent -= wind * 0.2;
    if (temp > 24) apparent += (humidity - 50) * 0.06;

    // A weather code roughly tied to humidity/temperature.
    let code = 0;
    if (humidity > 80) code = temp < 0 ? 73 : 63;
    else if (humidity > 65) code = 3;
    else if (humidity > 50) code = 2;

    const today = {
      temp: round(temp),
      humidity: round(humidity),
      apparentTemp: round(apparent),
      wind: round(wind),
      pressure: round(pressure),
      weatherCode: code,
      isDay: true,
    };
    // Wiggle the next two days a few degrees so the slider visibly changes.
    const days = [today];
    for (let k = 1; k < FORECAST_DAYS; k++) {
      const dt = (hash(p.lat + k * 7, p.lon + k * 11) - 0.5) * 9;
      const tp = round(temp + dt);
      let ap = tp;
      if (tp < 10) ap -= wind * 0.2;
      if (tp > 24) ap += (humidity - 50) * 0.06;
      days.push({
        temp: tp,
        humidity: null,
        apparentTemp: round(ap),
        wind: round(wind),
        pressure: null,
        weatherCode: code,
        isDay: true,
      });
    }
    return { lat: p.lat, lon: p.lon, ...today, days };
  });
}

// Deterministic pseudo-random in [0,1) from two numbers.
function hash(a, b) {
  const x = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return x - Math.floor(x);
}
function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}
function round(v) {
  return Math.round(v * 10) / 10;
}
// Daytime-weighted representative value from a daily max/min pair.
function rep(mx, mn) {
  if (mx == null) return mn ?? null;
  if (mn == null) return mx;
  return round(0.62 * mx + 0.38 * mn);
}
