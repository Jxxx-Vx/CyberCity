# NeoTab — Cyberpunk New Tab Extension Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Build a Chrome Manifest V3 extension that replaces the New Tab page with an immersive, cinematic cyberpunk experience featuring a layered cityscape, rain, holographic UI, and reactive effects.

**Architecture:** Single HTML page (`newtab.html`) with layered canvas + DOM elements. GSAP orchestrates all animations. Canvas API renders the city, rain, data streams, and reflections. CSS handles grain, scanlines, bloom/glow, and HUD styling. A boot sequence plays on load, then transitions to the interactive scene with idle mode detection.

**Tech Stack:** HTML/CSS/JS (vanilla modules), Canvas API, GSAP 3.x (loaded locally), Chrome Manifest V3

**Design doc:** `docs/plans/2026-02-23-cyberpunk-newtab-design.md`

---

## Task 1: Project Scaffolding & Chrome Extension Setup

**Files:**
- Create: `manifest.json`
- Create: `newtab.html`
- Create: `css/styles.css`
- Create: `js/main.js`

**Step 1: Create `manifest.json`**

```json
{
  "manifest_version": 3,
  "name": "NeoTab — Cyberpunk New Tab",
  "version": "1.0.0",
  "description": "An immersive cyberpunk new tab experience",
  "chrome_url_overrides": {
    "newtab": "newtab.html"
  },
  "icons": {
    "16": "assets/icon-16.png",
    "48": "assets/icon-48.png",
    "128": "assets/icon-128.png"
  }
}
```

**Step 2: Create `newtab.html`**

The HTML sets up all canvas and DOM layers in the correct stacking order. Every visual layer gets its own element.

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>NeoTab</title>
  <link rel="stylesheet" href="css/styles.css">
  <link rel="stylesheet" href="css/boot.css">
  <link rel="stylesheet" href="css/hud.css">
  <link rel="stylesheet" href="css/search.css">
  <link rel="stylesheet" href="css/cursor.css">
  <link rel="stylesheet" href="css/effects.css">
</head>
<body>
  <!-- Boot Sequence Overlay -->
  <div id="boot-screen" class="layer">
    <div id="boot-terminal"></div>
  </div>

  <!-- Layer 1: Night Sky (CSS gradient background on body) -->

  <!-- Layer 2-5: Canvas layers -->
  <canvas id="city-canvas" class="layer"></canvas>
  <canvas id="rain-canvas" class="layer"></canvas>
  <canvas id="datastream-canvas" class="layer"></canvas>

  <!-- Layer 6: Grain Overlay -->
  <div id="grain-overlay" class="layer"></div>

  <!-- Layer 7: Scanlines -->
  <div id="scanline-overlay" class="layer"></div>

  <!-- Layer 8: HUD / UI -->
  <div id="hud-layer" class="layer">
    <!-- System Status HUD -->
    <div id="system-hud" class="hud-panel">
      <div class="hud-border">
        <div class="corner tl"></div>
        <div class="corner tr"></div>
        <div class="corner bl"></div>
        <div class="corner br"></div>
      </div>
      <div class="hud-header">SYSTEM STATUS</div>
      <div id="hud-time" class="hud-value"></div>
      <div id="hud-date" class="hud-value"></div>
      <div class="hud-metrics">
        <div class="metric">
          <span class="metric-label">CPU</span>
          <div class="metric-bar"><div class="metric-fill" id="cpu-bar"></div></div>
        </div>
        <div class="metric">
          <span class="metric-label">MEM</span>
          <div class="metric-bar"><div class="metric-fill" id="mem-bar"></div></div>
        </div>
        <div class="metric">
          <span class="metric-label">NET</span>
          <div class="metric-bar"><div class="metric-fill" id="net-bar"></div></div>
        </div>
      </div>
    </div>

    <!-- Holographic Search Console -->
    <div id="search-console" class="hud-panel">
      <div class="hud-border">
        <div class="corner tl"></div>
        <div class="corner tr"></div>
        <div class="corner bl"></div>
        <div class="corner br"></div>
      </div>
      <div class="search-prompt">
        <span class="prompt-symbol">&gt;</span>
        <input type="text" id="search-input" autocomplete="off" spellcheck="false" placeholder="">
        <span class="cursor-blink" id="search-caret">_</span>
      </div>
    </div>
  </div>

  <!-- Layer 9: Custom Cursor -->
  <div id="custom-cursor" class="layer">
    <div class="cursor-crosshair"></div>
    <div class="cursor-trail"></div>
  </div>

  <!-- GSAP loaded locally (bundled with extension) -->
  <script src="lib/gsap.min.js"></script>
  <script type="module" src="js/main.js"></script>
</body>
</html>
```

**Step 3: Create `css/styles.css`** — base layout and CSS custom properties

```css
/* === Color palette (cyberpunk) === */
:root {
  /* Base colors */
  --bg-dark: #0a0a1a;
  --bg-mid: #1a0a2e;
  --neon-cyan: #00f0ff;
  --neon-magenta: #ff00aa;
  --neon-pink: #ff2d7b;
  --neon-blue: #0066ff;
  --neon-purple: #9b30ff;
  --neon-green: #39ff14;
  --neon-yellow: #ffe600;
  --text-primary: #e0e0ff;
  --text-dim: #6a6a8a;
  --panel-bg: rgba(10, 10, 30, 0.75);
  --panel-border: rgba(0, 240, 255, 0.3);

  /* Time-of-day overrides (set by JS) */
  --sky-top: #0a0a1a;
  --sky-bottom: #1a0a2e;
  --accent-hue: 180; /* cyan=180, magenta shift for dawn/dusk */

  /* Sizing */
  --hud-font-size: 14px;
  --hud-padding: 16px;
}

/* === Reset === */
*, *::before, *::after {
  margin: 0;
  padding: 0;
  box-sizing: border-box;
}

html, body {
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: linear-gradient(180deg, var(--sky-top) 0%, var(--sky-bottom) 100%);
  font-family: 'Share Tech Mono', 'Courier New', monospace;
  color: var(--text-primary);
  cursor: none; /* Hide default cursor */
}

/* === Layer system === */
.layer {
  position: fixed;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}

/* Re-enable pointer events on interactive layers */
#hud-layer {
  pointer-events: none;
}

#hud-layer .hud-panel,
#hud-layer input {
  pointer-events: auto;
}

/* Canvas layers */
#city-canvas { z-index: 1; }
#rain-canvas { z-index: 2; }
#datastream-canvas { z-index: 3; }
#grain-overlay { z-index: 4; }
#scanline-overlay { z-index: 5; }
#hud-layer { z-index: 6; }
#custom-cursor { z-index: 100; }
#boot-screen { z-index: 200; }

/* === Font loading === */
@font-face {
  font-family: 'Share Tech Mono';
  src: url('../assets/fonts/ShareTechMono-Regular.ttf') format('truetype');
  font-weight: 400;
  font-style: normal;
  font-display: swap;
}
```

**Step 4: Create `js/main.js`** — entry point stub

```js
// main.js — NeoTab entry point
// Orchestrates boot sequence → scene init → idle loop

