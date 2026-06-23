// globe.js
// All the Three.js scene furniture: the planet, coastlines, the comfort
// heatmap painted onto an equirectangular canvas, floating emoji sprites,
// an atmosphere glow and a starfield.

import * as THREE from 'three';
import { mesh, feature } from 'topojson-client';
import worldTopo from 'world-atlas/countries-50m.json';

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
  const coastLine = linesFromGeo(coast, GLOBE_RADIUS * 1.02, 0x06121f, 0.9);
  const innerLine = linesFromGeo(inner, GLOBE_RADIUS * 1.018, 0x0a1c30, 0.55);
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
// Paints soft coloured blobs onto an equirectangular canvas and wraps it round
// a slightly-larger transparent sphere.
export function createHeatmapLayer() {
  // Half-resolution canvas: the field is soft, so 1024×512 looks identical to
  // 2048×1024 but repaints ~4× faster (matters while dragging the sliders).
  const W = 1024;
  const H = 512;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;

  const geo = new THREE.SphereGeometry(GLOBE_RADIUS * 1.008, 96, 96);
  const mat = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    opacity: 1, // land colours stay true; ocean is transparent (clipped out)
    depthWrite: false,
  });
  const meshObj = new THREE.Mesh(geo, mat);
  meshObj.renderOrder = 1; // just above the base globe

  // Paint the coarse global field, then (optionally) a denser local patch on
  // top with smaller blobs so zoomed-in detail isn't blurred away.
  function update(globalPoints, localPoints = []) {
    ctx.clearRect(0, 0, W, H);
    paintSet(ctx, W, globalPoints, 52);
    paintSet(ctx, W, localPoints, 15);
    // Clip everything to land so the gradient never bleeds onto the oceans.
    ctx.save();
    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(landMask().canvas, 0, 0, W, H);
    ctx.restore();
    texture.needsUpdate = true;
  }

  return { mesh: meshObj, update };
}

function paintSet(ctx, W, points, blobR) {
  const H = W / 2;
  for (const p of points) {
    const x = ((p.lon + 180) / 360) * W;
    const y = ((90 - p.lat) / 180) * H;
    const [r, g, b] = p.rgb;
    paintBlob(ctx, x, y, blobR, r, g, b);
    // Wrap across the longitude seam so the edges blend.
    if (x < blobR) paintBlob(ctx, x + W, y, blobR, r, g, b);
    if (x > W - blobR) paintBlob(ctx, x - W, y, blobR, r, g, b);
  }
}

function paintBlob(ctx, x, y, radius, r, g, b) {
  const grad = ctx.createRadialGradient(x, y, 0, x, y, radius);
  // High alpha so overlapping blobs fully cover the land (no blue base bleeding
  // through to shift the perceived colour), while the soft edge still blends
  // smoothly into neighbouring blobs.
  grad.addColorStop(0, `rgba(${r},${g},${b},1)`);
  grad.addColorStop(0.7, `rgba(${r},${g},${b},0.92)`);
  grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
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
// Pill-shaped name labels revealed when zoomed in close. Built on demand from
// whatever cities fall in view; textures cached per name.
export function createCityLayer() {
  const group = new THREE.Group();
  const cache = new Map();
  let sprites = [];

  function labelTexture(name, cap) {
    const text = (cap ? '★ ' : '') + name;
    if (cache.has(text)) return cache.get(text);
    const fs = 34;
    const padX = 13;
    const padY = 8;
    const measure = document.createElement('canvas').getContext('2d');
    measure.font = `700 ${fs}px system-ui, sans-serif`;
    const w = Math.ceil(measure.measureText(text).width) + padX * 2;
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
    ctx.fillText(text, padX, h / 2 + 1);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearFilter;
    const entry = { tex, aspect: w / h };
    cache.set(text, entry);
    return entry;
  }

  // cities: [{ n, lat, lon, cap }]; scale = label height in world units.
  function update(cities, scale) {
    group.clear();
    sprites = cities.map((ct) => {
      const { tex, aspect } = labelTexture(ct.n, ct.cap);
      const mat = new THREE.SpriteMaterial({
        map: tex,
        transparent: true,
        depthTest: false,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.position.copy(latLonToVec3(ct.lat, ct.lon, GLOBE_RADIUS * 1.03));
      sprite.scale.set(scale * aspect, scale, 1);
      sprite.userData.aspect = aspect;
      sprite.renderOrder = 4; // labels under emojis, above the dot
      group.add(sprite);
      return sprite;
    });
  }

  function setScale(scale) {
    for (const sp of sprites) sp.scale.set(scale * sp.userData.aspect, scale, 1);
  }

  return { group, update, setScale };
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
