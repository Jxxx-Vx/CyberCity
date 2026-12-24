// particle-light.js — What the particle effects share: glow, ripples and the cursor
//
// Particles are added up in a light buffer. It leaves short trails and a soft glow, and
// is then laid over a picture. Ripples are a small water simulation the cursor pushes on.

import * as THREE from '../lib/three/three.module.min.js';

export const calmMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

const MAX_PIXELS = 3.2e6;      // light buffer limit
const RIPPLE_WIDTH = 640, RIPPLE_RATE = 240;       // cells across, steps per second

const HEAD = 'precision highp float; precision highp int; precision highp sampler2D;\n';
const SCREEN_VERT = HEAD + 'out vec2 vUv; void main() { vUv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(vUv * 2. - 1., 0., 1.); }';

export const material = (vertexShader, fragmentShader, uniforms, options) => new THREE.RawShaderMaterial({
  glslVersion: THREE.GLSL3, vertexShader: vertexShader ? HEAD + vertexShader : SCREEN_VERT, fragmentShader: HEAD + fragmentShader, uniforms, depthTest: false, depthWrite: false, ...options,
});
export const ADD = { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor };

// Points that take everything from textures or their number
export function pointCloud(look, count, geometry = new THREE.BufferGeometry()) {
  geometry.setDrawRange(0, count);
  const points = new THREE.Points(geometry, look), scene = new THREE.Scene();
  points.frustumCulled = false;
  scene.add(points);
  return { points, scene, dispose() { geometry.dispose(); look.dispose(); } };
}

// Draws a material over a whole target
export function createScreen(renderer) {
  const geometry = new THREE.BufferGeometry(), scene = new THREE.Scene(), camera = new THREE.Camera(), mesh = new THREE.Mesh(geometry);
  geometry.setDrawRange(0, 3);
  mesh.frustumCulled = false;
  scene.add(mesh);
  const run = (look, target) => { mesh.material = look; renderer.setRenderTarget(target); renderer.render(scene, camera); };
  return { run, camera, dispose: () => geometry.dispose() };
}

export const target = (w, h, options) => new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false, ...options });

// ─── Light ──────────────────────────────────────────────────────────────────

const FADE = `in vec2 vUv; out vec4 o; uniform sampler2D uOld, uNew; uniform float uKeep;
void main() { o = vec4(texture(uOld, vUv).rgb * uKeep + texture(uNew, vUv).rgb * (1. - uKeep) * 1.7, 1.); }`;
const BLUR = `in vec2 vUv; out vec4 o; uniform sampler2D uOld, uNew; uniform vec2 uAlong; uniform float uBoth;
void main() {
  vec3 c = vec3(0.); float total = 0.;
  for (int i = -7; i <= 7; i++) { float w = exp(-float(i * i) / 18.); vec2 p = vUv + uAlong * float(i); c += (texture(uOld, p).rgb + texture(uNew, p).rgb * uBoth) * w; total += w; }
  o = vec4(c / total, 1.);
}`;

/**
 * back       GLSL for `vec3 back(vec2 uv)`: the picture the light is laid over
 * uniforms   for `back`
 */