import { initBoot, playBootSequence } from './boot.js';
import { initCity } from './city.js';
import { initRain } from './rain.js';
import { initDataStreams } from './datastreams.js';
import { initHUD } from './hud.js';
import { initSearch } from './search.js';
import { initCursor } from './cursor.js';
import { initEffects } from './effects.js';
import { initIdle } from './idle.js';

async function init() {
  // Phase 1: Boot sequence
  await playBootSequence();

  // Phase 2: Initialize all scene layers
  initCity();
  initRain();
  initDataStreams();
  initEffects();

  // Phase 3: Initialize UI (staggered fade-in handled internally)
  initHUD();
  initSearch();
  initCursor();

  // Phase 4: Start idle detection
  initIdle();
}

// Wait for DOM + GSAP to be ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
```

**Step 5: Download GSAP and font**

Create `lib/` directory and download GSAP minified. Download Share Tech Mono font from Google Fonts.

Run:
```bash
mkdir -p lib assets/fonts assets/textures
# Download GSAP 3.x minified
curl -L "https://cdnjs.cloudflare.com/ajax/libs/gsap/3.12.5/gsap.min.js" -o lib/gsap.min.js
# Download Share Tech Mono font
curl -L "https://fonts.google.com/download?family=Share+Tech+Mono" -o /tmp/sharetechmono.zip && unzip -o /tmp/sharetechmono.zip -d assets/fonts/
```

**Step 6: Create placeholder icon**

Generate simple 128x128 neon-styled icon (can be a colored square for now).

Run:
```bash
# Create placeholder icons (solid cyan squares) using canvas in Node or just create empty files
touch assets/icon-16.png assets/icon-48.png assets/icon-128.png
```

**Step 7: Verify extension loads in Chrome**

Run:
1. Open Chrome → `chrome://extensions`
2. Enable Developer Mode
3. Click "Load unpacked" → select the `portfolio/` directory
4. Open a new tab — should see a dark page with no errors in console

**Step 8: Commit**

```bash
git init
git add manifest.json newtab.html css/styles.css js/main.js lib/ assets/
git commit -m "feat: scaffold NeoTab chrome extension with manifest, HTML structure, base CSS, and GSAP"
```

---

## Task 2: Night Sky + Volumetric Fog Background

**Files:**
- Modify: `css/styles.css` (already has gradient, may need fog elements)
- Create: `css/effects.css`

**Step 1: Add volumetric fog to `css/effects.css`**

The fog is created with large, blurred, semi-transparent radial gradients that drift slowly using CSS animations.

```css
/* === Grain overlay === */
#grain-overlay {
  background-image: url('../assets/textures/noise.png');
  background-repeat: repeat;
  background-size: 200px 200px;
  opacity: 0.04;
  animation: grainShift 0.5s steps(4) infinite;
}

@keyframes grainShift {
  0% { transform: translate(0, 0); }
  25% { transform: translate(-2px, 2px); }
  50% { transform: translate(2px, -2px); }
  75% { transform: translate(-2px, -2px); }
  100% { transform: translate(2px, 2px); }
}

/* === Scanlines === */
#scanline-overlay {
  background: repeating-linear-gradient(
    0deg,
    transparent,
    transparent 2px,
    rgba(0, 0, 0, 0.05) 2px,
    rgba(0, 0, 0, 0.05) 4px
  );
  opacity: 1;
}

/* === Volumetric Fog === */
body::before,
body::after {
  content: '';
  position: fixed;
  border-radius: 50%;
  filter: blur(120px);
  opacity: 0.15;
  pointer-events: none;
  z-index: 0;
}

body::before {
  width: 60vw;
  height: 40vh;
  background: radial-gradient(ellipse, rgba(26, 10, 46, 0.8), transparent 70%);
  top: 10%;
  left: -10%;
  animation: fogDrift1 20s ease-in-out infinite alternate;
}

body::after {
  width: 50vw;
  height: 35vh;
  background: radial-gradient(ellipse, rgba(0, 30, 60, 0.6), transparent 70%);
  bottom: 20%;
  right: -10%;
  animation: fogDrift2 25s ease-in-out infinite alternate;
}

@keyframes fogDrift1 {
  0% { transform: translate(0, 0) scale(1); }
  100% { transform: translate(10vw, 5vh) scale(1.2); }
}

@keyframes fogDrift2 {
  0% { transform: translate(0, 0) scale(1.1); }
  100% { transform: translate(-8vw, -4vh) scale(0.9); }
}

/* === Bloom / Glow utility === */
.neon-glow {
  text-shadow:
    0 0 7px currentColor,
    0 0 10px currentColor,
    0 0 21px currentColor,
    0 0 42px var(--neon-cyan),
    0 0 82px var(--neon-cyan);
}

/* === RGB Split (chromatic aberration on hover) === */
.rgb-split:hover {
  animation: rgbSplit 0.15s ease-out;
}

@keyframes rgbSplit {
  0% {
    text-shadow: -2px 0 #ff0000, 2px 0 #00ffff;
    filter: blur(0.5px);
  }
  50% {
    text-shadow: 2px 0 #ff0000, -2px 0 #00ffff;
    filter: blur(0px);
  }
  100% {
    text-shadow: none;
    filter: blur(0px);
  }
}
```

**Step 2: Generate noise texture for grain**

Create a small noise PNG (200x200). Can be generated with a canvas script or use a tiny base64 inline.

Create `js/utils.js`:

```js
// utils.js — shared helpers

/**
 * Generate a noise texture as a data URL
 * @param {number} width
 * @param {number} height
 * @param {number} opacity - 0 to 255
 * @returns {string} data URL
 */
export function generateNoiseTexture(width = 200, height = 200, opacity = 30) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  const imageData = ctx.createImageData(width, height);
  for (let i = 0; i < imageData.data.length; i += 4) {
    const value = Math.random() * 255;
    imageData.data[i] = value;
    imageData.data[i + 1] = value;
    imageData.data[i + 2] = value;
    imageData.data[i + 3] = Math.random() * opacity;
  }
  ctx.putImageData(imageData, 0, 0);
  return canvas.toDataURL();
}

/**
 * Get time-of-day factor (0 = midnight, 0.5 = noon, 1 = midnight again)
 * Used for color palette shifting
 */
export function getTimeOfDayFactor() {
  const now = new Date();
  const hours = now.getHours() + now.getMinutes() / 60;
  // 0-24 mapped to 0-1 cycle
  return hours / 24;
}

/**
 * Lerp between two values
 */
export function lerp(a, b, t) {
  return a + (b - a) * t;
}

/**
 * Map a value from one range to another
 */
export function mapRange(value, inMin, inMax, outMin, outMax) {
  return outMin + ((value - inMin) / (inMax - inMin)) * (outMax - outMin);
}

/**
 * Random float between min and max
 */
export function randomRange(min, max) {
  return Math.random() * (max - min) + min;
}
```

**Step 3: Create `js/effects.js`**

