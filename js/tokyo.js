// tokyo.js — A narrow Tokyo alley (open with /scene tokyo)
//
// The street is one large mesh made in Blender, with the light of every sign already
// worked out and stored alongside it (see tokyo-shaders.js). Drawn by stage.js: a
// mirror image for the wet ground, the street, train, koi and people, then steam and
// rain, then neon haze, bloom and depth of field.
//
// Everything is in metres, looking along -z; the shared camera and weather use ten
// units per metre.

import * as THREE from '../lib/three/three.module.min.js';
import { getCurrentWeather } from './weather.js';
import { SHADERS as S } from './tokyo-shaders.js';
import * as Life from './tokyo-life.js';
import { breathe, createStage, direction, loadTexture, UNITS } from './stage.js';

const ASSETS = new URL('../assets/tokyo/', import.meta.url).href;
const EYE = new THREE.Vector3(0.35, 1.5, 0);

export const VIEW = {
  position: EYE.clone().multiplyScalar(UNITS),
  target: new THREE.Vector3(0.05, 3.45, -20).multiplyScalar(UNITS),
  fov: 52,
  lookUp: true,
  subject: { x: -0.04, width: 0.94, height: 0.62 },     // down the alley, with both sides
};

// ─── Light through the day ──────────────────────────────────────────────────

const MOODS = {
  night: { sun: direction(20, 60), color: [0, 0, 0], top: [0.010, 0.013, 0.036], low: [0.042, 0.030, 0.060], haze: [0.062, 0.036, 0.074], fog: 1, night: 1, neon: 1, glow: 1, exposure: 3.0 },
  day: { sun: direction(9, 47), color: [16, 14, 11.2], top: [0.26, 0.52, 1.10], low: [0.80, 0.84, 0.88], haze: [0.58, 0.76, 1.0], fog: 0.35, night: 0, neon: 0.8, glow: 0.35, exposure: 0.95 },
  sunrise: { sun: direction(4.5, 17), color: [17, 8.6, 3.9], top: [0.20, 0.30, 0.62], low: [0.62, 0.44, 0.42], haze: [0.66, 0.40, 0.30], fog: 1.1, night: 0.15, neon: 0.9, glow: 0.6, exposure: 1.15 },
};

// ─── Loading ────────────────────────────────────────────────────────────────

async function fetchFile(name) {
  const res = await fetch(ASSETS + name);
  if (!res.ok) throw new Error(`Could not load ${name}`);
  return res;
}

