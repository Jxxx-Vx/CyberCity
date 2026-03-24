// audio.js — System audio visualizer with bars + 3D city reactivity
// Two modes: Native host (WASAPI loopback, zero UI) or getDisplayMedia (fallback)
// audioMotion-analyzer for bar rendering (display media mode)
// Custom canvas bars for native mode

import * as THREE from '../lib/three/three.module.min.js';
import { getSceneRefs } from './city.js';
import { getSetting } from './settings.js';
import AudioMotionAnalyzer from '../lib/audioMotion-analyzer.js';

// ─── State ──────────────────────────────────────────────────────────────────────

let active = false;
let mode = null;            // 'native' or 'display'
let animFrameId = null;
let cachedRefs = null;

// Display media mode state
let audioCtx = null;
let analyser = null;
let source = null;
let stream = null;
let freqData = null;
let motionAnalyzer = null;
let currentVizStyle = 'line';
let currentVizColor = 'neon-city';
let styleCheckCounter = 0;

// Native messaging mode state
let nativePort = null;
let nativeBins = new Float32Array(128);
let nativeCanvas = null;
let nativeCtx = null;
// (peak tracking uses peakHold array, declared with HALF_BARS below)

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

    // Set up native mode — custom canvas bar renderer (no audioMotion, no synthesis)
    mode = 'native';

    const container = document.getElementById('visualizer-container');
    container.classList.add('active');

    // Create canvas for native bar rendering
    nativeCanvas = document.createElement('canvas');
    nativeCanvas.style.cssText = 'width:100%;height:100px;display:block;position:absolute;bottom:0;left:0;';
    container.appendChild(nativeCanvas);
    nativeCtx = nativeCanvas.getContext('2d');
    resizeNativeCanvas();
    window.addEventListener('resize', resizeNativeCanvas);

    // Init peak hold arrays
    interpPeaks = new Float32Array(HALF_BARS * 2);
    peakHold = new Float32Array(HALF_BARS * 2);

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
    for (let i = 0; i < 128 && i < msg.bins.length; i++) {
      nativeBins[i] = msg.bins[i];
    }
  }
  if (msg.bands) {
    smoothSubBass += (msg.bands.subBass - smoothSubBass) * LERP_FAST;
    smoothBass    += (msg.bands.bass - smoothBass) * LERP_FAST;
    smoothLowMid  += (msg.bands.lowMid - smoothLowMid) * LERP_MED;
    smoothMid     += (msg.bands.mid - smoothMid) * LERP_MED;
    smoothPresence += (msg.bands.presence - smoothPresence) * LERP_SLOW;
    smoothHigh    += (msg.bands.high - smoothHigh) * LERP_SLOW;
  }
  if (msg.beat) beatDecay = 1;
}


function tickNative() {
  if (!active || mode !== 'native') return;
  animFrameId = requestAnimationFrame(tickNative);

  styleCheckCounter++;
  if (styleCheckCounter % 30 === 0) {
    const want3d = !!getSetting('viz-3d-beams');
    if (want3d && !beams3dActive) setup3DBeams();
    else if (!want3d && beams3dActive) teardown3DBeams();
  }

  beatDecay *= BEAT_DECAY;
  beatCooldown = Math.max(0, beatCooldown - 1);

  drawNativeBars();
  modulateScene(smoothSubBass, smoothBass, smoothLowMid, smoothMid, smoothPresence, smoothHigh, beatDecay);
  update3DBeams();
}

// ─── Native Canvas Bar Renderer ─────────────────────────────────────────────────
// Mirrors audioMotion's bars-dense look: symmetrical (mirrored), gradient from settings

