// weather.js
// Fetches weather readings from Open-Meteo (free, no API key, CORS-friendly) and
// remembers them per location, so nothing is requested twice while still fresh.
// A synthetic climate stands in when there is no real data at all.

const API = 'https://api.open-meteo.com/v1/forecast';

// Open-Meteo's free tier allows 600 calls/minute, 5,000/hour and 10,000/day, and
// counts every *location* as (at least) one call however many share a request.
// So the number of grid spots is what matters, not the number of requests.
const MAX_PER_REQUEST = 400; // keeps the URL comfortably short

const TIMEOUT = 20 * 1000;
const FORGET_AFTER = 48 * 60 * 60 * 1000;

const CURRENT_VARS = [
  'temperature_2m',
  'relative_humidity_2m',
  'apparent_temperature',
  'wind_speed_10m',
  'surface_pressure',
  'weather_code',
  'is_day',
].join(',');

const DAILY_VARS = [
  'apparent_temperature_max',
  'apparent_temperature_min',
  'temperature_2m_max',
  'temperature_2m_min',
  'wind_speed_10m_max',
  'weather_code',
].join(',');

const FORECAST_DAYS = 3;

/** Readings right now: one object per location. */
export const currentWeather = createStore('current', `current=${CURRENT_VARS}`, (entry) => {
  const c = entry.current || {};
  return {
    temp: c.temperature_2m,
    humidity: c.relative_humidity_2m,
    apparentTemp: c.apparent_temperature ?? c.temperature_2m,
    wind: c.wind_speed_10m,
    pressure: c.surface_pressure,
    weatherCode: c.weather_code,
    isDay: c.is_day === 1,
  };
});

/** Three-day outlook: one { days: [today, tomorrow, day after] } per location. */
export const dailyWeather = createStore(
  'daily',
  `daily=${DAILY_VARS}&forecast_days=${FORECAST_DAYS}`,
  (entry) => {
    const d = entry.daily || {};
    const days = [];
    for (let k = 0; k < FORECAST_DAYS; k++) {
      days.push({
        temp: daytime(d.temperature_2m_max?.[k], d.temperature_2m_min?.[k]),
        humidity: null,
        apparentTemp: daytime(d.apparent_temperature_max?.[k], d.apparent_temperature_min?.[k]),
        wind: d.wind_speed_10m_max?.[k],
        pressure: null,
        weatherCode: d.weather_code?.[k],
        isDay: true,
      });
    }
    return { days };
  }
);

// When the API says we're over a limit, hold every request until this time:
// asking again sooner can't succeed.
let blockedUntil = 0;
export function rateLimitedUntil() {
  return blockedUntil;
}

function createStore(name, query, parse) {
  const storageKey = `gudweather:v5:${name}`;
  const known = new Map(readStorage(storageKey)); // "lat,lon" -> { ts, data }
  const keyOf = (n) => `${n.lat},${n.lon}`;

  /**
   * What we already know about these spots, however old.
   * @returns {{points: object[], updatedAt: number, complete: boolean}}
   *          updatedAt is the age of the *oldest* reading, so it never flatters.
   */
  function peek(nodes) {
    const points = [];
    let updatedAt = Infinity;
    for (const n of nodes) {
      const hit = known.get(keyOf(n));
      if (!hit) continue;
      points.push({ ...n, ...hit.data });
      updatedAt = Math.min(updatedAt, hit.ts);
    }
    return { points, updatedAt, complete: nodes.length > 0 && points.length === nodes.length };
  }

  /** Fetch whichever spots are missing or older than maxAge, then peek(). */
  async function load(nodes, maxAge) {
    const now = Date.now();
    const need = nodes.filter((n) => !(now - known.get(keyOf(n))?.ts < maxAge));
    if (need.length) {
      if (now < blockedUntil) throw new Error('rate limited, waiting');
      for (let i = 0; i < need.length; i += MAX_PER_REQUEST) {
        const batch = need.slice(i, i + MAX_PER_REQUEST);
        const entries = await request(batch, query);
        const ts = Date.now();
        batch.forEach((n, k) => known.set(keyOf(n), { ts, data: parse(entries[k]) }));
      }
      for (const [k, v] of known) if (Date.now() - v.ts > FORGET_AFTER) known.delete(k);
      writeStorage(storageKey, [...known]);
    }
    return peek(nodes);
  }

  return { peek, load };
}

