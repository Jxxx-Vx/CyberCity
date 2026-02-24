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

  // Phase 3: Initialize UI (staggered fade-in handled internally)
  initHUD();
  initSearch();
  initCursor();

  // Phase 4: Start idle detection
  initIdle();
}

// Wait for DOM + GSAP to be ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
