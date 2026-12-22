// forest-shaders.js — GLSL for the forest scene.
//
// Materials output linear HDR light with fog already applied. forest.js then adds
// sun shafts, bloom and depth of field, and maps the result to the screen.

import { COMMON } from './stage-shaders.js';

const LIGHTING = /* glsl */`
  float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }

  // Soft sun shadow. Beyond the shadow map everything counts as lit.
  float shadowAt(vec3 w, vec3 n, float reach) {
    vec4 s = uShadowMatrix * vec4(w + n * .05 + uSun * reach, 1.);
    vec3 p = s.xyz * .5 + .5;
    if (any(lessThan(p, vec3(.002))) || any(greaterThan(p, vec3(.998)))) return 1.;
    float a = ign(gl_FragCoord.xy) * 6.283, sum = 0.;
    float r, t;
    #pragma unroll_loop_start
    for (int i = 0; i < 5; i++) {
      r = sqrt((float(UNROLLED_LOOP_INDEX) + .5) / 5.) * 1.7 / 4096.; t = a + float(UNROLLED_LOOP_INDEX) * 2.4;
      sum += texture(uShadow, vec3(p.xy + vec2(cos(t), sin(t)) * r, p.z - .00035));
    }
    #pragma unroll_loop_end
    return sum / 5.;
  }

  // Slow patches of brighter and dimmer sun from passing clouds
  float cloudShade(vec3 w) { return mix(.72, 1.12, smoothstep(.3, .7, texture2D(uNoise, w.xz * .0021 + uTime * .0016).r)); }

  vec3 skyLight(vec3 n) {
    float up = n.y * .5 + .5;
    vec3 bounce = vec3(.10, .115, .06) * (uSkyLow + uSunColor * .035);
    return mix(bounce, mix(uSkyLow * .55, uSkyTop, up), smoothstep(.05, .75, up)) + uSunColor * .012;
  }
  vec3 flashLight(vec3 w, vec3 n) {
    vec3 v = uFlash.xyz - w; float d = length(v);
    return mix(vec3(.62, .75, 1.), vec3(1., .36, .10), uApoc) * uFlash.w * (.35 + .65 * sat(dot(n, v / d))) / (1. + d * d * .004);
  }

  vec3 fogColor(vec3 dir) {
    float s = dot(dir, uSun);
    return uHaze + mix(vec3(luma(uSunColor)), uSunColor, .85) * (phase(s, .72) * .022 + phase(s, .2) * .045) * (1. - .75 * uWet);
  }
  // Exponential height fog: thick over the water, thin above the trees
  vec3 atmosphere(vec3 c, vec3 w) {
    vec3 v = w - uEye; float d = length(v); vec3 dir = v / d;
    float k = .055, dy = dir.y * k, e = exp(-max(uEye.y, 0.) * k);
    float low = e * (abs(dy) > 1e-4 ? (1. - exp(-d * dy)) / dy : d);
    float f = 1. - exp(-(low * .0027 + d * .00036) * uFog);
    f *= smoothstep(1., 14., d);
    return mix(c, fogColor(dir), f);
  }

  float ggx(vec3 n, vec3 v, vec3 l, float rough) {
    vec3 h = normalize(v + l);
    float a = rough * rough, a2 = a * a, nh = sat(dot(n, h)), nl = sat(dot(n, l)), nv = sat(dot(n, v)) + 1e-3, vh = sat(dot(v, h));
    float d = nh * nh * (a2 - 1.) + 1.;
    float k = a * .5, vis = .25 / ((nl * (1. - k) + k) * (nv * (1. - k) + k));
    return a2 / (3.1416 * d * d) * vis * (.04 + .96 * pow(1. - vh, 5.)) * nl;
  }

  vec3 shade(vec3 albedo, vec3 n, float rough, float ao, float sun, vec3 w) {
    vec3 v = normalize(uEye - w);
    vec3 c = albedo * (uSunColor * sat(dot(n, uSun)) * sun * .3183 + skyLight(n) * ao);
    c += uSunColor * min(ggx(n, v, uSun, max(rough, .22)), 1.) * sun * .4;
    float f = .04 + .96 * pow(1. - sat(dot(n, v)), 5.);
    vec3 r = reflect(-v, n);
    c += mix(uSkyLow, uSkyTop, sat(r.y * 1.4)) * f * ao * (1. - rough) * smoothstep(-.3, .3, r.y) * .8;
    return c + albedo * flashLight(w, n);
  }

  // Leaves pass light: strongest looking toward the sun through them
  vec3 shadeLeaf(vec3 albedo, vec3 n, float ao, float sun, float thin, vec3 w) {
    vec3 v = normalize(uEye - w);
    float back = pow(sat(dot(-v, normalize(uSun + n * .28))), 5.);
    float wrap = sat((dot(n, uSun) + .45) / 1.45);
    vec3 through = albedo * mix(vec3(1.35, 1.12, .42), vec3(.30, .30, .32), uSnow);
    vec3 c = albedo * (uSunColor * wrap * sun * .26 + skyLight(n) * ao);
    c += through * uSunColor * sun * thin * (back * 1.35 + .13);
    return c + albedo * flashLight(w, n);
  }

  // Tangent-free normal mapping
  vec3 bump(vec3 n, vec3 w, vec2 uv, vec3 t) {
    vec3 q0 = dFdx(w), q1 = dFdy(w); vec2 s0 = dFdx(uv), s1 = dFdy(uv);
    vec3 p1 = cross(q1, n), p0 = cross(n, q0);
    vec3 T = p1 * s0.x + p0 * s1.x, B = p1 * s0.y + p0 * s1.y;
    float k = inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-12));
    return normalize(T * t.x * k + B * t.y * k + n * t.z);
  }
  vec3 unpack(vec4 s, float strength) { vec2 p = (s.xy * 2. - 1.) * strength; return vec3(p, sqrt(max(1. - dot(p, p), .05))); }

  // Rain and spray darken a surface and make it shiny
  void soak(inout vec3 albedo, inout float rough, float wet) { albedo *= mix(1., .42, wet); rough = mix(rough, .16, wet * .85); }
  void snowOn(inout vec3 albedo, inout float rough, vec3 n, vec3 w, float amount) {
    float s = uSnow * amount * smoothstep(.35, .75, n.y + (texture2D(uNoise, w.xz * .21).g - .5) * .5);
    albedo = mix(albedo, vec3(.80, .85, .93), s); rough = mix(rough, .55, s);
  }
  vec3 hover(vec3 c, float id, float target) { return c + step(abs(id - target), .5) * vec3(.05, .42, .5) * .5; }

  // Alpha-to-coverage: keeps leaf edges one pixel wide at any distance
  float coverage(float a, vec2 uv, float size) {
    vec2 dx = dFdx(uv * size), dy = dFdy(uv * size);
    float mip = max(0., .5 * log2(max(dot(dx, dx), dot(dy, dy))));
    a *= 1. + mip * .28;
    return sat((a - .42) / max(fwidth(a), 1e-3) + .5);
  }
  #define CLIP(y) if ((y) < uClip) discard;
`;

