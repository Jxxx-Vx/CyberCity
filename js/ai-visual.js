// ai-visual.js — Holographic orb visual for the voice assistant
// Spawns/despawns on activation, lives in the Three.js scene

import * as THREE from '../lib/three/three.module.min.js';

// ─── Constants ──────────────────────────────────────────────────────────────────

// Camera-local offset: X = left/right, Y = up/down, Z = forward (negative = in front)
const CAMERA_OFFSET = new THREE.Vector3(0, 20, -80);
const CORE_RADIUS = 6;
const SHELL_RADIUS = 9;
const FRAGMENT_COUNT = 8;
const FRAGMENT_RADIUS = 0.8;
const SPAWN_DURATION = 0.6;   // seconds
const DESPAWN_DURATION = 0.5;

// State colors
const COLOR_CYAN = new THREE.Color(0x00bbcc);
const COLOR_MAGENTA = new THREE.Color(0xcc0077);
const COLOR_WHITE = new THREE.Color(0xddeeff);

// Reusable vector for position calculations
const tmpVec = new THREE.Vector3();

// ─── Module state ───────────────────────────────────────────────────────────────

let sceneRef = null;
let cameraRef = null;
let orbGroup = null;       // THREE.Group holding core + shell
let coreMesh = null;
let shellMesh = null;
let fragments = [];        // { mesh, originPos, targetPos }
let currentState = 'NONE'; // NONE | SPAWN | LISTENING | PROCESSING | RESPONDING | DESPAWN
let stateTime = 0;         // time in current state
let pulsePhase = 0;

// Reusable materials (created once)
let coreMat = null;
let shellMat = null;
let fragmentMat = null;

// ─── Init ───────────────────────────────────────────────────────────────────────

