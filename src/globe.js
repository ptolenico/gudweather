// globe.js
// All the Three.js scene furniture: the planet, coastlines, the comfort
// heatmap painted onto an equirectangular canvas, floating emoji sprites,
// an atmosphere glow and a starfield.

import * as THREE from 'three';
import { mesh } from 'topojson-client';
import landTopo from 'world-atlas/land-110m.json';

const DEG2RAD = Math.PI / 180;
export const GLOBE_RADIUS = 1;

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
  const mat = new THREE.MeshPhongMaterial({
    color: 0x0c1838,
    emissive: 0x060b1c,
    shininess: 8,
    specular: 0x223355,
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

export function createCoastlines() {
  const lines = mesh(landTopo, landTopo.objects.land); // GeoJSON MultiLineString
  const positions = [];
  for (const line of lines.coordinates) {
    for (let i = 0; i < line.length - 1; i++) {
      const a = latLonToVec3(line[i][1], line[i][0], GLOBE_RADIUS * 1.015);
      const b = latLonToVec3(line[i + 1][1], line[i + 1][0], GLOBE_RADIUS * 1.015);
      positions.push(a.x, a.y, a.z, b.x, b.y, b.z);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  const mat = new THREE.LineBasicMaterial({
    color: 0xeaf2ff,
    transparent: true,
    opacity: 0.35,
  });
  return new THREE.LineSegments(geo, mat);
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
  const W = 2048;
  const H = 1024;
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
    opacity: 0.82,
    depthWrite: false,
  });
  const meshObj = new THREE.Mesh(geo, mat);

  // Paint the coarse global field, then (optionally) a denser local patch on
  // top with smaller blobs so zoomed-in detail isn't blurred away.
  function update(globalPoints, localPoints = []) {
    ctx.clearRect(0, 0, W, H);
    paintSet(globalPoints, 105);
    paintSet(localPoints, 30);
    texture.needsUpdate = true;
  }

  function paintSet(points, blobR) {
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

  return { mesh: meshObj, update };
}

function paintBlob(ctx, x, y, radius, r, g, b) {
  const grad = ctx.createRadialGradient(x, y, 0, x, y, radius);
  grad.addColorStop(0, `rgba(${r},${g},${b},0.95)`);
  grad.addColorStop(0.6, `rgba(${r},${g},${b},0.55)`);
  grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
}

// ---- Emoji layer ----------------------------------------------------------
// One sprite per (decimated) grid point. Textures are cached per glyph.
export function createEmojiLayer() {
  const group = new THREE.Group();
  const cache = new Map();
  let sprites = []; // { sprite, lat, lon }

  function emojiTexture(char) {
    if (cache.has(char)) return cache.get(char);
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
    cache.set(char, tex);
    return tex;
  }

  // Create sprites for a fixed set of points (call once).
  function build(points) {
    group.clear();
    sprites = points.map((p) => {
      const mat = new THREE.SpriteMaterial({
        map: emojiTexture(p.emoji),
        transparent: true,
        depthWrite: false,
        depthTest: true,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.position.copy(latLonToVec3(p.lat, p.lon, GLOBE_RADIUS * 1.05));
      sprite.scale.setScalar(0.062);
      group.add(sprite);
      return { sprite, lat: p.lat, lon: p.lon };
    });
  }

  // Swap glyphs in place when the profile changes.
  function update(points) {
    if (points.length !== sprites.length) {
      build(points);
      return;
    }
    points.forEach((p, i) => {
      sprites[i].sprite.material.map = emojiTexture(p.emoji);
      sprites[i].sprite.material.needsUpdate = true;
    });
  }

  return { group, build, update };
}

// ---- "You are here" marker ------------------------------------------------
export function createLocationMarker() {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  ctx.font = `${size * 0.82}px serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('📍', size / 2, size / 2 + size * 0.04);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    depthTest: false, // always visible, never hidden behind data emojis
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.setScalar(0.11);
  sprite.renderOrder = 999;
  return sprite;
}
