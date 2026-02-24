// city.js — Cyberpunk cityscape rendering with parallax + reflections

import { randomRange, lerp } from './utils.js';

let canvas, ctx;
let buildings = [];
let billboards = [];
let mouseX = 0.5;
let mouseY = 0.5;
let animationId;

const LAYERS = [
  { count: 8, minH: 0.15, maxH: 0.35, yBase: 0.65, color: '#06061a', windowColor: '#1a1a3a', parallaxFactor: 0.01, opacity: 0.6 },
  { count: 10, minH: 0.2, maxH: 0.45, yBase: 0.6, color: '#0a0a25', windowColor: '#2a1a4a', parallaxFactor: 0.02, opacity: 0.7 },
  { count: 12, minH: 0.25, maxH: 0.55, yBase: 0.55, color: '#0f0f30', windowColor: '#00f0ff', parallaxFactor: 0.035, opacity: 0.85 },
  { count: 8, minH: 0.35, maxH: 0.65, yBase: 0.5, color: '#14143a', windowColor: '#ff00aa', parallaxFactor: 0.05, opacity: 1 },
];

export function initCity() {
  canvas = document.getElementById('city-canvas');
  ctx = canvas.getContext('2d');
  resizeCanvas();
  generateBuildings();
  generateBillboards();

  window.addEventListener('resize', () => {
    resizeCanvas();
    generateBuildings();
    generateBillboards();
  });

  document.addEventListener('mousemove', (e) => {
    mouseX = e.clientX / window.innerWidth;
    mouseY = e.clientY / window.innerHeight;
  });

  animate();
}

function resizeCanvas() {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
}

function generateBuildings() {
  buildings = [];
  const W = canvas.width;
  const H = canvas.height;

  for (const layer of LAYERS) {
    const layerBuildings = [];
    let x = -W * 0.1;
    for (let i = 0; i < layer.count; i++) {
      const width = randomRange(W * 0.04, W * 0.12);
      const height = randomRange(H * layer.minH, H * layer.maxH);
      const y = H * layer.yBase;
      const gap = randomRange(W * 0.005, W * 0.03);

      const windows = [];
      const winCols = Math.floor(width / 15);
      const winRows = Math.floor(height / 20);
      for (let r = 0; r < winRows; r++) {
        for (let c = 0; c < winCols; c++) {
          if (Math.random() > 0.4) {
            windows.push({
              x: (c + 0.5) * (width / winCols) - 3,
              y: (r + 0.5) * (height / winRows) - 4,
              w: 6,
              h: 8,
              flicker: Math.random(),
              flickerSpeed: randomRange(0.5, 3),
              on: true,
            });
          }
        }
      }

      layerBuildings.push({ x, y: y - height, width, height, windows });
      x += width + gap;
    }
    buildings.push({ ...layer, buildings: layerBuildings });
  }
}

function generateBillboards() {
  billboards = [];
  const fgLayer = buildings[buildings.length - 1];
  if (!fgLayer) return;
  for (let i = 0; i < 2; i++) {
    const b = fgLayer.buildings[Math.floor(Math.random() * fgLayer.buildings.length)];
    if (!b) continue;
    billboards.push({
      x: b.x + b.width * 0.1,
      y: b.y + b.height * 0.1,
      w: b.width * 0.8,
      h: b.height * 0.2,
      hue: Math.random() > 0.5 ? 180 : 320,
      phase: Math.random() * Math.PI * 2,
      parentLayer: buildings.length - 1,
    });
  }
}

