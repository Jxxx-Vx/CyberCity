// forest-world.js — Layout of the forest scene: river, terrain and where
// everything grows. Units are metres, the river surface is y = 0, and the camera
// looks upstream along -z. The layout is fixed, so the composition is always the
// one it was tuned for.

import * as THREE from '../lib/three/three.module.min.js';
import { breathe } from './stage.js';

export const FALLS = { x: 27, z: -80, height: 13, width: 9.5 };
export const EYE = new THREE.Vector3(0, 3.3, 5);

// ─── Noise ──────────────────────────────────────────────────────────────────

export function seededRandom(seed) { // mulberry32
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(x, y) {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function noise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  let u = x - xi, v = y - yi;
  u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

export function fbm(x, y, octaves = 4) {
  let sum = 0, amp = 0.5;
  for (let i = 0; i < octaves; i++) {
    sum += amp * noise(x, y);
    [x, y] = [x * 1.62 + y * 1.18 + 7.1, y * 1.62 - x * 1.18 + 3.7];
    amp *= 0.5;
  }
  return sum;
}

export const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;

// ─── River ──────────────────────────────────────────────────────────────────

// [distance upstream, centre x, half width]
const COURSE = [
  [-40, 9, 8], [-16, 4.5, 7.5], [0, 1.6, 6.6], [16, -4.2, 6], [32, -8, 6.6], [48, -3, 6.4],
  [64, 11, 6.6], [78, 26, 8.6], [88, 28, 5.2], [110, 34, 5], [160, 40, 5], [260, 60, 5],
];

function course(t, column) {
  let i = 1;
  while (i < COURSE.length - 2 && COURSE[i + 1][0] < t) i++;
  const p = (k) => COURSE[Math.min(COURSE.length - 1, Math.max(0, k))];
  const [a, b, c, d] = [p(i - 1), p(i), p(i + 1), p(i + 2)];
  const h = c[0] - b[0], s = Math.min(1, Math.max(0, (t - b[0]) / h));
  const m0 = (c[column] - a[column]) / (c[0] - a[0]) * h, m1 = (d[column] - b[column]) / (d[0] - b[0] || 1) * h;
  const s2 = s * s, s3 = s2 * s;
  return (2 * s3 - 3 * s2 + 1) * b[column] + (s3 - 2 * s2 + s) * m0 + (3 * s2 - 2 * s3) * c[column] + (s3 - s2) * m1;
}

export const riverX = (z) => course(-z, 1);
export const riverHalf = (z) => course(-z, 2) + (noise(z * 0.21, 4) - 0.5) * 1.6;
export const riverSlope = (z) => (riverX(z + 0.5) - riverX(z - 0.5));

// Distance to the water's edge: negative in the river
export function shore(x, z) {
  const slope = riverSlope(z);
  const wobble = (fbm(x * 0.23, z * 0.23, 2) - 0.37) * 1.9;
  return Math.abs(x - riverX(z)) / Math.sqrt(1 + slope * slope) - riverHalf(z) + wobble;
}

// ─── Terrain ────────────────────────────────────────────────────────────────

export const cliffAt = (x) => -81.2 - (fbm(x * 0.16, 9, 3) - 0.45) * 7 * smooth(5, 13, Math.abs(x - FALLS.x));

export function height(x, z) {
  const a = shore(x, z);
  const left = x < riverX(z);
  let h;
  if (a < 0) {
    h = -1.25 * smooth(0, 4.2, -a) - 0.12 * smooth(0, 0.6, -a) + (fbm(x * 0.5, z * 0.5, 3) - 0.45) * 0.55;
  } else {
    h = 0.42 * smooth(0, 1.7, a) + (left ? 1.1 : 0.7) * smooth(1.2, 9, a);
    h += (left ? 11 : 15) * smooth(8, 95, a);
    h += (fbm(x * 0.09 + 3, z * 0.09, 4) - 0.45) * 3.4 * smooth(3, 22, a);
    h += (fbm(x * 0.7, z * 0.7, 3) - 0.45) * 0.42 * smooth(0, 2, a);
  }
  // The step the waterfall drops over, then rising hills
  const c = cliffAt(x);
  if (z < c + 4) {
    const up = smooth(c + 1.2, c - 1.6, z);
    const craggy = (fbm(x * 0.35, z * 0.35, 3) - 0.45) * 3 * up * smooth(4, 8, Math.abs(x - FALLS.x));
    const step = FALLS.height * mix(0.34, 1, smooth(-26, 14, x)); // lower on the left, to open the sky
    h = mix(h, (a < 0 ? Math.max(h, -0.7) : h) + step, up) + craggy;
    h += Math.pow(Math.max(c - z - 12, 0), 1.18) * mix(0.03, 0.2, smooth(-10, 40, x) + smooth(-50, -95, x)) * smooth(0, 14, a);
  }
  return h;
}

const slopeAt = (x, z) => Math.hypot(height(x + 0.6, z) - height(x - 0.6, z), height(x, z + 0.6) - height(x, z - 0.6)) / 1.2;

// A grid that follows the river and gets coarser away from it
export async function terrainGeometry() {
  const nx = 300, nz = 330;
  const position = new Float32Array((nx + 1) * (nz + 1) * 3), normal = new Float32Array(position.length);
  const edge = new Float32Array((nx + 1) * (nz + 1));
  let p = 0;
  for (let j = 0; j <= nz; j++) {
    await breathe();
    const z = 16 - 232 * Math.pow(j / nz, 1.7);
    const cx = riverX(z);
    for (let i = 0; i <= nx; i++, p++) {
      const u = i / nx * 2 - 1;
      const x = cx + Math.sign(u) * (Math.pow(Math.abs(u), 1.75) * 118 + Math.abs(u) * 12);
      const y = height(x, z), e = 0.22;
      position.set([x, y, z], p * 3);
      const dx = height(x + e, z) - height(x - e, z), dz = height(x, z + e) - height(x, z - e);
      const l = Math.hypot(dx, 2 * e, dz);
      normal.set([-dx / l, 2 * e / l, -dz / l], p * 3);
      edge[p] = shore(x, z);
    }
  }
  await breathe();
  const index = new Uint32Array(nx * nz * 6);
  let q = 0;
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const a = j * (nx + 1) + i, b = a + nx + 1;
    index.set([a, a + 1, b, a + 1, b + 1, b], q); q += 6;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  geo.setAttribute('aShore', new THREE.BufferAttribute(edge, 1));
  geo.setIndex(new THREE.BufferAttribute(index, 1));
  return geo;
}

// Mountains closing the valley, as a fan of ridges around the viewer
export function mountainGeometry() {
  const na = 260, nr = 90, position = [], index = [];
  const ridge = (x, y) => { let s = 0, a = 0.5; for (let i = 0; i < 6; i++) { const n = 1 - Math.abs(noise(x, y) * 2 - 1); s += a * n * n; [x, y] = [x * 1.7 + y * 1.1 + 5, y * 1.7 - x * 1.1 + 2]; a *= 0.48; } return s; };
  for (let j = 0; j <= nr; j++) {
    const r = 210 * Math.pow(11, j / nr);
    for (let i = 0; i <= na; i++) {
      const a = (i / na - 0.5) * 2.3;
      const x = Math.sin(a) * r, z = -Math.cos(a) * r;
      const valley = 0.24 + 0.76 * smooth(0.16, 0.6, Math.abs(a + 0.33));
      const rise = smooth(230, 1500, r) * 760 * valley + smooth(200, 420, r) * 26;
      const y = 8 + rise * (0.18 + 1.02 * ridge(x * 0.0021 + 3.3, z * 0.0021 + 8)) - smooth(1700, 2310, r) * 700 + noise(x * 0.11, z * 0.11) * noise(x * 0.31, z * 0.31) * 26 * smooth(1100, 300, r);
      position.push(x, y, z);
      if (i < na && j < nr) { const q = j * (na + 1) + i; index.push(q, q + na + 1, q + 1, q + 1, q + na + 1, q + na + 2); }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  const n = geo.attributes.normal;
  if (n.getY(1000) < 0) { for (let i = 0; i < n.array.length; i++) n.array[i] *= -1; for (let i = 0; i < index.length; i += 3) [index[i], index[i + 1]] = [index[i + 1], index[i]]; geo.setIndex(index); }
  return geo;
}

// River surface: position plus flow direction and how rough the water is
export function riverGeometry() {
  const rows = 230, cols = 22, position = [], flow = [], index = [];
  for (let j = 0; j <= rows; j++) {
    const z = 14 - (14 - FALLS.z + 1.4) * j / rows;
    const cx = riverX(z), w = riverHalf(z) + 3.4, slope = riverSlope(z), l = Math.hypot(1, slope);
    const fall = smooth(FALLS.z + 17, FALLS.z + 1, z);
    for (let i = 0; i <= cols; i++) {
      const u = i / cols * 2 - 1;
      position.push(cx + u * w * l, 0, z);
      const rough = Math.max(fall, 0.45 * smooth(-16, -26, z) * smooth(0.55, 0.8, noise(z * 0.13 + 2, 5)));
      flow.push(slope / l, 1 / l, rough, 1 - 0.55 * u * u); // downstream is +z
      if (i < cols && j < rows) { const q = j * (cols + 1) + i; index.push(q, q + 1, q + cols + 1, q + 1, q + cols + 2, q + cols + 1); }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geo.setAttribute('aFlow', new THREE.Float32BufferAttribute(flow, 4));
  geo.setIndex(index);
  return geo;
}

// A curtain of water that leaves the lip and curves down into the pool
export function fallsGeometry() {
  const nu = 60, nv = 56, position = [], uv = [], index = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const u = i / nu, v = j / nv;
    const lip = Math.min(v / 0.12, 1), drop = Math.max(0, (v - 0.09) / 0.91);
    const x = FALLS.x + (u - 0.5) * FALLS.width * (1 + 0.16 * drop);
    const bulge = (noise(u * 6, 2) - 0.5) * 1.5 + (noise(u * 17, v * 3) - 0.5) * 0.35;
    const ledge = 0.9 * smooth(0.42, 0.5, drop) * noise(u * 5, 7);
    const z = cliffAt(FALLS.x) - 2.4 + lip * 3 + Math.sqrt(drop) * 1.35 + ledge + bulge * (0.35 + drop * 0.65);
    position.push(x, FALLS.height - 0.42 - drop * drop * 0.2 * FALLS.height - drop * 0.8 * FALLS.height, z);
    uv.push(u, v);
    if (i < nu && j < nv) { const q = j * (nu + 1) + i; index.push(q, q + nu + 1, q + 1, q + 1, q + nu + 1, q + nu + 2); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
}

// ─── Planting ───────────────────────────────────────────────────────────────

const HEIGHTS = { a: 18.9, b: 14, c: 14.5, s: 1.3 };

export async function plant() {
  const random = seededRandom(2024);
  const rand = (a, b) => a + (b - a) * random();
  const pick = (list) => list[Math.floor(random() * list.length)];
  const distance = (x, z) => Math.hypot(x - EYE.x, z - EYE.z);
  const sideways = (x, z) => (x - EYE.x) / Math.max(EYE.z - z, 0.1); // screen position
  const put = (x, z, scale, extra = {}) => ({ x, y: height(x, z), z, scale, yaw: rand(0, 6.283), tiltX: 0, tiltZ: 0, seed: random(), ...extra });

  // Trees. A clearing keeps the line of sight to the falls and lets light in.
  const trees = [];
  const addTree = (x, z, kind, scale, extra) => {
    const t = put(x, z, scale, { kind, tiltX: rand(-0.03, 0.03), tiltZ: rand(-0.03, 0.03), ...extra });
    t.y -= 0.12; t.height = HEIGHTS[kind] * scale;
    trees.push(t);
  };
  addTree(-7.4, -4.6, 'b', 1.25, { yaw: 0.6 });
  addTree(-11.5, -9.5, 'a', 1.1, { yaw: 2.2 });
  addTree(13.2, -9.5, 'a', 1.12, { yaw: 4 });
  addTree(16.4, -14.5, 'b', 1.2, { yaw: 1 });
  const free = (x, z, gap) => trees.every(t => (t.x - x) ** 2 + (t.z - z) ** 2 > gap * gap);
  for (let i = 0; i < 9000 && trees.length < 1500; i++) {
    if (i % 100 === 0) await breathe();
    const far = random();
    const z = 6 - 205 * Math.pow(far, 0.85), x = rand(-95, 118);
    const a = shore(x, z), d = distance(x, z), s = sideways(x, z);
    if (a < 3.2 || (Math.abs(x - riverX(z)) > 112)) continue;
    if (d < 11 || (z > -2 && Math.abs(x) < 9)) continue;
    if (z > -79 && s > 0.22 && s < 0.47 && z < -14) continue; // sight line to the falls
    if (z > cliffAt(x) - 1.6 && z < cliffAt(x) + 3.5) continue;
    if (Math.abs(x - FALLS.x) < 8.5 && z < -76 && z > -92) continue;
    // Keep a window of sky around the sun and the mountains
    const open = smooth(-0.62, -0.5, s) * smooth(0.3, 0.2, s), sunny = Math.abs(s + 0.305) < 0.07 && d > 24;
    let size = rand(0.72, 1.22) * (a < 6 ? 0.82 : 1);
    if (open > 0.5 && d > 30) size = Math.min(size, rand(0.55, 1.05));
    if (open > 0.5 && d > 24 && (height(x, z) + 16 * size - EYE.y) / d > (sunny ? 0.17 : 0.25)) continue;
    if (sunny && random() < 0.6) continue;
    const grove = fbm(x * 0.045 + 20, z * 0.045, 3);
    if (grove < 0.32 + (a < 9 ? 0.1 : 0) && z > -84) continue;
    if (!free(x, z, d < 60 ? 3.1 : 2.5)) continue;
    addTree(x, z, pick(z < -84 ? 'aaab' : 'aabbc'), size);
  }

  // Young firs under the big ones
  const saplings = [];
  for (let i = 0; i < 2600 && saplings.length < 620; i++) {
    if (i % 100 === 0) await breathe();
    const z = 0 - 100 * Math.pow(random(), 1.1), x = riverX(z) + rand(-46, 50);
    const a = shore(x, z), d = distance(x, z), s = sideways(x, z);
    if (a < 1.6 || d < 11 || slopeAt(x, z) > 1.1) continue;
    const small = s > 0.2 && s < 0.5;
    saplings.push(put(x, z, small ? rand(0.5, 1.1) : rand(0.8, 2.6) * (d < 18 ? 0.7 : 1), { kind: 's' }));
  }

  // Rocks: a few chosen ones that shape the river, then scatter
  const rocks = [];
  const addRock = (x, z, scale, type, sink = 0.25, extra) => {
    const r = put(x, z, scale, { type, tiltX: rand(-0.22, 0.22), tiltZ: rand(-0.22, 0.22), ...extra });
    r.y -= sink * scale; rocks.push(r);
  };
  addRock(4.6, -8.2, 1.25, 4, 0.1); addRock(6.5, -7.1, 0.85, 2, 0.15); addRock(-3.9, -5.6, 0.8, 6, 0.05); addRock(-4.6, -7.4, 1.15, 1, 0.1);
  addRock(-1.4, -17, 1.05, 5, 0.0); addRock(0.7, -18.6, 0.7, 11, 0.0); addRock(-7.8, -21, 1.3, 4, 0.1); addRock(-10.6, -27, 1.1, 2, 0.0);
  addRock(-4.6, -33, 1.5, 6, 0.0); addRock(-6.8, -35, 0.9, 13, 0.0); addRock(3.1, -45, 1.7, 1, 0.1); addRock(8, -55, 1.8, 5, 0.1);
  addRock(16, -66, 2, 4, 0.1); addRock(22.5, -71, 1.7, 2, 0.05); addRock(30, -72, 1.6, 6, 0.0); addRock(25.5, -76, 1.5, 3, 0.1);
  for (let i = 0; i < 900 && rocks.length < 210; i++) {
    const z = 4 - 82 * Math.pow(random(), 1.2), side = random() < 0.5 ? -1 : 1;
    const x = riverX(z) + side * (riverHalf(z) + rand(-2.6, 3.6));
    if (distance(x, z) < 4.5 || Math.abs(shore(x, z)) > 3) continue;
    addRock(x, z, Math.pow(random(), 2.2) * 0.95 + 0.16, 1 + Math.floor(random() * 13), 0.16);
  }
  for (let i = 0; i < 60; i++) { // forest floor
    const z = -4 - 60 * random(), x = riverX(z) + (random() < 0.5 ? -1 : 1) * rand(10, 34);
    addRock(x, z, rand(0.4, 1.7), 1 + Math.floor(random() * 6), 0.3);
  }
  for (let i = 0; i < 74; i++) { // buttresses around the waterfall
    const off = (random() < 0.5 ? -1 : 1) * (5 + Math.pow(random(), 1.6) * 40), x = FALLS.x + off;
    const level = random();
    const r = put(x, 0, rand(1.9, 4.3), { type: 1 + Math.floor(random() * 6), tiltX: rand(-0.9, 0.9), tiltZ: rand(-0.7, 0.7) });
    r.z = cliffAt(x) + rand(-0.8, 1.1) + (1 - level) * 1.4;
    r.y = Math.max(height(x, cliffAt(x) + 3), 0) + level * (FALLS.height - 1.5) - 0.6;
    rocks.push(r);
  }

  const logs = [
    put(-6.3, -12.6, 1.75, { yaw: 0.42, tiltZ: -0.1 }),
    put(9.5, -21, 1.5, { yaw: 2.3, tiltZ: 0.06 }),
  ];
  logs[0].y = 0.42; logs[1].y += 0.2;
  const stumps = [put(8.8, -6.2, 1.15), put(-10.2, -13.5, 1.3), put(13, -24, 1.4)];

  // Ferns and grass, thickest near the viewer and along the banks
  const ferns = [], tufts = [], clumps = [], flowers = [];
  for (let i = 0; i < 9000 && ferns.length < 430; i++) {
    if (i % 100 === 0) await breathe();
    const z = 3 - 46 * Math.pow(random(), 1.25), x = riverX(z) + (random() < 0.5 ? -1 : 1) * (riverHalf(z) + rand(1, 17));
    const a = shore(x, z), d = distance(x, z);
    if (a < 0.9 || d < 3.6 || slopeAt(x, z) > 1 || fbm(x * 0.2 + 9, z * 0.2, 2) < 0.36) continue;
    ferns.push(put(x, z, rand(0.75, 1.75), { type: d < 13 ? pick('bbcad') : pick('aad'), tiltX: rand(-0.15, 0.15), tiltZ: rand(-0.15, 0.15) }));
  }
  for (let i = 0; i < 60000 && tufts.length < 8200; i++) {
    if (i % 100 === 0) await breathe();
    const z = 4 - 74 * Math.pow(random(), 1.5), x = riverX(z) + (random() < 0.5 ? -1 : 1) * (riverHalf(z) + rand(0.1, 20) * Math.pow(random(), 0.6));
    const a = shore(x, z), d = distance(x, z);
    if (a < 0.35 || d < 2.4 || slopeAt(x, z) > 1.2) continue;
    const patch = fbm(x * 0.17, z * 0.17 + 30, 3);
    if (patch < 0.36 + 0.1 * smooth(4, 16, a)) continue;
    tufts.push(put(x, z, rand(0.55, 1.25) * (0.6 + patch) * (1 + d * 0.008)));
    if (patch > 0.5 && random() < 0.16 && a < 11) flowers.push(put(x + rand(-0.3, 0.3), z + rand(-0.3, 0.3), rand(0.7, 1.3)));
  }
  for (let i = 0; i < 12000 && clumps.length < 1100; i++) {
    if (i % 100 === 0) await breathe();
    const z = 3 - 20 * random(), x = riverX(z) + (random() < 0.5 ? -1 : 1) * (riverHalf(z) + rand(0, 9));
    const a = shore(x, z), d = distance(x, z);
    if (a < 0.2 || d < 2.2 || d > 19) continue;
    clumps.push(put(x, z, rand(1.4, 3), { type: pick(['tall_a', 'tall_b', 'tall_c', 'mid_b', 'small_b']) }));
  }
  return { trees, saplings, rocks, logs, stumps, ferns, tufts, clumps, flowers };
}

// ─── Small meshes built here ────────────────────────────────────────────────

// A tuft of curved grass blades. uv.y runs from root to tip.
export function tuftGeometry() {
  const random = seededRandom(7), position = [], normal = [], uv = [], index = [];
  for (let b = 0; b < 15; b++) {
    const a = random() * 6.283, r = random() * 0.13, x = Math.cos(a) * r, z = Math.sin(a) * r;
    const dir = a + (random() - 0.5) * 1.6, h = 0.24 + random() * 0.34, bend = 0.08 + random() * 0.24, w = 0.0055 + random() * 0.005;
    const sx = -Math.sin(dir), sz = Math.cos(dir), base = position.length / 3;
    for (let i = 0; i < 4; i++) {
      const t = i / 3, out = bend * t * t, y = h * t * (1 - 0.22 * t * t), width = w * (1 - t * t);
      for (const s of i === 3 ? [0] : [-1, 1]) {
        position.push(x + Math.cos(dir) * out + sx * s * width, y, z + Math.sin(dir) * out + sz * s * width);
        normal.push(-Math.cos(dir) * 0.6 + sx * s * 0.5, 0.75, -Math.sin(dir) * 0.6 + sz * s * 0.5);
        uv.push(b / 15, t);
      }
    }
    index.push(base, base + 1, base + 2, base + 1, base + 3, base + 2, base + 2, base + 3, base + 4, base + 3, base + 5, base + 4, base + 4, base + 5, base + 6);
  }
  return simple(position, normal, uv, index);
}

// Three small wildflowers on stems. uv.x: 0 stem, 1 petal, 2 centre
export function flowerGeometry() {
  const random = seededRandom(11), position = [], normal = [], uv = [], index = [];
  for (let f = 0; f < 3; f++) {
    const a = f * 2.1 + random(), cx = Math.cos(a) * 0.09, cz = Math.sin(a) * 0.09, h = 0.3 + random() * 0.2, r = 0.024 + random() * 0.01;
    let v = position.length / 3;
    for (const [dx, y] of [[-0.0025, 0], [0.0025, 0], [-0.002, h], [0.002, h]]) { position.push(cx + dx, y, cz); normal.push(0, 0.6, 0.8); uv.push(0, y / h); }
    index.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
    for (let k = 0; k < 6; k++) {
      const p = k / 6 * 6.283, q = 0.4; v = position.length / 3;
      const at = (ang, rad, y) => { position.push(cx + Math.cos(ang) * rad, h + y, cz + Math.sin(ang) * rad); normal.push(Math.cos(ang) * 0.3, 0.9, Math.sin(ang) * 0.3 + 0.2); uv.push(1, rad / r); };
      at(p, 0.004, 0); at(p - q, r * 0.7, 0.006); at(p + q, r * 0.7, 0.006); at(p, r, 0.012);
      index.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
    }
    v = position.length / 3;
    for (let k = 0; k < 5; k++) { const p = k / 5 * 6.283; position.push(cx + Math.cos(p) * 0.008, h + 0.006, cz + Math.sin(p) * 0.008); normal.push(0, 1, 0); uv.push(2, 1); }
    index.push(v, v + 1, v + 2, v, v + 2, v + 3, v, v + 3, v + 4);
  }
  return simple(position, normal, uv, index);
}

function simple(position, normal, uv, index) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('aAo', new THREE.Float32BufferAttribute(Array.from({ length: uv.length / 2 }, (_, i) => (uv[i * 2] > 0.99 ? 1 : 0.3 + 0.7 * uv[i * 2 + 1])), 1));
  geo.setIndex(index);
  return geo;
}
