// audio.js — System audio visualizer with bars + 3D city reactivity
// Two modes: Native host (WASAPI loopback, zero UI) or getDisplayMedia (fallback)
// Both modes draw with our own SpectrumRenderer (viz-renderer.js)

import * as THREE from '../lib/three/three.module.min.js';
import { getSceneRefs } from './city.js';
import { getSetting } from './settings.js';
import { SpectrumRenderer, MAX_BAR_HEIGHT } from './viz-renderer.js';

// ─── State ──────────────────────────────────────────────────────────────────────

let active = false;
let mode = null;            // 'native' or 'display'
let animFrameId = null;
let cachedRefs = null;
let renderer = null;        // SpectrumRenderer, shared by both modes
let styleCheckCounter = 0;

// Spectrum handed to the renderer: NUM_LEVELS log-spaced bands, 25 Hz – 14 kHz
// (the same layout the native host sends)
const NUM_LEVELS = 128;
const LEVEL_MIN_HZ = 25, LEVEL_MAX_HZ = 14000;
const levels = new Float32Array(NUM_LEVELS);

// Display media mode state
let audioCtx = null;
let analyser = null;
let source = null;
let stream = null;
let freqData = null;        // byte spectrum, used for the scene band energies
let floatFreqData = null;   // dB spectrum, used for the bars
let levelBinRanges = null;  // [startBin, endBin) per level
let levelWeightsDb = null;  // A-weighting per level

// Native messaging mode state
let nativePort = null;
let nativeBins = new Float32Array(NUM_LEVELS);

// Scene baselines
let baseBloom = 7;
let baseFogFar = 2700;
let baseEmissive = 0.4;

// Band-color groups
const BAND_GROUPS = {
  bass: { keys: ['building_01','building_02','building_03','building_04'],
           color: [1.0, 0.08, 0.58] },
  mid:  { keys: ['building_05','building_06','building_07'],
           color: [0.0, 0.94, 1.0] },
  high: { keys: ['building_08','building_09','building_10'],
           color: [0.55, 0.15, 1.0] },
};

const savedEmissiveColors = {};
const savedLightColors = [];

const NEON_COLORS = [
  [1.0, 0.08, 0.58], [0.0, 1.0, 0.88], [0.0, 0.94, 1.0], [1.0, 0.0, 0.2],
  [0.55, 0.15, 1.0], [1.0, 0.6, 0.0],  [0.3, 1.0, 0.0],  [1.0, 0.0, 1.0],
  [0.0, 0.5, 1.0],   [1.0, 1.0, 0.0],  [0.0, 1.0, 0.5],  [0.8, 0.0, 1.0],
];

// Smoothed band values
let smoothSubBass = 0, smoothBass = 0, smoothLowMid = 0;
let smoothMid = 0, smoothPresence = 0, smoothHigh = 0;

// Beat
let prevBeatEnergy = 0;
let beatDecay = 0;
let beatCooldown = 0;

// Hz ranges for display media mode
const BANDS = {
  subBass: [25, 90], bass: [90, 220], lowMid: [220, 700],
  mid: [700, 2600], presence: [2600, 7000], high: [7000, 14000],
};

const LERP_FAST = 0.28, LERP_MED = 0.18, LERP_SLOW = 0.14;
const BEAT_THRESHOLD = 1.11, BEAT_DECAY = 0.88, BEAT_MIN_ENERGY = 0.14, BEAT_COOLDOWN_FRAMES = 7;

// 3D beams
let beams3dActive = false;
const beamMeshes = [];
const NUM_BEAMS = 40;
const BEAM_MAX_HEIGHT = 300;
const BEAM_COLORS = [
  new THREE.Color(0.75, 0.06, 0.43), new THREE.Color(0.0, 0.7, 0.78),
  new THREE.Color(0.55, 0.15, 1.0),  new THREE.Color(1.0, 0.6, 0.0),
  new THREE.Color(0.0, 1.0, 0.5),    new THREE.Color(1.0, 0.0, 0.2),
];
const beamGeometry = new THREE.CylinderGeometry(1, 3, 1, 6);
beamGeometry.translate(0, 0.5, 0);

// ─── Exports ────────────────────────────────────────────────────────────────────

