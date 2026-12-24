// particle-view.js — Particles around the cursor, in any scene (/particle)
//
// Works on the finished picture, so every scene keeps running underneath:
//   1. look    find the edges and lights near each particle, in the picture and its depth
//   2. move    lift the particles the cursor touches off their surface, and pull them back
//   3. light   those, small rings around the cursor, and the sparks it leaves behind
//   4. back    the picture, bent a little by ripples and dark where it has come apart
// Depth tells what the cursor is on, so a building comes apart but not the street behind it.

import * as THREE from '../lib/three/three.module.min.js';
import { ADD, WATER, calmMotion, createLight, createPointer, createRipples, createScreen, material, pointCloud, target } from './particle-light.js';

const SPACING = 2.9, MAX_PARTICLES = 230000;       // page pixels between particles
const TRAIL = 14, TRAIL_SECONDS = 1.7;             // how long the picture stays apart
const SPARKS = 160, RINGS = 2400;                  // sparks in a square texture; the first ones make the rings

// a, b, c: colours. lift: pixels per second squared, down is positive. shape: 0 spark,
// 1 firefly, 2 petal, 3 star. keep: length of the light trails.
const LOOKS = {
  city: { a: [0, 0.94, 1], b: [1, 0, 0.67], c: [0.45, 0.25, 1], lift: -14, flow: 85, shape: 0, keep: 0.93, wet: [0, 0, 0.5] },
  forest: { a: [1, 0.78, 0.25], b: [0.45, 1, 0.35], c: [0.1, 0.75, 0.55], lift: -22, flow: 60, shape: 1, keep: 0.9, wet: [0.42, 0.5, 0.3] },
  tokyo: { a: [1, 0.42, 0.68], b: [1, 0.5, 0.16], c: [1, 0.8, 0.88], lift: 38, flow: 95, shape: 2, keep: 0.9, wet: [0.27, 0.36, 0.3] },
  earth: { a: [0.45, 0.75, 1], b: [0.25, 1, 0.72], c: [0.72, 0.45, 1], lift: 0, flow: 42, shape: 3, keep: 0.94, wet: [0, 0, 0.55] },
  particles: { a: [0, 0.94, 1], b: [1, 0.15, 0.65], c: [0.5, 0.35, 1], lift: -8, flow: 70, shape: 0, keep: 0.9, wet: [0, 0, 0] },
};

// ─── Shaders ────────────────────────────────────────────────────────────────

const COMMON = /* glsl */`
uniform sampler2D uPicture, uDepth, uTouched; uniform vec4 uTrail[${TRAIL}];
uniform float uAspect, uNear, uFar, uTime, uStep, uShown;
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float hash1(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
// Distance on a log scale, so it compares the same way near and far, and in any units
float depthAt(vec2 uv) { float d = textureLod(uDepth, uv, 0.).r * 2. - 1.; return log(2. * uNear * uFar / (uFar + uNear - d * (uFar - uNear))); }
// 1 where the picture has come apart, 0 where it is whole
float apart(vec2 uv, float depth) {
  float m = 0.;
  for (int i = 0; i < ${TRAIL}; i++) {
    if (uTrail[i].z < .003) continue;
    vec3 d = vec3((uv - uTrail[i].xy) * vec2(uAspect, 1.) / .16, (depth - texelFetch(uTouched, ivec2(i, 0), 0).r) * 2.6);
    m = max(m, uTrail[i].z * smoothstep(1., .3, length(d)));
  }
  return m * uShown;
}
`;

// What each point of the trail is on: the nearest of a few places around it. The first
// is the cursor itself and changes smoothly; the others keep what they had.
const TOUCH = COMMON + /* glsl */`
uniform sampler2D uOldTouched; uniform int uNewest; out vec4 o;
void main() {
  int i = int(gl_FragCoord.x); float old = texelFetch(uOldTouched, ivec2(i == uNewest ? 0 : i, 0), 0).r;
  if (i > 0) { o = vec4(old, 0., 0., 1.); return; }
  vec2 at = uTrail[0].xy; float d = depthAt(at);
  for (int k = 0; k < 4; k++) { float a = float(k) * 1.5708 + .4; d = min(d, depthAt(at + vec2(cos(a), sin(a)) * .009 / vec2(uAspect, 1.))); }
  o = vec4(old == 0. ? d : mix(old, d, 1. - exp(-uStep * 14.)), 0., 0., 1.);
}`;

