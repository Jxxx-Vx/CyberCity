// settings.js — Collapsible settings panel for visual parameters

import { getSceneRefs, setFpsLimit } from './city.js';

const STORAGE_KEY = 'neotab-settings';

const GROUPS = [
  { id: 'visual',  label: 'Visual' },
  { id: 'ai',      label: 'AI / Chat' },
  { id: 'personality', label: 'Personality' },
  { id: 'voice',   label: 'Voice' },
  { id: 'spotify', label: 'Spotify' },
  { id: 'visualizer', label: 'Visualizer' },
];

const SETTINGS = [
  // ── Visual ──
  { id: 'bloom-strength',  label: 'Bloom',     min: 0, max: 15,  step: 0.5, default: 7, group: 'visual' },
  { id: 'bloom-radius',    label: 'Bloom Rad',  min: 0, max: 3,   step: 0.1, default: 1.0, group: 'visual' },
  { id: 'grain-opacity',   label: 'Grain',     min: 0, max: 1,   step: 0.05, default: 0.4, group: 'visual' },
  { id: 'exposure',        label: 'Exposure',  min: 0.1, max: 3,  step: 0.1, default: 1.0, group: 'visual' },
  { id: 'fog-far',         label: 'Fog Dist',  min: 500, max: 5000, step: 100, default: 2700, group: 'visual' },
  { id: 'emissive',        label: 'Emissive',  min: 0, max: 2,   step: 0.1, default: 0.4, group: 'visual' },
  { id: 'fps-limit',       label: 'FPS Cap',   min: 10, max: 120, step: 5, default: 30, group: 'visual' },

  // ── AI / Chat ──
  { id: 'groq-enabled', label: 'Groq Chat', type: 'toggle', default: false, group: 'ai' },
  { id: 'groq-key',     label: 'Groq Key',  type: 'password', default: '', placeholder: 'API key', group: 'ai' },
  { id: 'groq-search',  label: 'VA Web Search', type: 'toggle', default: true, group: 'ai' },

  // ── Personality ──
  { id: 'va-personality', label: 'VA Personality', type: 'select', default: 'default', group: 'personality',
    getOptions() {
      return [
        { value: 'default',  label: 'Default (Neo)' },
        { value: 'sinatraa', label: 'Sinatraa' },
        { value: 'boomer',   label: 'Angry Boomer (Earl)' },
        { value: 'butler',   label: 'Butler (Jeeves)' },
        { value: 'coach',    label: 'Hype Coach' },
      ];
    }
  },

  // ── Voice ──
  { id: 'elevenlabs-enabled', label: 'ElevenLabs TTS', type: 'toggle', default: true, group: 'voice' },
  { id: 'elevenlabs-key',  label: 'ElevenLabs Key', type: 'password', default: '', placeholder: 'API key', group: 'voice' },
  { id: 'elevenlabs-voice', label: 'EL Voice',      type: 'voice-list', default: 'dXtC3XhB9GtPusIpNtQx', group: 'voice' },
  { id: 'elevenlabs-model', label: 'EL Model', type: 'select', default: 'eleven_turbo_v2', group: 'voice',
    getOptions() {
      return [
        { value: 'eleven_v4', label: 'Eleven v4' },
        { value: 'eleven_v4_turbo', label: 'Eleven v4 Turbo' },
        { value: 'eleven_turbo_v2', label: 'Turbo v2' },
        { value: 'eleven_multilingual_v2', label: 'Multilingual v2' },
        { value: 'eleven_monolingual_v1', label: 'Monolingual v1' },
      ];
    }
  },
  { id: 'elevenlabs-stability',  label: 'EL Stability',  min: 0, max: 1, step: 0.05, default: 0.6, group: 'voice' },
  { id: 'elevenlabs-similarity', label: 'EL Similarity', min: 0, max: 1, step: 0.05, default: 0.6, group: 'voice' },
  { id: 'elevenlabs-style',     label: 'EL Style',      min: 0, max: 1, step: 0.05, default: 0.4, group: 'voice' },
  { id: 'elevenlabs-speed',     label: 'EL Speed',      min: 0.5, max: 2, step: 0.05, default: 0.75, group: 'voice' },
  { id: 'fallback-voice', label: 'Fallback Voice', type: 'select', default: 'Google US English', group: 'voice',
    getOptions() {
      const voices = window.speechSynthesis?.getVoices() || [];
      return voices.map(v => ({ value: v.name, label: `${v.name} (${v.lang})` }));
    }
  },
  { id: 'voice-rate',    label: 'Voice Speed',  min: 0.5, max: 2,   step: 0.05, default: 0.85, group: 'voice' },
  { id: 'voice-pitch',   label: 'Voice Pitch',  min: 0.5, max: 2,   step: 0.05, default: 1.15, group: 'voice' },
  { id: 'voice-volume',  label: 'Voice Volume', min: 0,   max: 1,   step: 0.05, default: 0.6, group: 'voice' },

  // ── Spotify ──
  { id: 'spotify-client-id', label: 'Client ID', type: 'text', default: '', placeholder: 'Spotify App Client ID', group: 'spotify' },

  // ── Visualizer ──
  { id: 'viz-source', label: 'Audio Source', type: 'select', default: 'native', group: 'visualizer',
    getOptions() {
      return [
        { value: 'native', label: 'System Audio (Native)' },
        { value: 'display', label: 'Screen Share (Fallback)' },
      ];
    }
  },
  { id: 'viz-style', label: 'Style', type: 'select', default: 'line', group: 'visualizer',
    getOptions() {
      return [
        { value: 'line', label: 'Line Graph' },
        { value: 'bars-dense', label: 'Bars (Dense)' },
        { value: 'bars-medium', label: 'Bars (Medium)' },
        { value: 'bars-wide', label: 'Bars (Wide)' },
        { value: 'led', label: 'LED Grid' },
        { value: 'radial', label: 'Radial' },
        { value: 'fft', label: 'Full FFT' },
        { value: 'outline', label: 'Outline Bars' },
        { value: 'lumi', label: 'Lumi Bars' },
      ];
    }
  },
  { id: 'viz-3d-beams', label: '3D Beams', type: 'toggle', default: false, group: 'visualizer' },
  { id: 'viz-color', label: 'Color', type: 'select', default: 'neon-city', group: 'visualizer',
    getOptions() {
      return [
        { value: 'neon-city', label: 'Neon City' },
        { value: 'synthwave', label: 'Synthwave' },
        { value: 'vaporwave', label: 'Vaporwave' },
        { value: 'inferno', label: 'Inferno' },
        { value: 'matrix', label: 'Matrix' },
        { value: 'sunset', label: 'Sunset' },
        { value: 'aurora', label: 'Aurora' },
        { value: 'ice', label: 'Ice' },
        { value: 'rainbow', label: 'Rainbow' },
        { value: 'classic', label: 'Classic' },
      ];
    }
  },
];

