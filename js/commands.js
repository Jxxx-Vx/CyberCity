// commands.js — Slash command router and handlers
// Intercepts /commands from the search bar and executes actions

import { addTodo } from './todos.js';
import { toggleVisualizer, isVisualizerActive } from './audio.js';
import { togglePan, pauseCity, resumeCity, getSceneRefs, toggleHoverMode, setParticles, areParticlesOn, drawFrame, getSceneName, setScene, SCENES } from './city.js';
import { setWeather } from './weather.js';
import { isApocalypseActive } from './apocalypse.js';
import { pauseHUD, resumeHUD } from './hud.js';
import { pauseEffects, resumeEffects } from './effects.js';
import { pauseStocks, resumeStocks } from './stocks.js';
import { pauseCursor, resumeCursor } from './cursor.js';
import { pauseVisual, resumeVisual } from './ai-visual.js';
import { toggleNotes } from './notes.js';

const SHORTEN_API = 'https://is.gd/create.php?format=simple&url=';
const QR_API = 'https://api.qrserver.com/v1/create-qr-code/?size=200x200&color=0-240-255&bgcolor=10-10-30&data=';

// Registry of all commands
const COMMANDS = [
  { name: '/coinflip',   args: '',       desc: 'Flip a cyber-coin' },
  { name: '/color',      args: '<hex>',  desc: 'Preview a color (#hex or 0xhex)' },
  { name: '/hover',      args: '',       desc: 'Toggle building hover glow effect' },
  { name: '/notes',      args: '',       desc: 'Open / close the scratchpad' },
  { name: '/pan',        args: '',       desc: 'Toggle camera controls (orbit/zoom/pan), or spin the Earth by hand' },
  { name: '/particle',   args: '',       desc: 'Toggle particles around your cursor, in any scene' },
  { name: '/pause',      args: '',       desc: 'Freeze all animations and rendering' },
  { name: '/pomodoro',   args: '[min]',  desc: 'Start a focus session (default 25m)' },
  { name: '/qr',         args: '<text>', desc: 'Generate a QR code' },
  { name: '/random',     args: '[max]',  desc: 'Random number (1–max, default 100)' },
  { name: '/resume',     args: '',       desc: 'Resume all animations and rendering' },
  { name: '/scene',      args: '<name>', desc: 'Switch the background scene', options: [...SCENES, 'random'] },
  { name: '/shorten',    args: '<url>',  desc: 'Shorten a URL via is.gd' },
  { name: '/timer',      args: '<min>',  desc: 'Start a countdown timer' },
  { name: '/todo',       args: '<text>', desc: 'Add a task to your mission log' },
  { name: '/visualizer', args: '',       desc: 'Toggle audio visualizer' },
  { name: '/weather',    args: '<mode>', desc: 'Set weather mode', options: ['heavy rain', 'rain', 'snow', 'day', 'night', 'sunrise', 'apocalypse', 'apocalypse anarchy', 'clear'] },
];

/**
 * Returns matching commands for the suggestions dropdown.
 * @param {string} raw - Full input string starting with '/'
 * @returns {Array} suggestion items for rendering
 */
export function getCommandSuggestions(raw) {
  const input = raw.toLowerCase();
  const firstSpace = input.indexOf(' ');

  // Sub-options: command fully typed + space (e.g. "/weather " or "/weather ra")
  if (firstSpace > 0) {
    const cmd = input.slice(0, firstSpace).trim();
    const argInput = input.slice(firstSpace + 1);
    const match = COMMANDS.find(c => c.name === cmd && c.options);
    if (match) {
      return match.options
        .filter(opt => opt.startsWith(argInput))
        .map(opt => ({
          text: `${match.name} ${opt}`,
          type: 'command',
          command: `${match.name} ${opt}`,
          complete: true,
        }));
    }
  }

  // Command prefix matching
  const cmd = input.trim().split(/\s+/)[0];
  return COMMANDS
    .filter(c => c.name.startsWith(cmd))
    .map(c => ({
      text: `${c.name} ${c.args}`.trim(),
      desc: c.desc,
      type: 'command',
      command: c.name,
    }));
}

/**
 * Execute a slash command. Returns a result object for display.
 * @param {string} raw - Full input string (e.g. "/todo buy milk")
 * @returns {Promise<{action: string, message: string, html?: string}>}
 */
