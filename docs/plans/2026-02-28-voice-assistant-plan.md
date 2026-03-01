# Voice Assistant Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add a push-to-talk holographic voice assistant that parses speech into existing slash commands, with a 3D orb that spawns/despawns on activation.

**Architecture:** Two new JS modules (`ai-voice.js` for speech recognition + intent parsing, `ai-visual.js` for the Three.js orb), one new CSS file, and minimal glue in `main.js` + `city.js`. Voice input flows through `parseIntent()` → `executeCommand()` from the existing command router. The orb lives in the Three.js scene and is updated each frame.

**Tech Stack:** `webkitSpeechRecognition` (Chrome built-in), Three.js r170 (already bundled), GSAP 3 (already bundled)

---

### Task 1: Create the Voice Recognition + Intent Parser (`js/ai-voice.js`)

**Files:**
- Create: `js/ai-voice.js`

**Step 1: Create `js/ai-voice.js` with the full voice + intent module**

This file exports `initVoiceAssistant(runCommand, setVisualState)`. It handles:
- `webkitSpeechRecognition` setup
- Shift+Space push-to-talk (keydown = start, keyup = stop)
- `parseIntent(text)` deterministic keyword/regex matching
- State callbacks to drive the orb visual

```js
// ai-voice.js — Push-to-talk voice commands with deterministic intent parsing

let recognition = null;
let isListening = false;
let runCommandFn = null;
let setVisualStateFn = null;

export function initVoiceAssistant(runCommand, setVisualState) {
  if (!('webkitSpeechRecognition' in window)) {
    console.warn('[NeoTab] webkitSpeechRecognition not available');
    return;
  }

  runCommandFn = runCommand;
  setVisualStateFn = setVisualState;

  recognition = new webkitSpeechRecognition();
  recognition.lang = 'en-US';
  recognition.continuous = false;
  recognition.interimResults = false;

  recognition.onresult = (e) => {
    const transcript = e.results[0][0].transcript;
    console.log('[NeoTab VA] Heard:', transcript);
    handleTranscript(transcript);
  };

  recognition.onerror = (e) => {
    console.warn('[NeoTab VA] Recognition error:', e.error);
    setVisualStateFn('DESPAWN');
  };

  recognition.onend = () => {
    isListening = false;
  };

  // Push-to-talk: Shift + Space
  document.addEventListener('keydown', onKeyDown);
  document.addEventListener('keyup', onKeyUp);
}

function onKeyDown(e) {
  if (e.key === ' ' && e.shiftKey && !e.repeat) {
    e.preventDefault();
    startListening();
  }
}

function onKeyUp(e) {
  if (e.key === ' ' && isListening) {
    stopListening();
  }
}

function startListening() {
  if (isListening) return;
  isListening = true;

  // Don't start recognition if search input is focused
  if (document.activeElement?.id === 'search-input') {
    document.activeElement.blur();
  }

  setVisualStateFn('SPAWN');
  try {
    recognition.start();
  } catch {
    // Already started
  }
}

function stopListening() {
  if (!isListening) return;
  try {
    recognition.stop();
  } catch {
    // Already stopped
  }
  setVisualStateFn('PROCESSING');
}

async function handleTranscript(text) {
  const intent = parseIntent(text);
  if (!intent) {
    // No match — despawn silently
    setVisualStateFn('DESPAWN');
    return;
  }

  setVisualStateFn('RESPONDING');
  await runCommandFn(intent.command);

  // Hold RESPONDING briefly, then despawn
  setTimeout(() => {
    setVisualStateFn('DESPAWN');
  }, 1200);
}

// ─── Intent Parser ────────────────────────────────────────────────────────────

function parseIntent(text) {
  const t = text.toLowerCase().trim();

  // Weather — check multi-word modes first
  const weatherModes = ['heavy rain', 'light rain', 'apocalypse anarchy', 'apocalypse', 'rain', 'snow', 'clear', 'night', 'day'];
  for (const mode of weatherModes) {
    if (t.includes(mode)) {
      return { command: `/weather ${mode}` };
    }
  }

  // Todo — "add ...", "create task ...", "reminder ..."
  const todoMatch = t.match(/^(?:add|create\s+task|reminder|todo)\s+(.+)/);
  if (todoMatch) {
    return { command: `/todo ${todoMatch[1]}` };
  }

  // Timer — "start 20 minute timer", "countdown 10", "set timer for 5"
  if (/timer|countdown/.test(t)) {
    const num = t.match(/(\d+)/);
    const minutes = num ? parseInt(num[1], 10) : 5;
    return { command: `/timer ${minutes}` };
  }

  // Pomodoro — "focus for 45 minutes", "start focus mode", "pomodoro"
  if (/focus|pomodoro/.test(t)) {
    const num = t.match(/(\d+)/);
    const minutes = num ? parseInt(num[1], 10) : 25;
    return { command: `/pomodoro ${minutes}` };
  }

  // Pause
  if (/\b(pause|freeze)\b/.test(t)) {
    return { command: '/pause' };
  }

  // Resume
  if (/\b(resume|unpause|unfreeze)\b/.test(t)) {
    return { command: '/resume' };
  }

  // Notes
  if (/\b(notes|scratchpad|notepad)\b/.test(t)) {
    return { command: '/notes' };
  }

  return null; // No match — silent no-op
}
```