let refs = null;
let cachedSliders = null;
let cachedTexts = null;
let cachedToggles = null;
let cachedSelects = null;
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

  // Render settings grouped by section
  for (const group of GROUPS) {
    const groupSettings = SETTINGS.filter(s => s.group === group.id);
    if (!groupSettings.length) continue;

    // Section wrapper
    const section = document.createElement('div');
    section.className = 'settings-section collapsed';
    section.dataset.group = group.id;

    // Collapsible section header
    const header = document.createElement('div');
    header.className = 'settings-section-title';
    header.innerHTML = `<span>${group.label}</span><span class="settings-section-chevron">&#9662;</span>`;
    header.addEventListener('click', () => {
      section.classList.toggle('collapsed');
    });
    section.appendChild(header);

    // Section content
    const content = document.createElement('div');
    content.className = 'settings-section-content';

    for (const s of groupSettings) {
      const val = saved[s.id] !== undefined ? saved[s.id] : s.default;
      const row = document.createElement('div');
      row.className = 'setting-row';

      const rowHeader = document.createElement('div');
      rowHeader.className = 'setting-header';

      const label = document.createElement('span');
      label.className = 'setting-label';
      label.textContent = s.label;

      rowHeader.appendChild(label);

      if (s.type === 'toggle') {
        const toggleLabel = document.createElement('label');
        toggleLabel.className = 'setting-toggle';

        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.className = 'setting-checkbox';
        checkbox.checked = !!val;
        checkbox.dataset.settingId = s.id;

        const track = document.createElement('span');
        track.className = 'toggle-track';

        toggleLabel.appendChild(checkbox);
        toggleLabel.appendChild(track);

        checkbox.addEventListener('change', (e) => {
          applySetting(s.id, e.target.checked);
          clearTimeout(saveDebounceTimer);
          saveDebounceTimer = setTimeout(saveAll, 300);
        });

        rowHeader.appendChild(toggleLabel);
        row.appendChild(rowHeader);
      } else if (s.type === 'text' || s.type === 'password') {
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

        row.appendChild(rowHeader);
        row.appendChild(input);
      } else if (s.type === 'select') {
        const select = document.createElement('select');
        select.className = 'setting-select';
        select.dataset.settingId = s.id;

        const populate = () => {
          const opts = s.getOptions ? s.getOptions() : [];
          select.innerHTML = '';
          for (const o of opts) {
            const opt = document.createElement('option');
            opt.value = o.value;
            opt.textContent = o.label;
            select.appendChild(opt);
          }
          const sv = saved[s.id] !== undefined ? saved[s.id] : s.default;
          if ([...select.options].some(o => o.value === sv)) select.value = sv;
        };
        populate();

        if (s.id === 'fallback-voice' && window.speechSynthesis) {
          window.speechSynthesis.addEventListener('voiceschanged', populate);
        }

        select.addEventListener('change', (e) => {
          applySetting(s.id, e.target.value);
          clearTimeout(saveDebounceTimer);
          saveDebounceTimer = setTimeout(saveAll, 300);
        });

        row.appendChild(rowHeader);
        row.appendChild(select);
      } else if (s.type === 'voice-list') {
        row.appendChild(rowHeader);
        row.appendChild(buildVoiceList(s, val));
      } else {
        // Slider
        const value = document.createElement('span');
        value.className = 'setting-value';
        value.id = `val-${s.id}`;
        value.textContent = formatValue(s, val);
        rowHeader.appendChild(value);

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

        row.appendChild(rowHeader);
        row.appendChild(slider);
      }

      content.appendChild(row);
      applySetting(s.id, val);
    }

    section.appendChild(content);
    container.appendChild(section);
  }

  // Cache elements for saveAll
  cachedSliders = container.querySelectorAll('.setting-slider');
  cachedTexts = container.querySelectorAll('.setting-text');
  cachedToggles = container.querySelectorAll('.setting-checkbox');
  cachedSelects = container.querySelectorAll('.setting-select');
}