function animate() {
  const time = performance.now() / 1000;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  buildings.forEach((layer, layerIdx) => {
    const offsetX = (mouseX - 0.5) * layer.parallaxFactor * canvas.width;
    const offsetY = (mouseY - 0.5) * layer.parallaxFactor * canvas.height * 0.3;

    ctx.save();
    ctx.globalAlpha = layer.opacity;

    layer.buildings.forEach((b) => {
      const bx = b.x + offsetX;
      const by = b.y + offsetY;

      ctx.fillStyle = layer.color;
      ctx.fillRect(bx, by, b.width, b.height);

      ctx.strokeStyle = layer.windowColor;
      ctx.lineWidth = 1;
      ctx.globalAlpha = layer.opacity * 0.5;
      ctx.strokeRect(bx, by, b.width, 2);
      ctx.globalAlpha = layer.opacity;

      b.windows.forEach((w) => {
        const flicker = Math.sin(time * w.flickerSpeed + w.flicker * 100);
        if (flicker < -0.8) return;

        ctx.fillStyle = layer.windowColor;
        ctx.globalAlpha = layer.opacity * lerp(0.3, 0.9, (flicker + 1) / 2);
        ctx.fillRect(bx + w.x, by + w.y, w.w, w.h);
      });
      ctx.globalAlpha = layer.opacity;
    });

    ctx.restore();
  });

  billboards.forEach((bb) => {
    const layer = buildings[bb.parentLayer];
    const offsetX = (mouseX - 0.5) * layer.parallaxFactor * canvas.width;
    const offsetY = (mouseY - 0.5) * layer.parallaxFactor * canvas.height * 0.3;
    const bx = bb.x + offsetX;
    const by = bb.y + offsetY;

    const pulse = Math.sin(time * 2 + bb.phase) * 0.3 + 0.7;
    ctx.save();
    ctx.globalAlpha = pulse * 0.6;
    ctx.fillStyle = `hsla(${bb.hue}, 100%, 60%, 0.3)`;
    ctx.shadowColor = `hsla(${bb.hue}, 100%, 60%, 0.8)`;
    ctx.shadowBlur = 20;
    ctx.fillRect(bx, by, bb.w, bb.h);

    for (let sy = 0; sy < bb.h; sy += 3) {
      ctx.fillStyle = `rgba(0,0,0,0.15)`;
      ctx.fillRect(bx, by + sy, bb.w, 1);
    }
    ctx.restore();
  });

  drawReflections(time);

  animationId = requestAnimationFrame(animate);
}

function drawReflections(time) {
  const horizonY = canvas.height * 0.6;
  const reflectionH = canvas.height - horizonY;

  ctx.save();
  ctx.globalAlpha = 0.15;

  buildings.forEach((layer) => {
    const offsetX = (mouseX - 0.5) * layer.parallaxFactor * canvas.width;
    layer.buildings.forEach((b) => {
      const bx = b.x + offsetX;
      b.windows.forEach((w) => {
        const wy = b.y + w.y;
        if (wy > horizonY - b.height * 0.5) {
          const reflectY = horizonY + (horizonY - wy) * 0.3;
          if (reflectY < canvas.height) {
            ctx.fillStyle = layer.windowColor;
            ctx.globalAlpha = 0.08 + Math.sin(time + w.flicker) * 0.03;
            ctx.fillRect(bx + w.x - 1, reflectY, w.w + 2, 4);
          }
        }
      });
    });
  });

  const grad = ctx.createLinearGradient(0, horizonY, 0, canvas.height);
  grad.addColorStop(0, 'rgba(10, 10, 26, 0.3)');
  grad.addColorStop(1, 'rgba(10, 10, 26, 0.95)');
  ctx.globalAlpha = 1;
  ctx.fillStyle = grad;
  ctx.fillRect(0, horizonY, canvas.width, reflectionH);

  ctx.restore();
}

export function setCityIntensity(intensity) {
  // Could dim window brightness etc.
}

export function triggerLightning() {
  const flash = document.createElement('div');
  flash.style.cssText = `
    position: fixed; top: 0; left: 0; width: 100%; height: 100%;
    background: rgba(200, 200, 255, 0.08); z-index: 1; pointer-events: none;
  `;
  document.body.appendChild(flash);
  if (typeof gsap !== 'undefined') {
    gsap.to(flash, { opacity: 0, duration: 0.5, onComplete: () => flash.remove() });
  } else {
    setTimeout(() => flash.remove(), 500);
  }
}
