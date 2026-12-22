// va-chat.js — The assistant's chat window.
//
// Draws whatever is in chat-store.js and passes what the user does to
// ai-voice.js. It keeps no copy of the conversation itself, so a new tab, a
// second open tab and a reload all show the same thing.

import { getSetting } from './settings.js';
import { initChatControls, refreshControls, showVoiceProblem } from './chat-controls.js';
import { renderMarkdown } from './markdown.js';
import { loadMessages, replaceMessages, CHAT_STORAGE_KEY } from './chat-store.js';
import {
  connectChat, sendTyped, retryMessage, stopCurrent, speakMessage,
  toggleMic, currentPersona, llmReady, voiceAvailable,
} from './ai-voice.js';

const LAYOUT_KEY = 'neotab-chat-layout';
const READ_ALOUD_KEY = 'neotab-chat-read-aloud';
const GROQ_KEYS_URL = 'https://console.groq.com/keys';
const SLOW_REPLY_MS = 6000;
const OPEN_MS = 440;
const CLOSE_MS = 340;          // the panel hides after this long, see va-chat.css

const $ = (id) => document.getElementById(id);
const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
const button = (label, onClick, className = 'chat-btn') => {
  const b = el('button', className, label);
  b.type = 'button';
  b.addEventListener('click', () => onClick(b));
  return b;
};

let panel, scroller, log, live, input;
let activity = { state: 'ready', mic: false };
let interim = '';
let stick = true;            // follow new messages unless the user scrolled up
let cleared = null;          // the last conversation, while "New chat" can be undone
let slowTimer = null;
let moves = [];              // running open/close animations
const drawn = new Map();     // message id -> { node, key }

const isOpen = () => document.body.classList.contains('va-chat-layout');

function readPref(key) { try { return localStorage.getItem(key) === 'on'; } catch { return false; } }
function savePref(key, on) { try { localStorage.setItem(key, on ? 'on' : 'off'); } catch { /* ignore */ } }

export function initChat() {
  panel = $('va-chat-panel');
  scroller = $('chat-scroll');
  log = $('chat-log');
  live = $('chat-live');
  input = $('chat-input');

  wireHeader();
  initChatControls({ onChange: refreshSettings, openSettings });
  wireComposer();
  wireScrolling();
  log.addEventListener('click', copyCode);

  connectChat({
    onChange: render,
    onActivity: showActivity,
    onInterim: (text) => { interim = text; renderLive(); },
    onVoiceProblem: showVoiceProblem,
    isOpen,
    readAloud: () => isOpen() && readPref(READ_ALOUD_KEY),
  });

  // Another tab changed the conversation
  window.addEventListener('storage', (e) => {
    if (e.key === CHAT_STORAGE_KEY || e.key === null) render();
    refreshSettings();
  });
  // Settings are saved a moment after the control changes
  let refreshTimer = null;
  for (const type of ['change', 'input', 'click']) {
    $('settings-wrapper').addEventListener(type, () => {
      clearTimeout(refreshTimer);
      refreshTimer = setTimeout(refreshSettings, 400);
    });
  }
  window.addEventListener('personalities-changed', refreshSettings);

  showPersona();
  render();
  applyLayout(readPref(LAYOUT_KEY)); // no slide: this is part of the dashboard's own reveal
}

function refreshSettings() {
  showPersona();
  refreshControls();
  renderEmpty();
}

// ─── Window ─────────────────────────────────────────────────────────────────

function setOpen(open) {
  document.body.classList.add('va-chat-toggled');
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) applyLayout(open);
  else slideLayout(open);
}

