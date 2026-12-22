// forest.js — A river valley (open with /scene forest)
//
// Drawn by stage.js: a mirror image for the water, the solid things, then water,
// waterfall, mist and particles, then sun shafts, bloom and depth of field.
//
// Everything is in metres; the shared camera and weather use ten units per metre.

import * as THREE from '../lib/three/three.module.min.js';
import { getCurrentWeather } from './weather.js';
import { SHADERS as S } from './forest-shaders.js';
import * as World from './forest-world.js';
import { breathe, createStage, direction, loadTexture as loadImage, UNITS } from './stage.js';

const ASSETS = new URL('../assets/forest/', import.meta.url).href;

export const VIEW = {
  position: World.EYE.clone().multiplyScalar(UNITS),
  target: new THREE.Vector3(0.4, 0.2, -56).multiplyScalar(UNITS),
  fov: 47,
  subject: { x: 0.04, width: 0.96, height: 0.62 },      // from the moon to the waterfall
};

// ─── Light through the day ──────────────────────────────────────────────────

const MOODS = {
  sunrise: { sun: direction(-17, 17.5), color: [16, 10.2, 5.6], top: [0.22, 0.42, 0.86], low: [0.92, 0.80, 0.70], haze: [0.24, 0.30, 0.38], fog: 1, night: 0, exposure: 1.0 },
  day: { sun: direction(-46, 47), color: [16, 14.2, 11.6], top: [0.26, 0.52, 1.05], low: [0.86, 1.0, 1.12], haze: [0.36, 0.52, 0.74], fog: 0.42, night: 0, exposure: 0.82 },
  night: { sun: direction(-15, 15.5), color: [0.50, 0.66, 1.0], top: [0.012, 0.022, 0.058], low: [0.040, 0.066, 0.115], haze: [0.018, 0.032, 0.056], fog: 0.95, night: 1, exposure: 2.5 },
};

// ─── Loading ────────────────────────────────────────────────────────────────

const loadTexture = (name, { repeat = true, ext = 'webp' } = {}) => loadImage(`${ASSETS}${name}.${ext}`, { repeat });

// Meshes are stored packed: 16-bit positions, 8-bit normals, 16-bit uvs
async function unpackMeshes(info, buffer) {
  const meshes = {};
  for (const [name, m] of Object.entries(info)) {
    await breathe();
    const view = new DataView(buffer, m.o);
    const position = new Float32Array(m.v * 3), ao = new Float32Array(m.v);
    for (let i = 0; i < m.v; i++) {
      for (let k = 0; k < 3; k++) position[i * 3 + k] = m.lo[k] + view.getUint16(i * 16 + k * 2, true) / 65535 * (m.hi[k] - m.lo[k]);
      ao[i] = view.getUint16(i * 16 + 6, true) / 65535;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(position, 3));
    geo.setAttribute('aAo', new THREE.BufferAttribute(ao, 1));
    geo.setAttribute('normal', new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(new Int8Array(buffer, m.o, m.v * 16), 16), 3, 8, true));
    geo.setAttribute('uv', new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(new Uint16Array(buffer, m.o, m.v * 8), 8), 2, 6, true));
    const Index = m.w === 4 ? Uint32Array : Uint16Array;
    geo.setIndex(new THREE.BufferAttribute(new Index(buffer, m.o + m.v * 16, m.i), 1));
    meshes[name] = geo;
  }
  return meshes;
}

const TILES = ['floor', 'floor_n', 'moss', 'moss_n', 'pebbles', 'pebbles_n', 'rock', 'rock_n', 'bark', 'bark_n', 'water_n'];
const CARDS = ['trees', 'trees_n', 'twig', 'fern', 'grass', 'props', 'props_n'];