export function createLight(renderer, screen, { back, uniforms }) {
  const now = target(1, 1), trails = [target(1, 1), target(1, 1)], near = [target(1, 1), target(1, 1)], wide = [target(1, 1), target(1, 1)];
  const targets = [now, ...trails, ...near, ...wide];
  const fade = material(null, FADE, { uOld: { value: null }, uNew: { value: now.texture }, uKeep: { value: 0 } });
  const blur = material(null, BLUR, { uOld: { value: null }, uNew: { value: null }, uAlong: { value: new THREE.Vector2() }, uBoth: { value: 0 } });
  const combine = material(null, `in vec2 vUv; out vec4 oColor; uniform sampler2D uLight, uTrails, uClose, uWide; uniform float uGlow;\n${back}
    void main() {
      vec3 c = texture(uLight, vUv).rgb + texture(uTrails, vUv).rgb * 1.5 + (texture(uClose, vUv).rgb * 1.1 + texture(uWide, vUv).rgb * 1.3) * uGlow;
      vec3 b = back(vUv); c = 1. - exp(-c * 1.25);
      oColor = vec4(b + c * (1. - b * .75), 1.);
    }`, { uLight: { value: now.texture }, uTrails: { value: null }, uClose: { value: near[0].texture }, uWide: { value: wide[0].texture }, uGlow: { value: 1 }, ...uniforms });
  const black = new THREE.Color(0), before = new THREE.Color();
  let sizedFor = '', fresh = true;

  function resize() {
    const { width, height } = renderer.domElement;
    if (sizedFor === `${width}x${height}`) return;
    sizedFor = `${width}x${height}`;
    fresh = true;
    const scale = Math.min(1, Math.sqrt(MAX_PIXELS / Math.max(width * height, 1))), size = (by) => [Math.max(1, Math.round(width * scale / by)), Math.max(1, Math.round(height * scale / by))];
    for (const t of [now, ...trails]) t.setSize(...size(1));
    for (const t of near) t.setSize(...size(4));
    for (const t of wide) t.setSize(...size(16));
  }
  const smooth = (output, input, extra, x, y) => {
    const u = blur.uniforms;
    u.uOld.value = input.texture; u.uNew.value = (extra ?? input).texture; u.uBoth.value = extra ? 1 : 0; u.uAlong.value.set(x, y);
    screen.run(blur, output);
  };

  return {
    get scale() { return now.height / Math.max(window.innerHeight, 1); },     // buffer pixels per page pixel
    resize,
    // draw() renders the particles; keep is how much of a trail is left after 1/60 s
    render(dt, { keep, glow = 1, draw }) {
      const alpha = renderer.getClearAlpha();
      renderer.getClearColor(before);
      renderer.setClearColor(black, 1);
      if (fresh) { for (const t of targets) { renderer.setRenderTarget(t); renderer.clear(); } fresh = false; }
      renderer.setRenderTarget(now);
      renderer.clear();
      draw();
      fade.uniforms.uOld.value = trails[0].texture;
      fade.uniforms.uKeep.value = Math.pow(keep, dt * 60);
      screen.run(fade, trails[1]);
      trails.reverse();
      smooth(near[1], now, trails[0], 1 / near[0].width, 0); smooth(near[0], near[1], null, 0, 1 / near[0].height);
      smooth(wide[1], near[0], null, 1 / wide[0].width, 0); smooth(wide[0], wide[1], null, 0, 1 / wide[0].height);
      combine.uniforms.uTrails.value = trails[0].texture;
      combine.uniforms.uGlow.value = glow;
      screen.run(combine, null);
      renderer.setClearColor(before, alpha);
    },
    dispose() { for (const x of [...targets, fade, blur, combine]) x.dispose(); },
  };
}

// ─── Ripples ────────────────────────────────────────────────────────────────

// Red is the height now, green the height one step ago
const WAVE = `in vec2 vUv; out vec4 o; uniform sampler2D uWater; uniform vec2 uCell, uFrom, uTo; uniform vec3 uDrop; uniform float uPush, uAspect;
void main() {
  vec2 c = texture(uWater, vUv).rg, k = vec2(uAspect, 1.);
  float around = texture(uWater, vUv + vec2(uCell.x, 0.)).r + texture(uWater, vUv - vec2(uCell.x, 0.)).r + texture(uWater, vUv + vec2(0., uCell.y)).r + texture(uWater, vUv - vec2(0., uCell.y)).r;
  float h = (2. * c.r - c.g + .4 * (around - 4. * c.r)) * .9935;
  vec2 p = (vUv - uFrom) * k, q = (uTo - uFrom) * k; float d = length(p - q * clamp(dot(p, q) / max(dot(q, q), 1e-8), 0., 1.));
  h -= uPush * exp(-d * d / .000121);
  d = length((vUv - uDrop.xy) * k); h -= uDrop.z * exp(-d * d / .0011);
  vec2 edge = min(vUv, 1. - vUv); h *= smoothstep(0., .02, min(edge.x, edge.y)) * .03 + .97;
  o = vec4(clamp(h, -2., 2.), c.r, 0., 1.);
}`;

// Slope of the water in xy, height in z
export const WATER = `uniform sampler2D uWater; uniform vec2 uCell;
vec3 water(vec2 uv) {
  return vec3(textureLod(uWater, uv + vec2(uCell.x, 0.), 0.).r - textureLod(uWater, uv - vec2(uCell.x, 0.), 0.).r,
    textureLod(uWater, uv + vec2(0., uCell.y), 0.).r - textureLod(uWater, uv - vec2(0., uCell.y), 0.).r, textureLod(uWater, uv, 0.).r);
}
`;

