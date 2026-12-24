// city.js — Cyberpunk skyline using synthcity assets (OBJ models + emissive textures + bloom)

import * as THREE from '../lib/three/three.module.min.js';
import { OBJLoader } from '../lib/three/addons/loaders/OBJLoader.js';
import { OrbitControls } from '../lib/three/addons/controls/OrbitControls.js';
import { EffectComposer } from '../lib/three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from '../lib/three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from '../lib/three/addons/postprocessing/UnrealBloomPass.js';
import { getCurrentWeather, updateWeather } from './weather.js';
import { isApocalypseActive } from './apocalypse.js';
import { updateAssistant } from './ai-visual.js';
import { calmMotion, DRAG_PIXELS } from './particle-light.js';
import { createTransition } from './particle-transition.js';
import { createParticleView } from './particle-view.js';
import { DEPTH_RANGE } from './stage.js';

let renderer, scene, camera, composer, bloomPass, controls;
let dirLight, ambientLight;
let clock;
const classicCity = new THREE.Group(); // everything the other scenes swap out
const MAX_TILT = Math.PI / 2 - 0.05; // stay above the ground
const WORLD_UP = new THREE.Vector3(0, 1, 0);
const tmpVecC = new THREE.Vector3();
const textureLoader = new THREE.TextureLoader();
const objLoader = new OBJLoader();

// Asset cache
const models = {};
const materials = {};
const spotlights = [];
const pointLights = [];
const droneTraffic = [];
const cityBuildings = [];  // references for apocalypse destruction

// ─── Building / texture configs ──────────────────────────────────────────────

const BUILDING_SMALL = [
  's_01_01', 's_01_02', 's_01_03',
  's_02_01', 's_02_02', 's_02_03',
  's_03_01', 's_03_02', 's_03_03',
];
const BUILDING_LARGE = ['s_04_01', 's_04_02', 's_04_03'];
const BUILDING_TOWER = ['s_05_01', 's_05_02', 's_05_03'];

const TEX_COUNT = 10; // building_01 through building_10

// ─── Init ────────────────────────────────────────────────────────────────────

export async function initCity() {
  clock = new THREE.Clock();

  const canvas = document.getElementById('city-canvas');
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  scene = new THREE.Scene();

  // Sky background
  const skyTex = textureLoader.load('assets/textures/sky_night.jpg');
  skyTex.mapping = THREE.EquirectangularReflectionMapping;
  skyTex.colorSpace = THREE.SRGBColorSpace;
  scene.background = skyTex;

  // Linear fog — synthcity night config (extended for aerial view)
  scene.fog = new THREE.Fog(0x12122a, 0, 2700);

  // Camera — top-down aerial view, rotated to break grid alignment
  camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 1, 3000);
  camera.position.set(163, 525, 250);
  camera.lookAt(-50, 0, -50);

  scene.add(classicCity);

  // Lighting — synthcity night config
  setupLighting();

  // Load all assets, then generate the city
  await loadAssets();
  generateCity();

  // Post-processing: bloom is THE key visual effect
  composer = new EffectComposer(renderer);
  composer.renderTarget2.depthTexture = new THREE.DepthTexture(1, 1);   // the one it draws the scene in; for /particle
  composer.addPass(new RenderPass(scene, camera));
  bloomPass = new UnrealBloomPass(
    new THREE.Vector2(window.innerWidth, window.innerHeight),
    7,  // strength — synthcity night mode
    1.0,  // radius
    0.0,   // threshold (everything blooms)
  );
  composer.addPass(bloomPass);

  // OrbitControls — free camera exploration of the city
  controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(-50, 0, -50);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.rotateSpeed = 0.5;
  controls.panSpeed = 0.8;
  controls.zoomSpeed = 1.0;
  controls.minDistance = 100;
  controls.maxDistance = 1500;
  controls.minPolarAngle = 0.1;
  controls.maxPolarAngle = MAX_TILT;
  controls.enablePan = true;
  controls.screenSpacePanning = true;
  controls.mouseButtons = {
    LEFT: THREE.MOUSE.ROTATE,
    MIDDLE: THREE.MOUSE.DOLLY,
    RIGHT: THREE.MOUSE.PAN,
  };
  controls.enabled = true;   // toggle with /pan
  watchDrags(renderer.domElement);
  controls.update();

  // Events
  window.addEventListener('resize', onResize);
  window.addEventListener('chat-layout', () => reframe());

  reframe({ glide: false }); // the chat may already be open

  // Render one warm-up frame to pre-compile shaders (hidden behind boot screen)
  composer.render();

  const saved = localStorage.getItem(SCENE_KEY);
  if (Object.hasOwn(OTHER_SCENES, saved)) {
    try { await switchScene(saved); } catch (err) { console.warn('[NeoTab] Could not open the saved scene:', err); }
  }
}

