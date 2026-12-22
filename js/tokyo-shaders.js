// tokyo-shaders.js — GLSL for the Tokyo alley
//
// How the signs light the street was worked out in Blender (path traced) and is
// stored in two ways: light maps for walls and ground, and a value on every corner
// of everything else. A small 3D grid holds the light in the air, which colours the
// haze, steam, rain and people, and tells surfaces where their light comes from.
// Materials output linear HDR light; stage.js adds bloom and maps it to the screen.

import { COMMON } from './stage-shaders.js';

const AIR = /* glsl */`
  precision highp sampler3D;
  precision highp sampler2DArray;
  uniform float uNeon, uFlicker, uTrain, uSignGain, uSunward, uHover;
  uniform sampler3D uAir, uAirDir;       // rgb light + open sky; direction it comes from
  uniform vec3 uAirLow, uAirHigh;
  uniform samplerCube uEnv;
  uniform float uHasEnv;
  uniform vec4 uBlast[3];                // shock waves: centre x and z, radius, strength

  vec3 unlog(vec3 e) { return (exp2(clamp(e, 0., 1.) * 12.5510) - 1.) * .002; }
  float unlog(float e) { return (exp2(sat(e) * 12.5510) - 1.) * .002; }
  vec3 airAt(vec3 w) { return clamp((w - uAirLow) / (uAirHigh - uAirLow), .004, .996); }
  const vec3 PINK = vec3(1.35, .30, .75);

  // Sky seen through the gap between the roofs
  vec3 skyLight(vec3 n) { return mix(uSkyLow, uSkyTop, sat(n.y * .5 + .5)); }
  vec3 flashLight(vec3 w, vec3 n, float open) {
    vec3 v = uFlash.xyz - w; float d = length(v);
    vec3 l = mix(vec3(.62, .75, 1.), vec3(1., .36, .10), uApoc) * uFlash.w * (.25 + .75 * open) * (.35 + .65 * sat(dot(n, v / d))) / (1. + d * d * .006);
    for (int i = 0; i < 3; i++) {
      float r = length(w - vec3(uBlast[i].x, 0., uBlast[i].y)) - uBlast[i].z;
      l += vec3(1., .30, .06) * uBlast[i].w * exp(-r * r * (r > 0. ? 5. : .5));      // sharp front, fading trail
    }
    return l;
  }

`;

const LIGHT = AIR + /* glsl */`
  float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
  float sunAt(vec3 w, vec3 n) {
    if (uSunColor.r + uSunColor.g < .02) return 0.;
    vec3 p = (uShadowMatrix * vec4(w + n * .035, 1.)).xyz * .5 + .5;
    if (any(lessThan(p, vec3(.002))) || any(greaterThan(p, vec3(.998)))) return 1.;
    float a = ign(gl_FragCoord.xy) * 6.283, sum = 0., r, t;
    #pragma unroll_loop_start
    for (int i = 0; i < 5; i++) {
      r = sqrt((float(UNROLLED_LOOP_INDEX) + .5) / 5.) * 1.6 / 4096.; t = a + float(UNROLLED_LOOP_INDEX) * 2.4;
      sum += texture(uShadow, vec3(p.xy + vec2(cos(t), sin(t)) * r, p.z - .0004));
    }
    #pragma unroll_loop_end
    return sum / 5.;
  }

  float ggx(vec3 n, vec3 v, vec3 l, float rough) {
    vec3 h = normalize(v + l);
    float a = rough * rough, a2 = a * a, nh = sat(dot(n, h)), nl = sat(dot(n, l)), nv = sat(dot(n, v)) + 1e-3, vh = sat(dot(v, h));
    float d = nh * nh * (a2 - 1.) + 1., k = a * .5, vis = .25 / ((nl * (1. - k) + k) * (nv * (1. - k) + k));
    return a2 / (3.1416 * d * d) * vis * (.04 + .96 * pow(1. - vh, 5.)) * nl;
  }

  // City haze: hides the far towers, glows low down
  vec3 hazeAt(vec3 dir) { return mix(uHaze, uSkyTop, smoothstep(.0, .75, dir.y)) + uSunColor * (phase(dot(dir, uSun), .6) * .10); }
  vec3 atmosphere(vec3 c, vec3 w) {
    vec3 v = w - uEye; float d = length(v), f = 1. - exp(-max(d - 6., 0.) * .0052 * uFog);
    return mix(c, hazeAt(v / max(d, .01)), f);
  }

  // Tangent-free normal mapping
  vec3 bump(vec3 n, vec3 w, vec2 uv, vec3 t) {
    vec3 q0 = dFdx(w), q1 = dFdy(w); vec2 s0 = dFdx(uv), s1 = dFdy(uv);
    vec3 p1 = cross(q1, n), p0 = cross(n, q0);
    vec3 T = p1 * s0.x + p0 * s1.x, B = p1 * s0.y + p0 * s1.y;
    float k = inversesqrt(max(max(dot(T, T), dot(B, B)), 1e-16));
    return normalize(T * t.x * k + B * t.y * k + n * t.z);
  }

  // The street seen from its middle, corrected for where the surface really is
  vec3 around(vec3 w, vec3 r, float rough) {
    const vec3 middle = vec3(0., 1.9, -9.);
    vec3 far = (mix(vec3(-2.7, -.02, -60.), vec3(2.7, 26., 10.), step(0., r)) - w) / (r + sign(r) * 1e-4 + 1e-6);
    float t = max(min(far.x, min(far.y, far.z)), .05);
    return textureLod(uEnv, w + r * t - middle, sqrt(rough) * 6.5).rgb * uHasEnv;
  }
`;

