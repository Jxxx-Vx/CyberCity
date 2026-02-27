// cursor.js — Custom neon crosshair cursor with click ripple

let rafId = null;
let updateFn = null;

export function initCursor() {
  const cursorContainer = document.getElementById('custom-cursor');
  const crosshair = cursorContainer.querySelector('.cursor-crosshair');

  // Center dot
  const dot = document.createElement('div');
  dot.className = 'cursor-dot';
  crosshair.appendChild(dot);

  let mouseX = -100, mouseY = -100;
  let cursorX = -100, cursorY = -100;

  document.addEventListener('mousemove', (e) => {
    mouseX = e.clientX;
    mouseY = e.clientY;
  });

  document.addEventListener('click', (e) => {
    if (document.body.classList.contains('paused')) return;
    const ripple = document.createElement('div');
    ripple.className = 'click-ripple';
    ripple.style.left = `${e.clientX}px`;
    ripple.style.top = `${e.clientY}px`;
    cursorContainer.appendChild(ripple);

    if (typeof gsap !== 'undefined') {
      gsap.fromTo(ripple,
        { scale: 1, opacity: 1 },
        { scale: 3, opacity: 0, duration: 0.6, ease: 'power2.out', onComplete: () => ripple.remove() }
      );
    } else {
      setTimeout(() => ripple.remove(), 500);
    }
  });

  function updateCursor() {
    cursorX += (mouseX - cursorX) * 0.15;
    cursorY += (mouseY - cursorY) * 0.15;

    crosshair.style.left = `${cursorX}px`;
    crosshair.style.top = `${cursorY}px`;

    rafId = requestAnimationFrame(updateCursor);
  }

  // Lightweight mousemove-only update (no rAF loop) used while paused
  function updateCursorDirect() {
    crosshair.style.left = `${mouseX}px`;
    crosshair.style.top = `${mouseY}px`;
  }

  onMoveHandler = updateCursorDirect;
  updateFn = updateCursor;
  updateCursor();
}

let onMoveHandler = null;
let moveListenerActive = false;

function onMouseMovePaused() {
  if (onMoveHandler) onMoveHandler();
}

export function pauseCursor() {
  if (rafId) cancelAnimationFrame(rafId);
  rafId = null;
  if (!moveListenerActive) {
    document.addEventListener('mousemove', onMouseMovePaused);
    moveListenerActive = true;
  }
}

export function resumeCursor() {
  if (moveListenerActive) {
    document.removeEventListener('mousemove', onMouseMovePaused);
    moveListenerActive = false;
  }
  if (!rafId && updateFn) updateFn();
}