```js
// effects.js — grain animation, time-of-day color shifts

import { generateNoiseTexture, getTimeOfDayFactor, lerp } from './utils.js';

let grainInterval = null;

export function initEffects() {
  initGrain();
  initTimeOfDay();
}

function initGrain() {
  const grainEl = document.getElementById('grain-overlay');
  // Set generated noise as background
  grainEl.style.backgroundImage = `url(${generateNoiseTexture()})`;
  // Regenerate periodically for organic feel
  grainInterval = setInterval(() => {
    grainEl.style.backgroundImage = `url(${generateNoiseTexture()})`;
  }, 500);
}

function initTimeOfDay() {
  updateTimeOfDayColors();
  // Update every minute
  setInterval(updateTimeOfDayColors, 60000);
}

function updateTimeOfDayColors() {
  const t = getTimeOfDayFactor();
  const root = document.documentElement;

  // Night (0-5, 20-24): deep blues/purples
  // Dawn (5-8): warm magentas
  // Day (8-17): slightly lighter
  // Dusk (17-20): warm magentas
  let skyTop, skyBottom, accentHue;

  if (t < 5/24 || t > 20/24) {
    // Deep night
    skyTop = '#0a0a1a';
    skyBottom = '#1a0a2e';
    accentHue = 180; // cyan
  } else if (t < 8/24) {
    // Dawn
    const dawnT = (t - 5/24) / (3/24);
    skyTop = '#0a0a1a';
    skyBottom = lerpColor('#1a0a2e', '#2e0a1a', dawnT);
    accentHue = lerp(180, 320, dawnT); // cyan → magenta
  } else if (t < 17/24) {
    // Day — slightly lighter
    skyTop = '#0f0f25';
    skyBottom = '#1f0f35';
    accentHue = 200; // blue-ish
  } else {
    // Dusk
    const duskT = (t - 17/24) / (3/24);
    skyTop = '#0a0a1a';
    skyBottom = lerpColor('#2e0a1a', '#1a0a2e', duskT);
    accentHue = lerp(320, 180, duskT); // magenta → cyan
  }

  root.style.setProperty('--sky-top', skyTop);
  root.style.setProperty('--sky-bottom', skyBottom);
  root.style.setProperty('--accent-hue', accentHue);
}

function lerpColor(hex1, hex2, t) {
  const r1 = parseInt(hex1.slice(1,3), 16), g1 = parseInt(hex1.slice(3,5), 16), b1 = parseInt(hex1.slice(5,7), 16);
  const r2 = parseInt(hex2.slice(1,3), 16), g2 = parseInt(hex2.slice(3,5), 16), b2 = parseInt(hex2.slice(5,7), 16);
  const r = Math.round(lerp(r1, r2, t)), g = Math.round(lerp(g1, g2, t)), b = Math.round(lerp(b1, b2, t));
  return `#${r.toString(16).padStart(2,'0')}${g.toString(16).padStart(2,'0')}${b.toString(16).padStart(2,'0')}`;
}

export function setEffectsIntensity(intensity) {
  // intensity: 0 (idle/dim) to 1 (full)
  const grain = document.getElementById('grain-overlay');
  grain.style.opacity = lerp(0.02, 0.04, intensity);
}
```

**Step 4: Verify — load extension, see dark gradient + drifting fog + grain + scanlines**

**Step 5: Commit**

```bash
git add css/effects.css js/effects.js js/utils.js
git commit -m "feat: add night sky, volumetric fog, grain overlay, scanlines, and time-of-day color shifts"
```

---

## Task 3: City Skyline Canvas Rendering

**Files:**
- Create: `js/city.js`

**Step 1: Implement cityscape renderer**

The city is drawn on a single canvas with multiple depth layers. Buildings are procedurally generated rectangles with glowing windows. Closer buildings are darker and taller, further buildings are dimmer and shorter (aerial perspective).

```js
// city.js — Cyberpunk cityscape rendering with parallax + reflections

import { randomRange, lerp } from './utils.js';

let canvas, ctx;
let buildings = [];
let billboards = [];
let mouseX = 0.5; // normalized 0-1
let mouseY = 0.5;
let animationId;

const LAYERS = [
  { count: 8, minH: 0.15, maxH: 0.35, yBase: 0.65, color: '#06061a', windowColor: '#1a1a3a', parallaxFactor: 0.01, opacity: 0.6 },
  { count: 10, minH: 0.2, maxH: 0.45, yBase: 0.6, color: '#0a0a25', windowColor: '#2a1a4a', parallaxFactor: 0.02, opacity: 0.7 },
  { count: 12, minH: 0.25, maxH: 0.55, yBase: 0.55, color: '#0f0f30', windowColor: '#00f0ff', parallaxFactor: 0.035, opacity: 0.85 },
  { count: 8, minH: 0.35, maxH: 0.65, yBase: 0.5, color: '#14143a', windowColor: '#ff00aa', parallaxFactor: 0.05, opacity: 1 },
];

export function initCity() {
  canvas = document.getElementById('city-canvas');
  ctx = canvas.getContext('2d');
  resizeCanvas();
  generateBuildings();
  generateBillboards();

  window.addEventListener('resize', () => {
    resizeCanvas();
    generateBuildings();
    generateBillboards();
  });

  document.addEventListener('mousemove', (e) => {
    mouseX = e.clientX / window.innerWidth;
    mouseY = e.clientY / window.innerHeight;
  });

  animate();
}

function resizeCanvas() {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
}

function generateBuildings() {
  buildings = [];
  const W = canvas.width;
  const H = canvas.height;

  for (const layer of LAYERS) {
    const layerBuildings = [];
    let x = -W * 0.1;
    for (let i = 0; i < layer.count; i++) {
      const width = randomRange(W * 0.04, W * 0.12);
      const height = randomRange(H * layer.minH, H * layer.maxH);
      const y = H * layer.yBase;
      const gap = randomRange(W * 0.005, W * 0.03);

      // Generate windows
      const windows = [];
      const winCols = Math.floor(width / 15);
      const winRows = Math.floor(height / 20);
      for (let r = 0; r < winRows; r++) {
        for (let c = 0; c < winCols; c++) {
          if (Math.random() > 0.4) { // 60% of windows are lit
            windows.push({
              x: (c + 0.5) * (width / winCols) - 3,
              y: (r + 0.5) * (height / winRows) - 4,
              w: 6,
              h: 8,
              flicker: Math.random(),
              flickerSpeed: randomRange(0.5, 3),
              on: true,
            });
          }
        }
      }

      layerBuildings.push({ x, y: y - height, width, height, windows });
      x += width + gap;
    }
    buildings.push({ ...layer, buildings: layerBuildings });
  }
}

function generateBillboards() {
  billboards = [];
  // Add a few holographic billboards on foreground buildings
  const fgLayer = buildings[buildings.length - 1];
  if (!fgLayer) return;
  for (let i = 0; i < 2; i++) {
    const b = fgLayer.buildings[Math.floor(Math.random() * fgLayer.buildings.length)];
    if (!b) continue;
    billboards.push({
      x: b.x + b.width * 0.1,
      y: b.y + b.height * 0.1,
      w: b.width * 0.8,
      h: b.height * 0.2,
      hue: Math.random() > 0.5 ? 180 : 320,
      phase: Math.random() * Math.PI * 2,
      parentLayer: buildings.length - 1,
    });
  }
}

