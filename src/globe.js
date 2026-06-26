// globe.js
// All the Three.js scene furniture: the planet, coastlines, the comfort
// heatmap painted onto an equirectangular canvas, floating emoji sprites,
// an atmosphere glow and a starfield.

import * as THREE from 'three';
import { mesh, feature } from 'topojson-client';
import worldTopo from 'world-atlas/countries-50m.json';
import { LAT_MIN, LAT_STEP, LON_COLS } from './weather.js';

const DEG2RAD = Math.PI / 180;
export const GLOBE_RADIUS = 1;
const COUNTRIES = worldTopo.objects.countries;

// Convert lat/lon to a point on the sphere. This MUST match the equirectangular
// canvas mapping used by the heatmap (pixelX = (lon+180)/360, pixelY = (90-lat)/180)
// so coastlines, heatmap and emojis all line up.
export function latLonToVec3(lat, lon, radius = GLOBE_RADIUS) {
  const theta = (90 - lat) * DEG2RAD; // polar angle from +Y
  const phi = (lon + 180) * DEG2RAD; // around the equator
  return new THREE.Vector3(
    -radius * Math.cos(phi) * Math.sin(theta),
    radius * Math.cos(theta),
    radius * Math.sin(phi) * Math.sin(theta)
  );
}

// Inverse: a point on the sphere back to lat/lon (for hover picking).
export function vec3ToLatLon(v) {
  const r = v.length();
  const lat = 90 - Math.acos(v.y / r) / DEG2RAD;
  let lon = Math.atan2(v.z, -v.x) / DEG2RAD - 180;
  if (lon < -180) lon += 360;
  if (lon >= 180) lon -= 360;
  return { lat, lon };
}

export function createBaseSphere() {
  const geo = new THREE.SphereGeometry(GLOBE_RADIUS, 96, 96);
  // Ocean blue — land gets painted over the top by the (land-masked) heatmap.
  const mat = new THREE.MeshPhongMaterial({
    color: 0x16467e,
    emissive: 0x0a1f3e,
    shininess: 18,
    specular: 0x2c5a8c,
  });
  const meshObj = new THREE.Mesh(geo, mat);
  meshObj.name = 'baseSphere';
  return meshObj;
}

