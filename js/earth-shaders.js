// earth-shaders.js — GLSL for the whole Earth seen from space
//
// The Earth is not a model: every pixel of sky works out where its line of sight
// meets the ground, the clouds and the air. Distances are in kilometres, in a frame
// with the Earth's centre straight down.

import { COMMON } from './stage-shaders.js';

const ORBIT = /* glsl */`
  uniform mat3 uOrbit;                 // scene direction to orbit frame: right, up, back
  uniform float uPhase, uStorm;        // longitude below us; how many thunderstorms
  uniform vec3 uStar;                  // towards the sun, as the Earth sees it
  uniform float uStarPower;
  // The air is drawn deeper than it is, or the blue line would be thinner than a pixel
  uniform mat3 uGlobe;               // orbit frame to: east, north pole, out at the equator
  const float R = 6371., H = 7327., TALL = 2.1, MOON = .023;
  const vec3 HERE = vec3(0., R + H, 0.);

  // Distance to a sphere around the Earth's centre: near and far side, or -1
  vec2 sphere(vec3 d, float r) {
    float b = dot(HERE, d), q = b * b - dot(HERE, HERE) + r * r;
    if (q < 0.) return vec2(-1.);
    q = sqrt(q); return vec2(-b - q, -b + q);
  }
`;

// ─── Sky: Earth, air, Moon, Sun, Milky Way ──────────────────────────────────

const SKY_VERT = /* glsl */`
  uniform vec3 uFace;
  varying vec3 vDir;
  void main() { vDir = position; gl_Position = projectionMatrix * viewMatrix * vec4(position * 900. + uFace, 1.); }
`;