// ─── Instanced things ───────────────────────────────────────────────────────

const PLACE = /* glsl */`
  attribute vec4 iPlace;   // x, y, z, scale
  attribute vec4 iTurn;    // yaw, tilt x, tilt z, seed
  attribute float iId;
  attribute float aAo;
  vec3 turn(vec3 p) {
    float c = cos(iTurn.x), s = sin(iTurn.x);
    p.xz = vec2(c * p.x + s * p.z, -s * p.x + c * p.z);
    vec2 a = vec2(cos(iTurn.y), sin(iTurn.y)), b = vec2(cos(iTurn.z), sin(iTurn.z));
    p.yz = vec2(a.x * p.y - a.y * p.z, a.y * p.y + a.x * p.z);
    p.xy = vec2(b.x * p.x - b.y * p.y, b.y * p.x + b.x * p.y);
    return p;
  }
  // Gusts travel across the valley; each plant answers with its own flutter
  vec3 windAt(vec3 base) {
    float gust = texture2D(uNoise, base.xz * .012 - vec2(uTime * .021, uTime * .009)).r;
    gust = smoothstep(.28, .85, gust) * uWind;
    return vec3(gust, sin(uTime * 1.7 + base.x * .7 + base.z * .5) * (.25 + gust), gust * .4);
  }
`;

const INSTANCE_VERT = COMMON + PLACE + /* glsl */`
  varying vec3 vWorld, vNormal2, vLocal;
  varying vec2 vUv;
  varying float vAo;
  flat varying float vSeed, vId;
  void main() {
    vec3 p = position * iPlace.w, w;
    vec3 n = normal;
    vLocal = p;
    #if KIND == 1        // tree: trunk bends a little, branches bob
      vec3 g = windAt(iPlace.xyz);
      float h = p.y / 18., out_ = length(p.xz);
      p.xz += vec2(.85, .4) * (g.x * .55 + g.y * .10) * h * h;
      p.y += sin(uTime * 1.3 + out_ * 1.4 + atan(p.x, p.z) * 2. + iTurn.w * 20. + p.y) * .035 * out_ * (.25 + g.x);
      #ifdef LEAF
        p += .012 * (.3 + g.x) * sin(uTime * 5. + p.yzx * 7. + iTurn.w * 9.);
        n = normalize(mix(n, normalize(vec3(p.x, 1.1 + .25 * out_, p.z)), .72));
      #endif
    #elif KIND == 2      // ferns, grass and flowers: bend from the root
      vec3 g = windAt(iPlace.xyz);
      float k = p.y * p.y / (p.y + .25);
      p.xz += (vec2(.8, .35) * (g.x * .75 + .05) + vec2(.10, .16) * g.y + .05 * sin(uTime * 3.1 + iTurn.w * 40. + p.x * 9.)) * k * BEND;
    #endif
    w = turn(p) + iPlace.xyz;
    vNormal2 = turn(n); vWorld = w; vUv = uv; vAo = aAo; vSeed = iTurn.w; vId = iId;
    gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.);
  }
`;

const SHADOW_FRAG = /* glsl */`
  precision highp float;
  uniform sampler2D uMap;
  varying vec2 vUv;
  void main() {
    #ifdef CUTOUT
      if (texture2D(uMap, vUv).a < .4) discard;
    #endif
    gl_FragColor = vec4(1.);
  }
`;

const LEAF_FRAG = COMMON + LIGHTING + /* glsl */`
  uniform sampler2D uMap;
  uniform vec3 uTint;
  uniform float uHover, uThin;
  varying vec3 vWorld, vNormal2, vLocal;
  varying vec2 vUv;
  varying float vAo;
  flat varying float vSeed, vId;
  void main() {
    CLIP(vWorld.y)
    vec3 albedo; float a = 1.;
    #if LOOK == 0
      vec4 t = texture2D(uMap, vUv);
      a = coverage(t.a, vUv, 1024.);
      if (a < .02) discard;
      albedo = toLinear(t.rgb) * uTint;
    #elif LOOK == 1       // grass blades
      float dry = smoothstep(.55, .8, texture2D(uNoise, vWorld.xz * .05).b) * .6 + step(.88, h11(vSeed * 71. + floor(vUv.x * 15.))) * .5;
      albedo = mix(vec3(.050, .115, .016), vec3(.17, .145, .045), sat(dry)) * (.35 + 1.05 * vUv.y);
    #else                 // flowers
      vec3 petal = vSeed < .5 ? vec3(.80, .78, .86) : vSeed < .8 ? vec3(.36, .22, .78) : vec3(.86, .62, .10);
      albedo = vUv.x < .5 ? vec3(.05, .11, .02) : vUv.x < 1.5 ? petal * (.55 + .45 * vUv.y) : vec3(.75, .42, .03);
    #endif
    albedo *= mix(.72, 1.25, vSeed) * mix(vec3(1.), vec3(1.18, 1.02, .66), smoothstep(.55, 1., fract(vSeed * 7.3)));
    vec3 n = normalize(vNormal2);
    if (!gl_FrontFacing) n = mix(n, -n, .35), n = normalize(n);
    float rough = .6; soak(albedo, rough, uWet * .35);
    snowOn(albedo, rough, normalize(n + vec3(0, .5, 0)), vWorld, .8);
    float sun = shadowAt(vWorld, n, .12) * cloudShade(vWorld);
    vec3 c = shadeLeaf(albedo, n, vAo * vAo, sun, uThin, vWorld);
    vec3 v = normalize(uEye - vWorld);
    c += uSunColor * ggx(n, v, uSun, mix(.5, .3, uWet)) * sun * .55 * vAo;
    gl_FragColor = vec4(atmosphere(hover(c, vId, uHover), vWorld), a);
  }
`;

