// hud.js — Cyberpunk command center: clock, greeting, weather, battery, metrics

import { getRenderedFrames } from './city.js';

const WEATHER_URL = 'https://wttr.in/?format=%t+%C&u';

// Cached DOM elements (avoid getElementById inside intervals)
let elTime, elDate, elGreeting, elWeather, elBattery, elNetwork, elFps;
let metricEls = [];

// Stored interval IDs for pause/resume
let clockInterval = null;
let greetingInterval = null;
let weatherInterval = null;
let fpsInterval = null;
let metricsInterval = null;

export function initHUD() {
  // Cache all frequently-accessed DOM elements once
  elTime = document.getElementById('hud-time');
  elDate = document.getElementById('hud-date');
  elGreeting = document.getElementById('hud-greeting');
  elWeather = document.getElementById('hud-weather');
  elBattery = document.getElementById('hud-battery');
  elNetwork = document.getElementById('hud-network');
  elFps = document.getElementById('hud-fps');
  metricEls = ['cpu-bar', 'mem-bar', 'net-bar'].map(id => document.getElementById(id));

  updateClock();
  clockInterval = setInterval(updateClock, 1000);

  updateGreeting();
  greetingInterval = setInterval(updateGreeting, 60000);

  animateMetrics();
  fetchWeather();
  weatherInterval = setInterval(fetchWeather, 600000);
  updateBattery();
  updateNetwork();

  fpsInterval = setInterval(() => {
    elFps.textContent = `${getRenderedFrames()}`;
  }, 1000);

  loadTopSites();
}

export function pauseHUD() {
  // Keep clock + FPS running; pause non-essential intervals
  clearInterval(greetingInterval);
  clearInterval(weatherInterval);
  clearInterval(metricsInterval);
  greetingInterval = weatherInterval = metricsInterval = null;
}

export function resumeHUD() {
  if (greetingInterval) return; // already running
  greetingInterval = setInterval(updateGreeting, 60000);
  weatherInterval = setInterval(fetchWeather, 600000);
  metricsInterval = setInterval(metricsTick, 2500);
}

// ─── FPS Counter ──────────────────────────────────────────────────────────────

function updateClock() {
  if (document.body.classList.contains('timer-active')) return;

  const now = new Date();
  const time = now.toLocaleTimeString('en-US', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const date = now.toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'short', day: '2-digit' });

  elTime.textContent = time;
  elDate.textContent = date.toUpperCase();
}

function updateGreeting() {
  if (document.body.classList.contains('timer-active')) return;

  const hour = new Date().getHours();
  let greeting;
  if (hour < 5) greeting = 'GOOD NIGHT, OPERATOR';
  else if (hour < 12) greeting = 'GOOD MORNING, OPERATOR';
  else if (hour < 17) greeting = 'GOOD AFTERNOON, OPERATOR';
  else if (hour < 21) greeting = 'GOOD EVENING, OPERATOR';
  else greeting = 'GOOD NIGHT, OPERATOR';

  elGreeting.textContent = greeting;
}

async function fetchWeather() {
  try {
    const resp = await fetch(WEATHER_URL);
    const text = (await resp.text()).trim();
    // wttr.in serves an HTML error/rate-limit page on failure; the %t+%C
    // format is a short plain-text line. Reject anything that isn't OK,
    // is HTML-shaped, empty, unknown, or implausibly long so we never dump
    // raw markup into the HUD.
    if (
      resp.ok &&
      text &&
      text.length < 60 &&
      !text.includes('<') &&
      !text.includes('Unknown')
    ) {
      elWeather.textContent = text.toUpperCase();
    } else {
      elWeather.textContent = '-- WEATHER';
    }
  } catch {
    elWeather.textContent = '-- WEATHER';
  }
}

async function updateBattery() {
  try {
    const battery = await navigator.getBattery();
    const update = () => {
      const pct = Math.round(battery.level * 100);
      const charging = battery.charging ? ' CHG' : '';
      elBattery.textContent = `${pct}%${charging}`;
      if (pct < 20) {
        elBattery.style.color = '#ff2d7b';
        elBattery.style.textShadow = '0 0 6px rgba(255, 45, 123, 0.5)';
      } else if (pct < 50) {
        elBattery.style.color = '#ffe600';
        elBattery.style.textShadow = '0 0 6px rgba(255, 230, 0, 0.3)';
      } else {
        elBattery.style.color = '';
        elBattery.style.textShadow = '';
      }
    };
    update();
    battery.addEventListener('levelchange', update);
    battery.addEventListener('chargingchange', update);
  } catch {
    elBattery.textContent = 'N/A';
  }
}

function updateNetwork() {
  const update = () => {
    if (navigator.onLine) {
      elNetwork.textContent = 'ONLINE';
      elNetwork.style.color = '';
    } else {
      elNetwork.textContent = 'OFFLINE';
      elNetwork.style.color = '#ff2d7b';
    }
  };
  update();
  window.addEventListener('online', update);
  window.addEventListener('offline', update);
}

function loadTopSites() {
  const container = document.getElementById('hud-bookmarks');
  if (!chrome?.topSites) return;

  chrome.topSites.get((sites) => {
    const top = sites.slice(0, 8);
    for (const site of top) {
      const hostname = new URL(site.url).hostname.replace('www.', '');
      const label = hostname.split('.')[0];
      const a = document.createElement('a');
      a.className = 'bookmark-link';
      a.href = site.url;
      a.dataset.label = label;
      a.textContent = `> ${label}`;
      container.appendChild(a);
    }
  });
}

function metricsTick() {
  for (const el of metricEls) {
    if (el) el.style.width = `${Math.random() * 70 + 15}%`;
  }
}

function animateMetrics() {
  metricsTick();
  metricsInterval = setInterval(metricsTick, 2500);
}