// ─── The street ─────────────────────────────────────────────────────────────

const STREET_VERT = COMMON + /* glsl */`
  attribute vec4 aMat;       // layer, roughness, metal, kind
  attribute vec4 aTint;      // colour, sign number
  attribute float aSway;
  #ifdef WALLS
    attribute vec2 aLightUv;
    varying vec2 vLightUv;
  #else
    attribute vec4 aLight, aLight2;
    varying vec4 vLight; varying vec2 vLight2;
  #endif
  uniform sampler2D uState;  // per sign: brightness, standing
  varying vec3 vWorld, vNormal2, vTint;
  varying vec2 vUv;
  flat varying vec4 vMat;
  flat varying float vPower, vId;
  void main() {
    vec3 w = position;
    float id = floor(aTint.a * 255. + .5);
    vec2 state = texelFetch(uState, ivec2(int(id), 0), 0).rg;
    float gust = texture2D(uNoise, vec2(w.x * .05 - uTime * .05, w.z * .05 + uTime * .03)).r;
    float swing = sin(uTime * 1.6 + w.z * 1.7 + w.x * 2.1) * (.012 + .05 * gust * uWind);
    w.x += swing * aSway; w.z += sin(uTime * 1.15 + w.z * 1.3) * .035 * gust * uWind * aSway;
    vWorld = w; vNormal2 = normal; vTint = aTint.rgb * 2.; vUv = uv; vMat = vec4(aMat.x, aMat.y / 255., aMat.z / 255., aMat.w);
    vPower = state.r; vId = id;
    #ifdef WALLS
      vLightUv = aLightUv;
    #else
      vLight = aLight; vLight2 = aLight2.xy;
    #endif
    gl_Position = state.g < .5 && id > .5 ? vec4(2., 2., 2., 1.) : projectionMatrix * viewMatrix * vec4(w, 1.);
  }
`;