const GRADIENT_STOPS = {
  'neon-city': [[0,'#ffe600'],[.08,'#00ff88'],[.18,'#00f0ff'],[.35,'#bf00ff'],[.55,'#ff00aa'],[.75,'#ff003c'],[1,'#ffffff']],
  'synthwave': [[0,'#00ffe1'],[.1,'#00d4ff'],[.25,'#8b31ff'],[.45,'#f222ff'],[.65,'#ff2975'],[1,'#ffffff']],
  'vaporwave': [[0,'#fffb96'],[.1,'#01cdfe'],[.22,'#05ffa1'],[.4,'#b967ff'],[.6,'#ff71ce'],[1,'#ffffff']],
  'inferno':   [[0,'#330000'],[.1,'#ff0000'],[.2,'#ff4400'],[.35,'#ff8800'],[.55,'#ffcc00'],[.8,'#ffffff']],
  'matrix':    [[0,'#001a00'],[.12,'#00cc44'],[.3,'#39ff14'],[.5,'#88ff55'],[.7,'#ccffcc'],[1,'#ffffff']],
  'sunset':    [[0,'#0a0025'],[.08,'#4a0080'],[.2,'#e6005c'],[.35,'#ff6633'],[.55,'#ffcc33'],[.75,'#fff5b8'],[1,'#ffffff']],
  'aurora':    [[0,'#0d0d2b'],[.1,'#00cc99'],[.2,'#00ffcc'],[.35,'#66ffff'],[.55,'#cc99ff'],[.75,'#ff66cc'],[1,'#ffffff']],
  'ice':       [[0,'#000033'],[.08,'#003366'],[.18,'#0099cc'],[.35,'#00ddff'],[.55,'#aaeeff'],[.75,'#ffffff']],
  'rainbow':   [[0,'#ff0000'],[.17,'#ff8800'],[.33,'#ffff00'],[.5,'#00ff00'],[.67,'#0088ff'],[.83,'#8800ff'],[1,'#ff00ff']],
  'classic':   [[0,'#0000ff'],[.25,'#00ffff'],[.5,'#00ff00'],[.75,'#ffff00'],[1,'#ff0000']],
};

const HALF_BARS = 128;      // bars per side (total = 256 mirrored)
let interpBins = new Float32Array(HALF_BARS);
let smoothedBins = new Float32Array(HALF_BARS);     // frame-smoothed for fluid motion
let interpPeaks = new Float32Array(HALF_BARS * 2);  // peak values per bar (left + right)
let peakHold = new Float32Array(HALF_BARS * 2);     // hold counter (audioMotion gravity model)
let currentNativeColor = '';
let cachedGrad = null;

// audioMotion-compatible peak settings
const PEAK_GRAVITY = 3.8;       // thousands of px/s², same as audioMotion default
const PEAK_HOLD_MS = 600;       // ms to hold before falling

function resizeNativeCanvas() {
  if (!nativeCanvas) return;
  const dpr = window.devicePixelRatio || 1;
  const rect = nativeCanvas.parentElement.getBoundingClientRect();
  nativeCanvas.width = rect.width * dpr;
  nativeCanvas.height = rect.height * dpr;
  nativeCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  cachedGrad = null; // force gradient rebuild on resize
}

function interpolateBins() {
  const src = nativeBins;
  const srcLen = 128;
  const LINEAR_BOOST = 4; // same as audioMotion's linearBoost: 4

  for (let i = 0; i < HALF_BARS; i++) {
    const t = i / (HALF_BARS - 1);
    const srcPos = t * (srcLen - 1);
    const idx = Math.floor(srcPos);
    const frac = srcPos - idx;

    // Catmull-Rom cubic spline — 4 neighbors for smooth curves between bins
    const p0 = src[Math.max(0, idx - 1)];
    const p1 = src[idx];
    const p2 = src[Math.min(srcLen - 1, idx + 1)];
    const p3 = src[Math.min(srcLen - 1, idx + 2)];

    const f2 = frac * frac;
    const f3 = f2 * frac;
    let val = 0.5 * (
      (2 * p1) +
      (-p0 + p2) * frac +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * f2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * f3
    );
    val = Math.max(0, val);

    // linearBoost: val^(1/boost) — same as audioMotion's linearAmplitude + linearBoost
    if (val > 0) val = Math.pow(val, 1 / LINEAR_BOOST);

    // Minimum floor — bars never fully disappear (subtle base height)
    val = Math.max(val, 0.04);

    interpBins[i] = val;

    // Frame-to-frame smoothing: snappy attack, smooth release
    const target = interpBins[i];
    if (target > smoothedBins[i]) {
      smoothedBins[i] += (target - smoothedBins[i]) * 0.628;
    } else {
      smoothedBins[i] += (target - smoothedBins[i]) * 0.314;
    }
  }
}

