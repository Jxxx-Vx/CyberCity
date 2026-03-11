// ai-visual.js — Voice-powered shader orb for the voice assistant
// Renders to its own canvas overlay, driven by VA state machine

import * as THREE from '../lib/three/three.module.min.js';
import { LineSegments2 } from '../lib/three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from '../lib/three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from '../lib/three/addons/lines/LineMaterial.js';

// ─── Config ─────────────────────────────────────────────────────────────────────

const ORB_SIZE = 275;
const VOICE_SENSITIVITY = 1.5;
const MAX_ROTATION_SPEED = 1.2;
const MAX_HOVER_INTENSITY = 0.8;
const BASE_ROTATION_SPEED = 0.3;

// Brightness
const BASE_BRIGHTNESS = 1.2;
const VOICE_BRIGHTNESS_BOOST = 0.4;

// Hue shift (degrees) — 0 = default cyan
const LISTENING_HUE = 10;    // slight teal-green, calm/receptive
const RESPONDING_HUE = -55;  // electric purple-magenta, active/speaking

// Voice-reactive size
const VOICE_SCALE_BOOST = 0.15;

// Idle breathing
const BREATHING_AMPLITUDE = 0.03;
const BREATHING_SPEED = 1.5;

// Holographic wireframe shell
const WIRE_RADIUS = 1.45;
const WIRE_DETAIL = 1;
const WIRE_ROT_Y = 0.2;
const WIRE_ROT_X = 0.07;
const WIRE_VOICE_ROT = 1;
const WIRE_BASE_ALPHA = .5;
const WIRE_VOICE_ALPHA = 0.3;


// ─── Shaders ────────────────────────────────────────────────────────────────────