export function isVisualizerActive() { return active; }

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
  const preferredSource = getSetting('viz-source') || 'native';

  if (preferredSource === 'native') {
    const nativeOk = await tryNativeStart();
    if (nativeOk) return { action: 'success', message: 'VISUALIZER ENGAGED — NATIVE AUDIO' };
    // Native failed, fall back to display media
  }

  return await startDisplayMedia();
}

function stopVisualizer() {
  if (beams3dActive) teardown3DBeams();
  restoreSceneEffects();

  if (mode === 'native') cleanupNative();
  else cleanupDisplayMedia();

  const container = document.getElementById('visualizer-container');
  if (container) container.classList.remove('active');
  updateIndicator(false);
  active = false;
  mode = null;
}

// ─── Native Messaging Mode ──────────────────────────────────────────────────────

async function tryNativeStart() {
  if (!chrome?.runtime?.connectNative) return false;

  try {
    nativePort = chrome.runtime.connectNative('com.neotab.audio');

    // Wait for connection confirmation or error
    const result = await new Promise((resolve) => {
      const timeout = setTimeout(() => { resolve(false); }, 3000);

      nativePort.onMessage.addListener(function onFirst(msg) {
        nativePort.onMessage.removeListener(onFirst);
        clearTimeout(timeout);
        if (msg.error) {
          console.warn('[Visualizer] Native host error:', msg.error);
          resolve(false);
        } else if (msg.status === 'connected') {
          console.log('[Visualizer] Native audio connected:', msg.device);
          resolve(true);
        } else {
          resolve(false);
        }
      });

      nativePort.onDisconnect.addListener(() => {
        clearTimeout(timeout);
        const err = chrome.runtime.lastError?.message || 'disconnected';
        console.warn('[Visualizer] Native host disconnected:', err);
        resolve(false);
      });
    });

    if (!result) {
      if (nativePort) { try { nativePort.disconnect(); } catch {} }
      nativePort = null;
      return false;
    }

    mode = 'native';
    createRenderer();

    setupSceneEffects();
    if (getSetting('viz-3d-beams')) setup3DBeams();

    // Listen for audio data from native host
    nativePort.onMessage.addListener(onNativeMessage);
    nativePort.onDisconnect.addListener(() => {
      if (active) stopVisualizer();
    });

    active = true;
    updateIndicator(true);
    tickNative();

    return true;
  } catch (err) {
    console.warn('[Visualizer] Native connect failed:', err);
    if (nativePort) { try { nativePort.disconnect(); } catch {} }
    nativePort = null;
    return false;
  }
}

function onNativeMessage(msg) {
  if (msg.bins) {
    for (let i = 0; i < NUM_LEVELS && i < msg.bins.length; i++) {
      nativeBins[i] = msg.bins[i];
    }
  }
  if (msg.bands) {
    // Same auto gain as the bars, so the city reacts at low volume too
    const b = (v) => Math.min(1, (v || 0) * nativeGain);
    smoothSubBass += (b(msg.bands.subBass) - smoothSubBass) * LERP_FAST;
    smoothBass    += (b(msg.bands.bass) - smoothBass) * LERP_FAST;
    smoothLowMid  += (b(msg.bands.lowMid) - smoothLowMid) * LERP_MED;
    smoothMid     += (b(msg.bands.mid) - smoothMid) * LERP_MED;
    smoothPresence += (b(msg.bands.presence) - smoothPresence) * LERP_SLOW;
    smoothHigh    += (b(msg.bands.high) - smoothHigh) * LERP_SLOW;
  }
  // msg.beat is ignored: the host's beat check uses a fixed loudness
  // threshold, so we detect beats here on the gain-adjusted bands instead
}

