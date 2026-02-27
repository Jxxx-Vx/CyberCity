// audio.js — Scene-reactive audio visualizer
// Captures tab audio via getDisplayMedia, modulates 3D scene with frequency data

import { getSceneRefs } from './city.js';

let audioCtx = null;
let analyser = null;
let source = null;
let stream = null;
let freqData = null;
let active = false;
let animFrameId = null;
let cachedRefs = null;  // cached getSceneRefs() to avoid per-frame allocation

// Base values (captured from scene when visualizer starts, restored when stopped)
let baseBloom = 7;
let baseFogFar = 2700;
let baseEmissive = 0.4;

// Band-color groups: each group reacts to a different frequency band
const BAND_GROUPS = {
  bass: { keys: ['building_01','building_02','building_03','building_04'],
           color: [1.0, 0.08, 0.58] },   // hot pink / magenta
  mid:  { keys: ['building_05','building_06','building_07'],
           color: [0.0, 0.94, 1.0] },     // cyan
  high: { keys: ['building_08','building_09','building_10'],
           color: [0.55, 0.15, 1.0] },    // purple / violet
};

// Saved original emissive colors per material key (restored on stop)
const savedEmissiveColors = {};

// Saved original point light colors (restored on stop)
const savedLightColors = [];

// Neon color palette for point lights during visualizer
const NEON_COLORS = [
  [1.0, 0.08, 0.58],   // hot pink
  [0.0, 1.0, 0.88],    // neon green
  [0.0, 0.94, 1.0],    // cyan
  [1.0, 0.0, 0.2],     // neon red
  [0.55, 0.15, 1.0],   // purple
  [1.0, 0.6, 0.0],     // neon orange
  [0.3, 1.0, 0.0],     // lime
  [1.0, 0.0, 1.0],     // magenta
  [0.0, 0.5, 1.0],     // electric blue
  [1.0, 1.0, 0.0],     // neon yellow
  [0.0, 1.0, 0.5],     // mint
  [0.8, 0.0, 1.0],     // violet
];


// Smoothed band values (lerp targets)
let smoothBass = 0;
let smoothMid = 0;
let smoothHigh = 0;
let smoothSubBass = 0;
let smoothLowMid = 0;
let smoothPresence = 0;

// Beat detection
let prevBeatEnergy = 0;
let beatDecay = 0;
let beatCooldown = 0;

// Musical band layout (Hz)
const BANDS = {
  subBass: [25, 90],
  bass: [90, 220],
  lowMid: [220, 700],
  mid: [700, 2600],
  presence: [2600, 7000],
  high: [7000, 14000],
};

// Per-band lerp: responsive lows, smooth highs
const LERP_FAST = 0.28;   // sub-bass, bass
const LERP_MED = 0.18;    // low-mid, mid
const LERP_SLOW = 0.14;   // highs — ambient drift
const BEAT_THRESHOLD = 1.11;
const BEAT_DECAY = 0.88;
const BEAT_MIN_ENERGY = 0.14;
const BEAT_COOLDOWN_FRAMES = 7;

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