const vertexShader = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const fragmentShader = `
  precision highp float;

  uniform float iTime;
  uniform vec3 iResolution;
  uniform float hue;
  uniform float hover;
  uniform float rot;
  uniform float hoverIntensity;
  uniform float brightness;
  varying vec2 vUv;

  vec3 rgb2yiq(vec3 c) {
    float y = dot(c, vec3(0.299, 0.587, 0.114));
    float i = dot(c, vec3(0.596, -0.274, -0.322));
    float q = dot(c, vec3(0.211, -0.523, 0.312));
    return vec3(y, i, q);
  }

  vec3 yiq2rgb(vec3 c) {
    float r = c.x + 0.956 * c.y + 0.621 * c.z;
    float g = c.x - 0.272 * c.y - 0.647 * c.z;
    float b = c.x - 1.106 * c.y + 1.703 * c.z;
    return vec3(r, g, b);
  }

  vec3 adjustHue(vec3 color, float hueDeg) {
    float hueRad = hueDeg * 3.14159265 / 180.0;
    vec3 yiq = rgb2yiq(color);
    float cosA = cos(hueRad);
    float sinA = sin(hueRad);
    float i = yiq.y * cosA - yiq.z * sinA;
    float q = yiq.y * sinA + yiq.z * cosA;
    yiq.y = i;
    yiq.z = q;
    return yiq2rgb(yiq);
  }

  vec3 hash33(vec3 p3) {
    p3 = fract(p3 * vec3(0.1031, 0.11369, 0.13787));
    p3 += dot(p3, p3.yxz + 19.19);
    return -1.0 + 2.0 * fract(vec3(
      p3.x + p3.y,
      p3.x + p3.z,
      p3.y + p3.z
    ) * p3.zyx);
  }

  float snoise3(vec3 p) {
    const float K1 = 0.333333333;
    const float K2 = 0.166666667;
    vec3 i = floor(p + (p.x + p.y + p.z) * K1);
    vec3 d0 = p - (i - (i.x + i.y + i.z) * K2);
    vec3 e = step(vec3(0.0), d0 - d0.yzx);
    vec3 i1 = e * (1.0 - e.zxy);
    vec3 i2 = 1.0 - e.zxy * (1.0 - e);
    vec3 d1 = d0 - (i1 - K2);
    vec3 d2 = d0 - (i2 - K1);
    vec3 d3 = d0 - 0.5;
    vec4 h = max(0.6 - vec4(
      dot(d0, d0),
      dot(d1, d1),
      dot(d2, d2),
      dot(d3, d3)
    ), 0.0);
    vec4 n = h * h * h * h * vec4(
      dot(d0, hash33(i)),
      dot(d1, hash33(i + i1)),
      dot(d2, hash33(i + i2)),
      dot(d3, hash33(i + 1.0))
    );
    return dot(vec4(31.316), n);
  }

  vec4 extractAlpha(vec3 colorIn) {
    float a = max(max(colorIn.r, colorIn.g), colorIn.b);
    return vec4(colorIn.rgb / (a + 1e-5), a);
  }

  const vec3 baseColor1 = vec3(0.0, 0.85, 0.95);
  const vec3 baseColor2 = vec3(0.0, 0.95, 1.0);
  const vec3 baseColor3 = vec3(0.0, 0.15, 0.35);
  const float innerRadius = 0.6;
  const float noiseScale = 0.65;

  float light1(float intensity, float attenuation, float dist) {
    return intensity / (1.0 + dist * attenuation);
  }

  float light2(float intensity, float attenuation, float dist) {
    return intensity / (1.0 + dist * dist * attenuation);
  }

  vec4 draw(vec2 uv) {
    vec3 color1 = adjustHue(baseColor1, hue);
    vec3 color2 = adjustHue(baseColor2, hue);
    vec3 color3 = adjustHue(baseColor3, hue);

    float ang = atan(uv.y, uv.x);
    float len = length(uv);
    float invLen = len > 0.0 ? 1.0 / len : 0.0;

    float n0 = snoise3(vec3(uv * noiseScale, iTime * 0.5)) * 0.5 + 0.5;
    float r0 = mix(mix(innerRadius, 1.0, 0.4), mix(innerRadius, 1.0, 0.6), n0);
    float d0 = distance(uv, (r0 * invLen) * uv);
    float v0 = light1(1.0, 10.0, d0);
    v0 *= smoothstep(r0 * 1.05, r0, len);
    float cl = cos(ang + iTime * 2.0) * 0.5 + 0.5;

    float a = iTime * -1.0;
    vec2 pos = vec2(cos(a), sin(a)) * r0;
    float d = distance(uv, pos);
    float v1 = light2(1.5, 5.0, d);
    v1 *= light1(1.0, 50.0, d0);

    float v2 = smoothstep(1.0, mix(innerRadius, 1.0, n0 * 0.5), len);
    float v3 = smoothstep(innerRadius, mix(innerRadius, 1.0, 0.5), len);

    vec3 col = mix(color1, color2, cl);
    col = mix(color3, col, v0);
    col = (col + v1) * v2 * v3;
    col = clamp(col, 0.0, 1.0);

    return extractAlpha(col);
  }

  vec4 mainImage(vec2 fragCoord) {
    vec2 center = iResolution.xy * 0.5;
    float size = min(iResolution.x, iResolution.y);
    vec2 uv = (fragCoord - center) / size * 2.0;

    float angle = rot;
    float s = sin(angle);
    float c = cos(angle);
    uv = vec2(c * uv.x - s * uv.y, s * uv.x + c * uv.y);

    uv.x += hover * hoverIntensity * 0.1 * sin(uv.y * 10.0 + iTime);
    uv.y += hover * hoverIntensity * 0.1 * sin(uv.x * 10.0 + iTime);

    return draw(uv);
  }

  vec4 sampleBloom(vec2 fragCoord, float offset) {
    vec4 sum = vec4(0.0);
    sum += mainImage(fragCoord + vec2(-offset, -offset)) * 0.0625;
    sum += mainImage(fragCoord + vec2( 0.0,   -offset)) * 0.125;
    sum += mainImage(fragCoord + vec2( offset, -offset)) * 0.0625;
    sum += mainImage(fragCoord + vec2(-offset,  0.0))    * 0.125;
    sum += mainImage(fragCoord + vec2( offset,  0.0))    * 0.125;
    sum += mainImage(fragCoord + vec2(-offset,  offset)) * 0.0625;
    sum += mainImage(fragCoord + vec2( 0.0,    offset))  * 0.125;
    sum += mainImage(fragCoord + vec2( offset,  offset)) * 0.0625;
    return sum;
  }

  void main() {
    vec2 fragCoord = vUv * iResolution.xy;
    vec4 col = mainImage(fragCoord);

    // Multi-pass bloom glow (subtle)
    vec4 bloom = sampleBloom(fragCoord, 4.0) * 0.25
               + sampleBloom(fragCoord, 8.0) * 0.12
               + sampleBloom(fragCoord, 16.0) * 0.06;

    col.rgb += bloom.rgb;
    col.a = max(col.a, bloom.a * 0.3);

    vec3 out_rgb = col.rgb * brightness;
    float out_a = clamp(col.a * brightness, 0.0, 1.0);
    gl_FragColor = vec4(out_rgb * out_a, out_a);
  }
`;