function buildGradient(h) {
  const colorName = getSetting('viz-color') || 'neon-city';
  const stops = GRADIENT_STOPS[colorName] || GRADIENT_STOPS['neon-city'];
  const grad = nativeCtx.createLinearGradient(0, h, 0, 0);
  for (const [pos, color] of stops) grad.addColorStop(pos, color);
  currentNativeColor = colorName;
  cachedGrad = grad;
  return grad;
}

function drawNativeBars() {
  if (!nativeCtx || !nativeCanvas) return;
  const w = nativeCanvas.parentElement.clientWidth;
  const h = nativeCanvas.parentElement.clientHeight;
  nativeCtx.clearRect(0, 0, w, h);

  interpolateBins();

  const halfW = w / 2;
  const numBars = HALF_BARS;
  const barSpaceRatio = 0.25;
  const totalBarW = halfW / numBars;
  const gap = totalBarW * barSpaceRatio;
  const barW = totalBarW - gap;
  const radius = Math.max(1, barW / 2);

  // audioMotion gravity model: hold frames then accelerating fall
  const fps = 60;
  const holdFrames = Math.round(PEAK_HOLD_MS / 1000 * fps);

  // Rebuild gradient if color changed
  const colorName = getSetting('viz-color') || 'neon-city';
  if (!cachedGrad || colorName !== currentNativeColor) buildGradient(h);

  const stops = GRADIENT_STOPS[colorName] || GRADIENT_STOPS['neon-city'];

  // Pre-compute bar positions and heights
  const barHeights = new Float32Array(numBars);
  const leftXs = new Float32Array(numBars);
  const rightXs = new Float32Array(numBars);

  for (let i = 0; i < numBars; i++) {
    const binIdx = i;
    barHeights[i] = (smoothedBins[binIdx] || 0) * h * 0.5;
    leftXs[i] = halfW - (i + 1) * totalBarW + gap / 2;
    rightXs[i] = halfW + i * totalBarW + gap / 2;
  }

  // --- Pass 1: Glow layer ---
  nativeCtx.save();
  nativeCtx.shadowColor = stops[Math.floor(stops.length / 2)][1];
  nativeCtx.shadowBlur = 12;
  nativeCtx.shadowOffsetX = 0;
  nativeCtx.shadowOffsetY = 0;
  nativeCtx.fillStyle = cachedGrad;
  nativeCtx.globalAlpha = 0.35;

  for (let i = 0; i < numBars; i++) {
    const barH = barHeights[i];
    if (barH < 1) continue;
    nativeCtx.beginPath();
    nativeCtx.roundRect(leftXs[i] - 1, h - barH, barW + 2, barH, [radius, radius, 0, 0]);
    nativeCtx.fill();
    nativeCtx.beginPath();
    nativeCtx.roundRect(rightXs[i] - 1, h - barH, barW + 2, barH, [radius, radius, 0, 0]);
    nativeCtx.fill();
  }
  nativeCtx.restore();

  // --- Pass 2: Main bars + peak update ---
  // Beat flash: briefly brighten bars on beat hits
  if (beatDecay > 0.3) {
    nativeCtx.save();
    nativeCtx.globalCompositeOperation = 'lighter';
    nativeCtx.fillStyle = cachedGrad;
    nativeCtx.globalAlpha = (beatDecay - 0.3) * 0.4;
    for (let i = 0; i < numBars; i++) {
      const barH = barHeights[i];
      if (barH > 1) {
        nativeCtx.beginPath();
        nativeCtx.roundRect(leftXs[i], h - barH, barW, barH, [radius, radius, 0, 0]);
        nativeCtx.fill();
        nativeCtx.beginPath();
        nativeCtx.roundRect(rightXs[i], h - barH, barW, barH, [radius, radius, 0, 0]);
        nativeCtx.fill();
      }
    }
    nativeCtx.restore();
  }

  nativeCtx.fillStyle = cachedGrad;
  nativeCtx.globalAlpha = 1;

  for (let i = 0; i < numBars; i++) {
    const barH = barHeights[i];
    const val = barH / (h * 0.9) || 0; // normalized 0-1

    if (barH > 0.5) {
      nativeCtx.beginPath();
      nativeCtx.roundRect(leftXs[i], h - barH, barW, barH, [radius, radius, 0, 0]);
      nativeCtx.fill();
      nativeCtx.beginPath();
      nativeCtx.roundRect(rightXs[i], h - barH, barW, barH, [radius, radius, 0, 0]);
      nativeCtx.fill();
    }

    // Update peaks — audioMotion gravity model (v4.5.0)
    // peakHold counts down from holdFrames; when < 0, gravity kicks in
    const leftPi = i;
    const rightPi = i + HALF_BARS;

    for (const pi of [leftPi, rightPi]) {
      if (val > interpPeaks[pi]) {
        // New peak — reset hold timer
        interpPeaks[pi] = val;
        peakHold[pi] = holdFrames;
      } else if (peakHold[pi] > 0) {
        // Holding — count down
        peakHold[pi]--;
      } else {
        // Falling — audioMotion formula: hold * gravity * 1000 / fps² / canvasHeight
        // hold goes negative (-1, -2, -3...) each frame after hold expires
        peakHold[pi]--;
        const drop = (peakHold[pi] * PEAK_GRAVITY * 1e3 / (fps * fps)) / h;
        interpPeaks[pi] = Math.max(0, interpPeaks[pi] + drop);
      }
    }

    // Draw peak lines
    const dotH = Math.max(1.5, barW * 0.3);
    const leftPeakY = interpPeaks[leftPi] * h * 0.9;
    const rightPeakY = interpPeaks[rightPi] * h * 0.9;

    if (leftPeakY > dotH && leftPeakY > barH + 1) {
      nativeCtx.beginPath();
      nativeCtx.roundRect(leftXs[i], h - leftPeakY - dotH, barW, dotH, radius);
      nativeCtx.fill();
    }
    if (rightPeakY > dotH && rightPeakY > barH + 1) {
      nativeCtx.beginPath();
      nativeCtx.roundRect(rightXs[i], h - rightPeakY - dotH, barW, dotH, radius);
      nativeCtx.fill();
    }
  }

  // --- Pass 3: Reflection ---
  const reflectGrad = nativeCtx.createLinearGradient(0, h, 0, h + h * 0.25);
  for (const [pos, color] of stops) reflectGrad.addColorStop(pos, color);

  nativeCtx.save();
  nativeCtx.globalAlpha = 0.12;
  nativeCtx.fillStyle = reflectGrad;

  for (let i = 0; i < numBars; i++) {
    const reflH = barHeights[i] * 0.24;
    if (reflH < 0.5) continue;
    nativeCtx.beginPath();
    nativeCtx.roundRect(leftXs[i], h, barW, reflH, [0, 0, radius, radius]);
    nativeCtx.fill();
    nativeCtx.beginPath();
    nativeCtx.roundRect(rightXs[i], h, barW, reflH, [0, 0, radius, radius]);
    nativeCtx.fill();
  }
  nativeCtx.restore();
}

