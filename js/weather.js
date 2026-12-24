// weather.js — 3D rain/snow particles + day/night scene switching
// Controlled via /weather command

import * as THREE from '../lib/three/three.module.min.js';
import { getSceneRefs, getSceneName } from './city.js';
import { startApocalypse, stopApocalypse, updateApocalypse } from './apocalypse.js';

// ─── State ───────────────────────────────────────────────────────────────────

let precipitation = null;  // 'heavy-rain' | 'light-rain' | 'snow' | null
let timeOfDay = 'night';   // 'day' | 'night'
let sunrise = false;       // not in the city: morning light instead of night

export function getCurrentWeather() { return { precipitation, timeOfDay, sunrise }; }
let scene = null;
let camera = null;

// Sky textures (preloaded)
let skyNightTex = null;
let skyDayTex = null;

// Rain system (instanced mesh + SDF shader)
let rainMesh = null;
let rainPositions = null;
let rainVelocities = null;
let rainScales = null;

// Snow system (3 layers for texture variety)
const snowLayers = [];

// Ground fog meshes (snow only — layered planes near ground level)
const groundFogMeshes = [];

// Particle area — centered around camera
const AREA = { x: 800, y: 400, z: 800 };

// Shared TextureLoader (reused across init + createSnow)
const textureLoader = new THREE.TextureLoader();

// Pre-allocated fog color constants (avoid new THREE.Color per weather change)
const RAIN_FOG_COLOR = new THREE.Color(0x0e1225);

// ─── Night defaults (saved on init) ──────────────────────────────────────────

const groundDefaults = {
  color: null,
  emissive: null,
  emissiveIntensity: 0.1,
};

const nightDefaults = {
  fogColor: null,
  fogNear: 0,
  fogFar: 2700,
  ambientColor: null,
  ambientIntensity: 0.5,
  dirColor: null,
  dirIntensity: 0.1,
  dirPosition: null,
  bloomStrength: 7,
  emissiveIntensity: 0.4,
  pointLightIntensity: 100,
};

// Day preset — warm golden-hour sunlight, reduced bloom so neon dims naturally
const dayPreset = {
  fogColor: new THREE.Color(0x2a2035),
  fogNear: 0,
  fogFar: 2200,
  ambientColor: new THREE.Color(0xffe1a0),
  ambientIntensity: 4,
  dirColor: new THREE.Color(0xffe1a0),
  dirIntensity: 5.0,
  bloomStrength: 3,
};

// ─── Rain shaders (SDF uneven capsule — teardrop shape) ─────────────────────

const rainVertexShader = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const rainFragmentShader = `
  varying vec2 vUv;

  float sdUnevenCapsule(vec2 p, float r1, float r2, float h) {
    p.x = abs(p.x);
    float b = (r1 - r2) / h;
    float a = sqrt(1.0 - b * b);
    float k = dot(p, vec2(-b, a));
    if (k < 0.0) return length(p) - r1;
    if (k > a * h) return length(p - vec2(0.0, h)) - r2;
    return dot(p, vec2(a, b)) - r1;
  }

  void main() {
    vec2 coord = (vUv - 0.5) * 10.0;
    float d = sdUnevenCapsule(coord, 0.05, 0.0, 2.0);
    d = 1.0 - smoothstep(0.0, 0.05, d);
    if (d < 0.01) discard;
    gl_FragColor = vec4(0.65, 0.82, 1.0, d * 0.18);
  }
`;

// ─── Lightning ──────────────────────────────────────────────────────────────

let lightningTimeout = null;
let lightningActive = false;
const activeBolts = [];  // { mesh, light, born }

function startLightning() {
  if (lightningActive) return;
  lightningActive = true;
  scheduleLightning();
}

function stopLightning() {
  lightningActive = false;
  clearTimeout(lightningTimeout);
  lightningTimeout = null;
  // Clean up any remaining bolts
  for (const bolt of activeBolts) {
    scene.remove(bolt.mesh);
    scene.remove(bolt.light);
    bolt.mesh.traverse(child => {
      if (child.geometry) child.geometry.dispose();
      if (child.material) child.material.dispose();
    });
  }
  activeBolts.length = 0;
}

