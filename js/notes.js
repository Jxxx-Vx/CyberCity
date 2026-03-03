// notes.js — Persistent cyberpunk scratchpad overlay with tabs

const STORAGE_KEY = 'neotab-notes';

let overlayEl = null;
let textareaEl = null;
let tabsEl = null;
let tabsLeftBtn = null;
let tabsRightBtn = null;
let saveTimeout = null;

// Tab state: { tabs: [{ id, name, content }], activeTab: id }
let state = null;

function defaultState() {
  const id = Date.now();
  return { tabs: [{ id, name: 'Tab 1', content: '' }], activeTab: id };
}

function migrateOldNotes() {
  // Migrate from old single-note format to tabbed format
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && parsed.tabs) return parsed; // already migrated
  } catch { /* not JSON — old plain text format */ }

  // Old format: plain string
  try {
    const oldContent = localStorage.getItem(STORAGE_KEY) || '';
    const id = Date.now();
    return { tabs: [{ id, name: 'Tab 1', content: oldContent }], activeTab: id };
  } catch {
    return null;
  }
}

function loadState() {
  const migrated = migrateOldNotes();
  return migrated || defaultState();
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch { /* ignore */ }
}

function getActiveTab() {
  return state.tabs.find(t => t.id === state.activeTab) || state.tabs[0];
}

export function getTabList() {
  return state.tabs.map(t => ({ id: t.id, name: t.name }));
}

export function initNotes() {
  overlayEl = document.getElementById('notes-overlay');
  textareaEl = document.getElementById('notes-textarea');
  tabsEl = document.getElementById('notes-tabs');
  tabsLeftBtn = document.getElementById('notes-tabs-left');
  tabsRightBtn = document.getElementById('notes-tabs-right');
  if (!overlayEl || !textareaEl || !tabsEl) return;

  // Horizontal scroll with mouse wheel
  tabsEl.addEventListener('wheel', (e) => {
    if (Math.abs(e.deltaY) > 0) {
      e.preventDefault();
      tabsEl.scrollLeft += e.deltaY;
      updateTabArrows();
    }
  }, { passive: false });

  // Scroll arrow buttons
  tabsLeftBtn?.addEventListener('click', () => {
    tabsEl.scrollLeft -= 100;
    setTimeout(updateTabArrows, 200);
  });
  tabsRightBtn?.addEventListener('click', () => {
    tabsEl.scrollLeft += 100;
    setTimeout(updateTabArrows, 200);
  });

  // Update arrows on scroll
  tabsEl.addEventListener('scroll', updateTabArrows);

  state = loadState();

  // Load active tab content
  textareaEl.value = getActiveTab().content;

  // Auto-save on input (debounced)
  textareaEl.addEventListener('input', () => {
    getActiveTab().content = textareaEl.value;
    clearTimeout(saveTimeout);
    saveTimeout = setTimeout(saveState, 400);
  });

  // Close button
  document.getElementById('notes-close')?.addEventListener('click', closeNotes);

  // Close on Escape
  overlayEl.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      closeNotes();
    }
  });

  // Click backdrop to close
  overlayEl.addEventListener('click', (e) => {
    if (e.target === overlayEl) closeNotes();
  });

  renderTabs();
}

export function toggleNotes() {
  if (!overlayEl) return;
  if (overlayEl.classList.contains('open')) {
    closeNotes();
  } else {
    openNotes();
  }
}

function openNotes() {
  overlayEl.classList.add('open');
  textareaEl.focus();
}

function closeNotes() {
  overlayEl.classList.remove('open');
  getActiveTab().content = textareaEl.value;
  saveState();
}

// ─── Tab management ──────────────────────────────────────────────────────────

export function switchTab(id) {
  // Save current tab content
  getActiveTab().content = textareaEl.value;
  state.activeTab = id;
  textareaEl.value = getActiveTab().content;
  textareaEl.focus();
  saveState();
  renderTabs();
}