const SKY_FRAG = COMMON + ORBIT + /* glsl */`
  uniform float uSunward;
  uniform float uDazzle;               // how far sunlight drowns the stars
  uniform sampler2D uEarth, uHeights, uClouds, uMilky, uMoonMap;
  uniform vec3 uMoon;
  uniform vec4 uHit[8];                // apocalypse: along, across, age, size
  varying vec3 vDir;

  const vec3 RAY = vec3(5.8e-3, 13.5e-3, 33.1e-3), OZONE = vec3(.65e-3, 1.88e-3, .085e-3);
  const float MIE = 3.2e-3;

  // Air between a point and the sun (Schüler's approximation of the Chapman function)
  float chapman(float x, float h, float c) {
    float k = sqrt(x + h);
    if (c >= 0.) return k / (k * c + 1.) * exp(-h);
    float x0 = sqrt(max(1. - c * c, 0.)) * (x + h);
    return 2. * sqrt(x0) * exp(min(x - x0, 30.)) - k / (1. - k * c) * exp(-h);
  }
  vec3 sunlight(float r, float c) {
    float a = max(r - R, 0.), ray = chapman(R / (8. * TALL), a / (8. * TALL), c) * 8., mie = chapman(R / (1.6 * TALL), a / (1.6 * TALL), c) * 1.6;
    return exp(-min(RAY * ray + MIE * 1.1 * mie + OZONE * ray * 1.1, 80.));
  }

  // even() evens out the scale of the map, for noise. Noise scales are whole numbers
  // once halved, so nothing jumps where the map meets itself.
  vec2 ground(vec3 n) { n = uGlobe * n; return vec2(atan(n.x, n.z), asin(clamp(n.y, -1., 1.))); }
  vec2 mapAt(vec2 g) { return vec2((g.x + uPhase) / 6.28319 + .5, .5 - g.y / 3.14159); }
  vec2 even(vec2 uv) { return uv * vec2(.5, 1.5); }
  const float SPREAD = 2.6, MILKY = .045;
  float cloudAt(vec2 uv, float bias) {
    float c = texture2D(uClouds, uv + vec2(uTime * 2e-6, 0.), bias).r;
    float n = texture2D(uNoise, even(uv) * vec2(118., 19.7)).r * .6 + texture2D(uNoise, even(uv) * vec2(348., 58.)).g * .4;
    return sat(c + (n - .5) * .5 * c * (1. - c) * 2.);
  }

  vec3 surface(vec3 p, vec3 d, vec3 star) {
    vec3 n = p / R; vec2 g = ground(n); float mu = dot(n, star);
    float past = g.x < 0. ? g.x + 6.28319 : g.x; if (fwidth(past) < fwidth(g.x)) g.x = past;   // no seam where the map meets itself
    vec2 uv = mapAt(g);
    vec4 map = texture2D(uEarth, uv); vec3 land = toLinear(map.rgb);
    float sea = smoothstep(.07, .02, texture2D(uHeights, uv).r) * smoothstep(.55, .35, map.r);

    // Which way the sun lies on the map, for shadows and relief
    vec3 east = normalize(cross(vec3(0., 1., 0.) * uGlobe, n)), side = cross(n, east);
    vec2 to = vec2(dot(star, east) / (6.28319 * max(cos(g.y), .1)), -dot(star, side) / 3.14159);
    float low = 1. / max(mu, .14);
    vec2 far = to * low;                 // shadows grow longer as the sun sinks
    float c = cloudAt(uv, 0.), near = cloudAt(uv + to * .0016, 0.), towards = cloudAt(uv + far * .0026, .7), shade = cloudAt(uv + far * .0032, 1.);
    float slope = texture2D(uHeights, uv + to * .0014).r - texture2D(uHeights, uv - to * .0014).r;
    vec3 sun = sunlight(R + 1., mu) * uStarPower * smoothstep(-.02, .03, mu), high = sunlight(R + 11., mu) * uStarPower * smoothstep(-.06, .02, mu);
    vec3 sky = vec3(.20, .42, 1.) * uStarPower * .055 * smoothstep(-.10, .45, mu);   // blue light from the air itself

    // Ground and sea
    float face = sat(mu - slope * 2.2 * (1. - sea) * smoothstep(1., .25, mu));
    vec3 col = land * (face * sun * .3183 * (1. - .72 * shade * shade) + sky * .3183);
    vec3 h = normalize(star - d); float nh = sat(dot(n, h)), wind = texture2D(uNoise, even(uv) * vec2(16., 2.7)).r, wide2 = mix(.016, .045, wind);
    float glint = wide2 / pow(nh * nh * (wide2 - 1.) + 1., 2.) * .3183, fres = .02 + .98 * pow(1. - sat(dot(-d, h)), 5.);
    col += sea * (sun * glint * fres * .30 * (1. - shade) * smoothstep(0., .12, mu) + sky * (.02 + .35 * pow(1. - sat(dot(-d, n)), 5.)));

    // Clouds: thin ones let the ground through, thick ones are bright and cast shade on themselves
    float body = clamp(1. + (c - near) * .9 - max(towards - c, 0.) * .75, .30, 1.45);
    vec3 top = vec3(.92, .95, 1.) * (.26 + .66 * c) * (high * .3183 * (sat(mu) * .95 + .02) * body + sky * .5);

    // Night side: moonlight, cities, light spread by the clouds above them
    float dark = 1. - smoothstep(-.12, .02, mu);
    vec3 moon = vec3(.010, .0145, .026) * dark;
    col += mix(vec3(luma(land)), land, .35) * moon * 2.6; top += moon * (.45 + .75 * c - .4 * (towards - c));
    float city = map.a * map.a, around = textureLod(uEarth, uv, 4.).a, haze = textureLod(uEarth, uv, 5.5).a;
    vec3 lamp = mix(vec3(1., .47, .15), vec3(1., .78, .52), smoothstep(.15, .9, city));
    col += lamp * (city * 3.0 + around * around * .55 + haze * haze * .35) * dark * (1. - uApoc * .55);
    top += vec3(1., .56, .24) * around * .16 * dark;

    // Storms, only when it rains: now and then one cloud lights up from inside and fades
    if (uStorm > .01) {
      vec2 at = vec2(g.x + uPhase, g.y) / .055, id = floor(at), f = fract(at); float seed = h21(id), pace = .07 + .05 * seed;
      float turn = uTime * pace + seed * 70., roll = h21(id + floor(turn) * 1.7), t = fract(turn) / pace;    // seconds into its turn
      float on = step(1. - uStorm, roll) * smoothstep(.45, .75, texture2D(uClouds, uv, 3.).r), glow = on * smoothstep(0., .25, t) * exp(-max(t - .25, 0.) * 1.6);
      vec2 o = f - (.4 + .2 * vec2(h11(roll * 91.), h11(roll * 37.))); float rim = smoothstep(.5, .3, max(abs(f.x - .5), abs(f.y - .5)));
      top += vec3(.55, .66, 1.) * glow * exp(-dot(o, o) * 60.) * .55 * (.4 + c) * dark * rim;
    }

    vec3 surf = mix(col, top, smoothstep(0., .72, c) * .97);

    // Impacts: a fireball, a wall of fire running outwards, a glowing scar
    if (uApoc > .01) {
      float n1 = texture2D(uNoise, even(uv) * vec2(42., 7.)).r, n2 = texture2D(uNoise, even(uv) * vec2(162., 27.)).g, n3 = texture2D(uNoise, even(uv) * vec2(610., 102.)).b;
      float vein = 1. - abs(n2 * .7 + n3 * .3 - .5) * 9., ember = n1 * .55 + max(vein, 0.) * .32;
      surf *= mix(vec3(1.), vec3(.8, .42, .32), uApoc * .7);
      surf += vec3(1., .16, .02) * smoothstep(.42, .72, ember) * uApoc * .75 * (1. - sea * .8);
      for (int i = 0; i < 8; i++) {
        if (uHit[i].w <= 0.) continue;
        vec2 q = g - vec2(uHit[i].x - uPhase, uHit[i].y); q.x = (mod(q.x + 3.14159, 6.28319) - 3.14159) * cos(g.y);
        float r = length(q) * R / SPREAD, age = uHit[i].z, size = uHit[i].w, ring = 620. * size * (1. - exp(-age * .34)), rag = (texture2D(uNoise, vec2(atan(q.y, q.x) * .5, age * .02 + float(i) * .3)).r - .5) * ring * .16;
        float e = r + rag - ring, front = exp(-e * e / (260. + ring * 2.2)) * exp(-age * .30), inside = smoothstep(ring, ring * .3, r + rag);
        surf = mix(surf, surf * .35, inside * smoothstep(.2, 3., age) * .8 * smoothstep(26., 14., age));
        surf += vec3(1., .34, .06) * front * 3.8 + vec3(1., .75, .42) * exp(-r * r / (900. * size * size + age * 900.)) * 22. * exp(-age * 1.5);
        float crack = smoothstep(.36, .62, ember + .22 * exp(-r / (150. * size)));
        surf += vec3(1., .20, .025) * crack * exp(-r / (130. * size)) * 5. * exp(-age * .11) * smoothstep(0., .6, age);
      }
    }
    return surf;
  }

  void main() {
    if (uSunward > .5) discard;
    vec3 dir = normalize(vDir), d = uOrbit * dir, star = uOrbit * uStar;
    vec2 land = sphere(d, R), air = sphere(d, R + 90. * TALL);
    float s = dot(dir, uStar);

    // Beyond the Earth
    vec3 back = vec3(0.);
    if (land.x < 0.) {
      vec3 m = mat3(-0.000, -0.878, -0.478, -0.972, -0.112, 0.205, -0.234, 0.465, -0.854) * dir;
      vec3 milk = texture2D(uMilky, vec2(atan(m.z, m.x) / 6.28319 + .5, acos(clamp(m.y, -1., 1.)) / 3.14159)).rgb;
      milk = max(milk * milk - .075, 0.); back = mix(vec3(luma(milk)), milk, .55) * MILKY * (1. - .85 * uDazzle) * mix(vec3(1.), vec3(1.4, .5, .4), uApoc);
      // Moon
      vec3 mx = normalize(cross(vec3(0., 1., 0.), uMoon)), my = cross(uMoon, mx); vec2 q = vec2(dot(dir, mx), dot(dir, my)) / MOON; float r2 = dot(q, q);
      if (dot(dir, uMoon) > 0. && r2 < 1.1) {
        float z = sqrt(max(1. - r2, 0.)); vec3 mn = vec3(q, z); float w = fwidth(sqrt(r2));
        vec3 rock = toLinear(texture2D(uMoonMap, vec2(.5 + atan(mn.x, mn.z) / 6.28319, .5 - asin(clamp(mn.y, -1., 1.)) / 3.14159)).rgb);
        float lit = smoothstep(-.02, .5, dot(mx * q.x + my * q.y - uMoon * z, uStar));   // the same phase as the Earth, its dark side in earthlight
        back = mix(back, rock * (lit * vec3(1.25, 1.2, 1.12) + vec3(.012, .015, .021)), smoothstep(1., 1. - w * 1.5, sqrt(r2)));
      }
      // Sun
      float disc = smoothstep(.99990, .99994, s);
      back += (disc * 60. + pow(sat(s), 6000.) * 5. + pow(sat(s), 420.) * .22 + pow(sat(s), 40.) * .004) * vec3(1., .95, .88) * uStarPower * .12;
    }

    vec3 c = back;
    if (land.x > 0.) c = surface(HERE + d * land.x, d, star);

    if (air.y > 0.) {
      float t0 = max(air.x, 0.), t1 = land.x > 0. ? land.x : air.y, len = t1 - t0, ph = dot(d, star), last = 0.;
      float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
      vec3 sumR = vec3(0.), sumM = vec3(0.), depth = vec3(0.);
      for (int i = 0; i < 16; i++) {
        float k = (float(i) + .5 + (jitter - .5) * .6) / 16.;
        float f = land.x > 0. ? 1. - (1. - k) * (1. - k) : k, next = (float(i) + 1.) / 16.; next = land.x > 0. ? 1. - (1. - next) * (1. - next) : next;
        float dt = (next - last) * len; last = next;
        vec3 p = HERE + d * (t0 + f * len); float r = length(p), a = max(r - R, 0.) / TALL, deep = dt / TALL, dr = exp(-a / 8.) * deep, dm = exp(-a / 1.6) * deep, dz = max(0., 1. - abs(a - 25.) / 15.) * deep;
        vec3 step_ = RAY * dr + MIE * 1.1 * dm + OZONE * dz, through = exp(-(depth + step_ * .5)) * sunlight(r, dot(p / r, star));
        depth += step_; sumR += through * dr; sumM += through * dm;
      }
      vec3 fade = exp(-depth * mix(1., .55, sat(dot(vec3(0., 1., 0.), star) * 3.)));   // by day, light scattered twice fills in
      vec3 scatter = uStarPower * (sumR * RAY * .0597 * (1. + ph * ph) + sumM * MIE * phase(ph, .76)) * mix(1.25, 1.5, sat(star.y * 3.));
      if (land.x > 0.) scatter *= mix(1., .4, smoothstep(.03, .4, dot(-d, normalize(HERE + d * land.x))));
      c = c * fade + scatter * mix(vec3(1.), vec3(1.25, .45, .28), uApoc * .8);

      // Airglow: a thin shell of light at the edge of space
      float b2 = dot(HERE, HERE) - pow(dot(HERE, d), 2.);
      for (int i = 0; i < 2; i++) {
        float shell = R + (i == 0 ? 94. : 210.), wide = i == 0 ? 7. : 60., over = sqrt(max(b2, 0.)) - shell;
        float path = over < 0. ? min(wide / sqrt(max(1. - b2 / (shell * shell), 1e-5)), sqrt(8. * shell * wide) * .5) : sqrt(8. * shell * wide) * .5 * exp(-over * over / (wide * wide));
        vec3 glow = i == 0 ? vec3(.30, .85, .34) : vec3(.42, .10, .09);
        c += glow * path * (i == 0 ? 2.6e-5 : 5.e-6) * (land.x > 0. ? .5 : 1.) * (1. - uDazzle) * mix(vec3(1.), vec3(3., .4, .2), uApoc);
      }
    }
    c += uStarPower * .003 * phase(s, .80) * vec3(1., .85, .7) * uFog;
    gl_FragColor = vec4(c, 1.);
  }
`;