// ─── Module state ───────────────────────────────────────────────────────────────

let orbRenderer = null;
let rtCamera = null;
let rtScene = null;
let material = null;
let container = null;
let currentState = 'NONE';
let stateTime = 0;
let elapsedTime = 0;
let currentRot = 0;
let voiceLevel = 0;
let targetOpacity = 0;
let currentOpacity = 0;
let currentScale = 0.3;
let targetScale = 0;
let currentHue = 0;
let targetHue = 0;
let currentBright = BASE_BRIGHTNESS;
let smoothedVoice = 0;

// Holographic shell state
let geoScene = null;
let geoCamera = null;
let wireframe = null;
let wireframeMat = null;
let wireRotX = 0;
let wireRotY = 0;

// Audio analysis
let audioContext = null;
let analyser = null;
let micSource = null;
let dataArray = null;
let mediaStream = null;

// TTS audio analysis (for RESPONDING — reacts to actual VA speech)
let ttsAnalyser = null;
let ttsDataArray = null;

export function setTTSAnalyser(node) {
  ttsAnalyser = node;
  ttsDataArray = new Uint8Array(node.frequencyBinCount);
}

export function clearTTSAnalyser() {
  ttsAnalyser = null;
  ttsDataArray = null;
}

// Predicted TTS level (browser speechSynthesis — no real audio stream)
let ttsPredictionFn = null;

export function setTTSPrediction(fn) { ttsPredictionFn = fn; }
export function clearTTSPrediction() { ttsPredictionFn = null; }

function analyzeTTSAudio() {
  if (!ttsAnalyser || !ttsDataArray) return 0;
  ttsAnalyser.getByteFrequencyData(ttsDataArray);
  let sum = 0;
  for (let i = 0; i < ttsDataArray.length; i++) {
    const v = ttsDataArray[i] / 255;
    sum += v * v;
  }
  const rms = Math.sqrt(sum / ttsDataArray.length);
  return Math.min(rms * VOICE_SENSITIVITY * 3.0, 1);
}

// ─── Audio Analysis ─────────────────────────────────────────────────────────────

function analyzeAudio() {
  if (!analyser || !dataArray) return 0;
  analyser.getByteFrequencyData(dataArray);
  let sum = 0;
  for (let i = 0; i < dataArray.length; i++) {
    const v = dataArray[i] / 255;
    sum += v * v;
  }
  const rms = Math.sqrt(sum / dataArray.length);
  return Math.min(rms * VOICE_SENSITIVITY * 3.0, 1);
}

async function initMicrophone() {
  stopMicrophone();
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    mediaStream = stream;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    audioContext = new AudioCtx();
    if (audioContext.state === 'suspended') await audioContext.resume();
    analyser = audioContext.createAnalyser();
    micSource = audioContext.createMediaStreamSource(stream);
    analyser.fftSize = 512;
    analyser.smoothingTimeConstant = 0.3;
    analyser.minDecibels = -90;
    analyser.maxDecibels = -10;
    micSource.connect(analyser);
    dataArray = new Uint8Array(analyser.frequencyBinCount);
  } catch (err) {
    console.warn('[NeoTab VA] Microphone for orb visualization not available:', err);
  }
}

function stopMicrophone() {
  if (mediaStream) { mediaStream.getTracks().forEach(t => t.stop()); mediaStream = null; }
  if (micSource) { micSource.disconnect(); micSource = null; }
  if (analyser) { analyser.disconnect(); analyser = null; }
  if (audioContext && audioContext.state !== 'closed') { audioContext.close(); audioContext = null; }
  dataArray = null;
}

// ─── Init ───────────────────────────────────────────────────────────────────────
// Accepts (scene, camera) for backward compat with main.js but doesn't use them —
// the orb renders to its own overlay canvas instead of the 3D scene.

function spawnRings(count = 3, interval = 120) {
  if (!container) return;
  for (let i = 0; i < count; i++) {
    setTimeout(() => {
      const ring = document.createElement('div');
      ring.className = 'va-ring-burst';
      container.appendChild(ring);
      ring.addEventListener('animationend', () => ring.remove());
    }, i * interval);
  }
}

