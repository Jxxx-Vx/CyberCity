// earth.js — The whole Earth from far out, and nothing else (open with /scene earth)
//
// Ground, clouds, air, city lights and storms are worked out per pixel from NASA maps
// (see earth-shaders.js), so there are no models. Drawn by stage.js.
// At night only a thin crescent is lit and the cities show; by day the sun is behind
// us; at sunrise it comes up over the edge.

import * as THREE from '../lib/three/three.module.min.js';
import { getCurrentWeather } from './weather.js';
import { SHADERS as S } from './earth-shaders.js';
import * as Space from './earth-space.js';
import { createStage, direction, loadTexture, UNITS } from './stage.js';

const MAPS = new URL('../assets/earth/', import.meta.url).href;

export const VIEW = {
  position: new THREE.Vector3(0, 0, 0),
  target: new THREE.Vector3(0, 0, -20).multiplyScalar(UNITS),
  fov: 46,
  lookUp: true,
  subject: { y: -0.22, width: 1.36, height: 1.34 },     // the whole globe
};

// ─── Where things are ───────────────────────────────────────────────────────

const RADIUS = 6371, HEIGHT = 7327, TURN_SECONDS = 5400;                   // one turn of the Earth
const rad = THREE.MathUtils.degToRad;
const EDGE = Math.acos(RADIUS / (RADIUS + HEIGHT));                         // from the point below us to the visible edge
const TOP = rad(18.5);                                                      // the edge of the Earth reaches this high in the picture
const LATITUDE = rad(24), LEAN = rad(-14);                                  // the point below us; the axis leans this far

// Each visit starts over one of these: Europe, India, East Asia, North America
const STARTS = [14, 74, 108, -92].map(rad);

const frame = (() => {
  const tilt = EDGE + TOP;
  const right = new THREE.Vector3(1, 0, 0), up = new THREE.Vector3(0, Math.cos(tilt), Math.sin(tilt)), back = new THREE.Vector3().crossVectors(right, up);
  return { right, up, back, matrix: new THREE.Matrix3().set(...right.toArray(), ...up.toArray(), ...back.toArray()) };
})();

const globe = (() => {
  const c = Math.cos(LEAN), s = Math.sin(LEAN), out = new THREE.Vector3(0, 1, 0);
  const east = new THREE.Vector3(c, 0, s), north = new THREE.Vector3(s, 0, -c);
  const pole = north.clone().multiplyScalar(Math.cos(LATITUDE)).addScaledVector(out, Math.sin(LATITUDE));
  const equator = out.clone().multiplyScalar(Math.cos(LATITUDE)).addScaledVector(north, -Math.sin(LATITUDE));
  return new THREE.Matrix3().set(...east.toArray(), ...pole.toArray(), ...equator.toArray());
})();

// Just off the edge of the Earth: 0 is its top, negative is to the left
const overEdge = (around, above) => {
  const a = rad(around), e = rad(above) - EDGE;
  return new THREE.Vector3().addScaledVector(frame.right, Math.sin(a) * Math.cos(e)).addScaledVector(frame.up, Math.sin(e)).addScaledVector(frame.back, -Math.cos(a) * Math.cos(e));
};

const MOON = direction(21.5, 15);
const MOODS = {
  night: { star: new THREE.Vector3(-0.8, 0.42, -0.84).normalize(), power: 10, dazzle: 0.1, aurora: 1.4, exposure: 1.15 },
  day: { star: new THREE.Vector3(-0.62, 0.42, 0.66).normalize(), power: 10, dazzle: 0.75, aurora: 0, exposure: 0.85 },
  sunrise: { star: overEdge(-38, 0.7), power: 15, dazzle: 0.35, aurora: 0.6, exposure: 1.1 },
};
const ARRIVAL = 2.2;                      // seconds

// ─── Scene ──────────────────────────────────────────────────────────────────