export function addTab() {
  getActiveTab().content = textareaEl.value;
  const id = Date.now();
  const name = `Tab ${state.tabs.length + 1}`;
  state.tabs.push({ id, name, content: '' });
  state.activeTab = id;
  textareaEl.value = '';
  textareaEl.focus();
  saveState();
  renderTabs();
}

function removeTab(id) {
  if (state.tabs.length <= 1) return; // keep at least one tab
  const idx = state.tabs.findIndex(t => t.id === id);
  if (idx < 0) return;
  state.tabs.splice(idx, 1);
  if (state.activeTab === id) {
    state.activeTab = state.tabs[Math.min(idx, state.tabs.length - 1)].id;
    textareaEl.value = getActiveTab().content;
  }
  saveState();
  renderTabs();
}

function renameTab(id) {
  const tab = state.tabs.find(t => t.id === id);
  if (!tab) return;

  // Find the tab button and replace text with an input
  const btn = tabsEl.querySelector(`.notes-tab[data-id="${id}"] .notes-tab-name`);
  if (!btn) return;

  const input = document.createElement('input');
  input.className = 'notes-tab-rename';
  input.type = 'text';
  input.value = tab.name;
  input.maxLength = 20;
  btn.replaceWith(input);
  input.focus();
  input.select();

  const commit = () => {
    const newName = input.value.trim() || tab.name;
    tab.name = newName;
    saveState();
    renderTabs();
  };

  input.addEventListener('blur', commit);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); input.blur(); }
    if (e.key === 'Escape') { input.value = tab.name; input.blur(); }
    e.stopPropagation(); // don't let it close overlay
  });
}

function renderTabs() {
  if (!tabsEl) return;
  tabsEl.innerHTML = '';

  for (const tab of state.tabs) {
    const el = document.createElement('div');
    el.className = 'notes-tab' + (tab.id === state.activeTab ? ' active' : '');
    el.dataset.id = tab.id;

    const nameEl = document.createElement('span');
    nameEl.className = 'notes-tab-name';
    nameEl.textContent = tab.name;
    nameEl.addEventListener('click', () => {
      if (tab.id === state.activeTab) return;
      switchTab(tab.id);
    });
    nameEl.addEventListener('dblclick', (e) => {
      e.stopPropagation();
      renameTab(tab.id);
    });

    el.appendChild(nameEl);

    // Close button (only if more than 1 tab)
    if (state.tabs.length > 1) {
      const close = document.createElement('button');
      close.className = 'notes-tab-close';
      close.innerHTML = '<svg viewBox="0 0 10 10"><path d="M2 2l6 6M8 2l-6 6" stroke="currentColor" stroke-width="1.2" fill="none"/></svg>';
      close.addEventListener('click', (e) => {
        e.stopPropagation();
        removeTab(tab.id);
      });
      el.appendChild(close);
    }

    tabsEl.appendChild(el);
  }

  // Add tab button
  const addBtn = document.createElement('button');
  addBtn.className = 'notes-tab-add';
  addBtn.innerHTML = '<svg viewBox="0 0 12 12"><path d="M6 1v10M1 6h10" stroke="currentColor" stroke-width="1.5" fill="none"/></svg>';
  addBtn.addEventListener('click', addTab);
  tabsEl.appendChild(addBtn);

  // Scroll active tab into view and update arrow visibility
  requestAnimationFrame(() => {
    const activeEl = tabsEl.querySelector('.notes-tab.active');
    if (activeEl) activeEl.scrollIntoView({ inline: 'nearest', block: 'nearest' });
    updateTabArrows();
  });
}

function updateTabArrows() {
  if (!tabsEl || !tabsLeftBtn || !tabsRightBtn) return;
  const canScrollLeft = tabsEl.scrollLeft > 2;
  const canScrollRight = tabsEl.scrollLeft < tabsEl.scrollWidth - tabsEl.clientWidth - 2;
  tabsLeftBtn.classList.toggle('visible', canScrollLeft);
  tabsRightBtn.classList.toggle('visible', canScrollRight);
}