function scheduleLightning() {
  if (!lightningActive) return;
  const delay = 4000 + Math.random() * 7000;
  lightningTimeout = setTimeout(() => {
    triggerLightningStrike();
    scheduleLightning();
  }, delay);
}

/**
 * Build a jagged lightning bolt path from top to bottom.
 * Returns a Float32Array of xyz positions for LineSegments.
 */
/**
 * Build a jagged lightning bolt as a Group of TubeGeometry meshes.
 * Each segment (main + branches) is a tube with actual radius for visible thickness.
 */
function buildBoltMesh(startX, startY, startZ, endY, segments, spread, material) {
  const group = new THREE.Group();
  const stepY = (startY - endY) / segments;
  const mainRadius = .8;
  const branchRadius = 0.3;

  // Build the main bolt spine as Vector3 waypoints
  const spine = [new THREE.Vector3(startX, startY, startZ)];
  let x = startX, y = startY, z = startZ;

  for (let i = 0; i < segments; i++) {
    x += (Math.random() - 0.5) * spread;
    y -= stepY + Math.random() * stepY * 0.3;
    z += (Math.random() - 0.5) * spread;
    spine.push(new THREE.Vector3(x, y, z));

    // Random branch (~25% chance)
    if (Math.random() < 0.25) {
      const branchPts = [new THREE.Vector3(x, y, z)];
      let bx = x, by = y, bz = z;
      const branchSegs = 2 + Math.floor(Math.random() * 3);
      for (let b = 0; b < branchSegs; b++) {
        bx += (Math.random() - 0.5) * spread * 1.2;
        by -= stepY * (0.5 + Math.random() * 0.5);
        bz += (Math.random() - 0.5) * spread * 1.2;
        branchPts.push(new THREE.Vector3(bx, by, bz));
      }
      if (branchPts.length >= 2) {
        const branchCurve = new THREE.CatmullRomCurve3(branchPts);
        const branchGeo = new THREE.TubeGeometry(branchCurve, branchPts.length * 3, branchRadius, 4, false);
        group.add(new THREE.Mesh(branchGeo, material));
      }
    }
  }

  // Main bolt tube
  if (spine.length >= 2) {
    const mainCurve = new THREE.CatmullRomCurve3(spine);
    const mainGeo = new THREE.TubeGeometry(mainCurve, segments * 3, mainRadius, 5, false);
    group.add(new THREE.Mesh(mainGeo, material));
  }

  return group;
}

