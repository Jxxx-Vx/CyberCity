// utils.js — shared helpers

export function generateNoiseTexture(width = 200, height = 200, opacity = 30) {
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

export function getTimeOfDayFactor() {
  const now = new Date();
  const hours = now.getHours() + now.getMinutes() / 60;
  return hours / 24;
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function mapRange(value, inMin, inMax, outMin, outMax) {
  return outMin + ((value - inMin) / (inMax - inMin)) * (outMax - outMin);
}

export function randomRange(min, max) {
  return Math.random() * (max - min) + min;
}
