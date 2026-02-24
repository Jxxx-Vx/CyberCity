// hud.js — Clock, date, system metrics, flicker animations

export function initHUD() {
  updateClock();
  setInterval(updateClock, 1000);
  animateMetrics();
  document.getElementById('system-hud').classList.add('active');
}

function updateClock() {
  const now = new Date();
  const time = now.toLocaleTimeString('en-US', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const date = now.toLocaleDateString('en-US', { weekday: 'short', year: 'numeric', month: 'short', day: '2-digit' });

  document.getElementById('hud-time').textContent = time;
  document.getElementById('hud-date').textContent = date.toUpperCase();
}

function animateMetrics() {
  const bars = ['cpu-bar', 'mem-bar', 'net-bar'];
  function tick() {
    bars.forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      const target = Math.random() * 80 + 10;
      el.style.width = `${target}%`;
    });
  }
  tick();
  setInterval(tick, 2000);
}

export function setHUDOpacity(opacity) {
  document.getElementById('system-hud').style.opacity = opacity;
}