// Pictures stacked in one tall file become the layers of a texture array
async function loadLayers(names, size) {
  const strips = await Promise.all(names.map(async n => createImageBitmap(await (await fetchFile(n)).blob())));
  const layers = strips.reduce((n, s) => n + s.height / size, 0), data = new Uint8Array(size * size * 4 * layers);
  const canvas = new OffscreenCanvas(size, size), ctx = canvas.getContext('2d', { willReadFrequently: true });
  let layer = 0;
  for (const strip of strips) {
    for (let y = 0; y < strip.height; y += size) {
      await breathe();
      ctx.drawImage(strip, 0, -y);
      data.set(ctx.getImageData(0, 0, size, size).data, size * size * 4 * layer++);
    }
    strip.close();
  }
  const tex = new THREE.DataArrayTexture(data, size, size, layers);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

function unpackStreet(info, buffer, walls) {
  const STRIDE = 40, geo = new THREE.BufferGeometry();
  const bytes = new THREE.InterleavedBuffer(new Uint8Array(buffer, info.o, info.v * STRIDE), STRIDE);
  const floats = new THREE.InterleavedBuffer(new Float32Array(buffer, info.o, info.v * STRIDE / 4), STRIDE / 4);
  const at = (source, size, offset, normalized = false) => new THREE.InterleavedBufferAttribute(source, size, offset, normalized);
  geo.setAttribute('position', at(floats, 3, 0));
  geo.setAttribute('normal', at(new THREE.InterleavedBuffer(new Int8Array(buffer, info.o, info.v * STRIDE), STRIDE), 3, 12, true));
  geo.setAttribute('aSway', at(bytes, 1, 15, true));
  geo.setAttribute('uv', at(floats, 2, 4));
  geo.setAttribute('aMat', at(bytes, 4, 24));
  geo.setAttribute('aTint', at(bytes, 4, 28, true));
  if (walls) geo.setAttribute('aLightUv', at(new THREE.InterleavedBuffer(new Uint16Array(buffer, info.o, info.v * STRIDE / 2), STRIDE / 2), 2, 16, true));
  else {
    geo.setAttribute('aLight', at(bytes, 4, 32, true));
    geo.setAttribute('aLight2', at(bytes, 4, 36, true));
  }
  geo.setIndex(new THREE.BufferAttribute(new Uint32Array(buffer, info.o + info.v * STRIDE, info.i), 1));
  return geo;
}

async function loadAssets() {
  const image = async (name, options) => loadTexture(`${ASSETS}${name}`, { flipY: false, ...options });
  const [info, buffer, surfaces, relief, signs, light, light2, noise] = await Promise.all([
    fetchFile('street.json').then(r => r.json()),
    fetchFile('street.bin.gz').then(r => new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()),
    loadLayers(['surfaces_a.webp', 'surfaces_b.webp'], 1024), loadLayers(['relief.webp'], 512),
    image('signs.webp'), image('light.webp'), image('light2.webp'), image('noise.png', { repeat: true }),
  ]);
  for (const t of [light, light2]) { t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; }
  const [w, h, d] = info.volume.size, cells = w * h * d * 4;
  const volume = (offset) => {
    const tex = new THREE.Data3DTexture(new Uint8Array(buffer, info.volume.o + offset, cells), w, h, d);
    tex.minFilter = tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    return tex;
  };
  return {
    info, tex: { surfaces, relief, signs, light, light2, noise, air: volume(0), airDir: volume(cells) },
    walls: unpackStreet(info.walls, buffer, true), things: unpackStreet(info.things, buffer, false),
  };
}

// ─── Scene ──────────────────────────────────────────────────────────────────

export async function createTokyo(renderer) {
  const { info, tex, walls, things } = await loadAssets();
  const stateData = new Float32Array(256 * 4).fill(1);
  const state = new THREE.DataTexture(stateData, 256, 1, THREE.RGBAFormat, THREE.FloatType);
  state.needsUpdate = true;

  const own = {
    uNeon: { value: 1 }, uFlicker: { value: 1 }, uTrain: { value: 0 }, uTrainAt: { value: 400 }, uSignGain: { value: 0.42 }, uGlow: { value: 1 },
    uAir: { value: tex.air }, uAirDir: { value: tex.airDir }, uAirLow: { value: new THREE.Vector3(...info.volume.lo) }, uAirHigh: { value: new THREE.Vector3(...info.volume.hi) },
    uEnv: { value: null }, uHasEnv: { value: 0 }, uState: { value: state }, uNoise: { value: tex.noise }, uAmount: { value: 0 }, uGlowAir: { value: null },
    uBlast: { value: [0, 1, 2].map(() => new THREE.Vector4()) },
  };
  const stage = createStage(renderer, {
    combine: S.COMBINE_FRAG, uniforms: own, focus: [0.5, 1.5, 30, 90], blur: [3, 1.4], mirrorMips: true,
    sunBox: { center: new THREE.Vector3(0, 6, -16), width: 34, height: 30, distance: 90, far: 190 },
  });
  const { shared, material, keep, P, solids, waters } = stage;
  [...Object.values(tex), state, walls, things].forEach(keep);

  const parts = [];   // { mesh, shadow, mirrored }
  const add = (scene, geometry, look, { shadow = false, mirrored = true, order = 0, Type = THREE.Mesh } = {}) => {
    const mesh = new Type(keep(geometry), look);
    mesh.frustumCulled = false;
    mesh.renderOrder = order;
    scene.add(mesh);
    if (scene === solids) parts.push({ mesh, shadow, mirrored });
    return mesh;
  };
  const both = { side: THREE.DoubleSide }, fade = { ...both, transparent: true, depthWrite: false }, glow = { ...fade, blending: THREE.AdditiveBlending };

  const surface = { uSurface: { value: tex.surfaces }, uRelief: { value: tex.relief }, uSigns: { value: tex.signs } };
  const ground = { uLight: { value: tex.light }, uLight2: { value: tex.light2 }, uMirrorImage: { value: stage.mirror.texture }, uMirror: { value: new THREE.Matrix4() } };
  add(solids, things, material(S.STREET_VERT, S.STREET_FRAG, surface, both), { shadow: true });
  const wallMesh = add(solids, walls, material(S.STREET_VERT, S.STREET_FRAG, { ...surface, ...ground }, { ...both, defines: { WALLS: 1 } }), { shadow: true, order: 1 });
  // The ground reads the mirror image, so it can't be in it: the mirror uses a plain copy
  const plainWalls = material(S.STREET_VERT, S.STREET_FRAG, { ...surface, ...ground, uMirrorImage: { value: null } }, { ...both, defines: { WALLS: 1 } });
  const train = add(solids, Life.trainGeometry(), material(S.TRAIN_VERT, S.TRAIN_FRAG, {}, both), { order: 1 });
  add(solids, new THREE.BoxGeometry(2, 2, 2), material(S.SKY_VERT, S.SKY_FRAG, {}, { side: THREE.BackSide, depthWrite: false }), { order: 3 });
  add(solids, Life.lightsGeometry(), material(S.LIGHTS_VERT, S.LIGHTS_FRAG, { uScale: stage.pointScale }, glow), { order: 4, mirrored: false, Type: THREE.Points });

  // Two koi
  const koi = Life.koiGeometry();
  const hologram = {   // light that also hides part of what is behind it
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  };
  for (const swim of [[0.4, 0.8, 0, 0], [3.3, 0.68, 1, 0]]) add(solids, koi, material(S.KOI_VERT, S.KOI_FRAG, { uSwim: { value: new THREE.Vector4(...swim) } }, hologram), { order: 5 });

  // People walk in from the cross street and leave through a shop
  const PATH = [[-9, -26.2], [-1.6, -25.9], [-0.85, -24], [-0.75, -14.6], [-3.9, -14.0]], PATH2 = [[9, -26.4], [1.7, -26], [1.0, -24.4], [0.95, -14.2], [3.6, -13.3]];
  const body = Life.walkerGeometry();
  const people = [[PATH, 0, 1, 0xb58a12, 0xb8ccd6], [PATH2, 0.45, 1, 0x18243c, 0xa01824], [PATH, 0.62, -1, 0x23262e, 0x15161c]].map(([path, offset, way, coat, canopy]) => {
    const uWalker = { value: new THREE.Vector4() }, lengths = path.slice(1).map((p, i) => Math.hypot(p[0] - path[i][0], p[1] - path[i][1]));
    const mesh = add(solids, body, material(S.WALKER_VERT, S.WALKER_FRAG, { uWalker, uCoat: { value: new THREE.Color(coat) }, uCanopy: { value: new THREE.Color(canopy) } }, both), { order: 0 });
    return { mesh, uWalker, path, lengths, total: lengths.reduce((a, b) => a + b), offset, way, heading: null };
  });
  function walk(person, time) {
    const { path, lengths, total } = person, pace = 1.05, loop = total + 16;   // a pause out of sight between rounds
    let along = (time * pace + person.offset * loop) % loop;
    const steps = along * 4.4;
    person.mesh.userData.hidden = along > total;
    if (along > total) return;
    if (person.way < 0) along = total - along;
    let i = 0, left = along;
    while (i < lengths.length - 1 && left > lengths[i]) left -= lengths[i++];
    const [ax, az] = path[i], [bx, bz] = path[i + 1], t = left / lengths[i];
    const goal = Math.atan2(-(bx - ax) * person.way, -(bz - az) * person.way);
    person.heading ??= goal;
    person.heading += Math.atan2(Math.sin(goal - person.heading), Math.cos(goal - person.heading)) * 0.08;
    person.uWalker.value.set(ax + (bx - ax) * t, az + (bz - az) * t, person.heading, steps);
  }

  add(waters, Life.steamGeometry(), material(S.STEAM_VERT, S.STEAM_FRAG, {}, fade), { order: 1 });
  add(waters, Life.fallGeometry(), material(S.FALL_VERT, S.FALL_FRAG, {}, fade), { order: 2 });

  // The haze is worked out at quarter size
  const glowAir = stage.addTarget(0.25);
  own.uGlowAir.value = glowAir.texture;
  const airPass = stage.pass(S.AIR_FRAG, { uDepth: { value: stage.solid.depthTexture } });

  // Reflections on glass, tiles and metal come from a picture taken in the middle of
  // the street, renewed now and then
  const envTarget = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  keep(envTarget);
  const envCamera = new THREE.CubeCamera(0.1, 1200, envTarget);
  envCamera.position.set(0, 1.9, -9);
  envCamera.updateMatrixWorld();
  let envAge = 99;
  function capture() {
    if (envAge < 1.5) return;
    envAge = 0;
    const eye = shared.uEye.value.clone(), { autoClear } = renderer;
    shared.uEye.value.copy(envCamera.position);
    shared.uFace.value.copy(envCamera.position);
    own.uEnv.value = null; own.uHasEnv.value = 0;
    show('mirror');
    renderer.autoClear = true;
    envCamera.update(renderer, solids);
    renderer.autoClear = autoClear;
    own.uEnv.value = envTarget.texture; own.uHasEnv.value = 1;
    shared.uEye.value.copy(eye);
    shared.uFace.value.copy(eye);
  }

  // ─── Stand-ins for the systems that work on single buildings: the signs ────

  const proxyGeo = keep(new THREE.BoxGeometry(1, 1, 1)), proxyMat = keep(new THREE.MeshBasicMaterial());
  const proxies = info.ids.map(([name, at, size], i) => ({ name, at, size, id: i + 1 })).filter(s => s.at[2] < -1.5 && s.at[2] > -27).map(({ name, at, size, id }) => {
    const proxy = new THREE.Mesh(proxyGeo, proxyMat);
    proxy.position.set(...at).multiplyScalar(UNITS);
    proxy.scale.set(...size.map(s => Math.max(s, 0.12) * UNITS));
    proxy.userData = { isBuilding: true, id, debris: { color: name === 'lantern' ? 0x8a1a10 : 0x2a2c34, size: 0.4 } };
    proxy.updateMatrixWorld();
    return proxy;
  });

  // ─── Every frame ──────────────────────────────────────────────────────────

  const PINK_SIGNS = ['n_bar', 'v_hotel', 's_2f'];
  const pink = new Set(info.ids.flatMap(([name], i) => PINK_SIGNS.includes(name) ? [i + 1] : []));
  const mood = structuredClone({ ...MOODS.night, sun: null });
  mood.sun = MOODS.night.sun.clone();
  let firstUpdate = true, faulty = 0, faultUntil = 0, nextFault = 6, trainStart = 7, trainWay = 1;
  const white = new THREE.Color();

  function updateSigns(time) {
    const a = shared.uApoc.value;
    // One tube that never quite works
    const buzz = Math.sin(time * 41) * Math.sin(time * 23.7), rest = Math.sin(time * 0.61) + Math.sin(time * 0.37 + 2);
    const flicker = rest > 1.15 ? (buzz > 0 ? 1 : 0.18) : 1;
    own.uFlicker.value = flicker * own.uNeon.value;
    if (time > nextFault) {
      faulty = 1 + Math.floor(Math.random() * info.ids.length);
      faultUntil = time + 0.25 + Math.random() * 0.6;
      nextFault = time + (a > 0.3 ? 0.4 : 5 + Math.random() * 9);
    }
    const alive = new Map(proxies.map(p => [p.userData.id, p.visible]));
    for (let id = 1; id <= info.ids.length; id++) {
      let power = pink.has(id) ? flicker : 1;
      if (id === faulty && time < faultUntil) power *= buzz > 0 ? 1 : 0.1;
      if (a > 0.05) power *= 1 - a * (Math.sin(time * (3 + id % 7) + id * 2.4) > 0.35 ? 0.85 : 0.1);
      stateData[id * 4] = power * (1 + shared.uPulse.value * 0.7);
      stateData[id * 4 + 1] = alive.get(id) === false ? 0 : 1;
    }
    state.needsUpdate = true;
  }

  function updateTrain(time) {
    const t = time - trainStart, speed = 17, run = (Life.TRAIN_LENGTH + 90) / speed;
    train.userData.hidden = t < 0 || t > run;
    if (t > run) { trainStart = time + 16 + Math.random() * 14; trainWay = -trainWay; }
    if (train.userData.hidden) { own.uTrain.value = 0; own.uTrainAt.value = 400; return; }
    const head = -45 + t * speed;                       // how far the front has come
    own.uTrainAt.value = trainWay > 0 ? head - Life.TRAIN_LENGTH : -head;
    const over = THREE.MathUtils.smoothstep(head, -14, 6) * (1 - THREE.MathUtils.smoothstep(head - Life.TRAIN_LENGTH, -6, 14));
    own.uTrain.value = over * (0.8 + 0.2 * Math.sin(time * 26)) * 0.5 * (1 - shared.uApoc.value * 0.7);
  }

  function update(dt, { scene, materials, bloomPass }) {
    const step = Math.min(dt, 0.1), { precipitation, timeOfDay, sunrise } = getCurrentWeather(), u = shared;
    const time = u.uTime.value += step;
    envAge += step;
    const ease = (from, to, speed) => from + (to - from) * (firstUpdate ? 1 : Math.min(1, step * speed));

    const goal = MOODS[sunrise ? 'sunrise' : timeOfDay];
    for (const key of ['color', 'top', 'low', 'haze']) mood[key] = mood[key].map((v, i) => ease(v, goal[key][i], 1.1));
    for (const key of ['fog', 'night', 'neon', 'glow', 'exposure']) mood[key] = ease(mood[key], goal[key], 1.1);
    if (mood.sun.distanceToSquared(goal.sun) > 1e-6) mood.sun.lerp(goal.sun, firstUpdate ? 1 : Math.min(1, step * 1.1)).normalize();

    const heavy = precipitation === 'heavy-rain', rain = heavy || precipitation === 'light-rain', snow = precipitation === 'snow';
    u.uWet.value = ease(u.uWet.value, heavy ? 1 : rain ? 0.7 : 0, 0.8);
    u.uSnow.value = ease(u.uSnow.value, snow ? 1 : 0, 0.6);
    u.uWind.value = ease(u.uWind.value, heavy ? 1.8 : rain ? 0.9 : 0.6, 0.5);
    own.uAmount.value = ease(own.uAmount.value, heavy ? 1 : rain ? 0.4 : snow ? 0.75 : 0, 1.2);
    const apocalypse = u.uApoc.value = THREE.MathUtils.clamp((scene.fog.color.r - scene.fog.color.b) / 0.12, 0, 1);
    u.uNight.value = mood.night;
    const level = (materials.building_01?.emissiveIntensity ?? 0.4) / (timeOfDay === 'day' ? 0.6 : 0.4);
    u.uPulse.value = THREE.MathUtils.clamp(level - 1, 0, 1.5);

    // Clouds dim the sun and grey the sky
    const dull = Math.max(u.uWet.value, u.uSnow.value * 0.6) * (1 - mood.night);
    const grey = (c) => { const l = (c[0] + c[1] + c[2]) / 3; return c.map(v => THREE.MathUtils.lerp(v, l * 0.62, dull * 0.85)); };
    u.uSun.value.copy(mood.sun);
    u.uSunColor.value.setRGB(...mood.color).multiplyScalar((1 - dull * 0.96) * (1 - apocalypse));
    u.uSkyTop.value.setRGB(...grey(mood.top)).lerp(white.setRGB(0.10, 0.018, 0.012), apocalypse);
    u.uSkyLow.value.setRGB(...grey(mood.low)).lerp(white.setRGB(0.26, 0.06, 0.02), apocalypse);
    u.uHaze.value.setRGB(...grey(mood.haze)).lerp(white.setRGB(0.42, 0.095, 0.03), apocalypse);
    u.uFog.value = mood.fog * (1 + u.uWet.value * 0.9 + u.uSnow.value * 0.8 + apocalypse * 0.5);

    // Lightning, meteors and explosions add real lights; pass on the brightest
    let flash = null;
    for (const child of scene.children) if (child.isPointLight && child.intensity > (flash?.intensity ?? 60)) flash = child;
    if (flash) u.uFlash.value.set(flash.position.x / UNITS, flash.position.y / UNITS, flash.position.z / UNITS, Math.min(flash.intensity / 320, 7));
    else u.uFlash.value.w *= Math.exp(-dt * 8);

    // The flat shock wave rings suit a city seen from above; here each is a wave of light over every surface
    const rings = scene.children.filter(c => c.geometry?.type === 'RingGeometry').sort((a, b) => b.material.opacity - a.material.opacity);
    own.uBlast.value.forEach((wave, i) => {
      const ring = rings[i];
      if (ring) wave.set(ring.position.x / UNITS, ring.position.z / UNITS, ring.scale.x * 1.25 / UNITS, ring.material.opacity * 5);
      else wave.w = 0;
    });

    // The stored light can't lose single signs, so all of it fades with the share still standing
    const standing = proxies.filter(p => p.visible).length / proxies.length;
    own.uNeon.value = mood.neon * (1 + u.uPulse.value * 0.6) * (0.35 + 0.65 * standing) * (1 - apocalypse * 0.45);
    own.uGlow.value = mood.glow;
    updateSigns(time);
    updateTrain(time);
    for (const person of people) walk(person, time);

    P.final.uniforms.uExposure.value = mood.exposure * (1 + dull * 0.3);
    P.final.uniforms.uBloomAmount.value = THREE.MathUtils.clamp(0.11 * Math.sqrt(Math.max(bloomPass.strength, 0) / (timeOfDay === 'day' ? 3 : 7)), 0, 0.32);
    firstUpdate = false;
  }

  function show(which) {
    for (const { mesh, shadow, mirrored } of parts) mesh.visible = !mesh.userData.hidden && (which === 'view' || (which === 'shadow' ? shadow : mirrored));
    wallMesh.material = which === 'mirror' ? plainWalls : wallMaterial;
  }
  const wallMaterial = wallMesh.material;

  function draw(scene, camera, roaming) {
    // The alley has its own rain, snow and mist; the shared ones are made for the city
    const hidden = scene.children.filter(c => c.visible && (c.isInstancedMesh || c.isPoints || ['PlaneGeometry', 'RingGeometry'].includes(c.geometry?.type)));
    for (const c of hidden) c.visible = false;
    try {
      stage.draw(scene, camera, {
        show, mirrorMatrix: ground.uMirror.value, before: capture, light: (run) => run(airPass, glowAir),
        // Stay between the walls while looking around
        keepInside: roaming && ((p) => { p.set(THREE.MathUtils.clamp(p.x, -2.1, 2.1), THREE.MathUtils.clamp(p.y, 0.3, 14), THREE.MathUtils.clamp(p.z, -26, 2)); }),
      });
    } finally { for (const c of hidden) c.visible = true; }
  }

  await stage.prepare([[wallMesh, plainWalls], [wallMesh, airPass]]);
  return {
    buildings: proxies, update, draw,
    depth: stage.solid.depthTexture,
    stats: () => ({ hover: shared.uHover.value, ...stage.stats() }),
    highlight(proxy) { shared.uHover.value = proxy ? proxy.userData.id : -9; },
    dispose: stage.dispose,
  };
}