function tickNative() {
  if (!active || mode !== 'native') return;
  animFrameId = requestAnimationFrame(tickNative);

  if (++styleCheckCounter % 30 === 0) syncVizSettings();

  // Auto gain: follow the loudest bin (instant rise, slow fall)
  let frameMax = 0;
  for (let i = 0; i < NUM_LEVELS; i++) if (nativeBins[i] > frameMax) frameMax = nativeBins[i];
  nativeEnv = Math.max(frameMax, nativeEnv * AGC_RELEASE, NATIVE_MIN_ENV);
  nativeGain = Math.min(NATIVE_MAX_GAIN, Math.max(1, NATIVE_TARGET / nativeEnv)) * sensitivity;

  // Native bins are linear amplitudes; a 4th root spreads quiet detail out
  // (and a small floor keeps a faint baseline visible)
  for (let i = 0; i < NUM_LEVELS; i++) {
    const raw = nativeBins[i];
    const v = raw < NATIVE_NOISE_GATE ? 0 : Math.min(1, raw * nativeGain);
    levels[i] = Math.max(0.03, v > 0 ? Math.pow(v, 0.25) : 0);
  }
  updateBeat();
  renderer.render(levels, beatDecay);

  modulateScene(smoothSubBass, smoothBass, smoothLowMid, smoothMid, smoothPresence, smoothHigh, beatDecay);
  update3DBeams();
}

// ─── Shared renderer helpers ────────────────────────────────────────────────────

function createRenderer() {
  const container = document.getElementById('visualizer-container');
  container.classList.add('active');
  renderer = new SpectrumRenderer(container);
  syncVizSettings();
}

function destroyRenderer() {
  if (renderer) { renderer.destroy(); renderer = null; }
}

// Pick up style / color / height / sensitivity / 3D-beam changes from settings
function syncVizSettings() {
  if (renderer) {
    renderer.setStyle(getSetting('viz-style') || 'bars-dense');
    renderer.setColor(getSetting('viz-color') || 'classic');
    const smoothing = Number(getSetting('viz-smoothing'));
    renderer.setSmoothing(Number.isFinite(smoothing) ? smoothing : 0.05);
  }
  sensitivity = Math.max(0.1, Number(getSetting('viz-sensitivity')) || 0.5);
  // The canvas is taller than the tallest bar (the top fades out), so size the
  // container so that the tallest bar lands at the chosen % of the screen
  const heightPct = Math.min(90, Math.max(5, Number(getSetting('viz-height')) || 14));
  const container = document.getElementById('visualizer-container');
  const cssHeight = `${(heightPct / MAX_BAR_HEIGHT).toFixed(2)}vh`;
  if (container && container.style.height !== cssHeight) container.style.height = cssHeight;

  const want3d = !!getSetting('viz-3d-beams');
  if (want3d && !beams3dActive) setup3DBeams();
  else if (!want3d && beams3dActive) teardown3DBeams();
}

function cleanupNative() {
  if (nativePort) {
    try { nativePort.postMessage({ command: 'stop' }); } catch {}
    try { nativePort.disconnect(); } catch {}
    nativePort = null;
  }
  if (animFrameId) cancelAnimationFrame(animFrameId);
  animFrameId = null;
  destroyRenderer();
  nativeBins.fill(0);
  resetSmoothing();
}

// ─── Display Media Mode ─────────────────────────────────────────────────────────

async function startDisplayMedia() {
  try {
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

    stream.getVideoTracks().forEach(t => t.stop());
    const audioTracks = stream.getAudioTracks();
    if (audioTracks.length === 0) {
      cleanupDisplayMedia();
      return { action: 'error', message: 'NO AUDIO — ENABLE "SHARE AUDIO" IN PICKER' };
    }

    audioTracks[0].addEventListener('ended', () => {
      if (active) stopVisualizer();
    });

    audioCtx = new AudioContext();
    analyser = audioCtx.createAnalyser();
    analyser.fftSize = 8192; // fine enough to separate the lowest bass bands
    analyser.smoothingTimeConstant = 0.8;
    freqData = new Uint8Array(analyser.frequencyBinCount);
    floatFreqData = new Float32Array(analyser.frequencyBinCount);
    prepareLevelBins();

    source = audioCtx.createMediaStreamSource(new MediaStream(audioTracks));
    source.connect(analyser);

    mode = 'display';
    createRenderer();
    setupSceneEffects();
    if (getSetting('viz-3d-beams')) setup3DBeams();

    active = true;
    updateIndicator(true);
    tickDisplay();

    return { action: 'success', message: 'VISUALIZER ENGAGED' };
  } catch (err) {
    cleanupDisplayMedia();
    if (err.name === 'NotAllowedError') return { action: 'error', message: 'CAPTURE CANCELLED' };
    return { action: 'error', message: 'AUDIO CAPTURE FAILED' };
  }
}