export function initAssistantVisual(scene, camera) {
  container = document.createElement('div');
  container.id = 'va-orb';
  document.body.appendChild(container);

  const dpr = window.devicePixelRatio || 1;
  const pxW = ORB_SIZE * dpr;
  const pxH = ORB_SIZE * dpr;

  orbRenderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, premultipliedAlpha: false });
  orbRenderer.setSize(pxW, pxH, false);
  orbRenderer.domElement.style.width = ORB_SIZE + 'px';
  orbRenderer.domElement.style.height = ORB_SIZE + 'px';
  orbRenderer.setClearColor(0x000000, 0);
  container.appendChild(orbRenderer.domElement);

  rtCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  rtScene = new THREE.Scene();

  material = new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: {
      iTime: { value: 0 },
      iResolution: { value: new THREE.Vector3(pxW, pxH, 1) },
      hue: { value: 0 },
      hover: { value: 0 },
      rot: { value: 0 },
      hoverIntensity: { value: 0 },
      brightness: { value: 2.0 },
    },
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });

  const geo = new THREE.PlaneGeometry(2, 2);
  rtScene.add(new THREE.Mesh(geo, material));

  // ── 3D geometry scene (holographic shell + fragments) ──
  geoCamera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
  geoCamera.position.z = 5;
  geoScene = new THREE.Scene();

  // Wireframe icosahedron shell (fat lines via Line2)
  const icoGeo = new THREE.IcosahedronGeometry(WIRE_RADIUS, WIRE_DETAIL);
  const edgesGeo = new THREE.EdgesGeometry(icoGeo);
  const edgePos = edgesGeo.attributes.position.array;
  const lineGeo = new LineSegmentsGeometry();
  lineGeo.setPositions(edgePos);

  wireframeMat = new LineMaterial({
    color: 0x00f0ff,
    linewidth: 4,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    depthTest: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.SrcAlphaFactor,
    blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneFactor,
    resolution: new THREE.Vector2(pxW, pxH),
  });
  wireframe = new LineSegments2(lineGeo, wireframeMat);
  geoScene.add(wireframe);

  orbRenderer.autoClear = false;
}

// ─── State Machine ──────────────────────────────────────────────────────────────

export function setVisualState(state) {
  if (state === currentState) return;

  if (state === 'SPAWN') {
    container.classList.add('visible');
    targetOpacity = 1;
    currentScale = 0.1;
    targetScale = 1.12;  // overshoot, then settle in LISTENING
    targetHue = LISTENING_HUE;
    initMicrophone();
    spawnRings(4, 180);
  }

  if (state === 'LISTENING') {
    targetHue = LISTENING_HUE;
    targetScale = 1;  // settle from overshoot
  }

  if (state === 'RESPONDING') {
    targetHue = RESPONDING_HUE;
  }

  if (state === 'DESPAWN') {
    targetOpacity = 0;
    targetScale = 0.05;
    stopMicrophone();
    spawnRings(3, 220);
  }

  currentState = state;
  stateTime = 0;
}

// ─── Per-Frame Update ───────────────────────────────────────────────────────────