**Step 2: Verify the file was created correctly**

Open `js/ai-voice.js` and confirm it exports `initVoiceAssistant` and contains `parseIntent`.

**Step 3: Commit**

```bash
git add js/ai-voice.js
git commit -m "feat: add voice recognition + intent parser module"
```

---

### Task 2: Create the Holographic Orb Visual (`js/ai-visual.js`)

**Files:**
- Create: `js/ai-visual.js`

**Step 1: Create `js/ai-visual.js` with the full orb visual module**

This file exports `initAssistantVisual(scene)`, `setVisualState(state)`, and `updateAssistant(delta)`. The orb spawns from fragment spheres, transitions through states, and despawns by disassembling.

```js
// ai-visual.js — Holographic orb visual for the voice assistant
// Spawns/despawns on activation, lives in the Three.js scene

import * as THREE from '../lib/three/three.module.min.js';

// ─── Constants ──────────────────────────────────────────────────────────────────

const ORB_POS = new THREE.Vector3(-120, 80, -50); // Left side of camera view
const CORE_RADIUS = 3;
const SHELL_RADIUS = 4.5;
const FRAGMENT_COUNT = 8;
const FRAGMENT_RADIUS = 0.4;
const SPAWN_DURATION = 0.6;   // seconds
const DESPAWN_DURATION = 0.5;

// State colors
const COLOR_CYAN = new THREE.Color(0x00f0ff);
const COLOR_MAGENTA = new THREE.Color(0xff00aa);
const COLOR_WHITE = new THREE.Color(0xffffff);

// ─── Module state ───────────────────────────────────────────────────────────────

let sceneRef = null;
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

export function initAssistantVisual(scene) {
  sceneRef = scene;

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
  orbGroup.position.copy(ORB_POS);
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
    const dist = 15 + Math.random() * 10;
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
    fragmentMat.opacity = 0.8;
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
    coreMat.opacity = 0.9;
    shellMat.opacity = 0.3;
    coreMesh.scale.setScalar(1);
    shellMesh.scale.setScalar(1);
  }

  currentState = state;
  stateTime = 0;
}

// ─── Per-Frame Update ───────────────────────────────────────────────────────────

export function updateAssistant(delta) {
  if (currentState === 'NONE') return;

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
  fragmentMat.opacity = 0.8 * (1 - progress * 0.5);

  // Core + shell grow in
  const scale = ease;
  coreMesh.scale.setScalar(scale);
  shellMesh.scale.setScalar(scale);
  coreMat.opacity = ease * 0.9;
  shellMat.opacity = ease * 0.3;

  // Auto-transition to LISTENING when spawn completes
  if (progress >= 1) {
    setVisualState('LISTENING');
  }
}

function updateListening(delta) {
  // Faster pulse, brighter
  const pulse = 0.85 + Math.sin(pulsePhase * 6) * 0.15;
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
  const pulse = 0.7 + Math.sin(pulsePhase * 4) * 0.2;
  coreMat.opacity = pulse;

  // Faster rotation
  orbGroup.rotation.y += delta * 2.0;
  orbGroup.rotation.x += delta * 0.3;
}

function updateResponding(delta) {
  // Strong glow spike that fades
  const spike = Math.max(0, 1 - stateTime / 0.8);
  coreMat.opacity = 0.6 + spike * 0.4;
  coreMat.color.copy(COLOR_CYAN).lerp(COLOR_WHITE, spike * 0.5);
  shellMat.opacity = 0.2 + spike * 0.4;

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
  coreMat.opacity = fade * 0.9;
  shellMat.opacity = fade * 0.3;
  fragmentMat.opacity = fade * 0.8;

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
```