// Each particle settles on the best place near it: edges in the depth, edges and lights
// in the picture. Alpha is how good that place is.
const LOOK = COMMON + /* glsl */`
uniform sampler2D uHome; uniform vec2 uGrid, uPixel; uniform float uFrame; out vec4 o;
float light(vec2 uv) { return dot(textureLod(uPicture, uv, 0.).rgb, vec3(.3, .5, .2)); }
float worth(vec2 uv) {
  vec2 e = uPixel * 1.3; float d = depthAt(uv);
  float crease = max(abs(2. * d - depthAt(uv + vec2(e.x, 0.)) - depthAt(uv - vec2(e.x, 0.))), abs(2. * d - depthAt(uv + vec2(0., e.y)) - depthAt(uv - vec2(0., e.y))));
  float edge = abs(light(uv + vec2(e.x, 0.)) - light(uv - vec2(e.x, 0.))) + abs(light(uv + vec2(0., e.y)) - light(uv - vec2(0., e.y)));
  return smoothstep(.0015, .012, crease) * .5 + edge * 1.8 + light(uv) * .7;
}
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy); vec2 cell = vec2(at), middle = (cell + .5) / uGrid;
  vec4 old = texelFetch(uHome, at, 0); vec2 best = old.xy; float most = -1.;
  if (old.w > 0.) most = worth(old.xy) * 1.25 + .03;
  for (int i = 0; i < 4; i++) {
    vec2 r = vec2(hash(cell + float(i) * 17.3 + uFrame), hash(cell.yx + float(i) * 31.7 + uFrame)) - .5;
    vec2 p = middle + r * 2.6 / uGrid; float w = worth(p);
    if (w > most) { most = w; best = p; }
  }
  o = vec4(best, depthAt(best), max(most, .001));
}`;

const MOVE = COMMON + WATER + /* glsl */`
uniform sampler2D uHome, uOldHome, uOffset, uSpeed; uniform vec2 uCursor, uCursorSpeed; uniform float uTouch, uCalm;
layout(location = 0) out vec4 oOffset; layout(location = 1) out vec4 oSpeed;
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy); vec4 home = texelFetch(uHome, at, 0), old = texelFetch(uOldHome, at, 0); vec2 k = vec2(uAspect, 1.);
  vec3 off = texelFetch(uOffset, at, 0).xyz, v = texelFetch(uSpeed, at, 0).xyz; float r = hash(vec2(at) + 13.1);
  if (old.w > 0.) off.xy += (old.xy - home.xy) * k;      // stay put when home moves
  vec2 p = home.xy * k + off.xy, d = p - uCursor * k; float l = length(d); vec2 n = d / max(l, .001);
  float gap = (home.z - texelFetch(uTouched, ivec2(0), 0).r) * 3., near = exp(-l * l * 110.) * mix(.08, 1., exp(-gap * gap)) * uTouch;
  vec2 along = uCursorSpeed * k; float speed = min(length(along) / .62, 1.6);
  // Lifted off, carried along, and turning around the cursor
  vec3 force = near * vec3(n * (.13 + .3 * speed) + vec2(-n.y, n.x) * (.2 + .22 * speed) * (.5 + r) + along * (.32 + .32 * r), .5 + speed);
  force.xy -= water(home.xy).xy * 1.2;
  float loose = min(length(off.xy) / .033, 1.);
  force.xy += loose * .06 * vec2(sin(p.y * 29. + uTime * 1.3 + r * 3.), cos(p.x * 25. + uTime * 1.1));
  force = force * uCalm - off * mix(6., 15., r) - v * (2.9 + 1.6 * r);
  v += force * uStep; off += v * uStep;
  oOffset = vec4(clamp(off, -1., 1.), 1.); oSpeed = vec4(clamp(v, -6., 6.), 1.);
}`;

