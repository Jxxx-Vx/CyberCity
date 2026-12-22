// search.js — Holographic search console with blended autocomplete
// Combines browsing history, bookmarks, and Google suggestions (like Chrome omnibox)
// Slash commands: type / to see available commands

import { getCommandSuggestions, executeCommand } from './commands.js';

const SEARCH_URL = 'https://www.google.com/search?q=';
const SUGGEST_URL = 'https://suggestqueries.google.com/complete/search?client=chrome&q=';

let debounceTimer = null;
let selectedIndex = -1;
let suggestions = [];
let isCommandMode = false;

// ─── Terminal-style input history ─────────────────────────────────────────────
let commandHistory = [];
let historyIndex = -1;   // -1 = not browsing history
let savedInput = '';      // what the user typed before pressing Up

const MAX_HISTORY = 100;

function loadHistory() {
  if (chrome?.storage?.local) {
    chrome.storage.local.get('searchHistory', (data) => {
      commandHistory = data.searchHistory || [];
    });
  }
}

function saveHistory() {
  if (chrome?.storage?.local) {
    chrome.storage.local.set({ searchHistory: commandHistory });
  }
}

function pushHistory(entry) {
  if (!entry) return;
  // Avoid consecutive duplicates
  if (commandHistory[commandHistory.length - 1] === entry) return;
  commandHistory.push(entry);
  if (commandHistory.length > MAX_HISTORY) commandHistory.shift();
  saveHistory();
}

export function initSearch() {
  const input = document.getElementById('search-input');
  const caret = document.getElementById('search-caret');
  const consoleEl = document.getElementById('search-console');
  const suggestionsEl = document.getElementById('search-suggestions');
  const ghostEl = document.getElementById('search-ghost');

  if (!input) return;

  // Hidden span for measuring text width (matches input font exactly)
  const measureSpan = document.createElement('span');
  measureSpan.style.cssText = 'position:absolute;visibility:hidden;white-space:pre;font:18px "Share Tech Mono",monospace;letter-spacing:1px;';
  document.body.appendChild(measureSpan);

  const inputPadding = parseFloat(getComputedStyle(input).paddingLeft) || 0;

  function updateCaretPos() {
    const pos = input.selectionStart || 0;
    measureSpan.textContent = input.value.slice(0, pos);
    caret.style.left = `${input.offsetLeft + inputPadding + measureSpan.getBoundingClientRect().width}px`;
  }

  input.addEventListener('click', updateCaretPos);
  input.addEventListener('keyup', updateCaretPos);
  input.addEventListener('focus', updateCaretPos);

  // Set initial caret position after layout is ready
  requestAnimationFrame(updateCaretPos);

  loadHistory();

  // Focus search on any keypress (when not already focused)
  document.addEventListener('keydown', (e) => {
    if (e.key.length !== 1 || e.ctrlKey || e.metaKey) return;
    // Don't steal focus from any field the user is typing in (search bar itself,
    // settings inputs, notes scratchpad, etc.)
    const el = document.activeElement;
    if (el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))) return;
    if (el?.closest('#va-chat-panel')) return; // the chat window handles its own typing
    input.focus();
  });

  // Handle Enter, ArrowUp, ArrowDown, Escape
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      const val = input.value.trim();

      // Slash command mode
      if (val.startsWith('/')) {
        e.preventDefault();
        // If a command suggestion is selected, fill it and wait for args
        const sel = selectedIndex >= 0 ? suggestions[selectedIndex] : null;
        if (sel && sel.type === 'command') {
          // Complete sub-option — execute directly
          if (sel.complete) {
            pushHistory(sel.command);
            historyIndex = -1;
            hideSuggestions(suggestionsEl);
            runCommand(sel.command, input, suggestionsEl);
            return;
          }
          // If input is just the command name with no args yet, fill in the command
          const parts = val.split(/\s+/);
          if (parts.length === 1 && sel.command !== parts[0]) {
            input.value = sel.command + ' ';
            input.dispatchEvent(new Event('input'));
            return;
          }
        }
        // Execute the command
        pushHistory(val);
        historyIndex = -1;
        hideSuggestions(suggestionsEl);
        runCommand(val, input, suggestionsEl);
        return;
      }

      // Normal search mode
      const sel = selectedIndex >= 0 ? suggestions[selectedIndex] : null;
      pushHistory(val);
      historyIndex = -1;
      if (sel && sel.url) {
        window.location.href = sel.url;
      } else if (sel) {
        window.location.href = SEARCH_URL + encodeURIComponent(sel.text);
      } else if (val) {
        window.location.href = SEARCH_URL + encodeURIComponent(val);
      }
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (suggestions.length > 0) {
        selectedIndex = Math.min(selectedIndex + 1, suggestions.length - 1);
        renderSuggestions(suggestionsEl, input);
      } else if (historyIndex >= 0) {
        // Navigate forward through history
        historyIndex--;
        if (historyIndex < 0) {
          input.value = savedInput;
        } else {
          input.value = commandHistory[commandHistory.length - 1 - historyIndex];
        }
        updateCaretPos();
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (suggestions.length > 0) {
        selectedIndex = Math.max(selectedIndex - 1, -1);
        renderSuggestions(suggestionsEl, input);
      } else if (commandHistory.length > 0) {
        // Navigate backward through history
        if (historyIndex < 0) savedInput = input.value;
        const maxIndex = commandHistory.length - 1;
        historyIndex = Math.min(historyIndex + 1, maxIndex);
        input.value = commandHistory[commandHistory.length - 1 - historyIndex];
        updateCaretPos();
      }
    } else if (e.key === 'Tab') {
      if (ghostEl && ghostEl.style.display !== 'none' && ghostEl.dataset.fill) {
        e.preventDefault();
        input.value = ghostEl.dataset.fill;
        input.dispatchEvent(new Event('input'));
      }
    } else if (e.key === 'Escape') {
      hideSuggestions(suggestionsEl);
      input.blur();
    }
  });

  // Fetch suggestions on input with debounce
  input.addEventListener('input', () => {
    updateCaretPos();
    historyIndex = -1;

    // Glitch border flash
    consoleEl.style.borderColor = 'rgba(255, 0, 170, 0.5)';
    setTimeout(() => { consoleEl.style.borderColor = ''; }, 80);

    // Debounced autocomplete fetch
    clearTimeout(debounceTimer);
    const query = input.value.trim();

    // Slash command mode — show matching commands only
    if (query.startsWith('/')) {
      isCommandMode = true;
      suggestions = getCommandSuggestions(input.value);
      selectedIndex = -1;
      if (suggestions.length > 0) {
        renderSuggestions(suggestionsEl, input);
      } else {
        hideSuggestions(suggestionsEl);
      }
      updateGhost(input, ghostEl);
      return;
    }

    isCommandMode = false;
    clearGhost(ghostEl);
    if (query.length < 2) {
      hideSuggestions(suggestionsEl);
      return;
    }
    debounceTimer = setTimeout(() => fetchBlended(query, suggestionsEl, input), 150);
  });

  // Focus styling
  input.addEventListener('focus', () => {
    consoleEl.style.boxShadow = '0 0 20px rgba(0, 240, 255, 0.1), inset 0 0 20px rgba(0, 240, 255, 0.03)';
  });

  input.addEventListener('blur', () => {
    consoleEl.style.boxShadow = '';
    // Delay hiding so clicks on suggestions register
    setTimeout(() => hideSuggestions(suggestionsEl), 150);
  });
}