export async function createEarth(renderer) {
  const load = (url, options) => loadTexture(url, { flipY: false, ...options });
  const [earth, heights, clouds, milky, moon, noise] = await Promise.all([
    load(`${MAPS}earth.webp`), load(`${MAPS}heights.webp`), load(`${MAPS}clouds.webp`),
    load(`${MAPS}milky.webp`), load(`${MAPS}moon.webp`), load(`${MAPS}noise.png`, { repeat: true }),
  ]);
  for (const t of [earth, heights, clouds, milky]) t.wrapS = THREE.RepeatWrapping;
  earth.anisotropy = clouds.anisotropy = 16;
  clouds.format = heights.format = THREE.RedFormat;
  milky.generateMipmaps = false;          // its seam would show as a line
  milky.minFilter = THREE.LinearFilter;

  const own = {
    uOrbit: { value: frame.matrix }, uGlobe: { value: globe.clone() }, uPhase: { value: STARTS[Math.floor(Math.random() * STARTS.length)] },
    uStorm: { value: 0 }, uStar: { value: new THREE.Vector3() }, uStarPower: { value: 0 }, uDazzle: { value: 0 },
    uAurora: { value: 0 }, uShower: { value: 0 },
    uGlare: { value: new THREE.Vector4() }, uNoise: { value: noise },
  };
  const stage = createStage(renderer, {
    combine: S.COMBINE_FRAG, uniforms: own, focus: [0.4, 1.2, 1e5, 1e6], blur: [0, 0],
    sunBox: { center: new THREE.Vector3(), width: 1, height: 1, distance: 10, far: 20 },
  });
  const { shared, material, keep, P, solids, waters } = stage;
  [earth, heights, clouds, milky, moon, noise].forEach(keep);
  shared.uFog.value = 0;                  // no air, so no light in it

  const parts = [];
  const add = (scene, geometry, look, order, Type = THREE.Mesh) => {
    const mesh = new Type(keep(geometry), look);
    mesh.frustumCulled = false;
    mesh.renderOrder = order;
    scene.add(mesh);
    if (scene === solids) parts.push(mesh);
  };
  const glow = { side: THREE.DoubleSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
  const hits = Array.from({ length: 8 }, () => new THREE.Vector4());
  const maps = { uEarth: { value: earth }, uHeights: { value: heights }, uClouds: { value: clouds }, uMilky: { value: milky }, uMoonMap: { value: moon }, uMoon: { value: MOON }, uHit: { value: hits } };
  add(solids, new THREE.BoxGeometry(2, 2, 2), material(S.SKY_VERT, S.SKY_FRAG, maps, { side: THREE.BackSide, depthWrite: false }), 1);
  add(solids, Space.starGeometry(), material(S.STAR_VERT, S.STAR_FRAG, { uScale: stage.pointScale, uMoon: maps.uMoon }, glow), 2, THREE.Points);
  add(solids, Space.auroraGeometry(), material(S.AURORA_VERT, S.AURORA_FRAG, {}, glow), 3);
  add(solids, Space.meteorGeometry(), material(S.METEOR_VERT, S.METEOR_FRAG, {}, glow), 4);
  add(waters, Space.iceGeometry(), material(S.ICE_VERT, S.ICE_FRAG, { uScale: stage.pointScale }, glow), 5, THREE.Points);

  // ─── Spinning it by hand, with /pan on ────────────────────────────────────

  // Dragging turns the ground under the pointer along with it, in any direction, and
  // letting go keeps it turning for a moment. The light stays where it is.
  const canvas = renderer.domElement, spin = new THREE.Quaternion(), turn = new THREE.Quaternion(), turned = new THREE.Matrix4(), axis = new THREE.Vector3();
  const drag = { pointer: null, x: 0, y: 0, across: 0, up: 0, moved: 0 };
  let roaming = false, zoom = VIEW.fov, shown = 1;

  function spinBy(across, up) {           // radians to the right and upwards
    const angle = Math.hypot(across, up);
    if (angle < 1e-6) return;
    spin.premultiply(turn.setFromAxisAngle(axis.set(-up, 0, -across).divideScalar(angle), angle)).normalize();
    own.uGlobe.value.setFromMatrix4(turned.makeRotationFromQuaternion(spin)).transpose().premultiply(globe);
  }
  function release(e) {
    if (e && e.pointerId !== drag.pointer) return;
    drag.pointer = null;
    if (performance.now() - drag.moved > 80) drag.across = drag.up = 0;       // held still before letting go
    canvas.style.cursor = roaming ? 'grab' : '';
  }
  const listeners = {
    pointerdown(e) {
      if (!roaming || drag.pointer !== null || e.button > 0) return;
      Object.assign(drag, { pointer: e.pointerId, x: e.clientX, y: e.clientY, across: 0, up: 0, moved: performance.now() });
      canvas.setPointerCapture(e.pointerId);
      canvas.style.cursor = 'grabbing';
    },
    pointermove(e) {
      if (e.pointerId !== drag.pointer) return;
      const radius = canvas.clientHeight * shown * 0.62 * Math.tan(rad(VIEW.fov / 2)) / Math.tan(rad(zoom / 2)), now = performance.now(), passed = Math.max(now - drag.moved, 4) / 1000;
      const across = (e.clientX - drag.x) / radius, up = (drag.y - e.clientY) / radius;
      spinBy(across, up);
      drag.across += (across / passed - drag.across) * 0.4;
      drag.up += (up / passed - drag.up) * 0.4;
      Object.assign(drag, { x: e.clientX, y: e.clientY, moved: now });
    },
    pointerup: release, pointercancel: release,   // not lostpointercapture: it can arrive after the next drag has begun
    wheel(e) { if (roaming) { e.preventDefault(); zoom = THREE.MathUtils.clamp(zoom * Math.exp(e.deltaY * 0.0006), 26, 62); } },
  };
  for (const [type, listen] of Object.entries(listeners)) canvas.addEventListener(type, listen, type === 'wheel' ? { passive: false } : undefined);

  function roam(on) {
    if (on === roaming) return;
    roaming = on;
    drag.across = drag.up = 0;
    release();
  }
  function coast(step) {
    if (drag.pointer !== null) return;
    spinBy(drag.across * step, drag.up * step);
    const slow = Math.exp(-step * 2.2);
    drag.across *= slow; drag.up *= slow;
  }

  // ─── Every frame ──────────────────────────────────────────────────────────

  const mood = { ...MOODS.night, star: MOODS.night.star.clone() };
  let firstUpdate = true, nextHit = 0, hitIndex = 0, arrival = 0;

  // Apocalypse: impacts on the side we see
  function updateHits(step, strength) {
    for (const h of hits) if (h.w > 0 && (h.z += step) > 30) h.w = 0;
    if (strength < 0.6) { if (strength < 0.05) for (const h of hits) h.w = 0; return; }
    nextHit -= step;
    if (nextHit > 0) return;
    nextHit = 1 + Math.random() * 2.2;
    axis.set((Math.random() - 0.5) * 1.4, 1, (Math.random() - 0.6) * 1.4).normalize().applyMatrix3(own.uGlobe.value);
    hits[hitIndex++ % hits.length].set(own.uPhase.value + Math.atan2(axis.x, axis.z), Math.asin(axis.y), 0, 0.45 + Math.random() ** 3 * 1.1);
  }

  function update(dt, { scene, materials, bloomPass }) {
    const step = Math.min(dt, 0.1), { precipitation, timeOfDay, sunrise } = getCurrentWeather(), u = shared;
    const time = u.uTime.value += step;
    arrival = Math.max(0, arrival - step);
    if (drag.pointer === null) own.uPhase.value -= step * Math.PI * 2 / TURN_SECONDS;
    coast(step);
    const ease = (from, to, speed) => from + (to - from) * (firstUpdate ? 1 : Math.min(1, step * speed));

    const goal = MOODS[sunrise ? 'sunrise' : timeOfDay];
    for (const key of ['power', 'dazzle', 'aurora', 'exposure']) mood[key] = ease(mood[key], goal[key], 1.1);
    if (mood.star.distanceToSquared(goal.star) > 1e-6) mood.star.lerp(goal.star, firstUpdate ? 1 : Math.min(1, step * 1.3)).normalize();

    // Weather, as space has it: rain is a meteor shower over storms, snow is drifting ice
    const heavy = precipitation === 'heavy-rain', rain = heavy || precipitation === 'light-rain';
    u.uSnow.value = ease(u.uSnow.value, precipitation === 'snow' ? 1 : 0, 0.5);
    own.uShower.value = ease(own.uShower.value, heavy ? 1 : rain ? 0.45 : 0.03, 0.8);
    own.uStorm.value = ease(own.uStorm.value, heavy ? 0.5 : rain ? 0.22 : 0, 0.8);
    const apocalypse = u.uApoc.value = THREE.MathUtils.clamp((scene.fog.color.r - scene.fog.color.b) / 0.12, 0, 1);
    const level = (materials.building_01?.emissiveIntensity ?? 0.4) / (timeOfDay === 'day' ? 0.6 : 0.4);
    u.uPulse.value = THREE.MathUtils.clamp(level - 1, 0, 1.5);

    own.uStar.value.copy(mood.star);
    u.uSun.value.copy(mood.star);
    own.uStarPower.value = mood.power * (1 - apocalypse * 0.5);
    own.uDazzle.value = mood.dazzle;
    own.uAurora.value = mood.aurora;
    updateHits(step, apocalypse);

    const fade = arrival > 0 ? THREE.MathUtils.smoothstep(ARRIVAL - arrival, 0, ARRIVAL) : 1;
    P.final.uniforms.uExposure.value = mood.exposure * fade;
    P.final.uniforms.uBloomAmount.value = THREE.MathUtils.clamp(0.10 * Math.sqrt(Math.max(bloomPass.strength, 0) / (timeOfDay === 'day' ? 3 : 7)), 0, 0.3);
    firstUpdate = false;
  }

  const inView = new THREE.Vector3();
  function placeGlare(eye) {
    inView.copy(own.uStar.value).multiplyScalar(500).add(shared.uEye.value).applyMatrix4(eye.matrixWorldInverse);
    const front = inView.z < 0, { elements } = eye.projectionMatrix;
    inView.applyMatrix4(eye.projectionMatrix);
    own.uGlare.value.set(inView.x * 0.5 + 0.5, inView.y * 0.5 + 0.5, elements[5] / elements[0], front && Math.max(Math.abs(inView.x), Math.abs(inView.y)) < 1 ? 1 : 0);
  }

  const show = (which) => { for (const mesh of parts) mesh.visible = which === 'view'; };
  const mirrorMatrix = new THREE.Matrix4();

  function draw(scene, camera, panning) {
    roam(panning);
    camera.fov = zoom;
    shown = camera.view?.enabled ? camera.view.fullHeight / camera.view.height : 1;     // smaller beside the chat
    // Nothing of the shared scene belongs here, not even falling debris
    const hidden = scene.children.filter(c => c.visible);
    for (const c of hidden) c.visible = false;
    try { stage.draw(scene, camera, { show, mirrorMatrix, before: placeGlare }); }
    finally { for (const c of hidden) c.visible = true; }
  }

  await stage.prepare();
  return {
    buildings: [], ownDrag: true, update, draw,
    arrive() { if (!matchMedia('(prefers-reduced-motion: reduce)').matches) arrival = ARRIVAL; },
    depth: stage.solid.depthTexture,
    stats: () => ({ hover: -9, ...stage.stats() }),
    highlight() {},
    dispose() {
      roam(false);
      for (const [type, listen] of Object.entries(listeners)) canvas.removeEventListener(type, listen);
      stage.dispose();
    },
  };
}