// Switches the layout at once, then plays everything that moved from where it
// was on screen to its new place. Only transforms animate, and starting from the
// current position lets a second click turn the movement around halfway.
function slideLayout(open) {
  const center = $('hud-center');
  const lines = [...center.children];
  const all = [panel, $('hud-toolbar'), center, $('visualizer-container'), $('va-orb'), ...lines].filter(Boolean);
  const measure = () => new Map(all.map(node => [node, node.getBoundingClientRect()]));

  const from = measure();
  moves.forEach(m => m.cancel());
  moves = [];
  applyLayout(open);
  const to = measure();

  const shift = (node) => {
    const a = from.get(node), b = to.get(node);
    return { x: a.x - b.x + (a.width - b.width) / 2, y: a.y - b.y + (a.height - b.height) / 2 };
  };
  const column = shift(center);
  for (const node of all) {
    const a = from.get(node), b = to.get(node);
    if (!a.width || !a.height || !b.width || !b.height) continue; // not on screen
    let { x, y } = shift(node);
    let scale = `${a.width / b.width} ${a.height / b.height}`;
    if (lines.includes(node)) { x -= column.x; y -= column.y; } // the column carries its lines
    else if (node === $('hud-toolbar')) { x = a.x - b.x; y = a.y - b.y; scale = '1'; }
    else if (node === center || node === panel) scale = '1';
    else if (node.id === 'va-orb') { x += (a.width - b.width) / 2; y += (a.height - b.height) / 2; } // scales around its corner
    moves.push(node.animate(
      { translate: [`${x}px ${y}px`, '0px 0px'], scale: [scale, '1'] },
      { duration: open ? OPEN_MS : CLOSE_MS, easing: 'cubic-bezier(.4, 0, .15, 1)' },
    ));
  }
}

function applyLayout(open) {
  if (!open && panel.contains(document.activeElement)) document.activeElement.blur();
  document.body.classList.toggle('va-chat-layout', open);
  panel.inert = !open;
  panel.setAttribute('aria-hidden', String(!open));
  $('va-layout-toggle').setAttribute('aria-pressed', String(open));
  savePref(LAYOUT_KEY, open);
  window.dispatchEvent(new Event('chat-layout')); // the scene moves over to the free part of the screen
  if (!open) return;
  resizeInput();
  scrollToEnd();
  input.focus({ preventScroll: true });
}

function wireHeader() {
  $('va-layout-toggle').addEventListener('click', () => setOpen(!isOpen()));
  $('chat-close').addEventListener('click', () => setOpen(false));
  $('chat-new').addEventListener('click', () => {
    stopCurrent();
    const list = loadMessages();
    if (list.length) cleared = list;
    replaceMessages([]);
    render();
    input.focus();
  });

  const readAloud = $('chat-read-aloud');
  const show = () => {
    const on = readPref(READ_ALOUD_KEY);
    readAloud.setAttribute('aria-pressed', String(on));
    readAloud.title = on ? 'Typed messages get a spoken reply too' : 'Typed messages get a silent reply';
  };
  readAloud.addEventListener('click', () => {
    const on = !readPref(READ_ALOUD_KEY);
    savePref(READ_ALOUD_KEY, on);
    if (!on && activity.state === 'speaking') stopCurrent();
    show();
  });
  show();
}

function showPersona() {
  const { id, name } = currentPersona();
  panel.dataset.persona = id;
  $('chat-name').textContent = name;
  input.placeholder = `Message ${name}`;
  updateMic();
}

// Opens the main settings panel at one section, on one control
function openSettings(group = 'ai', focus = '[data-setting-id="groq-key"]') {
  const wrapper = $('settings-wrapper');
  wrapper.classList.add('open');
  const section = wrapper.querySelector(`.settings-section[data-group="${group}"]`);
  section?.classList.remove('collapsed');
  setTimeout(() => {
    section?.scrollIntoView({ block: 'nearest' });
    section?.querySelector(focus)?.focus();
  }, 250);
}

// ─── Composer ───────────────────────────────────────────────────────────────

const isBusy = () => activity.state === 'thinking' || activity.state === 'waiting';

function send(text) {
  if (!sendTyped(text)) return false;
  cleared = null;
  stick = true;
  render();
  return true;
}

function wireComposer() {
  const submit = () => {
    if (!input.value.trim() || !send(input.value)) return; // keep the draft while busy
    input.value = '';
    resizeInput();
  };
  $('chat-form').addEventListener('submit', (e) => {
    e.preventDefault();
    if (isBusy() || (activity.state === 'speaking' && !input.value.trim())) stopCurrent();
    else submit();
    input.focus();
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); }
  });
  input.addEventListener('input', resizeInput);
  $('chat-mic').addEventListener('click', toggleMic);

  panel.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && (isBusy() || activity.state === 'speaking')) { e.preventDefault(); stopCurrent(); }
    // Typing anywhere in the window goes to the message box
    else if (e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey
      && !e.target.closest('input, select, textarea')) input.focus();
  });
}