function cleanupNative() {
  if (nativePort) {
    try { nativePort.postMessage({ command: 'stop' }); } catch {}
    try { nativePort.disconnect(); } catch {}
    nativePort = null;
  }
  if (nativeCanvas) {
    window.removeEventListener('resize', resizeNativeCanvas);
    nativeCanvas.remove();
    nativeCanvas = null;
    nativeCtx = null;
  }
  nativeBins.fill(0);
  smoothedBins.fill(0);
  interpPeaks.fill(0);
  peakHold.fill(0);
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
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = 0.7;
    freqData = new Uint8Array(analyser.frequencyBinCount);

    source = audioCtx.createMediaStreamSource(new MediaStream(audioTracks));
    source.connect(analyser);

    // audioMotion bar visualizer
    const container = document.getElementById('visualizer-container');
    container.classList.add('active');

    motionAnalyzer = new AudioMotionAnalyzer(container, {
      audioCtx, connectSpeakers: false,
      mode: 10, frequencyScale: 'log', lineWidth: 2, fillAlpha: 0.3,
      showPeaks: true, peakLine: true, peakHoldTime: 600, peakFadeTime: 1000,
      smoothing: 0.75, ledBars: false, roundBars: false, barSpace: 0.1,
      reflexRatio: 0, reflexAlpha: 0, mirror: -1,
      overlay: true, bgAlpha: 0, showBgColor: false,
      showScaleX: false, showScaleY: false, weightingFilter: 'A',
      linearAmplitude: true, linearBoost: 4,
      minDecibels: -70, maxDecibels: -20, minFreq: 20, maxFreq: 20000,
    });

    registerGradients();
    motionAnalyzer.gradient = getSetting('viz-color') || 'neon-city';
    motionAnalyzer.connectInput(source);
    currentVizStyle = '';
    applyVizStyle(getSetting('viz-style') || 'line');

    mode = 'display';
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

  styleCheckCounter++;
  if (styleCheckCounter % 30 === 0) {
    const newStyle = getSetting('viz-style') || 'line';
    if (newStyle !== currentVizStyle) applyVizStyle(newStyle);
    const newColor = getSetting('viz-color') || 'neon-city';
    if (newColor !== currentVizColor) { currentVizColor = newColor; motionAnalyzer.gradient = newColor; }
    const want3d = !!getSetting('viz-3d-beams');
    if (want3d && !beams3dActive) setup3DBeams();
    else if (!want3d && beams3dActive) teardown3DBeams();
  }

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
  const rising = beatEnergy > prevBeatEnergy * BEAT_THRESHOLD;
  const beatDelta = beatEnergy - prevBeatEnergy;
  const isBeat = beatCooldown <= 0 && rising && beatDelta > 0.012 && beatEnergy > BEAT_MIN_ENERGY;
  if (isBeat) beatDecay = 1;
  beatDecay *= BEAT_DECAY;
  beatCooldown = isBeat ? BEAT_COOLDOWN_FRAMES : Math.max(0, beatCooldown - 1);
  prevBeatEnergy = beatEnergy;

  modulateScene(smoothSubBass, smoothBass, smoothLowMid, smoothMid, smoothPresence, smoothHigh, beatDecay);
  update3DBeams();
}

