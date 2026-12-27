// field.js
// Turns scattered weather readings on a regular lat/lon grid into a smooth,
// continuous field. The heatmap and the tooltip both read from here, so the
// colour you see and the numbers you get always describe the same thing.
//
// Two rules keep the picture honest:
//   1. Interpolate the *readings*, then colour the result (never blend colours).
//   2. Every sample sits exactly at its own lat/lon.

// Coarse world grid. Grid spots are only fetched where they touch land.
export const GLOBAL_GRID = { lat0: -88, lon0: -180, dLat: 10, dLon: 12, rows: 18, cols: 30, wrap: true };

// Detail patch around whatever region is in view. Its spots fall on whole even
// degrees, so neighbouring patches (and the world grid) can share readings.
const LOCAL_STEP = 2; // degrees between samples
const LOCAL_SPAN = 8; // degrees out from the centre, each way
const FEATHER = 4; // degrees over which the patch melts into the world field
export const REGION_SNAP = 8; // patch centres snap to this many degrees

const VARS = ['apparentTemp', 'temp', 'humidity', 'wind', 'pressure'];

/** Grid definition of the detail patch covering (lat, lon). */
export function regionGrid(lat, lon) {
  const snap = (v) => Math.round(v / REGION_SNAP) * REGION_SNAP;
  const n = (LOCAL_SPAN * 2) / LOCAL_STEP + 1;
  return {
    lat0: clamp(snap(lat), -80, 80) - LOCAL_SPAN,
    lon0: wrapLon(snap(lon)) - LOCAL_SPAN,
    dLat: LOCAL_STEP,
    dLon: LOCAL_STEP,
    rows: n,
    cols: n,
    wrap: false,
  };
}

/**
 * The grid spots worth fetching: corners of every cell that contains land. The
 * heatmap is clipped to land, so open-ocean readings would never be seen, yet
 * the weather API charges for each one.
 * @param {{w:number, h:number, isLand:(x:number,y:number)=>boolean}} mask
 * @returns {{lat:number, lon:number, i:number}[]}  i = index into the grid
 */
export function landNodes(grid, mask) {
  const need = new Set();
  for (let y = 0; y < mask.h; y++) {
    const fy = (90 - ((y + 0.5) * 180) / mask.h - grid.lat0) / grid.dLat;
    if (!grid.wrap && (fy < 0 || fy > grid.rows - 1)) continue;
    const r = clamp(Math.floor(fy), 0, grid.rows - 2);
    for (let x = 0; x < mask.w; x++) {
      if (!mask.isLand(x, y)) continue;
      const fx = gridX(grid, -180 + ((x + 0.5) * 360) / mask.w);
      if (!grid.wrap && fx > grid.cols - 1) continue;
      const c = Math.floor(fx);
      const c2 = grid.wrap ? (c + 1) % grid.cols : Math.min(c + 1, grid.cols - 1);
      for (const row of [r, r + 1]) {
        need.add(row * grid.cols + c);
        need.add(row * grid.cols + c2);
      }
    }
  }

  const nodes = [];
  for (const i of [...need].sort((a, b) => a - b)) {
    const row = Math.floor(i / grid.cols);
    const col = i % grid.cols;
    const lat = grid.lat0 + row * grid.dLat;
    // Meridians converge toward the poles, so the world grid can skip columns
    // there without losing any real detail.
    const skip = !grid.wrap || Math.abs(lat) < 70 ? 1 : Math.abs(lat) < 84 ? 3 : 6;
    if (col % skip === 0) nodes.push({ lat, lon: wrapLon(grid.lon0 + col * grid.dLon), i });
  }
  return nodes;
}

/**
 * Build a field from readings.
 * @param {object} grid
 * @param {object[]} points  readings carrying their grid index `i`
 * @returns {object|null} null when there is nothing usable
 */
