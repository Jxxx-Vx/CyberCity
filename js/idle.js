// idle.js — Idle detection: after 60s, intensify rain, dim UI, accelerate data streams

import { setRainIntensity } from './rain.js';
import { setStreamSpeed } from './datastreams.js';
import { setHUDOpacity } from './hud.js';
import { setSearchOpacity } from './search.js';
import { setEffectsIntensity } from './effects.js';

const IDLE_TIMEOUT = 60000;
let idleTimer = null;
let isIdle = false;

export function initIdle() {
  resetIdleTimer();

  const events = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll'];
  events.forEach((event) => {
    document.addEventListener(event, onActivity, { passive: true });
  });
}

function onActivity() {
  if (isIdle) {
    exitIdleMode();
  }
  resetIdleTimer();
}

function resetIdleTimer() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(enterIdleMode, IDLE_TIMEOUT);
}

function enterIdleMode() {
  isIdle = true;

  if (typeof gsap !== 'undefined') {
    gsap.to({}, {
      duration: 2,
      onUpdate: function() {
        const progress = this.progress();
        setRainIntensity(1 + progress * 0.8);
        setStreamSpeed(1 + progress * 1.5);
        setHUDOpacity(1 - progress * 0.7);
        setSearchOpacity(1 - progress * 0.7);
        setEffectsIntensity(1 - progress * 0.5);
      },
    });
  } else {
    setRainIntensity(1.8);
    setStreamSpeed(2.5);
    setHUDOpacity(0.3);
    setSearchOpacity(0.3);
    setEffectsIntensity(0.5);
  }
}

function exitIdleMode() {
  isIdle = false;

  if (typeof gsap !== 'undefined') {
    gsap.to({}, {
      duration: 0.8,
      onUpdate: function() {
        const progress = this.progress();
        setRainIntensity(1.8 - progress * 0.8);
        setStreamSpeed(2.5 - progress * 1.5);
        setHUDOpacity(0.3 + progress * 0.7);
        setSearchOpacity(0.3 + progress * 0.7);
        setEffectsIntensity(0.5 + progress * 0.5);
      },
    });
  } else {
    setRainIntensity(1);
    setStreamSpeed(1);
    setHUDOpacity(1);
    setSearchOpacity(1);
    setEffectsIntensity(1);
  }
}
