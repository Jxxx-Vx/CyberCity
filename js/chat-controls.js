// chat-controls.js — Quick settings inside the chat window: personality tiles
// in the header, web search, and the voice drawer.
//
// These are the same settings as in the main settings panel. Every change goes
// through setSetting(), so both places always agree.

import { getSetting, setSetting, describeSetting } from './settings.js';
import { BUILTIN_PERSONALITIES, loadCustomPersonalities, personaName } from './personalities.js';
import { currentPersona, previewVoice } from './ai-voice.js';

const $ = (id) => document.getElementById(id);
const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

let hooks;                 // { onChange, openSettings }
let drawnKey = '';         // the settings the open drawer currently shows
let redrawTimer = null;
let problem = '';          // why ElevenLabs last failed

const usesElevenLabs = () => !!getSetting('elevenlabs-enabled');

export function initChatControls(handlers) {
  hooks = handlers;
  $('chat-voice').addEventListener('click', () => toggleDrawer($('chat-drawer').hidden));
  $('chat-search').addEventListener('click', () => change('groq-search', !getSetting('groq-search')));
  $('chat-drawer').addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); toggleDrawer(false); $('chat-voice').focus(); }
  });
  window.speechSynthesis?.addEventListener('voiceschanged', () => setTimeout(refreshControls, 50));
  refreshControls();
}

function change(id, value) {
  setSetting(id, value);
  drawnKey = drawerKey(); // the control being used already shows its new value
  hooks.onChange();
}

export function refreshControls() {
  renderPersonas();

  const search = !!getSetting('groq-search');
  $('chat-search').setAttribute('aria-pressed', String(search));
  $('chat-search').title = search ? 'Can search the web for current information' : 'Web search is off';

  const name = voiceName();
  $('chat-voice-name').textContent = name;
  $('chat-voice').setAttribute('aria-label', `Voice settings. Current voice: ${name}`);

  syncDrawer();
}

const DRAWER_SETTINGS = [
  'elevenlabs-enabled', 'elevenlabs-voice', 'elevenlabs-model', 'elevenlabs-speed', 'elevenlabs-stability',
  'elevenlabs-similarity', 'elevenlabs-style', 'elevenlabs-volume', 'fallback-voice', 'voice-rate', 'voice-pitch', 'voice-volume',
];
const drawerKey = () => JSON.stringify([
  DRAWER_SETTINGS.map(id => [getSetting(id), describeSetting(id).options.map(o => o.label)]),
  !!getSetting('elevenlabs-key'), problem,
]);

// Redraw the open drawer if something changed elsewhere, but never while the
// user is holding one of its controls
function syncDrawer() {
  clearTimeout(redrawTimer);
  const drawer = $('chat-drawer');
  if (drawer.hidden || drawnKey === drawerKey()) return;
  if (drawer.matches(':active')) redrawTimer = setTimeout(syncDrawer, 300);
  else renderDrawer();
}

// The voice that will actually be heard
function voiceName() {
  if (usesElevenLabs() && getSetting('elevenlabs-key')) return selected('elevenlabs-voice') || 'ElevenLabs';
  return shortVoice(selected('fallback-voice')) || 'Browser voice';
}

function selected(id) {
  const value = getSetting(id);
  return describeSetting(id).options.find(o => o.value === value)?.label;
}

// "Microsoft Zira - English (United States) (en-US)" → "Zira"
function shortVoice(label = '') {
  return label.replace(/\s*\([^)]*\)/g, '').replace(/\s+-\s+.*$/, '').replace(/^Microsoft\s+/, '').trim();
}

// ─── Personalities ──────────────────────────────────────────────────────────

function renderPersonas() {
  const bar = $('chat-personas');
  const identity = $('chat-identity');
  const active = currentPersona().id;
  const list = [...BUILTIN_PERSONALITIES, ...loadCustomPersonalities()];
  const key = JSON.stringify([active, list.map(p => [p.id, p.name])]);
  if (bar.dataset.key === key) return;
  const hadFocus = bar.contains(document.activeElement);
  bar.dataset.key = key;

  bar.replaceChildren();
  for (const { id } of list) {
    const name = personaName(id);
    const tile = el('button', 'persona-tile', name.charAt(0).toUpperCase());
    tile.type = 'button';
    tile.dataset.persona = id;
    tile.title = id === active ? name : `Talk to ${name}`;
    tile.setAttribute('aria-label', name);
    tile.setAttribute('aria-pressed', String(id === active));
    tile.addEventListener('click', () => { if (id !== active) change('va-personality', id); });
    bar.appendChild(tile);
    if (id === active) {
      bar.appendChild(identity); // name and status sit beside the active tile
      if (hadFocus) tile.focus();
    }
  }
  const add = el('button', 'persona-tile is-add', '+');
  add.type = 'button';
  add.title = 'Create a personality';
  add.setAttribute('aria-label', add.title);
  add.addEventListener('click', () => {
    hooks.openSettings('personality', '.personality-editor input');
    document.querySelector('.personality-list [title="New personality"]')?.click();
  });
  bar.appendChild(add);
}

// ─── Voice drawer ───────────────────────────────────────────────────────────

function toggleDrawer(open) {
  $('chat-drawer').hidden = !open;
  $('chat-voice').setAttribute('aria-expanded', String(open));
  if (open) renderDrawer();
}