const STREET_FRAG = COMMON + LIGHT + /* glsl */`
  uniform sampler2DArray uSurface, uRelief;
  uniform sampler2D uSigns;
  uniform float uGlow;       // window light: brighter at night
  #ifdef WALLS
    uniform sampler2D uLight, uLight2, uMirrorImage;
    uniform mat4 uMirror;
    varying vec2 vLightUv;
  #else
    varying vec4 vLight; varying vec2 vLight2;
  #endif
  varying vec3 vWorld, vNormal2, vTint;
  varying vec2 vUv;
  flat varying vec4 vMat;
  flat varying float vPower, vId;

  // Behind the glass: a curtain, sometimes half open, and a dim room
  vec3 room(vec2 uv, vec3 n, vec3 v, float seed, float lit) {
    vec3 T = normalize(cross(vec3(0., 1., 0.), n)); vec3 d = vec3(dot(-v, T), dot(-v, vec3(0., 1., 0.)), max(dot(v, n), .05));
    float open = step(.45, h11(seed * 91.)) * (.35 + .5 * h11(seed * 37.));
    vec2 c = uv + d.xy / d.z * .10 * vec2(1., -1.);
    float fold = .72 + .28 * sin(c.x * 58. + sin(c.x * 13. + seed * 40.) * 2.2);
    vec2 b = uv + d.xy / d.z * 1.5 * vec2(1., -1.);
    vec3 cloth = mix(vec3(.95, .9, .8), vec3(h11(seed * 7.), h11(seed * 11.), h11(seed * 13.)), .35) * fold;
    float shelf = step(.5, fract(b.y * 1.7)) * step(.35, h21(floor(vec2(b.x * 5., b.y * 1.7)) + seed * 50.));
    vec3 back = mix(vec3(.55, .5, .45), vec3(.16, .13, .11), shelf) * (1.15 - .5 * sat(b.y * .5));
    float gap = step(open * 1.3, abs(c.x - (.75 + .4 * (h11(seed * 5.) - .5))) * 2.);
    return mix(back, cloth, open < .05 ? 1. : gap);
  }

  // Skyscraper windows, blending to their average before they get too small
  vec3 tower(vec2 uv, vec3 n, float seed) {
    vec2 g = uv / vec2(1.7, 3.2), id = floor(g), f = fract(g); vec2 w = fwidth(g);
    float busy = mix(.12, .62, h11(id.y * 1.7 + seed * 90.)) * (.7 + .6 * h11(seed * 13.));
    float on = step(h21(id + seed * 77.), busy);
    vec3 tone = mix(vec3(1., .70, .38), vec3(.62, .82, 1.), step(.62, h21(vec2(id.y, seed * 31.))));
    vec2 pane = smoothstep(vec2(.10, .22) - w, vec2(.12, .24) + w, f) * smoothstep(vec2(.90, .82) + w, vec2(.88, .80) - w, f);
    vec3 fine = tone * on * pane.x * pane.y * (.4 + .9 * h21(id + 3.));
    return mix(fine, vec3(.9, .78, .62) * .13, smoothstep(.35, .9, max(w.x, w.y)));
  }

  vec2 ripple(vec2 p, float density) {     // rings from drops
    vec2 sum = vec2(0.);
    for (int k = 0; k < 2; k++) {
      vec2 q = p * (k == 0 ? 3.1 : 4.7) + float(k) * 17.3, id = floor(q);
      for (int a = 0; a < 4; a++) {
        vec2 c = id + vec2(float(a & 1), float(a >> 1)) - 1. + step(.5, fract(q));
        float s = h21(c + float(k) * 9.), life = fract(uTime * (.9 + s * .5) + s * 13.), cyc = floor(uTime * (.9 + s * .5) + s * 13.);
        if (h11(s * 57. + cyc) > density) continue;
        vec2 o = c + .5 + (vec2(h11(s * 7. + cyc), h11(s * 5. + cyc * 1.3)) - .5) * .5 - q; float r = length(o), e = r - life * .75;
        sum += o / (r + .01) * sin(e * 42.) * smoothstep(.13, .0, abs(e)) * (1. - life) * (1. - life);
      }
    }
    return sum;
  }

  void main() {
    if (vWorld.y < uClip) discard;
    #ifdef WALLS
      if (uClip > -9. && vWorld.y < .01 && vNormal2.y > .9) discard; // the mirror looks up through the ground
    #endif
    if (uSunward > .5) { gl_FragColor = vec4(1.); return; }
    int kind = int(vMat.w + .5);
    vec3 v = uEye - vWorld; float dist = length(v); v /= dist;
    vec3 n = normalize(vNormal2);
    if (kind == 5 || kind == 1) n = dot(n, v) < 0. ? -n : n;

    // Stored light
    #ifdef WALLS
      vec3 steady = unlog(texture2D(uLight, vLightUv).rgb), extra = texture2D(uLight2, vLightUv).rgb;
      float open = extra.g * extra.g, pink = unlog(extra.r), train = unlog(extra.b);
    #else
      vec3 steady = unlog(vLight.rgb); float open = vLight.a * vLight.a, pink = unlog(vLight2.x), train = unlog(vLight2.y);
    #endif

    // Glowing things that need no other light
    if (kind == 3) {
      vec3 c = toLinear(vTint); float core = pow(sat(dot(n, v)), 2.5);
      c = mix(c, vec3(1.), core * .42) * vMat.y * 40. * uSignGain * (.55 + .6 * core) * vPower * uNeon;
      gl_FragColor = vec4(atmosphere(c, vWorld), 1.); return;
    }

    vec2 uvD = vUv; float metal = vMat.z, rough = vMat.y;
    vec3 albedo, glow = vec3(0.), nm = n;
    vec3 tint = toLinear(min(vTint, 1.)) * max(vec3(1.), vTint);
    if (kind == 0 || kind == 5) {
      vec3 at = vec3(vUv, vMat.x), c = texture(uSurface, at).rgb, r = texture(uRelief, at).rgb;
      albedo = toLinear(c) * tint; rough = clamp(r.z * (kind == 5 ? 1. : rough * 1.35), .05, 1.);
      vec2 t = (r.xy * 2. - 1.) * 1.15;
      nm = bump(n, vWorld, vec2(vUv.x, -vUv.y), vec3(t, sqrt(max(1. - dot(t, t), .05))));
    } else if (kind == 1) {
      vec4 s = texture2D(uSigns, vUv); float gain = vTint.r * 10.;
      albedo = toLinear(s.rgb) * .75; glow = toLinear(s.rgb) * s.a * gain * uSignGain * vPower * uNeon; metal = 0.;
      if (s.a > .02) { float d2 = dist * dist; glow *= .92 + .08 * sin(vWorld.y * 60.) * smoothstep(400., 40., d2); }
    } else if (kind == 2) {
      float lit = floor(metal * 4. + .1), seed = rough;
      vec3 inside = room(vUv, n, v, seed, lit), c = toLinear(min(vTint, 1.));
      albedo = inside * .10; glow = lit > .5 ? inside * c * 1.35 * uGlow * step(uApoc * .8, h11(seed * 3.)) : vec3(0.);
      rough = .04; metal = 0.; nm = normalize(n + (texture2D(uNoise, vUv * .11 + seed).rga - .5) * .035);
    } else {                                  // 6: skyline
      albedo = tint * .35; glow = tower(vUv, n, rough) * uGlow * .5 * (1. - uApoc * .8); rough = .35; open = .7;
    }

    float wet = uWet * smoothstep(-.4, .5, n.y + .35) + .22 * (1. - uSnow) * uNight; // the street is never quite dry
    if (kind == 0 || kind == 5) { albedo *= mix(1., .62, wet * (1. - metal)); rough = mix(rough, rough * .45, wet); }

    vec3 air = airAt(vWorld + n * .25), from = texture(uAirDir, air).rgb * 2. - 1.; float near = luma(from * from) > .05 ? 1. : 0.;
    vec3 aim = normalize(from + n * .001);
    float lean = clamp(1. + dot(nm - n, aim) * 1.5, .15, 2.4);
    vec3 beam = unlog(texture(uAir, air).rgb);

    #ifdef WALLS
    if (int(vMat.x + .5) == 13 && n.y > .9) {
      // ─── Wet ground ───
      vec2 p = vWorld.xz; vec3 fine = texture(uSurface, vec3(p * .9, 13.)).rgb;
      float side = abs(p.x), alley = step(-25.2, p.y);
      float slab = smoothstep(1.98, 2.0, side) * alley, joint = smoothstep(.020, .008, abs(fract(p.y * 1.66) - .5) / 1.66) + smoothstep(.018, .006, abs(side - 2.0));
      vec3 lid = toLinear(texture(uSurface, vec3(p.yx * vec2(.8, .8), 14.)).rgb) * .75;
      albedo = mix(albedo * (.55 + .9 * luma(fine)), lid, slab); albedo *= 1. - .8 * joint * step(1.9, side) * alley;
      vec2 m = p - vec2(.62, -5.4); float mr = length(m), hole = step(mr, .34);     // manhole
      float plate = step(.5, fract(m.x * 9.)) * step(.5, fract(m.y * 9.)) + step(.5, fract(m.x * 9. + .5)) * step(.5, fract(m.y * 9. + .5));
      albedo = mix(albedo, vec3(.05, .048, .045) * (.6 + .8 * plate) * (1. - smoothstep(.012, .004, abs(mr - .30))), hole);
      float line = smoothstep(.055, .045, abs(side - 1.86)) * alley * smoothstep(.40, .62, texture2D(uNoise, p * .55).g + luma(fine) * .35); // worn paint
      albedo = mix(albedo, vec3(.55), line * .7);

      float low = texture2D(uNoise, p * .042 + .13).r * .62 + texture2D(uNoise, p * .15).g * .30 + luma(fine) * .10;
      low += smoothstep(1.35, 1.95, side) * .10 * alley - hole * .1 - slab * .05;
      float pool = smoothstep(.565 - uWet * .19, .625 - uWet * .15, low) * (1. - uSnow * .9);
      float damp = (.62 + .38 * uWet) * mix(.42, 1., uNight + uWet) * (1. - uSnow * .8);
      float hollow = texture(uSurface, vec3(p * .42, 13.)).g;
      vec2 wob = (texture2D(uNoise, p * .32 + uTime * .013).rg - texture2D(uNoise, p * .29 - uTime * .011).gb) * .035 * uWind;
      vec2 rings = ripple(p, mix(.02, .85, uWet) * (1. - uSnow)) * .15 * smoothstep(22., 5., dist);
      vec3 rough3 = nm - n;
      nm = normalize(vec3(mix(rough3.xz * .75, wob + rings, pool), 1.).xzy);
      albedo *= mix(1., .34, max(pool, damp * .72));
      rough = mix(mix(.62, .30, damp), .02, pool);

      // Mirror image: sharp in the pools, stretched upwards on wet tarmac
      vec4 q = uMirror * vec4(vWorld, 1.); vec2 s = q.xy / q.w * .5 + .5;
      s += nm.xz * vec2(1., .55) * mix(.16, .34, pool) / (1. + dist * .05);
      vec3 sharp = textureLod(uMirrorImage, s, pool > .5 ? 0. : 1.).rgb, soft = vec3(0.);
      float jitter = ign(gl_FragCoord.xy), sum = 0.;
      for (int i = 0; i < 7; i++) {
        float k = (float(i) + mix(.5, jitter, .6)) / 7. - .35, wgt = exp(-k * k * 5.);
        soft += min(textureLod(uMirrorImage, s + vec2((hollow - .5) * .012, k * .20 * smoothstep(1., 9., dist)), 3.7).rgb, 6.) * wgt; sum += wgt;
      }
      soft /= sum;
      float nv = sat(dot(normalize(mix(n, nm, .4)), v)), fres = .025 + .975 * pow(1. - nv, 5.);
      vec3 bright = steady * lean * uNeon + PINK * pink * uFlicker + vec3(1., .94, .84) * train * uTrain;
      vec3 light = bright + skyLight(n) * open + uSunColor * sat(uSun.y) * sunAt(vWorld, n) * .3183 + flashLight(vWorld, n, open);
      vec3 c = albedo * light;
      c = mix(c, sharp, pool * clamp(fres * 1.25 + .06, 0., .92)) + soft * (1. - pool) * damp * clamp(fres * .85 + .035, 0., .6);
      c += beam * ggx(nm, v, aim, max(rough, .12)) * 3. * uNeon * (1. - pool);
      c += uSunColor * min(ggx(nm, v, uSun, max(rough, .1)), 3.) * sunAt(vWorld, n) * .5;
      float snow = uSnow * smoothstep(.25, .6, open * 1.6 + texture2D(uNoise, p * .2).r * .5 - .1);
      c = mix(c, vec3(.75, .8, .88) * light, snow);
      gl_FragColor = vec4(atmosphere(c, vWorld), 1.); return;
    }
    #endif

    float snow = uSnow * smoothstep(.45, .8, n.y + (texture2D(uNoise, vWorld.xz * .4).g - .5) * .3) * smoothstep(.02, .2, open);
    albedo = mix(albedo, vec3(.75, .8, .88), snow); metal *= 1. - snow; rough = mix(rough, .7, snow);

    vec3 light = steady * lean * uNeon + PINK * pink * uFlicker + vec3(1., .94, .84) * train * uTrain + skyLight(nm) * open + flashLight(vWorld, nm, open);
    float sun = max(dot(nm, uSun), 0.) > 0. ? sunAt(vWorld, n) : 0.;
    light += uSunColor * sat(dot(nm, uSun)) * sun * .3183;
    vec3 c = albedo * light * (1. - metal * .7);

    vec3 f0 = mix(vec3(.04), albedo, metal); float nv = sat(dot(nm, v));
    vec3 fres = f0 + (max(vec3(1. - rough), f0) - f0) * pow(1. - nv, 5.);
    float cover = sat(luma(light) * 5. + open);        // no reflections in dark corners
    vec3 env = around(vWorld, reflect(-v, nm), rough);
    c += env * fres * cover * (kind == 2 ? 1.6 : 1.) * mix(1., .55, rough);
    c += (beam * uNeon * min(ggx(nm, v, aim, max(rough, .24)), 1.5) * 2.6 + uSunColor * min(ggx(nm, v, uSun, max(rough, .16)), 2.) * sun * .6) * (f0 / .04) * min(1., .25 + cover);
    c += glow;
    c += step(abs(vId - uHover), .5) * step(.5, vId) * vec3(.10, .75, .9) * (.5 + .5 * pow(1. - nv, 2.));
    gl_FragColor = vec4(atmosphere(c, vWorld), 1.);
  }
`;

