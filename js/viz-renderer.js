// viz-renderer.js — NeoTab's own spectrum renderer (canvas 2D, no dependencies).
//
// Feed it an array of levels (0..1, low → high frequency) every frame and it
// draws one of the visualizer styles at the bottom of the screen. Both audio
// sources (native host and screen share) use it, so every style and color
// scheme works in either mode.

export const GRADIENT_STOPS = {
  'neon-city': [[0,'#ffe600'],[.08,'#00ff88'],[.18,'#00f0ff'],[.35,'#bf00ff'],[.55,'#ff00aa'],[.75,'#ff003c'],[1,'#ffffff']],
  'synthwave': [[0,'#00ffe1'],[.1,'#00d4ff'],[.25,'#8b31ff'],[.45,'#f222ff'],[.65,'#ff2975'],[1,'#ffffff']],
  'vaporwave': [[0,'#fffb96'],[.1,'#01cdfe'],[.22,'#05ffa1'],[.4,'#b967ff'],[.6,'#ff71ce'],[1,'#ffffff']],
  'inferno':   [[0,'#330000'],[.1,'#ff0000'],[.2,'#ff4400'],[.35,'#ff8800'],[.55,'#ffcc00'],[.8,'#ffffff']],
  'matrix':    [[0,'#001a00'],[.12,'#00cc44'],[.3,'#39ff14'],[.5,'#88ff55'],[.7,'#ccffcc'],[1,'#ffffff']],
  'sunset':    [[0,'#0a0025'],[.08,'#4a0080'],[.2,'#e6005c'],[.35,'#ff6633'],[.55,'#ffcc33'],[.75,'#fff5b8'],[1,'#ffffff']],
  'aurora':    [[0,'#0d0d2b'],[.1,'#00cc99'],[.2,'#00ffcc'],[.35,'#66ffff'],[.55,'#cc99ff'],[.75,'#ff66cc'],[1,'#ffffff']],
  'ice':       [[0,'#000033'],[.08,'#003366'],[.18,'#0099cc'],[.35,'#00ddff'],[.55,'#aaeeff'],[.75,'#ffffff']],
  'rainbow':   [[0,'#ff0000'],[.17,'#ff8800'],[.33,'#ffff00'],[.5,'#00ff00'],[.67,'#0088ff'],[.83,'#8800ff'],[1,'#ff00ff']],
  'classic':   [[0,'#0000ff'],[.25,'#00ffff'],[.5,'#00ff00'],[.75,'#ffff00'],[1,'#ff0000']],
};

// bars = bars per side (the spectrum is mirrored: bass in the middle, treble
// at both edges). bars: 0 means "as many as fit, ~3px each".
const STYLES = {
  'line':        { kind: 'line',   bars: 96 },
  'bars-dense':  { kind: 'bars',   bars: 128, gap: 0.25, round: true, glow: true },
  'bars-medium': { kind: 'bars',   bars: 56,  gap: 0.25, round: true, glow: true },
  'bars-wide':   { kind: 'bars',   bars: 28,  gap: 0.3,  round: true, glow: true },
  'led':         { kind: 'led',    bars: 44,  gap: 0.22 },
  'radial':      { kind: 'radial', bars: 80 },
  'fft':         { kind: 'bars',   bars: 0,   gap: 0,    noPeaks: true },
  'outline':     { kind: 'bars',   bars: 48,  gap: 0.25, outline: true },
  'lumi':        { kind: 'lumi',   bars: 36,  gap: 0.25 },
};

export const VIZ_STYLE_NAMES = Object.keys(STYLES);

export const MAX_BAR_HEIGHT = 0.55; // tallest bar, as a fraction of the canvas height
const PEAK_HOLD_S = 0.6;     // peak markers wait this long before dropping
const PEAK_ACCEL = 2.4;      // then fall with this acceleration (canvas heights / s²)
const LED_SEGMENT = 6;       // px per LED cell
const LED_SPACING = 2;       // px between LED cells

export class SpectrumRenderer {
  constructor(container) {
    this.container = container;
    this.canvas = document.createElement('canvas');
    this.canvas.style.cssText = 'position:absolute;left:0;bottom:0;width:100%;height:100%;display:block;';
    container.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d');
    this.style = 'line';
    this.color = 'neon-city';
    this.values = new Float32Array(0);
    this.peaks = new Float32Array(0);
    this.peakHold = new Float32Array(0);
    this.peakSpeed = new Float32Array(0);
    this.gradients = {};
    this.angle = 0;
    this.blurred = new Float32Array(0);
    this.setSmoothing(0.6);
    this.lastTime = performance.now();
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();
  }