const BARK_FRAG = COMMON + LIGHTING + /* glsl */`
  uniform sampler2D uBark, uBarkN, uMoss;
  uniform float uHover;
  varying vec3 vWorld, vNormal2, vLocal;
  varying vec2 vUv;
  varying float vAo;
  flat varying float vSeed, vId;
  void main() {
    CLIP(vWorld.y)
    vec3 n = normalize(vNormal2);
    vec2 uv = vec2(atan(vLocal.x, vLocal.z) * .3183 + vSeed, vLocal.y * .42);
    vec2 gx = vec2(dFdx(vLocal.x + vLocal.z), dFdx(vLocal.y)) * .42, gy = vec2(dFdy(vLocal.x + vLocal.z), dFdy(vLocal.y)) * .42;
    vec4 b = textureGrad(uBark, uv, gx, gy);
    vec3 nn = bump(n, vWorld, vec2(vLocal.x + vLocal.z, vLocal.y), unpack(textureGrad(uBarkN, uv, gx, gy), 1.2));
    vec3 albedo = toLinear(b.rgb); albedo = mix(vec3(luma(albedo)), albedo, .45) * vec3(1.05, .95, .82) * (.35 + 1.1 * b.a);
    float moss = smoothstep(.56, .84, texture2D(uNoise, vec2(uv.x * .6, vLocal.y * .12) + vSeed).r + .20 * exp(-vLocal.y * .8) + .12 * n.y);
    albedo = mix(albedo, toLinear(texture2D(uMoss, uv * 1.4).rgb) * vec3(.42, .75, .16), moss * .85);
    float rough = .85; soak(albedo, rough, uWet * .8); snowOn(albedo, rough, n, vWorld, .8);
    float sun = shadowAt(vWorld, n, .06) * cloudShade(vWorld);
    vec3 c = shade(albedo, nn, rough, vAo * (.45 + .55 * smoothstep(-.2, 2.5, vLocal.y)), sun, vWorld);
    gl_FragColor = vec4(atmosphere(hover(c, vId, uHover), vWorld), 1.);
  }
`;

const ROCK_FRAG = COMMON + LIGHTING + /* glsl */`
  uniform sampler2D uMap, uMapN, uRock, uRockN, uMoss;
  uniform float uMossy;
  varying vec3 vWorld, vNormal2, vLocal;
  varying vec2 vUv;
  varying float vAo;
  flat varying float vSeed, vId;
  void main() {
    CLIP(vWorld.y)
    vec3 n = normalize(vNormal2);
    vec3 base = toLinear(texture2D(uMap, vUv).rgb);
    vec3 nn = bump(n, vWorld, vUv, unpack(texture2D(uMapN, vUv), 1.15));
    // Close-up grain, so big rocks don't look stretched
    vec3 an = abs(n); vec2 duv = (an.y > max(an.x, an.z) ? vWorld.xz : an.x > an.z ? vWorld.zy : vWorld.xy) * .55;
    vec4 d = texture2D(uRock, duv);
    nn = normalize(nn + .45 * (bump(n, vWorld, duv, unpack(texture2D(uRockN, duv), 1.)) - n));
    vec3 grey = mix(vec3(luma(base)), base, .45) * vec3(1., .985, .95);
    vec3 albedo = mix(base, grey, uMossy) * mix(1., .45 + 1.15 * luma(d.rgb) * 1.6, .75);
    float h = texture2D(uNoise, vWorld.xz * .13).r * .55 + texture2D(uNoise, vWorld.xz * .9).g * .45;
    float moss = uMossy * smoothstep(.42, .72, nn.y * .55 + h * .55) * smoothstep(.12, .6, vWorld.y);
    albedo = mix(albedo, toLinear(texture2D(uMoss, vWorld.xz * .9).rgb) * vec3(.40, .74, .13), moss * .92);
    float rough = mix(.72, .95, moss);
    float splash = 1. - smoothstep(.04, .34 + .25 * h, vWorld.y);
    splash = max(splash, smoothstep(9., 4.5, abs(vWorld.x - 27.)) * smoothstep(-70., -76., vWorld.z) * .9);
    soak(albedo, rough, max(splash, uWet * .9)); snowOn(albedo, rough, nn, vWorld, 1. - splash);
    float sun = shadowAt(vWorld, n, .08) * cloudShade(vWorld);
    float ao = .45 + .55 * smoothstep(-.1, .9, vWorld.y - (vWorld.y - vLocal.y)) ;
    vec3 c = shade(albedo, nn, rough, ao * (.6 + .4 * d.a), sun, vWorld);
    gl_FragColor = vec4(atmosphere(c, vWorld), 1.);
  }
`;

// ─── Tree impostors: photographs of the full trees from eight sides ─────────