// ─── Sky ────────────────────────────────────────────────────────────────────

const SKY_VERT = /* glsl */`
  uniform vec3 uFace;
  varying vec3 vDir;
  void main() { vDir = position; vec4 p = projectionMatrix * viewMatrix * vec4(position * 900. + uFace, 1.); gl_Position = p; }
`;
const SKY_FRAG = COMMON + LIGHT + /* glsl */`
  varying vec3 vDir;
  void main() {
    if (uSunward > .5) discard;
    vec3 d = normalize(vDir); float up = sat(d.y);
    vec3 c = mix(uHaze * 1.05, uSkyTop, smoothstep(.0, .62, up));
    vec2 p = d.xz / (up + .22) * .16 + uTime * vec2(.0011, .0006);
    float n = texture2D(uNoise, p).r * .55 + texture2D(uNoise, p * 2.7 + .3).g * .28 + texture2D(uNoise, p * 6.3).b * .17;
    float cloud = smoothstep(.46 - uWet * .22 - uSnow * .15, .78, n) * smoothstep(.03, .3, up);
    vec3 under = mix(uHaze * 1.25 + vec3(.010, .004, .012) * uNight, uSkyLow * 1.15, 1. - uNight);  // lit by the city, or by the day
    c = mix(c, under * (.6 + .8 * smoothstep(.45, .8, n)), cloud * .85);
    float star = step(.9965, h21(floor(d.xz / (up + .2) * 170.))) * uNight * (1. - cloud) * smoothstep(.25, .6, up);
    c += star * vec3(.5, .6, .8) * .12;
    float s = dot(d, uSun);
    c += uSunColor * (smoothstep(.9994, .9998, s) * 3. * (1. - uNight) + phase(s, .82) * .18) * (1. - cloud * .8);
    c += uFlash.w * vec3(.10, .12, .17) * (.3 + cloud) * (1. - uApoc);
    gl_FragColor = vec4(c, 1.);
  }
`;