// ─── Blended fetch: history + bookmarks + Google suggestions ─────────────────

async function fetchBlended(query, suggestionsEl, input) {
  const [historyResults, bookmarkResults, googleResults] = await Promise.all([
    searchHistory(query),
    searchBookmarks(query),
    fetchGoogleSuggestions(query),
  ]);

  // Deduplicate by URL or text, prioritizing history > bookmarks > google
  const seen = new Set();
  const merged = [];

  for (const item of historyResults) {
    const key = item.url || item.text;
    if (!seen.has(key)) {
      seen.add(key);
      merged.push(item);
    }
  }

  for (const item of bookmarkResults) {
    const key = item.url || item.text;
    if (!seen.has(key)) {
      seen.add(key);
      merged.push(item);
    }
  }

  for (const item of googleResults) {
    if (!seen.has(item.text)) {
      seen.add(item.text);
      merged.push(item);
    }
  }

  suggestions = merged.slice(0, 8);
  selectedIndex = -1;

  if (suggestions.length > 0 && input.value.trim()) {
    renderSuggestions(suggestionsEl, input);
  } else {
    hideSuggestions(suggestionsEl);
  }
}

function searchHistory(query) {
  return new Promise((resolve) => {
    if (!chrome?.history) { resolve([]); return; }
    chrome.history.search({ text: query, maxResults: 5 }, (results) => {
      resolve((results || []).map(r => ({
        text: r.title || new URL(r.url).hostname,
        url: r.url,
        type: 'history',
      })));
    });
  });
}

function searchBookmarks(query) {
  return new Promise((resolve) => {
    if (!chrome?.bookmarks) { resolve([]); return; }
    chrome.bookmarks.search(query, (results) => {
      resolve((results || []).slice(0, 3).filter(r => r.url).map(r => ({
        text: r.title || new URL(r.url).hostname,
        url: r.url,
        type: 'bookmark',
      })));
    });
  });
}

