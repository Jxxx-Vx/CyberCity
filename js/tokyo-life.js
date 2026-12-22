// tokyo-life.js — Shapes for what moves in the alley: people, koi, train, steam,
// rain and lights in the sky. Units are metres; the shaders animate them.

import * as THREE from '../lib/three/three.module.min.js';
import { seededRandom } from './forest-world.js';

const attribute = (data, size) => new THREE.Float32BufferAttribute(data, size);

// Stacks elliptical rings [height, radius x, radius z, offset z] into a closed surface
function loft(rings, sides, extra = []) {
  const position = [], more = [], index = [];
  rings.forEach(([y, rx, rz, z = 0, x = 0]) => {
    for (let j = 0; j <= sides; j++) {
      const a = j / sides * Math.PI * 2;
      position.push(x + Math.cos(a) * rx, y, z + Math.sin(a) * rz);
      more.push(...extra);
    }
  });
  for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < sides; j++) {
    const q = i * (sides + 1) + j;
    index.push(q, q + 1, q + sides + 2, q, q + sides + 2, q + sides + 1);
  }
  return { position, more, index };
}

function merge(parts, name) {
  const position = [], more = [], index = [];
  for (const p of parts) {
    const at = position.length / 3;
    for (const v of p.position) position.push(v);
    for (const v of p.more) more.push(v);
    for (const i of p.index) index.push(i + at);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', attribute(position, 3));
  geo.setAttribute(name, attribute(more, 2));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
}

// Someone in a long coat under an umbrella
export function walkerGeometry() {
  const parts = [
    loft([[0.36, 0.31, 0.27, 0.02], [0.38, 0.32, 0.28, 0.02], [0.75, 0.265, 0.215, 0.01], [1.05, 0.235, 0.175], [1.28, 0.235, 0.155], [1.39, 0.215, 0.135], [1.46, 0.13, 0.12], [1.50, 0.105, 0.115]], 16, [0, 0]),
    loft([[1.46, 0.11, 0.115, 0.01], [1.54, 0.135, 0.145, 0.015], [1.64, 0.14, 0.155, 0.015], [1.73, 0.115, 0.13, 0.02], [1.79, 0.05, 0.06, 0.04], [1.80, 0.001, 0.001, 0.04]], 14, [0, 0]),
    loft([[1.38, 0.075, 0.075, 0.02, 0.20], [1.12, 0.08, 0.08, -0.04, 0.265], [1.06, 0.075, 0.08, -0.14, 0.22], [1.20, 0.055, 0.055, -0.25, 0.14]], 8, [0, 0]),
    loft([[1.38, 0.075, 0.075, 0.02, -0.20], [1.05, 0.08, 0.08, 0.02, -0.285], [0.80, 0.065, 0.065, -0.02, -0.30], [0.72, 0.03, 0.035, -0.02, -0.30]], 8, [0, 0]),
    loft([[1.0, 0.008, 0.008, -0.24, 0.12], [2.12, 0.006, 0.006, -0.10, 0.03]], 5, [0, 0]),
    loft([[0.70, 0.05, 0.12, 0, -0.33], [0.42, 0.06, 0.15, 0, -0.34], [0.41, 0.001, 0.001, 0, -0.34]], 8, [4, 0]),
  ];
  for (const [side, id] of [[0.085, 1], [-0.085, 2]]) {
    parts.push(loft([[0.80, 0.09, 0.09, 0, side], [0.32, 0.075, 0.08, 0, side], [0.30, 0.085, 0.09, 0, side], [0.10, 0.065, 0.07, 0, side], [0.06, 0.06, 0.13, -0.05, side], [0.0, 0.06, 0.14, -0.05, side]], 8, [id, 0.82]));
  }
  // Eight panels, slightly scalloped
  const canopy = { position: [], more: [], index: [] };
  const rings = 5, sides = 32;
  for (let i = 0; i <= rings; i++) for (let j = 0; j <= sides; j++) {
    const a = j / sides * Math.PI * 2, t = i / rings, rib = Math.abs(Math.cos(a * 4)), r = 0.56 * t * (0.94 + 0.06 * rib);
    canopy.position.push(0.03 + Math.cos(a) * r, 2.10 - 0.24 * t * t - 0.025 * t * (1 - rib), -0.10 + Math.sin(a) * r);
    canopy.more.push(3, 0);
    if (i < rings && j < sides) { const q = i * (sides + 1) + j; canopy.index.push(q, q + 1, q + sides + 2, q, q + sides + 2, q + sides + 1); }
  }
  parts.push(canopy);
  return merge(parts, 'aPart');
}

// Nose at 0, tail tip at 1. Fins are flat sheets with their own movement.
export function koiGeometry() {
  const parts = [], sides = 16, steps = 26;
  const width = (t) => 0.25 * Math.pow(Math.sin(Math.PI * Math.min(1, Math.pow(t, 0.62) * 0.97 + 0.03)), 0.75) * (1 - t * 0.35) + 0.012;
  const body = { position: [], more: [], index: [] };
  for (let i = 0; i <= steps; i++) for (let j = 0; j <= sides; j++) {
    const t = i / steps * 0.8, w = width(t / 0.8), a = j / sides * Math.PI * 2;
    body.position.push(Math.cos(a) * w * 0.82, Math.sin(a) * w * 1.08 + 0.02, 0);
    body.more.push(t, 0);
    if (i < steps && j < sides) { const q = i * (sides + 1) + j; body.index.push(q, q + 1, q + sides + 2, q, q + sides + 2, q + sides + 1); }
  }
  parts.push(body);
  const sheet = (rows, cols, at, fin) => {
    const s = { position: [], more: [], index: [] };
    for (let i = 0; i <= rows; i++) for (let j = 0; j <= cols; j++) {
      const [x, y, t] = at(i / rows, j / cols);
      s.position.push(x, y, 0);
      s.more.push(t, fin);
      if (i < rows && j < cols) { const q = i * (cols + 1) + j; s.index.push(q, q + 1, q + cols + 2, q, q + cols + 2, q + cols + 1); }
    }
    parts.push(s);
  };
  sheet(10, 8, (a, b) => [0.02 * Math.sin(b * 9), (b - 0.5) * (0.10 + a * 0.78), 0.78 + a * (0.16 + 0.20 * Math.abs(b - 0.5) * 2)], 2);   // tail
  sheet(8, 4, (a, b) => [0, 0.20 + b * 0.26 * Math.sin(Math.PI * Math.pow(a, 0.6)) - 0.06 * a, 0.26 + a * 0.32 + b * 0.06], 2);          // back
  for (const s of [-1, 1]) {
    sheet(5, 5, (a, b) => [s * (0.15 + a * 0.17), -0.12 - a * 0.13, 0.20 + b * 0.09 * (0.5 + a) + a * 0.13], 1);
    sheet(4, 4, (a, b) => [s * (0.09 + a * 0.08), -0.15 - a * 0.10, 0.46 + b * 0.06 + a * 0.08], 1);
  }
  // The shader places points by their share of the length, so normals need the real shape
  const geo = merge(parts, 'aBody'), p = geo.attributes.position, b = geo.attributes.aBody;
  for (let i = 0; i < p.count; i++) p.setZ(i, -b.getX(i) * 3);
  geo.computeVertexNormals();
  for (let i = 0; i < p.count; i++) p.setZ(i, 0);
  return geo;
}

export const TRAIN_LENGTH = 90;
export function trainGeometry() {
  const parts = [];
  for (let i = 0; i < 5; i++) {
    const car = new THREE.BoxGeometry(17.5, 2.45, 2.7).translate(i * 18 + 9, 8.62, -29), under = new THREE.BoxGeometry(16, 0.5, 2.2).translate(i * 18 + 9, 7.2, -29);
    for (const g of [car, under]) parts.push({ position: [...g.attributes.position.array], more: new Array(g.attributes.position.count * 2).fill(0), index: [...g.index.array] });
  }
  return merge(parts, 'aNone');
}

function quads(count, attributes) {
  const geo = new THREE.InstancedBufferGeometry(), quad = new THREE.PlaneGeometry(1, 1);
  geo.index = quad.index;
  geo.setAttribute('position', quad.attributes.position);
  for (const [name, data] of Object.entries(attributes)) geo.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(data), 4));
  geo.instanceCount = count;
  return geo;
}