const DOT_VERT = COMMON + /* glsl */`
uniform sampler2D uHome, uOffset; uniform vec2 uGrid; uniform vec3 uA, uB; uniform float uSize; out vec3 vColor;
void main() {
  int across = int(uGrid.x); ivec2 at = ivec2(gl_VertexID % across, gl_VertexID / across);
  vec4 home = texelFetch(uHome, at, 0); vec3 off = texelFetch(uOffset, at, 0).xyz; float r = hash(vec2(at) + 13.1), r2 = hash(vec2(at) + 5.7);
  float m = apart(home.xy, home.z), shown = smoothstep(r * .75, r * .75 + .25, m) * smoothstep(r2 * .55, r2 * .55 + .12, home.w + .03);
  if (shown < .004) { gl_Position = vec4(9.); gl_PointSize = 0.; vColor = vec3(0.); return; }
  vec3 c = textureLod(uPicture, home.xy, 0.).rgb; float top = max(c.r, max(c.g, c.b)), loose = min(length(off.xy) / .04, 1.);
  vec3 pure = mix(c, c / max(top, .06), .55);                     // the picture's colours, a little purer
  c = mix(pure, mix(uA, uB, step(.8, r2)), .3 * (1. - top) + .15 * loose);
  gl_Position = vec4((home.xy + off.xy / vec2(uAspect, 1.)) * 2. - 1., 0., 1.);
  gl_PointSize = max(uSize * (1.5 + 1.7 * fract(r * 7.3)) * (.8 + .5 * min(home.w, 1.)) * (1. + clamp(off.z, 0., .5)), 1.3);
  vColor = c * (.2 + min(home.w, 1.) * .75) * (.86 + .14 * sin(uTime * (1. + r * 3.) + r * 90.)) * shown;
}`;
const DOT_FRAG = 'in vec3 vColor; out vec4 o; void main() { float d = length(gl_PointCoord - .5) * 2.; o = vec4(vColor * smoothstep(1., .25, d), 1.); }';

