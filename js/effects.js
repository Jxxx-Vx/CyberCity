// effects.js — grain animation, time-of-day color shifts

import { getTimeOfDayFactor, lerp } from './utils.js';

// Pre-generated grain textures — cycle through instead of regenerating
const GRAIN_POOL_SIZE = 4;
const grainPool = [];
let grainIndex = 0;
let grainEl = null;

// Stored interval IDs for pause/resume
let grainInterval = null;
let todInterval = null;

function generateNoiseDataUrl(width = 200, height = 200, opacity = 30) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  const imageData = ctx.createImageData(width, height);
  for (let i = 0; i < imageData.data.length; i += 4) {
    const value = Math.random() * 255;
    imageData.data[i] = value;
    imageData.data[i + 1] = value;
    imageData.data[i + 2] = value;
    imageData.data[i + 3] = Math.random() * opacity;
  }
  ctx.putImageData(imageData, 0, 0);
  return canvas.toDataURL();
}

export function initEffects() {
  initGrain();
  initTimeOfDay();
}

function initGrain() {
  // Pre-generate all grain textures once
  for (let i = 0; i < GRAIN_POOL_SIZE; i++) {
    grainPool.push(`url(${generateNoiseDataUrl()})`);
  }

  grainEl = document.getElementById('grain-overlay');
  grainEl.style.backgroundImage = grainPool[0];

  grainInterval = setInterval(grainTick, 500);
}

function grainTick() {
  grainIndex = (grainIndex + 1) % GRAIN_POOL_SIZE;
  grainEl.style.backgroundImage = grainPool[grainIndex];
}

function initTimeOfDay() {
  updateTimeOfDayColors();
  todInterval = setInterval(updateTimeOfDayColors, 60000);
}

export function pauseEffects() {
  clearInterval(grainInterval);
  clearInterval(todInterval);
  grainInterval = todInterval = null;
}

export function resumeEffects() {
  if (grainInterval) return; // already running
  grainInterval = setInterval(grainTick, 500);
  todInterval = setInterval(updateTimeOfDayColors, 60000);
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