function tickDisplay() {
  if (!active || !analyser || mode !== 'display') return;
  animFrameId = requestAnimationFrame(tickDisplay);

  if (++styleCheckCounter % 30 === 0) syncVizSettings();

  analyser.getByteFrequencyData(freqData);
  analyser.getFloatFrequencyData(floatFreqData);
  computeDisplayLevels();
  const subBass = bandEnergy(BANDS.subBass[0], BANDS.subBass[1]);
  const bass = bandEnergy(BANDS.bass[0], BANDS.bass[1]);
  const lowMid = bandEnergy(BANDS.lowMid[0], BANDS.lowMid[1]);
  const mid = bandEnergy(BANDS.mid[0], BANDS.mid[1]);
  const presence = bandEnergy(BANDS.presence[0], BANDS.presence[1]);
  const high = bandEnergy(BANDS.high[0], BANDS.high[1]);

  smoothSubBass += (subBass - smoothSubBass) * LERP_FAST;
  smoothBass += (bass - smoothBass) * LERP_FAST;
  smoothLowMid += (lowMid - smoothLowMid) * LERP_MED;
  smoothMid += (mid - smoothMid) * LERP_MED;
  smoothPresence += (presence - smoothPresence) * LERP_SLOW;
  smoothHigh += (high - smoothHigh) * LERP_SLOW;

  updateBeat();
  renderer.render(levels, beatDecay);
  modulateScene(smoothSubBass, smoothBass, smoothLowMid, smoothMid, smoothPresence, smoothHigh, beatDecay);
  update3DBeams();
}

function cleanupDisplayMedia() {
  if (animFrameId) cancelAnimationFrame(animFrameId);
  animFrameId = null;
  destroyRenderer();
  if (source) source.disconnect();
  if (audioCtx) audioCtx.close();
  if (stream) stream.getTracks().forEach(t => t.stop());
  audioCtx = analyser = source = stream = freqData = floatFreqData = null;
  resetSmoothing();
}

// Beat detection on the smoothed (gain-adjusted) bands, shared by both modes
function updateBeat() {
  const beatEnergy = smoothSubBass * 0.56 + smoothBass * 0.32 + smoothLowMid * 0.12;
  const rising = beatEnergy > prevBeatEnergy * BEAT_THRESHOLD;
  const beatDelta = beatEnergy - prevBeatEnergy;
  const isBeat = beatCooldown <= 0 && rising && beatDelta > 0.012 && beatEnergy > BEAT_MIN_ENERGY;
  if (isBeat) beatDecay = 1;
  beatDecay *= BEAT_DECAY;
  beatCooldown = isBeat ? BEAT_COOLDOWN_FRAMES : Math.max(0, beatCooldown - 1);
  prevBeatEnergy = beatEnergy;
}

function resetSmoothing() {
  smoothSubBass = smoothBass = smoothLowMid = smoothMid = smoothPresence = smoothHigh = 0;
  prevBeatEnergy = beatDecay = beatCooldown = 0;
  nativeEnv = 0; nativeGain = 1;
  displayEnvDb = DISPLAY_MIN_ENV_DB; displayOffsetDb = 0;
  cachedRefs = null;
}

// ─── FFT helpers (display media mode) ───────────────────────────────────────────

function hzToBin(hz) {
  const sr = audioCtx?.sampleRate || 44100;
  return Math.floor((hz / sr) * analyser.fftSize);
}

function bandEnergy(startHz, endHz) {
  if (!freqData) return 0;
  const s = Math.max(0, hzToBin(startHz));
  const e = Math.min(freqData.length, Math.max(s + 1, hzToBin(endHz)));
  if (e <= s) return 0;
  let sum = 0;
  for (let i = s; i < e; i++) { const v = freqData[i] / 255; sum += v * v; }
  return Math.pow(Math.sqrt(sum / (e - s)), 0.8);
}

// ─── Spectrum → bar levels (display media mode) ─────────────────────────────────

const LEVEL_MIN_DB = -85;   // at or below this the bar is empty
const LEVEL_MAX_DB = -25;   // at or above this the bar is full

// ─── Auto gain ──────────────────────────────────────────────────────────────────
// Music played quietly (e.g. Spotify at 40%) reaches the visualizer quietly
// too. Both modes follow how loud the last few seconds were (instant rise,
// slow fall) and boost quiet audio back up to a lively level. The Sensitivity
// setting multiplies the result.