async function request(batch, query) {
  const list = (key) => batch.map((n) => n[key]).join(',');
  const url = `${API}?latitude=${list('lat')}&longitude=${list('lon')}&${query}&timezone=auto`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT);
  try {
    const res = await fetch(url, { signal: controller.signal, cache: 'no-store' });
    if (!res.ok) {
      const { reason = '' } = await res.json().catch(() => ({}));
      if (res.status === 429) blockedUntil = Date.now() + limitPause(reason);
      throw new Error(`HTTP ${res.status} ${reason}`);
    }
    const data = await res.json();
    // A single coordinate returns an object; several return an array.
    const entries = Array.isArray(data) ? data : [data];
    if (entries.length !== batch.length) throw new Error('unexpected response size');
    return entries;
  } finally {
    clearTimeout(timer);
  }
}

// How long to hold off, going by which limit the API says we hit.
function limitPause(reason) {
  const minute = 60 * 1000;
  if (/daily/i.test(reason)) return 60 * minute;
  if (/hourly/i.test(reason)) return 15 * minute;
  return minute + 5000;
}

// ---- Browser storage (best effort: private mode / quota may refuse) --------
function readStorage(key) {
  try {
    // Drop entries left behind by older versions of the app.
    for (const k of Object.keys(localStorage)) {
      if (k.startsWith('gudweather:cache:')) localStorage.removeItem(k);
    }
    return JSON.parse(localStorage.getItem(key)) || [];
  } catch {
    return [];
  }
}
function writeStorage(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* fine — we just fetch again next time */
  }
}

// ---- Synthetic stand-in ----------------------------------------------------
// A toy climate: warm at the equator, cold at the poles, seasons that follow the
// calendar, and a little noise. Only used until real data arrives, or when none
// can be had — and always labelled as demo data in the UI.
export function syntheticWeather(nodes) {
  const month = new Date().getUTCMonth(); // 0..11
  // +1 at the height of northern summer (July), -1 in January.
  const season = Math.cos(((month - 6) / 12) * Math.PI * 2);

  return nodes.map((p) => {
    const latRad = (p.lat * Math.PI) / 180;
    let temp = 30 - 55 * (Math.abs(p.lat) / 90);
    temp += season * Math.sin(latRad) * 18; // sin flips sign with the hemisphere
    temp += 6 * Math.sin((p.lon * Math.PI) / 45) * Math.cos(latRad);
    temp += (hash(p.lat, p.lon) - 0.5) * 8;

    const humidity = clamp(70 - Math.abs(p.lat) * 0.4 + (hash(p.lon, p.lat) - 0.5) * 40, 5, 100);
    const wind = 4 + hash(p.lat + 1, p.lon) * 22;
    const pressure = 1013 + (hash(p.lon + 3, p.lat) - 0.5) * 30;

    const days = [];
    for (let k = 0; k < FORECAST_DAYS; k++) {
      const t = temp + (k ? (hash(p.lat + k * 7, p.lon + k * 11) - 0.5) * 9 : 0);
      // Cheap apparent temperature: wind chill when cold, humid heat when hot.
      let apparentTemp = t;
      if (t < 10) apparentTemp -= wind * 0.2;
      if (t > 24) apparentTemp += (humidity - 50) * 0.06;
      let weatherCode = 0;
      if (humidity > 80) weatherCode = t < 0 ? 73 : 63;
      else if (humidity > 65) weatherCode = 3;
      else if (humidity > 50) weatherCode = 2;
      days.push({ temp: t, humidity, apparentTemp, wind, pressure, weatherCode, isDay: true });
    }
    return { ...p, ...days[0], days };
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
// Daytime-weighted representative value from a daily max/min pair.
function daytime(max, min) {
  if (max == null) return min ?? null;
  if (min == null) return max;
  return 0.62 * max + 0.38 * min;
}
