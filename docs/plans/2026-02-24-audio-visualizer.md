# Audio Visualizer Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add a scene-reactive music visualizer that captures tab audio via Chrome's tabCapture API and drives 3D scene parameters (bloom, lights, emissive, fog) in real time.

**Architecture:** A lightweight service worker (`background.js`) bridges the `chrome.tabCapture` API to the new tab page. The new tab page creates a Web Audio API `AnalyserNode`, extracts frequency bands every frame, and modulates the Three.js scene via exported refs from `city.js`. Activation via HUD button or `/visualizer` slash command.

**Tech Stack:** Chrome Extension MV3, chrome.tabCapture, Web Audio API (AudioContext, AnalyserNode), Three.js scene modulation, ES modules.

---

## Current State

**Key files and their roles:**
- `city.js` — Three.js scene with renderer, camera, bloom, fog, materials, spotlights, drones. Exports `getSceneRefs()` returning `{ renderer, scene, camera, composer, bloomPass, materials, spotlights }`. Point lights are created in `setupLighting()` but NOT stored in an array (need to fix).
- `commands.js` — Slash command router. Has `COMMANDS` array and `executeCommand()` switch.
- `search.js` — Imports `{ getCommandSuggestions, executeCommand }` from commands.js. Shows command suggestions when input starts with `/`.
- `main.js` — Entry point. Imports and calls init functions sequentially. Has GSAP reveal for right-side panels.
- `manifest.json` — MV3, permissions: `["topSites", "history", "bookmarks"]`. No service worker registered.
- `newtab.html` — Full page structure. Settings gear button at `#settings-wrapper`.
- `settings.css` — Settings gear at `position: fixed; top: 20px; right: 260px`.

---

### Task 1: Store point lights in city.js and export them

**Files:**
- Modify: `js/city.js:22` (add pointLights array), `:125-131` (push lights), `:482-484` (add to getSceneRefs)

**Step 1: Add pointLights array at module level**

At line 23, after `const spotlights = [];`, add:

```javascript
const pointLights = [];
```

**Step 2: Store point lights when created**

In `setupLighting()`, inside the `for (const pos of lightPositions)` loop (lines 125-131), after `scene.add(light)`, add:

```javascript
pointLights.push(light);
```

**Step 3: Export pointLights in getSceneRefs**

Update `getSceneRefs()` return to include pointLights:

```javascript
return { renderer, scene, camera, composer, bloomPass, materials, spotlights, pointLights };
```

**Step 4: Verify — reload extension, open DevTools console, confirm no errors**

**Step 5: Commit**

```bash
git add js/city.js
git commit -m "feat: store point lights array and export via getSceneRefs"
```

---

### Task 2: Create background.js service worker

**Files:**
- Create: `background.js` (project root, next to manifest.json)

**Step 1: Write the service worker**

```javascript
// background.js — Service worker for NeoTab
// Bridges chrome.tabCapture API to the new tab page via messaging

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === 'start-audio-capture') {
    handleStartCapture(sender.tab.id, sendResponse);
    return true; // keep channel open for async response
  }
});

async function handleStartCapture(consumerTabId, sendResponse) {
  try {
    // Find a tab that's currently producing audio
    const tabs = await chrome.tabs.query({ audible: true });
    if (tabs.length === 0) {
      sendResponse({ error: 'NO AUDIO SOURCE DETECTED' });
      return;
    }

    // Pick the first audible tab (prefer non-extension tabs)
    const targetTab = tabs.find(t => !t.url?.startsWith('chrome')) || tabs[0];

    // Get a media stream ID for the target tab, consumable by our new tab page
    const streamId = await chrome.tabCapture.getMediaStreamId({
      targetTabId: targetTab.id,
      consumerTabId: consumerTabId,
    });

    sendResponse({ streamId, tabTitle: targetTab.title });
  } catch (err) {
    sendResponse({ error: err.message || 'CAPTURE FAILED' });
  }
}
```

**Step 2: Commit**

```bash
git add background.js
git commit -m "feat: add service worker for tabCapture audio bridge"
```

---

### Task 3: Update manifest.json

**Files:**
- Modify: `manifest.json`

**Step 1: Add tabCapture permission and service worker registration**

The manifest should become:

