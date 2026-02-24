// rain.js — Rain particles + lightning flashes

import { randomRange } from './utils.js';
import { triggerLightning } from './city.js';

let canvas, ctx;
let drops = [];
let animationId;
let intensity = 1;
let lightningTimer = 0;

const MAX_DROPS = 400;
const WIND_ANGLE = 15 * (Math.PI / 180);

export function initRain() {
  canvas = document.getElementById('rain-canvas');
  ctx = canvas.getContext('2d');
  resizeCanvas();

  window.addEventListener('resize', resizeCanvas);

  for (let i = 0; i < MAX_DROPS; i++) {
    drops.push(createDrop());
  }

  animate();
}

function resizeCanvas() {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
}

function createDrop(startAtTop = false) {
  return {
    x: randomRange(-50, canvas.width + 50),
    y: startAtTop ? randomRange(-100, -10) : randomRange(-canvas.height, canvas.height),
    speed: randomRange(8, 18),
    length: randomRange(15, 35),
    opacity: randomRange(0.1, 0.35),
    width: randomRange(0.5, 1.5),
  };
}

function animate() {
  const time = performance.now() / 1000;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const activeDrops = Math.floor(MAX_DROPS * intensity);
  ctx.strokeStyle = 'rgba(150, 180, 255, 1)';
  ctx.lineCap = 'round';

  for (let i = 0; i < drops.length; i++) {
    const d = drops[i];
    if (i >= activeDrops) continue;

    d.y += d.speed * intensity;
    d.x += Math.tan(WIND_ANGLE) * d.speed * intensity;

    if (d.y > canvas.height + 50) {
      drops[i] = createDrop(true);
      continue;
    }

    ctx.beginPath();
    ctx.globalAlpha = d.opacity * Math.min(intensity, 1);
    ctx.lineWidth = d.width;
    ctx.moveTo(d.x, d.y);
    ctx.lineTo(
      d.x - Math.sin(WIND_ANGLE) * d.length,
      d.y - Math.cos(WIND_ANGLE) * d.length
    );
    ctx.stroke();
  }

  lightningTimer -= 1 / 60;
  if (lightningTimer <= 0) {
    if (Math.random() < 0.002 * intensity) {
      doLightning();
      lightningTimer = randomRange(5, 15);
    }
  }

  animationId = requestAnimationFrame(animate);
}

function doLightning() {
  ctx.save();
  ctx.fillStyle = 'rgba(180, 200, 255, 0.06)';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.restore();

  triggerLightning();
}

export function setRainIntensity(newIntensity) {
  intensity = newIntensity;
}
