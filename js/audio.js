// audio.js — System audio visualizer with CAVA-style bars + 3D city reactivity
// Uses getDisplayMedia for system audio capture, audioMotion-analyzer for bar rendering

import * as THREE from '../lib/three/three.module.min.js';
import { getSceneRefs } from './city.js';
import { getSetting } from './settings.js';
import AudioMotionAnalyzer from '../lib/audioMotion-analyzer.js';

// ─── State ──────────────────────────────────────────────────────────────────────

let active = false;
let animFrameId = null;
let audioCtx = null;
let currentVizStyle = 'line';
let currentVizColor = 'neon-city';
let styleCheckCounter = 0;
let analyser = null;
let source = null;
let stream = null;
let freqData = null;
let motionAnalyzer = null;
let cachedRefs = null;

// Scene baselines (captured at start, restored at stop)
let baseBloom = 7;
let baseFogFar = 2700;
let baseEmissive = 0.4;

// Band-color groups: buildings react per frequency band
const BAND_GROUPS = {
  bass: { keys: ['building_01','building_02','building_03','building_04'],
           color: [1.0, 0.08, 0.58] },   // hot pink
  mid:  { keys: ['building_05','building_06','building_07'],
           color: [0.0, 0.94, 1.0] },     // cyan
  high: { keys: ['building_08','building_09','building_10'],
           color: [0.55, 0.15, 1.0] },    // purple
};

// Saved originals for restoration
const savedEmissiveColors = {};
const savedLightColors = [];

// Neon palette for point lights during visualizer
const NEON_COLORS = [
  [1.0, 0.08, 0.58], [0.0, 1.0, 0.88], [0.0, 0.94, 1.0], [1.0, 0.0, 0.2],
  [0.55, 0.15, 1.0], [1.0, 0.6, 0.0],  [0.3, 1.0, 0.0],  [1.0, 0.0, 1.0],
  [0.0, 0.5, 1.0],   [1.0, 1.0, 0.0],  [0.0, 1.0, 0.5],  [0.8, 0.0, 1.0],
];

// Smoothed band values
let smoothSubBass = 0, smoothBass = 0, smoothLowMid = 0;
let smoothMid = 0, smoothPresence = 0, smoothHigh = 0;

// Beat detection
let prevBeatEnergy = 0;
let beatDecay = 0;
let beatCooldown = 0;

// Musical band Hz ranges
const BANDS = {
  subBass: [25, 90],
  bass:    [90, 220],
  lowMid:  [220, 700],
  mid:     [700, 2600],
  presence:[2600, 7000],
  high:    [7000, 14000],
};

// Per-band smoothing rates
const LERP_FAST = 0.28;
const LERP_MED  = 0.18;
const LERP_SLOW = 0.14;

// Beat constants
const BEAT_THRESHOLD = 1.11;
const BEAT_DECAY = 0.88;
const BEAT_MIN_ENERGY = 0.14;
const BEAT_COOLDOWN_FRAMES = 7;

// 3D beam state
let beams3dActive = false;
const beamMeshes = [];  // { mesh, band, baseY }
const NUM_BEAMS = 40;   // focused beams in camera view
const BEAM_MAX_HEIGHT = 300;
const BEAM_COLORS = [
  new THREE.Color(0.75, 0.06, 0.43),  // hot pink (bass)
  new THREE.Color(0.0, 0.7, 0.78),   // cyan (mid)
  new THREE.Color(0.55, 0.15, 1.0),  // purple (high)
  new THREE.Color(1.0, 0.6, 0.0),    // orange
  new THREE.Color(0.0, 1.0, 0.5),    // mint
  new THREE.Color(1.0, 0.0, 0.2),    // red
];

// ─── Exports ────────────────────────────────────────────────────────────────────

export function isVisualizerActive() {
  return active;
}

export async function toggleVisualizer() {
  if (active) {
    stopVisualizer();
    return { action: 'success', message: 'VISUALIZER DISENGAGED' };
  }
  return await startVisualizer();
}