function animate() {
  const time = performance.now() / 1000;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // Draw each building layer with parallax offset
  buildings.forEach((layer, layerIdx) => {
    const offsetX = (mouseX - 0.5) * layer.parallaxFactor * canvas.width;
    const offsetY = (mouseY - 0.5) * layer.parallaxFactor * canvas.height * 0.3;

    ctx.save();
    ctx.globalAlpha = layer.opacity;

    // Draw buildings
    layer.buildings.forEach((b) => {
      const bx = b.x + offsetX;
      const by = b.y + offsetY;

      // Building body
      ctx.fillStyle = layer.color;
      ctx.fillRect(bx, by, b.width, b.height);

      // Roof accent line
      ctx.strokeStyle = layer.windowColor;
      ctx.lineWidth = 1;
      ctx.globalAlpha = layer.opacity * 0.5;
      ctx.strokeRect(bx, by, b.width, 2);
      ctx.globalAlpha = layer.opacity;

      // Windows
      b.windows.forEach((w) => {
        // Flicker some windows
        const flicker = Math.sin(time * w.flickerSpeed + w.flicker * 100);
        if (flicker < -0.8) return; // window off momentarily

        ctx.fillStyle = layer.windowColor;
        ctx.globalAlpha = layer.opacity * lerp(0.3, 0.9, (flicker + 1) / 2);
        ctx.fillRect(bx + w.x, by + w.y, w.w, w.h);
      });
      ctx.globalAlpha = layer.opacity;
    });

    ctx.restore();
  });

  // Draw billboards
  billboards.forEach((bb) => {
    const layer = buildings[bb.parentLayer];
    const offsetX = (mouseX - 0.5) * layer.parallaxFactor * canvas.width;
    const offsetY = (mouseY - 0.5) * layer.parallaxFactor * canvas.height * 0.3;
    const bx = bb.x + offsetX;
    const by = bb.y + offsetY;

    // Holographic glow
    const pulse = Math.sin(time * 2 + bb.phase) * 0.3 + 0.7;
    ctx.save();
    ctx.globalAlpha = pulse * 0.6;
    ctx.fillStyle = `hsla(${bb.hue}, 100%, 60%, 0.3)`;
    ctx.shadowColor = `hsla(${bb.hue}, 100%, 60%, 0.8)`;
    ctx.shadowBlur = 20;
    ctx.fillRect(bx, by, bb.w, bb.h);

    // Scanline effect on billboard
    for (let sy = 0; sy < bb.h; sy += 3) {
      ctx.fillStyle = `rgba(0,0,0,0.15)`;
      ctx.fillRect(bx, by + sy, bb.w, 1);
    }
    ctx.restore();
  });

  // Draw wet pavement reflections (below city horizon)
  drawReflections(time);

  animationId = requestAnimationFrame(animate);
}

function drawReflections(time) {
  const horizonY = canvas.height * 0.6;
  const reflectionH = canvas.height - horizonY;

  ctx.save();
  ctx.globalAlpha = 0.15;

  // Mirror the bottom portion of canvas
  // Simple approach: draw colored rectangles matching window positions, flipped
  buildings.forEach((layer) => {
    const offsetX = (mouseX - 0.5) * layer.parallaxFactor * canvas.width;
    layer.buildings.forEach((b) => {
      const bx = b.x + offsetX;
      b.windows.forEach((w) => {
        const wy = b.y + w.y;
        // Only reflect windows near horizon
        if (wy > horizonY - b.height * 0.5) {
          const reflectY = horizonY + (horizonY - wy) * 0.3;
          if (reflectY < canvas.height) {
            ctx.fillStyle = layer.windowColor;
            ctx.globalAlpha = 0.08 + Math.sin(time + w.flicker) * 0.03;
            ctx.fillRect(bx + w.x - 1, reflectY, w.w + 2, 4);
          }
        }
      });
    });
  });

  // Wet pavement gradient overlay
  const grad = ctx.createLinearGradient(0, horizonY, 0, canvas.height);
  grad.addColorStop(0, 'rgba(10, 10, 26, 0.3)');
  grad.addColorStop(1, 'rgba(10, 10, 26, 0.95)');
  ctx.globalAlpha = 1;
  ctx.fillStyle = grad;
  ctx.fillRect(0, horizonY, canvas.width, reflectionH);

  ctx.restore();
}

// Called by idle.js to adjust intensity
export function setCityIntensity(intensity) {
  // Could dim window brightness etc.
}

export function triggerLightning() {
  // Called by rain.js — flash the entire city brighter briefly
  const flash = document.createElement('div');
  flash.style.cssText = `
    position: fixed; top: 0; left: 0; width: 100%; height: 100%;
    background: rgba(200, 200, 255, 0.08); z-index: 1; pointer-events: none;
  `;
  document.body.appendChild(flash);
  if (typeof gsap !== 'undefined') {
    gsap.to(flash, { opacity: 0, duration: 0.5, onComplete: () => flash.remove() });
  } else {
    setTimeout(() => flash.remove(), 500);
  }
}
```

**Step 2: Verify — see procedural neon cityscape with flickering windows, mouse parallax, and wet pavement reflections**

**Step 3: Commit**

```bash
git add js/city.js
git commit -m "feat: add procedural cyberpunk cityscape with parallax, flickering windows, billboards, and reflections"
```

---

## Task 4: Rain Particle System + Lightning

**Files:**
- Create: `js/rain.js`

**Step 1: Implement rain + lightning**

```js
// rain.js — Rain particles + lightning flashes

import { randomRange } from './utils.js';
import { triggerLightning } from './city.js';

let canvas, ctx;
let drops = [];
let animationId;
let intensity = 1; // 0 to 2 (idle mode can intensify)
let lightningTimer = 0;

const MAX_DROPS = 400;
const WIND_ANGLE = 15 * (Math.PI / 180); // 15 degrees

export function initRain() {
  canvas = document.getElementById('rain-canvas');
  ctx = canvas.getContext('2d');
  resizeCanvas();

  window.addEventListener('resize', resizeCanvas);

  // Initialize drops
  for (let i = 0; i < MAX_DROPS; i++) {
    drops.push(createDrop());
  }

  animate();
}

function resizeCanvas() {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
}

function createDrop(startAtTop = false) {
  return {
    x: randomRange(-50, canvas.width + 50),
    y: startAtTop ? randomRange(-100, -10) : randomRange(-canvas.height, canvas.height),
    speed: randomRange(8, 18),
    length: randomRange(15, 35),
    opacity: randomRange(0.1, 0.35),
    width: randomRange(0.5, 1.5),
  };
}