**Step 2: Verify the file exports match the spec**

Confirm `initAssistantVisual`, `setVisualState`, and `updateAssistant` are exported.

**Step 3: Commit**

```bash
git add js/ai-visual.js
git commit -m "feat: add holographic orb visual module for voice assistant"
```

---

### Task 3: Create the HUD Mic Indicator (`css/ai-visual.css`)

**Files:**
- Create: `css/ai-visual.css`

**Step 1: Create `css/ai-visual.css`**

Small mic badge in the bottom-left corner. Glows when listening.

```css
/* ai-visual.css — Voice assistant HUD indicator */

#va-indicator {
  position: fixed;
  bottom: 20px;
  left: 20px;
  z-index: 10;
  display: flex;
  align-items: center;
  gap: 8px;
  pointer-events: none;
  opacity: 0;
  transition: opacity 0.3s;
}

#va-indicator.active {
  opacity: 1;
}

.va-mic-icon {
  width: 28px;
  height: 28px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--panel-bg);
  border: 1px solid var(--panel-border);
  border-radius: 50%;
  backdrop-filter: blur(6px);
}

#va-indicator.active .va-mic-icon {
  border-color: var(--neon-cyan);
  box-shadow: 0 0 12px rgba(0, 240, 255, 0.4), 0 0 30px rgba(0, 240, 255, 0.15);
  animation: va-pulse 1s ease-in-out infinite;
}

.va-mic-icon svg {
  width: 14px;
  height: 14px;
  fill: var(--text-dim);
  transition: fill 0.2s;
}

#va-indicator.active .va-mic-icon svg {
  fill: var(--neon-cyan);
}

.va-status-text {
  font-family: 'Share Tech Mono', monospace;
  font-size: 10px;
  letter-spacing: 1px;
  color: var(--neon-cyan);
  text-shadow: 0 0 6px rgba(0, 240, 255, 0.4);
  text-transform: uppercase;
}

@keyframes va-pulse {
  0%, 100% { box-shadow: 0 0 12px rgba(0, 240, 255, 0.4), 0 0 30px rgba(0, 240, 255, 0.15); }
  50% { box-shadow: 0 0 20px rgba(0, 240, 255, 0.6), 0 0 40px rgba(0, 240, 255, 0.25); }
}
```

**Step 2: Commit**

```bash
git add css/ai-visual.css
git commit -m "feat: add voice assistant HUD indicator styles"
```

---

### Task 4: Add HTML Elements to `newtab.html`

**Files:**
- Modify: `newtab.html:18` (add CSS link)
- Modify: `newtab.html:245` (add indicator HTML before closing `</div>` of hud-layer)

**Step 1: Add CSS link in `<head>`**

After line 18 (`<link rel="stylesheet" href="css/notes.css">`), add:

```html
  <link rel="stylesheet" href="css/ai-visual.css">
```

**Step 2: Add mic indicator HTML**

Before the closing `</div>` of `#hud-layer` (line 246), add:

```html
    <!-- Voice assistant indicator -->
    <div id="va-indicator">
      <div class="va-mic-icon">
        <svg viewBox="0 0 24 24"><path d="M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3zm-1-9c0-.55.45-1 1-1s1 .45 1 1v6c0 .55-.45 1-1 1s-1-.45-1-1V5zm6 6c0 2.76-2.24 5-5 5s-5-2.24-5-5H5c0 3.53 2.61 6.43 6 6.92V21h2v-3.08c3.39-.49 6-3.39 6-6.92h-2z"/></svg>
      </div>
      <span class="va-status-text" id="va-status"></span>
    </div>
```