function resizeInput() {
  input.style.height = 'auto';
  input.style.height = `${Math.min(input.scrollHeight, 200)}px`;
  updateSend();
}

function updateSend() {
  const sendBtn = $('chat-send');
  const empty = !input.value.trim();
  const stop = isBusy() || (activity.state === 'speaking' && empty);
  sendBtn.classList.toggle('is-stop', stop);
  sendBtn.disabled = !stop && empty;
  sendBtn.title = stop ? 'Stop (Esc)' : 'Send (Enter)';
  sendBtn.setAttribute('aria-label', stop ? 'Stop' : 'Send message');
}

function updateMic() {
  const mic = $('chat-mic');
  const label = !voiceAvailable() ? "This browser doesn't support voice input"
    : activity.mic ? 'Turn off the microphone' : `Talk to ${currentPersona().name}`;
  mic.disabled = !voiceAvailable();
  mic.setAttribute('aria-pressed', String(activity.mic));
  mic.setAttribute('aria-label', label);
  mic.title = label;
}

// ─── Status ─────────────────────────────────────────────────────────────────

const STATUS = {
  ready: 'Ready',
  starting: 'Turning on the mic',
  listening: 'Listening',
  thinking: 'Thinking',
  waiting: 'Waiting for Groq',
  speaking: 'Speaking',
};

function showActivity(next) {
  const wasBusy = isBusy();
  activity = next;
  const status = $('chat-status');
  status.dataset.state = next.state;
  status.textContent = STATUS[next.state];
  panel.dataset.state = next.state;
  updateSend();
  updateMic();
  if (isBusy() !== wasBusy || next.state === 'waiting') renderLive();
}

// What is happening right now, below the saved messages: words being spoken
// into the mic, or the reply being worked on
function renderLive() {
  clearTimeout(slowTimer);
  live.replaceChildren();
  if (interim) {
    const ghost = el('div', 'msg user is-interim');
    ghost.appendChild(el('div', 'msg-text', interim));
    live.appendChild(ghost);
  }
  if (isBusy()) {
    const row = el('div', 'msg-thinking');
    const label = el('span', 'msg-thinking-label', activity.state === 'waiting' ? "Groq's free limit was reached. Continuing in a few seconds." : '');
    row.append(el('i'), el('i'), el('i'), label);
    live.appendChild(row);
    if (activity.state === 'thinking') {
      slowTimer = setTimeout(() => {
        label.textContent = getSetting('groq-search') ? 'Still working, probably searching the web' : 'Still working';
      }, SLOW_REPLY_MS);
    }
  }
  renderEmpty();
  if (stick) scrollToEnd();
}

// ─── Messages ───────────────────────────────────────────────────────────────

function render() {
  const messages = loadMessages();
  if (messages.length) cleared = null;
  const ids = new Set(messages.map(m => m.id));
  for (const [id, { node }] of drawn) if (!ids.has(id)) { node.remove(); drawn.delete(id); }

  const firstDraw = !drawn.size;
  let position = log.firstChild;
  messages.forEach((m, i) => {
    const previous = messages[i - 1];
    const showName = previous?.role !== 'assistant' || (previous.persona || 'default') !== (m.persona || 'default');
    const isLast = i === messages.length - 1;
    const key = JSON.stringify([m, showName, isLast && !!m.cut]);
    let entry = drawn.get(m.id);
    if (entry?.key !== key) {
      const node = messageNode(m, { showName, isLast });
      if (entry) {
        if (position === entry.node) position = node;
        entry.node.replaceWith(node);
      } else if (!firstDraw) node.classList.add('is-new');
      entry = { node, key };
      drawn.set(m.id, entry);
    }
    if (entry.node === position) position = position.nextSibling;
    else log.insertBefore(entry.node, position);
  });

  renderEmpty();
  if (stick) scrollToEnd();
}