  setStyle(style) {
    if (!STYLES[style]) style = 'line';
    if (style === this.style) return;
    this.style = style;
    this.values = new Float32Array(0); // re-sized on next frame
  }

  // 0 = raw and twitchy, 1 = very smooth. Controls two things:
  //  - across the spectrum: each band is blended with its neighbours (Gaussian
  //    blur), so the outline flows instead of looking like a jagged comb
  //  - over time: bars ease towards their new height instead of snapping
  setSmoothing(s) {
    s = Math.min(1, Math.max(0, Number(s) || 0));
    if (s === this.smoothing) return;
    this.smoothing = s;
    const sigma = 0.4 + s * 3.6;                 // in input bands
    const radius = Math.ceil(sigma * 2);
    const kernel = [];
    let sum = 0;
    for (let k = -radius; k <= radius; k++) {
      const wgt = Math.exp(-(k * k) / (2 * sigma * sigma));
      kernel.push(wgt);
      sum += wgt;
    }
    this.kernel = kernel.map(wgt => wgt / sum);
    this.rise = 0.7 - s * 0.45;                  // share of the gap closed per 60 fps frame
    this.fall = 0.35 - s * 0.27;
  }

  setColor(color) {
    if (!GRADIENT_STOPS[color]) color = 'neon-city';
    if (color === this.color) return;
    this.color = color;
    this.gradients = {};
  }

  resize() {
    const dpr = window.devicePixelRatio || 1;
    const rect = this.container.getBoundingClientRect();
    this.w = Math.max(1, rect.width);
    this.h = Math.max(1, rect.height);
    this.canvas.width = Math.round(this.w * dpr);
    this.canvas.height = Math.round(this.h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.gradients = {};
    this.values = new Float32Array(0);
  }

  destroy() {
    this.resizeObserver.disconnect();
    this.canvas.remove();
  }

  // levels: 0..1 per frequency band, low → high. beat: 0..1 pulse strength.
  render(levels, beat = 0) {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.lastTime) / 1000);
    this.lastTime = now;

    const cfg = STYLES[this.style];
    const count = cfg.bars || Math.max(16, Math.floor(this.w / 2 / 3));
    this.update(levels, count, dt, cfg.noPeaks);