async function fetchGoogleSuggestions(query) {
  try {
    const resp = await fetch(SUGGEST_URL + encodeURIComponent(query));
    const data = await resp.json();
    return (data[1] || []).slice(0, 5).map(text => ({
      text,
      url: null,
      type: 'search',
    }));
  } catch {
    return [];
  }
}

// ─── Rendering ───────────────────────────────────────────────────────────────

const SVG_ICONS = {
  search:   '<svg viewBox="0 0 24 24"><path d="M15.5 14h-.79l-.28-.27A6.47 6.47 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z"/></svg>',
  history:  '<svg viewBox="0 0 24 24"><path d="M13 3a9 9 0 0 0-9 9H1l3.89 3.89.07.14L9 12H6c0-3.87 3.13-7 7-7s7 3.13 7 7-3.13 7-7 7a6.97 6.97 0 0 1-4.95-2.05l-1.41 1.41A8.96 8.96 0 0 0 13 21a9 9 0 0 0 0-18zm-1 5v5l4.28 2.54.72-1.21-3.5-2.08V8H12z"/></svg>',
  bookmark: '<svg viewBox="0 0 24 24"><path d="M17 3H7c-1.1 0-2 .9-2 2v16l7-3 7 3V5c0-1.1-.9-2-2-2z"/></svg>',
  command:  '<svg viewBox="0 0 24 24"><path d="M9.4 16.6L4.8 12l4.6-4.6L8 6l-6 6 6 6 1.4-1.4zm5.2 0L19.2 12l-4.6-4.6L16 6l6 6-6 6-1.4-1.4z"/></svg>',
};

const SVG_ARROW = '<svg viewBox="0 0 24 24"><path d="M7 7v10l2-2h8V7H7zm0-2h10a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H9l-4 4V7a2 2 0 0 1 2-2z" fill="none" stroke="currentColor" stroke-width="0"/><path d="M19 11l-6-6v4H4v4h9v4l6-6z"/></svg>';

function renderSuggestions(suggestionsEl, input) {
  suggestionsEl.innerHTML = '';
  suggestions.forEach((item, i) => {
    const row = document.createElement('div');
    row.className = 'suggestion-item' + (i === selectedIndex ? ' selected' : '');

    // Icon
    const icon = document.createElement('span');
    icon.className = 'suggestion-icon';
    icon.innerHTML = SVG_ICONS[item.type] || SVG_ICONS.search;

    // Body (text + optional url)
    const body = document.createElement('div');
    body.className = 'suggestion-body';

    const text = document.createElement('span');
    text.className = 'suggestion-text';
    text.textContent = item.text;
    body.appendChild(text);

    if (item.type === 'command' && item.desc) {
      const desc = document.createElement('span');
      desc.className = 'suggestion-url';
      desc.textContent = item.desc;
      body.appendChild(desc);
    } else if (item.url && item.type !== 'search') {
      const url = document.createElement('span');
      url.className = 'suggestion-url';
      try {
        url.textContent = new URL(item.url).hostname.replace('www.', '');
      } catch { /* skip */ }
      body.appendChild(url);
    }

    // Fill-arrow (puts suggestion into input without navigating)
    const fill = document.createElement('span');
    fill.className = 'suggestion-fill';
    fill.innerHTML = SVG_ARROW;
    fill.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      input.value = item.text;
      input.dispatchEvent(new Event('input'));
      input.focus();
    });

    row.appendChild(icon);
    row.appendChild(body);
    row.appendChild(fill);

    row.addEventListener('mousedown', (e) => {
      e.preventDefault();
      if (item.type === 'command' && item.complete) {
        // Complete sub-option — execute directly
        hideSuggestions(suggestionsEl);
        runCommand(item.command, input, suggestionsEl);
      } else if (item.type === 'command') {
        // Fill command into input for the user to add args
        input.value = item.command + ' ';
        input.dispatchEvent(new Event('input'));
        input.focus();
      } else if (item.url) {
        window.location.href = item.url;
      } else {
        window.location.href = SEARCH_URL + encodeURIComponent(item.text);
      }
    });
    row.addEventListener('mouseenter', () => {
      // Toggle selected class directly instead of full DOM rebuild
      const prev = suggestionsEl.querySelector('.suggestion-item.selected');
      if (prev) prev.classList.remove('selected');
      row.classList.add('selected');
      selectedIndex = i;
    });
    suggestionsEl.appendChild(row);
  });
  suggestionsEl.style.display = suggestions.length > 0 ? 'block' : 'none';
}

function hideSuggestions(suggestionsEl) {
  suggestions = [];
  selectedIndex = -1;
  suggestionsEl.style.display = 'none';
  suggestionsEl.innerHTML = '';
}

// ─── Ghost inline completion (VSCode-style Tab to complete) ──────────────────