// ─── Train ──────────────────────────────────────────────────────────────────

const TRAIN_VERT = COMMON + /* glsl */`
  uniform float uTrainAt;
  varying vec3 vWorld, vNormal2, vLocal;
  void main() { vLocal = position; vNormal2 = normal; vWorld = position + vec3(uTrainAt, 0., 0.); gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.); }
`;
const TRAIN_FRAG = COMMON + LIGHT + /* glsl */`
  varying vec3 vWorld, vNormal2, vLocal;
  void main() {
    if (uSunward > .5) { gl_FragColor = vec4(1.); return; }
    vec3 n = normalize(vNormal2), v = normalize(uEye - vWorld); float y = vLocal.y - 7.25, x = mod(vLocal.x, 18.);
    float door = min(min(abs(x - 2.6), abs(x - 7.)), min(abs(x - 11.2), abs(x - 15.4)));
    float glass = smoothstep(1.02, 1.06, y) * smoothstep(1.90, 1.86, y) * smoothstep(.75, .80, abs(fract((x - 4.8) / 2.1 + .5) - .5) * -1. + 1.23);
    glass = max(glass * step(.8, door), step(door, .52) * step(.06, door) * smoothstep(.8, .84, y) * smoothstep(1.92, 1.88, y)) * step(abs(n.y), .5);
    vec3 paint = mix(vec3(.55, .57, .6), vec3(.03, .42, .30), step(.55, y) * step(y, .80) + step(2.12, y) * step(y, 2.26));
    paint *= 1. - .7 * smoothstep(.04, .02, abs(door - .55)) * step(y, 2.);
    float people = smoothstep(.35, .5, texture2D(uNoise, vec2(vLocal.x * .115, .3)).r) * smoothstep(1.62, 1.45, y + .22 * texture2D(uNoise, vec2(vLocal.x * .31, .7)).g);
    vec3 inside = vec3(1., .95, .84) * (1.7 - people * 1.45) * (.8 + .4 * smoothstep(1., 1.9, y));
    vec3 c = paint * (skyLight(n) + vec3(.05, .04, .05) * uNight + uSunColor * sat(dot(n, uSun)) * .3) + pow(1. - sat(dot(n, v)), 5.) * uHaze;
    c = mix(c, inside * mix(.55, 2.9, uNight) * (1. - uApoc * .7), glass);
    gl_FragColor = vec4(atmosphere(c, vWorld), 1.);
  }
`;

// ─── Holographic koi ────────────────────────────────────────────────────────