async function loadAssets() {
  const file = async (name) => {
    const res = await fetch(ASSETS + name);
    if (!res.ok) throw new Error(`Could not load ${name}`);
    return res;
  };
  const tex = {};
  const [info, buffer] = await Promise.all([
    file('meshes.json').then(r => r.json()),
    file('meshes.bin').then(r => r.arrayBuffer()),
    loadTexture('noise', { ext: 'png' }).then(t => { tex.noise = t; }),
    ...TILES.map(async n => { tex[n] = await loadTexture(n); }),
    ...CARDS.map(async n => { tex[n] = await loadTexture(n, { repeat: false }); }),
  ]);
  return { tex, meshes: await unpackMeshes(info, buffer) };
}

// ─── Scene ──────────────────────────────────────────────────────────────────

export async function createForest(renderer) {
  const { tex, meshes } = await loadAssets();
  const plan = await World.plant();
  const stage = createStage(renderer, {
    combine: S.COMBINE_FRAG, uniforms: { uNoise: { value: tex.noise } }, focus: [2, 6, 45, 160], blur: [5.5, 1.15],
    sunBox: { center: new THREE.Vector3(6, 2, -36), width: 82, height: 62, distance: 165, far: 330 },
  });
  const { shared, material, keep, P } = stage;
  [...Object.values(tex), ...Object.values(meshes)].forEach(keep);

  const { solids, waters } = stage;
  const things = [];   // { mesh, look, shadow, mirrored }
  const add = (scene, geometry, look, { shadow = null, mirrored = true, order = 0, Type = THREE.Mesh } = {}) => {
    const mesh = new Type(keep(geometry), look);
    mesh.frustumCulled = false;
    mesh.renderOrder = order;
    scene.add(mesh);
    if (scene === solids) things.push({ mesh, look, shadow, mirrored });
    return mesh;
  };

  // Which slots each tree fills, so single trees can be removed
  const slots = new Map();
  function instanced(source, list, extra = {}) {
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = source.index;
    for (const [name, attribute] of Object.entries(source.attributes)) geo.setAttribute(name, attribute);
    const place = new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap(p => [p.x, p.y, p.z, p.scale])), 4);
    geo.setAttribute('iPlace', place);
    geo.setAttribute('iTurn', new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap(p => [p.yaw, p.tiltX, p.tiltZ, p.seed])), 4));
    geo.setAttribute('iId', new THREE.InstancedBufferAttribute(new Float32Array(list.map(p => p.id ?? -1)), 1));
    for (const [name, [size, get]] of Object.entries(extra)) geo.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap(get)), size));
    geo.instanceCount = list.length;
    list.forEach((p, i) => {
      if (p.id === undefined) return;
      if (!slots.has(p.id)) slots.set(p.id, []);
      slots.get(p.id).push({ place, at: i * 4 + 3, scale: p.scale });
    });
    return geo;
  }

  const both = { side: THREE.DoubleSide };
  const cutout = { side: THREE.DoubleSide, alphaToCoverage: true };
  const shadowLook = (kind, map) => material(S.INSTANCE_VERT, S.SHADOW_FRAG, map ? { uMap: { value: map } } : {}, {
    ...both, defines: { KIND: kind, BEND: '1.', ...(map ? { CUTOUT: 1 } : {}) },
  });

  // Trees: real geometry up close, impostors beyond
  plan.trees.forEach((t, id) => { t.id = id; t.near = Math.hypot(t.x - World.EYE.x, t.z - World.EYE.z); });
  const close = [...plan.trees].filter(t => t.near < 46 && t.z < 8).sort((a, b) => a.near - b.near).slice(0, 44);
  const isClose = new Set(close);
  const barkLook = material(S.INSTANCE_VERT, S.BARK_FRAG, { uBark: { value: tex.bark }, uBarkN: { value: tex.bark_n }, uMoss: { value: tex.moss } }, { ...both, defines: { KIND: 1 } });
  const twigLook = material(S.INSTANCE_VERT, S.LEAF_FRAG, { uMap: { value: tex.twig }, uTint: { value: new THREE.Color(0.62, 0.80, 0.50) }, uThin: { value: 0.75 } }, { ...cutout, defines: { KIND: 1, LEAF: 1, LOOK: 0 } });
  const barkShadow = shadowLook(1), twigShadow = shadowLook(1, tex.twig);
  for (const kind of 'abc') {
    await breathe();
    const list = close.filter(t => t.kind === kind);
    add(solids, instanced(meshes[`fir_${kind}_wood`], list), barkLook, { shadow: barkShadow, mirrored: false });
    add(solids, instanced(meshes[`fir_${kind}_leaf`], list), twigLook, { shadow: twigShadow, mirrored: false });
  }
  await breathe();
  const FRAME = { a: [0, 19.682], b: [1, 14.617], c: [2, 15.101], s: [3, 1.756] };
  const card = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
  card.setAttribute('aAo', new THREE.Float32BufferAttribute([1, 1, 1, 1], 1));
  const kindOf = { iKind: [2, t => FRAME[t.kind]] };
  const byDistance = (list) => [...list].sort((a, b) => b.z - a.z);
  const impostorLook = material(S.IMPOSTOR_VERT, S.IMPOSTOR_FRAG, { uMap: { value: tex.trees }, uMapN: { value: tex.trees_n } }, { side: THREE.DoubleSide, alphaToCoverage: true });
  const impostorShadow = material(S.IMPOSTOR_VERT, S.IMPOSTOR_SHADOW, { uMap: { value: tex.trees } }, both);
  const distant = [...plan.trees.filter(t => !isClose.has(t)), ...plan.saplings];
  add(solids, instanced(card, byDistance(distant), kindOf), impostorLook, { shadow: impostorShadow });
  const reflectedTrees = add(solids, instanced(card, byDistance(close), kindOf), impostorLook); // stand-ins, only for the mirror
  things.at(-1).mirrorOnly = true;
  reflectedTrees.visible = false;

  await breathe();
  // Plants
  const leaf = (look, uniforms, map, bend) => material(S.INSTANCE_VERT, S.LEAF_FRAG, { uMap: { value: map }, uTint: { value: new THREE.Color(1, 1, 1) }, uThin: { value: 1 }, ...uniforms }, {
    ...(map ? cutout : both), defines: { KIND: 2, LOOK: look, BEND: bend },
  });
  const fernLook = leaf(0, { uTint: { value: new THREE.Color(0.80, 1.0, 0.62) } }, tex.fern, '.8'), fernShadow = shadowLook(2, tex.fern);
  for (const kind of 'abcd') add(solids, instanced(meshes[`fern_${kind}`], plan.ferns.filter(f => f.type === kind)), fernLook, { shadow: fernShadow, mirrored: false });
  const clumpLook = leaf(0, { uTint: { value: new THREE.Color(0.85, 1.05, 0.6) } }, tex.grass, '1.1');
  for (const kind of ['tall_a', 'tall_b', 'tall_c', 'mid_b', 'small_b']) add(solids, instanced(meshes[`grass_${kind}`], plan.clumps.filter(c => c.type === kind)), clumpLook, { mirrored: false });
  add(solids, instanced(World.tuftGeometry(), plan.tufts), leaf(1, { uThin: { value: 0.9 } }, null, '1.2'), { mirrored: false });
  add(solids, instanced(World.flowerGeometry(), plan.flowers), leaf(2, { uThin: { value: 0.7 } }, null, '1.'), { mirrored: false });

  await breathe();
  // Rocks and dead wood
  const rockUniforms = { uMap: { value: tex.props }, uMapN: { value: tex.props_n }, uRock: { value: tex.rock }, uRockN: { value: tex.rock_n }, uMoss: { value: tex.moss } };
  const rockLook = material(S.INSTANCE_VERT, S.ROCK_FRAG, { ...rockUniforms, uMossy: { value: 1 } }, { ...both, defines: { KIND: 0 } });
  const woodLook = material(S.INSTANCE_VERT, S.ROCK_FRAG, { ...rockUniforms, uMossy: { value: 0.55 } }, { ...both, defines: { KIND: 0 } });
  const plainShadow = shadowLook(0);
  for (let i = 1; i <= 13; i++) add(solids, instanced(meshes[`rock_${String(i).padStart(2, '0')}`], plan.rocks.filter(r => r.type === i)), rockLook, { shadow: plainShadow });
  add(solids, instanced(meshes.log, plan.logs), woodLook, { shadow: plainShadow });
  add(solids, instanced(meshes.stump, plan.stumps), woodLook, { shadow: plainShadow });

  // Land and sky, after the things in front of them
  const land = await World.terrainGeometry();
  await breathe();
  add(solids, land, material(S.TERRAIN_VERT, S.TERRAIN_FRAG, {
    uFloor: { value: tex.floor }, uFloorN: { value: tex.floor_n }, uMoss: { value: tex.moss }, uMossN: { value: tex.moss_n },
    uPebbles: { value: tex.pebbles }, uPebblesN: { value: tex.pebbles_n }, uRock: { value: tex.rock }, uRockN: { value: tex.rock_n }, uWaves: { value: tex.water_n },
  }, both), { order: 1, shadow: material(S.TERRAIN_VERT, S.SHADOW_FRAG, {}, both) });
  add(solids, World.mountainGeometry(), material(S.TERRAIN_VERT, S.MOUNTAIN_FRAG, {}, both), { order: 2 });
  add(solids, new THREE.BoxGeometry(2, 2, 2), material(S.SKY_VERT, S.SKY_FRAG, {}, { side: THREE.BackSide, depthWrite: false }), { order: 3 });

  await breathe();
  // Water and air
  const fade = { transparent: true, depthWrite: false };
  const glow = { ...fade, blending: THREE.AdditiveBlending };
  const fallsLook = material(S.FALLS_VERT, S.FALLS_FRAG, {}, { ...fade, ...both });
  const fallsGeo = World.fallsGeometry();
  add(solids, fallsGeo, fallsLook, { order: 4 });
  things.at(-1).mirrorOnly = true;
  things.at(-1).mesh.visible = false;
  const waterUniforms = { uWaves: { value: tex.water_n }, uScene: { value: null }, uReflect: { value: null }, uMirror: { value: new THREE.Matrix4() } };
  add(waters, World.riverGeometry(), material(S.WATER_VERT, S.WATER_FRAG, waterUniforms, both), { order: 0 });
  add(waters, fallsGeo, fallsLook, { order: 1 });

  const F = World.FALLS, random = World.seededRandom(5), mist = [];
  for (let i = 0; i < 34; i++) mist.push({ place: [F.x + (random() - 0.5) * F.width * 1.2, 0.2 + random() * 1.6, F.z + 2.4 + random() * 2, 2.6 + random() * 3.4], mist: [random(), 0, 1.15, 0.36] });
  for (let i = 0; i < 26; i++) {
    const z = -14 - random() * 62;
    mist.push({ place: [World.riverX(z) + (random() - 0.5) * 12, 0.55 + random() * 0.5, z, 2 + random() * 1.8], mist: [random(), 1, 5.5, 0.30] });
  }
  mist.sort((a, b) => a.place[2] - b.place[2]);
  const mistGeo = new THREE.InstancedBufferGeometry();
  const quad = new THREE.PlaneGeometry(1, 1);
  mistGeo.index = quad.index;
  mistGeo.setAttribute('position', quad.attributes.position);
  mistGeo.setAttribute('iPlace', new THREE.InstancedBufferAttribute(new Float32Array(mist.flatMap(m => m.place)), 4));
  mistGeo.setAttribute('iMist', new THREE.InstancedBufferAttribute(new Float32Array(mist.flatMap(m => m.mist)), 4));
  mistGeo.instanceCount = mist.length;
  add(waters, mistGeo, material(S.MIST_VERT, S.MIST_FRAG, {}, { ...fade, ...both }), { order: 2 });

  const motes = [], seeds = [];
  for (let i = 0; i < 760; i++) {
    const z = 2 - 42 * Math.pow(random(), 1.3), x = World.riverX(z) + (random() - 0.5) * 32;
    motes.push(x, Math.max(World.height(x, z), 0) + 0.25 + random() * 4.2, z);
    seeds.push(random(), random(), random(), random());
  }
  const moteGeo = new THREE.BufferGeometry();
  moteGeo.setAttribute('position', new THREE.Float32BufferAttribute(motes, 3));
  moteGeo.setAttribute('aSeed', new THREE.Float32BufferAttribute(seeds, 4));
    add(waters, moteGeo, material(S.MOTE_VERT, S.MOTE_FRAG, { uScale: stage.pointScale }, glow), { order: 3, Type: THREE.Points });

  const birdGeo = new THREE.InstancedBufferGeometry();
  birdGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.55, 0, 0, -0.35, 1.15, 0, -0.25, 0, 0, 0.55, -1.15, 0, -0.25, 0, 0, -0.35], 3));
  const flock = [];
  for (let i = 0; i < 9; i++) { const k = Math.ceil(i / 2) * (i % 2 ? 1 : -1); flock.push(k * 2.3 + random(), random() * 1.2, -Math.abs(k) * 2.1 + random(), random()); }
  birdGeo.setAttribute('iPlace', new THREE.InstancedBufferAttribute(new Float32Array(flock), 4));
  birdGeo.instanceCount = 9;
  add(waters, birdGeo, material(S.BIRD_VERT, S.BIRD_FRAG, {}, { ...fade, ...both }), { order: 1 });

  // ─── Stand-ins for the systems that work on single buildings ──────────────

  const proxyGeo = keep(new THREE.BoxGeometry(60, 60, 60).translate(0, 30, 0)), proxyMat = keep(new THREE.MeshBasicMaterial());
  const proxies = plan.trees.filter(t => t.near < 85 && t.z < 0).map((t) => {
    const proxy = new THREE.Mesh(proxyGeo, proxyMat);
    proxy.position.set(t.x, t.y, t.z).multiplyScalar(UNITS);
    proxy.scale.set(0.5, t.height * UNITS / 60, 0.5);
    proxy.userData = { isBuilding: true, id: t.id, standing: true, debris: { color: 0x2a1a10, size: 0.22 } };
    proxy.updateMatrixWorld();
    return proxy;
  });
  function setStanding(proxy) {
    proxy.userData.standing = proxy.visible;
    for (const slot of slots.get(proxy.userData.id)) {
      slot.place.array[slot.at] = proxy.visible ? slot.scale : 0;
      slot.place.needsUpdate = true;
    }
    stage.redrawShadows();
  }

  // ─── Every frame ──────────────────────────────────────────────────────────

  const mood = { sun: MOODS.sunrise.sun.clone(), color: [...MOODS.sunrise.color], top: [...MOODS.sunrise.top], low: [...MOODS.sunrise.low], haze: [...MOODS.sunrise.haze], fog: 1, night: 0, exposure: 1 };
  let firstUpdate = true;
  const white = new THREE.Color();

  const pickMood = () => {
    const { timeOfDay, sunrise } = getCurrentWeather();
    return MOODS[sunrise ? 'sunrise' : timeOfDay];
  };

  function update(dt, refs) {
    const { scene, materials, bloomPass } = refs;
    const step = Math.min(dt, 0.1), { precipitation } = getCurrentWeather();
    shared.uTime.value += step;
    const ease = (from, to, speed) => from + (to - from) * (firstUpdate ? 1 : Math.min(1, step * speed));

    const goal = pickMood();
    for (const key of ['color', 'top', 'low', 'haze']) mood[key] = mood[key].map((v, i) => ease(v, goal[key][i], 1.1));
    for (const key of ['fog', 'night', 'exposure']) mood[key] = ease(mood[key], goal[key], 1.1);
    if (mood.sun.distanceToSquared(goal.sun) > 1e-6) mood.sun.lerp(goal.sun, firstUpdate ? 1 : Math.min(1, step * 1.1)).normalize();

    const heavy = precipitation === 'heavy-rain', rain = heavy || precipitation === 'light-rain';
    const u = shared;
    u.uWet.value = ease(u.uWet.value, heavy ? 1 : rain ? 0.7 : 0, 0.7);
    u.uSnow.value = ease(u.uSnow.value, precipitation === 'snow' ? 1 : 0, 0.45);
    u.uWind.value = ease(u.uWind.value, heavy ? 1.7 : rain ? 0.8 : 0.5, 0.5);
    u.uApoc.value = THREE.MathUtils.clamp((scene.fog.color.r - scene.fog.color.b) / 0.12, 0, 1);
    u.uNight.value = mood.night;
    const level = (materials.building_01?.emissiveIntensity ?? 0.4) / (getCurrentWeather().timeOfDay === 'day' ? 0.6 : 0.4);
    u.uPulse.value = THREE.MathUtils.clamp(level - 1, 0, 1.5);

    // Clouds dim the sun and grey the sky
    const dull = Math.max(u.uWet.value, u.uSnow.value * 0.55), a = u.uApoc.value;
    u.uSun.value.copy(mood.sun);
    u.uSunColor.value.setRGB(...mood.color).multiplyScalar(1 - dull * 0.95).lerp(white.setRGB(8, 2.2, 0.5), a * 0.85);
    const grey = (c, tint) => { const l = (c[0] + c[1] + c[2]) / 3; return c.map((v, i) => THREE.MathUtils.lerp(v, l * tint[i], dull * 0.85)); };
    u.uSkyTop.value.setRGB(...grey(mood.top, [0.62, 0.68, 0.74])).lerp(white.setRGB(0.20, 0.05, 0.03), a);
    u.uSkyLow.value.setRGB(...grey(mood.low, [0.50, 0.55, 0.60])).lerp(white.setRGB(0.95, 0.26, 0.08), a);
    u.uHaze.value.setRGB(...grey(mood.haze, [0.95, 1.05, 1.12])).lerp(white.setRGB(0.32, 0.09, 0.04), a);
    const base = getCurrentWeather().timeOfDay === 'day' ? 2200 : 2700;
    u.uFog.value = mood.fog * THREE.MathUtils.clamp(Math.pow(base / Math.max(scene.fog.far, 300), 0.75), 0.5, 2.6);

    // Lightning, meteors and explosions add real lights; pass on the brightest
    let flash = null;
    for (const child of scene.children) if (child.isPointLight && child.intensity > (flash?.intensity ?? 60)) flash = child;
    if (flash) u.uFlash.value.set(flash.position.x / UNITS, flash.position.y / UNITS, flash.position.z / UNITS, Math.min(flash.intensity / 260, 9));
    else u.uFlash.value.w *= Math.exp(-dt * 8);

    for (const proxy of proxies) if (proxy.visible !== proxy.userData.standing) setStanding(proxy);
    P.final.uniforms.uExposure.value = mood.exposure * (1 + dull * 0.55);
    P.final.uniforms.uBloomAmount.value = THREE.MathUtils.clamp(0.085 * Math.sqrt(Math.max(bloomPass.strength, 0) / (getCurrentWeather().timeOfDay === 'day' ? 3 : 7)), 0, 0.3);
    firstUpdate = false;
  }

  function show(which) {
    for (const t of things) {
      if (which === 'shadow') { t.mesh.visible = !!t.shadow; if (t.shadow) t.mesh.material = t.shadow; }
      else { t.mesh.visible = which === 'mirror' ? t.mirrored : !t.mirrorOnly; t.mesh.material = t.look; }
    }
  }

  const { uScene, uReflect, uMirror } = waterUniforms;
  uScene.value = stage.solid.texture;
  uReflect.value = stage.mirror.texture;
  const draw = (scene, camera, roaming) => stage.draw(scene, camera, {
    show, mirrorMatrix: uMirror.value,
    // Don't sink into the ground while looking around
    keepInside: roaming && ((p) => { p.y = Math.max(p.y, Math.max(World.height(p.x, p.z), 0) + 1); }),
  });

  await stage.prepare(things.filter(t => t.shadow).map(t => [t.mesh, t.shadow]));
  return {
    buildings: proxies, update, draw,
    depth: stage.solid.depthTexture,
    stats: () => ({ hover: shared.uHover.value, ...stage.stats() }),
    highlight(proxy) { shared.uHover.value = proxy ? proxy.userData.id : -9; },
    dispose: stage.dispose,
  };
}