const IMPOSTOR_VERT = COMMON + PLACE + /* glsl */`
  attribute vec2 iKind;      // atlas row, full height in metres
  uniform vec3 uFace;        // where the cards turn to
  uniform float uSunward;    // 1 while drawing the shadow map
  varying vec3 vWorld, vRight, vFront;
  varying vec2 vUv, vCell;
  varying float vHeight;
  flat varying float vMix, vSeed, vId;
  void main() {
    vec3 to = mix(uFace - iPlace.xyz, uSun, uSunward); to.y = 0.; to = normalize(to);
    vec3 right = vec3(to.z, 0., -to.x);
    float size = iKind.y * iPlace.w;
    vec3 g = windAt(iPlace.xyz);
    float h = position.y;
    vec3 p = right * position.x * size * .5 + vec3(0., h * size - .005 * size, 0.);
    p.xz += vec2(.85, .4) * (g.x * .55 + g.y * .10) * h * h * min(size * .055, 1.);
    p.xz += iTurn.zy * vec2(-1., 1.) * p.y;
    float view = (atan(to.x, to.z) - iTurn.x) * 1.27324;     // eighths of a turn
    float a = floor(view); vMix = smoothstep(.3, .7, view - a);
    float col = mod(a, 8.);
    vUv = vec2((position.x + .5) * .125, (3. - iKind.x + position.y) * .25);
    vCell = vec2(col, mod(col + 1., 8.)) * .125;
    vWorld = p + iPlace.xyz; vRight = right; vFront = to; vHeight = h; vSeed = iTurn.w; vId = iId;
    gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.);
  }
`;

const IMPOSTOR_SHADOW = /* glsl */`
  precision highp float;
  uniform sampler2D uMap;
  varying vec2 vUv, vCell;
  void main() { if (texture2D(uMap, vUv + vec2(vCell.x, 0.)).a < .35) discard; gl_FragColor = vec4(1.); }
`;

const IMPOSTOR_FRAG = COMMON + LIGHTING + /* glsl */`
  uniform sampler2D uMap, uMapN;
  uniform float uHover;
  varying vec3 vWorld, vRight, vFront;
  varying vec2 vUv, vCell;
  varying float vHeight;
  flat varying float vMix, vSeed, vId;
  void main() {
    CLIP(vWorld.y)
    vec2 a = vUv + vec2(vCell.x, 0.), b = vUv + vec2(vCell.y, 0.);
    vec4 t = mix(texture2D(uMap, a), texture2D(uMap, b), vMix);
    float cover = coverage(t.a, vUv, 2560.);
    if (cover < .02) discard;
    vec3 q = mix(texture2D(uMapN, a).rgb, texture2D(uMapN, b).rgb, vMix);
    vec2 m = q.xy * 2. - 1.;
    vec3 n = normalize(vRight * m.x + vec3(0., 1., 0.) * (m.y + .25) + vFront * sqrt(max(1. - dot(m, m), .04)));
    vec3 albedo = toLinear(t.rgb);
    float leaf = smoothstep(-.02, .04, t.g - t.r);
    albedo *= mix(vec3(.8), vec3(.62, .92, .55), leaf) * mix(.7, 1.3, vSeed) * mix(vec3(1.), vec3(1.2, 1.02, .6), leaf * smoothstep(.6, 1., fract(vSeed * 7.3)));
    float ao = q.b * q.b * mix(.45, 1., vHeight), rough = .7;
    soak(albedo, rough, uWet * .35); snowOn(albedo, rough, normalize(n + vec3(0., .35, 0.)), vWorld, .75);
    float sun = shadowAt(vWorld, vec3(0.), 2.2) * cloudShade(vWorld) * (.25 + .75 * q.b);
    vec3 c = mix(shade(albedo, n, rough, ao, sun, vWorld), shadeLeaf(albedo, n, ao, sun, .30 * q.b, vWorld), leaf);
    gl_FragColor = vec4(atmosphere(hover(c, vId, uHover), vWorld), cover);
  }
`;

// ─── Terrain and mountains ──────────────────────────────────────────────────

const TERRAIN_VERT = COMMON + /* glsl */`
  attribute float aShore;
  varying vec3 vWorld, vNormal2;
  varying float vShore;
  void main() { vWorld = position; vNormal2 = normal; vShore = aShore; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }
`;