export function startRendering() {
  if (localStorage.getItem(PARTICLE_KEY) === 'on') setParticles(true);
  const canvas = document.getElementById('city-canvas');
  if (canvas) canvas.style.visibility = 'visible';
  animate();
}

// ─── Lighting ────────────────────────────────────────────────────────────────

function setupLighting() {
  // Synthcity night: sun = dim purple, ambient = dark blue
  dirLight = new THREE.DirectionalLight(0x8b79ff, 0.1);
  dirLight.position.set(1, 0.5, 0.25);
  classicCity.add(dirLight);

  ambientLight = new THREE.AmbientLight(0x1b2c80, .5);
  classicCity.add(ambientLight);

  // City glow lights — placed across visible area (camera at 163,525,250 → lookAt -50,0,-50)
  const lightPositions = [
    // Center of view
    [-50, 100, -50],
    [-150, 80, -150],
    [50, 100, -200],
    // Mid-range spread
    [-300, 100, -300],
    [200, 80, -350],
    [-350, 100, 0],
    [100, 100, -50],
    // Foreground (near camera, fills bottom of screen)
    [100, 80, 150],
    [-100, 100, 100],
    [250, 80, 50],
    // Far edges for depth
    [-450, 80, -450],
    [-100, 100, -500],
  ];
  for (const pos of lightPositions) {
    const hue = 0.45 + Math.random() * 0.25; // cyan-biased (0.45–0.70)
    const color = new THREE.Color().setHSL(hue, 1, 0.5);
    const light = new THREE.PointLight(color, 100, 1000, 1);
    light.position.set(pos[0], pos[1], pos[2]);
    // Store orbit data for slow rotation
    light.userData.cx = pos[0];
    light.userData.cz = pos[2];
    light.userData.radius = 30 + Math.random() * 40;
    light.userData.speed = 0.08 + Math.random() * 0.06;
    light.userData.phase = Math.random() * Math.PI * 2;
    classicCity.add(light);
    pointLights.push(light);
  }
}

// ─── Asset loading ───────────────────────────────────────────────────────────

async function loadAssets() {
  // Environment map for reflections
  const envMap = textureLoader.load('assets/textures/environment_night.jpg');
  envMap.mapping = THREE.EquirectangularReflectionMapping;

  // Create building materials (synthcity pattern: emissive map + random hue emissive color)
  for (let i = 1; i <= TEX_COUNT; i++) {
    const id = String(i).padStart(2, '0');
    const diffuse = textureLoader.load(`assets/textures/building_${id}.jpg`);
    const emissive = textureLoader.load(`assets/textures/building_${id}_em.jpg`);
    const rough = textureLoader.load(`assets/textures/building_${id}_rough.jpg`);
    diffuse.colorSpace = THREE.SRGBColorSpace;

    materials[`building_${id}`] = new THREE.MeshPhongMaterial({
      map: diffuse,
      specular: 0x8c8b8b,
      specularMap: rough,
      envMap,
      emissive: new THREE.Color(`hsl(${Math.random() * 360}, 100%, 95%)`),
      emissiveMap: emissive,
      emissiveIntensity: .4,
      bumpMap: diffuse,
      bumpScale: 5,
    });
  }

  // Preload spotlight alpha maps
  for (let i = 1; i <= 4; i++) {
    const tex = textureLoader.load(`assets/textures/spotlight_0${i}.jpg`);
    materials[`spotlight_${i}`] = tex;
  }

  // Ground material
  const groundDiffuse = textureLoader.load('assets/textures/ground.jpg');
  const groundEm = textureLoader.load('assets/textures/ground_em.jpg');
  groundDiffuse.colorSpace = THREE.SRGBColorSpace;
  groundDiffuse.wrapS = groundDiffuse.wrapT = THREE.RepeatWrapping;
  groundDiffuse.repeat.set(20, 20);
  groundEm.wrapS = groundEm.wrapT = THREE.RepeatWrapping;
  groundEm.repeat.set(20, 20);
  materials['ground'] = new THREE.MeshPhongMaterial({
    map: groundDiffuse,
    emissive: 0x0090ff,
    emissiveMap: groundEm,
    emissiveIntensity: 0.1,
    shininess: 0,
  });

  // Load OBJ models
  const allModels = [...BUILDING_SMALL, ...BUILDING_LARGE, ...BUILDING_TOWER];
  const loadPromises = allModels.map(name =>
    new Promise((resolve) => {
      objLoader.load(`assets/models/${name}.obj`,
        (obj) => { models[name] = obj; resolve(); },
        undefined,
        () => { resolve(); } // skip failures silently
      );
    })
  );
  await Promise.all(loadPromises);
}

