// stage.js — Renderer for the detailed scenes (forest, tokyo)
//
// The city draws through Three.js's own effects; these scenes need more. Each frame:
//   1. mirror     the scene from below the ground or water, at half size
//   2. solids     everything opaque into an HDR buffer (4x MSAA)
//   3. see-through water, steam and particles, plus whatever the weather system put
//                 in the shared scene
//   4. light      sun shafts marched through the shadow map, contact shadows
//   5. lens       bloom, depth of field, AgX tone mapping
// The sun's shadow map is only redrawn when the light or the scene changes. If the
// graphics card can't keep up, the inner resolution drops before the frame rate.
//
// Scenes are in metres; the shared camera and weather use ten units per metre.

import * as THREE from '../lib/three/three.module.min.js';
import { PASSES } from './stage-shaders.js';

export const UNITS = 10;
export const DEPTH_RANGE = { near: 1, far: 26000 };   // what the shared camera is set to while drawing
const MAX_PIXELS = 3.8e6;      // inner resolution limit, about 1440p
const FRAME_BUDGET = 13;       // milliseconds of graphics time before detail drops

// ─── Loading without holding up the picture ─────────────────────────────────

const SLICE = 6;               // milliseconds of building between two frames
// A hidden tab gets no frames, so don't wait for one there
const nextFrame = () => new Promise(done => {
  if (document.hidden) { done(); return; }
  requestAnimationFrame(() => done());
  setTimeout(done, 100);
});
let sliceStart = 0;
// Long work calls this often; it lets a frame through whenever one is due
export async function breathe() {
  if (performance.now() - sliceStart < SLICE) return;
  await nextFrame();
  sliceStart = performance.now();
}

// Sends a picture to the graphics card in bands, or layer by layer, with frames in between
const BAND = 1.5e6;            // pixels
async function upload(renderer, tex) {
  const { image, source } = tex, { width, height, depth = 1, data } = image, gl = renderer.getContext();
  const layered = tex.isDataArrayTexture;
  if (!layered && (width * height < BAND * 1.5 || !(image instanceof ImageBitmap))) { renderer.initTexture(tex); return; }
  source.dataReady = false;    // only makes room for it
  renderer.initTexture(tex);
  const kind = layered ? gl.TEXTURE_2D_ARRAY : gl.TEXTURE_2D, format = tex.format === THREE.RedFormat ? gl.RED : gl.RGBA, handle = renderer.properties.get(tex).__webglTexture;
  // Three.js keeps track of what is bound, and may have drawn since the last band
  const send = (work) => { renderer.state.bindTexture(kind, handle); work(); renderer.state.unbindTexture(); };
  const rows = layered ? height : Math.max(1, Math.floor(BAND / width)), size = width * height * 4;
  for (let layer = 0; layer < depth; layer++) for (let y = 0; y < height; y += rows) {
    await nextFrame();
    send(() => {
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      if (layered) { gl.texSubImage3D(kind, 0, 0, 0, layer, width, height, 1, format, gl.UNSIGNED_BYTE, data, layer * size); return; }
      gl.pixelStorei(gl.UNPACK_SKIP_ROWS, y);
      gl.texSubImage2D(kind, 0, 0, y, width, Math.min(rows, height - y), format, gl.UNSIGNED_BYTE, image);
      gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
    });
  }
  await nextFrame();
  if (tex.generateMipmaps) send(() => gl.generateMipmap(kind));
  source.dataReady = true;
}

