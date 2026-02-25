// cursor.js — Custom neon crosshair cursor with trail and click ripple

export function initCursor() {
  const cursorContainer = document.getElementById('custom-cursor');
  const crosshair = cursorContainer.querySelector('.cursor-crosshair');

  // Center dot
  const dot = document.createElement('div');
  dot.className = 'cursor-dot';
  crosshair.appendChild(dot);

  let mouseX = -100, mouseY = -100;
  let cursorX = -100, cursorY = -100;
  const trail = [];
  const TRAIL_LENGTH = 8;

  for (let i = 0; i < TRAIL_LENGTH; i++) {
    const trailDot = document.createElement('div');
    trailDot.style.cssText = `
      position: absolute; width: ${3 - i * 0.3}px; height: ${3 - i * 0.3}px;
      background: var(--neon-cyan); border-radius: 50%; pointer-events: none;
      opacity: ${0.4 - i * 0.04}; transform: translate(-50%, -50%);
      box-shadow: 0 0 ${4 - i * 0.4}px var(--neon-cyan);
    `;
    cursorContainer.appendChild(trailDot);
    trail.push({ el: trailDot, x: -100, y: -100 });
  }

  document.addEventListener('mousemove', (e) => {
    mouseX = e.clientX;
    mouseY = e.clientY;
  });

  document.addEventListener('click', (e) => {
    const ripple = document.createElement('div');
    ripple.className = 'click-ripple';
    ripple.style.left = e.clientX + 'px';
    ripple.style.top = e.clientY + 'px';
    cursorContainer.appendChild(ripple);

    if (typeof gsap !== 'undefined') {
      gsap.to(ripple, {
        scale: 3,
        opacity: 0,
        duration: 0.6,
        ease: 'power2.out',
        onComplete: () => ripple.remove(),
      });
    } else {
      setTimeout(() => ripple.remove(), 500);
    }
  });

  function updateCursor() {
    cursorX += (mouseX - cursorX) * 0.15;
    cursorY += (mouseY - cursorY) * 0.15;

    crosshair.style.left = cursorX + 'px';
    crosshair.style.top = cursorY + 'px';

    for (let i = trail.length - 1; i >= 0; i--) {
      const target = i === 0 ? { x: cursorX, y: cursorY } : trail[i - 1];
      trail[i].x += (target.x - trail[i].x) * 0.25;
      trail[i].y += (target.y - trail[i].y) * 0.25;
      trail[i].el.style.left = trail[i].x + 'px';
      trail[i].el.style.top = trail[i].y + 'px';
    }

    requestAnimationFrame(updateCursor);
  }

  updateCursor();
}