const TERRAIN_FRAG = COMMON + LIGHTING + /* glsl */`
  uniform sampler2D uFloor, uFloorN, uMoss, uMossN, uPebbles, uPebblesN, uRock, uRockN, uWaves;
  varying vec3 vWorld, vNormal2;
  varying float vShore;

  // Two scales mixed by noise, so tiles never line up into a pattern
  vec4 ground(sampler2D t, vec2 p, float k) { return mix(texture2D(t, p), texture2D(t, p.yx * .37 + .31), k); }

  void main() {
    CLIP(vWorld.y)
    vec3 n = normalize(vNormal2); vec2 p = vWorld.xz;
    vec4 z = texture2D(uNoise, p * .031), zz = texture2D(uNoise, p * .23);
    float k = smoothstep(.35, .65, zz.b) * .8;

    vec4 leaves = ground(uFloor, p * .42, k), moss = ground(uMoss, p * .5, k), stone = ground(uPebbles, p * .55, k * .5);
    vec3 an = abs(n); vec2 side = an.x > an.z ? vWorld.zy : vWorld.xy;
    vec4 cliff = mix(texture2D(uRock, side * .22), texture2D(uRock, side.yx * .071), .45);

    // Taller parts of each layer poke through its neighbour
    float wStone = smoothstep(1.5, .1, vShore + (zz.r - .5) * 1.8) * 1.3 + stone.a * .5 - .25;
    float wMoss = smoothstep(.40, .66, z.r * .7 + zz.g * .3 + .12 * smoothstep(9., 1., vShore)) + moss.a * .35;
    float wLeaf = .55 + leaves.a * .5;
    float wRock = smoothstep(.80, .58, n.y) * 3.2 + cliff.a * .3 - .2;
    float top = max(max(wStone, wMoss), max(wLeaf, wRock)) - .22;
    vec4 mixW = max(vec4(wStone, wMoss, wLeaf, wRock) - top, 0.); mixW /= dot(mixW, vec4(1.));

    vec3 mossC = toLinear(moss.rgb); mossC = mix(vec3(luma(mossC)), mossC, .7) * vec3(.42, .80, .14) * 1.1;
    vec3 leafC = toLinear(leaves.rgb) * vec3(1.15, .95, .75);
    vec3 rockC = toLinear(cliff.rgb); rockC = mix(vec3(luma(rockC)), rockC, .4) * vec3(.80, .78, .74);
    rockC = mix(rockC, mossC * .8, smoothstep(.45, .75, z.g + n.y * .3) * .7);
    vec3 albedo = toLinear(stone.rgb) * .85 * mixW.x + mossC * mixW.y + leafC * mixW.z + rockC * mixW.w;
    vec4 nm = texture2D(uPebblesN, p * .55) * mixW.x + texture2D(uMossN, p * .5) * mixW.y + texture2D(uFloorN, p * .42) * mixW.z;
    vec2 nuv = p * .5;
    if (mixW.w > .5) { nm = texture2D(uRockN, side * .22); nuv = side; }
    else nm += vec4(.5, .5, .8, 0.) * mixW.w;
    vec3 nn = bump(n, vWorld, nuv, unpack(nm, 1.1));
    float rough = mix(.92, nm.b, .6), cavity = .55 + .45 * dot(mixW, vec4(stone.a, moss.a, leaves.a, cliff.a));

    float shoreWet = 1. - smoothstep(.02, .30 + .2 * zz.r, vWorld.y);
    shoreWet = max(shoreWet, smoothstep(9., 5., abs(vWorld.x - 27.)) * smoothstep(-72., -78., vWorld.z) * .9);
    soak(albedo, rough, max(shoreWet, uWet * (.55 + .45 * smoothstep(.5, .7, zz.a))));
    snowOn(albedo, rough, nn, vWorld, 1. - shoreWet);

    float sun = shadowAt(vWorld, n, .04) * cloudShade(vWorld);
    float under = smoothstep(.02, -.12, vWorld.y);
    vec3 light = under < .5 ? shade(albedo, nn, rough, cavity * .85, sun, vWorld) : albedo * (uSunColor * sat(dot(nn, uSun) + .15) * sun * .3 + skyLight(nn) * cavity);
    if (under > 0.) {   // light focused by the waves onto the river bed
      vec2 q = p * .16; float t = uTime * .035;
      float c1 = texture2D(uWaves, q + vec2(t, t * .7)).b, c2 = texture2D(uWaves, q * 1.31 - vec2(t * .8, -t)).b;
      float caustic = pow(1. - abs(c1 - c2) * 2.6, 9.);
      light += albedo * uSunColor * sun * under * max(caustic, 0.) * .42 * exp(vWorld.y * .8);
    }
    gl_FragColor = vec4(atmosphere(light, vWorld), 1.);
  }
`;

const MOUNTAIN_FRAG = COMMON + LIGHTING + /* glsl */`
  varying vec3 vWorld, vNormal2;
  varying float vShore;
  void main() {
    vec3 n = normalize(vNormal2);
    float a = texture2D(uNoise, vWorld.xz * .0031).r, b = texture2D(uNoise, vWorld.xz * .019).g, c = texture2D(uNoise, vWorld.xz * .11).b;
    float line = vWorld.y + (a - .5) * 120. + (b - .5) * 60.;
    vec3 forest = vec3(.020, .038, .016) * (.45 + 1.1 * c * b * 2.);
    vec3 rock = vec3(.105, .10, .10) * (.55 + .9 * b);
    vec3 albedo = mix(forest, rock, smoothstep(150., 230., line + (1. - n.y) * 190.));
    float snow = smoothstep(265., 345., line) * smoothstep(.42, .66, n.y + (b - .5) * .35);
    albedo = mix(albedo, vec3(.80, .85, .94), max(snow, uSnow * .75 * smoothstep(.5, .8, n.y)));
    n = normalize(n + vec3(b - .5, 0., c - .5) * .7);
    vec3 col = albedo * (uSunColor * sat(dot(n, uSun) * .9 + .1) * .3183 * cloudShade(vWorld * .4) + skyLight(n));
    gl_FragColor = vec4(atmosphere(col, vWorld), 1.);
  }
`;

// ─── Sky ────────────────────────────────────────────────────────────────────

const SKY_VERT = /* glsl */`
  varying vec3 vDir;
  void main() {
    vDir = position;
    vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.);
    gl_Position = p.xyww;
  }
`;

const SKY_FRAG = COMMON + LIGHTING + /* glsl */`
  varying vec3 vDir;
  float cloudField(vec2 p) {
    float t = uTime * .0011;
    float v = texture2D(uNoise, p * .11 + t).r * .52 + texture2D(uNoise, p * .27 - t * .6).g * .26;
    return v + texture2D(uNoise, p * .71 + t * 1.7).b * .15 + texture2D(uNoise, p * 1.9).a * .07;
  }
  void main() {
    vec3 d = normalize(vDir); float y = max(d.y, 0.), s = dot(d, uSun);
    vec3 c = mix(uSkyLow, uSkyTop, 1. - exp(-y * 4.2));
    c += uSunColor * (phase(s, .82) * .040 + phase(s, .35) * .030) * (1. - .7 * uWet);

    // Sun disc, or a cratered moon at night
    float day = 1. - uNight, clear = 1. - max(smoothstep(0., .6, uWet), uSnow * .9);
    c += uSunColor * smoothstep(.99985, .99995, s) * 14. * day * clear;
    float r = length(d - uSun) / .034;
    if (uNight > 0. && r < 1.) {
      vec2 q = (d - uSun).xy * 9.;
      float mare = .55 + .75 * texture2D(uNoise, q + .3).r - .25 * texture2D(uNoise, q * 3.).g;
      c = mix(c, vec3(1.5, 1.55, 1.6) * mare * sqrt(1. - r * r * .8), uNight * clear * smoothstep(1., .94, r));
    }
    if (uNight > 0. && y > .02) {
      vec2 g = d.xz / (d.y + .35) * 170.; float h = h21(floor(g));
      float star = step(.992, h) * smoothstep(.45, .0, length(fract(g) - .5));
      float way = smoothstep(.55, .0, abs(dot(d, normalize(vec3(.75, -.42, .5))))) * texture2D(uNoise, d.xz * .7).r;
      c += (star * (.35 + h11(h * 911.) * 1.6) * (.7 + .3 * sin(uTime * 2. + h * 900.)) + way * way * vec3(.030, .034, .055)) * uNight * clear * smoothstep(.02, .3, y);
    }

    // Two samples toward the sun give the clouds lit rims and shaded bellies
    if (d.y > .01) {
      vec2 p = d.xz / (d.y + .10); vec2 to = normalize(uSun.xz - d.xz * .6) * .16;
      float cover = mix(.50, .24, max(uWet, uSnow)), v = cloudField(p);
      float a = smoothstep(cover, cover + .24, v), thick = smoothstep(cover, cover + .42, cloudField(p + to));
      vec3 lit = uSunColor * (.10 + phase(s, .7) * .34) * exp(-thick * 2.1) + mix(uSkyTop, uSkyLow, .45) * 1.05;
      lit = mix(lit, vec3(luma(uSkyLow)) * vec3(.42, .46, .52), max(uWet, uSnow * .6) * .8);
      c = mix(c, lit, a * .92 * smoothstep(.01, .16, d.y));
    }
    c = mix(c, c * vec3(1.5, .35, .15) + vec3(.16, .02, .0), uApoc);
    c += flashLight(uEye + d * 60., -d) * .10;
    // Meet the fog at the horizon
    gl_FragColor = vec4(mix(fogColor(d), c, smoothstep(-.01, .11, d.y / max(uFog, .4))), 1.);
  }
`;