// ─── City generation ─────────────────────────────────────────────────────────

function generateCity() {
  // Ground plane
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(4000, 4000),
    materials['ground']
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(0, -1, -100);
  classicCity.add(ground);

  const blockSize = 128;
  const roadWidth = 24;
  const cellSize = blockSize + roadWidth;

  // Generate a grid of city blocks centered under camera
  for (let gx = -6; gx <= 6; gx++) {
    for (let gz = -6; gz <= 4; gz++) {
      const cx = gx * cellSize;
      const cz = gz * cellSize - 100;

      // Distance check — circular cutoff
      const dist = Math.sqrt(cx * cx + (cz + 100) * (cz + 100));
      if (dist > 1200) continue;

      populateBlock(cx, cz, blockSize);
    }
  }

  addAmbientLife();
}

function populateBlock(bx, bz, blockSize) {
  const typeNoise = rand(0, 1);

  if (typeNoise > 0.75) {
    // Large building (single)
    const pool = typeNoise > 0.88 ? BUILDING_TOWER : BUILDING_LARGE;
    const modelName = pool[Math.floor(rand(0, pool.length))];
    const scale = rand(.5, .7);
    placeBuilding(modelName, bx, bz, scale, rand(0, 4) * 90);
  } else {
    // Standard block: 4 small buildings in a 2x2 grid
    const quarter = blockSize / 4;
    const offsets = [
      [-quarter, -quarter], [quarter, -quarter],
      [-quarter, quarter], [quarter, quarter],
    ];
    for (const [ox, oz] of offsets) {
      const modelName = BUILDING_SMALL[Math.floor(rand(0, BUILDING_SMALL.length))];
      const scale = rand(0.75,1);
      placeBuilding(modelName, bx + ox, bz + oz, scale, [0, 90, 180, 270][Math.floor(rand(0, 4))]);
    }
  }
}

function placeBuilding(modelName, x, z, scaleY, rotationDeg) {
  const template = models[modelName];
  if (!template) return;

  const mesh = template.clone();

  // Assign random building material
  const matId = String(Math.floor(rand(1, TEX_COUNT + 1))).padStart(2, '0');
  const mat = materials[`building_${matId}`];
  mesh.traverse((child) => {
    if (child.isMesh) child.material = mat;
  });

  mesh.position.set(x, 0, z);
  mesh.scale.set(scaleY, scaleY, scaleY);
  mesh.rotation.y = (rotationDeg * Math.PI) / 180;
  mesh.userData.isBuilding = true;
  classicCity.add(mesh);
  cityBuildings.push(mesh);

  // Spotlight beam — higher chance near camera's view center (-50, -50)
  const dxC = x - (-50);
  const dzC = z - (-50);
  const distFromCenter = Math.sqrt(dxC * dxC + dzC * dzC);
  const spotChance = distFromCenter < 300 ? 0.09 : distFromCenter < 600 ? 0.06 : 0.05;
  if (Math.random() < spotChance) {
    addSpotlight(x, scaleY * 60, z);
  }
}