// Decoded in the background. An <img> would be decoded when it is first drawn.
export async function loadTexture(url, { repeat = false, flipY = true } = {}) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not load ${url}`);
  const image = await createImageBitmap(await res.blob(), { imageOrientation: flipY ? 'flipY' : 'none', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const tex = new THREE.Texture(image);
  if (repeat) tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.flipY = false;           // already done
  tex.needsUpdate = true;
  tex.anisotropy = 8;
  return tex;
}

export const direction = (azimuth, elevation) => {
  const a = THREE.MathUtils.degToRad(azimuth), e = THREE.MathUtils.degToRad(elevation);
  return new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e));
};

/**
 * @param {object} options
 *   combine    fragment shader that adds the light in the air to the picture
 *   uniforms   extra uniforms shared by all of the scene's materials
 *   focus      [near start, near end, far start, far end] in metres
 *   blur       [near, far] blur in pixels at 1080p
 *   sunBox     area covered by the shadow map: { center, width, height, distance, far }
 *   mirrorMips keep smaller copies of the mirror image, for rough reflections
 */
export function createStage(renderer, { combine, uniforms = {}, focus, blur, sunBox, mirrorMips = false }) {
  const disposables = [];
  const keep = (x) => { disposables.push(x); return x; };

  const shared = {
    uTime: { value: 0 }, uWind: { value: 0.5 }, uFog: { value: 1 }, uNight: { value: 0 }, uSnow: { value: 0 }, uWet: { value: 0 },
    uApoc: { value: 0 }, uPulse: { value: 0 }, uClip: { value: -1e3 }, uEye: { value: new THREE.Vector3() },
    uSun: { value: new THREE.Vector3(0, 1, 0) }, uSunColor: { value: new THREE.Color() }, uSkyTop: { value: new THREE.Color() },
    uSkyLow: { value: new THREE.Color() }, uHaze: { value: new THREE.Color() }, uFlash: { value: new THREE.Vector4() },
    uNoise: { value: null }, uShadow: { value: null }, uShadowMatrix: { value: new THREE.Matrix4() },
    uHover: { value: -9 }, uFace: { value: new THREE.Vector3() }, uSunward: { value: 0 },
    uDepth: { value: null }, uUnproject: { value: new THREE.Matrix4() }, uResolution: { value: new THREE.Vector2(1, 1) },
    ...uniforms,
  };
  const material = (vertexShader, fragmentShader, own = {}, options = {}) =>
    keep(new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms: { ...shared, ...own }, ...options }));

  const solids = new THREE.Scene(), waters = new THREE.Scene();
  solids.matrixWorldAutoUpdate = waters.matrixWorldAutoUpdate = false;

  // ─── Buffers ──────────────────────────────────────────────────────────────

  const target = (w, h, options = {}) => new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false, ...options });
  const depthTexture = () => { const d = new THREE.DepthTexture(1, 1); d.type = THREE.UnsignedIntType; return d; };
  const shadowTarget = target(4096, 4096, { type: THREE.UnsignedByteType, format: THREE.RedFormat, depthBuffer: true, depthTexture: depthTexture() });
  Object.assign(shadowTarget.depthTexture, { compareFunction: THREE.LessEqualCompare, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  const solid = target(1, 1, { depthBuffer: true, depthTexture: depthTexture(), samples: 4 });
  const full = target(1, 1, { depthBuffer: true, depthTexture: depthTexture() });
  const mirror = target(1, 1, { depthBuffer: true, ...(mirrorMips ? { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter } : {}) });
  const lit = target(1, 1), shafts = [target(1, 1), target(1, 1)];
  const bloom = Array.from({ length: 6 }, () => target(1, 1));
  const targets = [shadowTarget, solid, full, mirror, lit, ...shafts, ...bloom];
  shared.uShadow.value = shadowTarget.depthTexture;
  shared.uDepth.value = solid.depthTexture;

  const screen = new THREE.Scene(), screenCamera = new THREE.Camera();
  const triangle = keep(new THREE.BufferGeometry());
  triangle.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const screenMesh = new THREE.Mesh(triangle);
  screenMesh.frustumCulled = false;
  screen.add(screenMesh);
  const pass = (fragment, own, options) => material(PASSES.SCREEN_VERT, fragment, own, { depthTest: false, depthWrite: false, ...options });
  const P = {
    copy: pass(PASSES.COPY_FRAG, { uScene: { value: solid.texture }, uDepth: { value: solid.depthTexture } }, { depthTest: true, depthWrite: true, depthFunc: THREE.AlwaysDepth }),
    shafts: pass(PASSES.SHAFT_FRAG, { uDepth: { value: solid.depthTexture }, uResolution: { value: new THREE.Vector2() } }),
    blur: pass(PASSES.SHAFT_BLUR, { uInput: { value: null }, uStep: { value: new THREE.Vector2() } }),
    combine: pass(combine, { uScene: { value: full.texture }, uShafts: { value: shafts[0].texture } }),
    down: pass(PASSES.DOWN_FRAG, { uInput: { value: null }, uTexel: { value: new THREE.Vector2() }, uFirst: { value: 0 } }),
    up: pass(PASSES.UP_FRAG, { uInput: { value: null }, uTexel: { value: new THREE.Vector2() } }, { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor }),
    final: pass(PASSES.FINAL_FRAG, { uScene: { value: lit.texture }, uBloom: { value: bloom[0].texture }, uBloomAmount: { value: 0.08 }, uExposure: { value: 1 }, uFocus: { value: new THREE.Vector4(...focus) }, uBlur: { value: new THREE.Vector2(...blur) } }),
  };
  const run = (mat, output) => { screenMesh.material = mat; renderer.setRenderTarget(output); renderer.render(screen, screenCamera); };

  const pointScale = { value: 1 };
  let detail = 1, sizedFor = '';
  const sized = [];   // extra targets, sized as a fraction of the picture
  function addTarget(fraction, options) {
    const t = target(1, 1, options);
    targets.push(t);
    sized.push([t, fraction]);
    return t;
  }
  function resize() {
    const canvas = renderer.domElement;
    const scale = Math.min(1, Math.sqrt(MAX_PIXELS / Math.max(canvas.width * canvas.height, 1))) * detail;
    const w = Math.max(2, Math.round(canvas.width * scale)), h = Math.max(2, Math.round(canvas.height * scale));
    if (sizedFor === `${w}x${h}`) return;
    sizedFor = `${w}x${h}`;
    const half = [Math.ceil(w / 2), Math.ceil(h / 2)];
    for (const t of [solid, full, lit]) t.setSize(w, h);
    for (const t of [mirror, ...shafts]) t.setSize(...half);
    for (const [t, fraction] of sized) t.setSize(Math.ceil(w * fraction), Math.ceil(h * fraction));
    bloom.forEach((t, i) => t.setSize(Math.max(2, w >> (i + 1)), Math.max(2, h >> (i + 1))));
    shared.uResolution.value.set(w, h);
    P.shafts.uniforms.uResolution.value.set(...half);
    P.final.uniforms.uResolution = { value: new THREE.Vector2(w, h) };
    pointScale.value = h * 1.15;
  }

  // Measures graphics time where the browser allows it, and trades resolution
  const gl = renderer.getContext(), timer = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  let query = null, waiting = false, average = 0, samples = 0;
  function readTimer() {
    if (!waiting || !gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) return;
    waiting = false;
    if (gl.getParameter(timer.GPU_DISJOINT_EXT)) return;
    const ms = gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6;
    average = samples++ ? average * 0.9 + ms * 0.1 : ms;
    if (samples < 24) return;
    if (average > FRAME_BUDGET && detail > 0.5) { detail = Math.max(0.5, detail * 0.88); samples = 0; }
    else if (average < FRAME_BUDGET * 0.5 && detail < 1) { detail = Math.min(1, detail * 1.1); samples = 0; }
  }

  // ─── Drawing ──────────────────────────────────────────────────────────────

  const eye = new THREE.PerspectiveCamera(), below = new THREE.PerspectiveCamera();
  const sunCamera = new THREE.OrthographicCamera(-sunBox.width, sunBox.width, sunBox.height, -sunBox.height, 1, sunBox.far);
  for (const c of [eye, below]) c.matrixAutoUpdate = c.matrixWorldAutoUpdate = false;
  const flip = new THREE.Matrix4().makeScale(1, -1, 1), drawnSun = new THREE.Vector3(), at = new THREE.Vector3();
  let shadowsStale = true;

  function drawShadows(show) {
    const sun = shared.uSun.value;
    drawnSun.copy(sun);
    shadowsStale = false;
    sunCamera.position.copy(sunBox.center).addScaledVector(sun, sunBox.distance);
    sunCamera.lookAt(sunBox.center);
    sunCamera.updateMatrixWorld();
    shared.uShadowMatrix.value.multiplyMatrices(sunCamera.projectionMatrix, sunCamera.matrixWorldInverse);
    shared.uSunward.value = 1;
    shared.uShadow.value = null;
    show('shadow');
    renderer.setRenderTarget(shadowTarget);
    renderer.clear();
    renderer.render(solids, sunCamera);
    shared.uSunward.value = 0;
    shared.uShadow.value = shadowTarget.depthTexture;
  }

  /**
   * show(which)     prepares the solids for 'shadow', 'mirror' or 'view'
   * mirrorMatrix    receives the matrix that finds a point in the mirror image
   * keepInside(p)   may move the camera, in metres
   * before(eye)     draws anything else the scene needs first
   * light(run)      extra light passes, after the sun shafts
   */
  function draw(scene, camera, { show, mirrorMatrix, keepInside, before, light }) {
    resize();
    if (timer) readTimer();
    const timing = timer && !waiting;
    if (timing) { query ??= gl.createQuery(); gl.beginQuery(timer.TIME_ELAPSED_EXT, query); }
    const { autoClear } = renderer, { background } = scene, { near, far } = camera;
    renderer.autoClear = false;

    // Same view as the shared camera, in metres
    if (keepInside) {
      at.copy(camera.position).divideScalar(UNITS);
      keepInside(at);
      camera.position.copy(at).multiplyScalar(UNITS);
    }
    Object.assign(camera, DEPTH_RANGE);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    eye.projectionMatrix.copy(camera.projectionMatrix);
    // Clip distances scale with the units, and only this entry depends on them
    eye.projectionMatrix.elements[14] /= UNITS;
    eye.projectionMatrixInverse.copy(eye.projectionMatrix).invert();
    eye.matrixWorld.copy(camera.matrixWorld);
    eye.matrixWorld.elements[12] /= UNITS; eye.matrixWorld.elements[13] /= UNITS; eye.matrixWorld.elements[14] /= UNITS;
    eye.matrixWorldInverse.copy(eye.matrixWorld).invert();
    const viewer = shared.uEye.value.setFromMatrixPosition(eye.matrixWorld);
    shared.uFace.value.copy(viewer);
    shared.uUnproject.value.multiplyMatrices(eye.matrixWorld, eye.projectionMatrixInverse);

    if (shadowsStale || drawnSun.distanceToSquared(shared.uSun.value) > 1e-6) drawShadows(show);
    before?.(eye);

    // 1. Mirror. Everything is double-sided, so the flipped winding is harmless.
    below.projectionMatrix.copy(eye.projectionMatrix);
    below.projectionMatrixInverse.copy(eye.projectionMatrixInverse);
    below.matrixWorld.multiplyMatrices(flip, eye.matrixWorld);
    below.matrixWorldInverse.copy(below.matrixWorld).invert();
    mirrorMatrix.multiplyMatrices(below.projectionMatrix, below.matrixWorldInverse);
    shared.uClip.value = -0.04;
    viewer.y *= -1;
    show('mirror');
    renderer.setRenderTarget(mirror);
    renderer.clear();
    renderer.render(solids, below);
    viewer.y *= -1;
    shared.uClip.value = -1e3;

    // 2. Solids
    show('view');
    renderer.setRenderTarget(solid);
    renderer.clear();
    renderer.render(solids, eye);

    // 3. See-through things, on top of a copy that includes depth
    run(P.copy, full);
    renderer.render(waters, eye);
    scene.background = null;
    renderer.render(scene, camera);
    scene.background = background;

    // 4. Light in the air
    run(P.shafts, shafts[0]);
    const smooth = P.blur.uniforms;
    smooth.uInput.value = shafts[0].texture; smooth.uStep.value.set(1 / shafts[0].width, 0); run(P.blur, shafts[1]);
    smooth.uInput.value = shafts[1].texture; smooth.uStep.value.set(0, 1 / shafts[0].height); run(P.blur, shafts[0]);
    light?.(run);
    run(P.combine, lit);

    // 5. Lens
    bloom.forEach((output, i) => {
      const input = i ? bloom[i - 1] : lit;
      P.down.uniforms.uInput.value = input.texture; P.down.uniforms.uTexel.value.set(1 / input.width, 1 / input.height); P.down.uniforms.uFirst.value = i ? 0 : 1;
      run(P.down, output);
    });
    for (let i = bloom.length - 1; i > 0; i--) {
      P.up.uniforms.uInput.value = bloom[i].texture; P.up.uniforms.uTexel.value.set(1 / bloom[i].width, 1 / bloom[i].height);
      run(P.up, bloom[i - 1]);
    }
    run(P.final, null);

    if (timing) { gl.endQuery(timer.TIME_ELAPSED_EXT); waiting = true; }
    renderer.autoClear = autoClear;
    camera.near = near; camera.far = far;
    camera.updateProjectionMatrix();
  }

  // Hands pictures and shaders to the graphics card a few at a time, before the first
  // draw would need them all at once. `others` are [mesh, material] pairs for
  // materials that only take a mesh's place now and then.
  async function prepare(others = []) {
    const pictures = new Set();
    for (const { uniforms } of disposables) {
      for (const { value } of Object.values(uniforms ?? {})) if (value?.isTexture && value.image && !value.isRenderTargetTexture && !value.isDepthTexture) pictures.add(value);
    }
    for (const picture of pictures) {
      await nextFrame();
      await upload(renderer, picture);
      picture.image.close?.();
    }
    resize();
    for (const t of targets) { await breathe(); renderer.initRenderTarget(t); }
    const jobs = [];
    for (const scene of [solids, waters]) scene.traverse(mesh => { if (mesh.material) jobs.push([mesh, mesh.material, scene, solid]); });
    for (const [mesh, look] of others) jobs.push([mesh, look, solids, solid]);
    for (const look of Object.values(P)) jobs.push([screenMesh, look, screen, look === P.final ? null : lit]);
    const seen = new Set(), ready = [];
    for (const [mesh, look, scene, output] of jobs) {
      if (seen.has(look)) continue;
      seen.add(look);
      await breathe();
      const { material: before } = mesh, target = renderer.getRenderTarget();
      mesh.material = look;
      renderer.setRenderTarget(output);          // shaders differ between the screen and a buffer
      ready.push(renderer.compileAsync(mesh, screenCamera, scene));
      renderer.setRenderTarget(target);
      mesh.material = before;
    }
    await Promise.all(ready);
    // Every object once, into a single pixel: what is left to set up happens here
    const { autoClear } = renderer, spot = target(1, 1, { depthBuffer: true });
    for (const [mesh, look] of jobs) {
      if (mesh === screenMesh || look.depthTest === false) continue;
      await breathe();
      const { material: before, visible } = mesh, output = renderer.getRenderTarget();
      mesh.material = look; mesh.visible = true;
      renderer.autoClear = false;
      renderer.setRenderTarget(spot);
      renderer.render(mesh, screenCamera);
      renderer.setRenderTarget(output);
      renderer.autoClear = autoClear;
      mesh.material = before; mesh.visible = visible;
    }
    spot.dispose();
    await nextFrame();
  }

  return {
    prepare, shared, material, keep, pass, P, solids, waters, solid, mirror, pointScale, addTarget, draw,
    redrawShadows() { shadowsStale = true; },
    stats: () => ({ detail, ms: +average.toFixed(2), size: sizedFor }),
    dispose() {
      for (const d of disposables) d.dispose();
      for (const t of targets) { t.depthTexture?.dispose(); t.dispose(); }
      if (query) gl.deleteQuery(query);
    },
  };
}
