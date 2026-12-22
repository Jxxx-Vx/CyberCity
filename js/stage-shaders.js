// stage-shaders.js — GLSL shared by the scenes that run on stage.js: common
// helpers and the full-screen passes (light shafts, contact shadows, lens).

export const COMMON = /* glsl */`
  precision highp float;
  precision highp sampler2DShadow;
  uniform float uTime, uWind, uFog, uNight, uSnow, uWet, uApoc, uPulse, uClip;
  uniform vec3 uEye, uSun, uSunColor, uSkyTop, uSkyLow, uHaze;
  uniform vec4 uFlash;                 // brightest lightning or meteor: position, strength
  uniform sampler2D uNoise;
  uniform sampler2DShadow uShadow;
  uniform mat4 uShadowMatrix;

  float h11(float p) { p = fract(p * .1031); p *= p + 33.33; p *= p + p; return fract(p); }
  float h21(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float sat(float x) { return clamp(x, 0., 1.); }
  vec3 toLinear(vec3 c) { return c * (c * (c * .305306 + .682171) + .012523); }
  float luma(vec3 c) { return dot(c, vec3(.2126, .7152, .0722)); }
  float phase(float c, float g) { float k = 1. + g * g - 2. * g * c; return (1. - g * g) / (k * sqrt(k)) * .0796; }
`;

// ─── Full-screen passes ─────────────────────────────────────────────────────

const SCREEN_VERT = /* glsl */`
  varying vec2 vUv;
  void main() { vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }
`;

const COPY_FRAG = /* glsl */`
  precision highp float;
  uniform sampler2D uScene;
  uniform highp sampler2D uDepth;
  varying vec2 vUv;
  void main() { gl_FragColor = texture2D(uScene, vUv); gl_FragDepth = texture2D(uDepth, vUv).r; }
`;

// Half-size: r = sunlight scattered in the air, g = contact shadows, b = depth
const SHAFT_FRAG = COMMON + /* glsl */`
  uniform highp sampler2D uDepth;
  uniform mat4 uUnproject;
  uniform vec2 uResolution;
  varying vec2 vUv;
  vec3 at(vec2 uv) { vec4 q = uUnproject * vec4(vec3(uv, textureLod(uDepth, uv, 0.).r) * 2. - 1., 1.); return q.xyz / q.w; }
  void main() {
    vec3 w = at(vUv), ray = w - uEye; float d = length(ray); ray /= d;
    float noise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));

    float far = min(d, 95.), sum = 0., last = 0.;
    for (int i = 0; i < 22; i++) {
      float s = (float(i) + noise) / 22.; s = s * s * .6 + s * .4;
      float t = s * far; vec3 p = uEye + ray * t;
      vec3 q = (uShadowMatrix * vec4(p, 1.)).xyz * .5 + .5;
      float lit = any(greaterThan(abs(q - .5), vec3(.499))) ? 1. : textureLod(uShadow, vec3(q.xy, q.z - .0004), 0.);
      float smoke = .45 + 1.1 * textureLod(uNoise, p.xz * .023 + vec2(p.y * .03 - uTime * .004, uTime * .003), 0.).r;
      sum += lit * smoke * exp(-max(p.y, 0.) * .045) * (t - last); last = t;
    }
    float scatter = sum * .0120 * uFog;

    float ao = 0.;
    if (d < 60.) {
      vec2 px = 1. / uResolution;
      vec3 r = at(vUv + vec2(px.x, 0.)) - w, l = w - at(vUv - vec2(px.x, 0.)), u = at(vUv + vec2(0., px.y)) - w, b = w - at(vUv - vec2(0., px.y));
      vec3 n = normalize(cross(dot(r, r) < dot(l, l) ? r : l, dot(u, u) < dot(b, b) ? u : b));
      float size = clamp(.42 / d, .004, .12);
      for (int i = 0; i < 9; i++) {
        float a = (float(i) + noise) * 2.4, k = sqrt((float(i) + .5) / 9.) * size;
        vec3 o = at(vUv + vec2(cos(a) * uResolution.y / uResolution.x, sin(a)) * k) - w; float m = length(o);
        ao += max(0., dot(n, o) / (m + .02) - .12) * smoothstep(1.3, .2, m);
      }
      ao = ao / 9. * 2.1 * smoothstep(60., 35., d);
    }
    gl_FragColor = vec4(scatter, clamp(1. - ao, 0., 1.), d, 1.);
  }
`;

const SHAFT_BLUR = /* glsl */`
  precision highp float;
  uniform sampler2D uInput;
  uniform vec2 uStep;
  varying vec2 vUv;
  void main() {
    vec4 c = texture2D(uInput, vUv); vec3 sum = vec3(c.rg, 1.) * .3;
    sum = vec3(c.rg * .3, .3);
    for (int i = 1; i <= 4; i++) for (int s = -1; s <= 1; s += 2) {
      vec4 t = texture2D(uInput, vUv + uStep * float(i * s) * 1.3);
      float near = exp(-abs(t.b - c.b) / (c.b * .05 + .1)), g = exp(-float(i * i) * .11) * .25;
      sum += vec3(t.r, t.g, 1.) * vec3(g * (near * .8 + .2), g * near, 0.);
      sum.b += g * near;
      c.a += g * (near * .8 + .2);
    }
    gl_FragColor = vec4(sum.r / (c.a - .7), sum.g / sum.b, c.b, 1.);
  }
`;

