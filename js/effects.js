// effects.js — grain animation, time-of-day color shifts

import { generateNoiseTexture, getTimeOfDayFactor, lerp } from './utils.js';

let grainInterval = null;

export function initEffects() {
  initGrain();
  initTimeOfDay();
}

function initGrain() {
  const grainEl = document.getElementById('grain-overlay');
  grainEl.style.backgroundImage = `url(${generateNoiseTexture()})`;
  grainInterval = setInterval(() => {
    grainEl.style.backgroundImage = `url(${generateNoiseTexture()})`;
  }, 500);
}

function initTimeOfDay() {
  updateTimeOfDayColors();
  setInterval(updateTimeOfDayColors, 60000);
}

function updateTimeOfDayColors() {
  const t = getTimeOfDayFactor();
  const root = document.documentElement;

  let skyTop, skyBottom, accentHue;

  if (t < 5/24 || t > 20/24) {
    skyTop = '#0a0a1a';
    skyBottom = '#1a0a2e';
    accentHue = 180;
  } else if (t < 8/24) {
    const dawnT = (t - 5/24) / (3/24);
    skyTop = '#0a0a1a';
    skyBottom = lerpColor('#1a0a2e', '#2e0a1a', dawnT);
    accentHue = lerp(180, 320, dawnT);
  } else if (t < 17/24) {
    skyTop = '#0f0f25';
    skyBottom = '#1f0f35';
    accentHue = 200;
  } else {
    const duskT = (t - 17/24) / (3/24);
    skyTop = '#0a0a1a';
    skyBottom = lerpColor('#2e0a1a', '#1a0a2e', duskT);
    accentHue = lerp(320, 180, duskT);
  }

  root.style.setProperty('--sky-top', skyTop);
  root.style.setProperty('--sky-bottom', skyBottom);
  root.style.setProperty('--accent-hue', accentHue);
}

function lerpColor(hex1, hex2, t) {
  const r1 = parseInt(hex1.slice(1,3), 16), g1 = parseInt(hex1.slice(3,5), 16), b1 = parseInt(hex1.slice(5,7), 16);
  const r2 = parseInt(hex2.slice(1,3), 16), g2 = parseInt(hex2.slice(3,5), 16), b2 = parseInt(hex2.slice(5,7), 16);
  const r = Math.round(lerp(r1, r2, t)), g = Math.round(lerp(g1, g2, t)), b = Math.round(lerp(b1, b2, t));
  return `#${r.toString(16).padStart(2,'0')}${g.toString(16).padStart(2,'0')}${b.toString(16).padStart(2,'0')}`;
}

export function setEffectsIntensity(intensity) {
  const grain = document.getElementById('grain-overlay');
  grain.style.opacity = lerp(0.02, 0.04, intensity);
}
