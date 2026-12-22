// personalities.js — VA personality list: built-ins (same for everyone) plus
// personalities the user creates in Settings → Personality (stored only in
// this browser's localStorage, never shipped with the extension).

const STORAGE_KEY = 'neotab-personalities';

// Prompts for these live in ai-voice.js
export const BUILTIN_PERSONALITIES = [
  { id: 'default', name: 'Default (Neo)' },
  { id: 'boomer',  name: 'Angry Boomer (Earl)' },
  { id: 'butler',  name: 'Butler (Jeeves)' },
  { id: 'coach',   name: 'Hype Coach' },
];

// The character's own name, as shown in the chat window
const PERSONA_NAMES = { default: 'Neo', boomer: 'Earl', butler: 'Jeeves', coach: 'Coach' };

export function personaName(id) {
  return PERSONA_NAMES[id] || findCustomPersonality(id)?.name || PERSONA_NAMES.default;
}

export const MAX_DESCRIPTION_LENGTH = 3000; // keeps each request well inside Groq's free-tier token budget

// [{ id: 'custom-<timestamp>', name, description }]
export function loadCustomPersonalities() {
  try {
    const list = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    return Array.isArray(list)
      ? list.filter(p => p && typeof p.id === 'string' && p.name && p.description)
      : [];
  } catch {
    return [];
  }
}

export function saveCustomPersonalities(list) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(list)); } catch { /* ignore */ }
}

export function findCustomPersonality(id) {
  return loadCustomPersonalities().find(p => p.id === id) || null;
}

export function isBuiltinPersonality(id) {
  return BUILTIN_PERSONALITIES.some(p => p.id === id);
}

// ─── Private personalities file ──────────────────────────────────────────────
// If the extension folder contains personalities.local.json (git-ignored, so it
// only exists on the machine where you put it), its entries are added to the
// user's own personalities, exactly as if they were created in the editor.
// Format: [{ "name": "...", "description": "..." }]
// Each name is imported once: delete it in the editor and it stays deleted.

const LOCAL_FILE = 'personalities.local.json';
const IMPORTED_KEY = 'neotab-personalities-imported';

export async function importLocalPersonalities() {
  let entries;
  try {
    const res = await fetch(LOCAL_FILE, { cache: 'no-store' });
    if (!res.ok) return 0;
    entries = await res.json();
  } catch {
    return 0; // no file on this install — the normal case
  }
  if (!Array.isArray(entries)) return 0;

  let imported;
  try { imported = new Set(JSON.parse(localStorage.getItem(IMPORTED_KEY) || '[]')); }
  catch { imported = new Set(); }

  const customs = loadCustomPersonalities();
  let added = 0;
  for (const entry of entries) {
    const name = String(entry?.name ?? '').trim().slice(0, 40);
    const description = String(entry?.description ?? '').trim().slice(0, MAX_DESCRIPTION_LENGTH);
    if (!name || !description || imported.has(name)) continue;
    imported.add(name);
    if (customs.some(c => c.name === name)) continue; // already made one by hand
    customs.push({ id: `custom-${Date.now()}-${added}`, name, description });
    added++;
  }

  try { localStorage.setItem(IMPORTED_KEY, JSON.stringify([...imported])); } catch { /* ignore */ }
  if (added) {
    saveCustomPersonalities(customs);
    window.dispatchEvent(new CustomEvent('personalities-changed'));
  }
  return added;
}
