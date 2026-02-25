// hud.js — Cyberpunk command center: clock, greeting, weather, battery, metrics

import { getRenderedFrames } from './city.js';

const WEATHER_URL = 'https://wttr.in/?format=%t+%C';

export function initHUD() {
  updateClock();
  setInterval(updateClock, 1000);

  updateGreeting();
  setInterval(updateGreeting, 60000);

  animateMetrics();
  fetchWeather();
  setInterval(fetchWeather, 600000); // refresh weather every 10 min
  updateBattery();
  updateNetwork();
  initFPSCounter();
  loadTopSites();
}

// ─── FPS Counter ──────────────────────────────────────────────────────────────

function initFPSCounter() {
  const el = document.getElementById('hud-fps');
  setInterval(() => {
    el.textContent = `${getRenderedFrames()}`;
  }, 1000);
}

function updateClock() {
  // Don't overwrite when timer owns the clock
  if (document.body.classList.contains('timer-active')) return;

  const now = new Date();
  const time = now.toLocaleTimeString('en-US', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const date = now.toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'short', day: '2-digit' });

  document.getElementById('hud-time').textContent = time;
  document.getElementById('hud-date').textContent = date.toUpperCase();
}

function updateGreeting() {
  // Don't overwrite when timer owns the greeting
  if (document.body.classList.contains('timer-active')) return;

  const hour = new Date().getHours();
  let greeting;
  if (hour < 5) greeting = 'GOOD NIGHT, OPERATOR';
  else if (hour < 12) greeting = 'GOOD MORNING, OPERATOR';
  else if (hour < 17) greeting = 'GOOD AFTERNOON, OPERATOR';
  else if (hour < 21) greeting = 'GOOD EVENING, OPERATOR';
  else greeting = 'GOOD NIGHT, OPERATOR';

  document.getElementById('hud-greeting').textContent = greeting;
}

async function fetchWeather() {
  const el = document.getElementById('hud-weather');
  try {
    const resp = await fetch(WEATHER_URL);
    const text = (await resp.text()).trim();
    if (text && !text.includes('Unknown')) {
      el.textContent = text.toUpperCase();
    } else {
      el.textContent = '-- WEATHER';
    }
  } catch {
    el.textContent = '-- WEATHER';
  }
}

async function updateBattery() {
  const el = document.getElementById('hud-battery');
  try {
    const battery = await navigator.getBattery();
    const update = () => {
      const pct = Math.round(battery.level * 100);
      const charging = battery.charging ? ' CHG' : '';
      el.textContent = `${pct}%${charging}`;
      // Color shift based on level
      if (pct < 20) {
        el.style.color = '#ff2d7b';
        el.style.textShadow = '0 0 6px rgba(255, 45, 123, 0.5)';
      } else if (pct < 50) {
        el.style.color = '#ffe600';
        el.style.textShadow = '0 0 6px rgba(255, 230, 0, 0.3)';
      } else {
        el.style.color = '';
        el.style.textShadow = '';
      }
    };
    update();
    battery.addEventListener('levelchange', update);
    battery.addEventListener('chargingchange', update);
  } catch {
    el.textContent = 'N/A';
  }
}

function updateNetwork() {
  const el = document.getElementById('hud-network');
  const update = () => {
    if (navigator.onLine) {
      el.textContent = 'ONLINE';
      el.style.color = '';
    } else {
      el.textContent = 'OFFLINE';
      el.style.color = '#ff2d7b';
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

function animateMetrics() {
  const bars = ['cpu-bar', 'mem-bar', 'net-bar'];
  function tick() {
    bars.forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.style.width = `${Math.random() * 70 + 15}%`;
    });
  }
  tick();
  setInterval(tick, 2500);
}