function animate() {
  const time = performance.now() / 1000;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // Update and draw drops
  const activeDrops = Math.floor(MAX_DROPS * intensity);
  ctx.strokeStyle = 'rgba(150, 180, 255, 1)';
  ctx.lineCap = 'round';

  for (let i = 0; i < drops.length; i++) {
    const d = drops[i];
    if (i >= activeDrops) continue;

    // Move
    d.y += d.speed * intensity;
    d.x += Math.tan(WIND_ANGLE) * d.speed * intensity;

    // Reset if off screen
    if (d.y > canvas.height + 50) {
      drops[i] = createDrop(true);
      continue;
    }

    // Draw
    ctx.beginPath();
    ctx.globalAlpha = d.opacity * Math.min(intensity, 1);
    ctx.lineWidth = d.width;
    ctx.moveTo(d.x, d.y);
    ctx.lineTo(
      d.x - Math.sin(WIND_ANGLE) * d.length,
      d.y - Math.cos(WIND_ANGLE) * d.length
    );
    ctx.stroke();
  }

  // Lightning logic
  lightningTimer -= 1 / 60;
  if (lightningTimer <= 0) {
    if (Math.random() < 0.002 * intensity) { // ~every 8 seconds on average
      doLightning();
      lightningTimer = randomRange(5, 15); // cooldown
    }
  }

  animationId = requestAnimationFrame(animate);
}

function doLightning() {
  // Flash the rain canvas white briefly
  ctx.save();
  ctx.fillStyle = 'rgba(180, 200, 255, 0.06)';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.restore();

  // Trigger city-wide flash
  triggerLightning();
}

export function setRainIntensity(newIntensity) {
  intensity = newIntensity;
}
```

**Step 2: Verify — see rain falling at angle with occasional lightning flashes**

**Step 3: Commit**

```bash
git add js/rain.js
git commit -m "feat: add rain particle system with wind angle and lightning flashes"
```

---

## Task 5: Holographic Data Streams

**Files:**
- Create: `js/datastreams.js`

**Step 1: Implement matrix-style data streams**

```js
// datastreams.js — Holographic scrolling data streams

import { randomRange } from './utils.js';

let canvas, ctx;
let streams = [];
let animationId;
let speed = 1;

const STREAM_COUNT = 15;
const CHARS = 'ABCDEF0123456789アイウエオカキクケコ◊∆∇≡≈∫∞▓▒░';

export function initDataStreams() {
  canvas = document.getElementById('datastream-canvas');
  ctx = canvas.getContext('2d');
  resizeCanvas();

  window.addEventListener('resize', () => {
    resizeCanvas();
    generateStreams();
  });

  generateStreams();
  animate();
}

function resizeCanvas() {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
}

function generateStreams() {
  streams = [];
  for (let i = 0; i < STREAM_COUNT; i++) {
    streams.push(createStream());
  }
}

function createStream() {
  const charCount = Math.floor(randomRange(10, 30));
  const chars = [];
  for (let i = 0; i < charCount; i++) {
    chars.push(CHARS[Math.floor(Math.random() * CHARS.length)]);
  }
  return {
    x: randomRange(0, canvas.width),
    y: randomRange(-canvas.height, 0),
    chars,
    fontSize: randomRange(10, 16),
    speed: randomRange(0.5, 2),
    opacity: randomRange(0.03, 0.1),
    hue: Math.random() > 0.7 ? 320 : 180, // mostly cyan, some magenta
    changeTimer: 0,
  };
}

function animate() {
  const time = performance.now() / 1000;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  streams.forEach((s) => {
    // Move downward
    s.y += s.speed * speed;

    // Reset if off screen
    if (s.y > canvas.height + s.chars.length * s.fontSize) {
      Object.assign(s, createStream());
      s.y = -s.chars.length * s.fontSize;
    }

    // Randomly change characters
    s.changeTimer += speed / 60;
    if (s.changeTimer > 0.3) {
      s.changeTimer = 0;
      const idx = Math.floor(Math.random() * s.chars.length);
      s.chars[idx] = CHARS[Math.floor(Math.random() * CHARS.length)];
    }

    // Draw characters
    ctx.font = `${s.fontSize}px 'Share Tech Mono', monospace`;
    s.chars.forEach((char, i) => {
      const cy = s.y + i * s.fontSize;
      if (cy < -s.fontSize || cy > canvas.height + s.fontSize) return;

      // Fade: brighter at top, dimmer at bottom
      const fadeT = i / s.chars.length;
      ctx.globalAlpha = s.opacity * (1 - fadeT * 0.7);
      ctx.fillStyle = `hsla(${s.hue}, 100%, 70%, 1)`;
      ctx.fillText(char, s.x, cy);
    });
  });

  animationId = requestAnimationFrame(animate);
}

export function setStreamSpeed(newSpeed) {
  speed = newSpeed;
}
```

**Step 2: Verify — see faint data streams scrolling in background**

**Step 3: Commit**

```bash
git add js/datastreams.js
git commit -m "feat: add holographic data streams with matrix-style scrolling characters"
```

---

## Task 6: System Status HUD

**Files:**
- Create: `css/hud.css`
- Create: `js/hud.js`

**Step 1: Style the HUD panel**

```css
/* hud.css — System Status HUD */

#system-hud {
  position: fixed;
  top: 24px;
  left: 24px;
  padding: var(--hud-padding);
  background: var(--panel-bg);
  border: 1px solid var(--panel-border);
  min-width: 200px;
  opacity: 0; /* Faded in by boot sequence */
  backdrop-filter: blur(4px);
}

/* Corner accents */
.hud-border {
  position: absolute;
  inset: -1px;
  pointer-events: none;
}

.corner {
  position: absolute;
  width: 12px;
  height: 12px;
  border-color: var(--neon-cyan);
  border-style: solid;
  border-width: 0;
}

.corner.tl { top: -1px; left: -1px; border-top-width: 2px; border-left-width: 2px; }
.corner.tr { top: -1px; right: -1px; border-top-width: 2px; border-right-width: 2px; }
.corner.bl { bottom: -1px; left: -1px; border-bottom-width: 2px; border-left-width: 2px; }
.corner.br { bottom: -1px; right: -1px; border-bottom-width: 2px; border-right-width: 2px; }

/* Pulsing corner animation */
.corner {
  animation: cornerPulse 3s ease-in-out infinite alternate;
}

@keyframes cornerPulse {
  0% { opacity: 0.5; border-color: var(--neon-cyan); }
  100% { opacity: 1; border-color: var(--neon-magenta); }
}

.hud-header {
  font-size: 10px;
  letter-spacing: 3px;
  color: var(--neon-cyan);
  margin-bottom: 12px;
  text-transform: uppercase;
  opacity: 0.7;
}

#hud-time {
  font-size: 32px;
  font-weight: 400;
  color: var(--text-primary);
  letter-spacing: 4px;
  line-height: 1;
  text-shadow: 0 0 10px rgba(0, 240, 255, 0.5);
}

#hud-date {
  font-size: 12px;
  color: var(--text-dim);
  letter-spacing: 2px;
  margin-top: 4px;
  margin-bottom: 16px;
}