// ─── Stars ──────────────────────────────────────────────────────────────────

const STAR_VERT = COMMON + ORBIT + /* glsl */`
  attribute vec4 aStar;                // strength, tone, seed, satellite
  uniform float uScale, uDazzle;
  uniform vec3 uFace, uMoon;
  varying vec3 vCol;
  void main() {
    vec3 at = position; float shine = 1.;
    if (aStar.w > .5) {                // satellites: steady movers, brighter as they catch the sun
      float t = uTime * .010 + aStar.z * 9., s = aStar.z * 40.; at = normalize(vec3(sin(t * (.6 + aStar.y)) * .9, .18 + .22 * sin(s), -cos(t * .5) * .8 - .25));
      shine = .7 + .5 * sin(uTime * .3 + s);
    }
    vec3 d = uOrbit * at; vec2 hit = sphere(d, R + 25.);
    vCol = mix(vec3(1., .74, .52), vec3(.66, .80, 1.), aStar.y) * aStar.x * 2.6 * shine * (1. - .9 * uDazzle);
    gl_Position = hit.x > 0. || dot(normalize(at), uMoon) > cos(MOON * 1.03) ? vec4(2., 2., 2., 1.) : projectionMatrix * viewMatrix * vec4(at * 880. + uFace, 1.);
    gl_PointSize = max(1.6, uScale * .0021 * (1. + aStar.x * .28));
  }
`;
const STAR_FRAG = /* glsl */`
  precision highp float;
  varying vec3 vCol;
  void main() { vec2 q = gl_PointCoord * 2. - 1.; gl_FragColor = vec4(vCol * exp(-dot(q, q) * 3.2), 1.); }
`;

