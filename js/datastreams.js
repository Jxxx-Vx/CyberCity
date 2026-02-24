// datastreams.js — Holographic scrolling data streams

import { randomRange } from './utils.js';

let canvas, ctx;
let streams = [];
let animationId;
let speed = 1;

const STREAM_COUNT = 15;
const CHARS = 'ABCDEF0123456789アイウエオカキクケコ◊∆∇≡≈∫∞▓▒░';

export function initDataStreams() {
  canvas = document.getElementById('datastream-canvas');
  ctx = canvas.getContext('2d');
  resizeCanvas();

  window.addEventListener('resize', () => {
    resizeCanvas();
    generateStreams();
  });

  generateStreams();
  animate();
}

function resizeCanvas() {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
}

function generateStreams() {
  streams = [];
  for (let i = 0; i < STREAM_COUNT; i++) {
    streams.push(createStream());
  }
}

function createStream() {
  const charCount = Math.floor(randomRange(10, 30));
  const chars = [];
  for (let i = 0; i < charCount; i++) {
    chars.push(CHARS[Math.floor(Math.random() * CHARS.length)]);
  }
  return {
    x: randomRange(0, canvas.width),
    y: randomRange(-canvas.height, 0),
    chars,
    fontSize: randomRange(10, 16),
    speed: randomRange(0.5, 2),
    opacity: randomRange(0.03, 0.1),
    hue: Math.random() > 0.7 ? 320 : 180,
    changeTimer: 0,
  };
}

function animate() {
  const time = performance.now() / 1000;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  streams.forEach((s) => {
    s.y += s.speed * speed;

    if (s.y > canvas.height + s.chars.length * s.fontSize) {
      Object.assign(s, createStream());
      s.y = -s.chars.length * s.fontSize;
    }

    s.changeTimer += speed / 60;
    if (s.changeTimer > 0.3) {
      s.changeTimer = 0;
      const idx = Math.floor(Math.random() * s.chars.length);
      s.chars[idx] = CHARS[Math.floor(Math.random() * CHARS.length)];
    }

    ctx.font = `${s.fontSize}px 'Share Tech Mono', monospace`;
    s.chars.forEach((char, i) => {
      const cy = s.y + i * s.fontSize;
      if (cy < -s.fontSize || cy > canvas.height + s.fontSize) return;

      const fadeT = i / s.chars.length;
      ctx.globalAlpha = s.opacity * (1 - fadeT * 0.7);
      ctx.fillStyle = `hsla(${s.hue}, 100%, 70%, 1)`;
      ctx.fillText(char, s.x, cy);
    });
  });

  animationId = requestAnimationFrame(animate);
}

export function setStreamSpeed(newSpeed) {
  speed = newSpeed;
}