/* Metric bars */
.hud-metrics {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.metric {
  display: flex;
  align-items: center;
  gap: 8px;
}

.metric-label {
  font-size: 10px;
  letter-spacing: 2px;
  color: var(--text-dim);
  width: 30px;
}

.metric-bar {
  flex: 1;
  height: 4px;
  background: rgba(255, 255, 255, 0.05);
  border-radius: 2px;
  overflow: hidden;
}

.metric-fill {
  height: 100%;
  background: var(--neon-cyan);
  border-radius: 2px;
  width: 0%;
  box-shadow: 0 0 6px var(--neon-cyan);
  transition: width 1s ease;
}

/* Flicker animation for HUD */
@keyframes hudFlicker {
  0%, 97%, 100% { opacity: 1; }
  98% { opacity: 0.7; }
  99% { opacity: 0.9; }
}

#system-hud.active {
  animation: hudFlicker 4s infinite;
}
```

**Step 2: Implement HUD logic**

```js
// hud.js — Clock, date, system metrics, flicker animations

export function initHUD() {
  updateClock();
  setInterval(updateClock, 1000);
  animateMetrics();
  document.getElementById('system-hud').classList.add('active');
}

function updateClock() {
  const now = new Date();
  const time = now.toLocaleTimeString('en-US', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const date = now.toLocaleDateString('en-US', { weekday: 'short', year: 'numeric', month: 'short', day: '2-digit' });

  document.getElementById('hud-time').textContent = time;
  document.getElementById('hud-date').textContent = date.toUpperCase();
}

function animateMetrics() {
  // Randomly animate metric bars for decorative effect
  const bars = ['cpu-bar', 'mem-bar', 'net-bar'];
  function tick() {
    bars.forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      const target = Math.random() * 80 + 10; // 10-90%
      el.style.width = `${target}%`;
    });
  }
  tick();
  setInterval(tick, 2000);
}

export function setHUDOpacity(opacity) {
  document.getElementById('system-hud').style.opacity = opacity;
}
```

**Step 3: Verify — see HUD panel with live clock, date, and animated metric bars**

**Step 4: Commit**

```bash
git add css/hud.css js/hud.js
git commit -m "feat: add System Status HUD with clock, date, metric bars, and flicker animation"
```

---

## Task 7: Holographic Search Console

**Files:**
- Create: `css/search.css`
- Create: `js/search.js`

**Step 1: Style the search console**

```css
/* search.css — Holographic search console */

#search-console {
  position: fixed;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  padding: 20px 28px;
  background: var(--panel-bg);
  border: 1px solid var(--panel-border);
  min-width: 500px;
  max-width: 600px;
  opacity: 0; /* Faded in by boot sequence */
  backdrop-filter: blur(6px);
}

.search-prompt {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 18px;
}

.prompt-symbol {
  color: var(--neon-cyan);
  font-weight: bold;
  text-shadow: 0 0 8px var(--neon-cyan);
}

#search-input {
  flex: 1;
  background: none;
  border: none;
  outline: none;
  color: var(--text-primary);
  font-family: 'Share Tech Mono', monospace;
  font-size: 18px;
  letter-spacing: 1px;
  caret-color: transparent; /* We render our own caret */
}

#search-input::placeholder {
  color: transparent;
}

/* Custom glitchy caret */
.cursor-blink {
  color: var(--neon-cyan);
  font-weight: bold;
  animation: caretBlink 1s step-end infinite, caretGlitch 4s ease-in-out infinite;
  text-shadow: 0 0 8px var(--neon-cyan);
}

@keyframes caretBlink {
  0%, 50% { opacity: 1; }
  51%, 100% { opacity: 0; }
}

@keyframes caretGlitch {
  0%, 90%, 100% { transform: translateX(0); }
  92% { transform: translateX(3px); }
  94% { transform: translateX(-2px); }
  96% { transform: translateX(1px); }
}

/* Hide caret when input has text (input handles display) */
#search-input:not(:placeholder-shown) + .cursor-blink {
  display: none;
}

/* Search console hover RGB split */
#search-console:hover {
  border-color: rgba(0, 240, 255, 0.5);
}

#search-console:hover .search-prompt {
  animation: rgbSplit 0.15s ease-out;
}

/* Typing glitch effect */
.char-glitch {
  display: inline;
  animation: charCorrupt 0.1s linear;
}

@keyframes charCorrupt {
  0% { opacity: 0; filter: blur(2px); transform: translateY(-2px); }
  50% { opacity: 0.5; filter: blur(1px); color: var(--neon-magenta); }
  100% { opacity: 1; filter: blur(0); }
}
```

**Step 2: Implement search logic with glitch typing**

```js
// search.js — Holographic search console with glitchy typing

const SEARCH_URL = 'https://www.google.com/search?q=';

export function initSearch() {
  const input = document.getElementById('search-input');
  const caret = document.getElementById('search-caret');

  if (!input) return;

  // Focus search on any keypress (when not already focused)
  document.addEventListener('keydown', (e) => {
    if (document.activeElement !== input && e.key.length === 1 && !e.ctrlKey && !e.metaKey) {
      input.focus();
    }
  });

  // Handle Enter to search
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && input.value.trim()) {
      const query = encodeURIComponent(input.value.trim());
      window.location.href = SEARCH_URL + query;
    }
  });

  // Glitch effect on typing
  input.addEventListener('input', () => {
    // Toggle caret visibility
    caret.style.display = input.value ? 'none' : '';

    // Brief glitch on the console border
    const console = document.getElementById('search-console');
    console.style.borderColor = 'rgba(255, 0, 170, 0.5)';
    setTimeout(() => {
      console.style.borderColor = '';
    }, 80);
  });

  // Focus styling
  input.addEventListener('focus', () => {
    caret.style.display = input.value ? 'none' : '';
    const console = document.getElementById('search-console');
    console.style.boxShadow = '0 0 20px rgba(0, 240, 255, 0.1), inset 0 0 20px rgba(0, 240, 255, 0.03)';
  });

  input.addEventListener('blur', () => {
    const console = document.getElementById('search-console');
    console.style.boxShadow = '';
  });
}

export function setSearchOpacity(opacity) {
  document.getElementById('search-console').style.opacity = opacity;
}
```

**Step 3: Verify — search console visible, typing triggers glitch effects, Enter navigates to Google**

**Step 4: Commit**

```bash
git add css/search.css js/search.js
git commit -m "feat: add holographic search console with glitch typing and Google search dispatch"
```

---

## Task 8: Custom Cursor

**Files:**
- Create: `css/cursor.css`
- Create: `js/cursor.js`

**Step 1: Style the cursor**

```css
/* cursor.css — Neon crosshair cursor with trail */

#custom-cursor {
  pointer-events: none;
  z-index: 100;
  position: fixed;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
}

.cursor-crosshair {
  position: absolute;
  width: 24px;
  height: 24px;
  transform: translate(-50%, -50%);
  pointer-events: none;
}

/* Crosshair lines */
.cursor-crosshair::before,
.cursor-crosshair::after {
  content: '';
  position: absolute;
  background: var(--neon-cyan);
  box-shadow: 0 0 6px var(--neon-cyan), 0 0 12px rgba(0, 240, 255, 0.3);
}