// ─── Aurora: tall curtains standing on the edge of the air ──────────────────

const AURORA_VERT = COMMON + ORBIT + /* glsl */`
  attribute vec3 aCurtain;             // along 0..1, height 0..1, which one
  uniform vec3 uFace;
  varying vec3 vLocal;
  varying vec3 vAt;
  varying float vDark;
  void main() {
    float s = aCurtain.x, k = aCurtain.z, t = uTime * .02;
    float over = mix(100., 420., aCurtain.y * aCurtain.y * .45 + aCurtain.y * .55), drift = s + k * .4, a = s * 6.28319;
    float wave = sin(a * 2. + k * 2.1 + t) * .045 + sin(a * 5. - t * 1.7 + k * 4.) * .016 + sin(a * 12. + t * 3. + k) * .0050 + sin(a * 29. - t * 5.) * .0016;
    float co = .33 + mod(k, 3.) * .03 + wave * .6;     // three around the north pole, three around the south
    vec3 n = vec3(sin(co) * cos(a), k < 3. ? cos(co) : -cos(co), sin(co) * sin(a)) * uGlobe;
    vDark = smoothstep(.05, -.12, dot(n, uOrbit * uStar) * min(uStarPower, 1.));
    vLocal = n * (R + over) - HERE; vAt = vec3(drift, aCurtain.y, k);
    vDark *= 1. - .9 * smoothstep(.2, .6, dot(n, -normalize(vLocal)));     // from straight above a curtain is only a thin line
    gl_Position = projectionMatrix * viewMatrix * vec4((normalize(vLocal) * uOrbit) * 890. + uFace, 1.);
  }
`;
const AURORA_FRAG = COMMON + ORBIT + /* glsl */`
  uniform float uAurora;
  varying vec3 vLocal, vAt;
  varying float vDark;
  void main() {
    float d = length(vLocal); vec2 hit = sphere(vLocal / d, R + 4.);
    if (hit.x > 0. && hit.x < d) discard;
    float s = vAt.x, h = vAt.y, k = vAt.z, t = uTime * .03;
    float rays = texture2D(uNoise, vec2(s * 9. + t * .35, k * .37 + t * .05)).r * .55 + texture2D(uNoise, vec2(s * 37. - t * .6, k * .21 + .4)).g * .45;
    float patches = smoothstep(.36, .66, texture2D(uNoise, vec2(s - t * .12, k * .29 + t * .03)).r);
    float tall = .22 + .7 * rays, up = smoothstep(0., .035, h) * exp(-h / (tall * .30));
    vec3 c = mix(vec3(.10, 1., .42), vec3(.10, .62, .75), smoothstep(.05, .32, h)); c = mix(c, vec3(.72, .12, .62), smoothstep(.22, .62, h));
    c = mix(c, vec3(1., .12, .06), uApoc * .8);
    gl_FragColor = vec4(c * up * (.12 + 1.7 * rays * rays) * patches * uAurora * vDark * (1. + uPulse) * .34, 1.);
  }
`;