export async function executeCommand(raw) {
  const trimmed = raw.trim();
  const spaceIdx = trimmed.indexOf(' ');
  const cmd = (spaceIdx === -1 ? trimmed : trimmed.slice(0, spaceIdx)).toLowerCase();
  const args = spaceIdx === -1 ? '' : trimmed.slice(spaceIdx + 1).trim();

  switch (cmd) {
    case '/todo':
      return handleTodo(args);
    case '/pomodoro':
      return handlePomodoro(args);
    case '/timer':
      return handleTimer(args);
    case '/qr':
      return handleQR(args);
    case '/shorten':
      return handleShorten(args);
    case '/coinflip':
      return handleCoinflip();
    case '/random':
      return handleRandom(args);
    case '/visualizer':
      return handleVisualizer(args);
    case '/pan':
      return handlePan();
    case '/particle':
      return handleParticle(args);
    case '/hover':
      return handleHover();
    case '/notes':
      return handleNotes();
    case '/weather':
      return handleWeather(args);
    case '/scene':
      return handleScene(args);
    case '/color':
      return handleColor(args);
    case '/pause':
      return handlePause();
    case '/resume':
      return handleResume();
    default:
      return { action: 'error', message: `UNKNOWN COMMAND: ${cmd}` };
  }
}

// ─── Handlers ─────────────────────────────────────────────────────────────────

function handleTodo(args) {
  if (!args) return { action: 'error', message: 'USAGE: /todo <task description>' };
  addTodo(args);
  return { action: 'success', message: `TASK LOGGED: "${args}"` };
}

function handlePomodoro(args) {
  const minutes = parseInt(args, 10) || 25;
  startTimer(minutes * 60, 'POMODORO');
  return { action: 'success', message: `FOCUS SESSION INITIATED: ${minutes}m` };
}

function handleTimer(args) {
  const minutes = parseInt(args, 10);
  if (!minutes || minutes <= 0) return { action: 'error', message: 'USAGE: /timer <minutes>' };
  startTimer(minutes * 60, 'TIMER');
  return { action: 'success', message: `COUNTDOWN STARTED: ${minutes}m` };
}

async function handleQR(args) {
  if (!args) return { action: 'error', message: 'USAGE: /qr <text or URL>' };
  const url = QR_API + encodeURIComponent(args);
  return {
    action: 'qr',
    message: `QR GENERATED`,
    html: `<div class="cmd-qr-wrap"><img src="${url}" alt="QR Code" class="cmd-qr-img"><div class="cmd-qr-label">${escapeHtml(args)}</div></div>`,
  };
}

async function handleShorten(args) {
  if (!args) return { action: 'error', message: 'USAGE: /shorten <url>' };
  try {
    const resp = await fetch(SHORTEN_API + encodeURIComponent(args));
    if (!resp.ok) throw new Error('API error');
    const short = (await resp.text()).trim();
    return {
      action: 'success',
      message: short,
      html: `<div class="cmd-result"><span class="cmd-label">SHORT URL</span><a href="${escapeHtml(short)}" class="cmd-link">${escapeHtml(short)}</a></div>`,
    };
  } catch {
    return { action: 'error', message: 'SHORTEN FAILED — check URL format' };
  }
}

function handleCoinflip() {
  const result = Math.random() < 0.5 ? 'HEADS' : 'TAILS';
  const landClass = result === 'HEADS' ? 'land-heads' : 'land-tails';
  const resultColor = result === 'HEADS' ? 'cyan' : 'magenta';
  return {
    action: 'coinflip',
    message: result,
    html: `<div class="coinflip-container">
      <div class="coin ${landClass}">
        <div class="coin-face coin-heads"><span class="coin-symbol">◉</span><span class="coin-letter">H</span></div>
        <div class="coin-face coin-tails"><span class="coin-symbol">◎</span><span class="coin-letter">T</span></div>
      </div>
      <div class="coinflip-result ${resultColor}">${result}</div>
    </div>`,
  };
}

function handleRandom(args) {
  const max = parseInt(args, 10) || 100;
  const num = Math.floor(Math.random() * max) + 1;
  return {
    action: 'random',
    message: `${num}`,
    html: `<div class="random-container" data-final="${num}" data-max="${max}">
      <div class="random-label">RNG // 1–${max}</div>
      <div class="random-number">0</div>
      <div class="random-range">DECRYPTING...</div>
    </div>`,
  };
}

async function handleVisualizer(args) {
  if (args.toLowerCase() === 'off') {
    if (!isVisualizerActive()) {
      return { action: 'success', message: 'VISUALIZER ALREADY OFF' };
    }
  }
  return await toggleVisualizer();
}

function handlePan() {
  const enabled = togglePan();
  if (getSceneName() === 'earth') return { action: 'success', message: enabled ? 'DRAG TO SPIN THE EARTH' : 'EARTH LOCKED IN PLACE' };
  return { action: 'success', message: enabled ? 'CAMERA UNLOCKED' : 'CAMERA LOCKED' };
}