```json
{
  "manifest_version": 3,
  "name": "NeoTab — Cyberpunk New Tab",
  "version": "1.1.0",
  "description": "An immersive cyberpunk new tab experience",
  "chrome_url_overrides": {
    "newtab": "newtab.html"
  },
  "permissions": ["topSites", "history", "bookmarks", "tabCapture"],
  "host_permissions": [
    "https://suggestqueries.google.com/*",
    "https://wttr.in/*",
    "https://query1.finance.yahoo.com/*",
    "https://api.qrserver.com/*",
    "https://is.gd/*"
  ],
  "background": {
    "service_worker": "background.js"
  },
  "icons": {
    "64": "assets/icon-64.png"
  }
}
```

Changes: added `"tabCapture"` to permissions, added `"background"` block.

**Step 2: Verify — reload extension in chrome://extensions, confirm no manifest errors**

**Step 3: Commit**

```bash
git add manifest.json
git commit -m "feat: add tabCapture permission and service worker to manifest"
```

---

### Task 4: Create js/audio.js — core audio engine

**Files:**
- Create: `js/audio.js`

**Step 1: Write the audio module**

This is the main module. It handles:
- Requesting audio capture from service worker
- Creating AudioContext + AnalyserNode
- Extracting frequency bands per frame
- Modulating scene parameters via getSceneRefs()
- Exposing `toggleVisualizer()` and `isVisualizerActive()` for UI