.cursor-crosshair::before {
  /* Horizontal line */
  width: 24px;
  height: 1px;
  top: 50%;
  left: 0;
  transform: translateY(-50%);
}

.cursor-crosshair::after {
  /* Vertical line */
  width: 1px;
  height: 24px;
  left: 50%;
  top: 0;
  transform: translateX(-50%);
}

/* Center dot */
.cursor-dot {
  position: absolute;
  width: 3px;
  height: 3px;
  background: var(--neon-cyan);
  border-radius: 50%;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  box-shadow: 0 0 4px var(--neon-cyan);
}

/* Click ripple */
.click-ripple {
  position: absolute;
  width: 30px;
  height: 30px;
  border: 1px solid var(--neon-cyan);
  border-radius: 50%;
  transform: translate(-50%, -50%) scale(0);
  pointer-events: none;
  opacity: 0.8;
}
```

**Step 2: Implement cursor tracking + trail + click ripple**

```js
// cursor.js — Custom neon crosshair cursor with trail and click ripple

export function initCursor() {
  const cursorContainer = document.getElementById('custom-cursor');
  const crosshair = cursorContainer.querySelector('.cursor-crosshair');

  // Add center dot
  const dot = document.createElement('div');
  dot.className = 'cursor-dot';
  crosshair.appendChild(dot);

  let mouseX = -100, mouseY = -100;
  let cursorX = -100, cursorY = -100;
  const trail = [];
  const TRAIL_LENGTH = 8;

  // Initialize trail dots
  for (let i = 0; i < TRAIL_LENGTH; i++) {
    const trailDot = document.createElement('div');
    trailDot.style.cssText = `
      position: absolute; width: ${3 - i * 0.3}px; height: ${3 - i * 0.3}px;
      background: var(--neon-cyan); border-radius: 50%; pointer-events: none;
      opacity: ${0.4 - i * 0.04}; transform: translate(-50%, -50%);
      box-shadow: 0 0 ${4 - i * 0.4}px var(--neon-cyan);
    `;
    cursorContainer.appendChild(trailDot);
    trail.push({ el: trailDot, x: -100, y: -100 });
  }

  // Track mouse
  document.addEventListener('mousemove', (e) => {
    mouseX = e.clientX;
    mouseY = e.clientY;
  });

  // Click ripple
  document.addEventListener('click', (e) => {
    const ripple = document.createElement('div');
    ripple.className = 'click-ripple';
    ripple.style.left = e.clientX + 'px';
    ripple.style.top = e.clientY + 'px';
    cursorContainer.appendChild(ripple);

    if (typeof gsap !== 'undefined') {
      gsap.to(ripple, {
        scale: 2.5,
        opacity: 0,
        duration: 0.5,
        ease: 'power2.out',
        onComplete: () => ripple.remove(),
      });
    } else {
      setTimeout(() => ripple.remove(), 500);
    }
  });

  // Smooth follow animation loop
  function updateCursor() {
    // Lerp cursor toward mouse
    cursorX += (mouseX - cursorX) * 0.15;
    cursorY += (mouseY - cursorY) * 0.15;

    crosshair.style.left = cursorX + 'px';
    crosshair.style.top = cursorY + 'px';

    // Update trail (each follows the one ahead)
    for (let i = trail.length - 1; i >= 0; i--) {
      const target = i === 0 ? { x: cursorX, y: cursorY } : trail[i - 1];
      trail[i].x += (target.x - trail[i].x) * 0.25;
      trail[i].y += (target.y - trail[i].y) * 0.25;
      trail[i].el.style.left = trail[i].x + 'px';
      trail[i].el.style.top = trail[i].y + 'px';
    }

    requestAnimationFrame(updateCursor);
  }

  updateCursor();
}
```

**Step 3: Verify — custom neon crosshair follows mouse with trailing glow, clicks create expanding ripple**

**Step 4: Commit**

```bash
git add css/cursor.css js/cursor.js
git commit -m "feat: add custom neon crosshair cursor with trail and click ripple effect"
```

---

## Task 9: Boot Sequence

**Files:**
- Create: `css/boot.css`
- Create: `js/boot.js`

**Step 1: Style the boot screen**

```css
/* boot.css — Cinematic boot sequence */

#boot-screen {
  background: #000;
  z-index: 200;
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: all;
}

#boot-terminal {
  font-family: 'Share Tech Mono', monospace;
  font-size: 14px;
  color: var(--neon-cyan);
  max-width: 600px;
  width: 80%;
  line-height: 1.6;
  text-shadow: 0 0 5px rgba(0, 240, 255, 0.5);
  white-space: pre-wrap;
}

.boot-line {
  opacity: 0;
}

/* Screen flicker during boot */
@keyframes bootFlicker {
  0% { opacity: 1; }
  5% { opacity: 0.1; }
  10% { opacity: 0.9; }
  15% { opacity: 0.3; }
  20% { opacity: 1; }
  100% { opacity: 1; }
}

#boot-screen.flickering {
  animation: bootFlicker 0.3s linear;
}
```

**Step 2: Implement boot sequence animation**

```js
// boot.js — Cinematic boot sequence with terminal output

const BOOT_LINES = [
  { text: '> NEOTAB v1.0.0', delay: 0 },
  { text: '> INITIALIZING SYSTEM...', delay: 150 },
  { text: '  [OK] Kernel loaded', delay: 100 },
  { text: '  [OK] Neural interface online', delay: 80 },
  { text: '  [OK] Holographic display calibrated', delay: 120 },
  { text: '> LOADING ENVIRONMENT...', delay: 200 },
  { text: '  [OK] Cityscape rendered', delay: 100 },
  { text: '  [OK] Atmospheric systems active', delay: 80 },
  { text: '  [OK] Data streams connected', delay: 90 },
  { text: '> ESTABLISHING CONNECTION...', delay: 150 },
  { text: '  [OK] Network uplink: SECURE', delay: 100 },
  { text: '  [OK] Encryption: AES-512-QUANTUM', delay: 80 },
  { text: '> SYSTEM READY', delay: 200 },
  { text: '> WELCOME, OPERATOR_', delay: 100 },
];

