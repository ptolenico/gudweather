# 🌍 GudWeather

A playful 3D globe that mashes **all** the open weather data — temperature,
humidity, wind, pressure — into a single **comfort index**, then paints it on
the planet as a heatmap with emojis. Tell it how much heat and cold *you* can
handle, and the whole world recolours to match your vibe.

![made with three.js](https://img.shields.io/badge/three.js-r169-black) ![data: Open-Meteo](https://img.shields.io/badge/data-Open--Meteo-blue)

## What it does

- **One comfort number.** Every grid point on Earth gets a score from
  `-1` (miserably cold 🥶) through `0` (chef's kiss 😎) to `+1` (scorching 🔥).
  It's built on *apparent temperature*, which already folds in humidity and
  wind, so the index reflects how it actually *feels* outside.
- **Tune it to you.** Two sliders — **Cold tolerance** and **Heat tolerance** —
  widen or shrink your comfortable band. A 🐧 Penguin and a 🦎 Lizard see two
  completely different planets. One-tap critter presets included.
- **See it.** A blue→green→red heatmap wraps the globe, with comfort emojis
  floating over each region. The planet paints **instantly** from a synthetic
  climate while the live data streams in, so it's never blank. Emojis fade out
  of the centre of view so you can read whatever you're looking at, and they
  scale to a steady on-screen size as you zoom.
- **Cities, decluttered.** Places are marked with a dot and a label tucked to
  its upper-right (never on top of the dot). Capitals show first and regional
  cities fill in as you zoom, kept spaced apart so labels never pile up.
- **Hover or tap** anywhere for the full readout (feels-like, actual temp,
  humidity, wind, pressure) and a cheeky verdict.
- **Toggles** for the emoji layer and auto-spin.
- **Works on phones.** Touch to spin, pinch to zoom, tap to inspect; the
  controls collapse into a tidy bottom sheet on small screens.

## Run it

```bash
npm install
npm run dev      # open the printed localhost URL
```

Build for production:

```bash
npm run build    # outputs to dist/
npm run preview
```

## How it works

| File | Responsibility |
| --- | --- |
| `src/weather.js` | Fetches readings from [Open-Meteo](https://open-meteo.com) (free, no API key) and remembers them per location. Falls back to a synthetic toy-climate, labelled as demo data, so the globe is never empty. |
| `src/field.js` | Picks which grid spots to fetch (only those touching land) and interpolates the readings into the smooth field that both the heatmap and the tooltip read from. |
| `src/comfort.js` | The brains: turns readings + your tolerance profile into a comfort score, colour ramp, and emoji. Pure functions, so moving a slider restyles instantly with no re-fetch. |
| `src/globe.js` | Three.js scene pieces: the planet, coastlines (from `world-atlas`), the equirectangular heatmap canvas, emoji sprites, atmosphere glow and stars. |
| `src/ui.js` | Personality presets and small DOM helpers. |
| `src/main.js` | Wires scene + data + UI together, plus hover picking and the render loop. |

### The comfort model

Comfort is measured against a neutral apparent temperature of **21 °C**. Your
tolerance sliders set how many degrees you can drift before it becomes
unbearable:

- Cold span: `12 + cold × 18` °C below neutral
- Heat span: `9 + heat × 16` °C above neutral

So a high cold-tolerance polar bear stays happy ~30 °C below neutral, while a
low-tolerance human starts shivering ~9 °C below. Tweak the constants in
`src/comfort.js` to taste.

## Notes

- No API key required. Open-Meteo's free tier allows 600 calls a minute and
  10,000 a day per visitor, and counts **every location** as a call. The world
  takes about 370, and each region you zoom into up to 81 more.
- Weather refreshes itself every 20 minutes while the page is visible. If the API
  says no, the last real data stays up with its age shown, and it tries again.
- Data is fetched **in your browser**, so it works wherever you host the static
  build (GitHub Pages, Netlify, etc.). `base: './'` is set for sub-path hosting.

---

Weather data © [Open-Meteo](https://open-meteo.com) · Map shapes from
[world-atlas](https://github.com/topojson/world-atlas) (Natural Earth).