export function buildField(grid, points) {
  const at = new Array(grid.rows * grid.cols).fill(null);
  for (const p of points) if (p.apparentTemp != null) at[p.i] = p;
  const values = {};
  for (const v of VARS) values[v] = fillGaps(grid, at.map((p) => p?.[v] ?? NaN));
  return values.apparentTemp ? { grid, at, values } : null;
}

// Fill unfetched spots by relaxing them toward their neighbours, which gives the
// smoothest surface that still passes through every real reading.
function fillGaps(grid, vals) {
  const { rows, cols, wrap } = grid;
  const known = vals.map((v) => !Number.isNaN(v));
  const all = vals.filter((v, i) => known[i]);
  if (!all.length) return null;
  const overall = mean(all);
  for (let r = 0; r < rows; r++) {
    const start = r * cols;
    const inRow = vals.slice(start, start + cols).filter((v) => !Number.isNaN(v));
    const guess = inRow.length ? mean(inRow) : overall;
    for (let i = start; i < start + cols; i++) if (!known[i]) vals[i] = guess;
  }
  for (let pass = 0; pass < 60; pass++) {
    for (let i = 0; i < vals.length; i++) {
      if (known[i]) continue;
      const r = Math.floor(i / cols);
      const c = i % cols;
      let sum = 0;
      let n = 0;
      if (r > 0) (sum += vals[i - cols]), n++;
      if (r < rows - 1) (sum += vals[i + cols]), n++;
      if (c > 0 || wrap) (sum += vals[r * cols + ((c - 1 + cols) % cols)]), n++;
      if (c < cols - 1 || wrap) (sum += vals[r * cols + ((c + 1) % cols)]), n++;
      vals[i] = sum / n;
    }
  }
  return Float32Array.from(vals);
}

/**
 * Read the weather at any point: smooth values from the world field, melting
 * into the detail patch where there is one. Returns null out at sea, where the
 * closest spot was never fetched and there is nothing real to report.
 */
export function sampleFields(world, patch, lat, lon) {
  const w = patch ? patchWeight(patch.grid, lat, lon) : 0;
  const near = (w > 0 && nearest(patch, lat, lon)) || nearest(world, lat, lon);
  if (!near) return null;
  const out = { weatherCode: near.weatherCode, isDay: near.isDay };
  for (const v of VARS) {
    const a = world.values[v] && interpolate(world.grid, world.values[v], lat, lon);
    const b = w > 0 && patch.values[v] ? interpolate(patch.grid, patch.values[v], lat, lon) : a;
    out[v] = a == null ? null : a + (b - a) * w;
  }
  // Smooth curves can overshoot a touch; keep the readings physically possible.
  if (out.humidity != null) out.humidity = clamp(out.humidity, 0, 100);
  if (out.wind != null) out.wind = Math.max(0, out.wind);
  return out;
}

/** Feels-like temperature for every pixel of an equirectangular w × h image. */
export function rasterize(world, patch, w, h) {
  const { grid } = world;
  const vals = world.values.apparentTemp;
  const out = new Float32Array(w * h);

  // Stretch each grid row across all columns once, then blend rows downwards.
  const stretched = new Float32Array(grid.rows * w);
  for (let x = 0; x < w; x++) {
    const { idx, wt } = cubic(gridX(grid, -180 + ((x + 0.5) * 360) / w), grid.cols, grid.wrap);
    for (let r = 0; r < grid.rows; r++) {
      const o = r * grid.cols;
      stretched[r * w + x] =
        vals[o + idx[0]] * wt[0] + vals[o + idx[1]] * wt[1] + vals[o + idx[2]] * wt[2] + vals[o + idx[3]] * wt[3];
    }
  }
  for (let y = 0; y < h; y++) {
    const lat = 90 - ((y + 0.5) * 180) / h;
    const { idx, wt } = cubic((lat - grid.lat0) / grid.dLat, grid.rows, false);
    const [a, b, c, d] = idx.map((r) => r * w);
    for (let x = 0; x < w; x++) {
      out[y * w + x] =
        stretched[a + x] * wt[0] + stretched[b + x] * wt[1] + stretched[c + x] * wt[2] + stretched[d + x] * wt[3];
    }
  }

  if (patch) {
    const g = patch.grid;
    const top = Math.max(0, Math.floor(((90 - (g.lat0 + (g.rows - 1) * g.dLat)) / 180) * h));
    const bottom = Math.min(h - 1, Math.ceil(((90 - g.lat0) / 180) * h));
    const left = Math.floor(((g.lon0 + 180) / 360) * w);
    const span = Math.ceil((((g.cols - 1) * g.dLon) / 360) * w);
    for (let y = top; y <= bottom; y++) {
      const lat = 90 - ((y + 0.5) * 180) / h;
      for (let k = 0; k <= span; k++) {
        const x = (((left + k) % w) + w) % w; // wraps across the date line
        const lon = -180 + ((x + 0.5) * 360) / w;
        const m = patchWeight(g, lat, lon);
        if (m <= 0) continue;
        const o = y * w + x;
        out[o] += (interpolate(g, patch.values.apparentTemp, lat, lon) - out[o]) * m;
      }
    }
  }
  return out;
}