function messageNode(m, context) {
  if (m.role === 'divider') {
    const divider = el('div', 'msg-divider');
    divider.appendChild(el('span', '', m.text));
    divider.title = "The assistant doesn't remember anything above this line";
    return divider;
  }
  if (m.role === 'notice') return noticeNode(m);
  return m.role === 'user' ? userNode(m) : assistantNode(m, context);
}

function userNode(m) {
  const node = el('article', 'msg user');
  node.setAttribute('aria-label', 'You');
  node.appendChild(el('div', 'msg-text', m.text));
  if (m.failed) node.appendChild(failureNode(m));
  else node.appendChild(toolsNode(m, [copyButton(m.text)]));
  return node;
}

function assistantNode(m, { showName, isLast }) {
  const node = el('article', 'msg assistant');
  node.dataset.persona = m.persona || 'default';
  node.setAttribute('aria-label', m.name || 'Assistant');
  if (showName) node.appendChild(el('div', 'msg-name', m.name));
  if (m.text) {
    const body = el('div', 'msg-body');
    body.appendChild(renderMarkdown(m.text));
    node.appendChild(body);
  }
  if (m.actions?.length) {
    const list = el('ul', 'msg-actions');
    for (const a of m.actions) {
      const item = el('li');
      item.dataset.state = a.state;
      item.appendChild(el('code', '', a.cmd));
      if (a.result) item.appendChild(el('span', '', sentenceCase(a.result)));
      list.appendChild(item);
    }
    node.appendChild(list);
  }
  if (m.cut && isLast) {
    node.appendChild(button('Continue the reply', () => send('Continue exactly where you stopped.')));
  }
  if (m.text) node.appendChild(toolsNode(m, [copyButton(m.text), button('Listen', () => speakMessage(m.id), 'msg-tool')]));
  return node;
}