export function initAssistantVisual(scene, camera) {
  sceneRef = scene;
  cameraRef = camera;

  // Core material — emissive cyan, additive
  coreMat = new THREE.MeshBasicMaterial({
    color: COLOR_CYAN.clone(),
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  // Shell material — transparent wireframe
  shellMat = new THREE.MeshBasicMaterial({
    color: COLOR_CYAN.clone(),
    transparent: true,
    opacity: 0,
    wireframe: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  // Fragment material
  fragmentMat = new THREE.MeshBasicMaterial({
    color: COLOR_CYAN.clone(),
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  // Build orb group (hidden initially)
  orbGroup = new THREE.Group();
  orbGroup.visible = false;

  const coreGeo = new THREE.IcosahedronGeometry(CORE_RADIUS, 1);
  coreMesh = new THREE.Mesh(coreGeo, coreMat);
  orbGroup.add(coreMesh);

  const shellGeo = new THREE.IcosahedronGeometry(SHELL_RADIUS, 1);
  shellMesh = new THREE.Mesh(shellGeo, shellMat);
  orbGroup.add(shellMesh);

  // Create fragment spheres
  const fragGeo = new THREE.SphereGeometry(FRAGMENT_RADIUS, 6, 6);
  for (let i = 0; i < FRAGMENT_COUNT; i++) {
    const mesh = new THREE.Mesh(fragGeo, fragmentMat);
    // Scattered origin positions (random sphere around center)
    const angle1 = (i / FRAGMENT_COUNT) * Math.PI * 2;
    const angle2 = (Math.random() - 0.5) * Math.PI;
    const dist = 100 + Math.random() * 15;
    const origin = new THREE.Vector3(
      Math.cos(angle1) * Math.cos(angle2) * dist,
      Math.sin(angle2) * dist,
      Math.sin(angle1) * Math.cos(angle2) * dist
    );
    // Target is near the core surface
    const target = new THREE.Vector3(
      Math.cos(angle1) * CORE_RADIUS * 0.6,
      Math.sin(angle2) * CORE_RADIUS * 0.6,
      Math.sin(angle1) * CORE_RADIUS * 0.6
    );
    mesh.position.copy(origin);
    mesh.visible = false;
    orbGroup.add(mesh);
    fragments.push({ mesh, originPos: origin.clone(), targetPos: target.clone() });
  }

  scene.add(orbGroup);
}

// ─── State Machine ──────────────────────────────────────────────────────────────

export function setVisualState(state) {
  if (state === currentState) return;

  // If we're in NONE/DESPAWN and get SPAWN, start fresh
  if (state === 'SPAWN') {
    orbGroup.visible = true;
    coreMat.opacity = 0;
    shellMat.opacity = 0;
    fragmentMat.opacity = 0.2;
    coreMesh.scale.setScalar(0.1);
    shellMesh.scale.setScalar(0.1);
    // Reset fragments to origin
    for (const f of fragments) {
      f.mesh.position.copy(f.originPos);
      f.mesh.visible = true;
    }
  }

  if (state === 'DESPAWN') {
    // Will animate out in updateAssistant
  }

  if (state === 'LISTENING') {
    // Transition from spawn — fragments hide, core/shell fully visible
    for (const f of fragments) f.mesh.visible = false;
    coreMat.opacity = 0.25;
    shellMat.opacity = 0.08;
    coreMesh.scale.setScalar(1);
    shellMesh.scale.setScalar(1);
  }

  currentState = state;
  stateTime = 0;
}

// ─── Per-Frame Update ───────────────────────────────────────────────────────────

export function updateAssistant(delta) {
  if (currentState === 'NONE') return;

  // Track camera — orb stays fixed in screen-space
  if (cameraRef) {
    tmpVec.copy(CAMERA_OFFSET).applyMatrix4(cameraRef.matrixWorld);
    orbGroup.position.copy(tmpVec);
  }

  stateTime += delta;
  pulsePhase += delta;

  switch (currentState) {
    case 'SPAWN':
      updateSpawn(delta);
      break;
    case 'LISTENING':
      updateListening(delta);
      break;
    case 'PROCESSING':
      updateProcessing(delta);
      break;
    case 'RESPONDING':
      updateResponding(delta);
      break;
    case 'DESPAWN':
      updateDespawn(delta);
      break;
  }
}

// ─── State update functions ─────────────────────────────────────────────────────

function updateSpawn(delta) {
  const progress = Math.min(stateTime / SPAWN_DURATION, 1);
  const ease = easeOutCubic(progress);

  // Fragments converge toward target positions
  for (const f of fragments) {
    f.mesh.position.lerpVectors(f.originPos, f.targetPos, ease);
  }
  fragmentMat.opacity = 0.2 * (1 - progress * 0.5);

  // Core + shell grow in
  const scale = ease;
  coreMesh.scale.setScalar(scale);
  shellMesh.scale.setScalar(scale);
  coreMat.opacity = ease * 0.25;
  shellMat.opacity = ease * 0.08;

  // Auto-transition to LISTENING when spawn completes
  if (progress >= 1) {
    setVisualState('LISTENING');
  }
}

function updateListening(delta) {
  // Soft pulse
  const pulse = 0.22 + Math.sin(pulsePhase * 6) * 0.05;
  coreMat.opacity = pulse;
  coreMat.color.copy(COLOR_CYAN);

  // Slight breathing scale
  const breathe = 1.0 + Math.sin(pulsePhase * 4) * 0.05;
  coreMesh.scale.setScalar(breathe);
  shellMesh.scale.setScalar(breathe * 1.05);

  // Gentle rotation
  orbGroup.rotation.y += delta * 0.5;
}

function updateProcessing(delta) {
  // Tint toward magenta
  const blend = Math.min(stateTime / 0.5, 1);
  coreMat.color.copy(COLOR_CYAN).lerp(COLOR_MAGENTA, blend * 0.6);

  // Moderate pulse
  const pulse = 0.18 + Math.sin(pulsePhase * 4) * 0.06;
  coreMat.opacity = pulse;

  // Faster rotation
  orbGroup.rotation.y += delta * 2.0;
  orbGroup.rotation.x += delta * 0.3;
}

function updateResponding(delta) {
  // Strong glow spike that fades
  const spike = Math.max(0, 1 - stateTime / 0.8);
  coreMat.opacity = 0.18 + spike * 0.12;
  coreMat.color.copy(COLOR_CYAN).lerp(COLOR_WHITE, spike * 0.12);
  shellMat.opacity = 0.06 + spike * 0.08;

  // Scale pulse
  const scale = 1.0 + spike * 0.15;
  coreMesh.scale.setScalar(scale);
  shellMesh.scale.setScalar(scale * 1.05);

  // Slow rotation down
  orbGroup.rotation.y += delta * 0.3;
}

function updateDespawn(delta) {
  const progress = Math.min(stateTime / DESPAWN_DURATION, 1);
  const ease = easeInCubic(progress);

  // Show fragments again, scatter outward
  if (stateTime < delta * 2) {
    for (const f of fragments) f.mesh.visible = true;
  }

  for (const f of fragments) {
    f.mesh.position.lerpVectors(f.targetPos, f.originPos, ease);
  }

  // Fade everything out
  const fade = 1 - ease;
  coreMat.opacity = fade * 0.25;
  shellMat.opacity = fade * 0.08;
  fragmentMat.opacity = fade * 0.2;

  // Shrink core + shell
  const scale = fade;
  coreMesh.scale.setScalar(Math.max(scale, 0.01));
  shellMesh.scale.setScalar(Math.max(scale, 0.01));

  if (progress >= 1) {
    orbGroup.visible = false;
    for (const f of fragments) f.mesh.visible = false;
    // Reset rotation
    orbGroup.rotation.set(0, 0, 0);
    currentState = 'NONE';
  }
}

// ─── Easing ─────────────────────────────────────────────────────────────────────

function easeOutCubic(t) { return 1 - Math.pow(1 - t, 3); }
function easeInCubic(t) { return t * t * t; }