export function createAtmosphere() {
  const geo = new THREE.SphereGeometry(GLOBE_RADIUS * 1.18, 64, 64);
  const mat = new THREE.MeshBasicMaterial({
    color: 0x4aa3ff,
    transparent: true,
    opacity: 0.12,
    side: THREE.BackSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  return new THREE.Mesh(geo, mat);
}

// Build a LineSegments object from a GeoJSON MultiLineString at a given radius.
function linesFromGeo(multiLine, radius, color, opacity) {
  const positions = [];
  for (const line of multiLine.coordinates) {
    for (let i = 0; i < line.length - 1; i++) {
      const a = latLonToVec3(line[i][1], line[i][0], radius);
      const b = latLonToVec3(line[i + 1][1], line[i + 1][0], radius);
      positions.push(a.x, a.y, a.z, b.x, b.y, b.z);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity });
  return new THREE.LineSegments(geo, mat);
}

// Coastlines + internal country borders. Dark ink lines read cleanly against
// both the blue ocean and the bright comfort colours on land.
export function createBorders() {
  const group = new THREE.Group();
  // mesh filter: a===b selects arcs touching a single polygon (i.e. coastline),
  // a!==b selects shared arcs (i.e. borders between two countries).
  const coast = mesh(worldTopo, COUNTRIES, (a, b) => a === b);
  const inner = mesh(worldTopo, COUNTRIES, (a, b) => a !== b);
  // Draw the lines at the *same* radius as the heatmap sphere. Because the
  // heatmap doesn't write depth, coincident lines render cleanly on top of it
  // (no z-fighting) while the opaque base sphere still hides the far side. Same
  // radius = the borders and the heatmap can't parallax apart at any angle.
  const coastLine = linesFromGeo(coast, GLOBE_RADIUS * 1.003, 0x06121f, 0.9);
  const innerLine = linesFromGeo(inner, GLOBE_RADIUS * 1.003, 0x0a1c30, 0.55);
  coastLine.renderOrder = 2;
  innerLine.renderOrder = 2;
  group.add(coastLine, innerLine);
  return group;
}

// ---- Land mask ------------------------------------------------------------
// An equirectangular alpha mask (opaque on land) built by filling the merged
// country polygons. Used to clip the heatmap to land and to test points for
// land/ocean so emojis only land on land.
const MASK_W = 1024;
const MASK_H = 512;
let _mask = null;

// Fill all land at a given horizontal pixel offset. Longitudes are "unrolled"
// (kept continuous across the ±180° seam) so dateline-crossing countries like
// Russia don't smear a stripe across the map; the offset (±MASK_W) draws the
// wrapped copies so a ring sitting just past the seam still shows up.
function fillLand(ctx, features, offsetX) {
  ctx.beginPath();
  for (const f of features) {
    const g = f.geometry;
    if (!g) continue;
    const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
    for (const poly of polys) {
      for (const ring of poly) {
        let acc = 0;
        ring.forEach(([lon, lat], i) => {
          if (i === 0) {
            acc = lon;
          } else {
            let d = lon - ring[i - 1][0];
            while (d > 180) d -= 360;
            while (d < -180) d += 360;
            acc += d;
          }
          const x = ((acc + 180) / 360) * MASK_W + offsetX;
          const y = ((90 - lat) / 180) * MASK_H;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.closePath();
      }
    }
  }
  ctx.fill('evenodd');
}

function landMask() {
  if (_mask) return _mask;
  const canvas = document.createElement('canvas');
  canvas.width = MASK_W;
  canvas.height = MASK_H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#ffffff';
  const features = feature(worldTopo, COUNTRIES).features;
  fillLand(ctx, features, 0);
  fillLand(ctx, features, MASK_W); // wrapped copy (east of the seam)
  fillLand(ctx, features, -MASK_W); // wrapped copy (west of the seam)
  const data = ctx.getImageData(0, 0, MASK_W, MASK_H).data;
  _mask = { canvas, data };
  return _mask;
}

/** True if (lat, lon) falls on land (per the equirectangular land mask). */
export function isLand(lat, lon) {
  const { data } = landMask();
  const x = Math.min(MASK_W - 1, Math.max(0, Math.floor(((lon + 180) / 360) * MASK_W)));
  const y = Math.min(MASK_H - 1, Math.max(0, Math.floor(((90 - lat) / 180) * MASK_H)));
  return data[(y * MASK_W + x) * 4 + 3] > 40;
}

export function createStars(count = 1800) {
  const positions = [];
  for (let i = 0; i < count; i++) {
    // Random direction, pushed out far.
    const v = new THREE.Vector3(
      Math.random() - 0.5,
      Math.random() - 0.5,
      Math.random() - 0.5
    )
      .normalize()
      .multiplyScalar(18 + Math.random() * 22);
    positions.push(v.x, v.y, v.z);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  const mat = new THREE.PointsMaterial({
    color: 0xffffff,
    size: 0.06,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.85,
  });
  return new THREE.Points(geo, mat);
}

// ---- Heatmap layer --------------------------------------------------------
// Renders the comfort field by bilinearly upscaling the regular lat/lon grid
// (cheap: two small putImageData + scaled drawImage) and clipping to land. This
// is a well-defined interpolation, so the tooltip can sample the exact rendered
// pixel and always agree with what's on screen.
export function createHeatmapLayer() {
  const W = 1024;
  const H = 512;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;

  // Sit the heatmap just barely above the base sphere. A tiny gap is enough to
  // avoid z-fighting (depthWrite is off and renderOrder keeps it on top), while
  // keeping every surface layer at nearly the same radius so they don't parallax
  // apart from one another when the globe is viewed at an angle.
  const geo = new THREE.SphereGeometry(GLOBE_RADIUS * 1.003, 96, 96);
  const mat = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    opacity: 1, // land colours stay true; ocean is transparent (clipped out)
    depthWrite: false,
  });
  const meshObj = new THREE.Mesh(geo, mat);
  meshObj.renderOrder = 1; // just above the base globe

  // Reusable offscreen grid canvases (sized per call, tiny).
  const gSmall = document.createElement('canvas');
  const gCtx = gSmall.getContext('2d');
  const lSmall = document.createElement('canvas');
  const lCtx = lSmall.getContext('2d');
  let pixels = null; // cached pixel buffer for sampling (lazy)

  function update(globalPoints, localPoints = []) {
    ctx.clearRect(0, 0, W, H);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    // Coarse global field.
    if (globalPoints.length) {
      const cols = LON_COLS;
      const rows = globalPoints.length / cols;
      fillGrid(gSmall, gCtx, globalPoints, cols, rows, true);
      const w = gSmall.width;
      const maxLat = LAT_MIN + (rows - 1) * LAT_STEP;
      const yTop = ((90 - maxLat) / 180) * H;
      const yBot = ((90 - LAT_MIN) / 180) * H;
      ctx.drawImage(gSmall, 0, yTop, W, yBot - yTop);
      // Extend the edge rows out to the poles so high-latitude land isn't blank.
      ctx.drawImage(gSmall, 0, 0, w, 1, 0, 0, W, yTop);
      ctx.drawImage(gSmall, 0, rows - 1, w, 1, 0, yBot, W, H - yBot);
    }

    // Dense local patch (a square sub-grid) drawn on top.
    if (localPoints.length) {
      const cols = Math.round(Math.sqrt(localPoints.length));
      if (cols * cols === localPoints.length) {
        let minLat = 90;
        let maxLat = -90;
        let minLon = 180;
        let maxLon = -180;
        for (const p of localPoints) {
          if (p.lat < minLat) minLat = p.lat;
          if (p.lat > maxLat) maxLat = p.lat;
          if (p.lon < minLon) minLon = p.lon;
          if (p.lon > maxLon) maxLon = p.lon;
        }
        if (maxLon - minLon < 180) {
          // skip seam-crossing regions
          fillGrid(lSmall, lCtx, localPoints, cols, cols, false);
          const x0 = ((minLon + 180) / 360) * W;
          const x1 = ((maxLon + 180) / 360) * W;
          const yTop = ((90 - maxLat) / 180) * H;
          const yBot = ((90 - minLat) / 180) * H;
          ctx.drawImage(lSmall, x0, yTop, x1 - x0, yBot - yTop);
        }
      }
    }

    // Clip everything to land so the field never bleeds onto the oceans.
    ctx.save();
    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(landMask().canvas, 0, 0, W, H);
    ctx.restore();
    texture.needsUpdate = true;
    pixels = null; // invalidate sample cache
  }

  // Sample the rendered colour at a lat/lon (null over ocean / unpainted).
  function sample(lat, lon) {
    if (!pixels) pixels = ctx.getImageData(0, 0, W, H).data;
    const x = Math.min(W - 1, Math.max(0, Math.floor(((lon + 180) / 360) * W)));
    const y = Math.min(H - 1, Math.max(0, Math.floor(((90 - lat) / 180) * H)));
    const i = (y * W + x) * 4;
    if (pixels[i + 3] < 40) return null;
    return [pixels[i], pixels[i + 1], pixels[i + 2]];
  }

  return { mesh: meshObj, update, sample };
}

// Paint a regular grid of point colours into a small canvas (row-major, south
// row first). `wrap` repeats the first column at the right edge so the
// equirectangular seam interpolates instead of leaving a gap.
function fillGrid(small, sctx, points, cols, rows, wrap) {
  const w = cols + (wrap ? 1 : 0);
  small.width = w;
  small.height = rows;
  const img = sctx.createImageData(w, rows);
  const data = img.data;
  for (let i = 0; i < points.length; i++) {
    const row = Math.floor(i / cols);
    const col = i % cols;
    const cy = rows - 1 - row; // flip so north is at the top
    const idx = (cy * w + col) * 4;
    const rgb = points[i].rgb;
    data[idx] = rgb[0];
    data[idx + 1] = rgb[1];
    data[idx + 2] = rgb[2];
    data[idx + 3] = 255;
  }
  if (wrap) {
    for (let cy = 0; cy < rows; cy++) {
      const src = (cy * w) * 4;
      const dst = (cy * w + cols) * 4;
      data[dst] = data[src];
      data[dst + 1] = data[src + 1];
      data[dst + 2] = data[src + 2];
      data[dst + 3] = 255;
    }
  }
  sctx.putImageData(img, 0, 0);
}

// ---- Emoji layer ----------------------------------------------------------
// Sprites are pooled and reused (glyph textures cached) so re-laying-out the
// grid on zoom/profile changes doesn't churn GPU objects — keeps it snappy.
const _glyphCache = new Map();
function emojiTexture(char) {
  if (_glyphCache.has(char)) return _glyphCache.get(char);
  const size = 128;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  ctx.font = `${size * 0.78}px serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(char, size / 2, size / 2 + size * 0.06);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  _glyphCache.set(char, tex);
  return tex;
}

// Pre-generate the comfort glyphs once up front so the first layout is instant.
['🥶', '❄️', '🧥', '😎', '😅', '🥵', '🔥'].forEach(emojiTexture);

export function createEmojiLayer() {
  const group = new THREE.Group();
  const pool = [];
  let count = 0;
  let curScale = 0.03;

  function ensure(n) {
    while (pool.length < n) {
      const sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({ transparent: true, depthWrite: false, depthTest: true })
      );
      sprite.renderOrder = 5; // emojis on top (per requested draw order)
      group.add(sprite);
      pool.push(sprite);
    }
  }

  // Lay out / restyle a set of points, reusing pooled sprites.
  function set(points) {
    ensure(points.length);
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      const s = pool[i];
      s.position.copy(latLonToVec3(p.lat, p.lon, GLOBE_RADIUS * 1.05));
      s.material.map = emojiTexture(p.emoji);
      s.scale.setScalar(curScale);
      s.visible = true;
    }
    for (let i = points.length; i < count; i++) pool[i].visible = false;
    count = points.length;
  }

  function setScale(s) {
    curScale = s;
    for (let i = 0; i < count; i++) pool[i].scale.setScalar(s);
  }

  return { group, build: set, update: set, setScale };
}

// ---- City labels ----------------------------------------------------------
// Each city is drawn as a small dot at its exact location with the name label
// floating just up-and-to-the-right of the dot (so the label never sits on top
// of the place it names). Dots and labels are pooled & reused so re-selecting
// the visible set as you pan/zoom doesn't churn GPU objects.

// A small round "city dot": gold ringed pip for capitals, a plain cyan-white
// pip for everything else.
function cityDotTexture(cap) {
  const size = 64;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const cx = size / 2;
  const cy = size / 2;
  // soft dark halo so the dot reads over any heatmap colour
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.34, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(6,12,24,0.55)';
  ctx.fill();
  if (cap) {
    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.26, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.18, 0, Math.PI * 2);
    ctx.fillStyle = '#ffcc33'; // gold core marks a capital
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.2, 0, Math.PI * 2);
    ctx.fillStyle = '#eaf4ff';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.12, 0, Math.PI * 2);
    ctx.fillStyle = '#3aa0ff';
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createCityLayer() {
  const group = new THREE.Group();
  const cache = new Map(); // label textures keyed by name
  const dotTex = cityDotTexture(false);
  const capDotTex = cityDotTexture(true);
  const dots = [];
  const labels = [];
  let count = 0;
  const _dir = new THREE.Vector3();

  function labelTexture(name) {
    if (cache.has(name)) return cache.get(name);
    const fs = 34;
    const padX = 13;
    const padY = 8;
    const measure = document.createElement('canvas').getContext('2d');
    measure.font = `700 ${fs}px system-ui, sans-serif`;
    const w = Math.ceil(measure.measureText(name).width) + padX * 2;
    const h = fs + padY * 2;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    ctx.font = `700 ${fs}px system-ui, sans-serif`;
    ctx.fillStyle = 'rgba(7,15,30,0.82)';
    roundRect(ctx, 1, 1, w - 2, h - 2, (h - 2) / 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(150,180,230,0.4)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText(name, padX, h / 2 + 1);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearFilter;
    const entry = { tex, aspect: w / h };
    cache.set(name, entry);
    return entry;
  }

  function ensure(n) {
    while (dots.length < n) {
      const dot = new THREE.Sprite(
        new THREE.SpriteMaterial({ transparent: true, depthTest: false, depthWrite: false })
      );
      dot.renderOrder = 6;
      group.add(dot);
      dots.push(dot);

      const label = new THREE.Sprite(
        new THREE.SpriteMaterial({ transparent: true, depthTest: false, depthWrite: false })
      );
      label.renderOrder = 7; // labels paint above their dots
      group.add(label);
      labels.push(label);
    }
  }

  // cities: [{ n, lat, lon, cap }]; lScale = label height, dScale = dot size,
  // both in world units.
  function update(cities, lScale, dScale) {
    ensure(cities.length);
    for (let i = 0; i < cities.length; i++) {
      const ct = cities[i];
      // Pin dots onto the same surface radius as the heatmap/borders so a city
      // sits exactly on its real spot instead of floating off it as the globe
      // tilts. The dot still reads on top thanks to depthTest:false + renderOrder,
      // and the label's upper-right offset keeps it clear of the dot.
      const pos = latLonToVec3(ct.lat, ct.lon, GLOBE_RADIUS * 1.003);

      const dot = dots[i];
      dot.position.copy(pos);
      dot.material.map = ct.cap ? capDotTex : dotTex;
      const capF = ct.cap ? 1.3 : 1;
      dot.userData.capF = capF;
      dot.scale.setScalar(dScale * capF);
      dot.visible = true;

      const { tex, aspect } = labelTexture(ct.n);
      const label = labels[i];
      label.position.copy(pos);
      label.material.map = tex;
      label.userData.aspect = aspect;
      label.scale.set(lScale * aspect, lScale, 1);
      // Anchor the label's lower-left near the dot, then nudge it up and to the
      // right by a name-length-independent gap (centre offsets are fractions of
      // the sprite's own size, so divide the x-gap by the aspect ratio).
      label.center.set(-0.55 / aspect, -0.35);
      label.visible = true;
    }
    for (let i = cities.length; i < count; i++) {
      dots[i].visible = false;
      labels[i].visible = false;
    }
    count = cities.length;
  }

  function setScale(lScale, dScale) {
    for (let i = 0; i < count; i++) {
      dots[i].scale.setScalar(dScale * dots[i].userData.capF);
      labels[i].scale.set(lScale * labels[i].userData.aspect, lScale, 1);
    }
  }

  // Hide the dot/label pairs that have rotated onto the far side of the globe.
  function cull(camDir, worldQuat, threshold) {
    for (let i = 0; i < count; i++) {
      _dir.copy(dots[i].position).applyQuaternion(worldQuat).normalize();
      const vis = _dir.dot(camDir) > threshold;
      dots[i].visible = vis;
      labels[i].visible = vis;
    }
  }

  return { group, update, setScale, cull };
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// ---- "You are here" marker ------------------------------------------------
// A small blue dot (white halo + soft glow), like a maps "current location".
export function createLocationMarker() {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const cx = size / 2;
  const cy = size / 2;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.32, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(70,150,255,0.22)'; // soft glow
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.2, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff'; // white ring
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.14, 0, Math.PI * 2);
  ctx.fillStyle = '#2b8bff'; // blue dot
  ctx.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    depthTest: false, // always visible
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.setScalar(0.03);
  sprite.renderOrder = 3; // blue dot above weather, below labels
  return sprite;
}

// ---- Tap marker -----------------------------------------------------------
// A reticle (ring + bright centre pip) dropped where the user tapped, so a
// touch reading has a clear, precise anchor on the globe. depthTest stays on so
// it's correctly hidden when its spot rotates to the far side of the planet.
export function createTapMarker() {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const cx = size / 2;
  const cy = size / 2;
  const r = size * 0.3;
  // Dark outline first so the ring reads over any heatmap colour.
  ctx.lineWidth = size * 0.085;
  ctx.strokeStyle = 'rgba(8,14,28,0.55)';
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();
  // Bright ring.
  ctx.lineWidth = size * 0.05;
  ctx.strokeStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();
  // Centre pip (gold) marks the exact tapped point.
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.07, 0, Math.PI * 2);
  ctx.fillStyle = '#ffd23f';
  ctx.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    depthTest: true, // occluded by the globe when on the far side
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.setScalar(0.05);
  sprite.renderOrder = 4;
  return sprite;
}