```javascript
// audio.js — Scene-reactive audio visualizer
// Captures tab audio via service worker bridge, modulates 3D scene with frequency data

import { getSceneRefs } from './city.js';

let audioCtx = null;
let analyser = null;
let source = null;
let stream = null;
let freqData = null;
let active = false;
let animFrameId = null;

// Base values (captured from scene when visualizer starts, restored when stopped)
let baseBloom = 7;
let baseFogFar = 2700;
let baseEmissive = 0.4;

// Smoothed band values (lerp targets)
let smoothBass = 0;
let smoothMid = 0;
let smoothHigh = 0;
let smoothSubBass = 0;
let smoothLowMid = 0;

// Beat detection
let prevEnergy = 0;
let beatDecay = 0;

const LERP = 0.12;
const BEAT_THRESHOLD = 1.4; // energy must be 1.4x previous to trigger beat
const BEAT_DECAY = 0.92;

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
  // Request stream ID from service worker
  const response = await new Promise((resolve) => {
    chrome.runtime.sendMessage({ type: 'start-audio-capture' }, resolve);
  });

  if (response?.error) {
    return { action: 'error', message: response.error };
  }

  try {
    // Create MediaStream from the stream ID
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        mandatory: {
          chromeMediaSource: 'tab',
          chromeMediaSourceId: response.streamId,
        },
      },
    });

    // Set up Web Audio API
    audioCtx = new AudioContext();
    analyser = audioCtx.createAnalyser();
    analyser.fftSize = 512;
    analyser.smoothingTimeConstant = 0.8;
    freqData = new Uint8Array(analyser.frequencyBinCount);

    source = audioCtx.createMediaStreamSource(stream);
    source.connect(analyser);
    // Don't connect to destination — we don't want to play the audio again

    // Capture base values from current scene state
    const refs = getSceneRefs();
    baseBloom = refs.bloomPass.strength;
    baseFogFar = refs.scene.fog.far;
    // Get emissive from first building material
    for (const key of Object.keys(refs.materials)) {
      if (key.startsWith('building_')) {
        baseEmissive = refs.materials[key].emissiveIntensity;
        break;
      }
    }

    active = true;
    updateIndicator(true);
    tick();

    const tabName = response.tabTitle || 'UNKNOWN';
    return { action: 'success', message: `LINKED: ${tabName.toUpperCase().slice(0, 30)}` };
  } catch (err) {
    cleanup();
    return { action: 'error', message: 'AUDIO CAPTURE FAILED' };
  }
}

function stopVisualizer() {
  cleanup();

  // Restore scene to base values
  const refs = getSceneRefs();
  refs.bloomPass.strength = baseBloom;
  refs.scene.fog.far = baseFogFar;
  for (const key of Object.keys(refs.materials)) {
    if (key.startsWith('building_')) {
      refs.materials[key].emissiveIntensity = baseEmissive;
    }
  }
  // Reset point light intensities
  for (const light of refs.pointLights) {
    light.intensity = 100;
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
  smoothBass = smoothMid = smoothHigh = smoothSubBass = smoothLowMid = 0;
  prevEnergy = 0;
  beatDecay = 0;
}

// ─── Analysis loop ──────────────────────────────────────────────────────────

function tick() {
  if (!active || !analyser) return;
  animFrameId = requestAnimationFrame(tick);

  analyser.getByteFrequencyData(freqData);

  // Extract frequency bands (fftSize=512 -> 256 bins, ~86Hz per bin at 44100Hz sample rate)
  // Bin width = sampleRate / fftSize = 44100/512 ≈ 86Hz per bin
  const binWidth = (audioCtx.sampleRate || 44100) / analyser.fftSize;
  const subBassEnd = Math.ceil(60 / binWidth);    // ~1 bin
  const bassEnd = Math.ceil(250 / binWidth);       // ~3 bins
  const lowMidEnd = Math.ceil(500 / binWidth);     // ~6 bins
  const midEnd = Math.ceil(2000 / binWidth);       // ~23 bins
  const highEnd = Math.ceil(8000 / binWidth);      // ~93 bins

  const subBass = bandAvg(0, subBassEnd);
  const bass = bandAvg(subBassEnd, bassEnd);
  const lowMid = bandAvg(bassEnd, lowMidEnd);
  const mid = bandAvg(lowMidEnd, midEnd);
  const high = bandAvg(midEnd, highEnd);

  // Smooth values (lerp)
  smoothSubBass += (subBass - smoothSubBass) * LERP;
  smoothBass += (bass - smoothBass) * LERP;
  smoothLowMid += (lowMid - smoothLowMid) * LERP;
  smoothMid += (mid - smoothMid) * LERP;
  smoothHigh += (high - smoothHigh) * LERP;

  // Beat detection — compare current total energy to previous
  const energy = (subBass + bass + lowMid + mid) / 4;
  const isBeat = energy > prevEnergy * BEAT_THRESHOLD && energy > 80;
  if (isBeat) beatDecay = 1;
  beatDecay *= BEAT_DECAY;
  prevEnergy = energy;

  // Apply to scene
  modulateScene(smoothSubBass, smoothBass, smoothLowMid, smoothMid, smoothHigh, beatDecay);
}

function bandAvg(startBin, endBin) {
  if (!freqData || endBin <= startBin) return 0;
  let sum = 0;
  const end = Math.min(endBin, freqData.length);
  for (let i = startBin; i < end; i++) sum += freqData[i];
  return sum / (end - startBin);
}

// ─── Scene modulation ───────────────────────────────────────────────────────

function modulateScene(subBass, bass, lowMid, mid, high, beat) {
  const refs = getSceneRefs();
  // Normalize values to 0-1 range (frequency data is 0-255)
  const nSubBass = subBass / 255;
  const nBass = bass / 255;
  const nLowMid = lowMid / 255;
  const nMid = mid / 255;
  const nHigh = high / 255;

  // Sub-bass -> Bloom strength (base + up to 5)
  refs.bloomPass.strength = baseBloom + nSubBass * 5 + beat * 3;

  // Bass -> Building emissive intensity (base + up to 0.8)
  const emissiveTarget = baseEmissive + nBass * 0.8 + beat * 0.4;
  for (const key of Object.keys(refs.materials)) {
    if (key.startsWith('building_')) {
      refs.materials[key].emissiveIntensity = emissiveTarget;
    }
  }

  // Low-mids -> Point light brightness (100 base + up to 150)
  const lightIntensity = 100 + nLowMid * 150 + beat * 100;
  for (const light of refs.pointLights) {
    light.intensity = lightIntensity;
  }

  // Mids -> Spotlight sweep speed multiplier (applied via yawSpeed)
  const speedMult = 1 + nMid * 2;
  for (const s of refs.spotlights) {
    s.yawSpeed = s._baseYawSpeed * speedMult;
  }

  // Highs -> Fog distance contracts (base - up to 400)
  refs.scene.fog.far = baseFogFar - nHigh * 400;

  // Beat -> brief flash on all spotlight opacities
  if (beat > 0.5) {
    for (const s of refs.spotlights) {
      s.beam.material.opacity = s.baseOpacity * (1 + beat * 4);
      s.core.material.opacity = s.coreOpacity * (1 + beat * 4);
    }
  }
}

// ─── UI indicator ───────────────────────────────────────────────────────────

function updateIndicator(isActive) {
  const btn = document.getElementById('audio-toggle');
  if (btn) {
    btn.classList.toggle('active', isActive);
  }
}
```

**Important:** The spotlights have `yawSpeed` set during creation but we need a `_baseYawSpeed` backup. This requires a small addition in city.js (Task 5).

**Step 2: Commit**

```bash
git add js/audio.js
git commit -m "feat: add audio engine with frequency analysis and scene modulation"
```

---

### Task 5: Add _baseYawSpeed to spotlights in city.js

**Files:**
- Modify: `js/city.js:332-347` (inside `addSpotlight`, the spotlights.push object)

