// notes.js — Persistent cyberpunk scratchpad overlay with tabs & rich text formatting

const STORAGE_KEY = 'neotab-notes';

let overlayEl = null;
let editorEl = null;
let tabsEl = null;
let tabsLeftBtn = null;
let tabsRightBtn = null;
let saveTimeout = null;
let toolbarEl = null;
let modifiedEl = null;
let modifiedRefreshTimer = null;

// Tab state: { tabs: [{ id, name, content }], activeTab: id }
let state = null;

function defaultState() {
  const id = Date.now();
  return { tabs: [{ id, name: 'Tab 1', content: '', lastModified: id }], activeTab: id };
}

function migrateOldNotes() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && parsed.tabs) {
      // Migrate plain text tab content to HTML if needed
      for (const tab of parsed.tabs) {
        if (tab.content && !/<[a-z][\s\S]*>/i.test(tab.content)) {
          tab.content = plainTextToHtml(tab.content);
        }
      }
      return parsed;
    }
  } catch { /* not JSON — old plain text format */ }

  try {
    const oldContent = localStorage.getItem(STORAGE_KEY) || '';
    const id = Date.now();
    return { tabs: [{ id, name: 'Tab 1', content: plainTextToHtml(oldContent) }], activeTab: id };
  } catch {
    return null;
  }
}

function plainTextToHtml(text) {
  if (!text.trim()) return '';
  return text.split('\n').map(line => `<p>${escapeHtml(line) || '<br>'}</p>`).join('');
}