const AGC_RELEASE = 0.997;          // native: envelope halves after ~4 s of quiet
const AGC_RELEASE_DB = 0.05;        // display: envelope falls ~3 dB per second
let sensitivity = 1;

// Native mode works on linear amplitudes (0..1)
const NATIVE_TARGET = 0.5;          // loudest bin is boosted to about this
const NATIVE_MIN_ENV = 0.006;       // caps the boost (~80x) so silence stays flat
const NATIVE_MAX_GAIN = 80;
const NATIVE_NOISE_GATE = 0.0003;   // ignore hiss below this
let nativeEnv = 0;
let nativeGain = 1;

// Display mode works in dB: the whole spectrum is shifted up by an offset
const DISPLAY_TARGET_DB = LEVEL_MAX_DB - 4;
const DISPLAY_MIN_ENV_DB = -75;
const DISPLAY_MAX_BOOST_DB = 40;
let displayEnvDb = DISPLAY_MIN_ENV_DB;
let displayOffsetDb = 0;

// A-weighting (IEC 61672) in dB: follows how loud each frequency sounds to
// people, so rumbling bass doesn't drown out everything else
function aWeightingDb(f) {
  const f2 = f * f;
  const ra = (12194 ** 2 * f2 * f2) /
    ((f2 + 20.6 ** 2) * Math.sqrt((f2 + 107.7 ** 2) * (f2 + 737.9 ** 2)) * (f2 + 12194 ** 2));
  return 20 * Math.log10(ra) + 2.0;
}

// Work out which FFT bins feed each log-spaced level band (once per start)
function prepareLevelBins() {
  const binHz = audioCtx.sampleRate / analyser.fftSize;
  const ratio = Math.pow(LEVEL_MAX_HZ / LEVEL_MIN_HZ, 1 / NUM_LEVELS);
  levelBinRanges = [];
  levelWeightsDb = new Float32Array(NUM_LEVELS);
  for (let i = 0; i < NUM_LEVELS; i++) {
    const lo = LEVEL_MIN_HZ * Math.pow(ratio, i);
    const hi = lo * ratio;
    const start = Math.min(floatFreqData.length - 1, Math.floor(lo / binHz));
    const end = Math.min(floatFreqData.length, Math.max(start + 1, Math.ceil(hi / binHz)));
    levelBinRanges.push([start, end]);
    levelWeightsDb[i] = aWeightingDb(Math.sqrt(lo * hi));
  }
}

function computeDisplayLevels() {
  let frameMaxDb = -Infinity;
  for (let i = 0; i < NUM_LEVELS; i++) {
    const [start, end] = levelBinRanges[i];
    // Average the power of the FFT bins in this band (smoother than the loudest bin)
    let power = 0;
    for (let j = start; j < end; j++) power += Math.pow(10, floatFreqData[j] / 10);
    let db = 10 * Math.log10(power / (end - start)) + levelWeightsDb[i];
    if (db > frameMaxDb) frameMaxDb = db;
    const v = (db + displayOffsetDb - LEVEL_MIN_DB) / (LEVEL_MAX_DB - LEVEL_MIN_DB);
    levels[i] = Math.max(0.03, Math.min(1, v || 0));
  }

  // Auto gain for the next frame
  displayEnvDb = Math.max(frameMaxDb, displayEnvDb - AGC_RELEASE_DB, DISPLAY_MIN_ENV_DB);
  const boost = Math.min(DISPLAY_MAX_BOOST_DB, Math.max(0, DISPLAY_TARGET_DB - displayEnvDb));
  displayOffsetDb = boost + 20 * Math.log10(sensitivity);

  // The byte spectrum (used for the city's band energies) maps
  // [minDecibels, maxDecibels] to 0..255, so shift that window by the same
  // offset. Move the bound on the far side first so min stays below max.
  const wantMin = -100 - displayOffsetDb, wantMax = -30 - displayOffsetDb;
  if (Math.abs(analyser.maxDecibels - wantMax) > 0.5) {
    if (wantMax < analyser.maxDecibels) { analyser.minDecibels = wantMin; analyser.maxDecibels = wantMax; }
    else { analyser.maxDecibels = wantMax; analyser.minDecibels = wantMin; }
  }
}