export function playBootSequence() {
  return new Promise((resolve) => {
    const screen = document.getElementById('boot-screen');
    const terminal = document.getElementById('boot-terminal');

    if (!screen || !terminal) {
      resolve();
      return;
    }

    let totalDelay = 300; // initial pause

    BOOT_LINES.forEach((line) => {
      totalDelay += line.delay;
      const lineEl = document.createElement('div');
      lineEl.className = 'boot-line';
      lineEl.textContent = line.text;
      terminal.appendChild(lineEl);

      setTimeout(() => {
        if (typeof gsap !== 'undefined') {
          gsap.to(lineEl, { opacity: 1, duration: 0.05 });
        } else {
          lineEl.style.opacity = 1;
        }
      }, totalDelay);
    });

    // After all lines, flicker and dismiss
    totalDelay += 600;

    setTimeout(() => {
      screen.classList.add('flickering');
    }, totalDelay);

    totalDelay += 300;

    setTimeout(() => {
      if (typeof gsap !== 'undefined') {
        // Bloom burst: flash white then fade to transparent
        screen.style.background = 'rgba(0, 240, 255, 0.15)';
        gsap.to(screen, {
          opacity: 0,
          duration: 0.8,
          ease: 'power2.inOut',
          onComplete: () => {
            screen.style.display = 'none';
            resolve();
          },
        });
      } else {
        screen.style.display = 'none';
        resolve();
      }
    }, totalDelay);
  });
}
```

**Step 3: Update `js/main.js`** — ensure boot plays first, then stagger in HUD and search

After boot completes, GSAP staggers the HUD and search console into view:

```js
// In main.js, after playBootSequence() resolves:
// Add staggered reveal of UI panels

async function init() {
  await playBootSequence();

  // Initialize scene layers
  initCity();
  initRain();
  initDataStreams();
  initEffects();

  // Initialize UI
  initHUD();
  initSearch();
  initCursor();

  // Staggered reveal of UI panels with motion blur
  const panels = document.querySelectorAll('.hud-panel');
  if (typeof gsap !== 'undefined') {
    gsap.fromTo(panels,
      { opacity: 0, filter: 'blur(10px)', y: 20 },
      {
        opacity: 1,
        filter: 'blur(0px)',
        y: 0,
        duration: 0.8,
        stagger: 0.3,
        ease: 'power2.out',
      }
    );
  } else {
    panels.forEach(p => p.style.opacity = 1);
  }

  // Start idle detection
  initIdle();
}
```

**Step 4: Verify — see boot terminal scroll, screen flicker, then scene reveals with staggered UI fade-in**

**Step 5: Commit**

```bash
git add css/boot.css js/boot.js js/main.js
git commit -m "feat: add cinematic boot sequence with terminal output, screen flicker, and staggered UI reveal"
```

---

## Task 10: Idle Mode

**Files:**
- Create: `js/idle.js`

**Step 1: Implement idle detection and mode transitions**

```js
// idle.js — Idle detection: after 60s, intensify rain, dim UI, accelerate data streams

import { setRainIntensity } from './rain.js';
import { setStreamSpeed } from './datastreams.js';
import { setHUDOpacity } from './hud.js';
import { setSearchOpacity } from './search.js';
import { setEffectsIntensity } from './effects.js';

const IDLE_TIMEOUT = 60000; // 60 seconds
let idleTimer = null;
let isIdle = false;

export function initIdle() {
  resetIdleTimer();

  const events = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll'];
  events.forEach((event) => {
    document.addEventListener(event, onActivity, { passive: true });
  });
}

function onActivity() {
  if (isIdle) {
    exitIdleMode();
  }
  resetIdleTimer();
}

function resetIdleTimer() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(enterIdleMode, IDLE_TIMEOUT);
}

function enterIdleMode() {
  isIdle = true;

  if (typeof gsap !== 'undefined') {
    // Smooth transition to idle state
    gsap.to({}, {
      duration: 2,
      onUpdate: function() {
        const progress = this.progress();
        setRainIntensity(1 + progress * 0.8); // 1 → 1.8
        setStreamSpeed(1 + progress * 1.5);    // 1 → 2.5
        setHUDOpacity(1 - progress * 0.7);     // 1 → 0.3
        setSearchOpacity(1 - progress * 0.7);  // 1 → 0.3
        setEffectsIntensity(1 - progress * 0.5); // 1 → 0.5
      },
    });
  } else {
    setRainIntensity(1.8);
    setStreamSpeed(2.5);
    setHUDOpacity(0.3);
    setSearchOpacity(0.3);
    setEffectsIntensity(0.5);
  }
}

function exitIdleMode() {
  isIdle = false;

  if (typeof gsap !== 'undefined') {
    gsap.to({}, {
      duration: 0.8,
      onUpdate: function() {
        const progress = this.progress();
        setRainIntensity(1.8 - progress * 0.8);
        setStreamSpeed(2.5 - progress * 1.5);
        setHUDOpacity(0.3 + progress * 0.7);
        setSearchOpacity(0.3 + progress * 0.7);
        setEffectsIntensity(0.5 + progress * 0.5);
      },
    });
  } else {
    setRainIntensity(1);
    setStreamSpeed(1);
    setHUDOpacity(1);
    setSearchOpacity(1);
    setEffectsIntensity(1);
  }
}
```

**Step 2: Verify — wait 60s, see rain intensify and UI dim. Move mouse, see it snap back.**

**Step 3: Commit**

```bash
git add js/idle.js
git commit -m "feat: add idle mode — dims UI, intensifies rain and data streams after 60s"
```

---

## Task 11: Final Integration & Polish

**Files:**
- Modify: `js/main.js` (ensure all imports work)
- Modify: various CSS files (final tweaks)

**Step 1: Verify all imports resolve**

Make sure `main.js` correctly imports from all modules and every `export` function exists. Fix any missing exports.

Run: Load extension in Chrome, open new tab, check console for errors.

**Step 2: Test interactions end-to-end**

Checklist:
- [ ] Boot sequence plays on new tab
- [ ] City renders with flickering windows
- [ ] Mouse movement causes parallax shift
- [ ] Rain falls at angle with occasional lightning
- [ ] Data streams scroll faintly
- [ ] Grain + scanlines visible
- [ ] System HUD shows live time/date with animated metrics
- [ ] Search console accepts typing with glitch effects
- [ ] Enter key searches Google
- [ ] Custom cursor with trail and click ripple
- [ ] Idle mode activates after 60s
- [ ] Time-of-day color shift works
- [ ] No console errors

**Step 3: Performance check**

Open DevTools Performance tab, record 5 seconds. Ensure:
- Frame rate stays above 30fps (ideally 60fps)
- No memory leaks (heap doesn't grow unbounded)
- Canvas draws are efficient (not creating new objects every frame)

**Step 4: Final commit**

```bash
git add -A
git commit -m "feat: NeoTab cyberpunk new tab extension — complete v1.0"
```

---

## Summary

| Task | Description | Key Files |
|------|-------------|-----------|
| 1 | Scaffolding + Chrome Extension | `manifest.json`, `newtab.html`, `css/styles.css`, `js/main.js` |
| 2 | Night Sky + Fog + Grain + Scanlines | `css/effects.css`, `js/effects.js`, `js/utils.js` |
| 3 | City Skyline Canvas | `js/city.js` |
| 4 | Rain + Lightning | `js/rain.js` |
| 5 | Holographic Data Streams | `js/datastreams.js` |
| 6 | System Status HUD | `css/hud.css`, `js/hud.js` |
| 7 | Search Console | `css/search.css`, `js/search.js` |
| 8 | Custom Cursor | `css/cursor.css`, `js/cursor.js` |
| 9 | Boot Sequence | `css/boot.css`, `js/boot.js` |
| 10 | Idle Mode | `js/idle.js` |
| 11 | Integration + Polish | All files |
