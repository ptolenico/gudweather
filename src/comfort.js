// comfort.js
// Turns raw weather readings into a single "comfort score" tuned to a person's
// tolerance for heat and cold, plus the colours and emojis used to draw it.

import { t } from './i18n.js';

// The score runs from -1 (miserably cold) through 0 (chef's kiss) to +1
// (miserably hot). Everything downstream — colour, emoji, legend — is derived
// from this one number so the whole globe restyles instantly when the sliders
// move, with no need to re-fetch anything.

const NEUTRAL_C = 21; // the universally "ahh, nice" apparent temperature

/**
 * @param {object} point  weather sample with at least { apparentTemp }
 * @param {object} profile { cold: 0..1, heat: 0..1 } tolerance levels
 * @returns {number} comfort score in [-1, 1]
 */
export function comfortScore(point, profile) {
  const t = point.apparentTemp;
  if (t == null || Number.isNaN(t)) return 0;

  // Higher tolerance => you stay comfy across a wider span of degrees before it
  // becomes unbearable. Low cold-tolerance starts hating life ~9°C below neutral;
  // a polar bear stays happy ~30°C below.
  const coldSpan = 12 + profile.cold * 18; // 12..30 °C below neutral
  const heatSpan = 9 + profile.heat * 16; //  9..25 °C above neutral

  if (t < NEUTRAL_C) {
    return -clamp((NEUTRAL_C - t) / coldSpan, 0, 1);
  }
  return clamp((t - NEUTRAL_C) / heatSpan, 0, 1);
}

// Comfort colour ramp: deep blue -> cyan -> green -> yellow -> orange -> red.
// Stops are placed on the [-1, 1] score axis.
const RAMP = [
  { s: -1.0, c: [0x35, 0x55, 0xff] }, // freezing blue
  { s: -0.55, c: [0x3a, 0xc7, 0xff] }, // chilly cyan
  { s: -0.2, c: [0x4a, 0xe0, 0xa6] }, // fresh teal
  { s: 0.0, c: [0x5e, 0xe0, 0x6a] }, // comfy green
  { s: 0.2, c: [0xe6, 0xe0, 0x4a] }, // warm yellow
  { s: 0.55, c: [0xff, 0x8a, 0x3c] }, // hot orange
  { s: 1.0, c: [0xff, 0x3b, 0x3b] }, // scorching red
];

/**
 * Map a comfort score to an [r,g,b] triple (0-255).
 */
export function scoreToRGB(score) {
  const s = clamp(score, -1, 1);
  for (let i = 0; i < RAMP.length - 1; i++) {
    const a = RAMP[i];
    const b = RAMP[i + 1];
    if (s >= a.s && s <= b.s) {
      const t = (s - a.s) / (b.s - a.s);
      return [
        Math.round(lerp(a.c[0], b.c[0], t)),
        Math.round(lerp(a.c[1], b.c[1], t)),
        Math.round(lerp(a.c[2], b.c[2], t)),
      ];
    }
  }
  return RAMP[RAMP.length - 1].c.slice();
}

export function scoreToCSS(score) {
  const [r, g, b] = scoreToRGB(score);
  return `rgb(${r}, ${g}, ${b})`;
}

// Inverse of the ramp: closest score for an [r,g,b] (used so the tooltip can
// turn a sampled heatmap pixel back into a comfort score → emoji/verdict).
const _rampLUT = [];
for (let i = 0; i <= 200; i++) {
  const s = -1 + i / 100;
  _rampLUT.push([s, scoreToRGB(s)]);
}
export function scoreFromRGB(r, g, b) {
  let best = 0;
  let bestD = Infinity;
  for (const [s, c] of _rampLUT) {
    const d = (c[0] - r) ** 2 + (c[1] - g) ** 2 + (c[2] - b) ** 2;
    if (d < bestD) {
      bestD = d;
      best = s;
    }
  }
  return best;
}

// WMO weather codes -> a "what's the sky doing" emoji, used in the tooltip.
// https://open-meteo.com/en/docs (weather_code table)
function conditionEmoji(code, isDay = true) {
  if (code == null) return isDay ? '☀️' : '🌙';
  if (code === 0) return isDay ? '☀️' : '🌙';
  if (code <= 2) return isDay ? '🌤️' : '🌙';
  if (code === 3) return '☁️';
  if (code <= 48) return '🌫️'; // fog
  if (code <= 57) return '🌦️'; // drizzle
  if (code <= 67) return '🌧️'; // rain
  if (code <= 77) return '🌨️'; // snow
  if (code <= 82) return '🌧️'; // rain showers
  if (code <= 86) return '🌨️'; // snow showers
  return '⛈️'; // thunderstorm
}

// The comfort emoji shown on the globe itself, chosen purely from the score so
// it tracks the user's tolerance profile.
export function comfortEmoji(score) {
  if (score <= -0.8) return '🥶';
  if (score <= -0.5) return '❄️';
  if (score <= -0.2) return '🧥';
  if (score < 0.2) return '😎';
  if (score < 0.5) return '😅';
  if (score < 0.8) return '🥵';
  return '🔥';
}

// A cheeky one-liner for the tooltip, translated to the current language.
export function comfortVerdict(score) {
  return t(verdictKey(score));
}

function verdictKey(score) {
  if (score <= -0.8) return 'verdict.glacial';
  if (score <= -0.5) return 'verdict.coat';
  if (score <= -0.2) return 'verdict.nippy';
  if (score < 0.2) return 'verdict.kiss';
  if (score < 0.5) return 'verdict.toasty';
  if (score < 0.8) return 'verdict.sweaty';
  return 'verdict.sun';
}

/**
 * Decorate a list of raw weather points with score/colour/emoji for a profile.
 * Pure function — returns new objects so the renderer can diff cheaply.
 */
export function applyProfile(points, profile, dayIndex = 0) {
  return points.map((p) => {
    // Pick the chosen forecast day (falls back to the point itself for old data).
    const d = (p.days && p.days[dayIndex]) || p;
    const score = comfortScore(d, profile);
    return {
      ...p,
      ...d, // surface this day's temp/humidity/etc for the tooltip
      score,
      rgb: scoreToRGB(score),
      emoji: comfortEmoji(score),
      sky: conditionEmoji(d.weatherCode, d.isDay),
      verdict: comfortVerdict(score),
    };
  });
}

export { conditionEmoji };

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}
function lerp(a, b, t) {
  return a + (b - a) * t;
}