// ─── Meteors burning up over the Earth ──────────────────────────────────────

const METEOR_VERT = COMMON + ORBIT + /* glsl */`
  attribute vec2 aSeed;
  uniform float uShower;
  uniform vec3 uFace;
  varying vec2 vAt;
  varying float vLight;
  void main() {
    float rate = .16 + .22 * h11(aSeed.x * 3.1), t = uTime * rate + aSeed.x * 17., n = floor(t), f = fract(t), s = h11(n * 7.7 + aSeed.x * 131.), q = h11(s * 71.);
    float life = f / (.22 + .16 * q), along = .16 + .42 * s, across = (h11(s * 33.) - .5) * .66;
    along = (s - .5) * 1.5; across *= 2.6;
    vec3 p = vec3(-sin(across), cos(across) * cos(along), -cos(across) * sin(along)) * (R + 175.);
    vec3 v = normalize(vec3((q - .5) * 1.1, -.42, -.35 + .5 * h11(s * 11.)));
    float run = 520. + 500. * q; vec3 head = p + v * run * min(life, 1.) - HERE, tail = p + v * run * max(min(life, 1.) - .34, 0.) - HERE;
    vec3 a = normalize(head) * uOrbit, b = normalize(tail) * uOrbit, at = mix(b, a, position.x + .5);
    vec3 side = normalize(cross(at, a - b + 1e-5));
    vAt = vec2(position.x + .5, position.y * 2.); vLight = step(life, 1.25) * step(aSeed.y, uShower) * smoothstep(1.25, .7, life) * (.5 + 1.5 * q * q);
    gl_Position = vLight <= 0. ? vec4(2., 2., 2., 1.) : projectionMatrix * viewMatrix * vec4((at + side * position.y * .0052 * (.5 + q)) * 870. + uFace, 1.);
  }
`;
const METEOR_FRAG = COMMON + /* glsl */`
  varying vec2 vAt;
  varying float vLight;
  void main() {
    float across = exp(-vAt.y * vAt.y * 9.), head = smoothstep(.90, .99, vAt.x);
    vec3 c = mix(vec3(1., .42, .12), vec3(.55, 1., .82), smoothstep(.2, .95, vAt.x)) * vAt.x * vAt.x + vec3(1., .96, .9) * head * 3.;
    gl_FragColor = vec4(mix(c, vec3(1., .35, .08) * vAt.x * 2., uApoc) * across * vLight * 1.5, 1.);
  }
`;

