// particle-transition.js — From one scene to the next, as particles
//
// The picture crumbles from the middle outwards. Each piece keeps its colour, drifts for
// as long as the next scene takes to load, then lands as a piece of the new picture.

import * as THREE from '../lib/three/three.module.min.js';
import { ADD, createLight, createScreen, material, pointCloud } from './particle-light.js';

const PARTICLES = 130000, LEAVE_SECONDS = 1, LAND_SECONDS = 1.25;

const COMMON = /* glsl */`
uniform sampler2D uOld, uNew; uniform vec2 uGrid; uniform float uAspect, uTime, uLeave, uLand;
float hash(vec2 p) { vec3 q = fract(p.xyx * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
// When a piece sets off, from 0 to 0.6; it is on its way for another 0.4
float setsOff(vec2 cell) { vec2 d = (cell / uGrid - .5) * vec2(uAspect, 1.); return .46 * length(d) / length(vec2(uAspect, 1.) * .5) + .14 * hash(cell + 7.); }
`;

const PIECE_VERT = COMMON + /* glsl */`
uniform float uSize; out vec3 vColor;
vec2 swirl(vec2 p, float t) {
  return vec2(sin(p.y * 5.1 + t) + .6 * sin(p.y * 11.3 - p.x * 4. - t * 1.4), cos(p.x * 4.7 - t * .9) + .6 * cos(p.x * 10.1 + p.y * 5. + t * 1.2));
}
void main() {
  vec2 cell = vec2(gl_VertexID % int(uGrid.x), gl_VertexID / int(uGrid.x)), home = (cell + .5) / uGrid; float a = hash(cell), b = hash(cell + 31.), start = setsOff(cell);
  float gone = smoothstep(start, start + .4, uLeave), back = smoothstep(start, start + .4, uLand), loose = gone * (1. - back);
  float shown = smoothstep(start, start + .03, uLeave) * (1. - smoothstep(start + .33, start + .4, uLand));
  if (shown <= 0.) { gl_Position = vec4(9.); gl_PointSize = 0.; vColor = vec3(0.); return; }
  vec2 k = vec2(uAspect, 1.), p = (home - .5) * k;
  p += (swirl(p, uTime * .8) * (.05 + .07 * a) + swirl(p * 2.3 + 4., uTime * 1.1) * .03 + (vec2(b, hash(cell + 57.)) - .5) * .09) * loose;
  float turn = loose * (.5 - .35 * length(p)), c = cos(turn), s = sin(turn); p = mat2(c, s, -s, c) * p;
  float close = 1. / (1. - loose * (a * a * .62 - .12));                       // some fly towards you
  gl_Position = vec4(p * close / k * 2., 0., 1.);
  gl_PointSize = max(1., uSize * mix(1., .6 + .7 * b * b, loose) * close);
  vec3 color = mix(textureLod(uOld, home, 0.).rgb, textureLod(uNew, home, 0.).rgb, back);
  // On the way most pieces go dark, so the rest stand out one by one
  float lead = hash(cell + 83.), bright = lead > .8 ? 1.5 : lead > .55 ? .3 : .025;
  vColor = color * shown * mix(.32, bright, smoothstep(0., .5, loose)) * (1. + .4 * loose * sin(uTime * 4. + a * 60.));
}`;
const PIECE_FRAG = 'in vec3 vColor; out vec4 o; void main() { float d = length(gl_PointCoord - .5) * 2.; o = vec4(vColor * smoothstep(1., .35, d), 1.); }';

const BACK = COMMON + /* glsl */`
vec3 back(vec2 uv) {
  float start = setsOff(floor(uv * uGrid));
  return vec3(.006, .007, .018) + textureLod(uOld, uv, 0.).rgb * (1. - smoothstep(start, start + .03, uLeave)) + textureLod(uNew, uv, 0.).rgb * smoothstep(start + .33, start + .4, uLand);
}`;

export function createTransition(renderer) {
  const screen = createScreen(renderer), number = (value = 0) => ({ value });
  const shared = { uOld: number(null), uNew: number(null), uGrid: { value: new THREE.Vector2(1, 1) }, uAspect: number(1), uTime: number(), uLeave: number(), uLand: number(), uSize: number(1) };
  const pieces = pointCloud(material(PIECE_VERT, PIECE_FRAG, shared, ADD), 0), light = createLight(renderer, screen, { back: BACK, uniforms: shared });
  let stage = 'leaving', done = null;

  // Keeps what is on the canvas now
  function keep(uniform) {
    const { width, height } = renderer.domElement;
    if (uniform.value?.image.width !== width || uniform.value?.image.height !== height) {
      uniform.value?.dispose();
      uniform.value = new THREE.FramebufferTexture(width, height);
      uniform.value.minFilter = uniform.value.magFilter = THREE.LinearFilter;
    }
    renderer.setRenderTarget(null);
    renderer.copyFramebufferToTexture(uniform.value);
  }
  const finish = () => { done?.(); done = null; };

  return {
    // Nothing of a scene can be seen, so none needs drawing
    get covered() { return stage === 'drifting'; },
    leave() { return new Promise(resolve => { done = resolve; }); },
    land() { stage = 'landing'; return new Promise(resolve => { done = resolve; }); },
    // Goes over a scene that has just been drawn
    draw(dt) {
      const step = Math.min(dt, 0.05), { autoClear } = renderer, w = window.innerWidth, h = window.innerHeight;
      renderer.autoClear = false;
      if (stage === 'leaving') keep(shared.uOld);
      if (stage === 'landing') keep(shared.uNew);
      shared.uTime.value += step;
      if (stage === 'leaving') shared.uLeave.value = Math.min(1, shared.uLeave.value + step / LEAVE_SECONDS);
      if (stage === 'landing') shared.uLand.value = Math.min(1, shared.uLand.value + step / LAND_SECONDS);

      light.resize();
      const gap = Math.max(2, Math.sqrt(w * h / PARTICLES)), across = Math.ceil(w / gap), down = Math.ceil(h / gap);
      shared.uGrid.value.set(across, down);
      shared.uAspect.value = w / h;
      shared.uSize.value = gap * light.scale * 1.25;
      pieces.points.geometry.setDrawRange(0, across * down);
      // The glow comes and goes with the particles, so neither end shows a jump
      const loose = Math.min(1, shared.uLeave.value * 4) * Math.min(1, (1 - shared.uLand.value) * 4);
      light.render(step, { keep: 0.8, glow: 0.55 * loose, draw() { renderer.render(pieces.scene, screen.camera); } });
      renderer.autoClear = autoClear;

      if (stage === 'leaving' && shared.uLeave.value === 1) { stage = 'drifting'; finish(); }
      else if (stage === 'landing' && shared.uLand.value === 1) finish();
    },
    dispose() {
      finish();
      for (const x of [screen, pieces, light, shared.uOld.value, shared.uNew.value]) x?.dispose();
    },
  };
}