// ─── Water ──────────────────────────────────────────────────────────────────

const WATER_VERT = COMMON + /* glsl */`
  attribute vec4 aFlow;      // direction, roughness, speed
  uniform mat4 uMirror;
  varying vec3 vWorld;
  varying vec4 vFlow, vMirror;
  void main() {
    vWorld = position; vFlow = aFlow; vMirror = uMirror * vec4(position, 1.);
    gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.);
  }
`;

const WATER_FRAG = COMMON + LIGHTING + /* glsl */`
  uniform sampler2D uWaves, uScene, uReflect;
  uniform highp sampler2D uDepth;
  uniform mat4 uUnproject;
  uniform vec2 uResolution;
  varying vec3 vWorld;
  varying vec4 vFlow, vMirror;

  vec3 sceneAt(vec2 uv) {
    vec4 q = uUnproject * vec4(vec3(uv, texture2D(uDepth, uv).r) * 2. - 1., 1.);
    return q.xyz / q.w;
  }
  // Rings from raindrops
  vec2 rings(vec2 p) {
    vec2 sum = vec2(0.);
    for (int i = 0; i < 3; i++) {
      vec2 q = p * (1.7 + float(i) * .8) + float(i) * 7.3, c = floor(q), f = fract(q) - .5;
      float h = h21(c + float(i) * 31.), t = fract(uTime * (.9 + h) + h * 9.);
      vec2 o = f - (vec2(h, h11(h * 77.)) - .5) * .5; float d = length(o);
      sum += o / max(d, .01) * sin((d - t * .42) * 60.) * exp(-pow((d - t * .42) * 16., 2.)) * (1. - t);
    }
    return sum;
  }

  void main() {
    if (abs(vWorld.y) > .5) discard;
    vec2 screen = gl_FragCoord.xy / uResolution, p = vWorld.xz;
    vec3 toEye = uEye - vWorld; float dist = length(toEye); vec3 v = toEye / dist;

    // Texture carried downstream: two copies, each reset while it is invisible
    vec2 dir = normalize(vFlow.xy); float rough = vFlow.z, speed = (.35 + rough * .9) * vFlow.w;
    float t = uTime * .30, a = fract(t), b = fract(t + .5), blend = abs(a * 2. - 1.);
    vec2 side = vec2(dir.y, -dir.x), q = vec2(dot(p, side), dot(p, dir));
    vec2 qa = p - dir * speed * (a - .5) * 3.3, qb = p - dir * speed * (b - .5) * 3.3 + 5.7;
    vec3 wa = texture2D(uWaves, qa * .17).xyz * .62 + texture2D(uWaves, qa.yx * .47 + .2).xyz * .38;
    vec3 wb = texture2D(uWaves, qb * .17).xyz * .62 + texture2D(uWaves, qb.yx * .47 + .2).xyz * .38;
    vec3 wv = mix(wa, wb, blend);
    vec2 slope = (wv.xy * 2. - 1.) * (.13 + .50 * rough) + (texture2D(uWaves, p * .041 + uTime * .006).xy * 2. - 1.) * .05;
    if (uWet > .01) slope += rings(p) * .22 * uWet * smoothstep(34., 6., dist);
    slope *= mix(1., .45, smoothstep(15., 70., dist));
    vec3 n = normalize(vec3(slope.x, 1., slope.y));

    // What lies below, bent by the surface
    float direct = max(0., dot(sceneAt(screen) - vWorld, -v));
    vec2 bent = screen + n.xz * vec2(.055, .09) * min(direct, 1.6) / (1. + dist * .09);
    vec3 bed = sceneAt(bent);
    if (bed.y > .03) { bent = screen; bed = sceneAt(screen); }
    float thick = max(0., dot(bed - vWorld, -v)), deep = max(0., -bed.y);
    vec3 through = exp(-min(thick, 14.) * vec3(.62, .25, .20) * .85);
    float sun = shadowAt(vWorld, vec3(0., 1., 0.), 0.) * cloudShade(vWorld);
    vec3 murk = vec3(.012, .050, .043) * (skyLight(vec3(0., 1., 0.)) * 1.6 + uSunColor * sun * .20);
    vec3 below = texture2D(uScene, bent).rgb * through + murk * (1. - through);

    // Mirror image, stretched downward like real reflections on ripples
    vec2 m = vMirror.xy / vMirror.w * .5 + .5;
    vec2 push = n.xz * vec2(.16, .34) / (1. + dist * .035);
    vec3 above = texture2D(uReflect, clamp(m + push, .002, .998)).rgb * .6 + texture2D(uReflect, clamp(m + push * 1.7, .002, .998)).rgb * .4;
    float fres = .02 + .98 * pow(1. - sat(dot(n, v)), 5.);
    vec3 c = mix(below, above, fres);
    float gloss = mix(.10, .22, max(rough, smoothstep(10., 80., dist)));
    c += uSunColor * ggx(n, v, uSun, gloss) * sun * .8 * (1. - uWet) * (1. - .8 * uSnow);

    // Foam: around rocks and banks, in fast water, and drifting in threads
    float fa = texture2D(uNoise, qa * .55).g * .55 + texture2D(uNoise, qa * 1.7).b * .45;
    float fb = texture2D(uNoise, qb * .55).g * .55 + texture2D(uNoise, qb * 1.7).b * .45;
    float f = mix(fa, fb, blend);
    float edge = smoothstep(.13, .0, deep + thick * .035) * (.18 + rough) * smoothstep(.46, .66, f);
    float churn = rough * smoothstep(1.02 - rough * .66, 1.22 - rough * .56, f + .12);
    float thread = smoothstep(.60, .70, f) * smoothstep(.52, .75, texture2D(uNoise, vec2(q.x * .12, q.y * .02 - uTime * .010)).r) * .05;
    float foam = sat(edge * .75 + churn + thread);
    foam = max(foam, smoothstep(9., 2., distance(vec3(p.x, 0., p.y), vec3(27., 0., -77.4))) * (.45 + .55 * smoothstep(.3, .6, f)));
    foam *= .35 + .65 * smoothstep(.30, .62, mix(texture2D(uNoise, qa * 3.7).a, texture2D(uNoise, qb * 3.7).a, blend) + foam * .25);
    vec3 foamC = vec3(.78, .82, .82) * (uSunColor * sun * .26 + skyLight(vec3(0., 1., 0.)) * 1.05);
    c = mix(c, foamC, foam * .88);
    c += vec3(.4) * flashLight(vWorld, n) * .25;
    c = atmosphere(c, vWorld);
    gl_FragColor = vec4(mix(texture2D(uScene, screen).rgb, c, smoothstep(.0, .05, direct)), 1.);
  }
`;