// ---- Helpers --------------------------------------------------------------

// Column position (fractional) of a longitude on a grid, handling the date line.
function gridX(grid, lon) {
  return ((((lon - grid.lon0) % 360) + 360) % 360) / grid.dLon;
}

// 0 outside the patch, easing up to 1 a few degrees inside its edge.
function patchWeight(grid, lat, lon) {
  const x = gridX(grid, lon) * grid.dLon;
  const y = lat - grid.lat0;
  const edge = Math.min(x, (grid.cols - 1) * grid.dLon - x, y, (grid.rows - 1) * grid.dLat - y);
  const t = clamp(edge / FEATHER, 0, 1);
  return t * t * (3 - 2 * t);
}

// The real reading at the closest grid spot, or null if it was never fetched.
function nearest(field, lat, lon) {
  const { grid, at } = field;
  const r = clamp(Math.round((lat - grid.lat0) / grid.dLat), 0, grid.rows - 1);
  let c = Math.round(gridX(grid, lon));
  c = grid.wrap ? c % grid.cols : clamp(c, 0, grid.cols - 1);
  // Polar rows of the world grid are thinned out, so look a little sideways.
  const reach = grid.wrap && Math.abs(lat) >= 65 ? 3 : 0;
  for (let k = 0; k <= reach; k++) {
    const p = at[r * grid.cols + ((c + k) % grid.cols)] || at[r * grid.cols + ((c - k + grid.cols) % grid.cols)];
    if (p) return p;
  }
  return null;
}

function interpolate(grid, vals, lat, lon) {
  const X = cubic(gridX(grid, lon), grid.cols, grid.wrap);
  const Y = cubic((lat - grid.lat0) / grid.dLat, grid.rows, false);
  let sum = 0;
  for (let j = 0; j < 4; j++) {
    const o = Y.idx[j] * grid.cols;
    for (let i = 0; i < 4; i++) sum += vals[o + X.idx[i]] * X.wt[i] * Y.wt[j];
  }
  return sum;
}

// Catmull-Rom: the four neighbours of position f along an axis, and their
// weights. Smooth, and exact at every sample.
function cubic(f, n, wrap) {
  if (!wrap) f = clamp(f, 0, n - 1);
  const i = Math.floor(f);
  const t = f - i;
  const t2 = t * t;
  const t3 = t2 * t;
  const at = (k) => (wrap ? (k + n) % n : clamp(k, 0, n - 1));
  return {
    idx: [at(i - 1), at(i), at(i + 1), at(i + 2)],
    wt: [
      (-t3 + 2 * t2 - t) / 2,
      (3 * t3 - 5 * t2 + 2) / 2,
      (-3 * t3 + 4 * t2 + t) / 2,
      (t3 - t2) / 2,
    ],
  };
}

export function wrapLon(lon) {
  return ((((lon + 180) % 360) + 360) % 360) - 180;
}
function mean(list) {
  return list.reduce((a, b) => a + b, 0) / list.length;
}
function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}