function addSpotlight(x, y, z) {
  const beamHeight = 400;
  const beamRadius = 3;
  const geo = new THREE.CylinderGeometry(beamRadius, 1, beamHeight, 6, 1, true);
  const coreGeo = new THREE.CylinderGeometry(beamRadius * 0.35, 0.35, beamHeight * 0.7, 6, 1, true);

  const hue = 0.45 + Math.random() * 0.2; // cyan-biased beam color
  const beamColor = new THREE.Color().setHSL(hue, 1.0, 0.5);

  // MeshBasicMaterial keeps beams bright regardless of scene lighting.
  const mat = new THREE.MeshBasicMaterial({
    color: beamColor,
    transparent: true,
    opacity: 0.005,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
    fog: false,
  });

  const coreMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color().setHSL(hue, 1.0, 0.68),
    transparent: true,
    opacity: 0.03,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
    fog: false,
  });

  // Shift geometry so the pivot is at the bottom (base) of the beam
  geo.translate(0, beamHeight / 2, 0);
  coreGeo.translate(0, beamHeight * 0.7 / 2, 0);

  const beam = new THREE.Mesh(geo, mat);
  const core = new THREE.Mesh(coreGeo, coreMat);
  beam.add(core);

  // Position at building top — rotation now pivots from the base
  beam.position.set(x, y, z);
  classicCity.add(beam);

  // Add a visible source glow at the beam origin.
  const sourceGlow = new THREE.Mesh(
    new THREE.SphereGeometry(3.2, 10, 10),
    new THREE.MeshBasicMaterial({
      color: new THREE.Color().setHSL(hue, 1.0, 0.62),
      transparent: true,
      opacity: 0.05,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    })
  );
  sourceGlow.position.set(x, y + 2, z);
  classicCity.add(sourceGlow);

  const yawSpeedVal = rand(0.4, 0.7);
  const yawSweepVal = rand(0.2, 0.9);
  spotlights.push({
    beam,
    core,
    sourceGlow,
    basePosition: new THREE.Vector3(x, y, z),
    sourceBasePosition: sourceGlow.position.clone(),
    beamVector: new THREE.Vector3(),
    baseYaw: rand(0, Math.PI * 2),
    baseTilt: rand(0.06, 0.3),
    yawSweep: yawSweepVal,
    _baseYawSweep: yawSweepVal,
    yawSpeed: yawSpeedVal,
    _baseYawSpeed: yawSpeedVal,
    flickerSpeed: 5,
    phase: rand(0, Math.PI * 2),
    baseOpacity: mat.opacity,
    coreOpacity: coreMat.opacity,
  });
}

function addAmbientLife() {
  addDroneTraffic(14);
}

function addDroneTraffic(count) {
  for (let i = 0; i < count; i++) {
    const drone = new THREE.Group();

    const body = new THREE.Mesh(
      new THREE.SphereGeometry(rand(1.3, 2.5), 8, 8),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color().setHSL(0.5 + Math.random() * 0.2, 1.0, 0.55),
      })
    );
    drone.add(body);

    const light = new THREE.PointLight(
      new THREE.Color().setHSL(0.5 + Math.random() * 0.25, 1.0, 0.55),
      rand(10, 20),
      rand(80, 140),
      2
    );
    drone.add(light);

    classicCity.add(drone);

    droneTraffic.push({
      group: drone,
      centerX: rand(-900, 900),
      centerZ: rand(-1100, 700),
      radiusX: rand(70, 220),
      radiusZ: rand(70, 220),
      height: rand(85, 190),
      speed: rand(0.05, 0.14),
      bob: rand(2, 7),
      phase: rand(0, Math.PI * 2),
      dir: Math.random() < 0.5 ? -1 : 1,
    });
  }
}

// ─── Update loops ────────────────────────────────────────────────────────────


function updateAmbientLife(t) {
  updateSpotlights(t);
  updateDroneTraffic(t);
}

function updateSpotlights(t) {
  for (const s of spotlights) {
    const yaw = s.baseYaw + Math.sin(t * s.yawSpeed + s.phase) * s.yawSweep;
    const yawForwardX = Math.sin(yaw);
    const yawForwardZ = Math.cos(yaw);

    // Upward beam with per-spotlight random tilt
    s.beamVector.set(yawForwardX * s.baseTilt, 1, yawForwardZ * s.baseTilt).normalize();

    s.beam.quaternion.setFromUnitVectors(WORLD_UP, s.beamVector);
    s.beam.position.copy(s.basePosition);

    const pulse = 0.78 + Math.sin(t * s.flickerSpeed + s.phase) * 0.22;
    s.beam.material.opacity = s.baseOpacity * pulse;
    s.core.material.opacity = s.coreOpacity * pulse;
    s.sourceGlow.material.opacity = 0.08125 + Math.sin(t * (s.flickerSpeed * 1.2) + s.phase) * 0.03125;
  }
}

