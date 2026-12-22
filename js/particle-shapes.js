// particle-shapes.js — Where the particles go for each shape (see particles.js)
//
// Each shape gives a position and a colour for every particle. About three units tall,
// centred on 0, facing +z.

const { random, floor, sqrt, sin, cos, abs, PI, exp, round } = Math;
const TURN = PI * 2, MAPS = new URL('../assets/earth/', import.meta.url).href;

const hex = (h) => [1, 3, 5].map(i => Math.pow(parseInt(h.slice(i, i + 2), 16) / 255, 1.6));
const RED = hex('#ff3a2e'), GOLD = hex('#ffc24a'), MINT = hex('#5dffc8'), VIOLET = hex('#9a5bff'), BLUE = hex('#2f6bff');
const CYAN = hex('#00f0ff'), PINK = hex('#ff2da8'), WHITE = hex('#c4d2ee'), ORANGE = hex('#ff7a1a');

const clamp = (x) => Math.min(1, Math.max(0, x));
const smooth = (a, b, x) => { x = clamp((x - a) / (b - a)); return x * x * (3 - 2 * x); };
const either = (a, b) => (random() < 0.5 ? a : b);
const spread = (x) => (random() * 2 - 1) * x;

// Somewhere on the surface of a box, given its middle and half its size
function onBox(x, y, z, w, h, d) {
  const face = random() * (w * h + w * d + h * d);
  if (face < w * h) return [x + spread(w), y + spread(h), z + either(-d, d)];
  if (face < w * h + w * d) return [x + spread(w), y + either(-h, h), z + spread(d)];
  return [x + either(-w, w), y + spread(h), z + spread(d)];
}

async function readMap(name, w, h) {
  const res = await fetch(MAPS + name);
  if (!res.ok) throw new Error(`Could not load ${name}`);
  const picture = await createImageBitmap(await res.blob(), { resizeWidth: w, resizeHeight: h, premultiplyAlpha: 'none' });
  const ctx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
  ctx.drawImage(picture, 0, 0);
  picture.close();
  return ctx.getImageData(0, 0, w, h).data;
}

// ─── Shapes ─────────────────────────────────────────────────────────────────