const FALLS_FRAG = COMMON + LIGHTING + /* glsl */`
  varying vec3 vWorld, vNormal2;
  varying vec2 vUv;
  void main() {
    float v = vUv.y, fall = pow(v, .62);
    // Strands fall faster the further they have dropped
    vec2 q = vec2(vUv.x * 2.2, fall * 1.15 - uTime * .30);
    float s = texture2D(uNoise, q * vec2(1.6, .22)).r * .5 + texture2D(uNoise, q * vec2(5.5, .42) + .4).g * .32 + texture2D(uNoise, q * vec2(13., 1.1)).b * .18;
    float fine = texture2D(uNoise, vec2(vUv.x * 21., fall * 1.7 - uTime * .42)).a * .6 + texture2D(uNoise, vec2(vUv.x * 9., fall * 3.1 - uTime * .55)).b * .4;
    float veil = smoothstep(.30, .74, s * .72 + fine * .34 + .16 * smoothstep(.1, .0, v) + .08 * v);
    float side = smoothstep(.0, .10, vUv.x + (s - .5) * .14) * smoothstep(1., .90, vUv.x + (s - .5) * .14);
    float a = side * mix(.42, .98, veil) * smoothstep(1., .93, v) * smoothstep(.0, .02, v);
    float sun = shadowAt(vWorld, vec3(0., 0., 1.), .5) * cloudShade(vWorld);
    vec3 view = normalize(uEye - vWorld);
    vec3 light = skyLight(vec3(0., .55, .8)) * 1.25 + uSunColor * sun * (.16 + phase(dot(-view, uSun), .45) * 1.2);
    vec3 c = mix(vec3(.13, .24, .25), vec3(.92, .95, .96), veil * veil) * light + vec3(.5) * flashLight(vWorld, view);
    gl_FragColor = vec4(atmosphere(c, vWorld), a);
  }
`;

const FALLS_VERT = COMMON + /* glsl */`
  varying vec3 vWorld, vNormal2;
  varying vec2 vUv;
  void main() { vUv = uv; vNormal2 = normal; vWorld = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }
`;

// ─── Mist, floating particles, birds ────────────────────────────────────────

const MIST_VERT = COMMON + /* glsl */`
  attribute vec4 iPlace;     // x, y, z, size
  attribute vec4 iMist;      // seed, kind (0 spray, 1 river mist), width stretch, strength
  varying vec2 vUv;
  varying vec3 vWorld;
  varying float vFade, vSeedM;
  void main() {
    float seed = iMist.x, life = fract(uTime * mix(.10, .013, iMist.y) + seed);
    vec3 c = iPlace.xyz; float size = iPlace.w;
    if (iMist.y < .5) { c += vec3((seed - .5) * 2., life * 4.5, life * 5.) ; size *= .55 + life * 1.3; }
    else c += vec3(life * 9. - 4.5, sin(uTime * .1 + seed * 9.) * .15, life * 3.);
    vec3 to = normalize(uEye - c), r = normalize(cross(vec3(0., 1., 0.), to)), u = cross(to, r);
    vWorld = c + (r * position.x * iMist.z + u * position.y) * size;
    vUv = position.xy + .5; vSeedM = seed;
    vFade = sin(life * 3.1416) * iMist.w;
    gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.);
  }
`;

