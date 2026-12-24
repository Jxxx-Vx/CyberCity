// particles.js — One shape made of particles (open with /scene particle_koi and so on)
//
// 22,000 particles move from shape to shape, step aside for the cursor and ride on the
// ripples it makes, all in the vertex shader. The shapes are in particle-shapes.js.
//
// A shape is about three units tall; the shared camera and weather use 40 per unit.

import * as THREE from '../lib/three/three.module.min.js';
import { getCurrentWeather } from './weather.js';
import { ADD, WATER, calmMotion, createLight, createPointer, createRipples, createScreen, material, pointCloud } from './particle-light.js';
import { getShape } from './particle-shapes.js';

const COUNT = 22000, UNIT = 40, MORPH_SECONDS = 1.7;
const PUSHES = 12;                         // places the cursor was, which still push
const MIDDLE = new THREE.Vector3(0, 160, 0);

export const VIEW = {
  position: new THREE.Vector3(0, 0, 6).multiplyScalar(UNIT).add(MIDDLE),
  target: MIDDLE.clone(),
  fov: 36,
  lookUp: true,
  subject: { width: 1.3, height: 0.94 },
};

// Where each shape sits around the clock and search bar, its size, and whether it turns
// all the way around or only sways
const PLACES = {
  lantern: { at: [0, 0.02, 1.16] },
  earth: { at: [0, 0, 1.16] },
  city: { at: [0, -0.16, 1.3] },
  wave: { at: [0, -0.95, 1.1], sways: true },
  koi: { at: [-0.1, -1.18, 0.86], sways: true },
  torii: { at: [0, -0.1, 1.3], sways: true },
};

// ─── Shaders ────────────────────────────────────────────────────────────────

const COMMON = WATER + /* glsl */`
uniform float uAspect, uTime, uPulse; uniform vec3 uPush[${PUSHES}]; uniform vec4 uQuiet[8];
// Away from the path the cursor has just taken, with a little swirl
vec2 push(vec2 uv, float unit, float tight, out float near) {
  vec2 total = vec2(0.); near = 0.;
  for (int i = 0; i < ${PUSHES}; i++) {
    vec3 a = uPush[i], b = uPush[min(i + 1, ${PUSHES - 1})]; vec2 k = vec2(uAspect, 1.) * unit, d = (uv - a.xy) * k, path = (b.xy - a.xy) * k;
    float along = b.z > .01 ? clamp(dot(d, path) / max(dot(path, path), 1e-6), 0., 1.) : 0.; d -= path * along;
    float f = exp(-dot(d, d) * tight) * mix(a.z, b.z, along); vec2 n = normalize(d + 1e-4);
    total += (n + vec2(-n.y, n.x) * .35) * f; near += f;
  }
  total *= (1. - exp(-near * 1.6)) / max(near, .001); near = 1. - exp(-near * 1.6);
  return total;
}
// Dim behind the clock, search bar and panels
float quiet(vec2 uv) {
  float light = 1.;
  for (int i = 0; i < 8; i++) { vec2 d = max(uQuiet[i].xy - uv, uv - uQuiet[i].zw) * vec2(uAspect, 1.); light = min(light, mix(.12, 1., smoothstep(-.03, .15, length(max(d, 0.)) + min(max(d.x, d.y), 0.)))); }
  return light;
}
`;