// ─── Snow: ice crystals adrift, turning in the sunlight ─────────────────────

const ICE_VERT = COMMON + /* glsl */`
  attribute vec4 aSeed;
  uniform float uScale;
  varying float vLight;
  varying float vSpin;
  void main() {
    vec3 p = fract(aSeed.xyz + uTime * vec3(.007, -.005, .012) * (.4 + aSeed.w) + sin(uTime * .1 + aSeed.yzx * 40.) * .012) * vec3(26., 15., 20.) - vec3(13., 7.5, 21.);
    float d = distance(p, uEye), turn = uTime * (.8 + aSeed.w * 2.4) + aSeed.x * 90., glint = pow(.5 + .5 * sin(turn), 18.);
    vLight = step(aSeed.w, uSnow) * (.45 + 4. * glint) * smoothstep(.6, 2.5, d) * smoothstep(21., 14., -p.z); vSpin = turn * .3;
    gl_Position = vLight < .002 ? vec4(2., 2., 2., 1.) : projectionMatrix * viewMatrix * vec4(p + uEye, 1.);
    float size = uScale * (.055 + .09 * aSeed.z * aSeed.z) / max(d, .6); gl_PointSize = clamp(size, 2., uScale * .03); vLight *= min(1., size / 2.);
  }
`;
const ICE_FRAG = COMMON + /* glsl */`
  varying float vLight;
  varying float vSpin;
  void main() {
    vec2 q = gl_PointCoord * 2. - 1.; float c = cos(vSpin), s = sin(vSpin), r = length(q); q = mat2(c, s, -s, c) * q;
    float a = exp(-r * r * 5.) * .8 + exp(-abs(q.x) * 16. - abs(q.y) * 3.5) + exp(-abs(q.y) * 16. - abs(q.x) * 3.5);
    gl_FragColor = vec4(mix(vec3(.62, .76, 1.), vec3(1., .55, .35), uApoc) * a * vLight * smoothstep(1., .7, r), 1.);
  }
`;