// Rings and sparks, in page pixels from the top left. Life is in alpha.
const SPARK_MOVE = COMMON + /* glsl */`
uniform sampler2D uPlace, uSpeed; uniform vec2 uAt, uFrom, uGoing; uniform vec3 uBurst; uniform ivec3 uBorn; uniform float uLift, uFlow, uHold, uCalm;
layout(location = 0) out vec4 oPlace; layout(location = 1) out vec4 oSpeed;
float h3(vec3 p) { p = fract(p * .3183 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
  return mix(mix(mix(h3(i), h3(i + vec3(1, 0, 0)), f.x), mix(h3(i + vec3(0, 1, 0)), h3(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(h3(i + vec3(0, 0, 1)), h3(i + vec3(1, 0, 1)), f.x), mix(h3(i + vec3(0, 1, 1)), h3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float swirl(vec2 p) { return noise(vec3(p * .006, uTime * .22)) + .45 * noise(vec3(p * .016 + 9., uTime * .4)); }
vec2 current(vec2 p) { float c = swirl(p); return vec2(swirl(p + vec2(0., 2.)) - c, c - swirl(p + vec2(2., 0.))) * 47.5; }   // flows without piling up
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy); int n = at.x + at.y * ${SPARKS}; float id = float(n), a = hash1(id * .731 + 1.), b = hash1(id * 1.17 + 7.), c = hash1(id * .391 + 3.);
  vec4 place = texelFetch(uPlace, at, 0), speed = texelFetch(uSpeed, at, 0); vec3 p = place.xyz, v = speed.xyz; float life = place.w, whole = speed.w;
  vec2 flow = current(p.xy) * uFlow;
  if (n < ${RINGS}) {
    // Three tilted rings, which stretch into a comet when the cursor moves
    float ring = floor(b * 3.), t = uTime * uCalm, angle = a * 6.2832 + t * (1.1 + ring * .35) * (1. + uHold * 5.) * (ring == 1. ? -1. : 1.);
    float radius = (58. + ring * 26. + (c + hash1(id * .77) - 1.) * 15. + 7. * sin(t * 1.7 + angle * 3.)) * .25 * mix(1., .3, uHold);
    vec3 q = vec3(cos(angle) * radius, sin(angle) * radius, 0.); float tilt = 1.15 + ring * .25 + .2 * sin(t * .4), turn = ring * 2.1 + t * .25;
    q = vec3(q.x, q.y * cos(tilt), q.y * sin(tilt)); q.xy = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * q.xy;
    float k = mix(28., 170., c * c) * (1. + uHold);
    if (life <= 0. || distance(p.xy, uAt) > 1500.) { p = vec3(uAt, 0.) + q; v = vec3(0.); }
    v += ((vec3(uAt, 0.) + q - p) * k - v * 1.25 * sqrt(k)) * uStep; v.xy += flow * .4 * uStep;
    life = whole = 1.;
  } else {
    int i = n - ${RINGS} - uBorn.x; if (i < 0) i += uBorn.z;
    if (i < uBorn.y) {
      float angle = a * 6.2832 + uTime * 37., m = hash1(id + fract(uTime) * 91.);
      if (float(i) < uBurst.z) { float s = pow(m, .6) * 420.; p = vec3(uBurst.xy, (m - .5) * 80.); v = vec3(cos(angle) * s, sin(angle) * s, (b - .5) * 200.); life = .8 + c * 1.3; }
      else { p = vec3(mix(uFrom, uAt, fract(float(i) / float(max(uBorn.y, 1)) + a)) + vec2(cos(angle), sin(angle)) * m * 4., (b - .5) * 60.);
        v = vec3(uGoing * (.05 + .28 * c) + vec2(cos(angle), sin(angle)) * (10. + 60. * m * m), (a - .5) * 40.); life = .6 + b * b * 2.4; }
      whole = life;
    } else if (life > 0.) {
      v.xy += (flow * (.6 + a) - v.xy) * (1. - exp(-uStep * (1.1 + b))); v.y += uLift * uStep * 2.;
      vec2 to = uAt - p.xy; float d = length(to) + 1.; to /= d;
      v.xy += (to * 1500. + vec2(-to.y, to.x) * 1300.) * uHold * exp(-d / 200.) * uStep;
      life -= uStep;
    }
  }
  p += v * uStep; oPlace = vec4(p, life); oSpeed = vec4(v, whole);
}`;
const SPARK_VERT = COMMON + /* glsl */`
uniform sampler2D uPlace, uSpeed; uniform vec2 uPage, uAt; uniform vec3 uA, uB, uC; uniform float uSize, uRings; uniform int uShape; out vec4 vColor; flat out vec2 vKind;
void main() {
  ivec2 at = ivec2(gl_VertexID % ${SPARKS}, gl_VertexID / ${SPARKS}); vec4 place = texelFetch(uPlace, at, 0), speed = texelFetch(uSpeed, at, 0);
  float id = float(gl_VertexID), r = hash1(id * 2.13 + 5.), r2 = hash1(id * .57 + 2.), left = place.w / max(speed.w, .01), fast = length(speed.xy); bool ring = gl_VertexID < ${RINGS};
  if (place.w <= 0.) { gl_Position = vec4(9.); gl_PointSize = 0.; vColor = vec4(0.); vKind = vec2(0.); return; }
  float close = 1. / (1. - clamp(place.z, -300., 300.) / 700.); vec2 p = place.xy / uPage * 2. - 1.;
  gl_Position = vec4(p.x, -p.y, 0., 1.);
  bool big = !ring && r2 > (uShape == 2 ? .92 : .97);
  float size = ring ? .9 + r * .7 : 1.1 + r * r * 2.2; if (big) size = uShape == 2 ? 10. + r * 7. : uShape == 1 ? 7. + r * 5. : uShape == 3 ? 10. + r * 10. : 5. + r * 3.;
  gl_PointSize = size * close * uSize * (ring ? 1. : smoothstep(0., .35, left));
  vec3 c = mix(uA, uB, smoothstep(.25, .8, r + .25 * sin(uTime * .7 + r2 * 6.))); c = mix(c, uC, smoothstep(.75, 1., r2) * (big && uShape == 2 ? .25 : 1.));
  if (ring) { vec2 d = place.xy - uAt; c = mix(uA, uB, smoothstep(-.35, .35, sin(atan(d.y, d.x) + uTime * .9))); }
  c = mix(c, vec3(1.), smoothstep(300., 1500., fast) * (ring ? .12 : .4));
  float bright = ring ? .2 * close * close * uRings : .55 * smoothstep(0., .3, left);
  if (uShape == 1) bright *= .35 + .9 * pow(.5 + .5 * sin(uTime * (2. + r * 4.) + r2 * 40.), 2.);
  if (uShape == 2 && !ring) bright *= .5;
  if (uShape == 3) bright *= .55 + .45 * sin(uTime * (5. + r * 9.) + r2 * 50.);
  vColor = vec4(c, max(bright, 0.) * uShown); vKind = vec2(big ? float(uShape) + 1. : 0., r * 6.28 + uTime * (r - .5) * 2.4);
}`;
const SPARK_FRAG = /* glsl */`
in vec4 vColor; flat in vec2 vKind; out vec4 o;
void main() {
  vec2 q = gl_PointCoord * 2. - 1.; float r = length(q), a;
  if (vKind.x < .5) a = smoothstep(1., .1, r);
  else if (vKind.x > 3.5) a = (exp(-abs(q.x) * 16. - abs(q.y) * 2.8) + exp(-abs(q.y) * 16. - abs(q.x) * 2.8) + exp(-r * 9.)) * smoothstep(1., .6, r);
  else if (vKind.x > 2.5) {
    q = mat2(cos(vKind.y), sin(vKind.y), -sin(vKind.y), cos(vKind.y)) * q; q.y /= .8 + .2 * sin(vKind.y * 1.3);
    float w = .6 * sqrt(max(0., 1. - q.x * q.x * 1.25)) * (.8 + .45 * q.x), notch = smoothstep(.62, .9, q.x) * smoothstep(.22, 0., abs(q.y));
    a = smoothstep(w, w - .12, abs(q.y)) * step(abs(q.x), .89) * (1. - notch) * (.95 + .4 * q.x);
  }
  else a = exp(-r * r * 5.) * .45 + smoothstep(.3, .05, r);
  o = vec4(vColor.rgb * vColor.a * a, 1.);
}`;