function updateDroneTraffic(t) {
  for (const d of droneTraffic) {
    const theta = d.phase + t * d.speed * d.dir;
    const x = d.centerX + Math.cos(theta) * d.radiusX;
    const z = d.centerZ + Math.sin(theta) * d.radiusZ;
    const y = d.height + Math.sin(t * d.speed * 4 + d.phase) * d.bob;
    d.group.position.set(x, y, z);

    // Face travel direction so motion reads clearly from overhead camera.
    const nextTheta = theta + 0.015 * d.dir;
    tmpVecC.set(
      d.centerX + Math.cos(nextTheta) * d.radiusX,
      y,
      d.centerZ + Math.sin(nextTheta) * d.radiusZ
    );
    d.group.lookAt(tmpVecC);
  }
}

// ─── Render loop ─────────────────────────────────────────────────────────────

const DEFAULT_FPS = 30;
let fpsLimit = DEFAULT_FPS, fpsInterval = 1000 / DEFAULT_FPS;
let lastFrameTime = 0;
let renderedFrames = 0;
let rafId = null;

export function setFpsLimit(fps) {
  // Particles need more than the default 30; any other limit is a choice
  fpsInterval = 1000 / ((particleView?.on || transition) && fps === DEFAULT_FPS ? 60 : fps);
  fpsLimit = fps;
}

export function pauseRendering() {
  if (rafId) {
    cancelAnimationFrame(rafId);
    rafId = null;
    endTransition();
    console.log('[NeoTab] Rendering paused');
  }
}

export function resumeRendering() {
  if (!rafId) {
    lastFrameTime = 0;
    rafId = requestAnimationFrame(animate);
    console.log('[NeoTab] Rendering resumed');
  }
}

export function getRenderedFrames() {
  const count = renderedFrames;
  renderedFrames = 0;
  return count;
}

function animate(now) {
  rafId = requestAnimationFrame(animate);
  if (now - lastFrameTime < fpsInterval) return;
  lastFrameTime = now;
  renderedFrames++;
  renderFrame(clock.getDelta());
}

export function renderFrame(dt) {
  if (transition?.covered) { transition.draw(dt); return; }
  updateFraming();
  controls.update();
  if (world) {
    updateWeather(dt);
    updateAssistant(dt);
    world.update(dt, { scene, materials, bloomPass });
    drawFrame(dt);
    return;
  }
  updateAmbientLife(clock.elapsedTime);

  // Orbit point lights slowly around their center positions
  const t = clock.elapsedTime;
  for (const light of pointLights) {
    const d = light.userData;
    const angle = d.phase + t * d.speed;
    light.position.x = d.cx + Math.cos(angle) * d.radius;
    light.position.z = d.cz + Math.sin(angle) * d.radius;
  }

  updateWeather(dt);
  updateAssistant(dt);
  drawFrame(dt);
}

// Draw the scene as it is now, without moving anything
export function drawFrame(dt = 0) {
  drawScene(dt);
  transition?.draw(dt);
}

function drawScene(dt) {
  if (!world) { composer.render(); drawParticles(dt); return; }

  // A slow drift keeps the view alive. Applied only while drawing, so camera
  // shake and /pan keep working from the real position. It fades out once the view
  // has been moved by hand.
  const t = clock.elapsedTime;
  tmpVecC.copy(camera.position);
  drift += ((controls.enabled && roamed ? 0 : 1) - drift) * Math.min(1, dt * 3);
  camera.position.x += Math.sin(t * 0.11) * 2.6 * drift;
  camera.position.y += Math.sin(t * 0.17 + 1) * 0.7 * drift;
  world.draw(scene, camera, controls.enabled);
  camera.position.copy(tmpVecC);
  drawParticles(dt);
}