// ─── 3D Scene Effects ───────────────────────────────────────────────────────────

function setupSceneEffects() {
  cachedRefs = getSceneRefs();
  const refs = cachedRefs;
  baseBloom = refs.bloomPass.strength;
  baseFogFar = refs.scene.fog.far;
  for (const key of Object.keys(refs.materials)) {
    if (key.startsWith('building_')) { baseEmissive = refs.materials[key].emissiveIntensity; break; }
  }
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

function setup3DBeams() {
  if (beamMeshes.length > 0) return;
  const refs = cachedRefs;
  if (!refs || !refs.cityBuildings.length) return;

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

  const maxRange = 800, minSpacing = 60;
  const candidates = refs.cityBuildings
    .map(b => ({ building: b, dist: Math.sqrt((b.position.x - lookX) ** 2 + (b.position.z - lookZ) ** 2) }))
    .filter(b => b.dist < maxRange)
    .sort((a, b) => a.dist - b.dist);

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
    const mat = new THREE.MeshBasicMaterial({
      color: BEAM_COLORS[i % BEAM_COLORS.length],
      transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(beamGeometry, mat);
    mesh.position.set(b.position.x, buildingHeight, b.position.z);
    mesh.scale.set(1, 0, 1);
    refs.scene.add(mesh);
    beamMeshes.push({ mesh, mat, band: bandNames[i % 6], baseY: buildingHeight });
  }
  beams3dActive = true;
}

function teardown3DBeams() {
  const refs = getSceneRefs();
  for (const beam of beamMeshes) { refs.scene.remove(beam.mesh); beam.mat.dispose(); }
  beamMeshes.length = 0;
  beams3dActive = false;
}

function update3DBeams() {
  if (!beams3dActive || beamMeshes.length === 0) return;
  const bv = { subBass: smoothSubBass, bass: smoothBass, lowMid: smoothLowMid, mid: smoothMid, presence: smoothPresence, high: smoothHigh };
  for (const beam of beamMeshes) {
    const energy = bv[beam.band] || 0;
    const targetH = energy * BEAM_MAX_HEIGHT * (1 + beatDecay * 0.25);
    const currentH = beam.mesh.scale.y;
    beam.mesh.scale.y += (targetH - currentH) * (targetH > currentH ? 0.3 : 0.12);
    beam.mat.opacity = 0.1 + energy * 0.3;
  }
}

// ─── Scene Modulation ───────────────────────────────────────────────────────────

function modulateScene(subBass, bass, lowMid, mid, presence, high, beat) {
  const refs = cachedRefs;
  if (!refs) return;

  refs.bloomPass.strength = baseBloom * (0.24 + subBass * 0.72 + bass * 0.22 + beat * 0.2);

  const bassBright = baseEmissive * (0.2 + subBass * 0.85 + bass * 1.45 + beat * 0.9);
  const midBright  = baseEmissive * (0.16 + lowMid * 0.5 + mid * 1.05 + beat * 0.38);
  const highBright = baseEmissive * (0.2 + presence * 1.1 + high * 0.95 + beat * 0.32);

  for (const key of BAND_GROUPS.bass.keys) { if (refs.materials[key]) refs.materials[key].emissiveIntensity = bassBright; }
  for (const key of BAND_GROUPS.mid.keys)  { if (refs.materials[key]) refs.materials[key].emissiveIntensity = midBright; }
  for (const key of BAND_GROUPS.high.keys) { if (refs.materials[key]) refs.materials[key].emissiveIntensity = highBright; }

  const lightTarget = 24 + lowMid * 88 + subBass * 72 + presence * 18 + beat * 48;
  for (const light of refs.pointLights) { light.intensity += (lightTarget - light.intensity) * 0.1; }

  const speedMult = 0.7 + mid * 0.2 + presence * 0.07 + beat * 0.05;
  const sweepMult = 1 + subBass * 0.6 + bass * 0.4 + beat * 0.3;
  for (const s of refs.spotlights) { s.yawSpeed = s._baseYawSpeed * speedMult; s.yawSweep = s._baseYawSweep * sweepMult; }

  refs.scene.fog.far = baseFogFar * (0.7 + presence * 0.12 + high * 0.46);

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