function handleParticle(args) {
  const wanted = args.toLowerCase();
  if (wanted && wanted !== 'on' && wanted !== 'off') return { action: 'error', message: 'USAGE: /particle — FOR SHAPES, TRY /scene particle_koi' };
  if (isPaused) return { action: 'error', message: 'RESUME FIRST, THEN TRY PARTICLES' };
  const on = wanted ? wanted === 'on' : !areParticlesOn();
  setParticles(on);
  return { action: 'success', message: on ? 'PARTICLES ENGAGED — MOVE YOUR CURSOR' : 'PARTICLES DISENGAGED' };
}

function handleHover() {
  if (getSceneName().startsWith('particle_')) return { action: 'error', message: 'NOTHING TO LIGHT UP HERE — THE PARTICLES ALREADY FOLLOW YOU' };
  const active = toggleHoverMode();
  return { action: 'success', message: active ? 'HOVER GLOW ENGAGED' : 'HOVER GLOW DISENGAGED' };
}

function handleNotes() {
  toggleNotes();
  return { action: 'success', message: 'SCRATCHPAD TOGGLED' };
}

function handleWeather(args) {
  if (!args) return { action: 'error', message: 'USAGE: /weather <heavy rain | rain | snow | day | night | apocalypse | clear>' };
  return setWeather(args);
}

let sceneSwitching = false;

const SCENE_GREETINGS = { city: 'CITY RESTORED', earth: 'EARTH IN VIEW', forest: 'WELCOME TO THE FOREST', tokyo: 'YOKOSO — WELCOME TO TOKYO' };
const isShape = (name) => name.startsWith('particle_');

async function handleScene(args) {
  let name = args.toLowerCase();
  if (name === 'random') {                // somewhere other than here
    const others = SCENES.filter(s => s !== getSceneName());
    name = others[Math.floor(Math.random() * others.length)];
  }
  if (!SCENES.includes(name)) return { action: 'error', message: `USAGE: /scene <${SCENES.join(' | ')} | random>` };
  if (name === getSceneName() && isShape(name)) return { action: 'success', message: `ALREADY A ${name.slice(9).toUpperCase()}` };
  if (name === getSceneName()) return { action: 'success', message: `ALREADY ${name === 'earth' ? 'AT' : 'IN'} ${name === 'tokyo' ? '' : 'THE '}${name.toUpperCase()}` };
  if (isPaused) return { action: 'error', message: 'RESUME FIRST, THEN SWITCH SCENES' };
  if (sceneSwitching) return { action: 'error', message: 'STILL SWITCHING SCENES' };
  sceneSwitching = true;
  try {
    if (isApocalypseActive()) setWeather('clear'); // it holds on to the old scene's objects
    await setScene(name);
    return { action: 'success', message: SCENE_GREETINGS[name] ?? `PARTICLES FORMED: ${name.slice(9).toUpperCase()}` };
  } catch (err) {
    console.error('[NeoTab] Could not switch scenes:', err);
    return { action: 'error', message: 'COULD NOT SWITCH SCENES' };
  } finally {
    sceneSwitching = false;
  }
}