function cleanupDisplayMedia() {
  if (animFrameId) cancelAnimationFrame(animFrameId);
  animFrameId = null;
  if (motionAnalyzer) { motionAnalyzer.destroy(); motionAnalyzer = null; }
  if (source) source.disconnect();
  if (audioCtx) audioCtx.close();
  if (stream) stream.getTracks().forEach(t => t.stop());
  audioCtx = analyser = source = stream = freqData = null;
  resetSmoothing();
}

function resetSmoothing() {
  smoothSubBass = smoothBass = smoothLowMid = smoothMid = smoothPresence = smoothHigh = 0;
  prevBeatEnergy = beatDecay = beatCooldown = 0;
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

// ─── audioMotion gradients & presets ────────────────────────────────────────────

function registerGradients() {
  const compress = .9; // full gradient reached at 60% bar height
  for (const [name, stops] of Object.entries(GRADIENT_STOPS)) {
    // Stretch positions so colors appear sooner; clamp to 1 and drop duplicates
    const mapped = [];
    for (const [pos, color] of stops) {
      const p = Math.min(pos / compress, 1);
      if (mapped.length === 0 || p > mapped[mapped.length - 1].pos) {
        mapped.push({ color, pos: p });
      }
    }
    motionAnalyzer.registerGradient(name, { colorStops: mapped });
  }
}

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
  motionAnalyzer.setOptions(VIZ_PRESETS[style] || VIZ_PRESETS['line']);
  currentVizStyle = style;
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