export function initAudioButton() {
  const btn = document.getElementById('audio-toggle');
  if (!btn) return;
  btn.addEventListener('click', () => toggleVisualizer());
}

// ─── Start / Stop ───────────────────────────────────────────────────────────────

async function startVisualizer() {
  try {
    // System audio capture — minimize picker options
    stream = await navigator.mediaDevices.getDisplayMedia({
      video: { displaySurface: 'monitor' },
      audio: {
        suppressLocalAudioPlayback: false,
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        sampleRate: 48000,
        channelCount: 2,
      },
      systemAudio: 'include',
      monitorTypeSurfaces: 'include',
      preferCurrentTab: false,
      selfBrowserSurface: 'exclude',
      surfaceSwitching: 'exclude',
    });

    // Discard video — we only need audio
    stream.getVideoTracks().forEach(t => t.stop());

    const audioTracks = stream.getAudioTracks();
    if (audioTracks.length === 0) {
      cleanup();
      return { action: 'error', message: 'NO AUDIO — ENABLE "SHARE AUDIO" IN PICKER' };
    }

    // Auto-cleanup when user clicks "Stop sharing"
    audioTracks[0].addEventListener('ended', () => {
      if (active) stopVisualizer();
    });

    // Set up Web Audio
    audioCtx = new AudioContext();
    analyser = audioCtx.createAnalyser();
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = 0.7;
    freqData = new Uint8Array(analyser.frequencyBinCount);

    source = audioCtx.createMediaStreamSource(new MediaStream(audioTracks));
    source.connect(analyser);

    // Set up audioMotion bar visualizer
    const container = document.getElementById('visualizer-container');
    container.classList.add('active');

    motionAnalyzer = new AudioMotionAnalyzer(container, {
      audioCtx,
      connectSpeakers: false,
      mode: 10,             // line/area graph — smooth audioMotion look
      frequencyScale: 'log',
      lineWidth: 2,
      fillAlpha: 0.3,       // semi-transparent fill under the line
      showPeaks: true,
      peakLine: true,        // connect peaks into a smooth line
      peakHoldTime: 600,
      peakFadeTime: 1000,
      smoothing: 0.75,
      ledBars: false,
      roundBars: false,
      barSpace: 0.1,
      reflexRatio: 0,
      reflexAlpha: 0,
      mirror: -1,           // flip so bars grow upward from bottom edge
      overlay: true,
      bgAlpha: 0,
      showBgColor: false,
      showScaleX: false,
      showScaleY: false,
      weightingFilter: 'A',
      linearAmplitude: true,
      linearBoost: 4,        // aggressive boost for visible amplitude
      minDecibels: -70,       // raise floor — cuts noise, focuses on music
      maxDecibels: -20,       // tighter range = more visual contrast
      minFreq: 20,
      maxFreq: 20000,
    });

    // ── Register color palettes ──
    // Color stops compressed toward 0 so transitions happen at low amplitude
    motionAnalyzer.registerGradient('neon-city', {
      colorStops: [
        { color: '#ffe600', pos: 0 },
        { color: '#00ff88', pos: 0.08 },
        { color: '#00f0ff', pos: 0.18 },
        { color: '#bf00ff', pos: 0.35 },
        { color: '#ff00aa', pos: 0.55 },
        { color: '#ff003c', pos: 0.75 },
        { color: '#ffffff', pos: 1 },
      ]
    });
    motionAnalyzer.registerGradient('synthwave', {
      colorStops: [
        { color: '#00ffe1', pos: 0 },
        { color: '#00d4ff', pos: 0.1 },
        { color: '#8b31ff', pos: 0.25 },
        { color: '#f222ff', pos: 0.45 },
        { color: '#ff2975', pos: 0.65 },
        { color: '#ffffff', pos: 1 },
      ]
    });
    motionAnalyzer.registerGradient('vaporwave', {
      colorStops: [
        { color: '#fffb96', pos: 0 },
        { color: '#01cdfe', pos: 0.1 },
        { color: '#05ffa1', pos: 0.22 },
        { color: '#b967ff', pos: 0.4 },
        { color: '#ff71ce', pos: 0.6 },
        { color: '#ffffff', pos: 1 },
      ]
    });
    motionAnalyzer.registerGradient('inferno', {
      colorStops: [
        { color: '#330000', pos: 0 },
        { color: '#ff0000', pos: 0.1 },
        { color: '#ff4400', pos: 0.2 },
        { color: '#ff8800', pos: 0.35 },
        { color: '#ffcc00', pos: 0.55 },
        { color: '#ffffff', pos: 0.8 },
      ]
    });
    motionAnalyzer.registerGradient('matrix', {
      colorStops: [
        { color: '#001a00', pos: 0 },
        { color: '#00cc44', pos: 0.12 },
        { color: '#39ff14', pos: 0.3 },
        { color: '#88ff55', pos: 0.5 },
        { color: '#ccffcc', pos: 0.7 },
        { color: '#ffffff', pos: 1 },
      ]
    });
    motionAnalyzer.registerGradient('sunset', {
      colorStops: [
        { color: '#0a0025', pos: 0 },
        { color: '#4a0080', pos: 0.08 },
        { color: '#e6005c', pos: 0.2 },
        { color: '#ff6633', pos: 0.35 },
        { color: '#ffcc33', pos: 0.55 },
        { color: '#fff5b8', pos: 0.75 },
        { color: '#ffffff', pos: 1 },
      ]
    });
    motionAnalyzer.registerGradient('aurora', {
      colorStops: [
        { color: '#0d0d2b', pos: 0 },
        { color: '#00cc99', pos: 0.1 },
        { color: '#00ffcc', pos: 0.2 },
        { color: '#66ffff', pos: 0.35 },
        { color: '#cc99ff', pos: 0.55 },
        { color: '#ff66cc', pos: 0.75 },
        { color: '#ffffff', pos: 1 },
      ]
    });
    motionAnalyzer.registerGradient('ice', {
      colorStops: [
        { color: '#000033', pos: 0 },
        { color: '#003366', pos: 0.08 },
        { color: '#0099cc', pos: 0.18 },
        { color: '#00ddff', pos: 0.35 },
        { color: '#aaeeff', pos: 0.55 },
        { color: '#ffffff', pos: 0.75 },
      ]
    });

    // Apply initial color from settings
    const colorPref = getSetting('viz-color') || 'neon-city';
    motionAnalyzer.gradient = colorPref;

    // Connect our audio source to audioMotion
    motionAnalyzer.connectInput(source);

    // Apply initial viz style from settings
    currentVizStyle = '';
    applyVizStyle(getSetting('viz-style') || 'line');

    // Set up 3D scene effects
    setupSceneEffects();

    // 3D beams if enabled
    if (getSetting('viz-3d-beams')) setup3DBeams();

    active = true;
    updateIndicator(true);
    tick();

    return { action: 'success', message: 'VISUALIZER ENGAGED' };
  } catch (err) {
    cleanup();
    if (err.name === 'NotAllowedError') {
      return { action: 'error', message: 'CAPTURE CANCELLED' };
    }
    return { action: 'error', message: 'AUDIO CAPTURE FAILED' };
  }
}