    const { ctx, w, h } = this;
    ctx.clearRect(0, 0, w, h);
    if (cfg.kind === 'line') this.drawLine();
    else if (cfg.kind === 'radial') this.drawRadial(dt);
    else if (cfg.kind === 'lumi') this.drawLumi(cfg);
    else if (cfg.kind === 'led') this.drawLed(cfg);
    else this.drawBars(cfg, beat);
  }

  // Resample the input to `count` bars, smooth them and move the peak markers.
  update(levels, count, dt, noPeaks) {
    if (this.values.length !== count) {
      this.values = new Float32Array(count);
      this.peaks = new Float32Array(count);
      this.peakHold = new Float32Array(count);
      this.peakSpeed = new Float32Array(count);
    }
    // Blend each input band with its neighbours (edges repeat the end value)
    const n = levels.length;
    if (this.blurred.length !== n) this.blurred = new Float32Array(n);
    const kernel = this.kernel;
    const radius = (kernel.length - 1) / 2;
    for (let j = 0; j < n; j++) {
      let acc = 0;
      for (let k = -radius; k <= radius; k++) {
        acc += kernel[k + radius] * (levels[Math.min(n - 1, Math.max(0, j + k))] || 0);
      }
      this.blurred[j] = acc;
    }
    const src = this.blurred;

    // Easing is defined per 60 fps frame; scale it to the real frame time
    const frames = dt * 60;
    const riseA = 1 - Math.pow(1 - this.rise, frames);
    const fallA = 1 - Math.pow(1 - this.fall, frames);

    for (let i = 0; i < count; i++) {
      let target;
      if (count <= n) {
        // Several input bands per bar: average them
        const from = Math.floor(i * n / count);
        const to = Math.max(from + 1, Math.floor((i + 1) * n / count));
        target = 0;
        for (let j = from; j < to; j++) target += src[j];
        target /= to - from;
      } else {
        // More bars than bands: blend the two nearest
        const pos = i / (count - 1) * (n - 1);
        const j = Math.floor(pos);
        const t = pos - j;
        target = src[j] * (1 - t) + src[Math.min(n - 1, j + 1)] * t;
      }
      target = Math.min(1, Math.max(0, target || 0));
      const v = this.values[i];
      this.values[i] = v + (target - v) * (target > v ? riseA : fallA);

      if (noPeaks) continue;
      const level = this.values[i];
      if (level >= this.peaks[i]) {
        this.peaks[i] = level;
        this.peakHold[i] = PEAK_HOLD_S;
        this.peakSpeed[i] = 0;
      } else if (this.peakHold[i] > 0) {
        this.peakHold[i] -= dt;
      } else {
        this.peakSpeed[i] += PEAK_ACCEL * dt;
        this.peaks[i] = Math.max(level, this.peaks[i] - this.peakSpeed[i] * dt);
      }
    }
  }

  verticalGradient() {
    if (!this.gradients.vertical) {
      const g = this.ctx.createLinearGradient(0, this.h, 0, this.h * (1 - MAX_BAR_HEIGHT));
      for (const [pos, c] of GRADIENT_STOPS[this.color]) g.addColorStop(pos, c);
      this.gradients.vertical = g;
    }
    return this.gradients.vertical;
  }

  // x position of bar i on each side of the centre line
  layout(count, gapRatio) {
    const slot = this.w / 2 / count;
    const gap = slot * gapRatio;
    return { slot, gap, barW: Math.max(1, slot - gap) };
  }

  forEachMirrored(count, slot, gap, fn) {
    const mid = this.w / 2;
    for (let i = 0; i < count; i++) {
      fn(i, mid + i * slot + gap / 2);          // right side
      fn(i, mid - (i + 1) * slot + gap / 2);    // left side
    }
  }

  drawBars(cfg, beat) {
    const { ctx, h } = this;
    const count = this.values.length;
    const { slot, gap, barW } = this.layout(count, cfg.gap);
    const radius = cfg.round ? Math.min(barW / 2, 4) : 0;
    const maxH = h * MAX_BAR_HEIGHT;
    const grad = this.verticalGradient();

    const barsPath = new Path2D();
    const peaksPath = new Path2D();
    const peakH = Math.max(1.5, Math.min(4, barW * 0.3));
    this.forEachMirrored(count, slot, gap, (i, x) => {
      const barH = this.values[i] * maxH;
      if (barH >= 0.5) {
        if (radius) barsPath.roundRect(x, h - barH, barW, barH, [radius, radius, 0, 0]);
        else barsPath.rect(x, h - barH, barW, barH);
      }
      if (!cfg.noPeaks) {
        const peakY = this.peaks[i] * maxH;
        if (peakY > barH + 2) peaksPath.rect(x, h - peakY - peakH, barW, peakH);
      }
    });

    ctx.save();
    if (cfg.glow) {
      ctx.shadowColor = GRADIENT_STOPS[this.color][3][1];
      ctx.shadowBlur = 12;
    }
    if (cfg.outline) {
      ctx.globalAlpha = 0.15;
      ctx.fillStyle = grad;
      ctx.fill(barsPath);
      ctx.globalAlpha = 1;
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = grad;
      ctx.stroke(barsPath);
    } else {
      ctx.fillStyle = grad;
      ctx.fill(barsPath);
    }
    ctx.restore();

    if (beat > 0.3) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = (beat - 0.3) * 0.4;
      ctx.fillStyle = grad;
      ctx.fill(barsPath);
      ctx.restore();
    }

    ctx.fillStyle = grad;
    ctx.fill(peaksPath);
  }

  drawLed(cfg) {
    const { ctx, h } = this;
    const count = this.values.length;
    const { slot, gap, barW } = this.layout(count, cfg.gap);
    const maxH = h * MAX_BAR_HEIGHT;
    const cell = LED_SEGMENT + LED_SPACING;
    const cells = Math.floor(maxH / cell);
    const lit = new Path2D();
    const unlit = new Path2D();
    const peaks = new Path2D();
    this.forEachMirrored(count, slot, gap, (i, x) => {
      const on = Math.round(this.values[i] * cells);
      const peakCell = Math.round(this.peaks[i] * cells);
      for (let c = 0; c < cells; c++) {
        const y = h - (c + 1) * cell + LED_SPACING;
        (c < on ? lit : (c === peakCell - 1 && peakCell > on ? peaks : unlit)).rect(x, y, barW, LED_SEGMENT);
      }
    });
    const grad = this.verticalGradient();
    ctx.fillStyle = grad;
    ctx.globalAlpha = 0.07;
    ctx.fill(unlit);
    ctx.globalAlpha = 1;
    ctx.fill(lit);
    ctx.fill(peaks);
  }

  drawLumi(cfg) {
    // Fixed-height columns whose brightness follows the level
    const { ctx, h } = this;
    const count = this.values.length;
    const { slot, gap, barW } = this.layout(count, cfg.gap);
    const colH = h * MAX_BAR_HEIGHT;
    const radius = Math.min(barW / 2, 4);
    ctx.fillStyle = this.verticalGradient();
    this.forEachMirrored(count, slot, gap, (i, x) => {
      const v = this.values[i];
      if (v < 0.02) return;
      ctx.globalAlpha = Math.min(1, v * v * 1.3);
      ctx.beginPath();
      ctx.roundRect(x, h - colH, barW, colH, [radius, radius, 0, 0]);
      ctx.fill();
    });
    ctx.globalAlpha = 1;
  }

  drawLine() {
    const { ctx, w, h } = this;
    const count = this.values.length;
    const maxH = h * MAX_BAR_HEIGHT;
    const mid = w / 2;
    const step = mid / (count - 1);

    // Points from the left edge (treble) through the middle (bass) to the right edge
    const pts = [];
    for (let i = count - 1; i >= 0; i--) pts.push([mid - i * step, h - this.values[i] * maxH]);
    for (let i = 1; i < count; i++) pts.push([mid + i * step, h - this.values[i] * maxH]);

    const curve = new Path2D();
    curve.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length - 1; i++) {
      const xc = (pts[i][0] + pts[i + 1][0]) / 2;
      const yc = (pts[i][1] + pts[i + 1][1]) / 2;
      curve.quadraticCurveTo(pts[i][0], pts[i][1], xc, yc);
    }
    curve.lineTo(pts[pts.length - 1][0], pts[pts.length - 1][1]);

    const area = new Path2D(curve);
    area.lineTo(w, h);
    area.lineTo(0, h);
    area.closePath();

    const grad = this.verticalGradient();
    ctx.save();
    ctx.globalAlpha = 0.3;
    ctx.fillStyle = grad;
    ctx.fill(area);
    ctx.globalAlpha = 1;
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = grad;
    ctx.shadowColor = GRADIENT_STOPS[this.color][3][1];
    ctx.shadowBlur = 10;
    ctx.stroke(curve);
    ctx.restore();
  }

  drawRadial(dt) {
    const { ctx, w, h } = this;
    const count = this.values.length;
    const cx = w / 2;
    const cy = h * 0.58;
    const inner = h * 0.2;
    const maxLen = h * 0.36;
    this.angle += dt * 0.25;

    if (!this.gradients.radial) {
      const g = ctx.createRadialGradient(cx, cy, inner, cx, cy, inner + maxLen);
      for (const [pos, c] of GRADIENT_STOPS[this.color]) g.addColorStop(pos, c);
      this.gradients.radial = g;
    }

    // Mirrored around the circle: bass at the top, treble at the bottom
    const spokes = new Path2D();
    const step = Math.PI / count;
    const width = Math.max(1.5, inner * step * 0.7);
    for (let i = 0; i < count; i++) {
      const len = Math.max(1, this.values[i] * maxLen);
      for (const side of [1, -1]) {
        const a = this.angle - Math.PI / 2 + side * (i + 0.5) * step;
        const cos = Math.cos(a), sin = Math.sin(a);
        spokes.moveTo(cx + cos * inner, cy + sin * inner);
        spokes.lineTo(cx + cos * (inner + len), cy + sin * (inner + len));
      }
    }
    ctx.save();
    ctx.strokeStyle = this.gradients.radial;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.shadowColor = GRADIENT_STOPS[this.color][3][1];
    ctx.shadowBlur = 10;
    ctx.stroke(spokes);
    ctx.globalAlpha = 0.35;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, inner - 4, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}