const MIST_FRAG = COMMON + LIGHTING + /* glsl */`
  uniform highp sampler2D uDepth;
  uniform mat4 uUnproject;
  uniform vec2 uResolution;
  varying vec2 vUv;
  varying vec3 vWorld;
  varying float vFade, vSeedM;
  void main() {
    vec2 s = gl_FragCoord.xy / uResolution;
    vec4 q = uUnproject * vec4(vec3(s, texture2D(uDepth, s).r) * 2. - 1., 1.);
    float d = distance(vWorld, uEye), gap = distance(q.xyz / q.w, uEye) - d;
    float n = texture2D(uNoise, vUv * .33 + vSeedM * 7. + uTime * .006).r * .6 + texture2D(uNoise, vUv * .9 - vSeedM + uTime * .011).g * .4;
    float r = length(vUv - .5) * 2.;
    float a = smoothstep(1., .15, r) * smoothstep(.28, .75, n) * vFade * smoothstep(0., 1.6, gap) * smoothstep(3., 12., d);
    float sun = shadowAt(vWorld, vec3(0.), .5);
    vec3 v = normalize(vWorld - uEye);
    vec3 c = skyLight(vec3(0., .8, .3)) * .95 + uSunColor * (.03 + phase(dot(v, uSun), .55) * .75) * mix(.35, 1., sun);
    gl_FragColor = vec4(atmosphere(c, vWorld), a);
  }
`;

const MOTE_VERT = COMMON + /* glsl */`
  attribute vec4 aSeed;
  uniform float uScale;
  varying float vGlow, vKind;
  varying vec3 vWorld;
  void main() {
    // kind 0: pollen in the sun, or embers. kind 1: fireflies, only at night
    vKind = step(.72, aSeed.w);
    vec3 drift = vec3(sin(uTime * .21 + aSeed.x * 40.), sin(uTime * .33 + aSeed.y * 40.) * .5, cos(uTime * .17 + aSeed.z * 40.));
    vWorld = position + drift * mix(1.1, 1.8, vKind);
    vWorld.y += uApoc * mod(uTime * (.8 + aSeed.x) + aSeed.y * 9., 9.);
    float blink = smoothstep(.25, 1., sin(uTime * (.9 + aSeed.x) + aSeed.y * 40.));
    vGlow = vKind > .5 ? blink * uNight * (1. - uWet) * (1. + uPulse) : (1. - uNight * .92) * (1. - uWet) * (.35 + .65 * aSeed.z);
    vec4 v = viewMatrix * vec4(vWorld, 1.);
    gl_Position = projectionMatrix * v;
    float size = mix(.011 + .012 * aSeed.x + uApoc * .03, .13, vKind);
    gl_PointSize = vGlow < .01 ? 0. : clamp(uScale * size / -v.z, 1.5, 34.);
  }
`;

const MOTE_FRAG = COMMON + LIGHTING + /* glsl */`
  varying float vGlow, vKind;
  varying vec3 vWorld;
  void main() {
    float r = length(gl_PointCoord - .5) * 2.; if (r > 1.) discard;
    vec3 v = normalize(vWorld - uEye);
    vec3 pollen = uSunColor * (phase(dot(v, uSun), .6) * .85 + .015) * mix(.12, 1., shadowAt(vWorld, vec3(0.), .1)) * smoothstep(1., .1, r);
    pollen = mix(pollen, vec3(5., 1.1, .15) * smoothstep(1., .2, r), uApoc);
    vec3 fly = vec3(1.15, 1.35, .22) * (exp(-r * r * 26.) * 9. + exp(-r * r * 4.) * .30 * (1. - r));
    gl_FragColor = vec4(mix(pollen, fly, vKind) * vGlow, 1.);
  }
`;

const BIRD_VERT = COMMON + /* glsl */`
  attribute vec4 iPlace;     // formation offset, seed
  varying vec3 vWorld;
  void main() {
    float t = uTime * .021 + .30, a = t * 6.283;
    vec3 c = vec3(18. + cos(a) * 95., 52. + sin(a * 2.) * 5., -165. + sin(a) * 45.);
    vec3 f = normalize(vec3(-sin(a) * 95., 0., cos(a) * 45.)), r = vec3(f.z, 0., -f.x);
    float flap = sin(uTime * (6.5 + iPlace.w) + iPlace.w * 20.) * smoothstep(-.5, .4, sin(uTime * .5 + iPlace.w * 9.));
    vec3 p = position; p.y += abs(p.x) * flap * .55;
    vWorld = c + r * (p.x + iPlace.x) + vec3(0., p.y + iPlace.y, 0.) + f * (p.z + iPlace.z);
    gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.);
  }
`;
const BIRD_FRAG = COMMON + LIGHTING + /* glsl */`
  varying vec3 vWorld;
  void main() { gl_FragColor = vec4(atmosphere(uSkyTop * .10, vWorld), (1. - uNight) * (1. - uWet)); }
`;

// Sun shafts and contact shadows go on before depth of field and bloom
const COMBINE_FRAG = COMMON + /* glsl */`
  uniform sampler2D uScene, uShafts;
  uniform mat4 uUnproject;
  varying vec2 vUv;
  void main() {
    vec4 q = uUnproject * vec4(vUv * 2. - 1., 1., 1.); vec3 dir = normalize(q.xyz / q.w - uEye);
    vec3 s = texture2D(uShafts, vUv).rgb, c = texture2D(uScene, vUv).rgb;
    float a = dot(dir, uSun);
    c *= mix(1., s.g, .72);
    c += mix(vec3(luma(uSunColor)), uSunColor, .92) * s.r * (phase(a, .72) * .115 + phase(a, .25) * .30) * (1. - .8 * uWet) * (1. + .5 * uPulse);
    gl_FragColor = vec4(c, s.b);
  }
`;

export const SHADERS = {
  INSTANCE_VERT, SHADOW_FRAG, LEAF_FRAG, BARK_FRAG, ROCK_FRAG, IMPOSTOR_VERT, IMPOSTOR_SHADOW, IMPOSTOR_FRAG,
  TERRAIN_VERT, TERRAIN_FRAG, MOUNTAIN_FRAG, SKY_VERT, SKY_FRAG, WATER_VERT, WATER_FRAG, FALLS_VERT, FALLS_FRAG,
  MIST_VERT, MIST_FRAG, MOTE_VERT, MOTE_FRAG, BIRD_VERT, BIRD_FRAG,
  COMBINE_FRAG,
};