const KOI_VERT = COMMON + /* glsl */`
  attribute vec2 aBody;      // 0 nose .. 1 tail, fin
  uniform vec4 uSwim;        // time offset, size, colour
  varying vec3 vWorld, vNormal2, vSkin;
  varying float vFin;
  vec3 path(float t) { return vec3(sin(t) * 1.6, 4.35 + sin(t * .7 + uSwim.x) * .22 + uSwim.z * .35, -9.2 + sin(t * 2. + .5) * 1.1 - uSwim.z * .9); }
  void main() {
    float t = uTime * .15 + uSwim.x; t -= aBody.x * 2.7 * uSwim.y / (distance(path(t), path(t - .05)) * 20.);   // same length at any speed
    vec3 c = path(t), f = normalize(path(t + .02) - c), r = normalize(cross(vec3(0., 1., 0.), f)), u = cross(f, r);
    float wave = sin(uTime * 3.1 + uSwim.x * 5. - aBody.x * 5.5) * (.05 + .34 * aBody.x * aBody.x) * uSwim.y;
    vec3 p = position; float flap = aBody.y > .5 && aBody.y < 1.5 ? sin(uTime * 2.2 + uSwim.x) * .35 : 0.;
    p.y += max(abs(p.x) - .12, 0.) * flap;
    vWorld = c + r * (p.x * uSwim.y + wave) + u * p.y * uSwim.y;
    vNormal2 = normalize(r * normal.x + u * normal.y + f * normal.z);
    vSkin = position + vec3(0., 0., aBody.x * 3.); vFin = aBody.y;
    gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.);
  }
`;
const KOI_FRAG = COMMON + LIGHT + /* glsl */`
  uniform vec4 uSwim;
  varying vec3 vWorld, vNormal2, vSkin;
  varying float vFin;
  void main() {
    if (uSunward > .5 || vWorld.y < uClip) discard;
    vec3 n = normalize(vNormal2), v = normalize(uEye - vWorld); float rim = pow(1. - abs(dot(n, v)), 2.2);
    float patch_ = smoothstep(.50, .56, texture2D(uNoise, vSkin.zx * vec2(.16, .22) + uSwim.x).r + .04);
    vec3 a = mix(vec3(1., .12, .02), vec3(.03, .30, 1.), uSwim.z), b = mix(vec3(1., .62, .34), vec3(.22, .80, 1.), uSwim.z);
    vec3 c = mix(b, a, patch_);
    vec2 q = vSkin.zy * vec2(9., 13.); q.x += step(1., mod(floor(q.y), 2.)) * .5; float scale = smoothstep(.55, .2, length(fract(q) - vec2(.35, .5)));
    float rays = .5 + .5 * sin(vSkin.z * 60. + vSkin.y * 40.);
    float a0 = vFin > .5 ? .16 + .22 * rays : .22 + .30 * scale;
    float scan = .72 + .28 * sin(vWorld.y * 130. - uTime * 9.), glitch = step(.985 - uApoc * .3, h11(floor(vWorld.y * 14.) + floor(uTime * 12.)));
    float eye = vFin < .5 ? smoothstep(.055, .035, length(vSkin.zy - vec2(.30, .10))) * step(.07, abs(vSkin.x)) : 0.;
    c = mix(c, vec3(1., .08, .03), uApoc * .7) * (a0 + rim * 1.5) * scan * (1. + glitch * 2.) + eye * 2.;
    c *= mix(.30, 1., uNight) * (1. + uPulse * .8) * .85;
    gl_FragColor = vec4(c * 1.4, (vFin > .5 ? .3 + .25 * rays : .78) * mix(.6, 1., uNight));
  }
`;

// ─── People with umbrellas ──────────────────────────────────────────────────

const WALKER_VERT = COMMON + /* glsl */`
  attribute vec2 aPart;      // 0 body, 1 and 2 legs, 3 umbrella, 4 bag; height of the joint
  uniform vec4 uWalker;      // x, z, heading, step
  varying vec3 vWorld, vNormal2;
  varying float vPart;
  void main() {
    vec3 p = position, n = normal; float s = sin(uWalker.w) * .42;
    if (aPart.x > .5 && aPart.x < 2.5) {
      float a = aPart.x < 1.5 ? s : -s, c = cos(a), d = sin(a); p.y -= aPart.y;
      p.yz = vec2(c * p.y - d * p.z, d * p.y + c * p.z); n.yz = vec2(c * n.y - d * n.z, d * n.y + c * n.z);
      p.y += aPart.y; p.y = max(p.y, .0);
    } else p.y += abs(cos(uWalker.w)) * .03;
    float c = cos(uWalker.z), d = sin(uWalker.z);
    p.xz = vec2(c * p.x + d * p.z, -d * p.x + c * p.z); n.xz = vec2(c * n.x + d * n.z, -d * n.x + c * n.z);
    vWorld = p + vec3(uWalker.x, 0., uWalker.y); vNormal2 = n; vPart = aPart.x;
    gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.);
  }
`;
const WALKER_FRAG = COMMON + LIGHT + /* glsl */`
  uniform vec3 uCoat, uCanopy;
  varying vec3 vWorld, vNormal2;
  varying float vPart;
  void main() {
    if (vWorld.y < uClip) discard;
    if (uSunward > .5) { gl_FragColor = vec4(1.); return; }
    vec3 v = normalize(uEye - vWorld), n = normalize(vNormal2); if (dot(n, v) < 0.) n = -n;
    vec4 air = texture(uAir, airAt(vWorld)); vec3 l = texture(uAirDir, airAt(vWorld)).rgb * 2. - 1., light = unlog(air.rgb) * uNeon;
    float back = pow(1. - sat(dot(n, v)), 3.), open = air.a;
    vec3 albedo = vPart > 2.5 && vPart < 3.5 ? uCanopy : vPart > .5 && vPart < 2.5 ? vec3(.02, .02, .028) : uCoat;
    vec3 c = albedo * (light * (1.1 + 2. * sat(dot(n, normalize(l + .001)))) + skyLight(n) * open + uSunColor * sat(dot(n, uSun)) * sunAt(vWorld, n) * .3183);
    c += (light * .55 + uSkyLow * open * .3) * back * .5;
    if (vPart > 2.5 && vPart < 3.5) c += light * uCanopy * 1.1;      // light through the fabric
    gl_FragColor = vec4(atmosphere(c, vWorld), 1.);
  }
`;