const BACK = COMMON + WATER + /* glsl */`
uniform vec3 uA, uWet; uniform vec2 uPixel;
vec3 back(vec2 uv) {
  vec3 w = water(uv); float wet = (uWet.y > 0. ? mix(uWet.z, 1., smoothstep(uWet.y, uWet.x, uv.y)) : uWet.z) * uShown;   // strongest on water and wet ground
  vec2 p = uv - w.xy * .13 * wet; vec3 c = textureLod(uPicture, p, 0.).rgb;
  float shine = smoothstep(.015, .2, dot(w.xy, vec2(-.55, .85))) + .45 * smoothstep(.03, .25, dot(w.xy, vec2(.7, -.5)));
  c += mix(uA, vec3(1.), .35) * shine * .5 * wet;
  float r = hash(floor(uv / uPixel / 2.)), m = apart(uv, depthAt(uv));
  return c * mix(1., .07, smoothstep(r * .7, r * .7 + .3, m));
}`;

// ─── Effect ─────────────────────────────────────────────────────────────────

export function createParticleView(renderer) {
  const vec2 = (x = 0, y = 0) => new THREE.Vector2(x, y), color = () => new THREE.Vector3(), number = (value = 0) => ({ value });
  const screen = createScreen(renderer), ripples = createRipples(renderer, screen), pointer = createPointer(renderer.domElement);
  const trail = Array.from({ length: TRAIL }, () => new THREE.Vector4(9, 9, 0, 0)), calm = calmMotion() ? 0 : 1;
  const shared = {
    uPicture: number(null), uDepth: number(null), uTouched: number(null), uTrail: { value: trail }, uAspect: number(1), uNear: number(1), uFar: number(2),
    uTime: number(), uStep: number(), uShown: number(), uCalm: number(calm), uPixel: { value: vec2() }, uA: { value: color() }, uB: { value: color() }, uC: { value: color() }, uWet: { value: color() }, ...ripples.uniforms,
  };
  const dotLook = { ...shared, uHome: number(null), uOldHome: number(null), uOffset: number(null), uSpeed: number(null), uGrid: { value: vec2(1, 1) }, uFrame: number(), uCursor: { value: vec2() }, uCursorSpeed: { value: vec2() }, uTouch: number(), uSize: number(1) };
  const sparkLook = {
    ...shared, uPlace: number(null), uSpeed: number(null), uAt: { value: vec2() }, uFrom: { value: vec2() }, uGoing: { value: vec2() }, uBurst: { value: color() }, uBorn: { value: new THREE.Vector3() },
    uLift: number(), uFlow: number(), uHold: number(), uPage: { value: vec2(1, 1) }, uSize: number(1), uRings: number(), uShape: number(),
  };
  const touch = material(null, TOUCH, { ...shared, uOldTouched: number(null), uNewest: number(-1) }), look = material(null, LOOK, dotLook), move = material(null, MOVE, dotLook), sparkMove = material(null, SPARK_MOVE, sparkLook);
  const dots = pointCloud(material(DOT_VERT, DOT_FRAG, dotLook, ADD), 0), sparks = pointCloud(material(SPARK_VERT, SPARK_FRAG, sparkLook, ADD), SPARKS * SPARKS);
  const light = createLight(renderer, screen, { back: BACK, uniforms: shared });

  const exact = { type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }, pair = (w, h, options) => [target(w, h, { ...exact, ...options }), target(w, h, { ...exact, ...options })];
  const touched = pair(TRAIL, 1), places = pair(SPARKS, SPARKS, { count: 2 });
  let homes = [], offsets = [], picture = null, sizedFor = '';
  const clear = (targets) => { for (const t of targets) { renderer.setRenderTarget(t); renderer.clear(); } };
  const alphaBefore = renderer.getClearAlpha();
  renderer.setClearAlpha(0);
  clear([...touched, ...places]);
  renderer.setClearAlpha(alphaBefore);

  function resize() {
    const { width, height } = renderer.domElement, w = window.innerWidth, h = window.innerHeight, key = `${width}x${height}/${w}x${h}`;
    light.resize();
    if (key === sizedFor) return;
    sizedFor = key;
    const gap = Math.max(SPACING, Math.sqrt(w * h / MAX_PARTICLES)), across = Math.max(1, Math.ceil(w / gap)), down = Math.max(1, Math.ceil(h / gap));
    for (const old of [picture, ...homes, ...offsets]) old?.dispose();
    picture = new THREE.FramebufferTexture(width, height);
    picture.minFilter = picture.magFilter = THREE.LinearFilter;
    homes = pair(across, down);
    offsets = pair(across, down, { type: THREE.HalfFloatType, count: 2 });
    const alpha = renderer.getClearAlpha();
    renderer.setClearAlpha(0);
    clear([...homes, ...offsets]);
    renderer.setClearAlpha(alpha);
    dots.points.geometry.setDrawRange(0, across * down);
    dotLook.uGrid.value.set(across, down);
    shared.uPicture.value = picture;
    shared.uPixel.value.set(1 / width, 1 / height);
    shared.uAspect.value = w / h;
    sparkLook.uPage.value.set(w, h);
  }

  let on = false, time = 0, hold = 0, ring = 0, slot = 0, lastMark = 0, head = 0, owed = 0, lastScene = '';
  const spare = SPARKS * SPARKS - RINGS;

  function updateDots(steps, step) {
    const u = dotLook;
    touch.uniforms.uOldTouched.value = touched[0].texture;
    screen.run(touch, touched[1]);
    touched.reverse();
    shared.uTouched.value = touched[0].texture;
    u.uFrame.value = (u.uFrame.value + 1) % 997;
    u.uHome.value = homes[0].texture;
    screen.run(look, homes[1]);
    homes.reverse();
    u.uHome.value = homes[0].texture;
    u.uOldHome.value = homes[1].texture;
    for (let i = 0; i < steps; i++) {
      if (i) u.uOldHome.value = homes[0].texture;
      [u.uOffset.value, u.uSpeed.value] = offsets[0].textures;
      shared.uStep.value = step;
      screen.run(move, offsets[1]);
      offsets.reverse();
    }
    u.uOffset.value = offsets[0].textures[0];
  }

  return {
    get on() { return on; },
    get gone() { return !on && shared.uShown.value === 0; },
    set(to) { on = to; },
    /**
     * scene        name of a look
     * depth, near, far   the scene's depth buffer, or no depth if it is made of particles itself
     * clicks       whether clicks are free to use
     * drags        whether dragging moves the camera
     */
    draw(dt, { scene, depth, near = 1, far = 2, clicks, drags }) {
      const step = Math.min(dt, 0.05), ease = (rate) => 1 - Math.exp(-step * rate), wide = window.innerWidth, high = window.innerHeight;
      const { autoClear } = renderer, colors = LOOKS[scene];
      renderer.autoClear = false;
      resize();
      renderer.setRenderTarget(null);
      renderer.copyFramebufferToTexture(picture);
      shared.uShown.value = THREE.MathUtils.clamp(shared.uShown.value + (on ? step : -step) / 0.6, 0, 1);
      time = shared.uTime.value += step;
      if (scene !== lastScene) { lastScene = scene; for (const t of trail) t.z = 0; }
      shared.uA.value.set(...colors.a); shared.uB.value.set(...colors.b); shared.uC.value.set(...colors.c); shared.uWet.value.set(...colors.wet);
      shared.uDepth.value = depth ?? null; shared.uNear.value = near; shared.uFar.value = far;

      const { click, held } = pointer.update(step, { clicks, drags }), here = pointer.here && on, { now, before, speed } = pointer, aspect = shared.uAspect.value;
      hold += ((held > 0.18 ? 1 : 0) - hold) * ease(7);
      ring += ((here ? 1 : 0) - ring) * ease(8);

      if (step > 0) {
        if (depth) {
          ripples.update(step, { from: before, to: now, aspect, amount: here ? calm : 0, click });
          // The path left behind, closing up again
          touch.uniforms.uNewest.value = -1;
          for (let i = 1; i < TRAIL; i++) trail[i].z = Math.max(0, trail[i].z - step / TRAIL_SECONDS);
          if (here && time - lastMark > TRAIL_SECONDS / (TRAIL - 1)) { slot = slot % (TRAIL - 1) + 1; trail[slot].copy(trail[0]); touch.uniforms.uNewest.value = slot; lastMark = time; }
          trail[0].set(now.x, now.y, trail[0].z + ((here ? 1 : 0) - trail[0].z) * ease(6), 0);
          dotLook.uCursor.value.copy(now); dotLook.uCursorSpeed.value.copy(speed);
          dotLook.uTouch.value += ((here ? (pointer.still > 2.5 ? 0.45 : 1) : 0) - dotLook.uTouch.value) * ease(5);
          const steps = Math.ceil(step / 0.012);
          shared.uStep.value = step;
          updateDots(steps, step / steps);
        }
        const u = sparkLook, moved = Math.hypot((now.x - before.x) * wide, (now.y - before.y) * high) / step;
        owed += here ? Math.min(6500, 90 + moved * 3.6 + hold * 2500) * step * (calm || 0.15) : 0;
        const burst = click && here ? 900 * calm : 0, born = Math.min(spare, Math.floor(owed) + burst);
        owed -= Math.floor(owed);
        u.uAt.value.set(now.x * wide, (1 - now.y) * high); u.uFrom.value.set(before.x * wide, (1 - before.y) * high); u.uGoing.value.set(speed.x * wide, -speed.y * high);
        u.uBurst.value.set(u.uAt.value.x, u.uAt.value.y, burst); u.uBorn.value.set(head, born, spare);
        u.uLift.value = colors.lift; u.uFlow.value = colors.flow; u.uShape.value = colors.shape; u.uHold.value = hold; u.uRings.value = ring;
        [u.uPlace.value, u.uSpeed.value] = places[0].textures;
        shared.uStep.value = step;
        screen.run(sparkMove, places[1]);
        places.reverse();
        [u.uPlace.value, u.uSpeed.value] = places[0].textures;
        head = (head + born) % spare;
      }
      dotLook.uSize.value = sparkLook.uSize.value = light.scale;
      light.render(step, { keep: colors.keep, draw() {
        if (depth) renderer.render(dots.scene, screen.camera);
        renderer.render(sparks.scene, screen.camera);
      } });
      renderer.autoClear = autoClear;
    },
    dispose() {
      pointer.dispose();
      for (const x of [screen, ripples, light, dots, sparks, touch, look, move, sparkMove, picture, ...touched, ...places, ...homes, ...offsets]) x?.dispose();
    },
  };
}