// `err` is what went wrong with ElevenLabs, or null once it works again
export function showVoiceProblem(err) {
  problem = err ? `${explain(err)} The browser voice was used.` : '';
  syncDrawer();
}

function explain({ status, code, reason = '' }) {
  if (code === 'quota_exceeded' || code === 'insufficient_credits') {
    const [, left, needed] = reason.match(/([\d,]+) credits remaining.*?([\d,]+) credits are required/) || [];
    const numbers = needed ? ` (${left} left, ${needed} needed)` : '';
    return /API key/i.test(reason)
      ? `This ElevenLabs key has reached its credit limit${numbers}. You can raise the limit in ElevenLabs.`
      : `Your ElevenLabs account doesn't have enough credits${numbers}.`;
  }
  if (code === 'invalid_api_key' || (status === 401 && !reason)) return "ElevenLabs didn't accept the API key.";
  if (reason) return `ElevenLabs said: “${reason.length > 220 ? `${reason.slice(0, 220)}…` : reason}”`;
  if (status) return `ElevenLabs returned an error (${status}).`;
  return "ElevenLabs couldn't be reached or its audio didn't play.";
}

function renderDrawer() {
  const drawer = $('chat-drawer');
  const focusId = drawer.contains(document.activeElement) ? document.activeElement.id : '';
  const eleven = usesElevenLabs();

  const head = el('div', 'drawer-head');
  const close = el('button', 'chat-icon-btn');
  close.type = 'button';
  close.setAttribute('aria-label', 'Close voice settings');
  close.textContent = '✕';
  close.addEventListener('click', () => { toggleDrawer(false); $('chat-voice').focus(); });
  head.append(el('h2', '', 'Voice'), close);

  const engine = el('div', 'drawer-switch');
  engine.setAttribute('role', 'group');
  engine.setAttribute('aria-label', 'Voice engine');
  for (const [label, on] of [['ElevenLabs', true], ['Browser', false]]) {
    const b = el('button', '', label);
    b.type = 'button';
    b.id = `drawer-engine-${on ? 'eleven' : 'browser'}`;
    b.setAttribute('aria-pressed', String(eleven === on));
    b.addEventListener('click', () => {
      problem = '';
      change('elevenlabs-enabled', on);
      renderDrawer();
    });
    engine.appendChild(b);
  }

  const body = [head, engine];
  if (eleven && !getSetting('elevenlabs-key')) {
    body.push(note('ElevenLabs needs an API key. Until you add one, the browser voice is used.',
      'Add key', () => hooks.openSettings('voice', '[data-setting-id="elevenlabs-key"]')));
  } else if (eleven && problem) {
    body.push(note(problem));
  }

  body.push(...(eleven
    ? [
      picker('elevenlabs-voice', 'Voice'),
      link('Add or remove voices', () => hooks.openSettings('voice', '.voice-list input')),
      picker('elevenlabs-model', 'Model'),
      slider('elevenlabs-volume', 'Volume'),
      slider('elevenlabs-speed', 'Speed'),
      slider('elevenlabs-stability', 'Stability', 'Lower is more expressive'),
      slider('elevenlabs-similarity', 'Similarity', 'How closely it copies the original voice'),
      slider('elevenlabs-style', 'Style', 'Higher exaggerates the delivery'),
    ]
    : [
      picker('fallback-voice', 'Voice'),
      slider('voice-rate', 'Speed'),
      slider('voice-pitch', 'Pitch'),
      slider('voice-volume', 'Volume'),
    ]));

  const sample = el('button', 'chat-btn drawer-sample', 'Play a sample');
  sample.type = 'button';
  sample.id = 'drawer-sample';
  sample.addEventListener('click', () => {
    if (problem) { problem = ''; renderDrawer(); }
    previewVoice();
  });
  body.push(sample);

  drawer.replaceChildren(...body);
  drawnKey = drawerKey();
  if (focusId) $(focusId)?.focus();
}

function field(id, label) {
  const row = el('div', 'drawer-field');
  const title = el('label', '', label);
  title.htmlFor = `drawer-${id}`;
  row.appendChild(title);
  return row;
}

function picker(id, label) {
  const row = field(id, label);
  const select = el('select');
  select.id = `drawer-${id}`;
  const { options } = describeSetting(id);
  for (const o of options) select.appendChild(new Option(o.label, o.value));
  if (!options.length) { select.appendChild(new Option('No voices yet', '')); select.disabled = true; }
  else select.value = getSetting(id);
  select.addEventListener('change', () => {
    change(id, select.value);
    if (problem) { problem = ''; renderDrawer(); } // a new choice may work
  });
  row.appendChild(select);
  return row;
}

function slider(id, label, hint) {
  const row = field(id, label);
  const { min, max, step } = describeSetting(id);
  const input = el('input');
  Object.assign(input, { type: 'range', id: `drawer-${id}`, min, max, step });
  input.value = getSetting(id);
  const value = el('output', '', Number(input.value).toFixed(2));
  input.addEventListener('input', () => {
    value.textContent = Number(input.value).toFixed(2);
    change(id, parseFloat(input.value));
  });
  row.append(value, input);
  if (hint) row.appendChild(el('p', '', hint));
  return row;
}

function link(text, onClick) {
  const b = el('button', 'drawer-link', text);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

function note(text, action, onClick) {
  const box = el('div', 'drawer-note');
  box.appendChild(el('p', '', text));
  if (action) box.appendChild(link(action, onClick));
  return box;
}