function stopVisualizer() {
  // Remove 3D beams
  if (beams3dActive) teardown3DBeams();
  // Restore 3D scene
  restoreSceneEffects();
  // Cleanup everything
  cleanup();
  // Hide bar visualizer
  const container = document.getElementById('visualizer-container');
  if (container) container.classList.remove('active');
  updateIndicator(false);
}

function cleanup() {
  active = false;
  if (animFrameId) cancelAnimationFrame(animFrameId);
  animFrameId = null;
  if (motionAnalyzer) { motionAnalyzer.destroy(); motionAnalyzer = null; }
  if (source) source.disconnect();
  if (audioCtx) audioCtx.close();
  if (stream) stream.getTracks().forEach(t => t.stop());
  audioCtx = null;
  analyser = null;
  source = null;
  stream = null;
  freqData = null;
  cachedRefs = null;
  smoothSubBass = smoothBass = smoothLowMid = smoothMid = smoothPresence = smoothHigh = 0;
  prevBeatEnergy = 0;
  beatDecay = 0;
  beatCooldown = 0;
}

// ─── 3D Scene Effects Setup / Restore ───────────────────────────────────────────

function setupSceneEffects() {
  cachedRefs = getSceneRefs();
  const refs = cachedRefs;

  // Capture baselines
  baseBloom = refs.bloomPass.strength;
  baseFogFar = refs.scene.fog.far;
  for (const key of Object.keys(refs.materials)) {
    if (key.startsWith('building_')) {
      baseEmissive = refs.materials[key].emissiveIntensity;
      break;
    }
  }

  // Dim scene and apply band-group emissive colors
  refs.bloomPass.strength = baseBloom * 0.6;
  for (const key of Object.keys(refs.materials)) {
    if (key.startsWith('building_')) {
      const mat = refs.materials[key];
      savedEmissiveColors[key] = mat.emissive.clone();
      mat.emissiveIntensity = baseEmissive * 0.3;
    }
  }
  for (const group of Object.values(BAND_GROUPS)) {
    const [r, g, b] = group.color;
    for (const key of group.keys) {
      if (refs.materials[key]) refs.materials[key].emissive.setRGB(r, g, b);
    }
  }

  // Neon point lights
  for (let i = 0; i < refs.pointLights.length; i++) {
    const light = refs.pointLights[i];
    savedLightColors[i] = light.color.clone();
    const [r, g, b] = NEON_COLORS[i % NEON_COLORS.length];
    light.color.setRGB(r, g, b);
    light.intensity = 15;
  }
  refs.scene.fog.far = baseFogFar * 0.75;
}

