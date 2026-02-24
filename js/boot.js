// boot.js — Cinematic boot sequence with terminal output

const BOOT_LINES = [
  { text: '> NEOTAB v1.0.0', delay: 0 },
  { text: '> INITIALIZING SYSTEM...', delay: 150 },
  { text: '  [OK] Kernel loaded', delay: 100 },
  { text: '  [OK] Neural interface online', delay: 80 },
  { text: '  [OK] Holographic display calibrated', delay: 120 },
  { text: '> LOADING ENVIRONMENT...', delay: 200 },
  { text: '  [OK] Cityscape rendered', delay: 100 },
  { text: '  [OK] Atmospheric systems active', delay: 80 },
  { text: '  [OK] Data streams connected', delay: 90 },
  { text: '> ESTABLISHING CONNECTION...', delay: 150 },
  { text: '  [OK] Network uplink: SECURE', delay: 100 },
  { text: '  [OK] Encryption: AES-512-QUANTUM', delay: 80 },
  { text: '> SYSTEM READY', delay: 200 },
  { text: '> WELCOME, OPERATOR_', delay: 100 },
];

export function playBootSequence() {
  return new Promise((resolve) => {
    const screen = document.getElementById('boot-screen');
    const terminal = document.getElementById('boot-terminal');

    if (!screen || !terminal) {
      resolve();
      return;
    }

    let totalDelay = 300;

    BOOT_LINES.forEach((line) => {
      totalDelay += line.delay;
      const lineEl = document.createElement('div');
      lineEl.className = 'boot-line';
      lineEl.textContent = line.text;
      terminal.appendChild(lineEl);

      setTimeout(() => {
        if (typeof gsap !== 'undefined') {
          gsap.to(lineEl, { opacity: 1, duration: 0.05 });
        } else {
          lineEl.style.opacity = 1;
        }
      }, totalDelay);
    });

    totalDelay += 600;

    setTimeout(() => {
      screen.classList.add('flickering');
    }, totalDelay);

    totalDelay += 300;

    setTimeout(() => {
      if (typeof gsap !== 'undefined') {
        screen.style.background = 'rgba(0, 240, 255, 0.15)';
        gsap.to(screen, {
          opacity: 0,
          duration: 0.8,
          ease: 'power2.inOut',
          onComplete: () => {
            screen.style.display = 'none';
            resolve();
          },
        });
      } else {
        screen.style.display = 'none';
        resolve();
      }
    }, totalDelay);
  });
}
