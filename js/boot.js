// boot.js — Cinematic boot sequence with terminal output

const BOOT_LINES = [
  { text: '> NEOTAB v1.0.0', delay: 0 },
  { text: '> INITIALIZING SYSTEM...', delay: 50 },
  { text: '  [OK] Kernel loaded', delay: 30 },
  { text: '  [OK] Neural interface online', delay: 80 },
  { text: '  [OK] Holographic display calibrated', delay: 30 },
  { text: '> LOADING ENVIRONMENT...', delay: 40 },
  { text: '  [OK] Cityscape rendered', delay: 10 },
  { text: '  [OK] Atmospheric systems active', delay: 70 },
  { text: '  [OK] Data streams connected', delay: 30 },
  { text: '> ESTABLISHING CONNECTION...', delay: 60 },
  { text: '  [OK] Network uplink: SECURE', delay: 30 },
  { text: '  [OK] Encryption: AES-512-QUANTUM', delay: 50 },
  { text: '> SYSTEM READY', delay: 20 },
  { text: '> WELCOME, OPERATOR_', delay: 30 },
];

export function playBootSequence() {
  return new Promise((resolve) => {
    const screen = document.getElementById('boot-screen');
    const terminal = document.getElementById('boot-terminal');

    if (!screen || !terminal) {
      resolve();
      return;
    }

    let totalDelay = 0;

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

    totalDelay += 0;

    setTimeout(() => {
      screen.classList.add('flickering');
    }, totalDelay);

    totalDelay += 0;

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
