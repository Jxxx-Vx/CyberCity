// apocalypse.js — Meteor apocalypse weather mode
// Meteors, building destruction, debris physics, camera shake, fire effects

import * as THREE from '../lib/three/three.module.min.js';
import { getSceneRefs } from './city.js';

// ─── State ──────────────────────────────────────────────────────────────────

let active = false;
let autoSpawn = true;
let scene = null;
let camera = null;
let cameraBasePos = null;

const meteors = [];
const debris = [];
const explosions = [];
const fires = [];

let spawnTimer = 0;
const SPAWN_INTERVAL = 0.8;
const MAX_METEORS = 12;
const GRAVITY = -240;
const DEBRIS_PER_BUILDING = 8;
const DEBRIS_LIFETIME = 2;

let shakeIntensity = 0;
const SHAKE_DECAY = 3.0;

// Reusable geometry + materials (created once, shared across all instances)
let meteorGeo, meteorTrailGeo, debrisGeo, shockwaveGeo, emberGeo;
let meteorCoreMat, meteorTrailMat, debrisBaseMat, shockwaveBaseMat, emberBaseMat;

// Pre-allocated vectors + frustum for visibility checks
const _v = new THREE.Vector3();
const _box = new THREE.Box3();
const _down = new THREE.Vector3(0, -1, 0);
const _frustum = new THREE.Frustum();
const _projScreenMatrix = new THREE.Matrix4();
const _raycaster = new THREE.Raycaster();
const _mouse = new THREE.Vector2();
const _groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

// ─── Init / Cleanup ─────────────────────────────────────────────────────────