function updateGhost(input, ghostEl) {
  if (!ghostEl || !isCommandMode || suggestions.length === 0) {
    clearGhost(ghostEl);
    return;
  }

  const typed = input.value;
  let fill;

  if (suggestions.length === 1) {
    fill = suggestions[0].command;
  } else {
    // Multiple matches — complete to longest common prefix
    let prefix = suggestions[0].command;
    for (let i = 1; i < suggestions.length; i++) {
      const s = suggestions[i].command;
      while (prefix && !s.toLowerCase().startsWith(prefix.toLowerCase())) {
        prefix = prefix.slice(0, -1);
      }
    }
    fill = prefix;
  }

  if (fill && fill.toLowerCase().startsWith(typed.toLowerCase()) && fill.length > typed.length) {
    const remaining = fill.slice(typed.length);
    ghostEl.textContent = '';
    const hidden = document.createElement('span');
    hidden.className = 'ghost-typed';
    hidden.textContent = typed;
    ghostEl.appendChild(hidden);
    ghostEl.appendChild(document.createTextNode(remaining));
    ghostEl.dataset.fill = fill;
    ghostEl.style.left = `${input.offsetLeft + (parseFloat(getComputedStyle(input).paddingLeft) || 0)}px`;
    ghostEl.style.display = 'block';
    return;
  }

  clearGhost(ghostEl);
}

function clearGhost(ghostEl) {
  if (!ghostEl) return;
  ghostEl.textContent = '';
  ghostEl.dataset.fill = '';
  ghostEl.style.display = 'none';
}

// ─── Slash command execution ──────────────────────────────────────────────────

async function runCommand(raw, input, suggestionsEl) {
  const result = await executeCommand(raw);
  input.value = '';
  input.dispatchEvent(new Event('input'));

  showCommandResult(result);
}

export function showCommandResult(result) {
  const container = document.getElementById('cmd-result-container');

  // Remove any existing overlay
  const old = container.querySelector('.cmd-result-overlay');
  if (old) old.remove();

  const overlay = document.createElement('div');
  overlay.className = 'cmd-result-overlay';

  if (result.html) {
    overlay.innerHTML = result.html;
  } else {
    const msg = document.createElement('div');
    msg.className = 'cmd-msg' + (result.action === 'error' ? ' error' : '');
    msg.textContent = result.message;
    overlay.appendChild(msg);
  }

  container.appendChild(overlay);

  // Kick off random number scramble animation if applicable
  if (result.action === 'random') {
    animateRandomNumber(overlay);
  }

  // Auto-dismiss timing
  let duration;
  if (result.action === 'coinflip') duration = 4500;
  else if (result.action === 'random') duration = 4500;
  else if (result.action === 'qr' || result.html) duration = 4000;
  else duration = 2500;

  if (typeof gsap !== 'undefined') {
    gsap.fromTo(overlay,
      { opacity: 0, y: 10, filter: 'blur(6px)' },
      { opacity: 1, y: 0, filter: 'blur(0px)', duration: 0.3, ease: 'power2.out' }
    );
    gsap.to(overlay, {
      opacity: 0,
      y: -10,
      filter: 'blur(4px)',
      duration: 0.3,
      delay: duration / 1000,
      ease: 'power2.in',
      onComplete: () => overlay.remove(),
    });
  } else {
    overlay.style.opacity = 1;
    setTimeout(() => overlay.remove(), duration);
  }
}

// ─── Random number scramble animation ─────────────────────────────────────────

function animateRandomNumber(overlay) {
  const container = overlay.querySelector('.random-container');
  if (!container) return;

  const final = parseInt(container.dataset.final, 10);
  const max = parseInt(container.dataset.max, 10);
  const numEl = container.querySelector('.random-number');
  const rangeEl = container.querySelector('.random-range');

  const totalDuration = 1600; // ms for scramble
  const startTime = performance.now();
  let lastTick = 0;

  function tick(now) {
    const elapsed = now - startTime;
    const progress = Math.min(elapsed / totalDuration, 1);

    if (progress < 1) {
      // Minimum interval between number changes: 40ms at start → 300ms near end
      const minInterval = 20 + progress * 220;
      if (now - lastTick >= minInterval) {
        lastTick = now;
        numEl.textContent = Math.floor(Math.random() * max) + 1;
        numEl.classList.remove('glitch-tick');
        void numEl.offsetWidth; // force reflow for re-triggering animation
        numEl.classList.add('glitch-tick');
      }
      requestAnimationFrame(tick);
    } else {
      // Land on final number
      numEl.textContent = final;
      numEl.classList.remove('glitch-tick');
      numEl.classList.add('random-landed');
      rangeEl.textContent = `RESULT: ${final}`;
      rangeEl.classList.add('random-revealed');
    }
  }

  requestAnimationFrame(tick);
}

export function setSearchOpacity(opacity) {
  document.getElementById('search-console').style.opacity = opacity;
}