// ─── Steam, rain, lights in the sky ─────────────────────────────────────────

const STEAM_VERT = COMMON + /* glsl */`
  attribute vec4 iPlace;     // x, y, z, size
  attribute vec4 iPuff;      // seed, rise, strength, sideways
  varying vec2 vUv;
  varying vec3 vWorld;
  varying float vFade, vSeedM;
  void main() {
    float seed = iPuff.x, life = fract(uTime * (.09 + seed * .03) + seed * 7.);
    vec3 c = iPlace.xyz + vec3(iPuff.w * life + sin(uTime * .4 + seed * 30.) * .12 * life, iPuff.y * life, (seed - .5) * .5 + life * .35);
    float size = iPlace.w * (.35 + 1.25 * life), a = seed * 40. + uTime * (seed - .5) * .4;
    vec3 to = normalize(uEye - c), r = normalize(cross(vec3(0., 1., 0.), to)), u = cross(to, r);
    vec2 q = vec2(cos(a) * position.x - sin(a) * position.y, sin(a) * position.x + cos(a) * position.y);
    vWorld = c + (r * q.x + u * q.y) * size; vUv = position.xy + .5; vSeedM = seed;
    vFade = smoothstep(0., .15, life) * pow(1. - life, 1.4) * iPuff.z;
    gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.);
  }
`;
const STEAM_FRAG = COMMON + LIGHT + /* glsl */`
  uniform highp sampler2D uDepth;
  uniform mat4 uUnproject;
  uniform vec2 uResolution;
  varying vec2 vUv;
  varying vec3 vWorld;
  varying float vFade, vSeedM;
  void main() {
    vec2 s = gl_FragCoord.xy / uResolution; vec4 q = uUnproject * vec4(vec3(s, texture2D(uDepth, s).r) * 2. - 1., 1.);
    float d = distance(vWorld, uEye), gap = distance(q.xyz / q.w, uEye) - d;
    float n = texture2D(uNoise, vUv * .30 + vSeedM * 7. + vec2(0., uTime * .012)).r * .6 + texture2D(uNoise, vUv * .85 - vSeedM + vec2(0., uTime * .02)).g * .4;
    float a = smoothstep(1., .1, length(vUv - .5) * 2.) * smoothstep(.30, .72, n) * vFade * smoothstep(0., .5, gap) * smoothstep(.6, 2.5, d);
    vec4 air = texture(uAir, airAt(vWorld));
    vec3 c = unlog(air.rgb) * uNeon * 1.5 + skyLight(vec3(0., .6, .4)) * air.a + uSunColor * (.03 + phase(dot(normalize(vWorld - uEye), uSun), .5) * .6) * sunAt(vWorld, vec3(0.));
    gl_FragColor = vec4(atmosphere(c, vWorld), a);
  }
`;

const FALL_VERT = COMMON + AIR + /* glsl */`
  attribute vec4 iSeed;
  uniform float uAmount;     // share of drops in use
  varying vec2 vUv;
  varying vec3 vColor;
  varying float vA;
  void main() {
    // The last few always fall: water dripping from the eaves
    bool drip = iSeed.w > 1.; float snow = drip ? 0. : uSnow;
    float speed = mix(8.5 + iSeed.y * 2.5, .55 + iSeed.y * .4, snow), top = drip ? 2.62 : 9.;
    float y = top - mod(uTime * speed + iSeed.z * 40., drip ? 7. : top);
    vec3 c = vec3((iSeed.x - .5) * 4.9, y, 1.5 - fract(iSeed.y * 7.31 + iSeed.z) * 24.);
    if (drip) c = vec3(-1.66 + .02 * iSeed.x, y, -2.1 - iSeed.x * 5.);
    c.x += (snow * sin(uTime * .8 + iSeed.z * 40.) * .35) + (1. - snow) * (9. - y) * .02 * uWind; c.z += snow * cos(uTime * .6 + iSeed.x * 40.) * .3;
    float d = distance(c, uEye);
    vec3 to = normalize(uEye - c), axis = normalize(mix(vec3(-.02 * uWind, 1., 0.), normalize(cross(to, vec3(1., 0., 0.))), snow)), r = normalize(cross(axis, to));
    float flake = .012 + .016 * iSeed.z, width = mix(.0035 + d * .00045, flake, snow), len = drip ? .09 : mix(.20 + .16 * iSeed.y, flake, snow);
    vec3 w = c + r * position.x * width * 2. + axis * position.y * len * 2.;
    vUv = position.xy * 2.; vec4 air = textureLod(uAir, airAt(c), 0.);
    vColor = (unlog(air.rgb) * uNeon * 2.6 + skyLight(vec3(0., .5, .5)) * (.35 + air.a) + flashLight(c, to, 1.) * .5) * mix(1., .9, snow);
    if (!drip && c.x < -1.68 && c.y < 2.75 && c.z < -1.9 && c.z > -7.2) y = -1.; // under the izakaya's roof
    float used = y < 0. ? 0. : drip ? step(0., y) * .9 : step(iSeed.w, uAmount);
    vA = used * mix(.34, .9, snow) * smoothstep(.5, 1.6, d);
    gl_Position = used < .5 ? vec4(2., 2., 2., 1.) : projectionMatrix * viewMatrix * vec4(w, 1.);
  }
`;
const FALL_FRAG = COMMON + /* glsl */`
  varying vec2 vUv;
  varying vec3 vColor;
  varying float vA;
  void main() {
    float line = (1. - abs(vUv.x)) * smoothstep(1., .3, abs(vUv.y)), flake = smoothstep(1., .25, length(vUv));
    gl_FragColor = vec4(vColor, vA * mix(line, flake, uSnow));
  }
`;

