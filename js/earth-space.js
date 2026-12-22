// earth-space.js — Points and strips around the Earth: stars, satellites, aurora, meteors, ice

import * as THREE from '../lib/three/three.module.min.js';
import { seededRandom } from './forest-world.js';

const attributes = (values, index) => {
  const geo = new THREE.BufferGeometry();
  for (const [name, [data, size]] of Object.entries(values)) geo.setAttribute(name, new THREE.Float32BufferAttribute(data, size));
  if (index) geo.setIndex(index);
  return geo;
};

export function starGeometry(count = 9500, satellites = 5) {
  const random = seededRandom(11), position = [], star = [];
  for (let i = 0; i < count; i++) {
    const z = random() * 2 - 1, a = random() * Math.PI * 2, r = Math.sqrt(1 - z * z);
    position.push(r * Math.cos(a), z, r * Math.sin(a));
    star.push(Math.min(0.04 / (random() + 0.006), 2.6), random(), random(), 0);   // few bright, many faint
  }
  for (let i = 0; i < satellites; i++) { position.push(0, 1, 0); star.push(0.5, random(), (i + 0.5) / satellites, 1); }
  return attributes({ position: [position, 3], aStar: [star, 4] });
}

export function auroraGeometry(curtains = 6, along = 600, up = 14) {
  const at = [], index = [];
  for (let k = 0; k < curtains; k++) for (let i = 0; i <= along; i++) for (let j = 0; j <= up; j++) {
    const q = at.length / 3;
    at.push(i / along, j / up, k);
    if (i < along && j < up) index.push(q, q + 1, q + up + 2, q, q + up + 2, q + up + 1);
  }
  return attributes({ position: [at, 3], aCurtain: [at, 3] }, index);
}

export function meteorGeometry(count = 34) {
  const random = seededRandom(5), quad = new THREE.PlaneGeometry(1, 1), geo = new THREE.InstancedBufferGeometry(), seeds = [];
  geo.index = quad.index;
  geo.setAttribute('position', quad.attributes.position);
  for (let i = 0; i < count; i++) seeds.push(random(), (i + 0.5) / count);
  geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(new Float32Array(seeds), 2));
  geo.instanceCount = count;
  return geo;
}

export function iceGeometry(count = 1400) {
  const random = seededRandom(23), seed = Array.from({ length: count * 4 }, random);
  return attributes({ position: [new Array(count * 3).fill(0), 3], aSeed: [seed, 4] });
}