// ─── Saved ElevenLabs voices ─────────────────────────────────────────────────
// The list of {name, id} pairs lives under its own key; the selected voice's ID
// is stored as the normal 'elevenlabs-voice' setting, which ai-voice.js reads.

const VOICES_KEY = 'neotab-el-voices';

function loadVoices(currentId) {
  try {
    const list = JSON.parse(localStorage.getItem(VOICES_KEY) || 'null');
    if (Array.isArray(list)) return list;
  } catch { /* fall through */ }
  // First run: seed with whatever voice ID was already in use
  return currentId ? [{ name: 'Default', id: currentId }] : [];
}

function saveVoices(list) {
  try { localStorage.setItem(VOICES_KEY, JSON.stringify(list)); } catch { /* ignore */ }
}

function buildVoiceList(s, currentId) {
  let voices = loadVoices(currentId);
  saveVoices(voices);

  const wrap = document.createElement('div');
  wrap.className = 'voice-list';

  // Picker row: dropdown + delete
  const pickRow = document.createElement('div');
  pickRow.className = 'voice-row';

  const select = document.createElement('select');
  select.className = 'setting-select'; // picked up by saveAll like any select
  select.dataset.settingId = s.id;

  const delBtn = document.createElement('button');
  delBtn.className = 'voice-btn';
  delBtn.type = 'button';
  delBtn.textContent = '✕';
  delBtn.title = 'Remove selected voice';

  pickRow.append(select, delBtn);

  // Add row: name + ID + add
  const addRow = document.createElement('div');
  addRow.className = 'voice-row';

  const nameInput = document.createElement('input');
  nameInput.className = 'setting-text'; // no settingId, so saveAll skips it
  nameInput.placeholder = 'Name';

  const idInput = document.createElement('input');
  idInput.className = 'setting-text';
  idInput.placeholder = 'Voice ID';

  const addBtn = document.createElement('button');
  addBtn.className = 'voice-btn';
  addBtn.type = 'button';
  addBtn.textContent = '+';
  addBtn.title = 'Save voice';

  addRow.append(nameInput, idInput, addBtn);

  const render = (selectedId) => {
    select.innerHTML = '';
    for (const v of voices) {
      const opt = document.createElement('option');
      opt.value = v.id;
      opt.textContent = v.name;
      select.appendChild(opt);
    }
    if (voices.some(v => v.id === selectedId)) select.value = selectedId;
    delBtn.disabled = voices.length === 0;
  };

  const commit = () => {
    clearTimeout(saveDebounceTimer);
    saveAll();
  };

  select.addEventListener('change', commit);

  addBtn.addEventListener('click', () => {
    const id = idInput.value.trim();
    if (!id) { idInput.focus(); return; }
    const name = nameInput.value.trim() || id;
    const existing = voices.find(v => v.id === id);
    if (existing) existing.name = name; // same ID → rename instead of duplicating
    else voices.push({ name, id });
    saveVoices(voices);
    render(id);
    commit();
    nameInput.value = '';
    idInput.value = '';
  });

  // Enter in either field saves
  for (const input of [nameInput, idInput]) {
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); addBtn.click(); }
    });
  }

  delBtn.addEventListener('click', () => {
    const id = select.value;
    if (!id) return;
    voices = voices.filter(v => v.id !== id);
    saveVoices(voices);
    render(voices[0]?.id);
    commit();
  });

  render(currentId);
  wrap.append(pickRow, addRow);
  return wrap;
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
  const toggles = cachedToggles || document.querySelectorAll('.setting-checkbox');
  const data = {};
  sliders.forEach(s => {
    data[s.dataset.settingId] = parseFloat(s.value);
  });
  texts.forEach(t => {
    if (t.dataset.settingId) data[t.dataset.settingId] = t.value;
  });
  toggles.forEach(t => {
    data[t.dataset.settingId] = t.checked;
  });
  const selects = cachedSelects || document.querySelectorAll('.setting-select');
  selects.forEach(s => {
    data[s.dataset.settingId] = s.value;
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