function handleColor(args) {
  if (!args) return { action: 'error', message: 'USAGE: /color <#hex or 0xhex>' };

  // Normalize: strip 0x or # prefix, validate hex
  let hex = args.trim().replace(/^(0x|#)/i, '');
  if (!/^[0-9a-f]{3}([0-9a-f]{3})?$/i.test(hex)) {
    return { action: 'error', message: 'INVALID HEX — use #RGB, #RRGGBB, or 0xRRGGBB' };
  }
  // Expand shorthand (e.g. "f0a" → "ff00aa")
  if (hex.length === 3) {
    hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
  }

  const cssColor = `#${hex}`;
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);

  return {
    action: 'color',
    message: cssColor.toUpperCase(),
    html: `<div class="cmd-color-wrap">
      <div class="cmd-color-swatch" style="background:${cssColor}"></div>
      <div class="cmd-color-info">
        <div class="cmd-color-hex">#${hex.toUpperCase()}</div>
        <div class="cmd-color-hex">0x${hex.toUpperCase()}</div>
        <div class="cmd-color-rgb">RGB(${r}, ${g}, ${b})</div>
      </div>
    </div>`,
  };
}

let isPaused = false;
let pauseSnapshot = null;

function handlePause() {
  if (isPaused) return { action: 'success', message: 'ALREADY PAUSED' };
  if (sceneSwitching) return { action: 'error', message: 'STILL SWITCHING SCENES' };
  isPaused = true;

  // Force one render so the draw buffer has the current frame
  // (preserveDrawingBuffer is off by default, so the buffer is cleared after compositing)
  const { renderer, composer } = getSceneRefs();
  const canvas = renderer.domElement;
  drawFrame();

  // Snapshot the canvas, then fully hide it + shrink the GL framebuffer
  // so the GPU releases compositing resources and VRAM
  try {
    const img = document.createElement('img');
    img.src = canvas.toDataURL('image/png');
    img.id = 'pause-snapshot';
    img.style.cssText = 'position:absolute;top:0;left:0;width:100%;height:100%;z-index:0;pointer-events:none;';
    canvas.parentElement.appendChild(img);
    pauseSnapshot = img;
  } catch {
    // toDataURL can fail (tainted canvas, etc.) — still pause, just skip snapshot
  }

  pauseCity();
  canvas.style.display = 'none';
  renderer.setSize(1, 1);        // release GPU framebuffer memory
  composer.setSize(1, 1);         // release bloom pass framebuffers

  pauseCursor();
  pauseHUD();
  pauseEffects();
  pauseStocks();
  pauseVisual();
  document.body.classList.add('paused');
  return { action: 'success', message: 'ALL SYSTEMS FROZEN' };
}

function handleResume() {
  if (!isPaused) return { action: 'success', message: 'ALREADY RUNNING' };
  isPaused = false;
  document.body.classList.remove('paused');

  // Restore canvas size and display before resuming the render loop
  const { renderer, composer } = getSceneRefs();
  const canvas = renderer.domElement;
  canvas.style.display = '';
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setSize(w, h);
  composer.setSize(w, h);

  if (pauseSnapshot) {
    pauseSnapshot.remove();
    pauseSnapshot = null;
  }

  resumeCursor();
  resumeCity();
  resumeHUD();
  resumeEffects();
  resumeStocks();
  resumeVisual();
  return { action: 'success', message: 'ALL SYSTEMS RESUMED' };
}

// ─── Timer engine (takes over the main clock) ────────────────────────────────

let timerInterval = null;
let timerCompleteTimeout = null;
let timerRemaining = 0;
let timerTotal = 0;
let timerLabel = '';

export function getTimerState() {
  return { active: timerInterval !== null, remaining: timerRemaining, total: timerTotal, label: timerLabel };
}

export function cancelTimer() {
  if (!timerInterval) return false;
  clearInterval(timerInterval);
  clearTimeout(timerCompleteTimeout);
  timerInterval = null;
  timerRemaining = 0;
  timerTotal = 0;
  timerLabel = '';
  document.body.classList.remove('timer-active', 'timer-done');
  const fill = document.querySelector('.timer-progress-fill');
  if (fill) fill.style.width = '0%';
  return true;
}

// Cached DOM elements for timer (avoid getElementById every tick)
let timerTimeEl = null;
let timerGreetingEl = null;
let timerFillEl = null;

function startTimer(seconds, label) {
  clearInterval(timerInterval);
  clearTimeout(timerCompleteTimeout);
  timerRemaining = seconds;
  timerTotal = seconds;
  timerLabel = label;

  // Cache DOM elements once per timer session
  timerTimeEl = document.getElementById('hud-time');
  timerGreetingEl = document.getElementById('hud-greeting');
  timerFillEl = document.querySelector('.timer-progress-fill');

  document.body.classList.remove('timer-done');
  document.body.classList.add('timer-active');
  timerGreetingEl.textContent = label === 'POMODORO' ? 'FOCUS SESSION' : 'COUNTDOWN';

  updateTimerDisplay();

  timerInterval = setInterval(() => {
    timerRemaining--;
    if (timerRemaining <= 0) {
      clearInterval(timerInterval);
      timerInterval = null;

      timerTimeEl.textContent = 'DONE';
      document.body.classList.add('timer-done');

      if (typeof gsap !== 'undefined') {
        gsap.fromTo(timerTimeEl,
          { scale: 1.1, filter: 'brightness(2)' },
          { scale: 1, filter: 'brightness(1)', duration: 0.6, ease: 'power2.out' }
        );
      }

      timerCompleteTimeout = setTimeout(() => {
        document.body.classList.remove('timer-active', 'timer-done');
        if (timerFillEl) timerFillEl.style.width = '0%';
      }, 3000);
      return;
    }
    updateTimerDisplay();
  }, 1000);
}

function updateTimerDisplay() {
  const m = Math.floor(timerRemaining / 60);
  const s = timerRemaining % 60;
  timerTimeEl.textContent = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;

  if (timerFillEl) {
    const pct = ((timerTotal - timerRemaining) / timerTotal) * 100;
    timerFillEl.style.width = `${pct}%`;
  }
}

function escapeHtml(str) {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