const SHAPE_VERT = COMMON + /* glsl */`
in vec3 position, aTo, aColor, aToColor; in float aRandom;
uniform mat4 viewMatrix, projectionMatrix; uniform vec3 uMiddle; uniform vec4 uPlace; uniform vec2 uTurn; uniform float uMorph, uWave, uSwim, uSize; out vec3 vColor;
void main() {
  float k = smoothstep(0., 1., clamp(uMorph * 1.6 - aRandom * .6, 0., 1.)), loose = sin(k * 3.14159); vec3 p = mix(position, aTo, k);
  p += loose * .6 * vec3(sin(aRandom * 91. + p.y * 3.), cos(aRandom * 57. + p.x * 3.), sin(aRandom * 23. + p.z * 3.));
  p.y += uWave * (.26 * sin(p.x * 2.1 + uTime * 1.3) + .18 * sin(p.z * 3. - uTime * 1.1));
  p.z += uSwim * (.02 + .24 * smoothstep(1.1, -2., p.x)) * sin(p.x * 2.1 + uTime * 2.4); p.y += uSwim * .05 * sin(uTime * 1.1);
  float c = cos(uTurn.x), s = sin(uTurn.x); p = vec3(c * p.x + s * p.z, p.y, c * p.z - s * p.x);
  c = cos(uTurn.y); s = sin(uTurn.y); p = vec3(p.x, c * p.y - s * p.z, s * p.y + c * p.z);
  float front = smoothstep(-1.3, 1.2, p.z), near;
  vec4 v = viewMatrix * vec4((p * uPlace.w + uPlace.xyz) * ${UNIT}. + uMiddle, 1.), at = projectionMatrix * v;
  if (at.w < 1.) { gl_Position = vec4(9.); gl_PointSize = 0.; vColor = vec3(0.); return; }
  float unit = 2. * at.w / (projectionMatrix[1][1] * ${UNIT}.);              // height of the picture here, in units
  vec2 uv = at.xy / at.w * .5 + .5; vec3 w = water(uv);
  v.xy += (push(uv, unit, 45., near) * mix(.083, .167, front) - w.xy * 1.5) * ${UNIT}.; v.z += w.z * .9 * ${UNIT}.;
  at = projectionMatrix * v; gl_Position = vec4(at.xy / at.w, 0., 1.);
  gl_PointSize = uSize * projectionMatrix[1][1] * (.6 + aRandom * .75) / at.w * (1. + abs(w.z));
  float lit = clamp(abs(w.z) * 1.6 + near * .3, 0., 1.);
  vColor = mix(mix(aColor, aToColor, k), vec3(.75, .95, 1.), lit * .5) * mix(.13, .62, front) * (1. + lit * 1.3) * (1. + uPulse * .6) * quiet(at.xy / at.w * .5 + .5);
}`;
const DUST_VERT = COMMON + /* glsl */`
uniform float uSize; out vec3 vColor;
float hash(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
void main() {
  float id = float(gl_VertexID), a = hash(id * 1.31 + 2.), b = hash(id * 2.77 + 5.), c = hash(id * .93 + 8.), near;
  vec2 p = vec2(a, fract(b + uTime * (.006 + .02 * c))) + vec2(sin(uTime * (.25 + c) + a * 40.), cos(uTime * (.2 + a) + b * 40.)) * .012; vec3 w = water(p);
  p += push(p, 2., 306., near) * .03 / vec2(uAspect, 1.) - w.xy * .4;
  gl_Position = vec4(p * 2. - 1., 0., 1.); gl_PointSize = uSize * (3. + c * c * 7.);
  vColor = mix(b > .5 ? vec3(0., .94, 1.) : vec3(1., .15, .65), vec3(1.), near * .4) * (.3 + .2 * sin(uTime * (1. + c * 4.) + a * 50.) + near * .3) * .5;
}`;
const DOT_FRAG = 'in vec3 vColor; out vec4 o; void main() { float d = length(gl_PointCoord - .5) * 2.; o = vec4(vColor * smoothstep(1., .3, d), 1.); }';

// A dark room with a neon floor, which the ripples bend
const BACK = COMMON + /* glsl */`
vec3 back(vec2 uv) {
  vec3 w = water(uv); vec2 p = uv - w.xy * .065; float up = p.y - .27;
  vec3 c = mix(vec3(.035, .012, .075), vec3(.008, .01, .035), smoothstep(0., .75, p.y)) + vec3(.16, .02, .2) * exp(-abs(up) * 13.) * (1. + uPulse * .5);
  float z = .12 / max(-up, .001); vec2 floorAt = vec2((p.x - .5) * uAspect * z * 2.2, z * 1.3 + uTime * .12), line = abs(fract(floorAt) - .5) / max(fwidth(floorAt), 1e-5);
  if (up < 0.) c += vec3(0., .34, .4) * (1. - min(min(line.x, line.y), 1.)) * smoothstep(0., -.09, up) * .5;
  float shine = smoothstep(.015, .2, dot(w.xy, vec2(-.55, .85))) + .45 * smoothstep(.03, .25, dot(w.xy, vec2(.7, -.5)));
  return c + vec3(.35, .96, 1.) * shine * .25;
}`;