// Each returns a function that places particle i of n
const SHAPES = {
  lantern: () => (i, n) => {
    const q = i / n, a = random() * TURN;
    if (q > 0.93) { const r = sqrt(random()) * 0.5; return [[cos(a) * r, either(1.36, -1.36) + spread(0.07), sin(a) * r], GOLD]; }     // caps
    if (q > 0.85) { const y = spread(1), r = 0.4 * sqrt(1 - y * y) * random(); return [[cos(a) * r, y * 0.6 - 0.1, sin(a) * r], GOLD]; } // flame
    const rib = round(spread(15)) / 15, r = 1.12 * sqrt(1 - Math.pow(abs(rib), 3.2) * 0.78);
    return [[cos(a) * r, rib * 1.28 + spread(0.012), sin(a) * r], random() < 0.1 ? GOLD : RED];
  },

  earth: async () => {
    const w = 512, h = 256, [land, lights] = await Promise.all([readMap('heights.webp', w, h), readMap('earth.webp', w, h)]);
    return () => {
      for (let tries = 0; ; tries++) {
        const down = Math.acos(1 - 2 * random()), across = random(), at = (floor(down / PI * (h - 1)) * w + floor(across * (w - 1))) * 4, dry = land[at] >= 2;
        if (!dry && random() > 0.13 && tries < 40) continue;
        const r = dry ? 1.445 : 1.42, a = across * TURN;
        return [[-r * sin(down) * cos(a), r * cos(down), r * sin(down) * sin(a)], !dry ? BLUE : lights[at + 3] > 70 && random() < 0.75 ? GOLD : MINT];
      }
    };
  },

  city: () => {
    const towers = [];                    // tall ones are listed more often, so they get more particles
    for (let x = -4; x <= 4; x++) for (let z = -2; z <= 2; z++) {
      const height = 0.35 + (1 - (x / 4.6) ** 2) * (0.55 + random() * 1.45), tower = { x: x * 0.47 + spread(0.03), z: z * 0.5 + spread(0.03), height, half: 0.13 + random() * 0.05 };
      for (let n = 0; n < height * 12; n++) towers.push(tower);
    }
    return () => {
      const { x, z, height, half } = towers[floor(random() * towers.length)], q = random(), side = either(-half, half), GROUND = -0.95;
      if (q < 0.3) return [[x + side, GROUND + random() * height, z + either(-half, half)], CYAN];                                       // upright edges
      if (q < 0.48) return [either([x + side, GROUND + height, z + spread(half)], [x + spread(half), GROUND + height, z + side]), PINK];   // roof edges
      const floorNo = floor(random() * height / 0.075), column = floor(random() * 5) - 2, along = column / 2.6 * half + spread(0.009), y = GROUND + (floorNo + 0.5) * 0.075;
      const lit = sin(x * 91 + z * 57 + floorNo * 12.9 + column * 7.7) > 0.55;
      return [either([x + side, y, z + along], [x + along, y, z + side]), lit ? GOLD : VIOLET];                                          // windows
    };
  },

  wave: () => (i, n) => {
    const across = floor(sqrt(n)), x = (i % across) / across * 2 - 1, z = floor(i / across) / across * 2 - 1;
    return [[x * 2.9, 0, z * 2], x + z > 0.3 ? PINK : x + z > -0.5 ? VIOLET : CYAN];
  },

  // Swims towards +x
  koi: () => {
    const girth = (s) => 0.47 * sqrt(clamp(1 - (1 - clamp(s / 0.3)) ** 2.2)) * (1 - 0.74 * smooth(0.3, 1, s)), spine = (s) => 1.75 - 2.8 * s;   // s: 0 at the nose, 1 at the tail
    const patch = (x, y, z) => sin(x * 3.1 + 1.3) + sin(y * 4.3 + x * 2 + 0.4) + sin(z * 5 + x * 1.7) > 0.55;
    return (i, n) => {
      const q = i / n;
      if (q < 0.66) {                     // body, most of it along the edges of scales
        let s, a;
        do {
          if (random() < 0.72) { const row = floor(random() * 36), arc = spread(1.35); s = 0.17 + (row + 0.95 * cos(arc)) / 36 * 0.83; a = (floor(random() * 20) + 0.5 * (row % 2) + 0.55 * sin(arc)) / 20 * TURN; }
          else { s = random(); a = random() * TURN; }
          s = Math.max(0.003, Math.min(1, s));
        } while (random() > girth(s) / 0.47 + 0.12);
        const x = spine(s), y = sin(a) * girth(s), z = cos(a) * girth(s) * 0.72, red = (s < 0.13 && y > 0 && random() < 0.75) || (patch(x, y, z) && y > -0.2);
        return [[x, y, z], red ? RED : y < -0.24 ? GOLD : WHITE];
      }
      if (q < 0.83) {                     // forked tail
        const v = spread(1), out = sqrt(random()), length = 1.05 * (0.5 + 0.62 * abs(v) ** 1.2), a = (round(v * 13) / 13 * 0.75 + v * 0.25) * 0.82;
        return [[spine(1) + 0.06 - cos(a) * out * length, sin(a) * out * length * 1.15, spread(0.015) + sin(out * 5 + v * 3) * 0.05], out > 0.86 ? CYAN : random() < 0.35 ? PINK : ORANGE];
      }
      if (q < 0.89) { const u = random(), v = random(), s = 0.27 + u * 0.34; return [[spine(s) - v * 0.2, girth(s) * 0.97 + v * 0.36 * sin(PI * clamp(u * 0.8 + 0.2)), spread(0.01)], v > 0.85 ? CYAN : ORANGE]; }   // top fin
      const side = either(-1, 1);
      if (q < 0.965) {                    // side fins
        const small = random() < 0.3, s = small ? 0.66 : 0.3, length = small ? 0.36 : 0.66, v = spread(1), out = sqrt(random());
        return [[spine(s) - out * length * (0.62 + 0.3 * v), -girth(s) * 0.55 - out * length * (0.38 - 0.2 * v), side * (girth(s) * 0.55 + out * length * 0.72 * cos(v * 0.5))], out > 0.85 ? CYAN : ORANGE];
      }
      if (q < 0.98) { const a = random() * TURN, r = 0.05 * sqrt(random()); return [[spine(0.085) + cos(a) * r, 0.1 + sin(a) * r, side * (girth(0.085) * 0.72 + 0.01)], CYAN]; }   // eyes
      const u = random();
      return [[spine(0.01) + u * 0.2, -0.08 - u * u * 0.24, side * (0.1 + u * 0.16)], GOLD];      // whiskers
    };
  },

  torii: () => (i, n) => {
    const q = i / n, a = random() * TURN;
    if (q < 0.34) { const y = -1.25 + random() * 2.2, foot = y < -1.02, r = (0.125 - 0.012 * y) * (foot ? 1.3 : 1); return [[either(-1, 1) * (1.02 - 0.07 * y) + cos(a) * r, y, sin(a) * r], foot ? VIOLET : random() < 0.12 ? ORANGE : RED]; }   // pillars
    if (q < 0.46) return [onBox(0, 0.5, 0, 1.32, 0.075, 0.07), random() < 0.12 ? ORANGE : RED];
    if (q < 0.6) { const p = onBox(0, 0.98, 0, 1.55, 0.07, 0.1); p[1] += 0.13 * abs(p[0] / 1.6) ** 2.4; return [p, RED]; }
    if (q < 0.8) { const p = onBox(0, 1.14, 0, 1.8, 0.065, 0.17); p[1] += 0.24 * abs(p[0] / 1.7) ** 2.6; return [p, p[1] > 1.19 ? PINK : VIOLET]; }           // roof
    if (q < 0.84) return [onBox(0, 0.74, 0.03, 0.13, 0.16, 0.05), GOLD];                                                                                      // name plate
    if (q < 0.89) { const x = spread(1), r = 0.03 + 0.012 * sin(x * 70 + a); return [[x * 0.95, 0.3 - 0.16 * (1 - x * x) + cos(a) * r, 0.13 + sin(a) * r], GOLD]; }   // rope
    if (q < 0.91) { const x = (floor(random() * 4) - 1.5) * 0.4, v = random(); return [[x + (floor(v * 4) % 2 ? 0.035 : -0.035) + spread(0.025), 0.26 - 0.16 * (1 - x * x) - v * 0.26, 0.15], WHITE]; }   // paper
    const r = 0.35 + floor(random() * 9) * 0.24;
    return [[cos(a) * r, -1.28, sin(a) * r * 0.8], either(CYAN, BLUE)];                                                                                      // rings on the water
  },
};

export const SHAPE_NAMES = Object.keys(SHAPES);

// { positions, colors } for a shape, made the first time it is asked for
const made = {};
export async function getShape(name, count) {
  if (made[name]) return made[name];
  const place = await SHAPES[name](), positions = new Float32Array(count * 3), colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const [position, color] = place(i, count);
    positions.set(position, i * 3);
    colors.set(color, i * 3);
  }
  return (made[name] = { positions, colors });
}