export function steamGeometry() {
  const random = seededRandom(9), puffs = [];
  // x, y, z, size, puffs, rise, strength, sideways
  for (const [x, y, z, size, n, rise, strength, side] of [
    [2.25, 2.35, -4.7, 0.95, 12, 2.6, 0.62, -0.55], [0.62, 0.05, -5.4, 0.9, 12, 2.3, 0.42, 0.25], [-2.35, 2.2, -5.9, 0.6, 7, 2.0, 0.34, 0.5],
    [2.3, 2.3, -13.2, 0.9, 8, 2.6, 0.5, -0.5], [-1.1, 0.05, -15.5, 1.2, 9, 2.8, 0.42, 0.4], [2.1, 3.2, -9.0, 0.7, 6, 2.4, 0.3, -0.3], [0.4, 0.05, -23.5, 2.0, 9, 3.6, 0.4, 0.4],
  ]) for (let i = 0; i < n; i++) puffs.push({ place: [x + (random() - 0.5) * 0.3, y, z + (random() - 0.5) * 0.3, size], puff: [(i + random() * 0.6) / n, rise, strength, side] });
  puffs.sort((a, b) => a.place[2] - b.place[2]);
  return quads(puffs.length, { iPlace: puffs.flatMap(p => p.place), iPuff: puffs.flatMap(p => p.puff) });
}

export function fallGeometry() {
  const random = seededRandom(21), seeds = [], drops = 5200, drips = 46;
  for (let i = 0; i < drops + drips; i++) seeds.push(random(), random(), random(), i < drops ? random() : 2);
  return quads(drops + drips, { iSeed: seeds });
}

export function lightsGeometry() {
  const random = seededRandom(3), position = [], seeds = [];
  for (const [x, y, z] of [[-10, 53, -70], [-4, 53, -70], [9.5, 67, -76], [-9, 119, -125], [7, 119, -125], [-15, 151, -178], [7, 177, -213], [26, 103, -130], [14, 103, -130], [-34, 93, -118], [34, 141, -198], [-34, 169, -250]]) {
    position.push(x, y, z); seeds.push(0, random(), 0, 1.5);
  }
  for (let i = 0; i < 34; i++) {
    position.push((random() - 0.5) * 30, 24 + random() * 74, -62 - random() * 120);
    seeds.push(1, random(), (random() < 0.5 ? -1 : 1) * (1.6 + random() * 2.2), 0.7);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', attribute(position, 3));
  geo.setAttribute('aSeed', attribute(seeds, 4));
  return geo;
}