// ─── Scene ──────────────────────────────────────────────────────────────────

export async function createParticles(renderer, name) {
  let shape = name, from = name;
  const start = await getShape(name, COUNT), calm = calmMotion();
  const screen = createScreen(renderer), ripples = createRipples(renderer, screen), pointer = createPointer(renderer.domElement);

  const geometry = new THREE.BufferGeometry(), attribute = (data, size) => new THREE.BufferAttribute(data, size);
  geometry.setAttribute('position', attribute(start.positions.slice(), 3)); geometry.setAttribute('aTo', attribute(start.positions.slice(), 3));
  geometry.setAttribute('aColor', attribute(start.colors.slice(), 3)); geometry.setAttribute('aToColor', attribute(start.colors.slice(), 3));
  geometry.setAttribute('aRandom', attribute(Float32Array.from({ length: COUNT }, Math.random), 1));

  const pushes = Array.from({ length: PUSHES }, () => new THREE.Vector3(9, 9, 0)), quiet = Array.from({ length: 8 }, () => new THREE.Vector4(9, 9, 9, 9));
  const shared = { ...ripples.uniforms, uAspect: { value: 1 }, uTime: { value: 0 }, uPulse: { value: 0 }, uPush: { value: pushes }, uQuiet: { value: quiet }, uSize: { value: 1 } };
  const own = { ...shared, uSize: { value: 1 }, uMiddle: { value: MIDDLE }, uPlace: { value: new THREE.Vector4() }, uTurn: { value: new THREE.Vector2() }, uMorph: { value: 1 }, uWave: { value: name === 'wave' ? 1 : 0 }, uSwim: { value: name === 'koi' ? 1 : 0 } };
  const cloud = pointCloud(material(SHAPE_VERT, DOT_FRAG, own, ADD), COUNT, geometry), dust = pointCloud(material(DUST_VERT, DOT_FRAG, shared, ADD), 500);
  const light = createLight(renderer, screen, { back: BACK, uniforms: shared });

  // Changes to another shape. Resolves once every particle has arrived.
  let arrived = null;
  async function become(next) {
    const { positions, colors } = await getShape(next, COUNT), old = await getShape(shape, COUNT), { position, aTo, aColor, aToColor } = geometry.attributes;
    position.array.set(old.positions); aTo.array.set(positions); aColor.array.set(old.colors); aToColor.array.set(colors);
    for (const a of [position, aTo, aColor, aToColor]) a.needsUpdate = true;
    from = shape; shape = next;
    own.uMorph.value = calm ? 1 : 0;
    if (!calm) await new Promise(done => { arrived = done; });
  }
  const finish = () => { arrived?.(); arrived = null; };

  // Where the clock and panels are, looked up now and then because they can move
  let measured = -9;
  function measure(time) {
    if (time - measured < 0.4) return;
    measured = time;
    const parts = document.querySelectorAll('#hud-center > .hud-panel, #hud-right-col > .hud-panel');
    let i = 0;
    for (const part of parts) {
      const r = part.getBoundingClientRect();
      if (i < quiet.length && r.width && r.height) quiet[i++].set(r.left / window.innerWidth, 1 - r.bottom / window.innerHeight, r.right / window.innerWidth, 1 - r.top / window.innerHeight);
    }
    while (i < quiet.length) quiet[i++].set(9, 9, 9, 9);
  }

  let clock = 0, step = 0, glow = 1, yaw = null, lastPush = 0, clicked = null, lookX = 0, lookY = 0;

  function update(dt, { materials, bloomPass }) {
    step = Math.min(dt, 0.05);
    clock += step;
    const ease = (rate) => 1 - Math.exp(-step * rate), { precipitation, timeOfDay } = getCurrentWeather();
    if (!calm) shared.uTime.value += step;
    // The visualizer and the brightness settings come through the city's materials
    shared.uPulse.value = THREE.MathUtils.clamp((materials.building_01?.emissiveIntensity ?? 0.4) / (timeOfDay === 'day' ? 0.6 : 0.4) - 1, 0, 1.5);
    glow = THREE.MathUtils.clamp(Math.sqrt(Math.max(bloomPass.strength, 0) / (timeOfDay === 'day' ? 3 : 7)), 0, 1.6);
    measure(clock);

    own.uMorph.value = Math.min(1, own.uMorph.value + step / MORPH_SECONDS);
    if (own.uMorph.value === 1) finish();
    own.uWave.value += ((shape === 'wave' ? 1 : 0) - own.uWave.value) * ease(3);
    own.uSwim.value += ((shape === 'koi' && !calm ? 1 : 0) - own.uSwim.value) * ease(3);
    const k = THREE.MathUtils.smoothstep(own.uMorph.value, 0, 1), a = PLACES[from].at, b = PLACES[shape].at;
    own.uPlace.value.set(...a.slice(0, 2).map((v, i) => v + (b[i] - v) * k), 0, a[2] + (b[2] - a[2]) * k);

    const { click } = pointer.update(step, { clicks: precipitation !== 'heavy-rain', drags: panning }), { now } = pointer, here = pointer.here;
    clicked = here ? click : null;
    lookX += ((here && !calm ? now.x * 2 - 1 : 0) - lookX) * ease(3);
    lookY += ((here && !calm ? 1 - now.y * 2 : 0) - lookY) * ease(3);
    const time = shared.uTime.value, goal = (PLACES[shape].sways ? Math.sin(time * 0.35) * 0.55 : time * 0.22) + lookX * 0.3, turn = Math.PI * 2;
    yaw ??= goal;
    yaw += (((goal - yaw) % turn + turn * 1.5) % turn - Math.PI) * ease(3.5);     // the short way around
    own.uTurn.value.set(yaw, 0.2 + lookY * 0.16 + own.uWave.value * 0.25);

    pushes[0].set(now.x, now.y, pushes[0].z + ((here ? 1 : 0) - pushes[0].z) * ease(8));
    for (let i = 1; i < PUSHES; i++) pushes[i].z *= Math.exp(-step * 4.2);
    if (clock - lastPush > 0.045) { const last = pushes.pop().copy(pushes[0]); last.z *= 0.6; pushes.splice(1, 0, last); lastPush = clock; }
  }

  let panning = false;
  function draw(scene, camera, roaming) {
    panning = roaming;
    const { autoClear } = renderer, { background } = scene;
    renderer.autoClear = false;
    camera.updateMatrixWorld();
    shared.uAspect.value = window.innerWidth / window.innerHeight;
    if (step > 0) ripples.update(step, { from: pointer.before, to: pointer.now, aspect: shared.uAspect.value, amount: pointer.here && !calm ? 1 : 0, click: clicked });
    light.resize();
    shared.uSize.value = light.scale;
    own.uSize.value = light.scale * window.innerHeight * 0.0057 * UNIT;
    light.render(step, { keep: 0.9, glow, draw() { renderer.render(dust.scene, camera); renderer.render(cloud.scene, camera); } });
    step = 0; clicked = null;
    // Rain and snow, from the shared scene
    scene.background = null;
    renderer.clearDepth();
    renderer.render(scene, camera);
    scene.background = background;
    renderer.autoClear = autoClear;
  }

  return {
    buildings: [], update, draw, become,
    stats: () => ({ shape, particles: COUNT }),
    highlight() {},
    dispose() {
      finish();
      pointer.dispose();
      for (const x of [screen, ripples, light, cloud, dust]) x.dispose();
    },
  };
}