// Dashboard results are written in terminal capitals; calmer in a conversation
function sentenceCase(text) {
  if (/[a-z]/.test(text.replace(/"[^"]*"|\d+m\b/g, ''))) return text;
  const lower = text.replace(/"[^"]*"|[^"]+/g, part => (part.startsWith('"') ? part : part.toLowerCase()));
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

function toolsNode(m, buttons) {
  const tools = el('div', 'msg-tools');
  const date = new Date(m.at);
  const today = date.toDateString() === new Date().toDateString();
  const time = el('time', '', date.toLocaleString([], {
    hour: 'numeric', minute: '2-digit', ...(!today && { month: 'short', day: 'numeric' }),
  }));
  tools.append(...buttons, time);
  return tools;
}

// ─── Problems ───────────────────────────────────────────────────────────────

function waitText(seconds) {
  if (!seconds) return 'Wait a minute, then try again.';
  if (seconds < 90) return `Try again in ${seconds} seconds.`;
  const minutes = Math.ceil(seconds / 60);
  return minutes < 90 ? `Try again in ${minutes} minutes.` : `Try again in about ${Math.round(minutes / 60)} hours.`;
}

const FAILURES = {
  setup: () => 'Chat needs a free Groq API key. Turn on Groq Chat in settings and paste it there. Commands such as /weather snow work without one.',
  auth: () => "Groq didn't accept your API key. Check it in settings.",
  rate: (m) => `You've reached Groq's free limit. ${waitText(m.wait)}`,
  toolong: () => "This conversation is too long for Groq's free plan. Start a new chat or send a shorter message.",
  rejected: (m) => `Groq rejected the message${m.detail ? `: ${m.detail}` : '.'}`,
  server: () => 'Groq is having problems. Try again in a moment.',
  network: () => "Couldn't reach Groq. Check your internet connection.",
  timeout: () => 'Groq took too long to answer.',
  empty: () => 'Groq sent back an empty reply.',
  stopped: () => 'Stopped.',
  interrupted: () => 'The tab was closed before the reply arrived.',
};

function failureNode(m) {
  const box = el('div', 'msg-failure');
  if (m.failed === 'stopped') box.classList.add('is-quiet');
  box.appendChild(el('p', '', (FAILURES[m.failed] || FAILURES.server)(m)));
  const row = el('div', 'chat-btn-row');
  if (m.failed === 'setup' || m.failed === 'auth') row.appendChild(button('Open settings', () => openSettings()));
  if (m.failed === 'setup') row.appendChild(keyLink());
  row.appendChild(button('Try again', () => { stick = true; retryMessage(m.id); }));
  box.appendChild(row);
  return box;
}

function keyLink() {
  const link = el('a', 'chat-btn', 'Get a free key');
  link.href = GROQ_KEYS_URL;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  return link;
}

const NOTICES = {
  'not-allowed': 'The microphone is blocked. Allow it from the icon in the address bar, then try again. You can keep typing here.',
  'audio-capture': 'No microphone was found. Connect one and try again. You can keep typing here.',
  network: 'Voice input needs an internet connection. You can keep typing here.',
};
NOTICES['service-not-allowed'] = NOTICES['not-allowed'];

function noticeNode(m) {
  const node = el('div', 'msg-failure is-notice');
  node.appendChild(el('p', '', NOTICES[m.kind] || 'Voice input stopped working. Turn the mic on again to retry.'));
  return node;
}

// ─── Empty chat ─────────────────────────────────────────────────────────────

function renderEmpty() {
  const empty = $('chat-empty');
  const show = !loadMessages().length && !interim && !isBusy();
  empty.hidden = !show;
  if (!show) return;

  const ready = llmReady();
  const suggestions = ready
    ? [
      ...(getSetting('groq-search') ? ["What's in the news today?"] : ['Teach me something surprising']),
      'Help me plan my day around my to-do list',
      'Start a 25 minute focus session',
      'Make it snow',
    ]
    : ['/weather snow', '/pomodoro 25', '/coinflip'];

  empty.replaceChildren(
    el('h2', '', ready ? 'What are we doing?' : 'Set up chat'),
    el('p', '', ready
      ? 'Ask a question, or tell me to change something on the dashboard.'
      : 'Chat runs on Groq, which is free. Get an API key, then turn on Groq Chat in settings and paste it there. Dashboard commands already work.'),
  );
  if (!ready) {
    const row = el('div', 'chat-btn-row');
    row.append(keyLink(), button('Open settings', () => openSettings()));
    empty.appendChild(row);
  }
  const list = el('div', 'chat-suggestions');
  suggestions.forEach(s => list.appendChild(button(s, () => { send(s); input.focus(); }, 'chat-suggestion')));
  empty.appendChild(list);

  if (cleared) {
    const undo = el('div', 'chat-undo');
    undo.append(el('span', '', 'Chat cleared.'), button('Undo', () => {
      replaceMessages(cleared);
      cleared = null;
      stick = true;
      render();
      input.focus();
    }));
    empty.appendChild(undo);
  }
}

// ─── Scrolling and copying ──────────────────────────────────────────────────

// An empty chat has nothing to follow: show its heading instead
function scrollToEnd() { scroller.scrollTop = $('chat-empty').hidden ? scroller.scrollHeight : 0; }

function wireScrolling() {
  const toBottom = $('chat-to-bottom');
  scroller.addEventListener('scroll', () => {
    stick = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 60;
    toBottom.hidden = stick;
  });
  toBottom.addEventListener('click', () => { stick = true; scrollToEnd(); input.focus(); });
  // Keep the newest message in view when the window or the message box resizes
  new ResizeObserver(() => { if (stick) scrollToEnd(); }).observe(scroller);
}

async function copyText(text, b) {
  const label = b.textContent;
  try { await navigator.clipboard.writeText(text); b.textContent = 'Copied'; }
  catch { b.textContent = "Couldn't copy"; }
  b.disabled = true;
  setTimeout(() => { b.textContent = label; b.disabled = false; }, 1500);
}

const copyButton = (text) => button('Copy', b => copyText(text, b), 'msg-tool');

function copyCode(e) {
  const b = e.target.closest('.md-code-copy');
  if (b) copyText(b.closest('.md-code').querySelector('code').textContent, b);
}
