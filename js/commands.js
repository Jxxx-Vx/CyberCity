// commands.js — Slash command router and handlers
// Intercepts /commands from the search bar and executes actions

import { addTodo } from './todos.js';
import { toggleVisualizer, isVisualizerActive } from './audio.js';
import { togglePan } from './city.js';

const SHORTEN_API = 'https://is.gd/create.php?format=simple&url=';
const QR_API = 'https://api.qrserver.com/v1/create-qr-code/?size=200x200&color=0-240-255&bgcolor=10-10-30&data=';

// Registry of all commands
const COMMANDS = [
  { name: '/todo',      args: '<text>',  desc: 'Add a task to your mission log' },
  { name: '/pomodoro',  args: '[min]',   desc: 'Start a focus session (default 25m)' },
  { name: '/timer',     args: '<min>',   desc: 'Start a countdown timer' },
  { name: '/qr',        args: '<text>',  desc: 'Generate a QR code' },
  { name: '/shorten',   args: '<url>',   desc: 'Shorten a URL via is.gd' },
  { name: '/coinflip',  args: '',        desc: 'Flip a cyber-coin' },
  { name: '/random',    args: '[max]',   desc: 'Random number (1–max, default 100)' },
  { name: '/visualizer', args: '',       desc: 'Toggle audio visualizer' },
  { name: '/pan',        args: '',       desc: 'Toggle camera controls (orbit/zoom/pan)' },
];

/**
 * Returns matching commands for the suggestions dropdown.
 * @param {string} raw - Full input string starting with '/'
 * @returns {Array} suggestion items for rendering
 */
export function getCommandSuggestions(raw) {
  const input = raw.toLowerCase().trim();
  const parts = input.split(/\s+/);
  const cmd = parts[0];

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
  return { action: 'success', message: enabled ? 'CAMERA UNLOCKED' : 'CAMERA LOCKED' };
}

// ─── Timer engine (takes over the main clock) ────────────────────────────────

let timerInterval = null;
let timerCompleteTimeout = null;
let timerRemaining = 0;
let timerTotal = 0;
let timerLabel = '';

function startTimer(seconds, label) {
  // Clear any existing timer
  clearInterval(timerInterval);
  clearTimeout(timerCompleteTimeout);
  timerRemaining = seconds;
  timerTotal = seconds;
  timerLabel = label;

  const timeEl = document.getElementById('hud-time');
  const greetingEl = document.getElementById('hud-greeting');

  // Enter timer mode — hud.js will stop updating the clock
  document.body.classList.remove('timer-done');
  document.body.classList.add('timer-active');
  greetingEl.textContent = label === 'POMODORO' ? 'FOCUS SESSION' : 'COUNTDOWN';

  updateTimerDisplay();

  timerInterval = setInterval(() => {
    timerRemaining--;
    if (timerRemaining <= 0) {
      clearInterval(timerInterval);
      timerInterval = null;

      // Show completion state
      timeEl.textContent = 'DONE';
      document.body.classList.add('timer-done');

      // GSAP flash if available
      if (typeof gsap !== 'undefined') {
        gsap.fromTo(timeEl,
          { scale: 1.1, filter: 'brightness(2)' },
          { scale: 1, filter: 'brightness(1)', duration: 0.6, ease: 'power2.out' }
        );
      }

      // Restore clock after 3 seconds
      timerCompleteTimeout = setTimeout(() => {
        document.body.classList.remove('timer-active', 'timer-done');
        // Reset progress bar
        const fill = document.querySelector('.timer-progress-fill');
        if (fill) fill.style.width = '0%';
      }, 3000);
      return;
    }
    updateTimerDisplay();
  }, 1000);
}

function updateTimerDisplay() {
  const timeEl = document.getElementById('hud-time');
  const m = Math.floor(timerRemaining / 60);
  const s = timerRemaining % 60;
  timeEl.textContent = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;

  // Update progress bar
  const fill = document.querySelector('.timer-progress-fill');
  if (fill) {
    const pct = ((timerTotal - timerRemaining) / timerTotal) * 100;
    fill.style.width = `${pct}%`;
  }
}

function escapeHtml(str) {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
