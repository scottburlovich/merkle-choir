// Scenes for the visual field: procedural backgrounds and a mark beside each name. No images and no
// dependencies: everything is canvas drawing, and static layers are pre-rendered once per resize.
//
// A scene: { label, halo (text outline colour), markW (px left of the text reserved for the mark),
// animated, build(w, h) -> state, frame(ctx, state, w, h, now),
// spawn(random, w, h) -> path params, path(params, life 0..1, now) -> {x, y, scale?, rot?, a?},
// mark(ctx, state, spark, x, y, alpha, color, now), onSpark?(state, spark, w, h, now) }
// The scene decides how names arrive and move; the field keeps them apart and out of the UI.

import { daylight, mix, palette, skyArc } from './daytime.js';
import { gustAt } from './weather.js';
import { SEAS, createLife, drawFloorLight, drawUnderside, drawIce, drawKelp, drawLife, iceFloes, paintSea } from './sea.js';

const TAU = Math.PI * 2;

function rng(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function rgba(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

function layer(w, h) {
  const c = document.createElement('canvas');
  const dpr = window.devicePixelRatio || 1;
  c.width = Math.max(1, Math.round(w * dpr));
  c.height = Math.max(1, Math.round(h * dpr));
  const g = c.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  return [c, g];
}

// Soft round glow sprites, cached per colour and whole radius (cheaper than shadowBlur every frame). The
// radius is rounded here, not by callers: a fractional one would add a new canvas every frame.
const sprites = new Map();
export function glow(color, r) {
  r = Math.max(1, Math.round(r));
  const key = `${color}|${r}`;
  let c = sprites.get(key);
  if (!c) {
    let g;
    [c, g] = layer(r * 2, r * 2);
    const grad = g.createRadialGradient(r, r, 0, r, r, r);
    grad.addColorStop(0, rgba(color, 1));
    grad.addColorStop(0.22, rgba(color, 0.55));
    grad.addColorStop(1, rgba(color, 0));
    g.fillStyle = grad;
    g.fillRect(0, 0, r * 2, r * 2);
    sprites.set(key, c);
  }
  return c;
}

const sprite = (ctx, color, r, x, y, alpha) => {
  r = Math.max(1, Math.round(r)); // whole radii keep the sprite cache small
  ctx.globalAlpha = alpha;
  ctx.drawImage(glow(color, r), x - r, y - r, r * 2, r * 2);
};

// A ridge line: 129 points across the width, built like a real range: `count` mountains at random
// spacing (so no two ranges line up), the outline being whichever is highest at each point.
// style 'peaks': a massif, as in the high ranges: one dominant summit with lower ones clustered round it,
// steep flanks that bulge or sag, with shoulders, notches and a jagged edge. style 'hills': rounded and lower.
export function ridge(r, w, base, amp, count = 5, style = 'peaks') {
  const n = 257;
  const hs = new Array(n).fill(0);
  const gap = 1.2 / count;
  const hills = style === 'hills';
  const xs = [];
  for (let x = -0.1 - r() * gap; x < 1.1; x += gap * (0.6 + 0.8 * r())) xs.push(x);
  const main = 0.2 + 0.6 * r(); // the dominant summit's place
  // Each flank its own curve: below 1 it bulges (a buttress), above 1 it sags (a cirque or col).
  const flank = (t, p) => (hills ? 0.5 - 0.5 * Math.cos(Math.PI * t) : t ** p);
  const mount = (x, h, left, right, pl, pr) => {
    for (let i = 0; i < n; i++) {
      const d = i / (n - 1) - x;
      const t = 1 - Math.abs(d) / (d < 0 ? left : right);
      if (t > 0) hs[i] = Math.max(hs[i], h * flank(t, d < 0 ? pl : pr));
    }
  };
  for (const x of xs) {
    const near = 1 - Math.min(1, Math.abs(x - main) * 2.2); // 1 at the massif's heart
    const h = hills ? amp * (0.45 + 0.55 * r()) : amp * (0.3 + 0.35 * r() ** 1.4 + 0.35 * near);
    const side = () => gap * (hills ? 0.9 + 0.6 * r() : 0.45 + 0.45 * r());
    mount(x, h, side(), side(), 0.7 + 0.9 * r(), 0.7 + 0.9 * r());
  }
  if (!hills) mount(main, amp, gap * (0.6 + 0.5 * r()), gap * (0.6 + 0.5 * r()), 0.75 + 0.6 * r(), 0.75 + 0.6 * r()); // the main summit
  // Blunt the summits: weathered rock, not needles (a moving average over ~2.5% of the width).
  const R = 3;
  const sm = hs.map((_, i) => {
    let sum = 0;
    for (let j = -R; j <= R; j++) sum += hs[Math.min(n - 1, Math.max(0, i + j))];
    return sum / (2 * R + 1);
  });
  hs.splice(0, n, ...sm);
  // Roughness in octaves: broad shoulders and notches along the flanks, then crags, then a fine jagged
  // edge; on peaks, strongest high up but never smooth lower down.
  const octaves = hills ? [[5, 0.05], [13, 0.025]] : [[6, 0.13], [15, 0.09], [37, 0.055], [90, 0.032], [200, 0.016]];
  const noise = octaves.map(([k, a]) => {
    const v = Array.from({ length: k + 2 }, () => r() * 2 - 1);
    return (u) => {
      const f = u * k;
      const j = Math.floor(f);
      const s = k > 30 ? f - j : (1 - Math.cos(Math.PI * (f - j))) / 2; // fine octaves straight-sided: crisp, rocky
      return a * (v[j] * (1 - s) + v[j + 1] * s);
    };
  });
  return hs.map((h, i) => {
    const u = i / (n - 1);
    const nz = noise.reduce((sum, f) => sum + f(u), 0) * amp;
    return [u * w, base - h - nz * (hills ? 1 : 0.35 + 0.65 * Math.min(1, h / amp))];
  });
}

// Conifers along a ridge line, for the near hills: [x, height] in px, stable for the scene.
function treeline(r, w, h) {
  const trees = [];
  for (let x = r() * 6; x < w; x += 3 + r() * 7) if (r() < 0.8) trees.push([x, h * (0.008 + 0.014 * r())]);
  return trees;
}


// ---------------------------------------------------------------- space

// A comet: slow, with a glowing coma and a long soft tail (no meteors: those happen in an atmosphere).
function launchComet(st, w, h, now) {
  const fromLeft = st.r() < 0.5;
  st.comets.push({
    x: fromLeft ? -60 : w + 60,
    y: h * (0.1 + 0.35 * st.r()),
    vx: (fromLeft ? 1 : -1) * (w + 120) / COMET_MS,
    vy: (h * (0.05 + 0.15 * st.r())) / COMET_MS,
    born: now,
  });
}
const COMET_MS = 14000;
const NOVA_MS = 1800;

const space = {
  label: 'space',
  halo: '#03050d',
  markW: 18,
  animated: true,
  // Names emerge small near a vanishing point and accelerate outward, growing as they come closer.
  spawn(r, w, h) {
    return {
      cx: w * 0.45,
      cy: h * 0.5,
      th: r() * TAU,
      r0: 20 + r() * Math.min(w, h) * 0.2,
      dist: Math.max(w, h) * (0.12 + r() * 0.22),
      k: 1.3 + r() * 0.8,
    };
  },
  path(p, life) {
    const rr = p.r0 + p.dist * life ** p.k;
    return { x: p.cx + Math.cos(p.th) * rr * 1.3, y: p.cy + Math.sin(p.th) * rr * 0.75, scale: 0.7 + 0.55 * life };
  },
  build(w, h) {
    const r = rng(7);
    const [bg, g] = layer(w, h);
    const sky = g.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#02030a');
    sky.addColorStop(0.6, '#070b1f');
    sky.addColorStop(1, '#0e0b24');
    g.fillStyle = sky;
    g.fillRect(0, 0, w, h);

    g.globalCompositeOperation = 'lighter';
    const tints = ['#3b2a6b', '#0f4660', '#4d1c4d', '#1c2e6e', '#173f4f'];
    for (let i = 0; i < 6; i++) {
      const cx = r() * w;
      const cy = r() * h * 0.9;
      const rad = (0.18 + r() * 0.3) * Math.max(w, h);
      const n = g.createRadialGradient(cx, cy, 0, cx, cy, rad);
      const t = tints[i % tints.length];
      n.addColorStop(0, rgba(t, 0.26));
      n.addColorStop(0.5, rgba(t, 0.08));
      n.addColorStop(1, rgba(t, 0));
      g.fillStyle = n;
      g.fillRect(0, 0, w, h);
    }
    // Milky Way: a diagonal band where a third of the stars cluster.
    const count = Math.round((w * h) / 1100);
    const colors = ['#ffffff', '#cfd9ff', '#ffe9c7'];
    for (let i = 0; i < count; i++) {
      let x;
      let y;
      if (i % 3 === 0) {
        const t = r();
        x = t * w;
        y = h * 0.9 - t * h * 0.75 + (r() - 0.5) * (r() - 0.5) * h * 0.6;
      } else {
        x = r() * w;
        y = r() * h;
      }
      const s = r() ** 5 * 1.8 + 0.4;
      g.fillStyle = rgba(colors[i % 3], 0.2 + r() * 0.65);
      g.fillRect(x, y, s, s);
    }
    g.globalCompositeOperation = 'source-over';

    const twinkles = Array.from({ length: 90 }, () => ({
      x: r() * w,
      y: r() * h,
      size: 3 + r() * 4,
      p: r() * TAU,
      v: 0.0006 + r() * 0.0022,
      c: colors[Math.floor(r() * 3)],
    }));
    return { bg, twinkles, comets: [], novas: [], nextComet: performance.now() + 4000, r, w, h };
  },
  frame(ctx, st, w, h, now) {
    ctx.drawImage(st.bg, 0, 0, w, h);
    for (const t of st.twinkles) {
      const a = 0.15 + 0.85 * (0.5 + 0.5 * Math.sin(now * t.v + t.p)) ** 3;
      sprite(ctx, t.c, t.size, t.x, t.y, a);
    }
    if (now > st.nextComet) {
      launchComet(st, w, h, now);
      st.nextComet = now + COMET_MS + 10000 + st.r() * 20000;
    }
    st.comets = st.comets.filter((c) => now - c.born < COMET_MS && !c.gone);
    for (const c of st.comets) {
      const t = now - c.born;
      const x = c.x + c.vx * t;
      const y = c.y + c.vy * t;
      const fade = Math.min(1, t / 1500, (COMET_MS - t) / 1500);
      // The tail streams behind the direction of travel, widening and fading.
      const len = 220;
      const n = Math.hypot(c.vx, c.vy);
      const tx = x - (c.vx / n) * len;
      const ty = y - (c.vy / n) * len;
      // Swallowed by the black hole egg (S10): the head is gone where it fell in, and the tail
      // follows it in, so only the part not yet there is drawn. It never comes back out.
      const sink = st.sink;
      if (!c.eaten && sink && Math.hypot(x - sink.x, y - sink.y) < sink.r) c.eaten = { x, y, t };
      let hx = x;
      let hy = y;
      if (c.eaten) {
        const left = len - n * (t - c.eaten.t);
        if (left <= 0) {
          c.gone = true;
          continue;
        }
        hx = c.eaten.x;
        hy = c.eaten.y;
      }
      const grad = ctx.createLinearGradient(x, y, tx, ty);
      grad.addColorStop(0, `rgba(200, 230, 255, ${0.45 * fade})`);
      grad.addColorStop(1, 'rgba(200, 230, 255, 0)');
      ctx.globalAlpha = 1;
      ctx.strokeStyle = grad;
      ctx.lineCap = 'round';
      for (const [wd, a] of [[7, 0.25], [3, 0.6], [1.2, 1]]) {
        ctx.globalAlpha = a;
        ctx.lineWidth = wd;
        ctx.beginPath();
        ctx.moveTo(hx, hy);
        ctx.lineTo(tx, ty);
        ctx.stroke();
      }
      if (c.eaten) continue;
      sprite(ctx, '#cfe8ff', 14, x, y, 0.7 * fade);
      sprite(ctx, '#ffffff', 3, x, y, fade);
    }
    // Novas (accents): a flare and an expanding ring.
    st.novas = st.novas.filter((v) => now - v.born < NOVA_MS);
    for (const v of st.novas) {
      const p = (now - v.born) / NOVA_MS;
      sprite(ctx, v.c, 10 + 30 * (1 - p) * p * 4, v.x, v.y, 1 - p);
      ctx.globalAlpha = 0.6 * (1 - p);
      ctx.strokeStyle = v.c;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(v.x, v.y, 6 + 60 * p, 0, TAU);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  },
  onSpark(st, s, w, h, now) {
    if (s.kind === 'accent') st.novas.push({ x: st.r() * w, y: st.r() * h * 0.85, c: s.item.accent === 'wildcard' ? '#cfd9ff' : '#ffe9c7', born: now });
  },
  // A star igniting: glow plus a four-point flare that breathes.
  mark(ctx, st, s, x, y, alpha, color, now) {
    const sus = s.kind === 'sus';
    const age = now - s.born;
    const burst = Math.max(0, 1 - age / 600);
    sprite(ctx, color, (sus ? 20 : 10) + 14 * burst, x, y, alpha);
    sprite(ctx, '#ffffff', 3, x, y, alpha);
    const f = (sus ? 15 : 8) * (0.75 + 0.25 * Math.sin(now * 0.004 + s.born)) + 10 * burst;
    ctx.globalAlpha = alpha * 0.7;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x - f, y);
    ctx.lineTo(x + f, y);
    ctx.moveTo(x, y - f);
    ctx.lineTo(x, y + f);
    ctx.stroke();
  },
};

// ---------------------------------------------------------------- landscape

// ---------------------------------------------------------------- weather (landscape and ocean)

const CLEAR_WX = { sky: 'clear', cloud: 0, rain: 0, snow: 0, fog: 0, storm: 0, wind: 0.15 };

// Soft cloud banks: overlapping round puffs, flat-ish underneath, built once per colour and shape.
const cloudSprites = new Map();
function cloudSprite(color, variant) {
  const key = color + variant;
  if (cloudSprites.has(key)) return cloudSprites.get(key);
  const [c, g] = layer(520, 200);
  const r = rng(101 + variant);
  for (let i = 0; i < 16; i++) {
    const x = 70 + r() * 380;
    const rad = 34 + r() * 58 * (1 - Math.abs(x - 260) / 320);
    const y = 150 - rad * (0.55 + r() * 0.35);
    const grad = g.createRadialGradient(x, y, 0, x, y, rad);
    grad.addColorStop(0, rgba(color, 0.55));
    grad.addColorStop(0.6, rgba(color, 0.32));
    grad.addColorStop(1, rgba(color, 0));
    g.fillStyle = grad;
    g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  cloudSprites.set(key, c);
  return c;
}

function buildWeather(r, w, h) {
  return {
    clouds: Array.from({ length: 9 }, (_, i) => ({ x: r() * w * 1.4, y: h * (0.02 + r() * 0.34), k: 0.8 + r() * 0.9, v: i % 3, s: 0.6 + r() * 0.8 })),
    drops: Array.from({ length: 320 }, () => ({ x: r(), y: r(), v: 0.8 + r() * 0.5, l: 0.6 + r() * 0.6 })),
    flakes: Array.from({ length: 360 }, () => ({ x: r(), y: r(), v: 0.5 + r() * 0.8, s: 1 + r() * 2, p: r() * TAU })),
    ripples: Array.from({ length: 40 }, () => ({ x: r(), y: r(), p: r() })),
  };
}

// Brightness of a lightning flash `ms` after it struck: a bright stroke, a flicker, a fade.
export function flashLevel(ms) {
  if (ms < 0 || ms > 900) return 0;
  if (ms < 70) return 1;
  if (ms < 150) return 0.25;
  if (ms < 230) return 0.75;
  return 0.75 * (1 - (ms - 230) / 670);
}

// How overcast the sky is, 0..1: none in light cloud (scattered banks only), complete from cloud 0.8 up
// (cloudy, rain, snow, thunder), thinner in fog (a veil rather than a deck).
export function deckOf(wx) {
  const v = Math.min(1, Math.max(0, (wx.cloud - 0.45) / 0.35));
  return v * v * (3 - 2 * v) * (1 - wx.fog * 0.6 * (1 - wx.storm)); // a storm's cloud is opaque, fog or not
}

// The overcast deck, drawn over the ridges: solid cloud from the top of the view down to its base (baseY),
// hiding whatever stands above it, with a soft, ragged underside and texture drifting with the wind (rows
// that each move as one, so no gaps open). Rain and snow darken it; a storm makes it slate-dark, with heavy
// cells and scud hanging below the base. Below the base, a grey veil of falling rain or snow.
// The deck's colours: its lit top, its body, and its flat underside (in its own shadow, darkest in a storm).
function deckColours(wx, day) {
  const wet = Math.max(wx.rain, wx.snow);
  const storm = wx.storm;
  const lit = mix('#272c35', mix(mix('#d6dae0', '#9ca3ab', wet * 0.7), '#5d646d', storm), day);
  const base = mix('#14171d', mix(mix('#a7adb5', '#6f767f', wet * 0.7), '#353b44', storm), day);
  return { lit, base, under: mix(base, '#000000', 0.12 + 0.3 * storm) };
}

// Cloud texture: fractal value noise (several octaves of smoothed random lattice values), tiling across the
// width so the deck can scroll for ever. Turbulence like this is what gives real cloud undersides their
// ragged, shapeless edges, which no drawn outline can.
const hash2 = (i, j, seed) => {
  const v = Math.sin(i * 127.1 + j * 311.7 + seed * 74.7) * 43758.5453;
  return v - Math.floor(v);
};
function noise2(x, y, period, seed) {
  const i = Math.floor(x);
  const j = Math.floor(y);
  const fx = x - i;
  const fy = y - j;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const wrap = (k) => ((k % period) + period) % period;
  const a = hash2(wrap(i), j, seed);
  const b = hash2(wrap(i + 1), j, seed);
  const c = hash2(wrap(i), j + 1, seed);
  const d = hash2(wrap(i + 1), j + 1, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}
// 0..1 (mean about 0.5); x in 0..1 across one tile, which wraps seamlessly.
export function fbm(x, y, seed = 1, octaves = 5, base = 4, keep = 0.5) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  for (let o = 0, f = base; o < octaves; o++, f *= 2) {
    sum += amp * noise2(x * f, y * f, f, seed + o * 13);
    norm += amp;
    amp *= keep;
  }
  return sum / norm;
}

// How much cloud there is at a height `above` the base (in tenths of the view's height; negative below it),
// for a noise value n: solid well above the base, nothing well below, and between, ragged and wispy.
export function cloudDensity(above, n) {
  const v = Math.max(0, Math.min(1, (above + (n - 0.5) * 2.6 + 0.2) / 1.1));
  return v * v * (3 - 2 * v);
}

// The deck as two noise layers at low resolution (scaled up, which softens them further), rebuilt only when
// the base, the weather or the light changes; scrolled with the wind, the lower one faster (nearer).
const DECK_W = 320;
const DECK_H = 150;
const deckTex = [];
// The cloud's noise, which no weather changes: computed once per seed.
const deckNoiseCache = new Map();
function deckNoise(seed) {
  let f = deckNoiseCache.get(seed);
  if (f) return f;
  f = { n: new Float32Array(DECK_W * DECK_H), relief: new Float32Array(DECK_W * DECK_H), swell: new Float32Array(DECK_W * DECK_H) };
  const dv = 6 / DECK_W;
  for (let py = 0; py < DECK_H; py++) {
    for (let px = 0; px < DECK_W; px++) {
      const u = px / DECK_W;
      // Large, soft masses, wider than tall (cloud lies in layers), with only faint finer detail.
      const v = (py / DECK_W) * 2.2;
      const form = (y) => fbm(u, y, seed, 4, 2, 0.42);
      const j = py * DECK_W + px;
      f.n[j] = form(v);
      // Light from above: where the cloud thickens downward it is a mass's top, lit; where it thins
      // downward, an underside in shadow. Gentle, so it shapes the masses without mottling them.
      f.relief[j] = form(v + dv) - form(v - dv);
      // In a storm, broad slow swells: lowerings that hang down and darker masses.
      f.swell[j] = fbm(u, py / DECK_W + 3, seed + 7, 2) - 0.5;
    }
  }
  deckNoiseCache.set(seed, f);
  return f;
}

// Computed while the page is idle, so the first overcast doesn't stall a frame (measured 67 ms).
globalThis.requestIdleCallback?.(() => { deckNoise(3); deckNoise(4); });

function deckLayer(k, wx, day, deck, baseY, h, seed) {
  // Fine steps, so a change of weather moves the cloud smoothly (the noise is computed once per seed
  // below, so a rebuild is cheap: measured stalls of 67 ms when every rebuild recomputed it).
  const key = [Math.round(baseY), Math.round(wx.storm * 100), Math.round(Math.max(wx.rain, wx.snow) * 100), Math.round(day * 100), seed].join();
  const t = (deckTex[k] ??= { key: null, c: null });
  if (t.key === key) return t.c;
  t.key = key;
  if (!t.c) {
    t.c = document.createElement('canvas');
    t.c.width = DECK_W;
    t.c.height = DECK_H;
  }
  const g = t.c.getContext('2d');
  const img = g.createImageData?.(DECK_W, DECK_H);
  if (!img?.data) return t.c;
  const { lit, base, under } = deckColours(wx, day);
  const rgb = (c) => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
  const [L, B, U] = [rgb(lit), rgb(base), rgb(under)];
  const span = h * 0.8; // the texture covers the top 80% of the view
  const storm = wx.storm;
  const F = deckNoise(seed);
  for (let py = 0; py < DECK_H; py++) {
    const y = (py / DECK_H) * span;
    const up = (baseY - y) / (h * 0.1); // tenths of the view above the base
    const top = y / Math.max(1, baseY); // 0 at the top of the view, 1 at the base
    for (let px = 0; px < DECK_W; px++) {
      const j = py * DECK_W + px;
      const n = F.n[j];
      const relief = F.relief[j] * (2.5 + 2 * storm);
      const swell = F.swell[j] * 2.4 * storm;
      const a = cloudDensity(up + swell, n);
      // Shade: lit at the top, darkening to the underside; brighter and darker billows within it.
      const sh = Math.min(1, Math.max(0, (top - 0.55) / 0.45 + swell * 0.25));
      // A storm's cloud lies in shelves: darker bands of underside between its layers.
      const shelf = storm * 0.35 * Math.max(0, Math.sin((top * 3.2 + n * 0.6) * Math.PI)) ** 6;
      const bright = (n - 0.5) * 0.9 + relief - shelf;
      const i = (py * DECK_W + px) * 4;
      for (let ch = 0; ch < 3; ch++) {
        const body = L[ch] + (B[ch] - L[ch]) * Math.min(1, top * 1.4);
        const v = body + (U[ch] - body) * sh;
        img.data[i + ch] = Math.max(0, Math.min(255, v + bright * (L[ch] - U[ch])));
      }
      img.data[i + 3] = a * 255;
    }
  }
  g.putImageData(img, 0, 0);
  return t.c;
}

// A rain shaft: a soft-edged curtain of falling rain, streaky, fading out toward the ground. Built once.
let shaftTex = null;
function shaftSprite() {
  if (shaftTex) return shaftTex;
  shaftTex = document.createElement('canvas');
  shaftTex.width = 64;
  shaftTex.height = 128;
  const g = shaftTex.getContext('2d');
  const img = g.createImageData?.(64, 128);
  if (!img?.data) return shaftTex;
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 64; x++) {
      const across = Math.sin((x / 63) * Math.PI) ** 1.5; // soft sides
      const down = Math.min(1, (1 - y / 127) * 1.6) * Math.min(1, y / 10 + 0.4); // merges into the base, fades out below
      const streak = 0.65 + 0.35 * fbm(x / 64, y / 1024, 9, 3); // vertical streaks
      const i = (y * 64 + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
      img.data[i + 3] = 255 * across * down * streak;
    }
  }
  g.putImageData(img, 0, 0);
  return shaftTex;
}

// Shafts of heavy rain hanging from a storm's base down to the ground beyond the meadow, drifting with
// the wind and leaning with it; they hide what is behind them. Drawn as a dark tint through the sprite.
function drawShafts(ctx, wx, st, w, h, baseY, colour, a) {
  if (a < 0.02) return;
  const tex = shaftSprite();
  const tint = (st.shaftTint ??= document.createElement('canvas'));
  if (tint.width !== 64) {
    tint.width = 64;
    tint.height = 128;
  }
  if (st.shaftColour !== colour) {
    st.shaftColour = colour;
    const g = tint.getContext('2d');
    g.clearRect?.(0, 0, 64, 128);
    g.globalCompositeOperation = 'source-over';
    g.drawImage(tex, 0, 0);
    g.globalCompositeOperation = 'source-in';
    g.fillStyle = colour;
    g.fillRect(0, 0, 64, 128);
    g.globalCompositeOperation = 'source-over';
  }
  const lean = 0.1 + wx.wind * 0.25;
  const bottom = h * 0.72;
  for (let k = 0; k < 3; k++) {
    const sw = w * (0.1 + 0.06 * k);
    const x = ((st.cloudRun * (0.35 + 0.1 * k) + k * w * 0.43) % (w + sw * 2)) - sw;
    ctx.save();
    ctx.translate(x, baseY - h * 0.03);
    ctx.transform(1, 0, -lean, 1, 0, 0);
    ctx.globalAlpha = a * (0.55 + 0.15 * k);
    ctx.drawImage(tint, 0, 0, sw, bottom - baseY + h * 0.03);
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}

// Lightning: a main channel from the cloud base to the ground with forked branches, drawn as a wide faint
// glow, a narrower halo and a bright core; and the cloud lit from inside around where it leaves the base.
// How strongly a flash lights the cloud and the scene: a distant flash (no strike seen) is dim.
const glowOf = (b) => (b.lines.length ? 1 : 0.35 + (b.near ?? 0));

function drawLightning(ctx, st, w, h, fl, day, baseY) {
  const lightCol = mix('#c8b8ff', '#e6ecff', day); // violet-white at night
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const b = st.bolt;
  const cx = b.glowX;
  const cy = baseY - h * 0.06;
  const r = w * 0.28;
  const a = fl * glowOf(b);
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
  g.addColorStop(0, rgba(lightCol, 0.75 * a));
  g.addColorStop(0.4, rgba(lightCol, 0.25 * a));
  g.addColorStop(1, rgba(lightCol, 0));
  ctx.fillStyle = g;
  ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
  ctx.restore();
  if (!b.lines.length) return; // a flash inside the cloud, no strike
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  // Inside the cloud the channel is seen dimly through it; below the base, in full.
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, w, baseY);
  ctx.clip();
  ctx.globalAlpha = fl * 0.35;
  ctx.strokeStyle = lightCol;
  for (const [line, weight] of b.lines) {
    ctx.lineWidth = 5 * weight;
    ctx.beginPath();
    line.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.stroke();
  }
  ctx.restore();
  ctx.beginPath();
  ctx.rect(0, baseY - h * 0.01, w, h);
  ctx.clip();
  const big = 0.7 + 0.9 * (b.near ?? 0.5); // nearer: a thicker, brighter channel
  for (const [lw0, a, col] of [[12, 0.14, lightCol], [5, 0.4, lightCol], [2.2, 1, '#ffffff']]) {
    const lw = lw0 * big;
    ctx.strokeStyle = col;
    ctx.globalAlpha = fl * a * (0.45 + 0.55 * (b.near ?? 0.5)); // further: fainter through the rain
    for (const [line, weight] of b.lines) {
      ctx.lineWidth = lw * weight;
      ctx.beginPath();
      line.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawDeck(ctx, wx, st, w, h, deck, day, baseY) {
  ctx.globalAlpha = 1; // the layers before may leave it lower
  const wet = Math.max(wx.rain, wx.snow);
  const { under } = deckColours(wx, day);
  // Around and below the base: precipitation as a veil, greying what is behind it. It fades in above the
  // base (no line), so the slopes glimpsed through the ragged base are as dim as the rain; heavy in a storm.
  if (wet > 0.05) {
    const k = deck * wet * (0.3 + 0.45 * wx.storm);
    const solid = Math.max(k, deck * 0.95 * wx.storm); // under a storm the slopes above the base are hidden
    const y0 = baseY - h * 0.25;
    const v = ctx.createLinearGradient(0, y0, 0, h * 0.75);
    const at = (y) => (y - y0) / (h * 0.75 - y0);
    v.addColorStop(0, rgba(under, 0));
    v.addColorStop(at(baseY - h * 0.15), rgba(under, solid));
    v.addColorStop(at(baseY), rgba(under, solid));
    v.addColorStop(at(baseY + h * 0.05), rgba(under, k));
    v.addColorStop(1, rgba(under, 0));
    ctx.fillStyle = v;
    ctx.fillRect(0, y0, w, h * 0.75 - y0);
  }
  const tw = w * 1.6; // one tile: wider than the view
  const prev = ctx.imageSmoothingEnabled;
  ctx.imageSmoothingEnabled = true;
  [
    [0, 1, 1, 0.75],
    [1, 0.55, 1.5, 0.65],
  ].forEach(([k, alpha, speed, seedOff]) => {
    const c = deckLayer(k, wx, day, deck, baseY, h, 3 + k);
    if (!c) return;
    const off = (((st.cloudRun * speed * seedOff) % tw) + tw) % tw;
    ctx.globalAlpha = deck * alpha;
    for (let x = -off; x < w; x += tw) ctx.drawImage(c, x, 0, tw, h * 0.8);
  });
  ctx.imageSmoothingEnabled = prev;
  ctx.globalAlpha = 1;
  drawShafts(ctx, wx, st, w, h, baseY, mix(under, '#000000', 0.15), deck * wx.storm * Math.min(1, wet * 1.3));
}

// Heights in the view. The camp stands at CAMP_M; the highest generated peak is PEAK_M (a high alpine range,
// not Himalayan). The range is far off, so a height shows against it that share of the way up from the foot
// of the range (eye level at that distance) to its highest peak.
export const CAMP_M = 1600;
export const PEAK_M = 4200;
export const altY = (m, footY, peakY) => footY - ((m - CAMP_M) / (PEAK_M - CAMP_M)) * (footY - peakY);

// The overcast's base above the camp, in metres: a stratocumulus deck (cloudy) about 1300 m up;
// nimbostratus (steady rain or snow) down to about 700 m; a thunderstorm's down to about 175 m (under 600 ft),
// lower the stronger the storm. So cloudy hides the upper half of the high range, rain and snow nearly all
// of it, and a storm all of it, down to the foot of the range.
export function cloudBaseM(wx) {
  const wet = Math.min(1, Math.max(wx.rain, wx.snow) / 0.6);
  return (1300 - 600 * wet) * (1 - 0.75 * wx.storm);
}

function drawClouds(ctx, wx, st, w, h, now, day) {
  const speed = 0.004 + wx.wind * 0.03; // px per ms
  // Distance travelled builds up frame by frame, so a change of wind changes the speed, not the place.
  st.cloudRun = (st.cloudRun ?? now * speed) + Math.min(100, Math.max(0, now - (st.cloudAt ?? now))) * speed;
  st.cloudAt = now;
  const deck = deckOf(wx); // the deck itself is drawn over the ridges (drawDeck)
  if (deck > 0.01) {
    // Behind the ridges, below the base: no blue sky under an overcast, only the same cloud's underside
    // receding to a paler band at the horizon.
    const { base, under } = deckColours(wx, day);
    const g = ctx.createLinearGradient(0, h * 0.3, 0, h * 0.65);
    g.addColorStop(0, rgba(under, deck));
    g.addColorStop(1, rgba(mix(under, base, 0.7 * (1 - wx.storm)), deck)); // under a storm, just as dark
    ctx.globalAlpha = 1;
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h * 0.75);
  }
  // Scattered banks for light cloud; they give way to the deck as the sky closes over.
  const n = Math.ceil(wx.cloud * (1 - wx.fog * 0.7) * (1 - deck) * st.wxs.clouds.length);
  if (!n) return;
  const lightA = (0.2 + 0.55 * wx.cloud) * (0.25 + 0.75 * day) * (1 - 0.45 * wx.rain);
  const darkA = (0.25 + 0.5 * wx.cloud) * (1 - day * 0.55);
  for (let i = 0; i < n; i++) {
    const c = st.wxs.clouds[i];
    const cw = 520 * c.k * 1.4;
    const x = ((c.x + st.cloudRun * c.s) % (w + cw * 2)) - cw;
    const ch = 200 * c.k;
    ctx.globalAlpha = lightA;
    ctx.drawImage(cloudSprite('#f3f5f8', c.v), x, c.y, cw, ch);
    ctx.globalAlpha = darkA;
    ctx.drawImage(cloudSprite('#2b3240', c.v), x, c.y + ch * 0.12, cw, ch);
  }
  ctx.globalAlpha = 1;
}

// size: the streaks' length (and width) relative to the landscape's; layers: how many times the drops
// are laid over the scene, offset, for denser rain (the ocean's is finer and thicker).
// Rain's slant (sideways per unit fallen) at time t (ms): a steady base wind, and in a storm separate
// gusts (weather.js gustAt) that drive the rain near-sideways at their height, then die back to the base.
export function rainSlant(wx, t) {
  return 0.12 + wx.wind * 0.5 + wx.storm * (0.2 + 1.1 * gustAt(t));
}

// In a blizzard, blowing snow: broad veils streaming across the whole view with the snow, the camp too,
// thickening as each gust drives more of it, so the near objects are half seen through it.
function drawBlowingSnow(ctx, wx, st, w, h, now, day) {
  const k = wx.storm * wx.snow;
  if (k < 0.05) return;
  const g = gustAt(now - 250) * wx.storm;
  const c = mix('#7d8796', '#f1f4f7', day);
  ctx.globalAlpha = Math.min(0.5, k * (0.12 + 0.22 * g)); // the white-out over everything
  ctx.fillStyle = c;
  ctx.fillRect(0, 0, w, h);
  const m = glow(c, 64);
  const run = st.snowRun ?? 0;
  for (let i = 0; i < 7; i++) {
    const span = w * 1.9;
    const x = (((w * 0.29 * i + run * (0.8 + 0.12 * i)) % span) + span) % span - w * 0.6;
    const y = h * (0.2 + 0.11 * i) + Math.sin(now * 0.0007 + i * 2.1) * h * 0.03;
    ctx.globalAlpha = Math.min(0.6, k * (0.18 + 0.4 * g) * (0.7 + 0.3 * Math.sin(i * 1.7)));
    ctx.drawImage(m, x, y - h * 0.18, w * 0.75, h * 0.36);
  }
  ctx.globalAlpha = 1;
}

// The depths rain and snow fall in, as a scale on size and speed: far, middle, near.
const DEPTHS = [0.55, 0.85, 1.3];

function drawRain(ctx, wx, st, w, h, now, color, alpha, size = 1, layers = 1) {
  const n = Math.round(wx.rain * st.wxs.drops.length);
  if (!n) return;
  const slant = rainSlant(wx, now);
  // Sideways travel builds up frame by frame (each drop's share by its speed), so a gust sweeps the
  // rain across rather than shearing it into a new angle in one frame.
  const dt = Math.min(100, Math.max(0, now - (st.rainAt ?? now)));
  st.rainAt = now;
  st.rainRun = (st.rainRun ?? 0) + dt * slant;
  ctx.strokeStyle = color;
  // Parallax: the drops fall in three depths, far ones shorter, slower, thinner and fainter.
  for (const [z, dz] of DEPTHS.entries()) {
    ctx.globalAlpha = alpha * (0.45 + 0.45 * dz);
    ctx.lineWidth = Math.min(1.4, (0.4 + size) * (0.55 + 0.45 * dz));
    ctx.beginPath();
    for (let k = 0; k < layers; k++) {
      for (let i = z; i < n; i += DEPTHS.length) {
        const d = st.wxs.drops[i];
        const v = 0.9 * d.v * (0.8 + 0.2 * size) * dz;
        const y = ((d.y * h + k * 0.53 * h + now * v) % (h + 40)) - 20;
        const x = (((d.x * w + k * 0.37 * w + st.rainRun * v) % w) + w) % w;
        const len = (14 + 16 * d.l) * size * dz;
        ctx.moveTo(x, y);
        ctx.lineTo(x - slant * len, y - len);
      }
    }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function drawSnow(ctx, wx, st, w, h, now, day) {
  const n = Math.round(wx.snow * st.wxs.flakes.length);
  if (!n) return;
  // Falling and drifting both build up frame by frame, so a gust drives the snow sideways and a change of
  // weather never makes the flakes jump. Snow is light: in a storm it flies flatter than the rain, and
  // faster, and further offset falls of flakes thicken it to a blizzard's density, smeared by the wind.
  const dt = Math.min(100, Math.max(0, now - (st.snowAt ?? now)));
  st.snowAt = now;
  // In a blizzard, about 450 px/s sideways at the base wind and 1100 px/s in a gust (ordinary snow drifts
  // at its old slope, about 0.15 across for each 1 down).
  const fall = 0.05 * (1 + 3 * wx.storm);
  st.snowFall = (st.snowFall ?? 0) + dt * fall;
  st.snowRun = (st.snowRun ?? 0) + dt * fall * rainSlant(wx, now) * (0.6 + 2.4 * wx.storm);
  ctx.fillStyle = mix('#9aa3b8', '#ffffff', day);
  const layers = 1 + Math.round(15 * wx.storm); // a blizzard: about 5,800 flakes
  // Wind-blown snow is fine and dry: smaller flakes, drawn a little longer than tall as they race past.
  const fh = 1 - 0.45 * wx.storm;
  const fw = fh * (1 + 1.2 * wx.storm);
  for (let k = 0; k < layers; k++) {
    for (let i = 0; i < n; i++) {
      const f = st.wxs.flakes[i];
      const dz = DEPTHS[i % DEPTHS.length]; // parallax: far flakes smaller, slower and fainter
      const y = (((f.y * h + k * 0.53 * h + st.snowFall * f.v * dz) % h) + h) % h;
      const x = (((f.x * w + k * 0.37 * w + Math.sin(now * 0.0011 * f.v + f.p) * 14 * dz + st.snowRun * f.v * dz) % w) + w) % w;
      ctx.globalAlpha = (0.55 + 0.35 * (f.s / 3)) * (0.5 + 0.4 * dz);
      ctx.fillRect(x, y, Math.max(1.3, f.s * fw * dz), Math.max(1, f.s * fh * dz)); // never under a pixel, or it vanishes
    }
  }
  ctx.globalAlpha = 1;
}

// A jagged bolt from the cloud base down behind the far ridge, with one branch.
// dist: the thunder's delay in seconds (3 s a km). Near strikes land low in the view, at the meadow's
// front, and are brightest; far ones land beyond the hills; only distant flashes may stay in the cloud.
function makeBolt(r, w, h, top = h * 0.08, dist = 5) {
  const x0 = w * (0.12 + r() * 0.76);
  // A strike is seen to the ground only within about 2 km (thunder under 6 s): beyond that it is lost in
  // the rain and low cloud, and only lights the cloud, so a bolt seen is always a loud, sharp crack heard.
  if (dist >= 6) return { glowX: x0, lines: [], near: Math.max(0, 0.3 - dist / 50) };
  // Within 1 km (thunder under 3 s) it lands on the meadow before the trees; 1-2 km off, behind them.
  const far = dist / 6;
  const ground = h * (dist < 3 ? 0.765 - 0.035 * (dist / 3) : 0.67 - 0.03 * ((dist - 3) / 3)) + h * (r() - 0.5) * 0.008;
  const walk = (x, y, end, step, wander) => {
    const pts = [[x, y]];
    while (y < end) {
      y += step * (0.5 + r());
      x += (r() - 0.5) * wander;
      pts.push([x, Math.min(y, end)]);
    }
    return pts;
  };
  const main = walk(x0, top, ground, h * 0.018, w * 0.025);
  const lines = [[main, 1]];
  for (let k = 0; k < 3 + Math.floor(r() * 3); k++) {
    const at = main[1 + Math.floor(r() * Math.max(1, main.length * 0.6))];
    const [bx, by] = at;
    const dir = r() < 0.5 ? -1 : 1;
    const pts = [[bx, by]];
    let x = bx;
    let y = by;
    for (let i = 0; i < 4 + r() * 5; i++) pts.push([(x += dir * (4 + r() * 14)), (y += 6 + r() * 14)]);
    lines.push([pts, 0.5]);
  }
  return { glowX: x0, lines, near: 1 - far };
}

// The camp the view is seen from, laid out in depth on ground that runs back from the viewer: a tent set back
// to the left of the fire at (x, y) (further, so smaller and higher), the fire, then (drawCampLog, after the
// fire) a log in front of it. s the scale. Always there; the fire burns at night only and lights the camp.
// ground: the colour of the land. Returns the ground's back edge, y at x.
// Sun rays: 14 soft beams from the sun at (x, y), swaying and brightening slowly, each on its own; added light,
// warmer in the golden hour. a: overall strength 0..1. Each beam is a faint wide wedge round a brighter narrow
// core, drawn on a canvas a tenth the size and scaled up, so the edges blur away instead of showing as lines.
const RAY_SCALE = 10;
let rayCanvas = null;
export function drawSunRays(ctx, x, y, w, h, now, a, gold = 0) {
  const t = now / 1000;
  const sw = Math.ceil(w / RAY_SCALE);
  const sh = Math.ceil(h / RAY_SCALE);
  rayCanvas ??= document.createElement('canvas');
  if (rayCanvas.width !== sw || rayCanvas.height !== sh) Object.assign(rayCanvas, { width: sw, height: sh });
  const r = rayCanvas.getContext('2d');
  r.clearRect(0, 0, sw, sh);
  const cx = x / RAY_SCALE;
  const cy = y / RAY_SCALE;
  const len = Math.hypot(sw, sh) * 0.9;
  const g = r.createRadialGradient(cx, cy, 2, cx, cy, len);
  const c = mix('#fff2c8', '#ffc070', gold);
  g.addColorStop(0, rgba(c, 0.5));
  g.addColorStop(0.35, rgba(c, 0.18));
  g.addColorStop(1, rgba(c, 0));
  r.fillStyle = g;
  for (let k = 0; k < 14; k++) {
    const ang = (k / 14) * TAU + Math.sin(t * 0.05 + k * 1.3) * 0.08;
    const half = 0.025 + (0.02 * ((k * 7) % 5)) / 4;
    const beam = 0.4 + 0.6 * (0.5 + 0.5 * Math.sin(t * 0.3 + k * 2.4));
    for (const [wide, alpha] of [[2.2, 0.25], [1.3, 0.35], [0.6, 0.4]]) {
      r.globalAlpha = beam * alpha;
      r.beginPath();
      r.moveTo(cx, cy);
      r.lineTo(cx + Math.cos(ang - half * wide) * len, cy + Math.sin(ang - half * wide) * len);
      r.lineTo(cx + Math.cos(ang + half * wide) * len, cy + Math.sin(ang + half * wide) * len);
      r.closePath();
      r.fill();
    }
  }
  r.globalAlpha = 1;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = a * 0.3;
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(rayCanvas, 0, 0, w, h);
  ctx.restore();
}

// cond: the ground's state, { snow: settled snow 0..1, wet: puddles 0..1, sky: the colour puddles reflect,
// rain: falling now 0..1 (rings in the puddles), now: ms }.
export function drawCampsite(ctx, w, h, x, y, s, day, ground, fire = 1 - day, cond = {}) {
  const { snow = 0, wet = 0, sky = '#8a96a8', rain = 0, now = 0 } = cond;
  const night = 1 - day;
  const glow = night * fire; // firelight on the camp, as big as the fire
  ctx.globalAlpha = 1; // the layers before may leave it lower
  // The ground: its back edge well behind the tent (so the tent stands inside it, never on the skyline),
  // falling away to either side; it fills down to the bottom, a little lighter and hazier towards the back.
  // A level terrace from beyond the tent to beyond the log, falling away smoothly past its ends (the meadow below).
  const flat = (gx) => Math.max(0, Math.abs(gx - (x - 75 * s)) - 260 * s) / w;
  // A low ridge: its brow rises gently over the camp and falls away past the terrace's ends.
  const rise = (gx) => 7 * s * Math.max(0, 1 - ((gx - (x - 75 * s)) / (320 * s)) ** 2);
  const edge = (gx) => y - 50 * s - rise(gx) + flat(gx) ** 2 * h * 1.5 + Math.sin(gx * 0.013) * 1.5 * s;
  const back = y - 70 * s;
  // Haze rising off the meadow just beyond the brow: the ridge stands apart from the ground below it.
  const air = mix('#1a1f2a', '#dfe6e8', day);
  ctx.strokeStyle = air;
  ctx.lineJoin = 'round';
  for (let k = 1; k <= (day > 0.02 ? 16 : 0); k++) {
    // Many faint layers along the brow, each narrower than the last (the ground, filled next, covers their
    // lower halves), so the haze fades smoothly upward without bands. Daylight only: at night it would glow.
    ctx.globalAlpha = 0.018 * day;
    ctx.lineWidth = h * 0.075 * (k / 16);
    ctx.beginPath();
    for (let gx = -12; gx <= w + 12; gx += 12) (gx > -12 ? ctx.lineTo(gx, edge(gx)) : ctx.moveTo(gx, edge(gx)));
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  // The ridge itself: nearer, so darker and richer than the meadow beyond; darkest at the bottom of the view.
  // Muted grass in daylight; darker when wet; white where snow has settled.
  const soil = mix(mix(mix(mix(ground, '#050608', 0.3), '#4f5c45', 0.5 * day), '#000000', 0.18 * wet), snowLight(day), snow * 0.92);
  let g = ctx.createLinearGradient(0, back, 0, h);
  g.addColorStop(0, soil);
  g.addColorStop(1, mix(soil, '#000000', 0.3));
  // The ground's colour at a height (before firelight), so snow drawn on it later can match it exactly.
  edge.colorAt = (yy) => mix(soil, '#000000', 0.3 * Math.max(0, Math.min(1, (yy - back) / (h - back))));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(0, h);
  for (let gx = 0; gx <= w; gx += 12) ctx.lineTo(gx, edge(gx));
  ctx.lineTo(w, h);
  ctx.fill();
  if (snow > 0.05) {
    // Settled snow melts back from the fire's heat while it burns (as it builds and dies, so does the melt),
    // leaving wet ground round it; and partly round the tent, trodden and warmed. Soft-edged ovals.
    const bare = mix(mix(mix(mix(ground, '#050608', 0.3), '#4f5c45', 0.5 * day), '#000000', 0.18 + 0.12 * snow), snowLight(day), 0.04);
    for (const [cx, cy, r, k] of [[x, y, 95 * s, Math.min(1, fire * 1.5)], [x - 160 * s, y - 6 * s, 125 * s, 0.6]]) {
      if (k < 0.01) continue;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(1, 0.3);
      const m = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
      m.addColorStop(0, rgba(bare, k * snow));
      m.addColorStop(0.55, rgba(bare, k * snow * 0.85));
      m.addColorStop(1, rgba(bare, 0));
      ctx.fillStyle = m;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
  }
  // The brow: grass along the edge catching the light, with rocks and low shrubs here and there.
  ctx.strokeStyle = mix(soil, '#c9d29a', 0.35);
  ctx.globalAlpha = day; // sunlit grass on the brow: by day only
  ctx.lineWidth = Math.max(1, 1.2 * s);
  ctx.beginPath();
  for (let gx = 0; gx <= w; gx += 8) (gx ? ctx.lineTo(gx, edge(gx) + 0.5) : ctx.moveTo(gx, edge(gx) + 0.5));
  ctx.stroke();
  ctx.globalAlpha = 1;
  for (let k = 0; k < 14; k++) {
    const gx = (((k * 0.6180339887) % 1) * w * 1.1) - w * 0.05;
    if (Math.abs(gx - (x - 160 * s)) < 90 * s) continue; // not behind the tent
    const big = 0.6 + ((k * 7) % 5) / 5;
    const gy = Math.max(edge(gx - 6 * s * big), edge(gx + 6 * s * big)) + 1.5 * s; // set into the ground at both sides
    if (k % 3 === 0) {
      // A rock, half sunk: lit on top, shading down into the soil it sits in (no hard line at its base).
      const rg = ctx.createLinearGradient(0, gy - 4.2 * s * big, 0, gy);
      rg.addColorStop(0, mix(soil, '#8a8c86', 0.45 * day + 0.08));
      rg.addColorStop(1, soil);
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.ellipse(gx, gy, 6 * s * big, 4.2 * s * big, 0, Math.PI, 0);
      ctx.fill();
    } else {
      const sg = ctx.createLinearGradient(0, gy - 7 * s * big, 0, gy); // a low shrub: three rounded clumps, rooted
      sg.addColorStop(0, mix(soil, '#1d2a18', 0.5));
      sg.addColorStop(0.7, mix(soil, '#1d2a18', 0.45));
      sg.addColorStop(1, soil);
      ctx.fillStyle = sg;
      ctx.beginPath();
      for (const [dx, r] of [[-5, 4.5], [0, 6], [5, 4]]) ctx.arc(gx + dx * s * big, gy - r * 0.3 * s * big, r * s * big, Math.PI, 0);
      ctx.rect(gx - 9.5 * s * big, gy - 2 * s * big, 19 * s * big, 2.5 * s * big); // the clumps' bases, down to the soil
      ctx.fill();
    }
  }
  // Firelight pooled on the ground round the fire, flattened by the view's angle; it reaches the tent.
  if (glow > 0.01) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(1, 0.32);
    // Snow throws back far more of the firelight than grass does (albedo about 0.8 against 0.2).
    const bright = Math.min(0.9, glow * (1 + 1.6 * snow));
    const pool = ctx.createRadialGradient(0, 0, 0, 0, 0, 260 * s);
    pool.addColorStop(0, `rgba(255, 150, 70, ${0.34 * bright})`);
    pool.addColorStop(0.5, `rgba(255, 130, 60, ${0.12 * bright})`);
    pool.addColorStop(1, 'rgba(255, 110, 40, 0)');
    ctx.fillStyle = pool;
    ctx.beginPath();
    ctx.arc(0, 0, 260 * s, 0, TAU);
    ctx.fill();
    ctx.restore();
  }
  // Puddles where rain pools on the level ground: flat (seen at a low angle), the sky reflected in them,
  // rings where the drops land. Not under the tent or in the fire; none under settled snow.
  const pa = wet * (1 - snow);
  if (pa > 0.02) {
    for (let k = 0; k < 7; k++) {
      const u = Math.abs(Math.sin(k * 37.1 + 4) * 9301.3) % 1;
      const v = Math.abs(Math.sin(k * 11.9 + 2) * 4517.7) % 1;
      const top = y - 40 * s;
      const py = top + v ** 1.3 * (h - top) * 0.9;
      const d = 0.4 + 0.6 * ((py - top) / (h - top)); // nearer: bigger
      const px = x - 330 * s + u * 620 * s;
      if (Math.abs(px - (x - 160 * s)) < 80 * s && py < y + 10 * s) continue; // the tent
      if (Math.abs(px - x) < 60 * s && Math.abs(py - y) < 30 * s) continue; // the fire
      const rx = (16 + 22 * ((k * 5) % 7) / 7) * s * d * (0.4 + 0.6 * wet); // they grow as the rain goes on
      const ry = rx * 0.2;
      const pg = ctx.createLinearGradient(0, py - ry, 0, py + ry);
      pg.addColorStop(0, mix(sky, soil, 0.25));
      pg.addColorStop(1, mix(sky, soil, 0.55));
      ctx.globalAlpha = pa * 0.85;
      ctx.fillStyle = pg;
      ctx.beginPath();
      ctx.ellipse(px, py, rx, ry, 0, 0, TAU);
      ctx.fill();
      if (rain > 0.05) {
        ctx.strokeStyle = mix(sky, '#ffffff', 0.4);
        ctx.lineWidth = 0.8;
        for (let j = 0; j < 3; j++) {
          const ph = ((now / 900 + j / 3 + u) % 1);
          const rr = ph * rx * 0.35;
          ctx.globalAlpha = pa * rain * (1 - ph) * 0.7;
          ctx.beginPath();
          ctx.ellipse(px + (Math.sin(j * 5 + k + Math.floor(now / 900 + j / 3 + u)) * 0.6) * rx, py, rr, rr * 0.2, 0, 0, TAU);
          ctx.stroke();
        }
      }
    }
    ctx.globalAlpha = 1;
  }
  // Grass tufts over the ground at every depth: small and faint at the back, larger nearer the viewer;
  // buried under settled snow.
  ctx.globalAlpha = 1 - snow;
  ctx.strokeStyle = mix(ground, '#0a0c0d', 0.2);
  for (let k = 0; k < 140; k++) {
    const u = (Math.sin(k * 91.7) * 43758.5453) % 1;
    const v = (Math.sin(k * 47.3 + 1) * 12345.678) % 1;
    const gx = Math.abs(u) * w;
    const top = edge(gx) + 2;
    const gy = top + Math.abs(v) ** 1.6 * (h - top);
    const d = 0.35 + 0.65 * ((gy - top) / Math.max(1, h - top)); // nearer: bigger
    ctx.lineWidth = Math.max(0.6, 0.8 * s * d);
    ctx.beginPath();
    for (const o of [-2, 0, 2]) {
      ctx.moveTo(gx + o * s * d, gy);
      ctx.lineTo(gx + o * s * d * 2.2, gy - (4 + (k % 4)) * s * d);
    }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  // Firelight across the camp (the fire's own glow is drawn with it).
  const warm = (c, k) => mix(c, '#d9773a', k * glow);
  // Light: from above by day; from the fire (to the tent's right, the log's left) at night.
  const lerp = (a, b, k) => mix(a, b, Math.max(0, Math.min(1, k)));

  // The tent: a ridge tent seen from the front and a little to its left, so its left side recedes. A fly
  // sheet over the frame, the door zipped open with its flap tied back, a lantern inside at night.
  const k = 0.82 * s; // further back than the fire, so smaller
  // The wind on it: a steady push and, in a storm, each gust. The frame leans downwind a little and the fly
  // sheet billows and flaps, faster and harder the stronger it blows.
  const blow = (cond.wind ?? 0.15) * 0.35 + (cond.gust ?? 0);
  // Fixed, slow rates (about 0.7 and 1.6 billows a second): only the size follows the wind. Scaling the rate by
  // the wind made the phase leap with every change of gust (it multiplies the whole clock), and the cloth shook.
  const flut = (a) => blow * (Math.sin(now * 0.0044 + a) * 0.8 + Math.sin(now * 0.0101 + 2.3 * a) * 0.2);
  const push = cond.gust ?? 0; // the gust's smooth rise and fall: presses the windward panel in, bellies the leeward out
  const lean = (cond.gust ?? 0) * 10 * k + (cond.wind ?? 0.15) * 2 * k; // follows the gust's smooth rise and fall
  const tx = x - 160 * s;
  const ty = y - 12 * s; // its front hem, on the ground behind the fire's line
  const tw = 58 * k; // half the front's width
  const th = 80 * k;
  const dx = -70 * k; // the ridge runs back and up to the left
  const dy = -14 * k;
  const A = [tx + lean, ty - th + Math.abs(lean) * 0.15]; // front apex
  const B = [tx + dx + lean * 0.7, ty - th + dy]; // back apex
  const FL = [tx - tw, ty];
  const FR = [tx + tw, ty];
  const BL = [tx - tw + dx, ty + dy];
  const fabric = mix('#1c241c', '#5f7a4e', day);
  // The ground under it: a soft shadow over its footprint (front hem to back corner), darkest at the hem.
  ctx.fillStyle = 'rgba(0, 0, 0, 0.32)';
  ctx.beginPath();
  ctx.moveTo(FL[0] - 6 * k, FL[1] + 2 * k);
  ctx.lineTo(FR[0] + 10 * k, FR[1] + 2 * k);
  ctx.lineTo(FR[0] + dx + 10 * k, FR[1] + dy);
  ctx.lineTo(BL[0] - 6 * k, BL[1]);
  ctx.fill();
  // Guy lines to stakes in the ground around it: front right, back left, front left.
  const stakes = [[A, FR[0] + 26 * k, ty + 6 * k], [B, BL[0] - 22 * k, BL[1] - 2 * k], [A, FL[0] - 24 * k, ty + 4 * k]];
  ctx.strokeStyle = mix('#2a2620', '#c8bfa8', day);
  ctx.lineWidth = Math.max(0.6, 0.45 * s);
  ctx.beginPath();
  for (const [p, gx, gy] of stakes) {
    ctx.moveTo(p[0], p[1] + 3 * k);
    ctx.lineTo(gx, gy);
  }
  ctx.stroke();
  ctx.fillStyle = mix('#3a3a3a', '#9a9a9a', day);
  for (const [, gx, gy] of stakes) ctx.fillRect(gx - 0.7 * s, gy - 3 * k, 1.4 * s, 4 * k);
  // The side panel, in shade, with a seam along it.
  g = ctx.createLinearGradient(B[0], B[1], FL[0], FL[1]);
  g.addColorStop(0, lerp(fabric, '#000000', 0.35));
  g.addColorStop(1, lerp(fabric, '#000000', 0.2));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(A[0], A[1]);
  ctx.lineTo(B[0], B[1]);
  ctx.lineTo(BL[0], BL[1]);
  // The side panel's hem lifts and snaps in the wind.
  ctx.quadraticCurveTo((BL[0] + FL[0]) / 2, (BL[1] + FL[1]) / 2 - 2 * k - flut(1) * 2.5 * k, FL[0], FL[1]);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = lerp(fabric, '#000000', 0.45);
  ctx.lineWidth = Math.max(0.6, 0.6 * s);
  ctx.beginPath();
  ctx.moveTo((A[0] + FL[0]) / 2 + dx * 0.5, (A[1] + FL[1]) / 2 + dy * 0.5);
  ctx.lineTo((A[0] + FL[0]) / 2, (A[1] + FL[1]) / 2);
  ctx.stroke();
  // The front: lighter, its fire side warm at night.
  g = ctx.createLinearGradient(FL[0], 0, FR[0], 0);
  g.addColorStop(0, lerp(fabric, '#000000', 0.1));
  g.addColorStop(0.55, lerp(fabric, '#ffffff', 0.06 * day));
  g.addColorStop(1, warm(fabric, 0.65));
  ctx.fillStyle = g;
  ctx.beginPath();
  // The fly flares a little at the hem, its corners staked down; between them the panels give to the wind.
  ctx.moveTo(FL[0] - 4 * s, FL[1]);
  ctx.quadraticCurveTo((FL[0] + A[0]) / 2 + push * 5 * k - flut(3) * 1.5 * k, (FL[1] + A[1]) / 2, A[0], A[1]);
  ctx.quadraticCurveTo((FR[0] + A[0]) / 2 + push * 9 * k + flut(4) * 1.5 * k, (FR[1] + A[1]) / 2 - push * 2 * k, FR[0] + 4 * s, FR[1]);
  ctx.quadraticCurveTo(tx, ty - 5 * s - flut(6) * 2 * k, FL[0] - 4 * s, FL[1]);
  ctx.fill();
  // The door: an arch, zipped open; inside dark by day, lantern-lit at night.
  const dh = th * 0.66;
  const dw = tw * 0.42;
  g = ctx.createRadialGradient(tx, ty - dh * 0.35, 1, tx, ty - dh * 0.35, dh);
  g.addColorStop(0, lerp(mix('#0b0c0d', '#1d2219', day), '#ffc27a', 0.85 * night));
  g.addColorStop(1, lerp(mix('#060707', '#141812', day), '#a0521f', 0.6 * night));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(tx - dw, ty);
  ctx.quadraticCurveTo(tx - dw * 0.9, ty - dh * 0.8, tx, ty - dh);
  ctx.quadraticCurveTo(tx + dw * 0.9, ty - dh * 0.8, tx + dw, ty);
  ctx.closePath();
  ctx.fill();
  // The flap, tied back in a roll on the door's left.
  ctx.fillStyle = lerp(fabric, '#000000', 0.15);
  ctx.beginPath();
  ctx.moveTo(tx - dw, ty);
  ctx.quadraticCurveTo(tx - dw * 0.9, ty - dh * 0.8, tx, ty - dh);
  ctx.quadraticCurveTo(tx - dw * (1.25 + flut(7) * 0.15), ty - dh * 0.55, tx - dw * (1.35 + flut(8) * 0.12), ty);
  ctx.fill();
  ctx.strokeStyle = mix('#c9a24a', '#e8c35a', day); // the tie
  ctx.lineWidth = Math.max(0.8, 0.9 * s);
  ctx.beginPath();
  ctx.moveTo(tx - dw * 1.2, ty - dh * 0.4);
  ctx.lineTo(tx - dw * 0.92, ty - dh * 0.44);
  ctx.stroke();
  // Zip seam and the ridge pole's tip.
  ctx.strokeStyle = lerp(fabric, '#000000', 0.5);
  ctx.lineWidth = Math.max(0.5, 0.45 * s);
  ctx.beginPath();
  ctx.moveTo(A[0], A[1] + 2 * s);
  ctx.lineTo(tx, ty - dh);
  ctx.stroke();
  ctx.strokeStyle = mix('#5a5a5a', '#d0d0d0', day);
  ctx.lineWidth = Math.max(1, 1.2 * s);
  ctx.beginPath();
  ctx.moveTo(A[0], A[1]);
  ctx.lineTo(A[0] + 1.5 * s, A[1] - 6 * s);
  ctx.stroke();

  // Grass in front of the hem, so it stands in the ground rather than on it.
  ctx.strokeStyle = mix(ground, '#0a0c0d', 0.1);
  ctx.lineWidth = Math.max(0.8, 0.7 * s);
  ctx.beginPath();
  for (let gx = FL[0] - 8 * k; gx < FR[0] + 10 * k; gx += 4 * k + ((gx * 13) % 5) * k * 0.6) {
    const gy = ty + 2 * k;
    ctx.moveTo(gx, gy);
    ctx.lineTo(gx + ((gx * 7) % 3 - 1) * k, gy - (3 + ((gx * 3) % 4)) * k);
  }
  ctx.stroke();
  return edge;
}

// The log to sit on, in front of the fire at (x, y) and a little right, nearest the viewer: drawn after the
// fire so it stands in front. Tapered, angled across the view, lit from above by day; at night a silhouette
// with the firelight catching its top. Bark, knots, a broken branch and a sawn end with rings.
// snowDepth 0..1: snow settled on it, from a cap along its top to a drift that buries it, branch and all.
// groundAt(y): the ground's colour at a height (drawCampsite's edge.colorAt), for the snowpack to fade into.
export function drawCampLog(ctx, x, y, s, day, fire = 1 - day, snowDepth = 0, groundAt = null) {
  const night = 1 - day;
  const glow = night * fire; // firelight on the log, as big as the fire
  ctx.globalAlpha = 1;
  const warm = (c, k) => mix(c, '#d9773a', k * glow);
  const lerp = (a, b, k) => mix(a, b, Math.max(0, Math.min(1, k)));
  const shadow = (cx, cy, rx) => {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.32)';
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, rx * 0.12, 0, 0, TAU);
    ctx.fill();
  };
  let g;
  ctx.save();
  const base = ctx.getTransform(); // before the log's tilt: for the firelight on its snow
  const lx = x + 34 * s;
  const ly = y + 40 * s;
  const L = 50 * s; // half its length
  const r0 = 9 * s; // the sawn end's radius
  const r1 = 6.5 * s; // the far end's
  const bark = mix('#1a120c', '#5a3f2a', day);
  shadow(lx, ly + r0 * 0.9, L * 1.1);
  ctx.translate(lx, ly);
  ctx.rotate(-0.13);
  ctx.translate(-lx, -ly);
  g = ctx.createLinearGradient(0, ly - r0, 0, ly + r0);
  g.addColorStop(0, warm(lerp(bark, '#ffffff', 0.12 * day + 0.05), 0.75));
  g.addColorStop(0.3, warm(bark, 0.2));
  g.addColorStop(0.6, lerp(bark, '#000000', 0.25 * night));
  g.addColorStop(1, lerp(bark, '#000000', 0.45));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(lx - L, ly - r0);
  ctx.quadraticCurveTo(lx, ly - r0 * 1.05 - 1 * s, lx + L, ly - r1);
  ctx.quadraticCurveTo(lx + L + r1 * 0.7, ly, lx + L, ly + r1);
  ctx.quadraticCurveTo(lx, ly + r0 * 1.05, lx - L, ly + r0);
  ctx.closePath();
  ctx.fill();
  // The broken branch, up from the top.
  ctx.fillStyle = warm(bark, 0.3);
  ctx.beginPath();
  ctx.moveTo(lx + L * 0.25, ly - r0 * 0.9);
  ctx.lineTo(lx + L * 0.38, ly - r0 * 2.1);
  ctx.lineTo(lx + L * 0.46, ly - r0 * 1.95);
  ctx.lineTo(lx + L * 0.42, ly - r0 * 0.85);
  ctx.fill();
  // Bark: wavy lines along the log, and two knots.
  ctx.strokeStyle = lerp(bark, '#000000', 0.5);
  ctx.lineWidth = Math.max(0.5, 0.5 * s);
  ctx.beginPath();
  for (const k of [-0.55, -0.15, 0.25, 0.6]) {
    for (let u = -1; u < 0.95; u += 0.05) {
      const bx = lx + u * L;
      const rr = r0 + (r1 - r0) * (u + 1) / 2;
      const by = ly + k * rr + Math.sin(u * 11 + k * 7) * 0.8 * s;
      if (u === -1) ctx.moveTo(bx + 3 * s, by);
      else ctx.lineTo(bx + 3 * s, by);
    }
  }
  ctx.stroke();
  ctx.fillStyle = lerp(bark, '#000000', 0.55);
  for (const [u, k, kr] of [[-0.2, -0.1, 1.6], [0.55, 0.3, 1.2]]) {
    ctx.beginPath();
    ctx.ellipse(lx + u * L, ly + k * r0, kr * 1.6 * s, kr * s, 0, 0, TAU);
    ctx.fill();
  }
  // The sawn end, facing the fire: pale wood with rings and a dark rim of bark.
  ctx.fillStyle = lerp(bark, '#000000', 0.3);
  ctx.beginPath();
  ctx.ellipse(lx - L, ly, r0 * 0.42, r0, 0, 0, TAU);
  ctx.fill();
  const wood = warm(mix('#3b2c1e', '#c8a676', day), 0.7);
  ctx.fillStyle = wood;
  ctx.beginPath();
  ctx.ellipse(lx - L, ly, r0 * 0.34, r0 * 0.86, 0, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = lerp(wood, '#000000', 0.3);
  ctx.lineWidth = Math.max(0.4, 0.35 * s);
  for (const k of [0.62, 0.38, 0.16]) {
    ctx.beginPath();
    ctx.ellipse(lx - L, ly, r0 * 0.34 * k, r0 * 0.86 * k, 0, 0, TAU);
    ctx.stroke();
  }
  if (snowDepth > 0.01) {
    // Snow builds as it does on a real log: a rounded cap along the top, following its curve and draping a
    // little over the front, and the snowpack rising round it from the ground. When the pack reaches the cap
    // the log is a soft lump. Drawn in the log's frame, so the pack lies on the ground the log lies on.
    // Unlit colours, as the ground's snow is; the fire's light goes on after, as it does on the ground.
    const top = snowLight(day);
    // The fire's light on the snow just filled: the same pool on the ground round the fire and the same glow
    // from the flames that light the ground's snow, clipped to the snow, so the two match.
    const firelit = () => {
      if (glow < 0.01) return;
      ctx.save();
      ctx.clip();
      ctx.setTransform(base);
      ctx.translate(x, y);
      ctx.scale(1, 0.32);
      const bright = Math.min(0.9, glow * 2.6); // as on the ground's snow (drawCampsite)
      const pool = ctx.createRadialGradient(0, 0, 0, 0, 0, 260 * s);
      pool.addColorStop(0, `rgba(255, 150, 70, ${0.34 * bright})`);
      pool.addColorStop(0.5, `rgba(255, 130, 60, ${0.12 * bright})`);
      pool.addColorStop(1, 'rgba(255, 110, 40, 0)');
      ctx.fillStyle = pool;
      ctx.fillRect(-300 * s, -300 * s, 600 * s, 600 * s);
      ctx.setTransform(base);
      sprite(ctx, '#ff8a3c', 190 * s, x, y - 60 * s * fire * 0.3, 0.28 * (0.25 + 0.75 * night) * fire * 0.62);
      ctx.restore();
    };
    const logTop = (u) => {
      const k = (u + 1) / 2; // the bark's top edge, the same curve it was drawn with
      return (1 - k) ** 2 * (ly - r0) + 2 * (1 - k) * k * (ly - r0 * 1.05 - s) + k * k * (ly - r1);
    };
    const capT = r0 * (0.12 + 0.7 * Math.sqrt(Math.min(1, snowDepth / 0.6)));
    const lump = (u) => 1 + 0.1 * Math.sin(u * 9 + 1.3) + 0.06 * Math.sin(u * 23);
    // Every snow edge is feathered: a blur in the snow's own colour, so it melts into what is behind.
    const feather = (c) => {
      ctx.shadowColor = c;
      ctx.shadowBlur = 4 * s;
    };
    // The cap: thickest along the middle, thinning to rounded ends; its front edge drapes a little.
    ctx.fillStyle = top;
    feather(top);
    ctx.beginPath();
    const N = 36;
    for (let i = 0; i <= N; i++) {
      const u = -0.99 + (i / N) * 1.98;
      const y = logTop(u) - capT * Math.max(0, 1 - u * u) ** 0.3 * lump(u);
      i ? ctx.lineTo(lx + u * L, y) : ctx.moveTo(lx + u * L, y);
    }
    for (let i = N; i >= 0; i--) {
      const u = -0.99 + (i / N) * 1.98;
      ctx.lineTo(lx + u * L, logTop(u) + r0 * (0.12 + 0.3 * snowDepth) * Math.sqrt(Math.max(0, 1 - u * u)));
    }
    ctx.closePath();
    ctx.fill();
    ctx.shadowBlur = 0;
    firelit();
    // Its soft shadow on the bark below the drape.
    ctx.strokeStyle = 'rgba(20, 24, 32, 0.12)';
    ctx.lineWidth = Math.max(1, 1.6 * s);
    ctx.beginPath();
    for (let i = 0; i <= N; i++) {
      const u = -0.95 + (i / N) * 1.9;
      const y = logTop(u) + r0 * (0.12 + 0.3 * snowDepth) * Math.sqrt(Math.max(0, 1 - u * u)) + 0.6 * s;
      i ? ctx.lineTo(lx + u * L, y) : ctx.moveTo(lx + u * L, y);
    }
    ctx.stroke();
    // The snowpack round it, from the ground up: a rounded hump, highest along the log and falling away
    // past its ends, whose foot fades into the ground's own snow (its exact colour there), so it has no edge.
    const b = ease01((snowDepth - 0.1) / 0.9);
    if (b > 0.01) {
      const H = (2.1 * r0 + capT * 0.9) * b;
      const reach = 1.1 + 0.3 * b;
      const foot = ly + r0 * 2.2;
      const g2 = ctx.createLinearGradient(0, ly + r0 - H, 0, foot);
      const under = groundAt ? groundAt(foot) : mix(top, '#000000', 0.2);
      g2.addColorStop(0, top);
      g2.addColorStop(0.55, mix(top, under, 0.45));
      g2.addColorStop(1, under);
      ctx.fillStyle = g2;
      ctx.beginPath();
      for (let i = 0; i <= N; i++) {
        const u = -reach + (i / N) * 2 * reach;
        const env = Math.sqrt(Math.max(0, 1 - (u / reach) ** 2)); // a half-ellipse: rounded all along
        const y = foot - (foot - ly - r0 + H) * env * (1 + 0.4 * (lump(u * 0.7 + 2) - 1)); // from the foot, meeting it at the ends
        i ? ctx.lineTo(lx + u * L, Math.min(y, foot)) : ctx.moveTo(lx + u * L, foot);
      }
      ctx.lineTo(lx + reach * L, foot);
      ctx.closePath();
      feather(mix(top, under, 0.3));
      ctx.fill();
      ctx.shadowBlur = 0;
      firelit();
    }
  }
  ctx.restore();
}

const ease01 = (v) => {
  const c = Math.max(0, Math.min(1, v));
  return c * c * (3 - 2 * c);
};

// A campfire at (x, y) on the ground, s its scale: a stone ring, crossed logs, layered flames that flicker,
// lean with the wind and burn lower in rain, embers rising, and a glow on the ground. Night only.
// snow 0..1: snow settled on the cold pit (on the ash, the stones' tops and the charred logs).
// busy 0..1: the certificate feed's level in its recent range (sched.js); a busier feed throws up more
// embers, burns taller and lights the ground more; a quiet one settles low.
export function drawCampfire(ctx, x, y, s, now, day, wx = CLEAR_WX, fire = 1 - day, smoke = 0, snow = 0, busy = 0.5) {
  // fire 0..1 (daytime.fireAt): the flames grow before sunset and die down before sunrise; never fade.
  const burning = fire > 0.01; // by day the pit is still there: stones, ash and charred logs, cold
  const t = now / 1000;
  const night = 1 - day;
  const wind = wx.wind ?? 0.15;
  const H = 60 * s * fire * (1 - 0.35 * (wx.rain ?? 0)) * (0.8 + 0.4 * busy); // flame height
  const lean = (wind - 0.15) * 0.9 + Math.sin(t * 0.7) * 0.05;
  const flick = (k) => 0.62 + 0.2 * Math.sin(t * 11 + k * 1.7) + 0.12 * Math.sin(t * 23 + k * 2.9) + 0.06 * Math.sin(t * 47 + k);
  const glowA = 0.25 + 0.75 * night;
  if (burning) {
    const lit = 0.75 + 0.5 * busy;
    sprite(ctx, '#ff8a3c', 190 * s, x, y - H * 0.3, 0.28 * glowA * fire * flick(9) * lit); // light on the ground
    sprite(ctx, '#ffb060', 70 * s, x, y - H * 0.45, 0.35 * glowA * fire * flick(5) * lit);
  }
  // The bed of ash in the ring: grey by day, dark under the fire at night.
  ctx.globalAlpha = 1;
  ctx.fillStyle = mix('#2a2422', '#6a6662', day);
  ctx.beginPath();
  ctx.ellipse(x, y + 2 * s, 24 * s, 6.5 * s, 0, 0, TAU);
  ctx.fill();
  const snowC = snowLight(day);
  if (snow > 0.01) {
    ctx.globalAlpha = Math.min(1, snow * 1.3);
    ctx.fillStyle = snowC;
    ctx.beginPath();
    ctx.ellipse(x, y + 1 * s, 24 * s, 6.5 * s, 0, 0, TAU);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  // Stones (back half), lit on their fire side at night.
  const lit = (c) => mix(c, '#ff9a4a', 0.35 * night * fire);
  const stones = (front) => {
    for (let k = 0; k < 9; k++) {
      const a = (k / 9) * TAU + 0.3;
      if (Math.sin(a) > 0 !== front) continue;
      ctx.globalAlpha = 1;
      ctx.fillStyle = lit(mix('#57514c', '#8c8782', day)); // lighter than the firelit ground, so the ring shows
      ctx.beginPath();
      const sx = x + Math.cos(a) * 29 * s;
      const sy = y + 2 * s + Math.sin(a) * 8 * s;
      const rx = (5 + (k % 3)) * s;
      const ry = (3.2 + (k % 2)) * s;
      ctx.ellipse(sx, sy, rx, ry, 0, 0, TAU);
      ctx.fill();
      if (snow > 0.01) {
        // A cap of snow on its top.
        ctx.globalAlpha = Math.min(1, snow * 1.5);
        ctx.fillStyle = snowC;
        ctx.beginPath();
        ctx.ellipse(sx, sy - ry * (0.35 + 0.25 * snow), rx * 0.9, ry * (0.45 + 0.4 * snow), 0, Math.PI, 0);
        ctx.ellipse(sx, sy - ry * (0.35 + 0.25 * snow), rx * 0.9, ry * 0.25, 0, 0, Math.PI);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    }
  };
  stones(false);
  // Logs: two crossed, with pale cut ends; a third behind.
  const log = (ang, len, dy, c) => {
    ctx.save();
    ctx.globalAlpha = 1;
    ctx.translate(x, y + dy * s);
    ctx.rotate(ang);
    ctx.fillStyle = lit(mix('#24170f', '#3b2a1f', day)); // charred
    ctx.fillRect(-len * s, -3.5 * s, len * 2 * s, 7 * s);
    ctx.fillStyle = lit(mix('#4a3626', c, day));
    for (const e of [-len, len]) {
      ctx.beginPath();
      ctx.ellipse(e * s, 0, 2.2 * s, 3.5 * s, 0, 0, TAU);
      ctx.fill();
    }
    if (snow > 0.01) {
      ctx.globalAlpha = Math.min(1, snow * 1.5);
      ctx.fillStyle = snowC;
      ctx.beginPath();
      ctx.ellipse(0, -3.5 * s, len * s, (1 + 2.5 * snow) * s, 0, Math.PI, 0);
      ctx.fill();
    }
    ctx.restore();
  };
  log(0.05, 21, -5, '#b48c62');
  log(0.3, 22, -3, '#c29a6e');
  log(-0.3, 22, -3, '#c29a6e');
  // Flames: tongues in three layers, red to yellow, each flickering on its own.
  const layers = [
    ['#d8401f', 1, 11],
    ['#ff8a26', 0.74, 8],
    ['#ffe07a', 0.45, 5],
  ];
  const peak = [0.5, 0.8, 1, 0.78, 0.48]; // tallest in the middle
  for (const [c, scale, half] of burning ? layers : []) {
    ctx.globalAlpha = 0.92;
    ctx.fillStyle = c;
    for (let k = 0; k < 5; k++) {
      const bx = x + (k - 2) * half * 0.62 * s;
      const tall = H * scale * peak[k] * flick(k * 3 + scale * 10);
      const tip = bx + (lean * tall + Math.sin(t * 9 + k * 2) * 2.5 * s);
      const bw = half * 0.75 * s;
      ctx.beginPath();
      ctx.moveTo(bx - bw, y - 4 * s);
      ctx.quadraticCurveTo(bx - bw * 1.1, y - tall * 0.45, tip, y - tall);
      ctx.quadraticCurveTo(bx + bw * 1.1, y - tall * 0.45, bx + bw, y - 4 * s);
      ctx.closePath();
      ctx.fill();
    }
  }
  stones(true);
  // Embers: rising, drifting downwind, fading as they cool.
  const embers = burning ? fire * (3 + 22 * busy ** 1.4) : 0; // 3 quiet, about 11 mid, 25 busy at full fire
  for (let k = 0; k < Math.ceil(embers); k++) {
    const per = 1.4 + (k % 5) * 0.23;
    const u = (t / per + k * 0.37) % 1;
    const ex = x + (Math.sin(u * 6 + k * 2.1) * 9 + lean * 60 * u) * s;
    const ey = y - H * 0.5 - u * H * 2.6;
    ctx.globalAlpha = (1 - u) * (0.5 + 0.5 * night) * Math.min(1, embers - k); // the last one fades in and out
    ctx.fillStyle = u < 0.4 ? '#ffd27a' : '#ff7a30';
    ctx.fillRect(ex, ey, 1.6 * s + 0.4, 1.6 * s + 0.4);
  }
  // Smoke from the smouldering pit after it goes out: puffs rising, swelling, drifting downwind and thinning.
  // smoke 0..1 (daytime.smokeAt) sets how many puffs and how thick; wind bends the plume over.
  if (smoke > 0.01) {
    const n = Math.ceil(9 * smoke);
    for (let k = 0; k < n; k++) {
      const u = (t / 6 + k / 9) % 1; // each puff takes 6 s to rise and vanish
      const sx = x + (Math.sin(u * 5 + k * 1.9) * 6 + (lean + 0.1) * 160 * u * u) * s;
      const sy = y - 4 * s - u * 150 * s * (1 - 0.4 * wind);
      sprite(ctx, '#b4b8bc', (6 + 26 * u) * s, sx, sy, 0.5 * smoke * Math.sin(Math.PI * u) * (0.6 + 0.4 * day));
    }
  }
  ctx.globalAlpha = 1;
}

const landscape = {
  label: 'landscape',
  halo: '#0a0b18',
  markW: 18,
  animated: true,
  // Fireflies wander: each drifts its own way with lazy loops and a bob, and its name flickers with it.
  spawn(r, w, h) {
    return {
      x0: r() * w * 0.9,
      y0: h * (0.36 + r() * 0.46),
      vx: (r() - 0.5) * 110,
      rise: 10 + r() * 50,
      a1: 8 + r() * 26,
      f1: 0.5 + r() * 1.2,
      p1: r() * TAU,
      a2: 5 + r() * 14,
      f2: 1 + r() * 2,
      p2: r() * TAU,
      fl: r() * TAU,
    };
  },
  path(p, life, now = 0) {
    return {
      x: p.x0 + p.vx * life + Math.sin(life * TAU * p.f1 + p.p1) * p.a1,
      y: p.y0 - p.rise * life + Math.sin(life * TAU * p.f2 + p.p2) * p.a2,
      a: 0.72 + 0.28 * Math.sin(now * 0.006 + p.fl),
    };
  },
  build(w, h) {
    const r = rng(11);
    // Stars on their own layer, so they can fade with the daylight.
    const [stars, sg] = layer(w, h);
    for (let i = 0, n = Math.round((w * h) / 5000); i < n; i++) {
      const y = r() ** 1.6 * h * 0.55;
      sg.fillStyle = `rgba(255, 255, 255, ${(0.75 - y / h) * r()})`;
      const s = r() ** 4 + 0.5;
      sg.fillRect(r() * w, y, s, s);
    }
    // Ridges, far to near; painted in the current light by paintRidges.
    const ridges = [
      // Far to near: a jagged distant range, a broader one, then foothills and rolling hills.
      // Far to near: the high range, a lower one in front of it, then rounded hills edged with conifers.
      { base: 0.62, pts: ridge(r, w, 0.62 * h, 0.34 * h, 6) }, // the high range: summits up to about a third from the top
      { base: 0.7, pts: ridge(r, w, 0.7 * h, 0.19 * h, 5) },
      { base: 0.71, pts: ridge(r, w, 0.71 * h, 0.06 * h, 4, 'hills'), trees: treeline(r, w, h) }, // the forest edge behind the meadow
      // The meadow below the camp, open grass with the forest only at its far ends (where the larger game crosses).
      { base: 0.745, pts: ridge(r, w, 0.745 * h, 0.03 * h, 3, 'hills'), trees: treeline(r, w, h * 1.3).filter(([x]) => x < w * 0.06 || x > w * 0.95), meadow: true },
    ];
    const mist = Array.from({ length: 3 }, (_, i) => ({ y: h * (0.66 + i * 0.08), v: 0.006 + r() * 0.01, o: r() * w }));
    const twinkles = Array.from({ length: 30 }, () => ({ x: r() * w, y: r() ** 1.6 * h * 0.45, p: r() * TAU, v: 0.001 + r() * 0.002 }));
    const [front, fg] = layer(w, h);
    // Where the sun and moon arc meets the land: below the highest ridge at either end, by more than the
    // disc's radius, so the disc is hidden when it gets there.
    const skyline = (x) => Math.min(...ridges.map((L) => L.pts[Math.round((x / w) * (L.pts.length - 1))][1]));
    const arcLow = Math.max(skyline(w * 0.08), skyline(w * 0.92)) + 30;
    const peakY = Math.min(...ridges[0].pts.map(([, y]) => y)); // the highest peak: PEAK_M
    return { stars, ridges, front, fg, mist, twinkles, peakY, paintedAt: -Infinity, key: null, wxs: buildWeather(r, w, h), flashSeen: 0, bolt: null, arcLow };
  },
  frame(ctx, st, w, h, now) {
    const tod = st.tod ?? DUSK;
    const wx = tod.wx ?? CLEAR_WX;
    const day = tod.day ?? 0;
    // Snow settles while it falls and melts slowly after (faster in rain); rain leaves puddles that dry out.
    // shortcut: minutes, not hours (so a change of weather shows while watching); real rates would be invisible.
    const dt = Math.min(0.2, Math.max(0, (now - (st.coverAt ?? now)) / 1000));
    st.coverAt = now;
    const cl = (v) => Math.max(0, Math.min(1, v));
    // Sun on the ground (daylight under a clear sky) dries the puddles and melts the snow far faster.
    const sun = day * (1 - wx.cloud);
    // Settling over about 50 s in ordinary snow; a blizzard (storm) buries the ground in about 10 s.
    // Melting is slow: about 10 minutes under overcast, 4 in rain, 1.5 in sunshine (measured before: 40 s
    // in rain, which read as the snow vanishing). The deep snow on the log takes 2.5 times as long.
    const thaw = (1 + 2.2 * wx.rain + 6 * sun) / 600;
    st.snowCover = cl((st.snowCover ?? 0) + dt * (wx.snow > 0.05 ? (wx.snow * (1 + 4 * wx.storm)) / 50 : -thaw));
    // Depth on the log: deep enough to bury it after about 13 minutes of steady snow, 1.5 in a blizzard.
    st.snowDepth = cl((st.snowDepth ?? 0) + dt * (wx.snow > 0.05 ? (wx.snow * (1 + 4 * wx.storm)) / 480 : -thaw / 2.5));
    st.wet = cl((st.wet ?? 0) + dt * (wx.rain > 0.05 ? wx.rain / 40 : -(0.4 + 4 * sun) / 120));
    // Snow on the fire pit: only once it is out and cold (the embers smoulder for 45 minutes after sunrise,
    // so not until well after it went out), at the ground's rate; a lit fire melts it off in about 15 s.
    const pitFire = tod.fire ?? 1 - day;
    const pitCold = pitFire <= 0.01 && (tod.smoke ?? 0) <= 0.01;
    st.pitSnow = cl((st.pitSnow ?? 0) + dt * (pitFire > 0.01 ? -(0.1 + pitFire) / 15 : pitCold && wx.snow > 0.05 ? (wx.snow * (1 + 4 * wx.storm)) / 50 : -thaw));
    const pal = weathered(palette(tod.e), wx, day, tod.season, st.snowCover);
    // Sky: a live gradient (one fill a frame).
    const sky = ctx.createLinearGradient(0, 0, 0, h * 0.9);
    pal.sky.forEach((c, i) => sky.addColorStop([0, 0.35, 0.58, 0.7, 0.78, 1][i], c));
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);
    const clear = 1 - Math.max(wx.cloud * 0.92, Math.min(1, wx.fog * 1.12)); // cloud and fog hide the stars, sun and moon
    if (pal.stars * clear > 0.01) {
      ctx.globalAlpha = pal.stars * clear;
      ctx.drawImage(st.stars, 0, 0, w, h);
      for (const t of st.twinkles) sprite(ctx, '#ffffff', 3, t.x, t.y, pal.stars * clear * (0.2 + 0.6 * (0.5 + 0.5 * Math.sin(now * t.v + t.p)) ** 2));
    }
    // Sun by day, moon by night, each on an arc from the left horizon over the top to the right, by how far
    // through the day (or night) it is; they rise and set behind the ridges.
    // The arc ends below the ridges at both ends, so the sun sets fully behind them at sunset (and rises
    // from behind them at sunrise); the moon rises only once the sun is down, and sets by sunrise.
    const horizon = st.arcLow;
    const height = horizon - h * 0.12;
    const isDay = tod.e >= 0;
    const sunU = isDay ? tod.u : tod.u < 0.5 ? 1 + tod.u * 0.1 : -(1 - tod.u) * 0.1; // carries on below the ridges
    const glowIn = (v) => Math.min(1, Math.max(0, v)); // halos fade with the light, so nothing pops off
    // Golden hour 0..1: the sun low, from just below the horizon to about a quarter of the way up.
    const e = tod.e ?? -1;
    const up = Math.min(1, Math.max(0, (e + 0.06) / 0.1)); // the sun's light, from just below the horizon
    const gold = up * Math.min(1, Math.max(0, (0.3 - e) / 0.2)) * clear;
    const sunAt = skyArc(sunU, w, horizon, height);
    // Sun rays: soft beams fanning out from the sun, slowly shifting; behind the sun disc, the clouds and the ridges, so when the sun is
    // low they stream over the peaks. Faint by day, strongest in the golden hour.
    const rays = clear * (0.25 * up + 0.75 * gold);
    if (rays > 0.01) drawSunRays(ctx, sunAt.x, sunAt.y, w, h, now, rays, gold);
    if (tod.e > -0.12) {
      const { x, y } = skyArc(sunU, w, horizon, height);
      const low = 1 - Math.min(1, Math.max(0, tod.e) / 0.25);
      sprite(ctx, mix('#ffe39a', '#ffb070', low), 120 + 80 * wx.cloud, x, y, 0.5 * (1 - 0.6 * wx.cloud) * glowIn((tod.e + 0.12) / 0.17));
      ctx.globalAlpha = clear;
      ctx.fillStyle = mix('#fff0b8', '#ffd08a', low); // warm even at noon, never plain white
      ctx.beginPath();
      ctx.arc(x, y, 22, 0, TAU);
      ctx.fill();
    }
    if (!isDay) {
      const { x, y } = skyArc(tod.u, w, horizon, height);
      const lit = (1 - Math.cos(TAU * (tod.moon ?? 0.5))) / 2; // fraction of the disc lit
      const a = (1 - day) * clear;
      sprite(ctx, '#cdbfe8', 150, x, y, 0.6 * a * lit * glowIn(-tod.e / 0.15));
      drawMoon(ctx, x, y, 24, tod.moon ?? 0.5, tod.south, a);
    }
    drawClouds(ctx, wx, st, w, h, now, day);
    // Ridges and haze: repainted only when the light has changed, at most 10 times a second.
    const key = pal.ridge.join() + pal.haze.join() + pal.caps + pal.snowLine + pal.meadow;
    if (key !== st.key && now - st.paintedAt > 100) {
      st.key = key;
      st.paintedAt = now;
      paintRidges(st, pal, w, h);
    }
    ctx.globalAlpha = 1;
    ctx.drawImage(st.front, 0, 0, w, h);
    drawTrees(ctx, st, pal, w, h, now, wx);
    // The overcast, down to its base at a real height over the range (it hides the peaks above it).
    const deck = deckOf(wx);
    const baseY = Math.max(h * 0.08, altY(CAMP_M + cloudBaseM(wx), h * 0.62, st.peakY)); // 0.62: the high range's foot
    if (deck > 0.01) drawDeck(ctx, wx, st, w, h, deck, day, baseY);
    // Lightning: out of the cloud base, down onto the range; the whole scene lights up.
    if (tod.flash && tod.flash !== st.flashSeen) {
      st.flashSeen = tod.flash;
      st.bolt = makeBolt(rng(Math.floor(tod.flash)), w, h, baseY - h * 0.12, tod.flashDist ?? 5); // from inside the cloud
    }
    const fl = tod.flash ? flashLevel(now - tod.flash) * wx.storm : 0;
    if (fl > 0 && st.bolt) {
      // The whole scene lifts a little, most in the sky, fading out down the near ground (no edge).
      const lift = ctx.createLinearGradient(0, 0, 0, h);
      const k = (0.6 + 1.2 * (st.bolt.near ?? 0.5) ** 2) * glowOf(st.bolt); // a strike close by lights everything
      lift.addColorStop(0, rgba('#dfe4ff', Math.min(1, fl * (0.25 - 0.15 * day) * k)));
      lift.addColorStop(0.6, rgba('#dfe4ff', Math.min(1, fl * (0.2 - 0.12 * day) * k)));
      lift.addColorStop(1, rgba('#dfe4ff', 0));
      ctx.globalAlpha = 1;
      ctx.fillStyle = lift;
      ctx.fillRect(0, 0, w, h);
      drawLightning(ctx, st, w, h, fl, day, baseY);
    }
    const m = glow(mix('#d8c4e0', '#f4f4f0', tod.day ?? 0), 64);
    for (const s of st.mist) {
      const x = ((s.o + now * s.v) % (w * 1.6)) - w * 0.6;
      ctx.globalAlpha = 0.07 + wx.fog * 0.3;
      ctx.drawImage(m, x, s.y - 30 - wx.fog * 60, w * 0.7, 60 + wx.fog * 160);
    }
    // Fog: thick enough in a real fog (0.85) to leave the range a ghost and the forest a shadow, thinner close
    // by (under the names, which stay crisp); the camp gets its own lighter haze once it is drawn.
    const fogC = mix('#2a2f3c', '#d3d7dd', Math.min(1, day * 1.4));
    if (wx.fog > 0.02) {
      const veil = ctx.createLinearGradient(0, 0, 0, h);
      const c = fogC;
      const a = (k) => Math.min(0.97, wx.fog * k);
      veil.addColorStop(0, rgba(c, a(0.9)));
      veil.addColorStop(0.62, rgba(c, a(1.12)));
      veil.addColorStop(0.75, rgba(c, a(0.95)));
      veil.addColorStop(1, rgba(c, a(0.4)));
      ctx.globalAlpha = 1; // the mist above leaves it at a third, which made every fog thin
      ctx.fillStyle = veil;
      ctx.fillRect(0, 0, w, h);
    }
    // The camp the view is seen from, in the foreground: the fire clear of the counters (bottom left) and the
    // mixer (bottom right), on ground just in front of the nearest ridge.
    const fx = w * 0.62;
    const fy = h * 0.87; // low in the view, so the meadow shows beyond the terrace's back edge; room for the log in front
    const cs = (1.9 * Math.min(w, h)) / 900;
    const fire = tod.fire ?? 1 - day;
    // Where the camp is, for the animals that wander through it, and its ground's edge, which hides the meadow behind.
    st.camp = { x: fx, y: fy, s: cs, edge: drawCampsite(ctx, w, h, fx, fy, cs, day, pal.ridge[3], fire, { snow: st.snowCover, wet: st.wet, sky: mix(pal.sky[1], '#9aa3ad', 0.5 * deck * day), rain: wx.rain, now, wind: wx.wind, gust: wx.storm * gustAt(now - 250) }) };
    drawCampfire(ctx, fx, fy, cs, now, day, wx, fire, tod.smoke ?? 0, st.pitSnow, tod.busy ?? 0.5);
    drawCampLog(ctx, fx, fy, cs, day, fire, st.snowDepth, st.camp.edge.colorAt);
    if (wx.fog > 0.2) {
      // The fog round the camp: the tent and the far side of the terrace soften, the ground at your feet clear.
      const haze = ctx.createLinearGradient(0, h * 0.7, 0, h);
      haze.addColorStop(0, rgba(fogC, (wx.fog - 0.2) * 0.55));
      haze.addColorStop(1, rgba(fogC, (wx.fog - 0.2) * 0.1));
      ctx.globalAlpha = 1;
      ctx.fillStyle = haze;
      ctx.fillRect(0, h * 0.7, w, h * 0.3);
    }
    // Golden-hour light over everything: a warm wash, strongest on the sun's side.
    if (gold > 0.01) {
      ctx.save();
      ctx.globalCompositeOperation = 'soft-light';
      const g = ctx.createRadialGradient(sunAt.x, sunAt.y, 0, sunAt.x, sunAt.y, Math.hypot(w, h));
      g.addColorStop(0, rgba('#ffb040', 0.9 * gold));
      g.addColorStop(0.5, rgba('#ff9a3c', 0.55 * gold));
      g.addColorStop(1, rgba('#ff8a50', 0.25 * gold));
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }
    drawRain(ctx, wx, st, w, h, now, mix('#8c96ad', '#dde4ee', day), 0.22 + 0.2 * day);
    drawSnow(ctx, wx, st, w, h, now, day);
    drawBlowingSnow(ctx, wx, st, w, h, now, day);
    ctx.globalAlpha = 1;
  },
  // Night: a firefly (flickering warm glow). Day: a dandelion seed. A suspicious name is a red lantern either way.
  mark(ctx, st, s, x, y, alpha, color, now) {
    const sus = s.kind === 'sus';
    const day = sus ? 0 : (st.tod?.day ?? 0);
    const flicker = 0.65 + 0.35 * Math.sin(now * 0.007 + s.born * 3);
    if (day < 1) {
      const a = alpha * (1 - day);
      sprite(ctx, sus ? color : '#ffd27a', sus ? 22 : 12, x, y, a * flicker * (sus ? 1 : 0.6));
      sprite(ctx, color, sus ? 10 : 7, x, y, a * flicker);
      sprite(ctx, '#fff6d6', 2, x, y, a);
    }
    const drift = st.tod?.drift ?? 'seed';
    if (day > 0 && drift !== 'seed') {
      driftMark(ctx, drift, x, y, alpha * day, now, s.born, st.tod?.wx?.wind ?? 0.15);
      return;
    }
    if (day > 0) {
      const sway = Math.sin(now * 0.002 + s.born) * (0.3 + (st.tod?.wx?.wind ?? 0.15) * 0.8);
      ctx.globalAlpha = alpha * day * 0.9;
      ctx.strokeStyle = '#fbfbf4';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(x, y + 7);
      ctx.lineTo(x, y);
      for (let i = 0; i < 9; i++) {
        const t = sway - Math.PI / 2 + ((i - 4) / 4) * 1.2;
        ctx.moveTo(x, y);
        ctx.lineTo(x + Math.cos(t) * 6, y + Math.sin(t) * 6);
      }
      ctx.stroke();
      ctx.fillStyle = '#5b4a36';
      ctx.fillRect(x - 1, y + 6, 2, 3);
    }
  },
};

const DUSK = { e: -0.12, rising: false, u: 0.04, day: daylight(-0.12) }; // without a clock: the original look

// The moon's near side as seen from the northern hemisphere (north up), stylized: the dark seas (maria)
// as soft overlapping patches, and the bright young craters Tycho (with its rays), Copernicus and Kepler.
// Positions are in units of the moon's radius, x to the right (the eastern limb, where Crisium sits).
const MARIA = [
  // [x, y, rx, ry, angle, strength]: several patches per sea, overlapping, so the seas join up as on
  // the real moon (one dark sweep down the west, a chain down the east).
  [-0.35, -0.38, 0.3, 0.26, -0.3, 1], // Mare Imbrium
  [-0.56, -0.3, 0.2, 0.18, 0, 0.9],
  [-0.68, -0.04, 0.2, 0.36, 0.1, 0.9], // Oceanus Procellarum
  [-0.48, 0.1, 0.22, 0.24, 0, 0.8],
  [-0.3, 0.04, 0.18, 0.14, 0, 0.65], // Mare Insularum
  [-0.3, 0.22, 0.18, 0.13, 0.3, 0.75], // Mare Cognitum
  [-0.18, 0.36, 0.22, 0.16, 0.2, 0.8], // Mare Nubium
  [-0.52, 0.42, 0.11, 0.1, 0, 0.9], // Mare Humorum
  [-0.15, -0.62, 0.38, 0.07, 0.05, 0.6], // Mare Frigoris
  [0.25, -0.6, 0.16, 0.05, -0.1, 0.5],
  [0.2, -0.34, 0.2, 0.19, 0, 1], // Mare Serenitatis
  [0.05, -0.2, 0.15, 0.1, 0, 0.7], // Mare Vaporum
  [0.36, -0.08, 0.24, 0.2, 0.4, 1], // Mare Tranquillitatis
  [0.3, 0.08, 0.18, 0.13, 0, 0.85],
  [0.48, 0.2, 0.12, 0.14, 0, 0.8],
  [0.56, 0.15, 0.11, 0.18, -0.2, 0.9], // Mare Fecunditatis
  [0.38, 0.32, 0.11, 0.11, 0, 0.85], // Mare Nectaris
  [0.72, -0.27, 0.11, 0.13, 0.2, 1], // Mare Crisium
];
const BRIGHT = [[-0.12, 0.72, 0.045], [-0.3, -0.08, 0.035], [-0.6, -0.06, 0.025]]; // Tycho, Copernicus, Kepler
const moonFaces = new Map();
function moonFace(size) {
  if (moonFaces.has(size)) return moonFaces.get(size);
  // The seas are painted small and scaled up, which blurs the patches together into soft continuous
  // shapes; the bright craters and rays go on top at full size.
  const small = 18;
  const [sc, sg] = layer(small, small);
  const sR = small / 2;
  sg.translate(sR, sR);
  for (const [x, y, rx, ry, ang, k] of MARIA) {
    sg.save();
    sg.translate(x * sR, y * sR);
    sg.rotate(ang);
    sg.scale(1, ry / rx);
    const grad = sg.createRadialGradient(0, 0, 0, 0, 0, rx * sR);
    grad.addColorStop(0, `rgba(128, 128, 130, ${0.5 * k})`);
    grad.addColorStop(0.55, `rgba(128, 128, 130, ${0.42 * k})`);
    grad.addColorStop(1, 'rgba(128, 128, 130, 0)');
    sg.fillStyle = grad;
    sg.beginPath();
    sg.arc(0, 0, rx * sR, 0, TAU);
    sg.fill();
    sg.restore();
  }
  const [c, g] = layer(size, size);
  const R = size / 2;
  g.imageSmoothingQuality = 'high';
  g.drawImage(sc, 0, 0, size, size);
  g.translate(R, R);
  // Tycho's rays: faint bright streaks across the southern half.
  g.strokeStyle = 'rgba(255, 252, 240, 0.12)';
  g.lineWidth = R * 0.02;
  g.beginPath();
  for (let i = 0; i < 9; i++) {
    const t = -Math.PI / 2 + (i - 4) * 0.42;
    g.moveTo(-0.12 * R, 0.72 * R);
    g.lineTo(-0.12 * R + Math.cos(t) * R * (0.5 + (i % 3) * 0.15), 0.72 * R + Math.sin(t) * R * (0.5 + (i % 3) * 0.15));
  }
  g.stroke();
  for (const [x, y, rr] of BRIGHT) {
    const grad = g.createRadialGradient(x * R, y * R, 0, x * R, y * R, rr * R * 2.2);
    grad.addColorStop(0, 'rgba(255, 253, 245, 0.9)');
    grad.addColorStop(1, 'rgba(255, 253, 245, 0)');
    g.fillStyle = grad;
    g.fillRect((x - rr * 2.2) * R, (y - rr * 2.2) * R, rr * 4.4 * R, rr * 4.4 * R);
  }
  moonFaces.set(size, c);
  return c;
}

// The moon in its phase (0 new .. 0.5 full .. 1): the lit part bounded by a half circle and an elliptical
// terminator, lit on the right while waxing; the dark part only just visible by earthshine. The real
// markings show on the lit part. From the southern hemisphere the whole moon is seen upside down (so
// the lit side and the markings both turn round).
export function drawMoon(ctx, x, y, r, phase, south, a) {
  ctx.save();
  ctx.translate(x, y);
  if (south) ctx.rotate(Math.PI);
  const c = Math.cos(TAU * phase); // 1 new, -1 full
  // Earthshine: barely there, and only while the lit part is thin (it washes out as the moon fills).
  ctx.globalAlpha = a * 0.045 * Math.max(0, c);
  ctx.fillStyle = '#9aa6c4';
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, TAU);
  ctx.fill();
  // The lit part, built mirrored while waning (lit on the left); path points keep the transform they
  // were added under, so the markings drawn after the restore are not mirrored.
  ctx.save();
  if (phase > 0.5) ctx.scale(-1, 1);
  ctx.beginPath();
  ctx.arc(0, 0, r, -Math.PI / 2, Math.PI / 2);
  ctx.ellipse(0, 0, r * Math.abs(c), r, 0, Math.PI / 2, -Math.PI / 2, c > 0);
  ctx.restore();
  ctx.globalAlpha = a;
  ctx.fillStyle = '#efe7d3';
  ctx.fill();
  ctx.clip();
  ctx.drawImage(moonFace(128), -r, -r, r * 2, r * 2);
  ctx.restore();
}

// Season colours for the near ridges by day (never red: red is the suspicious signal).
const SEASON_TINT = { spring: '#5d8a56', summer: '#4b6a3c', autumn: '#9a6a34', winter: '#8794a4' };

// Lying snow: dim blue-grey at night (not glowing), soft white under an overcast day.
export const snowLight = (day) => mix('#3b4352', '#e6ebf0', day);

// The time-of-day palette, greyed and dimmed by cloud, with season tints and winter snow caps.
export function weathered(pal, wx, day, seasonName, cover = 0) {
  const overcast = Math.max(wx.cloud * (0.45 + 0.35 * wx.rain + 0.2 * wx.storm), wx.fog * 0.9);
  const grey = mix('#171b23', '#a3aab4', day * (1 - 0.4 * wx.rain - 0.25 * wx.storm)); // rain skies are darker
  const tint = SEASON_TINT[seasonName];
  return {
    sky: pal.sky.map((c) => mix(c, grey, overcast * 0.8)),
    ridge: pal.ridge.map((c, i) => {
      const t = tint && i >= 1 ? mix(c, tint, 0.22 * day * (i / 3)) : c;
      const r = mix(t, mix('#0d1016', '#6d7480', day), overcast * 0.35);
      return i >= 2 ? mix(r, snowLight(day), cover * (i === 2 ? 0.45 : 0.85)) : r; // settled snow (the forest stays darker)
    }),
    haze: pal.haze.map((c) => mix(c, grey, overcast * 0.6)),
    stars: pal.stars,
    // Snow is only a little lighter than the rock at night (moonlit, not glowing), white by day.
    caps: mix(pal.ridge[0], '#f2f5f8', 0.06 + 0.94 * day), // high peaks keep snow all year
    meadow: mix(mix(mix(pal.ridge[3], '#8a9a5c', 0.55 * day), mix('#0d1016', '#6d7480', day), overcast * 0.35), snowLight(day), cover * 0.9), // grass, sunlit by day
    snowLine: seasonName === 'winter' ? 0.75 : seasonName === 'summer' ? 0.35 : 0.55, // share of the height down
  };
}

// What drifts past a name by day besides the dandelion seed: a blossom petal, a leaf, a snowflake.
function driftMark(ctx, kind, x, y, a, now, born, wind) {
  const spin = now * 0.0016 * (1 + wind) + born * 7;
  ctx.globalAlpha = a * 0.92;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(spin);
  if (kind === 'petal') {
    ctx.fillStyle = '#f7d3df';
    ctx.beginPath();
    ctx.ellipse(0, 0, 5, 3, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#e9a9bf';
    ctx.beginPath();
    ctx.ellipse(-2, 0, 2, 1.4, 0, 0, TAU);
    ctx.fill();
  } else if (kind === 'leaf') {
    ctx.fillStyle = ['#d99a3a', '#b8742a', '#e0b84a'][Math.floor(born * 13) % 3];
    ctx.beginPath();
    ctx.moveTo(-7, 0);
    ctx.quadraticCurveTo(0, -5, 7, 0);
    ctx.quadraticCurveTo(0, 5, -7, 0);
    ctx.fill();
    ctx.strokeStyle = 'rgba(70, 45, 20, 0.6)';
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    ctx.moveTo(-8, 0);
    ctx.lineTo(6, 0);
    ctx.stroke();
  } else {
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i < 3; i++) {
      const t = (i * Math.PI) / 3;
      ctx.moveTo(-Math.cos(t) * 5, -Math.sin(t) * 5);
      ctx.lineTo(Math.cos(t) * 5, Math.sin(t) * 5);
    }
    ctx.stroke();
  }
  ctx.restore();
}

// Conifers standing on the hill lines: narrow spires, a little taller than wide, drawn each frame so they
// bend in the wind: leaning downwind (to the right, as the rain blows) with it, swaying, and bowing hard
// as each storm gust sweeps across from the left. The forest behind the meadow is clipped to above the
// meadow's crest (the meadow, in front, hides its foot), and takes a little of the haze laid over its hills.
function drawTrees(ctx, st, pal, w, h, now, wx) {
  const meadow = st.ridges.find((L) => L.meadow);
  st.ridges.forEach((L, i) => {
    if (!L.trees) return;
    ctx.save();
    if (meadow && L !== meadow) {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      for (const [x, y] of meadow.pts) ctx.lineTo(x, y);
      ctx.lineTo(w, 0);
      ctx.closePath();
      ctx.clip();
    }
    ctx.fillStyle = L === meadow ? pal.ridge[i] : mix(pal.ridge[i], pal.haze[i], 0.08);
    const step = w / (L.pts.length - 1);
    ctx.beginPath();
    for (const [x, th] of L.trees) {
      const k = Math.min(L.pts.length - 2, Math.floor(x / step));
      const y = L.pts[k][1] + (L.pts[k + 1][1] - L.pts[k][1]) * (x / step - k) + 1;
      const g = wx.storm * gustAt(now - (x / w) * 700); // the gust reaches the left first
      const wave = Math.sin(now * 0.0031 + x * 0.021) * 0.6 + Math.sin(now * 0.0073 + x * 0.05) * 0.4;
      const lean = th * (wx.wind * 0.12 + g * 0.55 + (0.02 + 0.08 * wx.wind + 0.18 * g) * wave);
      ctx.moveTo(x - th * 0.32, y);
      ctx.lineTo(x + lean, y - th * (1 - 0.15 * g));
      ctx.lineTo(x + th * 0.32, y);
    }
    ctx.fill();
    ctx.restore();
  });
}

function paintRidges(st, pal, w, h) {
  const g = st.fg;
  g.clearRect(0, 0, w, h);
  st.ridges.forEach((L, i) => {
    g.fillStyle = pal.ridge[i];
    g.beginPath();
    g.moveTo(0, h);
    for (const [x, y] of L.pts) g.lineTo(x, y);
    g.lineTo(w, h);
    g.fill();
    if (L.meadow) {
      // Open grass: lit along its crest, deepening down the slope.
      const top = Math.min(...L.pts.map(([, y]) => y));
      const m = g.createLinearGradient(0, top, 0, h);
      m.addColorStop(0, pal.meadow);
      m.addColorStop(0.5, mix(pal.meadow, pal.ridge[i], 0.6));
      m.addColorStop(1, pal.ridge[i]);
      g.fillStyle = m;
      g.beginPath();
      g.moveTo(0, h);
      for (const [x, y] of L.pts) g.lineTo(x, y);
      g.lineTo(w, h);
      g.fill();
      g.fillStyle = pal.ridge[i];
    }
    if (i === 0 && pal.caps) {
      // Snow high on the peaks all year, lower in winter: down from each point above the snow line, with a
      // ragged lower edge, as snow lies in gullies and on ledges rather than in a band.
      const top = Math.min(...L.pts.map(([, y]) => y));
      const line = top + (L.base * h - top) * pal.snowLine;
      g.fillStyle = pal.caps;
      g.beginPath();
      L.pts.forEach(([x, y], k) => (k ? g.lineTo(x, y) : g.moveTo(x, y)));
      for (let k = L.pts.length - 1; k >= 0; k--) {
        const [x, y] = L.pts[k];
        const rag = 0.3 + 0.4 * (0.5 + 0.5 * Math.sin(k * 0.41) * Math.sin(k * 0.13 + 1.7)); // gullies, a few points wide
        g.lineTo(x, y + Math.max(0, line - y) * rag);
      }
      g.fill();
    }
    if (i < 3) {
      const hz = g.createLinearGradient(0, L.base * h - 0.02 * h, 0, L.base * h + 0.12 * h);
      hz.addColorStop(0, rgba(pal.haze[i], 0));
      hz.addColorStop(0.5, rgba(pal.haze[i], 0.16));
      hz.addColorStop(1, rgba(pal.haze[i], 0));
      g.fillStyle = hz;
      g.fillRect(0, 0, w, h);
    }
  });
}

// ---------------------------------------------------------------- ocean

// The sea surface across the top of the ocean view: where the waterline is at x, now. Calm water
// rolls gently; wind raises the swell and shortens it, and a storm adds a steep chop. wx: weather
// levels 0..1 (wind is m/s over 14). Shared with the eggs, so a bottle rides it and a periscope breaks it.
const SEA_FADE_MS = 3500; // how long a change of sea takes to fade in
export const SURFACE = 0.13; // the mean waterline, as a fraction of the height
// The sky above the waterline and the waves themselves, seen from just below: the sky follows the
// time of day and greys with cloud, rain and fog; the waterline is a bright, moving edge (the light
// through the surface), with foam on the crests when the wind is up.
function drawSurface(ctx, st, w, h, now, day, wx) {
  const top = h * SURFACE + 20;
  const pts = [];
  for (let x = 0; x <= w + 8; x += 8) pts.push([x, surfaceY(x, now, h, wx)]);
  const grey = Math.min(1, wx.cloud * 0.7 + wx.rain * 0.3 + wx.fog * 0.6);
  const hi = mix(mix('#0a1222', '#8fc3e0', day), mix('#141a22', '#9aa6ae', day), grey);
  const lo = mix(mix('#14223a', '#cfe6ef', day), mix('#1c232c', '#b7c0c6', day), grey);
  const sky = ctx.createLinearGradient(0, 0, 0, top);
  sky.addColorStop(0, hi);
  sky.addColorStop(1, lo);
  ctx.fillStyle = sky;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  for (const [x, y] of pts) ctx.lineTo(x, y);
  ctx.lineTo(w, 0);
  ctx.closePath();
  ctx.fill();
  // The waterline: the surface's underside catching the light.
  ctx.strokeStyle = rgba(mix('#1d3140', '#e4f6fb', day), 0.15 + 0.6 * day); // at night only a faint edge
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.stroke();
  // Whitecaps: a crest standing well above the mean waterline, in a wind, breaks into white water,
  // thickest on the crest and spilling down its front (the waves run toward -x), with bubbles in it
  // and spray thrown up off the top. The bigger the crest and the stronger the wind, the more of it.
  const gust = Math.min(1, Math.max(0, (wx.wind - 0.3) * 2.5) + wx.storm);
  if (gust > 0.02) {
    const mean = h * SURFACE;
    const foam = rgba(mix('#c3ccd2', '#ffffff', day), 0.45 + 0.4 * day);
    const t = now / 1000;
    const hash = (j) => Math.abs(Math.sin(j * 12.9898) * 43758.5453) % 1;
    for (let i = 1; i < pts.length - 1; i++) {
      const [y0, y1, y2] = [pts[i - 1][1], pts[i][1], pts[i + 1][1]];
      if (!(y1 < y0 && y1 <= y2)) continue;
      // The crest's true position between the sample points (a parabola through three), so the cap
      // glides with the wave instead of stepping from one sample to the next.
      const den = y0 - 2 * y1 + y2;
      const off = den > 1e-6 ? (0.5 * (y0 - y2)) / den : 0;
      const cx = pts[i][0] + off * 8;
      const cy = y1 - 0.25 * (y0 - y2) * off;
      const k = gust * Math.min(1, Math.max(0, (mean - cy - 4) / 8)); // how hard this crest breaks
      if (k < 0.02) continue;
      const back = 6 + 10 * k; // behind the crest
      const front = 14 + 34 * k; // spilling down its face
      const thick = 1.5 + 4 * k;
      const env = (x) => {
        const u = x < cx ? (cx - x) / front : (x - cx) / back; // 0 at the crest, 1 at the ends
        return u >= 1 ? 0 : (1 - u) ** 1.4;
      };
      ctx.fillStyle = foam;
      ctx.globalAlpha = Math.min(1, k * 3); // fades in and out as the crest grows and falls
      ctx.beginPath();
      const top = [];
      const bot = [];
      for (let j = 0; j <= 16; j++) {
        const x = cx - front + ((front + back) * j) / 16;
        const e = env(x);
        const y = surfaceY(x, now, h, wx);
        top.push([x, y - thick * 0.7 * e]);
        bot.push([x, y + thick * e * (x < cx ? 1.3 : 0.8)]);
      }
      top.forEach(([x, y], j) => (j ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      for (let j = bot.length - 1; j >= 0; j--) ctx.lineTo(...bot[j]);
      ctx.closePath();
      ctx.fill();
      // Bubbles in the white water and spray thrown off the top, placed relative to the crest so
      // they glide with it (the crest moves only slowly; the sum of the wave trains barely travels).
      const a = Math.min(1, k * 3);
      for (let j = 0; j < 18; j++) {
        const x = cx - front * hash(j) ** 1.3 + back * 0.4 * hash(j + 40);
        const e = env(x);
        if (e <= 0) continue;
        ctx.globalAlpha = 0.6 * e * a;
        ctx.fillRect(x, surfaceY(x, now, h, wx) + (hash(j + 80) - 0.3) * thick * 2 * e, 1.2, 1.2);
      }
      for (let j = 0; j < Math.round(4 * k * (1 + wx.storm)); j++) {
        const life = (t * 1.3 + hash(j + 120)) % 1;
        ctx.globalAlpha = (1 - life) * 0.7 * a;
        ctx.fillRect(cx - 4 + 8 * hash(j + 160) + life * 14, cy - 2 - life * (1 - life) * 4 * (4 + 6 * k), 1.3, 1.3);
      }
      ctx.globalAlpha = 1;
    }
  }
}
export function surfaceY(x, now, h, wx = {}) {
  const wind = wx.wind ?? 0.15;
  const storm = wx.storm ?? 0;
  const amp = 1.5 + 9 * wind + 6 * storm;
  const t = now / 1000;
  // Every wave train has a fixed length and speed; the weather only changes how much of each there
  // is. (Speeds that depended on the wind made every crest jump when the weather changed.)
  const swell = 0.6 * ((1 - wind) * Math.sin(x * 0.006 + t * 0.7) + wind * Math.sin(x * 0.011 + t * 1.4 + 1.3));
  const roll = 0.3 * ((1 - wind) * Math.sin(x * 0.019 - t * 1.1) + wind * Math.sin(x * 0.024 - t * 1.9 + 0.7));
  const chop = (0.12 + 0.4 * storm) * Math.sin(x * 0.061 + t * 2.7) * Math.sin(x * 0.013 - t * 0.9);
  return h * SURFACE + amp * (swell + roll + chop);
}

// Light shafts (crepuscular rays under water): the waves focus sunlight into sheets that hang down
// through the water. Seen from below they all fan out from one point far above (toward the sun),
// overlap into soft, low-contrast bands, are brightest a little under the surface and dissolve into
// the haze with depth, and slide sideways as the waves above move. Drawn as thin wedges from that
// point onto a quarter-resolution layer, which the upscale blurs into volume.
function drawRays(g, st, h, now, tint) {
  const t = now / 1000;
  const w = st.rayW;
  const sun = ((st.tod?.hour ?? 12) - 12) / 6; // -1 morning .. 1 evening
  const vx = w * 0.5 + sun * w * 0.6; // the point the shafts come from, far above the water
  const vy = -h * 1.6;
  const top = h * 0.12;
  const depth = g.createLinearGradient(0, top, 0, h * 0.8);
  depth.addColorStop(0, `rgba(${tint}, 0)`);
  depth.addColorStop(0.1, `rgba(${tint}, 0.8)`);
  depth.addColorStop(0.35, `rgba(${tint}, 0.4)`);
  depth.addColorStop(1, `rgba(${tint}, 0)`);
  g.fillStyle = depth;
  const span = Math.atan2(w * 0.75, h * 2.4); // half the fan's angle, enough to cover the width
  for (const ray of st.rays) {
    // Each shaft drifts sideways with the swell and brightens and fades as the light refocuses.
    const ang = ray.a * span + Math.sin(t * 0.05 + ray.p) * 0.012 + Math.sin(t * 0.17 + ray.p * 3) * 0.004;
    const half = ray.wd * (0.7 + 0.3 * Math.sin(t * ray.f * 0.5 + ray.p));
    const on = 0.5 + 0.5 * Math.sin(t * ray.f + ray.p) * Math.sin(t * ray.f * 0.31 + ray.p * 1.7);
    g.globalAlpha = ray.i * on;
    g.beginPath();
    g.moveTo(vx, vy);
    for (const a of [ang - half, ang + half]) {
      const dx = Math.sin(a);
      const dy = Math.cos(a);
      g.lineTo(vx + (dx * (h * 0.8 - vy)) / dy, h * 0.8);
    }
    g.closePath();
    g.save();
    g.clip();
    g.fillRect(0, top, w, h * 0.8 - top);
    g.restore();
  }
  g.globalAlpha = 1;
}

const ocean = {
  label: 'ocean',
  halo: '#031322',
  markW: 18,
  animated: true,
  // Bubbles rise from the depths at their own speed, zigzagging, swelling as they go.
  spawn(r, w, h) {
    return {
      x0: r() * w * 0.9,
      y0: h * (0.5 + r() * 0.38),
      rise: h * (0.22 + r() * 0.38),
      top: h * (SURFACE + 0.07), // the highest a name rises: just under the waves
      amp: 6 + r() * 16,
      f: 1.2 + r() * 2,
      p: r() * TAU,
      g: 0.88 + r() * 0.22,
    };
  },
  path(p, life) {
    const ph = life * TAU * p.f + p.p;
    const rise = Math.min(p.rise, p.y0 - (p.top ?? -Infinity)); // names stop short of the surface
    return { x: p.x0 + Math.sin(ph) * p.amp, y: p.y0 - rise * life ** 1.25, scale: p.g + 0.15 * life }; // no tilt: rotated text costs ~15 fps
  },
  build(w, h) {
    const r = rng(23);
    const [bg, bgG] = layer(w, h); // painted for the chosen sea on the first frame (and when it changes)
    const snow = Array.from({ length: 150 }, () => ({ x: r() * w, y: r() * h, s: 0.6 + r() * 1.4, v: 0.004 + r() * 0.012, p: r() * TAU }));
    const rays = Array.from({ length: 46 }, () => ({ a: r() * 2 - 1, wd: 0.002 + r() ** 2 * 0.014, p: r() * TAU, f: 0.15 + r() * 0.5, i: 0.02 + r() * 0.05 }));
    const kelp = Array.from({ length: 10 }, () => ({ x: r() * w, hgt: h * (0.25 + r() * 0.35), p: r() * TAU, wd: 3 + r() * 4 }));
    return { bg, bgG, rayW: w, snow, rays, kelp, floes: iceFloes(w), life: createLife(), wxs: buildWeather(r, w, h) };
  },
  frame(ctx, st, w, h, now) {
    const day = st.tod?.day ?? 1;
    const wx = st.tod?.wx ?? CLEAR_WX;
    const want = SEAS[st.tod?.sea] ? st.tod.sea : 'temperate';
    if (!st.painted) {
      st.floorMask = paintSea(st.bgG, w, h, want);
      st.painted = want;
    }
    // A change of sea fades in over a few seconds: this frame is still the old sea; at its end it is
    // kept, the new sea is painted, and the kept frame is laid over the new one, fading out.
    const sea = st.painted;
    ctx.drawImage(st.bg, 0, 0, w, h);
    drawUnderside(ctx, w, h, h * SURFACE, now / 1000, day * (1 - 0.7 * wx.cloud), SEAS[sea].ray);
    // Season: a touch warmer in summer, colder and clearer in winter.
    const tint = { summer: 'rgba(60, 120, 90, 0.07)', winter: 'rgba(150, 185, 220, 0.06)' }[st.tod?.season];
    if (tint) {
      ctx.fillStyle = tint;
      ctx.fillRect(0, 0, w, h);
    }
    // Cloud dulls the water.
    if (wx.cloud > 0.02) {
      ctx.fillStyle = `rgba(6, 14, 22, ${wx.cloud * 0.32 * day})`;
      ctx.fillRect(0, 0, w, h);
    }
    // Night: the water darkens and the moon leaves a faint shimmer at the surface.
    if (day < 1) {
      ctx.fillStyle = `rgba(1, 5, 14, ${0.78 * (1 - day)})`;
      ctx.fillRect(0, 0, w, h);
      sprite(ctx, '#9fb8ff', 160, w * 0.62, -40, 0.18 * (1 - day) * (1 - Math.cos(TAU * (st.tod?.moon ?? 0.5))) / 2); // brighter at full moon
      ctx.globalAlpha = 1;
    }
    // The rays move slowly: redraw them at quarter resolution ~20 times a second, blit every frame.
    if (!st.rayLayer) {
      st.rayLayer = document.createElement('canvas');
      st.rayLayer.width = Math.max(1, Math.ceil(w / 4));
      st.rayLayer.height = Math.max(1, Math.ceil((h * 0.8) / 4));
      st.rayAt = -Infinity;
    }
    if (now - st.rayAt > 50) {
      st.rayAt = now;
      const g = st.rayLayer.getContext('2d');
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, st.rayLayer.width, st.rayLayer.height); // all of it: w / 4 may not be whole
      g.setTransform(0.25, 0, 0, 0.25, 0, 0);
      drawRays(g, st, h, now, SEAS[sea].ray);
    }
    const rayA = day * (1 - 0.8 * wx.cloud);
    if (rayA > 0.02) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = rayA;
      ctx.drawImage(st.rayLayer, 0, 0, w, h * 0.8);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
    }
    // Marine snow by day; at night every third speck glows like plankton.
    ctx.fillStyle = 'rgba(190, 225, 235, 0.35)';
    st.snow.forEach((p, i) => {
      const x = p.x + Math.sin(now * 0.0006 + p.p) * 8;
      const y = (p.y + now * p.v) % h;
      if (day < 1 && i % 3 === 0) sprite(ctx, '#5cf2d6', 4, x, y, (1 - day) * (0.35 + 0.35 * Math.sin(now * 0.002 + p.p)));
      ctx.globalAlpha = 1;
      ctx.fillRect(x, y, p.s, p.s);
    });
    drawFloorLight(ctx, w, h, now / 1000, day * (1 - 0.8 * wx.cloud), st.floorMask, { tropical: 0.2, temperate: 0.1, polar: 0.08 }[sea]);
    if (sea === 'temperate') drawKelp(ctx, st.kelp, h, now, day);
    // Schools of fish always passing; now and then a predator.
    drawLife(ctx, st.life, w, h, now / 1000, sea, h * SURFACE, day);
    // Fog above and rain stir the water: shorter visibility.
    const murk = Math.max(wx.fog * 0.5, wx.rain * 0.18);
    if (murk > 0.02) {
      ctx.fillStyle = rgba(mix('#06121a', '#2f5864', day), murk);
      ctx.fillRect(0, 0, w, h);
    }
    drawSurface(ctx, st, w, h, now, day, wx);
    if (sea === 'polar') drawIce(ctx, st.floes, w, now, (x) => surfaceY(x, now, h, wx), day);
    // Rain and snow falling through the air above the waves, clipped to the sky so none falls into the water.
    if (wx.rain > 0.01 || wx.snow > 0.01) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(0, 0);
      for (let x = 0; x <= w + 8; x += 8) ctx.lineTo(x, surfaceY(x, now, h, wx));
      ctx.lineTo(w, 0);
      ctx.closePath();
      ctx.clip();
      drawRain(ctx, wx, st, w, h, now, mix('#8c96ad', '#eef3f8', day), 0.25 + 0.2 * day, 0.4, 3);
      drawSnow(ctx, wx, st, w, h, now, day);
      ctx.restore();
    }
    // Rain on the surface. We see the surface almost edge on, so each drop is a small splash on the
    // waterline itself: a crown thrown up, a droplet jumping back, and a ring spreading flat along it.
    const nr = Math.round(wx.rain * st.wxs.ripples.length);
    if (nr) {
      const c = mix('#5d8796', '#d6eef5', day);
      ctx.strokeStyle = c;
      ctx.fillStyle = c;
      ctx.lineWidth = 1;
      for (let i = 0; i < nr; i++) {
        const rp = st.wxs.ripples[i];
        const t = (now / 900 + rp.p) % 1;
        const slot = Math.floor(now / 900 + rp.p);
        const x = ((rp.x + slot * 0.618) % 1) * w;
        const sy = surfaceY(x, now, h, wx);
        const k = 0.6 + rp.y * 0.8; // drops nearer the viewer splash larger
        ctx.globalAlpha = (1 - t) * 0.55;
        ctx.beginPath();
        ctx.ellipse(x, sy, (2 + t * 16) * k, (0.4 + t * 0.8) * k, 0, 0, TAU);
        ctx.stroke();
        if (t < 0.3) {
          const u = t / 0.3;
          ctx.globalAlpha = (1 - u) * 0.7;
          ctx.beginPath();
          for (const dx of [-1, -0.5, 0, 0.5, 1]) {
            ctx.moveTo(x + dx * (1 + u * 3) * k, sy);
            ctx.lineTo(x + dx * (2 + u * 5) * k, sy - (1 - Math.abs(dx) * 0.4) * (2 + u * 3) * k);
          }
          ctx.stroke();
        }
        if (t > 0.15 && t < 0.55) {
          const u = (t - 0.15) / 0.4;
          ctx.globalAlpha = 0.6;
          ctx.beginPath();
          ctx.arc(x, sy - 4 * u * (1 - u) * 7 * k, 0.9 * k, 0, TAU);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
    }

    if (st.fadeAt != null) {
      const u = Math.min(1, (now - st.fadeAt) / SEA_FADE_MS);
      if (u < 1) {
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = 1 - u * u * (3 - 2 * u);
        ctx.drawImage(st.fadeFrom, 0, 0);
        ctx.restore();
      } else st.fadeAt = null;
    }
    if (want !== sea) {
      const c = ctx.canvas;
      st.fadeTo ??= document.createElement('canvas'); // two canvases: a fade in progress is copied from one to the other
      st.fadeTo.width = c.width;
      st.fadeTo.height = c.height;
      st.fadeTo.getContext('2d').drawImage(c, 0, 0);
      [st.fadeFrom, st.fadeTo] = [st.fadeTo, st.fadeFrom];
      st.fadeAt = now;
      st.floorMask = paintSea(st.bgG, w, h, want);
      st.painted = want;
    }
    // Lightning: the surface flickers.
    const fl = st.tod?.flash ? flashLevel(now - st.tod.flash) * wx.storm : 0;
    if (fl > 0) {
      const g = ctx.createLinearGradient(0, 0, 0, h * 0.4);
      g.addColorStop(0, `rgba(215, 228, 255, ${0.45 * fl})`);
      g.addColorStop(1, 'rgba(215, 228, 255, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h * 0.4);
    }
  },
  // A bubble (or a red jellyfish): ringed sphere with a highlight.
  mark(ctx, st, s, x, y, alpha, color, now) {
    if (s.kind === 'sus') {
      const pulse = 0.8 + 0.2 * Math.sin(now * 0.005 + s.born);
      sprite(ctx, color, 26 * pulse, x, y, alpha * 0.9);
      ctx.globalAlpha = alpha * 0.8;
      ctx.fillStyle = rgba('#ff4d4d', 0.55);
      ctx.beginPath();
      ctx.arc(x, y, 9, Math.PI, 0);
      ctx.fill();
      ctx.strokeStyle = rgba('#ff8080', 0.7);
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = -1; i <= 1; i++) {
        ctx.moveTo(x + i * 5, y);
        ctx.quadraticCurveTo(x + i * 5 + Math.sin(now * 0.006 + i) * 4, y + 9, x + i * 5, y + 16);
      }
      ctx.stroke();
      return;
    }
    sprite(ctx, color, 12, x, y, alpha * 0.35);
    const night = 1 - (st.tod?.day ?? 1);
    if (night > 0) sprite(ctx, '#5cf2d6', 16, x, y, alpha * night * 0.55); // bioluminescent at night
    ctx.globalAlpha = alpha * 0.9;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(x, y, 5.5, 0, TAU);
    ctx.stroke();
    sprite(ctx, '#ffffff', 2, x - 2, y - 2, alpha * 0.8);
  },
};

// ---------------------------------------------------------------- classic (the Phase 4 drift)

const classic = {
  label: 'classic',
  halo: '#070b14',
  markW: 0,
  animated: false,
  spawn: (r, w, h) => ({ x0: w * (0.04 + r() * 0.7), y0: h * (0.25 + r() * 0.6) }),
  path: (p, life) => ({ x: p.x0, y: p.y0 - 70 * life }),
  build: () => ({}),
  frame: () => {},
  mark: () => {},
};

export const SCENES = { space, landscape, ocean, classic };
export const DEFAULT_SCENE = 'space';
export const makeBoltForTest = makeBolt;