**Step 1: Add _baseYawSpeed property**

In the `spotlights.push({...})` call in `addSpotlight()`, after the line `yawSpeed: rand(0.4, 0.7),`, the audio module needs a backup of the original yawSpeed. Add `_baseYawSpeed` set to the same value.

Change:
```javascript
    yawSpeed: rand(0.4, 0.7),
```

To:
```javascript
    yawSpeed: rand(0.4, 0.7),
```

Then after the push, set `_baseYawSpeed`:

Actually, simpler: the `rand()` call generates a value. We need to capture it. Change the `spotlights.push` block so that `yawSpeed` value is stored first:

```javascript
  const yawSpeedVal = rand(0.4, 0.7);
```

Then in the push object:
```javascript
    yawSpeed: yawSpeedVal,
    _baseYawSpeed: yawSpeedVal,
```

**Step 2: Commit**

```bash
git add js/city.js
git commit -m "feat: store base yaw speed for audio-driven spotlight modulation"
```

---

### Task 6: Create css/audio.css — toggle button styling

**Files:**
- Create: `css/audio.css`

**Step 1: Write the stylesheet**

```css
/* audio.css — Audio visualizer toggle button */

#audio-toggle {
  position: fixed;
  top: 20px;
  right: 300px;
  z-index: 10;
  width: 32px;
  height: 32px;
  background: var(--panel-bg);
  border: 1px solid var(--panel-border);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: none;
  transition: border-color 0.2s, box-shadow 0.2s;
  opacity: 0; /* GSAP reveal */
}

#audio-toggle:hover {
  border-color: rgba(0, 240, 255, 0.6);
  box-shadow: 0 0 12px rgba(0, 240, 255, 0.15);
}

#audio-toggle svg {
  width: 16px;
  height: 16px;
  fill: var(--neon-cyan);
  filter: drop-shadow(0 0 4px rgba(0, 240, 255, 0.4));
  transition: fill 0.3s, filter 0.3s;
}

/* Active state — glowing neon pink */
#audio-toggle.active {
  border-color: rgba(255, 0, 170, 0.6);
  box-shadow: 0 0 14px rgba(255, 0, 170, 0.25);
  animation: audioPulse 1.5s ease-in-out infinite;
}

#audio-toggle.active svg {
  fill: var(--neon-magenta);
  filter: drop-shadow(0 0 6px rgba(255, 0, 170, 0.5));
}

@keyframes audioPulse {
  0%, 100% { box-shadow: 0 0 14px rgba(255, 0, 170, 0.25); }
  50% { box-shadow: 0 0 22px rgba(255, 0, 170, 0.4); }
}
```

**Step 2: Commit**

```bash
git add css/audio.css
git commit -m "feat: add audio toggle button styling with active pulse"
```

---

### Task 7: Add audio toggle button to newtab.html

**Files:**
- Modify: `newtab.html`

**Step 1: Add CSS link**

After the `<link rel="stylesheet" href="css/todos.css">` line, add:

```html
  <link rel="stylesheet" href="css/audio.css">
```

**Step 2: Add the audio toggle button**

Before the `<!-- Settings gear + expandable panel -->` comment, add:

```html
    <!-- Audio visualizer toggle -->
    <button id="audio-toggle" class="hud-panel" aria-label="Toggle audio visualizer">
      <svg viewBox="0 0 24 24"><path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z"/></svg>
    </button>
```

**Step 3: Commit**

```bash
git add newtab.html
git commit -m "feat: add audio visualizer toggle button to HUD"
```

---

### Task 8: Add /visualizer command to commands.js

**Files:**
- Modify: `js/commands.js`

**Step 1: Add import**

At the top of commands.js, after `import { addTodo } from './todos.js';`, add:

```javascript
import { toggleVisualizer } from './audio.js';
```

**Step 2: Add command to COMMANDS array**

Add to the COMMANDS array:

```javascript
  { name: '/visualizer', args: '',       desc: 'Toggle audio visualizer' },
```

**Step 3: Add case to executeCommand switch**

In the switch statement, before the `default:` case, add:

```javascript
    case '/visualizer':
      return handleVisualizer(args);
```

**Step 4: Add handler function**

After the `handleRandom` function, add:

```javascript
async function handleVisualizer(args) {
  if (args.toLowerCase() === 'off') {
    const { isVisualizerActive } = await import('./audio.js');
    if (isVisualizerActive()) {
      return await toggleVisualizer();
    }
    return { action: 'success', message: 'VISUALIZER ALREADY OFF' };
  }
  return await toggleVisualizer();
}
```