const DOWN_FRAG = /* glsl */`
  precision highp float;
  uniform sampler2D uInput; uniform vec2 uTexel; uniform float uFirst;
  varying vec2 vUv;
  vec3 s(float x, float y) { vec3 c = texture2D(uInput, vUv + uTexel * vec2(x, y)).rgb; return uFirst > .5 ? c / (1. + max(c.r, max(c.g, c.b)) * .06) : c; }
  void main() {
    vec3 c = s(0., 0.) * .125 + (s(-2., 2.) + s(2., 2.) + s(-2., -2.) + s(2., -2.)) * .03125;
    c += (s(0., 2.) + s(-2., 0.) + s(2., 0.) + s(0., -2.)) * .0625 + (s(-1., 1.) + s(1., 1.) + s(-1., -1.) + s(1., -1.)) * .125;
    gl_FragColor = vec4(min(max(c, 0.), 60.), 1.);
  }
`;
const UP_FRAG = /* glsl */`
  precision highp float;
  uniform sampler2D uInput; uniform vec2 uTexel;
  varying vec2 vUv;
  void main() {
    vec3 c = texture2D(uInput, vUv).rgb * .25; vec2 t = uTexel;
    for (int i = -1; i <= 1; i += 2) {
      c += (texture2D(uInput, vUv + vec2(t.x * float(i), 0.)).rgb + texture2D(uInput, vUv + vec2(0., t.y * float(i))).rgb) * .125;
      c += (texture2D(uInput, vUv + t * vec2(float(i), 1.)).rgb + texture2D(uInput, vUv + t * vec2(float(i), -1.)).rgb) * .0625;
    }
    gl_FragColor = vec4(c, .62);
  }
`;

const FINAL_FRAG = COMMON + /* glsl */`
  uniform sampler2D uScene, uBloom;
  uniform vec2 uResolution;
  uniform float uBloomAmount, uExposure;
  uniform vec4 uFocus;        // blurred nearer than x..y and farther than z..w metres
  uniform vec2 uBlur;         // how much, in pixels at 1080p
  varying vec2 vUv;

  float blurAt(float d) { return max((1. - smoothstep(uFocus.x, uFocus.y, d)) * uBlur.x, smoothstep(uFocus.z, uFocus.w, d) * uBlur.y) * uResolution.y / 1080.; }

  // AgX, Benjamin Wrensch's fit of Troy Sobotka's transform
  vec3 agx(vec3 c) {
    c = mat3(.842479062253094, .0423282422610123, .0423756549057051, .0784335999999992, .878468636469772, .0784336, .0792237451477643, .0791661274605434, .879142973793104) * c;
    c = clamp((log2(max(c, 1e-10)) + 12.47393) / 16.5, 0., 1.);
    vec3 a = c * c, b = a * a;
    c = 15.5 * b * a - 40.14 * b * c + 31.96 * b - 6.868 * a * c + .4298 * a + .1191 * c - .00232;
    float l = luma(c); c = pow(max(c, 0.), vec3(1.30)); c = l + (c - l) * 1.42;     // richer look
    return mat3(1.19687900512017, -.0528968517574562, -.0529716355144438, -.0980208811401368, 1.15190312990417, -.0980434501171241, -.0990297440797205, -.0989611768448433, 1.15107367264116) * c;
  }

  void main() {
    vec4 s = texture2D(uScene, vUv); vec2 px = 1. / uResolution, mid = vUv - .5;
    vec3 c = s.rgb; float r = blurAt(s.a);
    if (r > .6) {        // golden-angle bokeh; sharp things in front never smear back
      float w = 1.; vec3 sum = c;
      for (int i = 1; i < 26; i++) {
        float a = float(i) * 2.39996, k = sqrt(float(i) / 26.) * r;
        vec4 t = textureLod(uScene, vUv + vec2(cos(a), sin(a)) * k * px, 0.);
        float use = t.a > s.a - .5 ? 1. : smoothstep(k - 1., k + 1., blurAt(t.a));
        sum += t.rgb * use; w += use;
      }
      c = sum / w;
    } else {             // light sharpening where in focus
      vec3 n = texture2D(uScene, vUv + vec2(px.x, 0.)).rgb + texture2D(uScene, vUv - vec2(px.x, 0.)).rgb + texture2D(uScene, vUv + vec2(0., px.y)).rgb + texture2D(uScene, vUv - vec2(0., px.y)).rgb;
      vec3 sharp = c + (c - n * .25) * .22; c = clamp(sharp, c * .6, c * 1.5);
    }
    vec2 ca = mid * dot(mid, mid) * .006;
    vec3 bloom = vec3(texture2D(uBloom, vUv + ca).r, texture2D(uBloom, vUv).g, texture2D(uBloom, vUv - ca).b);
    c = mix(c, bloom, uBloomAmount);
    c *= uExposure * (1. - dot(mid, mid) * .72);
    c = agx(c);
    // Grade: cool shadows, warm highlights
    float l = luma(c);
    c += mix(vec3(-.012, .002, .020), vec3(.018, .006, -.014), smoothstep(.08, .7, l)) * (1. - uApoc);
    c += (h21(gl_FragCoord.xy + fract(uTime) * 61.) - .5) * .016;
    gl_FragColor = vec4(clamp(c, 0., 1.), 1.);
  }
`;

export const PASSES = { SCREEN_VERT, COPY_FRAG, SHAFT_FRAG, SHAFT_BLUR, DOWN_FRAG, UP_FRAG, FINAL_FRAG };