const LIGHTS_VERT = COMMON + /* glsl */`
  attribute vec4 aSeed;      // kind (0 roof beacon, 1 traffic), offset, speed, size
  uniform float uScale;
  varying vec3 vColor;
  void main() {
    vec3 w = position; float on;
    if (aSeed.x < .5) { on = smoothstep(.2, 1., sin(uTime * 1.7 + aSeed.y * 9.)) * 2.4; vColor = vec3(1., .06, .03) * on; }
    else {
      float t = fract(uTime * aSeed.z * .01 + aSeed.y); w.x += (t - .5) * 260. * sign(aSeed.z); w.y += sin(uTime * .3 + aSeed.y * 30.) * 1.5;
      vColor = mix(vec3(1., .95, .85), vec3(1., .15, .08), step(.5, fract(aSeed.y * 13.))) * 2.2 * smoothstep(0., .06, t) * smoothstep(1., .94, t);
    }
    vColor *= mix(.15, 1., uNight) * (1. - uApoc * .7);
    vec4 v = viewMatrix * vec4(w, 1.); gl_Position = projectionMatrix * v;
    gl_PointSize = clamp(uScale * aSeed.w / -v.z, 2., 26.);
  }
`;
const LIGHTS_FRAG = /* glsl */`
  precision highp float;
  varying vec3 vColor;
  void main() { float r = length(gl_PointCoord - .5) * 2.; if (r > 1.) discard; gl_FragColor = vec4(vColor * (exp(-r * r * 9.) * 3. + exp(-r * r * 2.) * .15 * (1. - r)), 1.); }
`;

// ─── Light in the air ───────────────────────────────────────────────────────

// Quarter size: neon light scattered by the haze, summed along each view ray
const AIR_FRAG = COMMON + LIGHT + /* glsl */`
  uniform highp sampler2D uDepth;
  uniform mat4 uUnproject;
  varying vec2 vUv;
  void main() {
    vec4 q = uUnproject * vec4(vec3(vUv, textureLod(uDepth, vUv, 0.).r) * 2. - 1., 1.); vec3 ray = q.xyz / q.w - uEye; float d = length(ray); ray /= d;
    float noise = ign(gl_FragCoord.xy), last = 0.; vec3 sum = vec3(0.); d = min(d, 46.);
    for (int i = 0; i < 18; i++) {
      float s = (float(i) + noise) / 18., t = s * s * d; vec3 p = uEye + ray * t;
      float inside = smoothstep(4.2, 3., abs(p.x)) * smoothstep(12., 9., p.y) * smoothstep(-36., -30., p.z);
      float smoke = .35 + 1.3 * textureLod(uNoise, p.xz * .06 + vec2(p.y * .05 - uTime * .006, uTime * .004), 0.).r;
      sum += unlog(textureLod(uAir, airAt(p), 0.).rgb) * inside * smoke * (t - last); last = t;
    }
    gl_FragColor = vec4(sum * .019 * uNeon * (.75 + .6 * uWet), 1.);
  }
`;

const COMBINE_FRAG = COMMON + /* glsl */`
  uniform sampler2D uScene, uShafts, uGlowAir;
  uniform mat4 uUnproject;
  varying vec2 vUv;
  void main() {
    vec4 q = uUnproject * vec4(vUv * 2. - 1., 1., 1.); vec3 dir = normalize(q.xyz / q.w - uEye);
    vec3 s = texture2D(uShafts, vUv).rgb, c = texture2D(uScene, vUv).rgb; float a = dot(dir, uSun);
    c *= mix(1., s.g, .62 * smoothstep(3., .6, luma(c)));
    c += uSunColor * s.r * (phase(a, .72) * .16 + phase(a, .2) * .42) * (1. - .7 * uWet);
    c += texture2D(uGlowAir, vUv).rgb;
    gl_FragColor = vec4(c, s.b);
  }
`;

export const SHADERS = {
  STREET_VERT, STREET_FRAG, SKY_VERT, SKY_FRAG, TRAIN_VERT, TRAIN_FRAG, KOI_VERT, KOI_FRAG, WALKER_VERT, WALKER_FRAG,
  STEAM_VERT, STEAM_FRAG, FALL_VERT, FALL_FRAG, LIGHTS_VERT, LIGHTS_FRAG, AIR_FRAG, COMBINE_FRAG,
};