// ─── Particles around the cursor ─────────────────────────────────────────────

const PARTICLE_KEY = 'neotab-particle';
let particleView = null;

export const areParticlesOn = () => !!particleView?.on;
export function setParticles(on) {
  if (on) particleView ??= createParticleView(renderer);
  particleView?.set(on);
  setFpsLimit(fpsLimit);
  localStorage.setItem(PARTICLE_KEY, on ? 'on' : 'off');
}

function drawParticles(dt) {
  if (!particleView) return;
  if (particleView.gone) { particleView.dispose(); particleView = null; return; }
  // Clicks strike lightning or drop meteors in these
  const clicks = getCurrentWeather().precipitation !== 'heavy-rain' && !isApocalypseActive();
  if (sceneName.startsWith('particle_')) particleView.draw(dt, { scene: 'particles', clicks, drags: controls.enabled });
  else if (world) particleView.draw(dt, { scene: sceneName, depth: world.depth, ...DEPTH_RANGE, clicks, drags: controls.enabled });
  else particleView.draw(dt, { scene: 'city', depth: composer.renderTarget2.depthTexture, near: camera.near, far: camera.far, clicks, drags: controls.enabled });
}

// ─── Other scenes ────────────────────────────────────────────────────────────

const SCENE_KEY = 'neotab-scene';
// Loaded only when used. Each returns { buildings, update, draw, stats, highlight, dispose },
// and `depth`, its depth buffer, unless it is made of particles.
const OTHER_SCENES = {
  earth: async () => { const m = await import('./earth.js'); return { create: m.createEarth, view: m.VIEW }; },
  forest: async () => { const m = await import('./forest.js'); return { create: m.createForest, view: m.VIEW }; },
  tokyo: async () => { const m = await import('./tokyo.js'); return { create: m.createTokyo, view: m.VIEW }; },
};
const SHAPES = ['lantern', 'earth', 'city', 'wave', 'koi', 'torii'];
for (const shape of SHAPES) {
  OTHER_SCENES[`particle_${shape}`] = async () => { const m = await import('./particles.js'); return { create: (r) => m.createParticles(r, shape), view: m.VIEW }; };
}
export const SCENES = ['city', ...Object.keys(OTHER_SCENES)]; // the first is the default
let world = null;       // the scene shown instead of the city
let sceneName = 'city';
let classicView = null; // camera to return to
let transition = null;  // on screen between two scenes

export const getSceneName = () => sceneName;
export const getSceneStats = () => world?.stats();

function endTransition() {
  if (!transition) return;
  const { covered } = transition;
  transition.dispose();
  transition = null;
  setFpsLimit(fpsLimit);
  if (!covered) drawFrame();
}

// Swap scenes behind a cloud of particles, or a short fade for those who prefer less
// motion. The choice is remembered for new tabs.
export async function setScene(name) {
  if (world?.become && name.startsWith('particle_')) {     // from one shape to another: the particles move over
    await world.become(name.slice('particle_'.length));
    sceneName = name;
    document.body.dataset.scene = name;
    localStorage.setItem(SCENE_KEY, name);
    return;
  }
  if (rafId && !calmMotion()) {
    transition = createTransition(renderer);
    setFpsLimit(fpsLimit);
    try {
      await transition.leave();
      await switchScene(name);
      world?.arrive?.();
      localStorage.setItem(SCENE_KEY, name);
    } finally {
      await transition?.land();
      endTransition();
    }
    return;
  }
  const canvas = renderer.domElement;
  const fade = (opacity) => new Promise(done => {
    if (typeof gsap === 'undefined') { canvas.style.opacity = opacity; done(); return; }
    gsap.to(canvas, { opacity, duration: 0.35, ease: 'power1.inOut', onComplete: done });
  });
  await fade(0);
  try {
    await switchScene(name);
    world?.arrive?.();
    localStorage.setItem(SCENE_KEY, name);
  } finally {
    await fade(1);
  }
}