function restoreSceneEffects() {
  const refs = getSceneRefs();
  refs.bloomPass.strength = baseBloom;
  refs.scene.fog.far = baseFogFar;
  for (const key of Object.keys(refs.materials)) {
    if (key.startsWith('building_')) {
      const mat = refs.materials[key];
      mat.emissiveIntensity = baseEmissive;
      if (savedEmissiveColors[key]) mat.emissive.copy(savedEmissiveColors[key]);
    }
  }
  for (let i = 0; i < refs.pointLights.length; i++) {
    const light = refs.pointLights[i];
    light.intensity = 100;
    if (savedLightColors[i]) light.color.copy(savedLightColors[i]);
  }
}

// ─── 3D Light Beams ─────────────────────────────────────────────────────────────

const beamGeometry = new THREE.CylinderGeometry(1, 3, 1, 6); // tapered hexagonal column
beamGeometry.translate(0, 0.5, 0); // pivot at bottom so scaleY grows upward

function setup3DBeams() {
  if (beamMeshes.length > 0) return;
  const refs = cachedRefs;
  if (!refs || !refs.cityBuildings.length) return;

  // Project camera view onto ground plane to find center of view (same as weather.js)
  const cam = refs.camera;
  const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
  let lookX, lookZ;
  if (dir.y < -0.01) {
    const t = -cam.position.y / dir.y;
    lookX = cam.position.x + dir.x * t;
    lookZ = cam.position.z + dir.z * t;
  } else {
    lookX = cam.position.x + dir.x * 400;
    lookZ = cam.position.z + dir.z * 400;
  }

  // Find buildings within camera view, sorted by distance
  const maxRange = 800; // max distance from look-at point
  const minSpacing = 60; // minimum distance between selected buildings
  const candidates = refs.cityBuildings
    .map(b => ({
      building: b,
      dist: Math.sqrt((b.position.x - lookX) ** 2 + (b.position.z - lookZ) ** 2),
    }))
    .filter(b => b.dist < maxRange)
    .sort((a, b) => a.dist - b.dist);

  // Pick spread-out buildings: skip any too close to already-selected ones
  const selected = [];
  for (const c of candidates) {
    if (selected.length >= NUM_BEAMS) break;
    const tooClose = selected.some(s => {
      const dx = s.building.position.x - c.building.position.x;
      const dz = s.building.position.z - c.building.position.z;
      return dx * dx + dz * dz < minSpacing * minSpacing;
    });
    if (!tooClose) selected.push(c);
  }
  const bandNames = ['subBass', 'bass', 'lowMid', 'mid', 'presence', 'high'];

  for (let i = 0; i < selected.length; i++) {
    const b = selected[i].building;
    const buildingHeight = b.scale.y * 60;
    const bandIdx = i % 6;
    const colorIdx = i % BEAM_COLORS.length;

    const mat = new THREE.MeshBasicMaterial({
      color: BEAM_COLORS[colorIdx],
      transparent: true,
      opacity: 0.6,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const mesh = new THREE.Mesh(beamGeometry, mat);
    mesh.position.set(b.position.x, buildingHeight, b.position.z);
    mesh.scale.set(1, 0, 1);
    refs.scene.add(mesh);

    beamMeshes.push({ mesh, mat, band: bandNames[bandIdx], baseY: buildingHeight });
  }

  beams3dActive = true;
}

function teardown3DBeams() {
  const refs = getSceneRefs();
  for (const beam of beamMeshes) {
    refs.scene.remove(beam.mesh);
    beam.mat.dispose();
  }
  beamMeshes.length = 0;
  beams3dActive = false;
}

function update3DBeams() {
  if (!beams3dActive || beamMeshes.length === 0) return;

  const bandValues = {
    subBass: smoothSubBass,
    bass: smoothBass,
    lowMid: smoothLowMid,
    mid: smoothMid,
    presence: smoothPresence,
    high: smoothHigh,
  };

  for (const beam of beamMeshes) {
    const energy = bandValues[beam.band] || 0;
    // Target height with beat kick
    const targetH = energy * BEAM_MAX_HEIGHT * (1 + beatDecay * 0.25);
    const currentH = beam.mesh.scale.y;
    const lerpRate = targetH > currentH ? 0.3 : 0.12;
    beam.mesh.scale.y += (targetH - currentH) * lerpRate;
    beam.mat.opacity = 0.1 + energy * 0.3;
  }
}

// ─── Viz Style Presets ───────────────────────────────────────────────────────────

const VIZ_PRESETS = {
  'line':        { mode: 10, lineWidth: 2, fillAlpha: 0.3, ledBars: false, roundBars: false, outlineBars: false, lumiBars: false, radial: false, mirror: -1, barSpace: 0.1,  bgAlpha: 0, showBgColor: false, spinSpeed: 0, linearBoost: 4 },
  'bars-dense':  { mode: 2,  lineWidth: 0, fillAlpha: 1,   ledBars: false, roundBars: true,  outlineBars: false, lumiBars: false, radial: false, mirror: -1, barSpace: 0.15, bgAlpha: 0, showBgColor: false, spinSpeed: 0, linearBoost: 4 },
  'bars-medium': { mode: 5,  lineWidth: 0, fillAlpha: 1,   ledBars: false, roundBars: true,  outlineBars: false, lumiBars: false, radial: false, mirror: -1, barSpace: 0.2,  bgAlpha: 0, showBgColor: false, spinSpeed: 0, linearBoost: 4 },
  'bars-wide':   { mode: 7,  lineWidth: 0, fillAlpha: 1,   ledBars: false, roundBars: true,  outlineBars: false, lumiBars: false, radial: false, mirror: -1, barSpace: 0.3,  bgAlpha: 0, showBgColor: false, spinSpeed: 0, linearBoost: 4 },
  'led':         { mode: 3,  lineWidth: 0, fillAlpha: 1,   ledBars: true,  roundBars: false, outlineBars: false, lumiBars: false, radial: false, mirror: -1, barSpace: 0.1,  bgAlpha: 0, showBgColor: false, spinSpeed: 0, linearBoost: 4 },
  'radial':      { mode: 3,  lineWidth: 0, fillAlpha: 1,   ledBars: false, roundBars: true,  outlineBars: false, lumiBars: false, radial: true,  mirror: 0,  barSpace: 0.15, bgAlpha: 0, showBgColor: false, spinSpeed: 1, linearBoost: 4 },
  'fft':         { mode: 0,  lineWidth: 0, fillAlpha: 1,   ledBars: false, roundBars: false, outlineBars: false, lumiBars: false, radial: false, mirror: -1, barSpace: 0,    bgAlpha: 0, showBgColor: false, spinSpeed: 0, linearBoost: 4 },
  'outline':     { mode: 3,  lineWidth: 0, fillAlpha: 1,   ledBars: false, roundBars: false, outlineBars: true,  lumiBars: false, radial: false, mirror: -1, barSpace: 0.2,  bgAlpha: 0, showBgColor: false, spinSpeed: 0, linearBoost: 4 },
  'lumi':        { mode: 4,  lineWidth: 0, fillAlpha: 1,   ledBars: false, roundBars: true,  outlineBars: false, lumiBars: true,  radial: false, mirror: -1, barSpace: 0.3,  bgAlpha: 0.5, showBgColor: true, spinSpeed: 0, linearBoost: 4.5 },
};

function applyVizStyle(style) {
  if (!motionAnalyzer || currentVizStyle === style) return;
  const preset = VIZ_PRESETS[style] || VIZ_PRESETS['line'];
  motionAnalyzer.setOptions(preset);
  currentVizStyle = style;
}

// ─── Analysis Loop ──────────────────────────────────────────────────────────────

function tick() {
  if (!active || !analyser) return;
  animFrameId = requestAnimationFrame(tick);

  // Check for style/color changes every 30 frames (~0.5s)
  styleCheckCounter++;
  if (styleCheckCounter % 30 === 0) {
    const newStyle = getSetting('viz-style') || 'line';
    if (newStyle !== currentVizStyle) applyVizStyle(newStyle);
    const newColor = getSetting('viz-color') || 'neon-city';
    if (newColor !== currentVizColor) {
      currentVizColor = newColor;
      motionAnalyzer.gradient = newColor;
    }
    // Live toggle 3D beams
    const want3d = !!getSetting('viz-3d-beams');
    if (want3d && !beams3dActive) setup3DBeams();
    else if (!want3d && beams3dActive) teardown3DBeams();
  }

  analyser.getByteFrequencyData(freqData);

  // Extract bands
  const subBass  = bandEnergy(BANDS.subBass[0], BANDS.subBass[1]);
  const bass     = bandEnergy(BANDS.bass[0], BANDS.bass[1]);
  const lowMid   = bandEnergy(BANDS.lowMid[0], BANDS.lowMid[1]);
  const mid      = bandEnergy(BANDS.mid[0], BANDS.mid[1]);
  const presence = bandEnergy(BANDS.presence[0], BANDS.presence[1]);
  const high     = bandEnergy(BANDS.high[0], BANDS.high[1]);

  // Smooth
  smoothSubBass += (subBass - smoothSubBass) * LERP_FAST;
  smoothBass    += (bass - smoothBass) * LERP_FAST;
  smoothLowMid  += (lowMid - smoothLowMid) * LERP_MED;
  smoothMid     += (mid - smoothMid) * LERP_MED;
  smoothPresence += (presence - smoothPresence) * LERP_SLOW;
  smoothHigh    += (high - smoothHigh) * LERP_SLOW;

  // Beat detection
  const beatEnergy = smoothSubBass * 0.56 + smoothBass * 0.32 + smoothLowMid * 0.12;
  const beatDelta = beatEnergy - prevBeatEnergy;
  const rising = beatEnergy > prevBeatEnergy * BEAT_THRESHOLD;
  const isBeat = beatCooldown <= 0 && rising && beatDelta > 0.012 && beatEnergy > BEAT_MIN_ENERGY;
  if (isBeat) beatDecay = 1;
  beatDecay *= BEAT_DECAY;
  beatCooldown = isBeat ? BEAT_COOLDOWN_FRAMES : Math.max(0, beatCooldown - 1);
  prevBeatEnergy = beatEnergy;

  // Modulate 3D scene
  modulateScene(smoothSubBass, smoothBass, smoothLowMid, smoothMid, smoothPresence, smoothHigh, beatDecay);

  // Update 3D beams
  update3DBeams();
}

function hzToBin(hz) {
  const sampleRate = audioCtx?.sampleRate || 44100;
  return Math.floor((hz / sampleRate) * analyser.fftSize);
}

function bandEnergy(startHz, endHz) {
  if (!freqData) return 0;
  const startBin = Math.max(0, hzToBin(startHz));
  const endBin = Math.min(freqData.length, Math.max(startBin + 1, hzToBin(endHz)));
  if (endBin <= startBin) return 0;

  let sum = 0;
  for (let i = startBin; i < endBin; i++) {
    const v = freqData[i] / 255;
    sum += v * v;
  }
  return Math.pow(Math.sqrt(sum / (endBin - startBin)), 0.8);
}

// ─── Scene Modulation ───────────────────────────────────────────────────────────

function modulateScene(subBass, bass, lowMid, mid, presence, high, beat) {
  const refs = cachedRefs;
  if (!refs) return;

  // Bloom: kick-driven
  refs.bloomPass.strength = baseBloom * (0.24 + subBass * 0.72 + bass * 0.22 + beat * 0.2);

  // Building emissive per band group
  const bassBright  = baseEmissive * (0.2 + subBass * 0.85 + bass * 1.45 + beat * 0.9);
  const midBright   = baseEmissive * (0.16 + lowMid * 0.5 + mid * 1.05 + beat * 0.38);
  const highBright  = baseEmissive * (0.2 + presence * 1.1 + high * 0.95 + beat * 0.32);

  for (const key of BAND_GROUPS.bass.keys) {
    if (refs.materials[key]) refs.materials[key].emissiveIntensity = bassBright;
  }
  for (const key of BAND_GROUPS.mid.keys) {
    if (refs.materials[key]) refs.materials[key].emissiveIntensity = midBright;
  }
  for (const key of BAND_GROUPS.high.keys) {
    if (refs.materials[key]) refs.materials[key].emissiveIntensity = highBright;
  }

  // Point lights
  const lightTarget = 24 + lowMid * 88 + subBass * 72 + presence * 18 + beat * 48;
  for (const light of refs.pointLights) {
    light.intensity += (lightTarget - light.intensity) * 0.1;
  }

  // Spotlight sweep
  const speedMult = 0.7 + mid * 0.2 + presence * 0.07 + beat * 0.05;
  const sweepMult = 1 + subBass * 0.6 + bass * 0.4 + beat * 0.3;
  for (const s of refs.spotlights) {
    s.yawSpeed = s._baseYawSpeed * speedMult;
    s.yawSweep = s._baseYawSweep * sweepMult;
  }

  // Fog opens on highs
  refs.scene.fog.far = baseFogFar * (0.7 + presence * 0.12 + high * 0.46);

  // Spotlight beam flare on beats
  if (beat > 0.16) {
    for (const s of refs.spotlights) {
      s.beam.material.opacity = s.baseOpacity * (1 + beat * 2.2);
      s.core.material.opacity = s.coreOpacity * (1 + beat * 2.8);
    }
  }
}

// ─── UI ─────────────────────────────────────────────────────────────────────────

function updateIndicator(isActive) {
  const btn = document.getElementById('audio-toggle');
  if (btn) btn.classList.toggle('active', isActive);
}
