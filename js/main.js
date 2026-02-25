// main.js — NeoTab entry point
// Orchestrates boot sequence -> scene init -> UI

import { playBootSequence } from './boot.js';
import { initCity } from './city.js';
import { initHUD } from './hud.js';
import { initSearch } from './search.js';
import { initCursor } from './cursor.js';
import { initEffects } from './effects.js';
import { initSettings } from './settings.js';
import { initStocks } from './stocks.js';
import { initTodos } from './todos.js';
import { initAudioButton } from './audio.js';

async function init() {
  // Phase 1: Boot sequence
  await playBootSequence();

  // Phase 2: Initialize 3D city scene (loads OBJ models + textures)
  await initCity();
  initEffects();

  // Phase 3: Initialize UI
  initHUD();
  initSearch();
  initCursor();
  initSettings();
  initStocks();
  initTodos();
  initAudioButton();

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
      {
        opacity: 1,
        filter: 'blur(0px)',
        x: 0,
        duration: 0.6,
        delay: 0.45,
        ease: 'power2.out',
      }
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
  } else {
    panels.forEach(p => { p.style.opacity = 1; });
    statusPanel.style.opacity = 1;
    document.getElementById('hud-stocks').style.opacity = 1;
    document.getElementById('hud-todos').style.opacity = 1;
    document.getElementById('settings-wrapper').style.opacity = 1;
    document.getElementById('audio-toggle').style.opacity = 1;
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