async function startVisualizer() {
  try {
    // Chrome's getDisplayMedia shows a tab picker — user selects the audio source
    stream = await navigator.mediaDevices.getDisplayMedia({
      video: true,   // required by Chrome, but we discard it
      audio: true,
    });

    // Stop video track immediately — we only need audio
    stream.getVideoTracks().forEach(t => t.stop());

    const audioTracks = stream.getAudioTracks();
    if (audioTracks.length === 0) {
      cleanup();
      return { action: 'error', message: 'NO AUDIO — ENABLE "SHARE AUDIO" IN PICKER' };
    }

    // Auto-cleanup when user clicks "Stop sharing" in Chrome's UI
    audioTracks[0].addEventListener('ended', () => {
      if (active) stopVisualizer();
    });

    audioCtx = new AudioContext();
    analyser = audioCtx.createAnalyser();
    analyser.fftSize = 1024;
    analyser.smoothingTimeConstant = 0.74;
    freqData = new Uint8Array(analyser.frequencyBinCount);

    source = audioCtx.createMediaStreamSource(new MediaStream(audioTracks));
    source.connect(analyser);

    cachedRefs = getSceneRefs();
    const refs = cachedRefs;
    baseBloom = refs.bloomPass.strength;
    baseFogFar = refs.scene.fog.far;
    for (const key of Object.keys(refs.materials)) {
      if (key.startsWith('building_')) {
        baseEmissive = refs.materials[key].emissiveIntensity;
        break;
      }
    }

    // Save original emissive colors and apply band-group colors
    refs.bloomPass.strength = baseBloom * 0.6;
    for (const key of Object.keys(refs.materials)) {
      if (key.startsWith('building_')) {
        const mat = refs.materials[key];
        savedEmissiveColors[key] = mat.emissive.clone();
        mat.emissiveIntensity = baseEmissive * 0.3;
      }
    }
    // Override emissive colors per band group
    for (const group of Object.values(BAND_GROUPS)) {
      const [r, g, b] = group.color;
      for (const key of group.keys) {
        if (refs.materials[key]) {
          refs.materials[key].emissive.setRGB(r, g, b);
        }
      }
    }
    // Save original point light colors and assign random neon colors
    for (let i = 0; i < refs.pointLights.length; i++) {
      const light = refs.pointLights[i];
      savedLightColors[i] = light.color.clone();
      const [r, g, b] = NEON_COLORS[i % NEON_COLORS.length];
      light.color.setRGB(r, g, b);
      light.intensity = 15;
    }
    refs.scene.fog.far = baseFogFar * 0.75;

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
  cleanup();

  const refs = getSceneRefs();
  refs.bloomPass.strength = baseBloom;
  refs.scene.fog.far = baseFogFar;
  for (const key of Object.keys(refs.materials)) {
    if (key.startsWith('building_')) {
      const mat = refs.materials[key];
      mat.emissiveIntensity = baseEmissive;
      if (savedEmissiveColors[key]) {
        mat.emissive.copy(savedEmissiveColors[key]);
      }
    }
  }
  for (let i = 0; i < refs.pointLights.length; i++) {
    const light = refs.pointLights[i];
    light.intensity = 100;
    if (savedLightColors[i]) {
      light.color.copy(savedLightColors[i]);
    }
  }

  updateIndicator(false);
}

function cleanup() {
  active = false;
  if (animFrameId) cancelAnimationFrame(animFrameId);
  animFrameId = null;
  if (source) source.disconnect();
  if (audioCtx) audioCtx.close();
  if (stream) stream.getTracks().forEach(t => t.stop());
  audioCtx = null;
  analyser = null;
  source = null;
  stream = null;
  freqData = null;
  cachedRefs = null;
  smoothBass = smoothMid = smoothHigh = smoothSubBass = smoothLowMid = smoothPresence = 0;
  prevBeatEnergy = 0;
  beatDecay = 0;
  beatCooldown = 0;
}

// ─── Analysis loop ──────────────────────────────────────────────────────────

function tick() {
  if (!active || !analyser) return;
  animFrameId = requestAnimationFrame(tick);

  analyser.getByteFrequencyData(freqData);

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

  const beatEnergy = smoothSubBass * 0.56 + smoothBass * 0.32 + smoothLowMid * 0.12;
  const beatDelta = beatEnergy - prevBeatEnergy;
  const rising = beatEnergy > prevBeatEnergy * BEAT_THRESHOLD;
  const isBeat = beatCooldown <= 0 && rising && beatDelta > 0.012 && beatEnergy > BEAT_MIN_ENERGY;
  if (isBeat) beatDecay = 1;
  beatDecay *= BEAT_DECAY;
  beatCooldown = isBeat ? BEAT_COOLDOWN_FRAMES : Math.max(0, beatCooldown - 1);
  prevBeatEnergy = beatEnergy;

  modulateScene(smoothSubBass, smoothBass, smoothLowMid, smoothMid, smoothPresence, smoothHigh, beatDecay);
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

  // RMS with gentle lift so quieter musical details still modulate.
  const rms = Math.sqrt(sum / (endBin - startBin));
  return Math.pow(rms, 0.8);
}

// ─── Scene modulation ───────────────────────────────────────────────────────

function modulateScene(subBass, bass, lowMid, mid, presence, high, beat) {
  const refs = cachedRefs;
  const nSubBass = subBass;
  const nBass = bass;
  const nLowMid = lowMid;
  const nMid = mid;
  const nPresence = presence;
  const nHigh = high;

  // EDM bloom: kick-driven with extra low-end impact.
  refs.bloomPass.strength = baseBloom * (0.24 + nSubBass * 0.72 + nBass * 0.22 + beat * 0.2);

  // EDM EQ mapping: punchy lows, stable mids, crisp highs.
  const bassBright = baseEmissive * (0.2 + nSubBass * 0.85 + nBass * 1.45 + beat * 0.9);
  const midBright  = baseEmissive * (0.16 + nLowMid * 0.5 + nMid * 1.05 + beat * 0.38);
  const highBright = baseEmissive * (0.2 + nPresence * 1.1 + nHigh * 0.95 + beat * 0.32);

  for (const key of BAND_GROUPS.bass.keys) {
    if (refs.materials[key]) refs.materials[key].emissiveIntensity = bassBright;
  }
  for (const key of BAND_GROUPS.mid.keys) {
    if (refs.materials[key]) refs.materials[key].emissiveIntensity = midBright;
  }
  for (const key of BAND_GROUPS.high.keys) {
    if (refs.materials[key]) refs.materials[key].emissiveIntensity = highBright;
  }

  // Point lights pump with the groove.
  const lightTarget = 24 + nLowMid * 88 + nSubBass * 72 + nPresence * 18 + beat * 48;
  for (const light of refs.pointLights) {
    light.intensity += (lightTarget - light.intensity) * 0.1;
  }

  // Spotlights: wider sweeps + slight speed boost on loud sections
  const speedMult = 0.7 + nMid * 0.2 + nPresence * 0.07 + beat * 0.05;
  const sweepMult = 1 + nSubBass * 0.6 + nBass * 0.4 + beat * 0.3;
  for (const s of refs.spotlights) {
    s.yawSpeed = s._baseYawSpeed * speedMult;
    s.yawSweep = s._baseYawSweep * sweepMult;
  }

  // Fog opens on hats and air.
  refs.scene.fog.far = baseFogFar * (0.7 + nPresence * 0.12 + nHigh * 0.46);

  // Spotlight beam flare on kicks.
  if (beat > 0.16) {
    for (const s of refs.spotlights) {
      s.beam.material.opacity = s.baseOpacity * (1 + beat * 2.2);
      s.core.material.opacity = s.coreOpacity * (1 + beat * 2.8);
    }
  }
}

// ─── UI ─────────────────────────────────────────────────────────────────────

export function initAudioButton() {
  const btn = document.getElementById('audio-toggle');
  if (!btn) return;
  btn.addEventListener('click', () => toggleVisualizer());
}

function updateIndicator(isActive) {
  const btn = document.getElementById('audio-toggle');
  if (btn) {
    btn.classList.toggle('active', isActive);
  }
}
