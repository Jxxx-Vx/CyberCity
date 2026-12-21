// main.js — NeoTab entry point
// Orchestrates boot sequence -> scene init -> UI

import { playBootSequence } from './boot.js';
import { initCity, startRendering, pauseRendering, resumeRendering } from './city.js';
import { initHUD } from './hud.js';
import { initSearch } from './search.js';
import { initCursor } from './cursor.js';
import { initEffects } from './effects.js';
import { initSettings } from './settings.js';
import { initStocks } from './stocks.js';
import { initTodos } from './todos.js';
import { initAudioButton } from './audio.js';
import { initWeather } from './weather.js';
import { initNotes } from './notes.js';
import { initAssistantVisual, setVisualState } from './ai-visual.js';
import { initVoiceAssistant, submitAssistantText } from './ai-voice.js';
import { executeCommand } from './commands.js';
import { getSceneRefs } from './city.js';
import { initSpotify, pauseSpotify, resumeSpotify } from './spotify.js';

async function init() {
  // Start loading city assets in background (no rendering yet)
  const cityReady = initCity();

  // Phase 1: Boot sequence (plays while city loads)
  await playBootSequence();

  // Phase 2: Wait for city to finish loading, then start rendering
  await cityReady;
  startRendering();
  const { scene, camera } = getSceneRefs();
  initWeather(scene, camera);
  initAssistantVisual(scene, camera);
  initEffects();

  // Phase 3: Initialize UI
  initHUD();
  initSearch();
  initCursor();
  initSettings();
  initStocks();
  initTodos();
  initNotes();
  initAudioButton();
  initSpotify();

  // Voice assistant — wire speech recognition to command execution + orb visual
  const vaIndicator = document.getElementById('va-indicator');
  const vaStatus = document.getElementById('va-status');
  initVoiceAssistant(executeCommand, (state) => {
    setVisualState(state);
    // Update HUD indicator
    if (state === 'SPAWN' || state === 'LISTENING') {
      vaIndicator.classList.add('active');
      vaStatus.textContent = 'LISTENING';
    } else if (state === 'PROCESSING') {
      vaStatus.textContent = 'PROCESSING';
    } else if (state === 'RESPONDING') {
      vaStatus.textContent = 'EXECUTING';
    } else if (state === 'DESPAWN' || state === 'NONE') {
      vaIndicator.classList.remove('active');
      vaStatus.textContent = '';
    }
  });

  const layoutToggle = document.getElementById('va-layout-toggle');
  const chatForm = document.getElementById('va-chat-form');
  const chatInput = document.getElementById('va-chat-input');
  const setChatLayout = (enabled) => {
    document.body.classList.toggle('va-chat-layout', enabled);
    layoutToggle.setAttribute('aria-pressed', String(enabled));
    document.getElementById('va-chat-panel').setAttribute('aria-hidden', String(!enabled));
    localStorage.setItem('neotab-chat-layout', enabled ? 'on' : 'off');
    if (enabled) chatInput.focus();
  };
  setChatLayout(localStorage.getItem('neotab-chat-layout') === 'on');
  layoutToggle.addEventListener('click', () => {
    setChatLayout(!document.body.classList.contains('va-chat-layout'));
  });
  chatForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const message = chatInput.value.trim();
    if (!message) return;
    chatInput.value = '';
    chatInput.style.height = 'auto';
    await submitAssistantText(message);
  });
  chatInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      chatForm.requestSubmit();
    }
  });
  chatInput.addEventListener('input', () => {
    chatInput.style.height = 'auto';
    chatInput.style.height = `${Math.min(chatInput.scrollHeight, 120)}px`;
  });

  // Staggered reveal of center HUD panels
  const panels = document.querySelectorAll('#hud-center > .hud-panel');
  const statusPanel = document.getElementById('hud-status');
  if (typeof gsap !== 'undefined') {
    gsap.fromTo(panels,
      { opacity: 0, filter: 'blur(8px)', y: 12 },
      {
        opacity: 1,
        filter: 'blur(0px)',
        y: 0,
        duration: 0.6,
        stagger: 0.12,
        ease: 'power2.out',
      }
    );
    // Reveal right-side status panel
    gsap.fromTo(statusPanel,
      { opacity: 0, filter: 'blur(8px)', x: 20 },
      {
        opacity: 1,
        filter: 'blur(0px)',
        x: 0,
        duration: 0.6,
        delay: 0.4,
        ease: 'power2.out',
      }
    );
    // Reveal stocks panel
    const stocksPanel = document.getElementById('hud-stocks');
    gsap.fromTo(stocksPanel,
      { opacity: 0, filter: 'blur(8px)', x: 20 },
      {
        opacity: 1,
        filter: 'blur(0px)',
        x: 0,
        duration: 0.6,
        delay: 0.55,
        ease: 'power2.out',
      }
    );
    // Reveal todos panel
    const todosPanel = document.getElementById('hud-todos');
    gsap.fromTo(todosPanel,
      { opacity: 0, filter: 'blur(8px)', x: 20 },
      {
        opacity: 1,
        filter: 'blur(0px)',
        x: 0,
        duration: 0.6,
        delay: 0.65,
        ease: 'power2.out',
      }
    );
    // Reveal audio toggle
    const audioToggle = document.getElementById('audio-toggle');
    gsap.fromTo(audioToggle,
      { opacity: 0, filter: 'blur(8px)', x: 20 },
      { opacity: 1, filter: 'blur(0px)', x: 0, duration: 0.6, delay: 0.45, ease: 'power2.out' }
    );
    // Reveal settings gear
    const settingsWrapper = document.getElementById('settings-wrapper');
    gsap.fromTo(settingsWrapper,
      { opacity: 0, filter: 'blur(8px)', x: 20 },
      {
        opacity: 1,
        filter: 'blur(0px)',
        x: 0,
        duration: 0.6,
        delay: 0.5,
        ease: 'power2.out',
      }
    );
    // Reveal chrome bar (top-left)
    const chromeBar = document.getElementById('chrome-bar');
    gsap.fromTo(chromeBar,
      { opacity: 0, filter: 'blur(8px)', x: -20 },
      {
        opacity: 1,
        filter: 'blur(0px)',
        x: 0,
        duration: 0.6,
        delay: 0.4,
        ease: 'power2.out',
      }
    );
    // Reveal Spotify widget (right side, below stocks)
    const spotifyPanel = document.getElementById('hud-spotify');
    gsap.fromTo(spotifyPanel,
      { opacity: 0, filter: 'blur(8px)', x: 20 },
      {
        opacity: 1,
        filter: 'blur(0px)',
        x: 0,
        duration: 0.6,
        delay: 0.75,
        ease: 'power2.out',
      }
    );
    // Reveal right-column collapse toggle
    const rightToggle = document.getElementById('hud-right-toggle');
    gsap.fromTo(rightToggle,
      { opacity: 0, filter: 'blur(8px)', x: 20 },
      {
        opacity: 1,
        filter: 'blur(0px)',
        x: 0,
        duration: 0.6,
        delay: 0.35,
        ease: 'power2.out',
      }
    );
  } else {
    panels.forEach(p => { p.style.opacity = 1; });
    statusPanel.style.opacity = 1;
    document.getElementById('hud-stocks').style.opacity = 1;
    document.getElementById('hud-todos').style.opacity = 1;
    document.getElementById('settings-wrapper').style.opacity = 1;
    document.getElementById('chrome-bar').style.opacity = 1;
    document.getElementById('hud-spotify').style.opacity = 1;
    document.getElementById('hud-right-toggle').style.opacity = 1;
    document.getElementById('audio-toggle').style.opacity = 1;
  }

  // ─── Right column collapse/expand toggle ──────────────────────────────────
  const rightCol = document.getElementById('hud-right-col');
  const rightToggleBtn = document.getElementById('hud-right-toggle');
  const hudToolbar = document.getElementById('hud-toolbar');
  rightToggleBtn.addEventListener('click', () => {
    rightCol.classList.toggle('collapsed');
    rightToggleBtn.classList.toggle('collapsed');
    hudToolbar.classList.toggle('collapsed');
  });

  // ─── Apps grid dropdown toggle ──────────────────────────────────────────────
  const appsBtn = document.getElementById('apps-grid-btn');
  const appsDropdown = document.getElementById('apps-grid-dropdown');
  if (appsBtn && appsDropdown) {
    appsBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      // Close profile dropdown if open
      const accountDropdown = document.getElementById('account-dropdown');
      accountDropdown?.classList.remove('open');
      document.getElementById('avatar-btn')?.classList.remove('active-glow');
      appsDropdown.classList.toggle('open');
      appsBtn.classList.toggle('active-glow', appsDropdown.classList.contains('open'));
    });
    document.addEventListener('click', (e) => {
      if (!appsDropdown.contains(e.target)) {
        appsDropdown.classList.remove('open');
        appsBtn.classList.remove('active-glow');
      }
    });
  }

  // ─── Profile avatar ─────────────────────────────────────────────────────────
  initAvatar();
}