async function switchScene(name) {
  if (hoverActive) toggleHoverMode();
  if (world) {
    world.dispose();
    world = null;
  }
  try {
    if (name !== 'city') {
      const { create, view } = await OTHER_SCENES[name]();
      world = await create(renderer);
      classicView ??= { position: camera.position.clone(), target: controls.target.clone(), fov: camera.fov };
      setView(view);
    } else if (classicView) {
      setView(classicView);
      classicView = null;
    }
    controls.enableRotate = controls.enablePan = controls.enableZoom = !world?.ownDrag;   // it handles dragging itself
    sceneName = name;
    document.body.dataset.scene = name;
    classicCity.visible = classicCity.matrixWorldAutoUpdate = !world;
    world?.update(0, { scene, materials, bloomPass });
    drawFrame();
  } catch (err) {
    if (name !== 'city') await switchScene('city'); // never leave a broken scene running
    throw err;
  }
}

// ─── Room for the chat window ────────────────────────────────────────────────

// The chat covers part of the screen, so the picture is moved to the part that's
// left, and made smaller where its subject wouldn't fit. A view's `subject` is what
// has to stay visible: its middle and size, in picture heights from the centre.
const FRAMING_MS = 420;
const WHOLE = { x: 0.5, y: 0.5, scale: 1 };      // where the middle of the picture goes, and its size
let framing = { ...WHOLE }, framingFrom = WHOLE, framingTo = WHOLE, framingStart = 0;
let subject = null;

function wantedFraming() {
  const panel = document.getElementById('va-chat-panel');
  if (!panel || !document.body.classList.contains('va-chat-layout')) return WHOLE;
  const w = window.innerWidth, h = window.innerHeight;
  const below = panel.offsetWidth >= w;          // on narrow screens it sits at the bottom
  const freeW = below ? w : w - panel.offsetWidth, freeH = below ? h - panel.offsetHeight : h;
  if (freeW < 80 || freeH < 80) return WHOLE;
  const { x = 0, y = 0, width = 0, height = 0 } = subject ?? {};
  const scale = Math.min(1, width ? freeW / (width * h) : 1, height ? freeH / (height * h) : 1);
  return { x: (freeW / 2 - x * h * scale) / w, y: (freeH / 2 + y * h * scale) / h, scale };
}

function reframe({ glide = true } = {}) {
  framingFrom = { ...framing };
  framingTo = wantedFraming();
  const still = !glide || !rafId || matchMedia('(prefers-reduced-motion: reduce)').matches;
  framingStart = still ? -Infinity : performance.now();
  if (!still) return;
  updateFraming();
  if (!rafId && composer) drawFrame();           // paused: show it anyway
}

function updateFraming() {
  if (!framingStart) return;
  const t = Math.min((performance.now() - framingStart) / FRAMING_MS, 1), k = t * t * (3 - 2 * t);
  for (const key of ['x', 'y', 'scale']) framing[key] = framingFrom[key] + (framingTo[key] - framingFrom[key]) * k;
  if (t === 1) framingStart = 0;
  if (t === 1 && framingTo === WHOLE) { camera.clearViewOffset(); return; }
  const w = window.innerWidth, h = window.innerHeight, { x, y, scale } = framing;
  camera.setViewOffset(w, h, w / 2 - x * w / scale, h / 2 - y * h / scale, w / scale, h / scale);
}

function setView({ position, target, fov, lookUp = false, subject: main = null }) {
  subject = main;
  roamed = false;
  drift = 1;
  reframe({ glide: false });
  controls.maxPolarAngle = lookUp ? Math.PI * 0.8 : MAX_TILT;
  camera.position.copy(position);
  camera.fov = fov;
  camera.updateProjectionMatrix();
  controls.target.copy(target);
  controls.update();
}

function onResize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  composer.setSize(w, h);
  reframe({ glide: false });
}

export function getSceneRefs() {
  return { renderer, scene, camera, composer, bloomPass, materials, spotlights, pointLights, controls, dirLight, ambientLight, cityBuildings: world ? world.buildings : cityBuildings };
}

// ─── Moving the camera by hand (/pan) ────────────────────────────────────────

let roamed = false;     // moved by hand since this view opened
let drift = 1;          // how much of the slow drift is applied

