// globe.js
// All the Three.js scene furniture: the planet, coastlines, the comfort
// heatmap painted onto an equirectangular canvas, floating emoji sprites,
// an atmosphere glow and a starfield.

import * as THREE from 'three';
import { mesh, feature } from 'topojson-client';
import worldTopo from 'world-atlas/countries-50m.json';
import { rasterize } from './field.js';
import { comfortScore, scoreToRGB } from './comfort.js';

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
  _mask = data;
  return _mask;
}

/** True if (lat, lon) falls on land (per the equirectangular land mask). */
export function isLand(lat, lon) {
  const data = landMask();
  const x = Math.min(MASK_W - 1, Math.max(0, Math.floor(((lon + 180) / 360) * MASK_W)));
  const y = Math.min(MASK_H - 1, Math.max(0, Math.floor(((90 - lat) / 180) * MASK_H)));
  return data[(y * MASK_W + x) * 4 + 3] > 40;
}

/** Land lookup by mask pixel, for working out where weather is worth fetching. */
export const LAND = {
  w: MASK_W,
  h: MASK_H,
  isLand: (x, y) => landMask()[(y * MASK_W + x) * 4 + 3] > 40,
};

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
// Paints the comfort colours on land. The interpolated temperatures are kept
// between repaints, so moving a tolerance slider only has to re-colour them.
export function createHeatmapLayer() {
  const W = MASK_W; // one texel per land-mask pixel
  const H = MASK_H;
  const pixels = new Uint8Array(W * H * 4);
  const texture = new THREE.DataTexture(pixels, W, H, THREE.RGBAFormat);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping; // no visible join at the date line
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;

  // Sit the heatmap just barely above the base sphere. A tiny gap is enough to
  // avoid z-fighting (depthWrite is off and renderOrder keeps it on top), while
  // keeping every surface layer at nearly the same radius so they don't parallax
  // apart from one another when the globe is viewed at an angle.
  const geo = new THREE.SphereGeometry(GLOBE_RADIUS * 1.003, 96, 96);
  const mat = new THREE.MeshBasicMaterial({
    map: texture,
    alphaTest: 0.45, // cut cleanly at the coast; the blue globe shows through
    depthWrite: false,
  });
  const meshObj = new THREE.Mesh(geo, mat);
  meshObj.renderOrder = 1; // just above the base globe

  let temps = null; // feels-like °C per pixel, north row first

  /** Take new weather: a world field plus an optional detail patch. */
  function setFields(world, patch) {
    temps = rasterize(world, patch, W, H);
  }

  // Colours are looked up by temperature in 0.1° steps.
  const T_MIN = -90;
  const T_MAX = 70;
  const STEPS = (T_MAX - T_MIN) * 10;
  const lut = new Uint8Array((STEPS + 1) * 3);

  /** Colour the current weather for a tolerance profile. */
  function paint(profile) {
    if (!temps) return;
    for (let i = 0; i <= STEPS; i++) {
      lut.set(scoreToRGB(comfortScore({ apparentTemp: T_MIN + i / 10 }, profile)), i * 3);
    }
    const land = landMask();
    for (let y = 0; y < H; y++) {
      const flipped = (H - 1 - y) * W; // textures start at the south edge
      for (let x = 0; x < W; x++) {
        const src = y * W + x;
        const dst = (flipped + x) * 4;
        const k = Math.max(0, Math.min(STEPS, Math.round((temps[src] - T_MIN) * 10))) * 3;
        pixels[dst] = lut[k];
        pixels[dst + 1] = lut[k + 1];
        pixels[dst + 2] = lut[k + 2];
        pixels[dst + 3] = land[src * 4 + 3];
      }
    }
    texture.needsUpdate = true;
  }

  return { mesh: meshObj, setFields, paint };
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

  return { group, update: set, setScale };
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