let avatarAuthorized = false;

// Populate the dropdown modal from chrome.storage every time it opens
function populateAccountDropdown() {
  if (!chrome?.storage?.local) return;
  chrome.storage.local.get(['avatarUrl', 'avatarName', 'avatarEmail'], (data) => {
    if (data.avatarName) {
      const firstName = data.avatarName.split(' ')[0];
      document.getElementById('account-greeting').textContent = `Hi, ${firstName}!`;
      document.getElementById('account-name').textContent = data.avatarName;
      document.getElementById('account-avatar-initials').textContent = data.avatarName.charAt(0).toUpperCase();
    }
    if (data.avatarEmail) {
      document.getElementById('account-email').textContent = data.avatarEmail;
    }
    if (data.avatarUrl) {
      showAvatar(document.getElementById('account-avatar-img'), data.avatarUrl);
    }
  });
}

async function initAvatar() {
  const avatarImg = document.getElementById('avatar-img');
  const avatarInitials = document.getElementById('avatar-initials');
  const avatarBtn = document.getElementById('avatar-btn');
  const accountDropdown = document.getElementById('account-dropdown');
  if (!avatarBtn) return;

  // Click handler: if not authorized, prompt sign-in; otherwise toggle account modal
  avatarBtn.addEventListener('click', async (e) => {
    e.stopPropagation();

    if (!avatarAuthorized && chrome?.identity) {
      try {
        const token = await new Promise((resolve, reject) => {
          chrome.identity.getAuthToken({ interactive: true }, (tok) => {
            if (chrome.runtime.lastError || !tok) reject(chrome.runtime.lastError);
            else resolve(tok);
          });
        });
        avatarAuthorized = true;
        await fetchAndCacheProfile(token);
      } catch (err) {
        console.warn('[NeoTab] Auth/profile error:', err);
      }
      if (avatarAuthorized) {
        populateAccountDropdown();
        accountDropdown.classList.add('open');
        avatarBtn.classList.add('active-glow');
      }
      return;
    }
    // Close apps dropdown if open
    const appsDropdown = document.getElementById('apps-grid-dropdown');
    appsDropdown?.classList.remove('open');
    document.getElementById('apps-grid-btn')?.classList.remove('active-glow');
    // Populate fresh from storage every time dropdown opens
    if (!accountDropdown.classList.contains('open')) {
      populateAccountDropdown();
    }
    accountDropdown.classList.toggle('open');
    avatarBtn.classList.toggle('active-glow', accountDropdown.classList.contains('open'));
  });

  // Close dropdown when clicking outside
  document.addEventListener('click', (e) => {
    if (accountDropdown && !accountDropdown.contains(e.target) && e.target !== avatarBtn) {
      accountDropdown.classList.remove('open');
      avatarBtn.classList.remove('active-glow');
    }
  });

  // "Add another account" — opens Google sign-in chooser
  document.getElementById('account-add')?.addEventListener('click', () => {
    window.open('https://accounts.google.com/AddSession', '_blank');
    accountDropdown.classList.remove('open');
  });

  // "Sign out" — revoke token and clear cached data
  document.getElementById('account-signout')?.addEventListener('click', async () => {
    if (chrome?.identity) {
      try {
        const token = await new Promise((resolve, reject) => {
          chrome.identity.getAuthToken({ interactive: false }, (tok) => {
            if (chrome.runtime.lastError || !tok) reject(chrome.runtime.lastError);
            else resolve(tok);
          });
        });
        chrome.identity.removeCachedAuthToken({ token });
        await fetch('https://accounts.google.com/o/oauth2/revoke', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: `token=${token}`,
        });
      } catch {
        // No token to revoke
      }
    }
    if (chrome?.storage?.local) {
      chrome.storage.local.remove(['avatarUrl', 'avatarName', 'avatarEmail']);
    }
    avatarAuthorized = false;
    avatarImg.classList.remove('loaded');
    avatarImg.src = '';
    avatarInitials.textContent = '?';
    const modalImg = document.getElementById('account-avatar-img');
    if (modalImg) { modalImg.classList.remove('loaded'); modalImg.src = ''; }
    document.getElementById('account-avatar-initials').textContent = '?';
    document.getElementById('account-greeting').textContent = 'Hi, Operator';
    document.getElementById('account-name').textContent = 'Not signed in';
    document.getElementById('account-email').textContent = '';
    accountDropdown.classList.remove('open');
    avatarBtn.classList.remove('active-glow');
  });

  // Load small avatar in chrome bar from cache
  if (chrome?.storage?.local) {
    chrome.storage.local.get(['avatarUrl', 'avatarName'], (data) => {
      if (data.avatarUrl) {
        showAvatar(avatarImg, data.avatarUrl);
        avatarAuthorized = true;
      }
      if (data.avatarName) {
        avatarInitials.textContent = data.avatarName.charAt(0).toUpperCase();
      }
    });
  }

  // Silent auth to refresh profile data in background
  if (!chrome?.identity) return;
  try {
    const token = await new Promise((resolve, reject) => {
      chrome.identity.getAuthToken({ interactive: false }, (tok) => {
        if (chrome.runtime.lastError || !tok) reject(chrome.runtime.lastError);
        else resolve(tok);
      });
    });
    avatarAuthorized = true;
    await fetchAndCacheProfile(token);
  } catch {
    // No token yet — first click will prompt interactive sign-in
  }
}

async function fetchAndCacheProfile(token) {
  const resp = await fetch('https://www.googleapis.com/oauth2/v1/userinfo?alt=json', {
    headers: { Authorization: `Bearer ${token}` },
  });
  const info = await resp.json();

  // Update chrome bar avatar
  if (info.picture) {
    showAvatar(document.getElementById('avatar-img'), info.picture);
    chrome.storage.local.set({ avatarUrl: info.picture });
  }
  if (info.name) {
    document.getElementById('avatar-initials').textContent = info.name.charAt(0).toUpperCase();
    chrome.storage.local.set({ avatarName: info.name });
  }
  if (info.email) {
    chrome.storage.local.set({ avatarEmail: info.email });
  }
}

function showAvatar(imgEl, url) {
  if (!imgEl) return;
  imgEl.src = url;
  imgEl.onload = () => imgEl.classList.add('loaded');
}

// Pause rendering when tab is hidden, resume when visible
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    pauseRendering();
    pauseSpotify();
  } else {
    resumeRendering();
    resumeSpotify();
  }
});

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
