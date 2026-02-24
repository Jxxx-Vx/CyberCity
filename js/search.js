// search.js — Holographic search console with glitchy typing

const SEARCH_URL = 'https://www.google.com/search?q=';

export function initSearch() {
  const input = document.getElementById('search-input');
  const caret = document.getElementById('search-caret');

  if (!input) return;

  document.addEventListener('keydown', (e) => {
    if (document.activeElement !== input && e.key.length === 1 && !e.ctrlKey && !e.metaKey) {
      input.focus();
    }
  });

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && input.value.trim()) {
      const query = encodeURIComponent(input.value.trim());
      window.location.href = SEARCH_URL + query;
    }
  });

  input.addEventListener('input', () => {
    caret.style.display = input.value ? 'none' : '';

    const console = document.getElementById('search-console');
    console.style.borderColor = 'rgba(255, 0, 170, 0.5)';
    setTimeout(() => {
      console.style.borderColor = '';
    }, 80);
  });

  input.addEventListener('focus', () => {
    caret.style.display = input.value ? 'none' : '';
    const console = document.getElementById('search-console');
    console.style.boxShadow = '0 0 20px rgba(0, 240, 255, 0.1), inset 0 0 20px rgba(0, 240, 255, 0.03)';
  });

  input.addEventListener('blur', () => {
    const console = document.getElementById('search-console');
    console.style.boxShadow = '';
  });
}

export function setSearchOpacity(opacity) {
  document.getElementById('search-console').style.opacity = opacity;
}