**Step 3: Commit**

```bash
git add newtab.html
git commit -m "feat: add voice assistant indicator HTML and CSS link"
```

---

### Task 5: Integrate into `js/city.js` Render Loop

**Files:**
- Modify: `js/city.js:9` (add import)
- Modify: `js/city.js:519` (add update call in animate)

**Step 1: Add import at top of `city.js`**

After line 9 (`import { updateWeather } from './weather.js';`), add:

```js
import { updateAssistant } from './ai-visual.js';
```

**Step 2: Add `updateAssistant(dt)` call in the animate function**

After line 519 (`updateWeather(dt);`), add:

```js
  updateAssistant(dt);
```

**Step 3: Commit**

```bash
git add js/city.js
git commit -m "feat: hook assistant visual update into render loop"
```

---

### Task 6: Wire Everything Together in `js/main.js`

**Files:**
- Modify: `js/main.js:15` (add imports)
- Modify: `js/main.js:29-30` (init assistant after scene setup)

**Step 1: Add imports at top of `main.js`**

After line 15 (`import { initNotes } from './notes.js';`), add:

```js
import { initAssistantVisual, setVisualState } from './ai-visual.js';
import { initVoiceAssistant } from './ai-voice.js';
```

Also need to import `executeCommand` from commands.js. Add after the existing imports:

```js
import { executeCommand } from './commands.js';
```

**Step 2: Init assistant visual after scene setup**

After line 29 (`initWeather(scene, camera);`), add:

```js
  initAssistantVisual(scene);
```

**Step 3: Init voice assistant after UI init**

After line 40 (`initAudioButton();`), add:

```js
  // Voice assistant — wire speech recognition to command execution + orb visual
  const vaIndicator = document.getElementById('va-indicator');
  const vaStatus = document.getElementById('va-status');
  initVoiceAssistant(executeCommand, (state) => {
    setVisualState(state);
    // Update HUD indicator
    if (state === 'SPAWN' || state === 'LISTENING') {
      vaIndicator.classList.add('active');
      vaStatus.textContent = 'LISTENING';
    } else if (state === 'PROCESSING') {
      vaStatus.textContent = 'PROCESSING';
    } else if (state === 'RESPONDING') {
      vaStatus.textContent = 'EXECUTING';
    } else if (state === 'DESPAWN' || state === 'NONE') {
      vaIndicator.classList.remove('active');
      vaStatus.textContent = '';
    }
  });
```

**Step 4: Commit**

```bash
git add js/main.js
git commit -m "feat: wire voice assistant into main init flow"
```

---

### Task 7: Manual Verification

**Step 1: Load the extension in Chrome**

1. Go to `chrome://extensions/`
2. Click "Reload" on the NeoTab extension
3. Open a new tab

**Step 2: Test spawn/despawn**

- Hold Shift+Space → orb should spawn on left side of screen from converging fragments
- Release Shift+Space → say nothing → orb should despawn after processing
- Confirm mic indicator appears bottom-left and glows during listening

**Step 3: Test voice commands**

- Hold Shift+Space, say "add buy groceries" → should create a todo
- Hold Shift+Space, say "set timer for 5" → should start 5-minute timer
- Hold Shift+Space, say "heavy rain" → should trigger heavy rain weather
- Hold Shift+Space, say "open notes" → should toggle notes overlay
- Hold Shift+Space, say "random gibberish" → should silently despawn (no action)

**Step 4: Test edge cases**

- Rapid Shift+Space taps — should not crash or create multiple recognitions
- Hold while search input is focused — should blur input first
- Confirm no FPS drop from the orb (2 meshes + 8 fragment spheres)

**Step 5: Final commit**

If any fixes were needed during testing, commit them:

```bash
git add -A
git commit -m "fix: address voice assistant integration issues from manual testing"
```