export function createRipples(renderer, screen) {
  const uniforms = { uWater: { value: null }, uCell: { value: new THREE.Vector2() } };
  const wave = material(null, WAVE, { ...uniforms, uFrom: { value: new THREE.Vector2() }, uTo: { value: new THREE.Vector2() }, uDrop: { value: new THREE.Vector3() }, uPush: { value: 0 }, uAspect: { value: 1 } });
  let water = [], owed = 0, sizedFor = 0;
  function resize() {
    const height = Math.max(2, Math.round(RIPPLE_WIDTH * window.innerHeight / Math.max(window.innerWidth, 1)));
    if (height === sizedFor) return;
    sizedFor = height;
    for (const t of water) t.dispose();
    water = [target(RIPPLE_WIDTH, height), target(RIPPLE_WIDTH, height)];
    for (const t of water) { renderer.setRenderTarget(t); renderer.clear(); }
    uniforms.uCell.value.set(1 / RIPPLE_WIDTH, 1 / height);
    uniforms.uWater.value = water[0].texture;
  }
  resize();
  return {
    uniforms,
    // The cursor went from one place to another, and may have clicked at the end
    update(dt, { from, to, aspect, amount, click }) {
      resize();
      const u = wave.uniforms, moved = Math.hypot((to.x - from.x) * aspect, to.y - from.y);
      owed = Math.min(owed + dt * RIPPLE_RATE, 12);
      const steps = Math.floor(owed);
      owed -= steps;
      u.uFrom.value.copy(from); u.uTo.value.copy(to); u.uAspect.value = aspect;
      for (let i = 0; i < steps; i++) {
        u.uPush.value = i ? 0 : Math.min(3.2 * dt, moved * 3.4) * amount;
        u.uDrop.value.set(click?.x ?? 9, click?.y ?? 9, i || !click ? 0 : 0.5 * amount);
        uniforms.uWater.value = water[0].texture;
        screen.run(wave, water[1]);
        water.reverse();
      }
      uniforms.uWater.value = water[0].texture;
    },
    dispose() { for (const t of water) t.dispose(); wave.dispose(); },
  };
}

// ─── Cursor ─────────────────────────────────────────────────────────────────

// Where the cursor is and was, from 0 to 1 across and up the page
export const DRAG_PIXELS = 5;   // moving further than this with the button down is a drag, not a click

export function createPointer(canvas) {
  const at = new THREE.Vector2(9, 9), now = new THREE.Vector2(9, 9), before = new THREE.Vector2(9, 9), speed = new THREE.Vector2(), moved = new THREE.Vector2();
  let seen = false, here = false, held = 0, down = false, click = null, still = 0, drags = false, dragged = false, startX = 0, startY = 0;
  const place = (e) => { at.set(e.clientX / window.innerWidth, 1 - e.clientY / window.innerHeight); here = true; still = 0; };
  const listeners = [
    [window, 'pointermove', (e) => { place(e); if (down && Math.hypot(e.clientX - startX, e.clientY - startY) > DRAG_PIXELS) dragged = true; }],
    [document.documentElement, 'pointerleave', () => { here = false; }],
    [canvas, 'pointerdown', (e) => { if (e.button > 0) return; place(e); down = true; dragged = false; startX = e.clientX; startY = e.clientY; if (!drags) click = at.clone(); }],
    [window, 'pointerup', () => { if (down && drags && !dragged) click = at.clone(); down = false; }],
    [window, 'pointercancel', () => { down = false; }],
  ];
  for (const [on, type, listen] of listeners) on.addEventListener(type, listen, { passive: true });
  return {
    now, before, speed,
    get here() { return here && seen; },
    get still() { return still; },
    // Clicks are left out where they already do something else. Where dragging moves
    // the camera, a click counts once it is let go without having moved.
    update(dt, { clicks = true, drags: camera = false } = {}) {
      drags = camera;
      before.copy(now);
      if (here) { now.copy(at); if (!seen) { before.copy(at); seen = true; } }
      still += dt;
      if (dt > 0) speed.lerp(moved.subVectors(now, before).divideScalar(dt), 1 - Math.exp(-dt * 18));
      held = down && clicks && !(drags && dragged) ? held + dt : 0;
      const clicked = clicks ? click : null;
      click = null;
      return { click: clicked, held };
    },
    dispose() { for (const [on, type, listen] of listeners) on.removeEventListener(type, listen); },
  };
}