function ensureMaterials() {
  if (meteorGeo) return;

  meteorGeo = new THREE.IcosahedronGeometry(6, 0);
  meteorCoreMat = new THREE.MeshBasicMaterial({ color: 0xff6600 });

  meteorTrailGeo = new THREE.ConeGeometry(4, 40, 4);
  meteorTrailGeo.translate(0, 20, 0);
  meteorTrailMat = new THREE.MeshBasicMaterial({
    color: 0xff3300,
    transparent: true,
    opacity: 0.6,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  debrisGeo = new THREE.BoxGeometry(1, 1, 1);
  debrisBaseMat = new THREE.MeshBasicMaterial({
    color: 0x665544,
    transparent: true,
    opacity: 1,
  });

  shockwaveGeo = new THREE.RingGeometry(1, 1.5, 16);
  shockwaveGeo.rotateX(-Math.PI / 2);
  shockwaveBaseMat = new THREE.MeshBasicMaterial({
    color: 0xff6600,
    transparent: true,
    opacity: 0.8,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  emberGeo = new THREE.SphereGeometry(0.5, 3, 3);
  emberBaseMat = new THREE.MeshBasicMaterial({
    color: 0xff8800,
    transparent: true,
    opacity: 1,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
}

function onApocalypseClick(e) {
  if (!active || !camera || e.defaultPrevented) return; // prevented: it ended a drag

  _mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
  _mouse.y = -(e.clientY / window.innerHeight) * 2 + 1;

  _raycaster.setFromCamera(_mouse, camera);
  const hit = _raycaster.ray.intersectPlane(_groundPlane, _v);
  if (!hit) return;

  spawnMeteorAt(hit.x, hit.z, true);
}

export function startApocalypse(options = {}) {
  if (active) return;
  active = true;
  autoSpawn = options.autoSpawn !== false;

  const refs = getSceneRefs();
  scene = refs.scene;
  camera = refs.camera;
  cameraBasePos = camera.position.clone();

  refs.renderer.domElement.addEventListener('click', onApocalypseClick);

  ensureMaterials();
  spawnTimer = 1.5;

  gsap.to(refs.scene.fog.color, { r: 0.15, g: 0.03, b: 0.02, duration: 3 });
  gsap.to(refs.scene.fog, { far: 2000, duration: 3 });
  gsap.to(refs.ambientLight.color, { r: 0.3, g: 0.1, b: 0.05, duration: 3 });
  gsap.to(refs.ambientLight, { intensity: .5, duration: 3 });
  gsap.to(refs.bloomPass, { strength: 7, duration: 3 });
}

export const isApocalypseActive = () => active;

export function stopApocalypse() {
  if (!active) return;
  active = false;

  getSceneRefs().renderer.domElement.removeEventListener('click', onApocalypseClick);

  for (const m of meteors) removeMeteorMeshes(m);
  meteors.length = 0;

  for (const d of debris) scene.remove(d.mesh);
  debris.length = 0;

  for (const e of explosions) scene.remove(e.mesh);
  explosions.length = 0;

  if (cameraBasePos) {
    camera.position.copy(cameraBasePos);
    cameraBasePos = null;
  }
  shakeIntensity = 0;

  const refs = getSceneRefs();
  for (const b of refs.cityBuildings) {
    if (b.userData.destroyed) {
      b.visible = true;
      b.userData.destroyed = false;
    }
  }

  scene = null;
  camera = null;
}

// ─── Update (called each frame from weather.js) ─────────────────────────────

export function updateApocalypse(dt) {
  if (!active || !scene) return;

  if (autoSpawn) {
    spawnTimer -= dt;
    if (spawnTimer <= 0 && meteors.length < MAX_METEORS) {
      spawnMeteor();
      spawnTimer = SPAWN_INTERVAL * (0.7 + Math.random() * 0.6);
    }
  }

  // Meteors
  for (let i = meteors.length - 1; i >= 0; i--) {
    const m = meteors[i];
    m.vel.y += GRAVITY * 0.5 * dt;
    m.pos.x += m.vel.x * dt;
    m.pos.y += m.vel.y * dt;
    m.pos.z += m.vel.z * dt;

    m.core.position.copy(m.pos);
    m.trail.position.copy(m.pos);
    m.light.position.copy(m.pos);

    _v.copy(m.vel).normalize();
    m.trail.quaternion.setFromUnitVectors(_down, _v);

    if (m.pos.y <= 5) {
      triggerImpact(m.pos.x, m.pos.z, m.size);
      removeMeteorMeshes(m);
      meteors.splice(i, 1);
    }
  }

  // Debris physics
  for (let i = debris.length - 1; i >= 0; i--) {
    const d = debris[i];
    d.age += dt;

    if (d.age > DEBRIS_LIFETIME) {
      scene.remove(d.mesh);
      debris.splice(i, 1);
      continue;
    }

    if (d.settled) continue;

    d.vel.y += GRAVITY * dt;
    d.pos.x += d.vel.x * dt;
    d.pos.y += d.vel.y * dt;
    d.pos.z += d.vel.z * dt;

    if (d.pos.y < d.halfSize) {
      d.pos.y = d.halfSize;
      d.vel.y *= -0.3;
      d.vel.x *= 0.7;
      d.vel.z *= 0.7;
      d.angVel.multiplyScalar(0.5);

      if (Math.abs(d.vel.y) < 5) {
        d.vel.set(0, 0, 0);
        d.angVel.set(0, 0, 0);
        d.settled = true;
      }
    }

    d.mesh.rotation.x += d.angVel.x * dt;
    d.mesh.rotation.y += d.angVel.y * dt;
    d.mesh.rotation.z += d.angVel.z * dt;
    d.mesh.position.copy(d.pos);
  }

  // Shockwaves
  for (let i = explosions.length - 1; i >= 0; i--) {
    const e = explosions[i];
    e.age += dt;
    const progress = e.age / e.duration;

    if (progress >= 1) {
      scene.remove(e.mesh);
      explosions.splice(i, 1);
      continue;
    }

    const scale = 1 + progress * e.maxScale;
    e.mesh.scale.set(scale, scale, scale);
    e.mesh.material.opacity = 0.8 * (1 - progress);
  }

  // Camera shake
  if (shakeIntensity > 0.01) {
    const ox = (Math.random() - 0.5) * shakeIntensity;
    const oy = (Math.random() - 0.5) * shakeIntensity;
    const oz = (Math.random() - 0.5) * shakeIntensity;
    camera.position.set(
      cameraBasePos.x + ox,
      cameraBasePos.y + oy,
      cameraBasePos.z + oz
    );
    shakeIntensity *= Math.exp(-SHAKE_DECAY * dt);
  } else if (shakeIntensity > 0) {
    camera.position.copy(cameraBasePos);
    shakeIntensity = 0;
  }
}

// ─── Meteor spawn ───────────────────────────────────────────────────────────

function spawnMeteor() {
  // Build list of visible, non-destroyed buildings using camera frustum
  _projScreenMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  _frustum.setFromProjectionMatrix(_projScreenMatrix);

  const buildings = getSceneRefs().cityBuildings;
  const visible = [];
  for (const b of buildings) {
    if (b.userData.destroyed || !b.visible) continue;
    _v.copy(b.position);
    if (_frustum.containsPoint(_v)) visible.push(b);
  }

  if (visible.length === 0) return;

  // Sort by distance to camera (closest first), bias pick toward closest
  const cp = cameraBasePos;
  visible.sort((a, b) =>
    a.position.distanceToSquared(cp) - b.position.distanceToSquared(cp)
  );
  const idx = Math.floor(Math.pow(Math.random(), 2.2) * visible.length);
  const target = visible[idx];
  const tx = target.position.x + (Math.random() - 0.5) * 20;
  const tz = target.position.z + (Math.random() - 0.5) * 20;

  spawnMeteorAt(tx, tz);
}

function spawnMeteorAt(tx, tz, fast) {
  // Random approach direction and angle variety
  const approachDir = Math.random() * Math.PI * 2;
  const hOffset = fast ? 40 + Math.random() * 120 : 80 + Math.random() * 350;
  const x = tx + Math.cos(approachDir) * hOffset;
  const z = tz + Math.sin(approachDir) * hOffset;
  const y = fast ? 180 + Math.random() * 80 : 400 + Math.random() * 300;

  // Roll meteor size: small (65%), medium (25%), large (10%)
  const r = Math.random();
  const size = r < 0.10 ? 3.0 : r < 0.35 ? 1.8 : 1.0;

  const core = new THREE.Mesh(meteorGeo, meteorCoreMat);
  core.scale.setScalar(size);
  core.position.set(x, y, z);
  scene.add(core);

  const trail = new THREE.Mesh(meteorTrailGeo, meteorTrailMat);
  trail.scale.setScalar(size);
  trail.position.set(x, y, z);
  scene.add(trail);

  const light = new THREE.PointLight(0xff4400, 200 * size * size, 300 * size, 2);
  light.position.set(x, y, z);
  scene.add(light);

  // Aim toward target — horizontal velocity computed from estimated fall time
  const ddx = tx - x;
  const ddz = tz - z;
  const vy = -180 - Math.random() * 120;
  const fallTime = y / (Math.abs(vy) + 80);   // rough estimate with gravity
  const vx = ddx / fallTime + (Math.random() - 0.5) * 20;
  const vz = ddz / fallTime + (Math.random() - 0.5) * 20;

  meteors.push({
    core, trail, light, size,
    pos: new THREE.Vector3(x, y, z),
    vel: new THREE.Vector3(vx, vy, vz),
  });
}

function removeMeteorMeshes(m) {
  scene.remove(m.core);
  scene.remove(m.trail);
  scene.remove(m.light);
  m.light.dispose();
}

// ─── Impact ─────────────────────────────────────────────────────────────────

function triggerImpact(x, z, size) {
  shakeIntensity = Math.max(shakeIntensity, 12 * size);
  cameraBasePos.copy(camera.position);

  const flash = new THREE.PointLight(0xffffff, 500 * size, 500 * size, 2);
  flash.position.set(x, 30, z);
  scene.add(flash);
  gsap.to(flash, { intensity: 0, duration: 0.6 + size * 0.3, onComplete: () => {
    flash.removeFromParent();
    flash.dispose();
  }});

  const ring = new THREE.Mesh(shockwaveGeo, shockwaveBaseMat.clone());
  ring.position.set(x, 2, z);
  scene.add(ring);
  explosions.push({ mesh: ring, age: 0, duration: 1.0 + size * 0.4, maxScale: 150 * size });

  // Blast radius and building count scale with meteor size
  const blastRadius = 120 * size;
  const maxDestroy = size >= 3 ? 9 : size >= 1.8 ? 4 : 1;
  destroyBuildings(x, z, blastRadius, maxDestroy);
}

// ─── Building destruction ───────────────────────────────────────────────────

function destroyBuildings(impactX, impactZ, radius, maxCount) {
  const buildings = getSceneRefs().cityBuildings;
  const targets = [];

  for (const b of buildings) {
    if (b.userData.destroyed || !b.visible) continue;
    const dx = b.position.x - impactX;
    const dz = b.position.z - impactZ;
    const dist = Math.sqrt(dx * dx + dz * dz);
    if (dist < radius) targets.push({ b, dist });
  }

  targets.sort((a, b) => a.dist - b.dist);
  const count = Math.min(targets.length, maxCount);

  const mat = debrisBaseMat.clone();
  for (let t = 0; t < count; t++) {
    const building = targets[t].b;

    _box.setFromObject(building);
    const size = new THREE.Vector3();
    _box.getSize(size);
    const center = new THREE.Vector3();
    _box.getCenter(center);

    building.visible = false;
    building.userData.destroyed = true;
    const { color, size: chunk = 1 } = building.userData.debris || {}; // e.g. splintered trees
    if (color !== undefined) mat.color.set(color);

    for (let i = 0; i < DEBRIS_PER_BUILDING; i++) {
      const sx = 2 + Math.random() * (size.x * 0.15);
      const sy = 2 + Math.random() * (size.y * 0.08);
      const sz = 2 + Math.random() * (size.z * 0.15);

      const mesh = new THREE.Mesh(debrisGeo, mat);
      mesh.scale.set(sx, sy, sz).multiplyScalar(chunk);

      const px = center.x + (Math.random() - 0.5) * size.x * 0.8;
      const py = center.y * Math.random() * 0.8 + 2;
      const pz = center.z + (Math.random() - 0.5) * size.z * 0.8;

      mesh.position.set(px, py, pz);
      mesh.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, Math.random() * Math.PI);
      scene.add(mesh);

      const dx = px - impactX;
      const dz = pz - impactZ;
      const dist = Math.sqrt(dx * dx + dz * dz) || 1;
      const outSpeed = 40 + Math.random() * 80;

      debris.push({
        mesh,
        pos: new THREE.Vector3(px, py, pz),
        vel: new THREE.Vector3(
          (dx / dist) * outSpeed + (Math.random() - 0.5) * 30,
          60 + Math.random() * 100,
          (dz / dist) * outSpeed + (Math.random() - 0.5) * 30,
        ),
        angVel: new THREE.Vector3(
          (Math.random() - 0.5) * 8,
          (Math.random() - 0.5) * 8,
          (Math.random() - 0.5) * 8,
        ),
        halfSize: sy * 0.5,
        age: 0,
        settled: false,
      });
    }
  }
}