Note: since `toggleVisualizer` is already imported at the top, the handler can just call it directly. The `off` arg check is a convenience.

Simplified version (since we already import at top):

```javascript
async function handleVisualizer(args) {
  if (args.toLowerCase() === 'off') {
    const { isVisualizerActive } = await import('./audio.js');
    if (!isVisualizerActive()) {
      return { action: 'success', message: 'VISUALIZER ALREADY OFF' };
    }
  }
  return await toggleVisualizer();
}
```

**Step 5: Commit**

```bash
git add js/commands.js
git commit -m "feat: add /visualizer slash command"
```

---

### Task 9: Wire up audio module in main.js

**Files:**
- Modify: `js/main.js`

**Step 1: Add import**

After `import { initTodos } from './todos.js';`, add:

```javascript
import { initAudioButton } from './audio.js';
```

Wait — we haven't exported `initAudioButton` from audio.js. We need to add a function that attaches the click handler to the toggle button.

**Step 1a: Add initAudioButton to audio.js**

Add this exported function at the bottom of audio.js (before the `updateIndicator` function):

```javascript
export function initAudioButton() {
  const btn = document.getElementById('audio-toggle');
  if (!btn) return;

  btn.addEventListener('click', async () => {
    const result = await toggleVisualizer();
    // Show result via the command result overlay system
    // Dispatch a custom event that search.js can listen to, or import showCommandResult
    // Simpler: just update the button state (already handled by updateIndicator inside toggle)
  });
}
```

Actually, we want to show a result overlay when the button is clicked. The `showCommandResult` function is in search.js but not exported. Simplest approach: dispatch a custom event.

Alternative: just have the button call toggleVisualizer and the indicator handles itself. No overlay needed for button clicks (only for slash command). Keep it simple.

```javascript
export function initAudioButton() {
  const btn = document.getElementById('audio-toggle');
  if (!btn) return;
  btn.addEventListener('click', () => toggleVisualizer());
}
```

**Step 2: Add to main.js init**

After `initTodos();`, add:

```javascript
  initAudioButton();
```

**Step 3: Add GSAP reveal for audio toggle button**

In the GSAP block, before the settings gear reveal, add:

```javascript
    // Reveal audio toggle
    const audioToggle = document.getElementById('audio-toggle');
    gsap.fromTo(audioToggle,
      { opacity: 0, filter: 'blur(8px)', x: 20 },
      {
        opacity: 1,
        filter: 'blur(0px)',
        x: 0,
        duration: 0.6,
        delay: 0.45,
        ease: 'power2.out',
      }
    );
```

In the fallback else block, add:

```javascript
    document.getElementById('audio-toggle').style.opacity = 1;
```

**Step 4: Commit**

```bash
git add js/audio.js js/main.js
git commit -m "feat: wire up audio toggle button with GSAP reveal"
```

---

### Task 10: Manual integration test

**Steps:**
1. Reload extension at `chrome://extensions`
2. Open a YouTube or Spotify tab, play music
3. Open new tab — verify all UI elements load, no console errors
4. Click the audio toggle button (speaker icon, top-right)
5. Verify: button turns pink, scene starts reacting (bloom pulses, lights flicker)
6. Verify: louder music = more intense effects
7. Click button again — scene smoothly returns to normal
8. Type `/visualizer` in search bar — should toggle on, show "LINKED: TAB_NAME"
9. Type `/visualizer off` — should stop
10. Test with no audio playing — should show "NO AUDIO SOURCE DETECTED" error

**If tabCapture fails:** Chrome may require the tab to be focused. Fallback: the service worker may need to capture the active tab at the moment the user invokes the command, then the user switches to new tab. If this is the case, we'll need to adjust the flow.

**Step: Commit all remaining changes**

```bash
git add -A
git commit -m "feat: complete audio visualizer integration"
```

---

## File Summary

| File | Action | Purpose |
|------|--------|---------|
| `js/city.js` | Modify | Add `pointLights` array, `_baseYawSpeed` on spotlights, export in `getSceneRefs()` |
| `background.js` | Create | Service worker bridging tabCapture API |
| `manifest.json` | Modify | Add `tabCapture` permission, register service worker |
| `js/audio.js` | Create | Audio capture, analysis, scene modulation engine |
| `css/audio.css` | Create | Toggle button styling with active pulse |
| `newtab.html` | Modify | Add audio.css link, toggle button HTML |
| `js/commands.js` | Modify | Add `/visualizer` command + handler |
| `js/main.js` | Modify | Import `initAudioButton`, add to init, GSAP reveal |