function triggerLightningStrike(targetX, targetZ) {
  if (getSceneName() === 'earth') return;  // seen from space: that scene has storms of its own, without the flashes
  const refs = getSceneRefs();
  const flashEl = document.getElementById('lightning-flash');
  if (!scene || !camera) return;

  const isBig = Math.random() < 0.3;
  const intensity = isBig ? 1.2 : 0.6 + Math.random() * 0.3;

  let cx, cz;
  if (targetX !== undefined && targetZ !== undefined) {
    // Click-spawned: strike at the clicked position with small jitter
    cx = targetX + (Math.random() - 0.5) * 40;
    cz = targetZ + (Math.random() - 0.5) * 40;
  } else {
    // Auto-spawned: project camera view direction onto ground plane (Y=0)
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    let lookX, lookZ;
    if (dir.y < -0.01) {
      const t = -camera.position.y / dir.y;
      lookX = camera.position.x + dir.x * t;
      lookZ = camera.position.z + dir.z * t;
    } else {
      lookX = camera.position.x + dir.x * 400;
      lookZ = camera.position.z + dir.z * 400;
    }
    cx = lookX + (Math.random() - 0.5) * 350;
    cz = lookZ + (Math.random() - 0.5) * 350;
  }
  const topY = 350 + Math.random() * 100;
  const bottomY = Math.random() * 30;

  // 1) 3D Lightning bolt geometry (tube meshes for visible thickness)
  const segments = isBig ? 14 : 9;
  const spread = isBig ? 50 : 30;

  const material = new THREE.MeshBasicMaterial({
    color: 0xccddff,
    transparent: true,
    opacity: 1.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const boltMesh = buildBoltMesh(cx, topY, cz, bottomY, segments, spread, material);
  scene.add(boltMesh);

  // 2) Point light at the strike origin — illuminates nearby buildings
  const lightColor = 0xaabbff;
  const lightIntensity = isBig ? 4000 : 1500 + Math.random() * 1000;
  const lightDecay = 1.5;
  const pointLight = new THREE.PointLight(lightColor, lightIntensity, 800, lightDecay);
  pointLight.position.set(cx, topY * 0.6, cz);
  scene.add(pointLight);

  // Track for cleanup
  const bolt = { mesh: boltMesh, light: pointLight, born: performance.now() };
  activeBolts.push(bolt);

  // Afterimage effect: bolt holds at full brightness, then slowly fades
  if (typeof gsap !== 'undefined') {
    const hold = isBig ? 0.15 : 0.1;          // hold at full opacity
    const fadeDur = isBig ? 1.6 : 1.1;        // long slow fade for afterimage
    const lightFade = isBig ? 1.4 : 0.8;      // light fades faster than bolt

    // Light fades first (illumination doesn't linger as long as the bolt shape)
    gsap.to(pointLight, { intensity: 0, duration: lightFade, delay: hold, ease: 'power2.out' });

    // Bolt holds bright, then slow fade to zero
    gsap.to(material, { opacity: 0, duration: fadeDur, delay: hold, ease: 'power1.out', onComplete: () => {
      scene.remove(boltMesh);
      scene.remove(pointLight);
      boltMesh.traverse(child => {
        if (child.geometry) child.geometry.dispose();
      });
      material.dispose();
      const idx = activeBolts.indexOf(bolt);
      if (idx >= 0) activeBolts.splice(idx, 1);
    }});

    // Double-flash: briefly re-brighten for big strikes, then long afterimage fade
    if (isBig) {
      gsap.to(material, { opacity: 0.8, duration: 0.05, delay: hold + 0.15 });
      gsap.to(material, { opacity: 0, duration: 1.6, delay: hold + 0.2, ease: 'power1.out' });
      gsap.to(pointLight, { intensity: lightIntensity * 0.4, duration: 0.05, delay: hold + 0.15 });
      gsap.to(pointLight, { intensity: 0, duration: 1.0, delay: hold + 0.2, ease: 'power2.out' });
    }
  }

  // 3) Screen flash overlay (subtle, complements the 3D bolt)
  if (flashEl && typeof gsap !== 'undefined') {
    gsap.killTweensOf(flashEl);
    gsap.fromTo(flashEl,
      { opacity: intensity * 0.5 },
      { opacity: 0, duration: isBig ? 1.5 : 0.8, ease: 'power1.out' }
    );
  }

  // 4) Brief bloom spike
  if (refs.bloomPass && typeof gsap !== 'undefined') {
    const origBloom = nightDefaults.bloomStrength;
    const bloomFlash = isBig ? 12 : 9;
    gsap.killTweensOf(refs.bloomPass);
    refs.bloomPass.strength = bloomFlash;
    gsap.to(refs.bloomPass, {
      strength: origBloom,
      duration: isBig ? 1.8 : 1.0,
      ease: 'power1.out',
    });
  }

  // 5) Screen shake — short rumble via camera offset
  if (typeof gsap !== 'undefined') {
    const shakeStrength = isBig ? 6 : 3;
    const shakeDur = isBig ? 0.6 : 0.4;
    const original = { x: camera.position.x, y: camera.position.y, z: camera.position.z };
    gsap.to(camera.position, {
      x: `+=${(Math.random() - 0.5) * shakeStrength}`,
      y: `+=${(Math.random() - 0.5) * shakeStrength}`,
      z: `+=${(Math.random() - 0.5) * shakeStrength}`,
      duration: 0.05,
      repeat: Math.floor(shakeDur / 0.05),
      yoyo: true,
      ease: 'none',
      onUpdate: () => {
        camera.position.x = original.x + (Math.random() - 0.5) * shakeStrength;
        camera.position.y = original.y + (Math.random() - 0.5) * shakeStrength;
        camera.position.z = original.z + (Math.random() - 0.5) * shakeStrength;
      },
      onComplete: () => {
        camera.position.set(original.x, original.y, original.z);
      },
    });
  }
}

// ─── Init ────────────────────────────────────────────────────────────────────

const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const raycaster = new THREE.Raycaster();
const mouse = new THREE.Vector2();

function onClickLightning(e) {
  if (!lightningActive || !camera || e.defaultPrevented) return; // prevented: it ended a drag
  // Convert screen click to normalized device coordinates
  mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
  mouse.y = -(e.clientY / window.innerHeight) * 2 + 1;
  raycaster.setFromCamera(mouse, camera);
  // Intersect with the ground plane (Y=0)
  const hit = new THREE.Vector3();
  if (raycaster.ray.intersectPlane(groundPlane, hit)) {
    triggerLightningStrike(hit.x, hit.z);
  }
}

export function initWeather(sceneRef, cameraRef) {
  scene = sceneRef;
  camera = cameraRef;

  // Click to spawn lightning (only fires when lightning is active)
  document.getElementById('city-canvas')?.addEventListener('click', onClickLightning);

  // Preload sky textures
  const refs = getSceneRefs();
  skyNightTex = refs.scene.background;
  skyDayTex = textureLoader.load('assets/textures/sky_day.jpg');
  skyDayTex.mapping = THREE.EquirectangularReflectionMapping;
  skyDayTex.colorSpace = THREE.SRGBColorSpace;

  // Save night defaults
  nightDefaults.fogColor = refs.scene.fog.color.clone();
  nightDefaults.fogFar = refs.scene.fog.far;
  nightDefaults.ambientColor = refs.ambientLight.color.clone();
  nightDefaults.ambientIntensity = refs.ambientLight.intensity;
  nightDefaults.dirColor = refs.dirLight.color.clone();
  nightDefaults.dirIntensity = refs.dirLight.intensity;
  nightDefaults.dirPosition = refs.dirLight.position.clone();
  nightDefaults.bloomStrength = refs.bloomPass.strength;
  if (refs.pointLights.length > 0) {
    nightDefaults.pointLightIntensity = refs.pointLights[0].intensity;
  }
  for (const key of Object.keys(refs.materials)) {
    if (key.startsWith('building_')) {
      nightDefaults.emissiveIntensity = refs.materials[key].emissiveIntensity;
      break;
    }
  }

  // Save ground defaults
  const ground = refs.materials['ground'];
  if (ground) {
    groundDefaults.color = ground.color.clone();
    groundDefaults.emissive = ground.emissive.clone();
    groundDefaults.emissiveIntensity = ground.emissiveIntensity;
  }
}

// ─── Rain ────────────────────────────────────────────────────────────────────

function createRain(count) {
  removeRain();

  const geometry = new THREE.PlaneGeometry(6, 9);
  const material = new THREE.ShaderMaterial({
    vertexShader: rainVertexShader,
    fragmentShader: rainFragmentShader,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  rainMesh = new THREE.InstancedMesh(geometry, material, count);
  rainMesh.frustumCulled = false;

  const cx = camera.position.x;
  const cz = camera.position.z;

  rainPositions = new Float32Array(count * 3);
  rainVelocities = new Float32Array(count);
  rainScales = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    rainPositions[i * 3]     = cx + (Math.random() - 0.5) * AREA.x;
    rainPositions[i * 3 + 1] = Math.random() * AREA.y;
    rainPositions[i * 3 + 2] = cz + (Math.random() - 0.5) * AREA.z;
    rainVelocities[i] = 2.5 + Math.random() * 2.0;
    rainScales[i] = 0.5 + Math.random() * 1.0;
  }

  // Write initial matrices directly into instanceMatrix array
  // (bypasses Object3D.updateMatrix overhead for 8000 instances)
  const mat = rainMesh.instanceMatrix.array;
  for (let i = 0; i < count; i++) {
    writeRainMatrix(mat, i, rainPositions[i * 3], rainPositions[i * 3 + 1], rainPositions[i * 3 + 2], rainScales[i], 0);
  }
  rainMesh.instanceMatrix.needsUpdate = true;

  scene.add(rainMesh);
}

function removeRain() {
  if (rainMesh) {
    scene.remove(rainMesh);
    rainMesh.geometry.dispose();
    rainMesh.material.dispose();
    rainMesh = null;
    rainPositions = null;
    rainVelocities = null;
    rainScales = null;
  }
}

/**
 * Write a Y-rotation + uniform-scale + translation matrix directly into
 * the instanceMatrix Float32Array.  Column-major 4x4 layout:
 *   [s·cos  0  -s·sin  0]
 *   [0      s   0      0]
 *   [s·sin  0   s·cos  0]
 *   [tx     ty  tz     1]
 */
function writeRainMatrix(arr, idx, tx, ty, tz, s, angle) {
  const o = idx * 16;
  const c = Math.cos(angle) * s;
  const sn = Math.sin(angle) * s;
  arr[o]     = c;   arr[o+1]  = 0;  arr[o+2]  = sn;  arr[o+3]  = 0;
  arr[o+4]   = 0;   arr[o+5]  = s;  arr[o+6]  = 0;   arr[o+7]  = 0;
  arr[o+8]   = -sn; arr[o+9]  = 0;  arr[o+10] = c;   arr[o+11] = 0;
  arr[o+12]  = tx;  arr[o+13] = ty; arr[o+14] = tz;  arr[o+15] = 1;
}

function updateRainParticles(dt) {
  if (!rainMesh) return;

  const speed = dt * 60;
  const cx = camera.position.x;
  const cz = camera.position.z;
  const count = rainMesh.count;
  const mat = rainMesh.instanceMatrix.array;

  for (let i = 0; i < count; i++) {
    const i3 = i * 3;

    // Fall + wind drift
    rainPositions[i3 + 1] -= rainVelocities[i] * speed;
    rainPositions[i3] += 0.15 * speed;

    // Recycle below ground
    if (rainPositions[i3 + 1] < -10) {
      rainPositions[i3]     = cx + (Math.random() - 0.5) * AREA.x;
      rainPositions[i3 + 1] = AREA.y + Math.random() * 50;
      rainPositions[i3 + 2] = cz + (Math.random() - 0.5) * AREA.z;
      rainScales[i] = 0.5 + Math.random() * 1.0;
    }

    // Y-axis billboard angle toward camera
    const angle = Math.atan2(
      cx - rainPositions[i3],
      cz - rainPositions[i3 + 2]
    );

    // Write directly into instanceMatrix array (no Object3D overhead)
    writeRainMatrix(mat, i, rainPositions[i3], rainPositions[i3 + 1], rainPositions[i3 + 2], rainScales[i], angle);
  }

  rainMesh.instanceMatrix.needsUpdate = true;
}

// ─── Snow ────────────────────────────────────────────────────────────────────

function createSnow(totalCount) {
  removeSnow();

  const textures = [
    textureLoader.load('assets/textures/sprites/snowflake1.png'),
    textureLoader.load('assets/textures/sprites/snowflake2.png'),
    textureLoader.load('assets/textures/sprites/snowflake3.png'),
  ];

  const perLayer = Math.ceil(totalCount / 3);

  for (let l = 0; l < 3; l++) {
    const positions = new Float32Array(perLayer * 3);
    const velocities = new Float32Array(perLayer);
    const phases = new Float32Array(perLayer);

    for (let i = 0; i < perLayer; i++) {
      positions[i * 3]     = (Math.random() - 0.5) * AREA.x;
      positions[i * 3 + 1] = Math.random() * AREA.y;
      positions[i * 3 + 2] = (Math.random() - 0.5) * AREA.z;
      velocities[i] = 0.3 + Math.random() * 0.4;
      phases[i] = Math.random() * Math.PI * 2;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));

    const material = new THREE.PointsMaterial({
      map: textures[l],
      size: 3 + l * 1.125,
      transparent: true,
      opacity: 0.7,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    });

    const points = new THREE.Points(geometry, material);
    scene.add(points);
    snowLayers.push({ points, velocities, phases });
  }
}

function removeSnow() {
  for (const layer of snowLayers) {
    scene.remove(layer.points);
    layer.points.geometry.dispose();
    layer.points.material.map?.dispose();
    layer.points.material.dispose();
  }
  snowLayers.length = 0;
}

function updateSnowParticles(dt, elapsed) {
  if (snowLayers.length === 0) return;
  const speed = dt * 60;
  const cx = camera.position.x;
  const cz = camera.position.z;

  for (const layer of snowLayers) {
    const pos = layer.points.geometry.attributes.position.array;
    const count = pos.length / 3;

    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      pos[i3 + 1] -= layer.velocities[i] * speed;

      // Sine-wave horizontal drift (snowflake wobble)
      pos[i3]     += Math.sin(elapsed * 0.8 + layer.phases[i]) * 0.12 * speed;
      pos[i3 + 2] += Math.cos(elapsed * 0.6 + layer.phases[i] * 1.3) * 0.08 * speed;

      // Recycle
      if (pos[i3 + 1] < -10) {
        pos[i3]     = cx + (Math.random() - 0.5) * AREA.x;
        pos[i3 + 1] = AREA.y + Math.random() * 50;
        pos[i3 + 2] = cz + (Math.random() - 0.5) * AREA.z;
      }
    }
    layer.points.geometry.attributes.position.needsUpdate = true;
  }
}

// ─── Ground fog (snow only) ──────────────────────────────────────────────────

function createGroundFogTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  // Radial gradient — solid center fading to transparent edges
  const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.5, 'rgba(255,255,255,0.4)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}

function createGroundFog() {
  removeGroundFog();

  const tex = createGroundFogTexture();
  const layers = [
    { y: 3,  opacity: 0.12, scale: 1.0 },
    { y: 18, opacity: 0.07, scale: 1.2 },
    { y: 40, opacity: 0.03, scale: 1.4 },
  ];

  for (const layer of layers) {
    const geo = new THREE.PlaneGeometry(AREA.x * layer.scale, AREA.z * layer.scale);
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      color: 0x445566,
      transparent: true,
      opacity: 0,
      blending: THREE.NormalBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(camera.position.x, layer.y, camera.position.z);
    scene.add(mesh);

    gsap.to(mat, { opacity: layer.opacity, duration: 2 });
    groundFogMeshes.push(mesh);
  }
}

function removeGroundFog() {
  for (const mesh of groundFogMeshes) {
    gsap.to(mesh.material, { opacity: 0, duration: 1.5, onComplete: () => {
      scene.remove(mesh);
      mesh.geometry.dispose();
      mesh.material.map?.dispose();
      mesh.material.dispose();
    }});
  }
  groundFogMeshes.length = 0;
}

// ─── Weather fog ────────────────────────────────────────────────────────────

function restoreGround(dur) {
  const refs = getSceneRefs();
  const ground = refs.materials['ground'];
  if (ground && groundDefaults.color) {
    const g = groundDefaults;
    gsap.to(ground.color, { r: g.color.r, g: g.color.g, b: g.color.b, duration: dur });
    gsap.to(ground.emissive, { r: g.emissive.r, g: g.emissive.g, b: g.emissive.b, duration: dur });
    gsap.to(ground, { emissiveIntensity: g.emissiveIntensity, duration: dur });
  }
}

function applyWeatherFog(type) {
  const refs = getSceneRefs();
  const dur = 2;

  // Reset ground + remove ground fog when switching away from snow
  if (type !== 'snow') {
    restoreGround(dur);
    removeGroundFog();
  }

  if (type === 'heavy-rain') {
    // Dense storm fog — dark but not pitch black
    gsap.to(refs.scene.fog.color, { r: RAIN_FOG_COLOR.r, g: RAIN_FOG_COLOR.g, b: RAIN_FOG_COLOR.b, duration: dur });
    gsap.to(refs.scene.fog, { far: 900, duration: dur });
  } else if (type === 'light-rain') {
    // Light drizzle mist
    gsap.to(refs.scene.fog.color, { r: RAIN_FOG_COLOR.r, g: RAIN_FOG_COLOR.g, b: RAIN_FOG_COLOR.b, duration: dur });
    gsap.to(refs.scene.fog, { far: 1200, duration: dur });
  } else if (type === 'snow') {
    // Ground-level fog planes instead of scene-wide fog
    createGroundFog();

    // Whiten the ground — snow-covered streets
    const ground = refs.materials['ground'];
    if (ground) {
      gsap.to(ground.color, { r: 0.85, g: 0.88, b: 0.95, duration: dur });
      gsap.to(ground.emissive, { r: 0.4, g: 0.44, b: 0.45, duration: dur });
      gsap.to(ground, { emissiveIntensity: 0.15, duration: dur });
    }
  }
}

function restoreBaseFog() {
  const refs = getSceneRefs();
  const dur = 2;

  // Restore fog to whatever the current time-of-day baseline is
  if (timeOfDay === 'day') {
    const d = dayPreset;
    gsap.to(refs.scene.fog.color, { r: d.fogColor.r, g: d.fogColor.g, b: d.fogColor.b, duration: dur });
    gsap.to(refs.scene.fog, { far: d.fogFar, duration: dur });
    gsap.to(refs.ambientLight, { intensity: d.ambientIntensity, duration: dur });
  } else {
    const n = nightDefaults;
    gsap.to(refs.scene.fog.color, { r: n.fogColor.r, g: n.fogColor.g, b: n.fogColor.b, duration: dur });
    gsap.to(refs.scene.fog, { far: n.fogFar, duration: dur });
    gsap.to(refs.ambientLight, { intensity: n.ambientIntensity, duration: dur });
  }

  restoreGround(dur);
  removeGroundFog();
}

// ─── Day / Night ─────────────────────────────────────────────────────────────

function transitionToDay() {
  if (timeOfDay === 'day') return;
  timeOfDay = 'day';

  const refs = getSceneRefs();
  const d = dayPreset;
  const dur = 3;

  // Lighting color + intensity
  gsap.to(refs.scene.fog.color, { r: d.fogColor.r, g: d.fogColor.g, b: d.fogColor.b, duration: dur });
  gsap.to(refs.scene.fog, { far: d.fogFar, duration: dur });
  gsap.to(refs.ambientLight.color, { r: d.ambientColor.r, g: d.ambientColor.g, b: d.ambientColor.b, duration: dur });
  gsap.to(refs.ambientLight, { intensity: d.ambientIntensity, duration: dur });
  gsap.to(refs.dirLight.color, { r: d.dirColor.r, g: d.dirColor.g, b: d.dirColor.b, duration: dur });
  gsap.to(refs.dirLight, { intensity: d.dirIntensity, duration: dur });
  gsap.to(refs.bloomPass, { strength: d.bloomStrength, duration: dur });

  // Swap sky texture midway through transition (fog hides the hard cut)
  // Dim sky background so it doesn't wash everything out
  if (skyDayTex) {
    gsap.delayedCall(dur * 0.4, () => { refs.scene.background = skyDayTex; });
    gsap.to(refs.scene, { backgroundIntensity: 1, duration: dur });
  }

  // Raise sun angle — steeper from above for daylight shadow direction
  gsap.to(refs.dirLight.position, { x: 0.5, y: 1, z: 0.6, duration: dur });

  // Dim point lights so neon doesn't overpower the sunlight feel
  for (const light of refs.pointLights) {
    gsap.to(light, { intensity: 20, duration: dur });
  }

  // Reduce building emissive glow (neon signs dim in daylight)
  for (const key of Object.keys(refs.materials)) {
    if (key.startsWith('building_')) {
      gsap.to(refs.materials[key], { emissiveIntensity: 0.6, duration: dur });
    }
  }

  // Darken ground — muted asphalt tone instead of blue neon glow
  const ground = refs.materials['ground'];
  if (ground) {
    gsap.to(ground.color, { r: 0.35, g: 0.32, b: 0.5, duration: dur });
    gsap.to(ground.emissive, { r: 0.15, g: 0.12, b: 0.1, duration: dur });
    gsap.to(ground, { emissiveIntensity: 0.3, duration: dur });
  }

}

function transitionToNight() {
  if (timeOfDay === 'night') return;
  timeOfDay = 'night';

  const refs = getSceneRefs();
  const n = nightDefaults;
  const dur = 3;

  // Restore night lighting
  gsap.to(refs.scene.fog.color, { r: n.fogColor.r, g: n.fogColor.g, b: n.fogColor.b, duration: dur });
  gsap.to(refs.scene.fog, { far: n.fogFar, duration: dur });
  gsap.to(refs.ambientLight.color, { r: n.ambientColor.r, g: n.ambientColor.g, b: n.ambientColor.b, duration: dur });
  gsap.to(refs.ambientLight, { intensity: n.ambientIntensity, duration: dur });
  gsap.to(refs.dirLight.color, { r: n.dirColor.r, g: n.dirColor.g, b: n.dirColor.b, duration: dur });
  gsap.to(refs.dirLight, { intensity: n.dirIntensity, duration: dur });
  gsap.to(refs.bloomPass, { strength: n.bloomStrength, duration: dur });

  // Swap sky texture back midway through transition + restore brightness
  if (skyNightTex) {
    gsap.delayedCall(dur * 0.4, () => { refs.scene.background = skyNightTex; });
    gsap.to(refs.scene, { backgroundIntensity: 1, duration: dur });
  }

  // Restore original sun position
  gsap.to(refs.dirLight.position, { x: n.dirPosition.x, y: n.dirPosition.y, z: n.dirPosition.z, duration: dur });

  // Restore point light intensity
  for (const light of refs.pointLights) {
    gsap.to(light, { intensity: n.pointLightIntensity, duration: dur });
  }

  // Restore building emissive glow
  for (const key of Object.keys(refs.materials)) {
    if (key.startsWith('building_')) {
      gsap.to(refs.materials[key], { emissiveIntensity: n.emissiveIntensity, duration: dur });
    }
  }

  // Restore ground to night defaults
  restoreGround(dur);
}

// ─── Public API ──────────────────────────────────────────────────────────────

let elapsedTime = 0;

export function updateWeather(dt) {
  if (!scene) return;
  elapsedTime += dt;
  updateRainParticles(dt);
  updateSnowParticles(dt, elapsedTime);
  updateApocalypse(dt);
}

/**
 * Set weather mode. Called by /weather command.
 * @param {string} mode - 'heavy rain' | 'light rain' | 'rain' | 'snow' | 'day' | 'night' | 'sunrise' | 'clear'
 * @returns {{ action: string, message: string }}
 */
export function setWeather(mode) {
  const m = mode.toLowerCase().trim();
  if (getSceneName().startsWith('particle_') && /^(day|night|sunrise|apocalypse)/.test(m)) {
    return { action: 'error', message: `NO ${m.toUpperCase()} AMONG THE PARTICLES — TRY rain, heavy rain, snow OR clear` };
  }

  switch (m) {
    case 'heavy rain':
      removeSnow();
      stopApocalypse();
      createRain(8000);
      precipitation = 'heavy-rain';
      applyWeatherFog('heavy-rain');
      startLightning();
      return { action: 'success', message: 'HEAVY RAIN ENGAGED' };

    case 'light rain':
    case 'rain':
      removeSnow();
      stopApocalypse();
      stopLightning();
      createRain(2500);
      precipitation = 'light-rain';
      applyWeatherFog('light-rain');
      return { action: 'success', message: 'LIGHT RAIN ENGAGED' };

    case 'snow':
      removeRain();
      stopApocalypse();
      stopLightning();
      createSnow(2500);
      precipitation = 'snow';
      applyWeatherFog('snow');
      return { action: 'success', message: 'SNOWFALL ENGAGED' };

    case 'day':
      stopApocalypse();
      stopLightning();
      transitionToDay();
      sunrise = false;
      return { action: 'success', message: 'DAY MODE ENGAGED' };

    case 'night':
      stopApocalypse();
      stopLightning();
      transitionToNight();
      sunrise = false;
      return { action: 'success', message: 'NIGHT MODE RESTORED' };

    case 'sunrise':
      if (getSceneName() === 'city') return { action: 'error', message: 'THE CITY HAS NO SUNRISE — TRY /scene earth, forest OR tokyo' };
      stopApocalypse();
      stopLightning();
      transitionToNight(); // the shared scene settings the sunrise is based on
      sunrise = true;
      return { action: 'success', message: 'SUNRISE ENGAGED' };

    case 'apocalypse':
      removeRain();
      removeSnow();
      stopLightning();
      precipitation = null;
      startApocalypse();
      return { action: 'success', message: 'APOCALYPSE ENGAGED — BRACE FOR IMPACT' };

    case 'apocalypse anarchy':
      removeRain();
      removeSnow();
      stopLightning();
      precipitation = null;
      startApocalypse({ autoSpawn: false });
      return { action: 'success', message: 'APOCALYPSE SELF — CLICK TO RAIN FIRE' };

    case 'clear':
      removeRain();
      removeSnow();
      stopApocalypse();
      stopLightning();
      precipitation = null;
      restoreBaseFog();
      return { action: 'success', message: 'SKIES CLEARED' };

    default:
      return { action: 'error', message: `UNKNOWN WEATHER: ${mode.toUpperCase()}` };
  }
}