// The browser also sends a click when a drag ends. Marking it as handled keeps it
// from striking lightning or dropping a meteor.
function watchDrags(canvas) {
  let from = null, dragged = false;
  canvas.addEventListener('pointerdown', (e) => { from = { x: e.clientX, y: e.clientY }; dragged = false; });
  canvas.addEventListener('pointermove', (e) => {
    if (!controls.enabled || !from || !e.buttons || Math.hypot(e.clientX - from.x, e.clientY - from.y) <= DRAG_PIXELS) return;
    dragged = roamed = true;
  });
  canvas.addEventListener('wheel', () => { if (controls.enabled) roamed = true; }, { passive: true });
  canvas.addEventListener('click', (e) => { if (dragged) e.preventDefault(); }, { capture: true });
}

export function togglePan() {
  if (!controls) return false;
  controls.enabled = !controls.enabled;
  return controls.enabled;
}

export function pauseCity() {
  if (rafId) cancelAnimationFrame(rafId);
  rafId = null;
}

export function resumeCity() {
  if (!rafId) {
    clock.getDelta(); // discard elapsed time while paused
    animate(performance.now());
  }
}

// ─── Hover glow mode ──────────────────────────────────────────────────────────

let hoverActive = false;
const hoverRaycaster = new THREE.Raycaster();
const hoverMouse = new THREE.Vector2();
let hoveredMesh = null;
let hoveredOrigMat = null;
const HOVER_EMISSIVE_BOOST = 6;
const HOVER_BLOOM_DIM = 4;
let preHoverBloom = null;

function onHoverMove(e) {
  if (!hoverActive) return;
  hoverMouse.x = (e.clientX / window.innerWidth) * 2 - 1;
  hoverMouse.y = -(e.clientY / window.innerHeight) * 2 + 1;
  hoverRaycaster.setFromCamera(hoverMouse, camera);

  const hits = hoverRaycaster.intersectObjects(world ? world.buildings.filter(b => b.visible) : cityBuildings, true);
  // Walk up to the building root (direct child of scene with isBuilding)
  let hitBuilding = null;
  let hitChild = null;
  if (hits.length > 0) {
    hitChild = hits[0].object;
    let obj = hitChild;
    while (obj && !obj.userData.isBuilding) obj = obj.parent;
    hitBuilding = obj;
  }

  // Same building — nothing to do
  if (hitBuilding === hoveredMesh) return;

  // Restore previous building
  if (hoveredMesh && hoveredOrigMat) {
    hoveredMesh.traverse(child => {
      if (child.isMesh && child.userData._hoverMat) {
        child.material = child.userData._origMat;
        child.userData._hoverMat.dispose();
        delete child.userData._hoverMat;
        delete child.userData._origMat;
      }
    });
    hoveredMesh = null;
    hoveredOrigMat = null;
  }

  world?.highlight(hitBuilding);

  // Highlight new building
  if (hitBuilding) {
    hoveredMesh = hitBuilding;
    hitBuilding.traverse(child => {
      if (child.isMesh && child.material) {
        const orig = child.material;
        const glow = orig.clone();
        glow.emissiveIntensity = (orig.emissiveIntensity || 0.4) * HOVER_EMISSIVE_BOOST;
        child.userData._origMat = orig;
        child.userData._hoverMat = glow;
        child.material = glow;
      }
    });
    hoveredOrigMat = true;
  }
}

export function toggleHoverMode() {
  hoverActive = !hoverActive;
  const canvas = document.getElementById('city-canvas');
  if (hoverActive) {
    canvas?.addEventListener('mousemove', onHoverMove);
    // Dim overall bloom
    preHoverBloom = bloomPass.strength;
    bloomPass.strength = Math.max(0, preHoverBloom - HOVER_BLOOM_DIM);
  } else {
    canvas?.removeEventListener('mousemove', onHoverMove);
    world?.highlight(null);
    // Restore bloom
    if (preHoverBloom !== null) {
      bloomPass.strength = preHoverBloom;
      preHoverBloom = null;
    }
    // Restore any currently hovered building
    if (hoveredMesh) {
      hoveredMesh.traverse(child => {
        if (child.isMesh && child.userData._hoverMat) {
          child.material = child.userData._origMat;
          child.userData._hoverMat.dispose();
          delete child.userData._hoverMat;
          delete child.userData._origMat;
        }
      });
      hoveredMesh = null;
      hoveredOrigMat = null;
    }
  }
  return hoverActive;
}

function rand(min, max) {
  return min + Math.random() * (max - min);
}