function escapeHtml(str) {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function loadState() {
  const migrated = migrateOldNotes();
  const result = migrated || defaultState();
  for (const tab of result.tabs) {
    tab.content = migrateOldCheckboxes(tab.content);
    if (typeof tab.lastModified !== 'number') tab.lastModified = tab.id || Date.now();
  }
  return result;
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

// ─── Formatting ───────────────────────────────────────────────────────────────

function execFormat(cmd, value) {
  editorEl.focus();
  document.execCommand(cmd, false, value || null);
  scheduleSave();
  updateToolbarState();
}

function insertChecklist() {
  editorEl.focus();
  const sel = window.getSelection();
  if (!sel.rangeCount) return;

  const range = sel.getRangeAt(0);
  const node = range.commonAncestorContainer;
  const existing = (node.nodeType === 1 ? node : node.parentElement)?.closest?.('.notes-checklist');

  // Toggle off: cursor is inside an existing checklist
  if (existing) {
    const frag = document.createDocumentFragment();
    existing.querySelectorAll(':scope > li').forEach(li => {
      const p = document.createElement('p');
      p.innerHTML = li.innerHTML || '<br>';
      frag.appendChild(p);
    });
    existing.replaceWith(frag);
    scheduleSave();
    return;
  }

  // Insert a fresh checklist with one empty item
  const ul = document.createElement('ul');
  ul.className = 'notes-checklist';
  const li = document.createElement('li');
  li.appendChild(document.createElement('br'));
  ul.appendChild(li);

  range.deleteContents();
  range.insertNode(ul);

  const newRange = document.createRange();
  newRange.setStart(li, 0);
  newRange.collapse(true);
  sel.removeAllRanges();
  sel.addRange(newRange);

  scheduleSave();
}

function handleChecklistMousedown(e) {
  const li = e.target.closest?.('.notes-checklist > li');
  if (!li) return;
  const rect = li.getBoundingClientRect();
  if (e.clientX - rect.left < 22) {
    e.preventDefault();
    li.classList.toggle('checked');
    scheduleSave();
  }
}

function attachEditorListeners() {
  editorEl.addEventListener('input', scheduleSave);
  editorEl.addEventListener('mousedown', handleChecklistMousedown);
}

// Clone-and-replace the editor element so the browser's per-element undo
// stack is reset. Used on tab switches so Ctrl+Z can't reach across tabs.
function replaceEditor(html) {
  const fresh = editorEl.cloneNode(false);
  fresh.innerHTML = html;
  editorEl.replaceWith(fresh);
  editorEl = fresh;
  attachEditorListeners();
}

// Migrate legacy <label class="notes-checkbox"> structure to .notes-checklist <ul><li>
function migrateOldCheckboxes(html) {
  if (!html || !html.includes('notes-checkbox')) return html;
  const tmp = document.createElement('div');
  tmp.innerHTML = html;

  tmp.querySelectorAll('.notes-checkbox').forEach(label => {
    const cb = label.querySelector('input[type="checkbox"]');
    const text = label.querySelector('.notes-checkbox-text');
    const ul = document.createElement('ul');
    ul.className = 'notes-checklist';
    const li = document.createElement('li');
    if (cb?.checked) li.classList.add('checked');
    li.innerHTML = text?.innerHTML?.trim() || '<br>';
    ul.appendChild(li);
    label.replaceWith(ul);
  });

  // Strip <br> adjacent to checklists, then merge consecutive checklists
  let changed = true;
  while (changed) {
    changed = false;
    tmp.querySelectorAll('br').forEach(br => {
      const prev = br.previousElementSibling;
      const next = br.nextElementSibling;
      if (prev?.matches?.('ul.notes-checklist') || next?.matches?.('ul.notes-checklist')) {
        br.remove();
        changed = true;
      }
    });
    tmp.querySelectorAll('ul.notes-checklist').forEach(ul => {
      const next = ul.nextElementSibling;
      if (next?.matches?.('ul.notes-checklist')) {
        while (next.firstChild) ul.appendChild(next.firstChild);
        next.remove();
        changed = true;
      }
    });
  }

  return tmp.innerHTML;
}

function setupToolbar() {
  toolbarEl = document.querySelector('.notes-toolbar');
  if (!toolbarEl) return;

  // Format buttons
  toolbarEl.querySelectorAll('.notes-fmt-btn').forEach(btn => {
    btn.addEventListener('mousedown', (e) => {
      e.preventDefault(); // prevent stealing focus from editor
    });
    btn.addEventListener('click', () => {
      const cmd = btn.dataset.cmd;
      const value = btn.dataset.value;
      if (cmd === 'insertChecklist') {
        insertChecklist();
      } else if (cmd === 'formatBlock') {
        // Toggle heading: if already that heading, revert to paragraph
        const current = document.queryCommandValue('formatBlock');
        if (current.toLowerCase() === value) {
          execFormat('formatBlock', 'p');
        } else {
          execFormat('formatBlock', value);
        }
      } else {
        execFormat(cmd, value);
      }
    });
  });

  // Font family dropdown
  const fontFamilySelect = document.getElementById('notes-font-family');
  if (fontFamilySelect) {
    fontFamilySelect.addEventListener('mousedown', (e) => e.stopPropagation());
    fontFamilySelect.addEventListener('change', () => {
      execFormat('fontName', fontFamilySelect.value);
    });
  }

  // Font size dropdown
  const fontSizeSelect = document.getElementById('notes-font-size');
  if (fontSizeSelect) {
    fontSizeSelect.addEventListener('mousedown', (e) => e.stopPropagation());
    fontSizeSelect.addEventListener('change', () => {
      execFormat('fontSize', fontSizeSelect.value);
    });
  }

  // Track selection changes to update active states
  document.addEventListener('selectionchange', () => {
    if (!overlayEl?.classList.contains('open')) return;
    updateToolbarState();
  });
}

function updateToolbarState() {
  if (!toolbarEl) return;

  // Bold / Italic / Underline
  toolbarEl.querySelectorAll('.notes-fmt-btn').forEach(btn => {
    const cmd = btn.dataset.cmd;
    if (cmd === 'bold' || cmd === 'italic' || cmd === 'underline') {
      btn.classList.toggle('active', document.queryCommandState(cmd));
    } else if (cmd === 'formatBlock') {
      const current = document.queryCommandValue('formatBlock');
      btn.classList.toggle('active', current.toLowerCase() === btn.dataset.value);
    } else if (cmd === 'insertUnorderedList' || cmd === 'insertOrderedList') {
      btn.classList.toggle('active', document.queryCommandState(cmd));
    } else if (cmd === 'insertChecklist') {
      const sel = window.getSelection();
      const node = sel.anchorNode;
      const inChecklist = !!(node && (node.nodeType === 1 ? node : node.parentElement)?.closest?.('.notes-checklist'));
      btn.classList.toggle('active', inChecklist);
    }
  });

  // Font family
  const fontFamilySelect = document.getElementById('notes-font-family');
  if (fontFamilySelect) {
    const current = document.queryCommandValue('fontName')?.replace(/['"]/g, '');
    for (const opt of fontFamilySelect.options) {
      if (opt.value.replace(/['"]/g, '').toLowerCase().includes(current?.toLowerCase())) {
        fontFamilySelect.value = opt.value;
        break;
      }
    }
  }

  // Font size
  const fontSizeSelect = document.getElementById('notes-font-size');
  if (fontSizeSelect) {
    const current = document.queryCommandValue('fontSize');
    if (current) fontSizeSelect.value = current;
  }
}

function scheduleSave() {
  const tab = getActiveTab();
  tab.content = editorEl.innerHTML;
  tab.lastModified = Date.now();
  renderModified();
  clearTimeout(saveTimeout);
  saveTimeout = setTimeout(saveState, 400);
}

function formatRelativeTime(ts) {
  if (!ts) return '';
  const now = Date.now();
  const diff = now - ts;
  if (diff < 30_000) return 'just now';
  if (diff < 60_000) return 'less than a minute ago';
  if (diff < 3_600_000) {
    const m = Math.floor(diff / 60_000);
    return `${m} minute${m === 1 ? '' : 's'} ago`;
  }
  if (diff < 86_400_000) {
    const h = Math.floor(diff / 3_600_000);
    return `${h} hour${h === 1 ? '' : 's'} ago`;
  }
  const d = new Date(ts);
  const now2 = new Date();
  const sameYear = d.getFullYear() === now2.getFullYear();
  const dateStr = d.toLocaleDateString(undefined, sameYear
    ? { month: 'short', day: 'numeric' }
    : { year: 'numeric', month: 'short', day: 'numeric' });
  const timeStr = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  return `${dateStr} at ${timeStr}`;
}

function renderModified() {
  if (!modifiedEl) return;
  const tab = getActiveTab();
  modifiedEl.textContent = tab?.lastModified ? `Edited ${formatRelativeTime(tab.lastModified)}` : '';
}

// ─── Init ─────────────────────────────────────────────────────────────────────

export function initNotes() {
  overlayEl = document.getElementById('notes-overlay');
  editorEl = document.getElementById('notes-editor');
  tabsEl = document.getElementById('notes-tabs');
  tabsLeftBtn = document.getElementById('notes-tabs-left');
  tabsRightBtn = document.getElementById('notes-tabs-right');
  modifiedEl = document.getElementById('notes-modified');
  if (!overlayEl || !editorEl || !tabsEl) return;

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
  editorEl.innerHTML = getActiveTab().content;

  // Wire up listeners and toolbar
  attachEditorListeners();
  setupToolbar();

  // Close button
  document.getElementById('notes-close')?.addEventListener('click', closeNotes);

  // Stop keydown events from propagating to search bar
  overlayEl.addEventListener('keydown', (e) => {
    e.stopPropagation();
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
  editorEl.focus();
  renderModified();
  // Refresh the relative timestamp every 30s while the notes panel is open
  clearInterval(modifiedRefreshTimer);
  modifiedRefreshTimer = setInterval(renderModified, 30_000);
}

function closeNotes() {
  overlayEl.classList.remove('open');
  getActiveTab().content = editorEl.innerHTML;
  saveState();
  clearInterval(modifiedRefreshTimer);
  modifiedRefreshTimer = null;
}

// ─── Tab management ──────────────────────────────────────────────────────────

export function switchTab(id) {
  getActiveTab().content = editorEl.innerHTML;
  state.activeTab = id;
  replaceEditor(getActiveTab().content);
  editorEl.focus();
  saveState();
  renderTabs();
  renderModified();
}

export function addTab() {
  getActiveTab().content = editorEl.innerHTML;
  const id = Date.now();
  const name = `Tab ${state.tabs.length + 1}`;
  state.tabs.push({ id, name, content: '', lastModified: id });
  state.activeTab = id;
  replaceEditor('');
  editorEl.focus();
  saveState();
  renderTabs();
  renderModified();
}

function removeTab(id) {
  if (state.tabs.length <= 1) return;
  const idx = state.tabs.findIndex(t => t.id === id);
  if (idx < 0) return;
  state.tabs.splice(idx, 1);
  if (state.activeTab === id) {
    state.activeTab = state.tabs[Math.min(idx, state.tabs.length - 1)].id;
    replaceEditor(getActiveTab().content);
    renderModified();
  }
  saveState();
  renderTabs();
}

function renameTab(id) {
  const tab = state.tabs.find(t => t.id === id);
  if (!tab) return;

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
    e.stopPropagation();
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

    enableTabDrag(el, tab.id);
    tabsEl.appendChild(el);
  }

  const addBtn = document.createElement('button');
  addBtn.className = 'notes-tab-add';
  addBtn.innerHTML = '<svg viewBox="0 0 12 12"><path d="M6 1v10M1 6h10" stroke="currentColor" stroke-width="1.5" fill="none"/></svg>';
  addBtn.addEventListener('click', addTab);
  tabsEl.appendChild(addBtn);

  requestAnimationFrame(() => {
    const activeEl = tabsEl.querySelector('.notes-tab.active');
    if (activeEl) activeEl.scrollIntoView({ inline: 'nearest', block: 'nearest' });
    updateTabArrows();
  });
}

// ─── Tab drag-to-reorder ─────────────────────────────────────────────────────
// Pointer events rather than native HTML5 drag-and-drop: native DnD stops
// mousemove events, which would freeze the custom cursor (cursor.js) mid-drag.

const DRAG_THRESHOLD = 5;   // px of movement before a press becomes a drag
const EDGE_SCROLL_ZONE = 30; // px from the tab strip's edge that auto-scrolls
const EDGE_SCROLL_STEP = 8;

function enableTabDrag(el, tabId) {
  // A drag ends with a click event on some browsers; ignore clicks right after a drag
  let suppressClickUntil = 0;
  el.addEventListener('click', (c) => {
    if (Date.now() < suppressClickUntil) { c.stopPropagation(); c.preventDefault(); }
  }, { capture: true });

  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    // Leave the close button and the rename input alone
    if (e.target.closest('.notes-tab-close, .notes-tab-rename')) return;

    const startX = e.clientX;
    const startScroll = tabsEl.scrollLeft;
    let dragging = false;
    let dropIndex = -1;

    const others = () => [...tabsEl.querySelectorAll('.notes-tab')].filter(t => t !== el);
    const clearMarkers = () => tabsEl.querySelectorAll('.drop-before, .drop-after')
      .forEach(t => t.classList.remove('drop-before', 'drop-after'));

    const onMove = (ev) => {
      if (!dragging) {
        if (Math.abs(ev.clientX - startX) < DRAG_THRESHOLD) return;
        dragging = true;
        el.setPointerCapture(ev.pointerId);
        el.classList.add('dragging');
        tabsEl.classList.add('reordering');
      }

      // Auto-scroll when dragging near either edge of an overflowing strip
      const strip = tabsEl.getBoundingClientRect();
      if (ev.clientX < strip.left + EDGE_SCROLL_ZONE) tabsEl.scrollLeft -= EDGE_SCROLL_STEP;
      else if (ev.clientX > strip.right - EDGE_SCROLL_ZONE) tabsEl.scrollLeft += EDGE_SCROLL_STEP;

      // Dragged tab follows the pointer
      const dx = ev.clientX - startX + (tabsEl.scrollLeft - startScroll);
      el.style.transform = `translateX(${dx}px)`;

      // Drop position = how many other tabs' centres are left of the pointer
      const rest = others();
      dropIndex = rest.filter(t => {
        const r = t.getBoundingClientRect();
        return r.left + r.width / 2 < ev.clientX;
      }).length;

      clearMarkers();
      const from = state.tabs.findIndex(t => t.id === tabId);
      if (dropIndex === from) return; // no change — no marker
      if (dropIndex < rest.length) rest[dropIndex].classList.add('drop-before');
      else rest[rest.length - 1]?.classList.add('drop-after');
    };

    const onUp = () => {
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onUp);
      document.removeEventListener('pointercancel', onUp);
      if (!dragging) return; // plain click — let the normal click handlers run

      suppressClickUntil = Date.now() + 250; // so dropping doesn't also switch tabs

      clearMarkers();
      tabsEl.classList.remove('reordering');
      el.classList.remove('dragging');
      el.style.transform = '';

      const from = state.tabs.findIndex(t => t.id === tabId);
      if (from >= 0 && dropIndex >= 0 && dropIndex !== from) {
        const [moved] = state.tabs.splice(from, 1);
        state.tabs.splice(dropIndex, 0, moved);
        saveState();
        renderTabs();
      }
    };

    // On document, not the tab: a fast drag's first move can already be over another tab
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onUp);
    document.addEventListener('pointercancel', onUp);
  });
}

function updateTabArrows() {
  if (!tabsEl || !tabsLeftBtn || !tabsRightBtn) return;
  const canScrollLeft = tabsEl.scrollLeft > 2;
  const canScrollRight = tabsEl.scrollLeft < tabsEl.scrollWidth - tabsEl.clientWidth - 2;
  tabsLeftBtn.classList.toggle('visible', canScrollLeft);
  tabsRightBtn.classList.toggle('visible', canScrollRight);
}
