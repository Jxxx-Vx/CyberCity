// main.js — NeoTab entry point
// Orchestrates boot sequence -> scene init -> idle loop

import { playBootSequence } from './boot.js';
import { initCity } from './city.js';
import { initRain } from './rain.js';
import { initDataStreams } from './datastreams.js';
import { initHUD } from './hud.js';
import { initSearch } from './search.js';
import { initCursor } from './cursor.js';
import { initEffects } from './effects.js';
import { initIdle } from './idle.js';

async function init() {
  // Phase 1: Boot sequence
  await playBootSequence();

  // Phase 2: Initialize all scene layers
  initCity();
  initRain();
  initDataStreams();
  initEffects();

  // Phase 3: Initialize UI
  initHUD();
  initSearch();
  initCursor();

  // Staggered reveal of UI panels with motion blur
  const panels = document.querySelectorAll('.hud-panel');
  if (typeof gsap !== 'undefined') {
    gsap.fromTo(panels,
      { opacity: 0, filter: 'blur(10px)', y: 20 },
      {
        opacity: 1,
        filter: 'blur(0px)',
        y: 0,
        duration: 0.8,
        stagger: 0.3,
        ease: 'power2.out',
      }
    );
  } else {
    panels.forEach(p => p.style.opacity = 1);
  }

  // Phase 4: Start idle detection
  initIdle();
}

// Wait for DOM + GSAP to be ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
