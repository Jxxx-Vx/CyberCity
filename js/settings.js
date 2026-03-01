// settings.js — Collapsible settings panel for visual parameters

import { getSceneRefs, setFpsLimit } from './city.js';

const STORAGE_KEY = 'neotab-settings';

const SETTINGS = [
  { id: 'bloom-strength',  label: 'Bloom',     min: 0, max: 15,  step: 0.5, default: 7 },
  { id: 'bloom-radius',    label: 'Bloom Rad',  min: 0, max: 3,   step: 0.1, default: 1.0 },
  { id: 'grain-opacity',   label: 'Grain',     min: 0, max: 1,   step: 0.05, default: 0.4 },
  { id: 'exposure',        label: 'Exposure',  min: 0.1, max: 3,  step: 0.1, default: 1.0 },
  { id: 'fog-far',         label: 'Fog Dist',  min: 500, max: 5000, step: 100, default: 2700 },
  { id: 'emissive',        label: 'Emissive',  min: 0, max: 2,   step: 0.1, default: 0.4 },
  { id: 'fps-limit',       label: 'FPS Cap',   min: 10, max: 120, step: 5, default: 30 },
  { id: 'elevenlabs-key',  label: 'ElevenLabs Key', type: 'password', default: '', placeholder: 'API key' },
  { id: 'elevenlabs-voice', label: 'EL Voice ID',   type: 'text',     default: 'dXtC3XhB9GtPusIpNtQx', placeholder: 'Voice ID' },
];

let refs = null;
let cachedSliders = null;
let cachedTexts = null;
let saveDebounceTimer = null;

export function initSettings() {
  refs = getSceneRefs();

  const toggle = document.getElementById('settings-toggle');
  const wrapper = document.getElementById('settings-wrapper');
  const container = document.getElementById('settings-sliders');

  toggle.addEventListener('click', () => {
    wrapper.classList.toggle('open');
  });

  const saved = loadSaved();

  for (const s of SETTINGS) {
    const val = saved[s.id] !== undefined ? saved[s.id] : s.default;
    const row = document.createElement('div');
    row.className = 'setting-row';

    const header = document.createElement('div');
    header.className = 'setting-header';

    const label = document.createElement('span');
    label.className = 'setting-label';
    label.textContent = s.label;

    header.appendChild(label);

    if (s.type === 'text' || s.type === 'password') {
      // Text / password input
      const input = document.createElement('input');
      input.type = s.type;
      input.className = 'setting-text';
      input.value = val;
      input.dataset.settingId = s.id;
      if (s.placeholder) input.placeholder = s.placeholder;

      input.addEventListener('input', (e) => {
        applySetting(s.id, e.target.value);
        clearTimeout(saveDebounceTimer);
        saveDebounceTimer = setTimeout(saveAll, 300);
      });

      row.appendChild(header);
      row.appendChild(input);
    } else {
      // Slider
      const value = document.createElement('span');
      value.className = 'setting-value';
      value.id = `val-${s.id}`;
      value.textContent = formatValue(s, val);
      header.appendChild(value);

      const slider = document.createElement('input');
      slider.type = 'range';
      slider.className = 'setting-slider';
      slider.min = s.min;
      slider.max = s.max;
      slider.step = s.step;
      slider.value = val;
      slider.dataset.settingId = s.id;

      slider.addEventListener('input', (e) => {
        const v = parseFloat(e.target.value);
        value.textContent = formatValue(s, v);
        applySetting(s.id, v);
        clearTimeout(saveDebounceTimer);
        saveDebounceTimer = setTimeout(saveAll, 300);
      });

      row.appendChild(header);
      row.appendChild(slider);
    }

    container.appendChild(row);
    applySetting(s.id, val);
  }

  // Cache elements for saveAll
  cachedSliders = container.querySelectorAll('.setting-slider');
  cachedTexts = container.querySelectorAll('.setting-text');
}

function formatValue(setting, val) {
  if (setting.step >= 1) return String(Math.round(val));
  if (setting.step >= 0.1) return val.toFixed(1);
  return val.toFixed(2);
}

function applySetting(id, val) {
  if (!refs) return;

  switch (id) {
    case 'bloom-strength':
      refs.bloomPass.strength = val;
      break;
    case 'bloom-radius':
      refs.bloomPass.radius = val;
      break;
    case 'grain-opacity':
      document.getElementById('grain-overlay').style.opacity = val;
      break;
    case 'exposure':
      refs.renderer.toneMappingExposure = val;
      break;
    case 'fog-far':
      refs.scene.fog.far = val;
      break;
    case 'emissive':
      for (const key of Object.keys(refs.materials)) {
        if (key.startsWith('building_')) {
          refs.materials[key].emissiveIntensity = val;
        }
      }
      break;
    case 'fps-limit':
      setFpsLimit(val);
      break;
  }
}

function loadSaved() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveAll() {
  const sliders = cachedSliders || document.querySelectorAll('.setting-slider');
  const texts = cachedTexts || document.querySelectorAll('.setting-text');
  const data = {};
  sliders.forEach(s => {
    data[s.dataset.settingId] = parseFloat(s.value);
  });
  texts.forEach(t => {
    data[t.dataset.settingId] = t.value;
  });
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch { /* ignore */ }
}

// Expose settings reader for other modules
export function getSetting(id) {
  const saved = loadSaved();
  const def = SETTINGS.find(s => s.id === id);
  return saved[id] !== undefined ? saved[id] : (def ? def.default : '');
}