// ─── The sun in the lens ────────────────────────────────────────────────────

const COMBINE_FRAG = COMMON + /* glsl */`
  uniform sampler2D uScene, uShafts;
  uniform float uStarPower;
  uniform vec4 uGlare;                 // where the sun is in the picture, shape of the picture, in front
  varying vec2 vUv;
  void main() {
    vec3 c = texture2D(uScene, vUv).rgb;

    // The sun is too bright for any lens: rays and a veil, as far as it is not covered
    if (uGlare.w > 0. && uStarPower > .1) {
      float seen = 0.;
      for (int i = 0; i < 8; i++) { float t = float(i) * .785; seen += step(6., luma(textureLod(uScene, uGlare.xy + vec2(cos(t) / uGlare.z, sin(t)) * (i % 2 == 0 ? .004 : .002), 0.).rgb)) * .125; }
      vec2 o = (vUv - uGlare.xy) * vec2(uGlare.z, 1.); float d = length(o), t = atan(o.y, o.x), rays = 0.;
      for (int i = 0; i < 3; i++) { float x = abs(sin(t + .26 + float(i) * 1.0472)) * d; rays += exp(-x * 520. / (1. + d * 6.)) * exp(-d * (i == 0 ? 7. : 11.)); }
      c += vec3(1., .93, .82) * uStarPower * seen * (rays * .042 + .0010 / (d + .05) * exp(-d * 3.));
    }
    gl_FragColor = vec4(c, texture2D(uShafts, vUv).b);
  }
`;

export const SHADERS = {
  SKY_VERT, SKY_FRAG, STAR_VERT, STAR_FRAG, AURORA_VERT, AURORA_FRAG, METEOR_VERT, METEOR_FRAG, ICE_VERT, ICE_FRAG, COMBINE_FRAG,
};