export function updateAssistant(delta) {
  if (currentState === 'NONE' || !material || visualPaused) return;

  stateTime += delta;
  elapsedTime += delta;

  const u = material.uniforms;
  const lerp = (a, b, t) => a + (b - a) * Math.min(t, 1);
  u.iTime.value = elapsedTime;

  // ── Smooth opacity ──
  currentOpacity = lerp(currentOpacity, targetOpacity, delta * 1.5);
  container.style.opacity = currentOpacity.toFixed(3);

  // ── Smooth scale (spawn/despawn) ──
  currentScale = lerp(currentScale, targetScale, delta * 1.8);

  // ── Smooth hue ──
  currentHue = lerp(currentHue, targetHue, delta * 4);
  u.hue.value = currentHue;

  // Despawn → NONE when fully faded
  if (currentState === 'DESPAWN' && currentOpacity < 0.01) {
    container.classList.remove('visible');
    currentState = 'NONE';
    currentRot = 0;
    currentOpacity = 0;
    currentScale = 0.1;
    smoothedVoice = 0;
    wireRotX = 0;
    wireRotY = 0;
    u.hover.value = 0;
    u.hoverIntensity.value = 0;
    return;
  }

  // ── State-specific behavior ──
  let voiceScale = 0;
  let breathScale = 0;

  switch (currentState) {
    case 'SPAWN':
      u.hover.value = 0;
      u.hoverIntensity.value = 0;
      break;

    case 'LISTENING': {
      voiceLevel = analyzeAudio();
      smoothedVoice = lerp(smoothedVoice, voiceLevel, delta * 10);
      const rotSpeed = BASE_ROTATION_SPEED + smoothedVoice * MAX_ROTATION_SPEED * 2;
      if (smoothedVoice > 0.05) currentRot += delta * rotSpeed;
      u.hover.value = Math.min(smoothedVoice * 2, 1);
      u.hoverIntensity.value = Math.min(smoothedVoice * MAX_HOVER_INTENSITY * 0.8, MAX_HOVER_INTENSITY);

      // Voice-reactive size
      voiceScale = smoothedVoice * VOICE_SCALE_BOOST;

      // Idle breathing when quiet
      if (smoothedVoice < 0.08) {
        breathScale = BREATHING_AMPLITUDE * Math.sin(elapsedTime * BREATHING_SPEED);
      }
      break;
    }

    case 'RESPONDING': {
      // ElevenLabs: real audio analyser | Browser TTS: predicted from text | else: mic
      if (ttsAnalyser) {
        voiceLevel = analyzeTTSAudio();
      } else if (ttsPredictionFn) {
        voiceLevel = ttsPredictionFn();
      } else {
        voiceLevel = analyzeAudio();
      }
      smoothedVoice = lerp(smoothedVoice, voiceLevel, delta * 10);
      const respRotSpeed = BASE_ROTATION_SPEED + smoothedVoice * MAX_ROTATION_SPEED * 1.2;
      if (smoothedVoice > 0.05) currentRot += delta * respRotSpeed;
      u.hover.value = Math.min(smoothedVoice * 1.2, 1);
      u.hoverIntensity.value = Math.min(smoothedVoice * MAX_HOVER_INTENSITY * 0.5, MAX_HOVER_INTENSITY);

      voiceScale = smoothedVoice * VOICE_SCALE_BOOST * 0.6;
      break;
    }

    case 'DESPAWN':
      u.hover.value *= 0.95;
      u.hoverIntensity.value *= 0.95;
      smoothedVoice *= 0.95;
      break;
  }

  // ── Voice-reactive brightness (listening only) ──
  const brightTarget = currentState === 'LISTENING' ? BASE_BRIGHTNESS + smoothedVoice * VOICE_BRIGHTNESS_BOOST : BASE_BRIGHTNESS;
  currentBright = lerp(currentBright, brightTarget, delta * 8);
  u.brightness.value = currentBright;

  // ── Final scale = base + voice + breathing ──
  const finalScale = currentScale + voiceScale + breathScale;
  container.style.transform = `translate(-50%, -50%) scale(${finalScale.toFixed(4)})`;

  u.rot.value = currentRot;

  // ── Holographic shell animation ──
  const voiceBoost = (currentState === 'LISTENING' || currentState === 'RESPONDING') ? smoothedVoice : 0;

  // Wireframe rotation (multi-axis for holographic feel)
  wireRotY += delta * (WIRE_ROT_Y + voiceBoost * WIRE_VOICE_ROT);
  wireRotX += delta * WIRE_ROT_X;
  wireframe.rotation.set(wireRotX, wireRotY, 0);

  // Wireframe breathing + voice pulse
  const wireBreath = 1 + Math.sin(elapsedTime * 1.2) * 0.02 + voiceBoost * 0.05;
  wireframe.scale.setScalar(wireBreath);

  // Wireframe opacity (tied to container fade)
  wireframeMat.opacity = currentOpacity * (WIRE_BASE_ALPHA + voiceBoost * WIRE_VOICE_ALPHA);

  // Shift wireframe + fragment colors to match shader hue
  // Map YIQ rotation (currentHue) to approximate HSL offset
  // Cyan base = 186°; YIQ -55° ≈ HSL +90° (purple), YIQ +10° ≈ HSL -16° (teal)
  const BASE_H = 186 / 360;
  const hslOff = -currentHue * (90 / 55) / 360;
  const shellH = ((BASE_H + hslOff) % 1 + 1) % 1;
  wireframeMat.color.setHSL(shellH, 1.0, 0.75);

  // ── Two-pass render ──
  const gl = orbRenderer.getContext();
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  orbRenderer.render(rtScene, rtCamera);
  orbRenderer.render(geoScene, geoCamera);
}

// ─── Pause / Resume ─────────────────────────────────────────────────────────

let visualPaused = false;

export function pauseVisual() {
  visualPaused = true;
  if (container) container.style.display = 'none';
}

export function resumeVisual() {
  visualPaused = false;
  if (container && currentState !== 'NONE') container.style.display = '';
}
