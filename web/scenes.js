// Scenes for the visual field: procedural backgrounds and a mark beside each name. No images and no
// dependencies: everything is canvas drawing, and static layers are pre-rendered once per resize.
//
// A scene: { label, halo (text outline colour), markW (px left of the text reserved for the mark),
// animated, build(w, h) -> state, frame(ctx, state, w, h, now),
// spawn(random, w, h) -> path params, path(params, life 0..1, now) -> {x, y, scale?, rot?, a?},
// mark(ctx, state, spark, x, y, alpha, color, now), onSpark?(state, spark, w, h, now) }
// The scene decides how names arrive and move; the field keeps them apart and out of the UI.

import { daylight, mix, palette, skyArc } from './daytime.js';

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

// Soft round glow sprites, cached per colour and radius (cheaper than shadowBlur every frame).
const sprites = new Map();
export function glow(color, r) {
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

// A ridge line by midpoint displacement: `n` points across the width.
function ridge(r, w, base, amp, rough) {
  const n = 129;
  const ys = new Array(n).fill(0);
  ys[0] = (r() - 0.5) * amp;
  ys[n - 1] = (r() - 0.5) * amp;
  for (let step = n - 1, a = amp; step > 1; step >>= 1, a *= rough) {
    for (let i = step >> 1; i < n; i += step) ys[i] = (ys[i - (step >> 1)] + ys[i + (step >> 1)]) / 2 + (r() - 0.5) * a;
  }
  return ys.map((y, i) => [(i / (n - 1)) * w, base + y]);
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

function drawClouds(ctx, wx, st, w, h, now, day) {
  const n = Math.ceil(wx.cloud * (1 - wx.fog * 0.7) * st.wxs.clouds.length); // in fog, a veil rather than banks
  if (!n) return;
  const speed = 0.004 + wx.wind * 0.03; // px per ms
  const lightA = (0.2 + 0.55 * wx.cloud) * (0.25 + 0.75 * day) * (1 - 0.45 * wx.rain);
  const darkA = (0.25 + 0.5 * wx.cloud) * (1 - day * 0.55);
  for (let i = 0; i < n; i++) {
    const c = st.wxs.clouds[i];
    const cw = 520 * c.k * 1.4;
    const x = ((c.x + now * speed * c.s) % (w + cw * 2)) - cw;
    const ch = 200 * c.k;
    ctx.globalAlpha = lightA;
    ctx.drawImage(cloudSprite('#f3f5f8', c.v), x, c.y, cw, ch);
    ctx.globalAlpha = darkA;
    ctx.drawImage(cloudSprite('#2b3240', c.v), x, c.y + ch * 0.12, cw, ch);
  }
  ctx.globalAlpha = 1;
}

function drawRain(ctx, wx, st, w, h, now, color, alpha) {
  const n = Math.round(wx.rain * st.wxs.drops.length);
  if (!n) return;
  const slant = 0.12 + wx.wind * 0.5;
  ctx.strokeStyle = color;
  ctx.globalAlpha = alpha;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const d = st.wxs.drops[i];
    const y = ((d.y * h + now * 0.9 * d.v) % (h + 40)) - 20;
    const x = (((d.x * w + y * slant) % w) + w) % w;
    const len = 14 + 16 * d.l;
    ctx.moveTo(x, y);
    ctx.lineTo(x - slant * len, y - len);
  }
  ctx.stroke();
  ctx.globalAlpha = 1;
}

function drawSnow(ctx, wx, st, w, h, now, day) {
  const n = Math.round(wx.snow * st.wxs.flakes.length);
  if (!n) return;
  ctx.fillStyle = mix('#9aa3b8', '#ffffff', day);
  for (let i = 0; i < n; i++) {
    const f = st.wxs.flakes[i];
    const y = (f.y * h + now * 0.05 * f.v) % h;
    const x = (((f.x * w + Math.sin(now * 0.0011 * f.v + f.p) * 14 + y * wx.wind * 0.6) % w) + w) % w;
    ctx.globalAlpha = 0.55 + 0.35 * (f.s / 3);
    ctx.fillRect(x, y, f.s, f.s);
  }
  ctx.globalAlpha = 1;
}

// A jagged bolt from the cloud base down behind the far ridge, with one branch.
function makeBolt(r, w, h) {
  const pts = [];
  let x = w * (0.15 + r() * 0.7);
  for (let y = h * 0.08; y < h * 0.62; y += 10 + r() * 22) {
    pts.push([x, y]);
    x += (r() - 0.5) * 36;
  }
  const at = 2 + Math.floor(r() * (pts.length - 3));
  const branch = [pts[at]];
  let [bx, by] = pts[at];
  for (let i = 0; i < 5; i++) branch.push([(bx += (r() - 0.3) * 30), (by += 12 + r() * 14)]);
  return [pts, branch];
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
      { base: 0.6, pts: ridge(r, w, 0.6 * h, 0.16 * h, 0.55) },
      { base: 0.69, pts: ridge(r, w, 0.69 * h, 0.14 * h, 0.55) },
      { base: 0.78, pts: ridge(r, w, 0.78 * h, 0.12 * h, 0.6) },
      { base: 0.88, pts: ridge(r, w, 0.88 * h, 0.08 * h, 0.6) },
    ];
    const mist = Array.from({ length: 3 }, (_, i) => ({ y: h * (0.66 + i * 0.08), v: 0.006 + r() * 0.01, o: r() * w }));
    const twinkles = Array.from({ length: 30 }, () => ({ x: r() * w, y: r() ** 1.6 * h * 0.45, p: r() * TAU, v: 0.001 + r() * 0.002 }));
    const [front, fg] = layer(w, h);
    // Where the sun and moon arc meets the land: below the highest ridge at either end, by more than the
    // disc's radius, so the disc is hidden when it gets there.
    const skyline = (x) => Math.min(...ridges.map((L) => L.pts[Math.round((x / w) * (L.pts.length - 1))][1]));
    const arcLow = Math.max(skyline(w * 0.08), skyline(w * 0.92)) + 30;
    return { stars, ridges, front, fg, mist, twinkles, paintedAt: -Infinity, key: null, wxs: buildWeather(r, w, h), flashSeen: 0, bolt: null, arcLow };
  },
  frame(ctx, st, w, h, now) {
    const tod = st.tod ?? DUSK;
    const wx = tod.wx ?? CLEAR_WX;
    const day = tod.day ?? 0;
    const pal = weathered(palette(tod.e), wx, day, tod.season);
    // Sky: a live gradient (one fill a frame).
    const sky = ctx.createLinearGradient(0, 0, 0, h * 0.9);
    pal.sky.forEach((c, i) => sky.addColorStop([0, 0.35, 0.58, 0.7, 0.78, 1][i], c));
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);
    const clear = 1 - Math.max(wx.cloud * 0.92, wx.fog * 0.8); // cloud and fog hide the stars, sun and moon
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
    if (tod.e > -0.12) {
      const { x, y } = skyArc(sunU, w, horizon, height);
      const low = 1 - Math.min(1, Math.max(0, tod.e) / 0.25);
      sprite(ctx, mix('#fff1c4', '#ffb070', low), 120 + 80 * wx.cloud, x, y, 0.5 * (1 - 0.6 * wx.cloud) * glowIn((tod.e + 0.12) / 0.17));
      ctx.globalAlpha = clear;
      ctx.fillStyle = mix('#fffbe8', '#ffd08a', low);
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
    // Lightning: the sky lights up behind the ridges, and a bolt comes down beyond the far one.
    if (tod.flash && tod.flash !== st.flashSeen) {
      st.flashSeen = tod.flash;
      st.bolt = makeBolt(rng(Math.floor(tod.flash)), w, h);
    }
    const fl = tod.flash ? flashLevel(now - tod.flash) * wx.storm : 0;
    if (fl > 0) {
      ctx.globalAlpha = fl * (0.45 - 0.25 * day);
      ctx.fillStyle = '#dfe4ff';
      ctx.fillRect(0, 0, w, h * 0.7);
      ctx.globalAlpha = fl;
      ctx.strokeStyle = '#f4f6ff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (const line of st.bolt) line.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    // Ridges and haze: repainted only when the light has changed, at most 10 times a second.
    const key = pal.ridge.join() + pal.haze.join() + pal.caps;
    if (key !== st.key && now - st.paintedAt > 100) {
      st.key = key;
      st.paintedAt = now;
      paintRidges(st, pal, w, h);
    }
    ctx.globalAlpha = 1;
    ctx.drawImage(st.front, 0, 0, w, h);
    const m = glow(mix('#d8c4e0', '#f4f4f0', tod.day ?? 0), 64);
    for (const s of st.mist) {
      const x = ((s.o + now * s.v) % (w * 1.6)) - w * 0.6;
      ctx.globalAlpha = 0.07 + wx.fog * 0.3;
      ctx.drawImage(m, x, s.y - 30 - wx.fog * 60, w * 0.7, 60 + wx.fog * 160);
    }
    // Fog: thickest over the far ridges, thinner close by (under the names, which stay crisp).
    if (wx.fog > 0.02) {
      const veil = ctx.createLinearGradient(0, 0, 0, h);
      const c = mix('#2a2f3c', '#d3d7dd', Math.min(1, day * 1.4));
      veil.addColorStop(0, rgba(c, wx.fog * 0.5));
      veil.addColorStop(0.62, rgba(c, wx.fog * 0.95));
      veil.addColorStop(0.8, rgba(c, wx.fog * 0.7));
      veil.addColorStop(1, rgba(c, wx.fog * 0.3));
      ctx.fillStyle = veil;
      ctx.fillRect(0, 0, w, h);
    }
    drawRain(ctx, wx, st, w, h, now, mix('#8c96ad', '#dde4ee', day), 0.22 + 0.2 * day);
    drawSnow(ctx, wx, st, w, h, now, day);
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

// The time-of-day palette, greyed and dimmed by cloud, with season tints and winter snow caps.
export function weathered(pal, wx, day, seasonName) {
  const overcast = Math.max(wx.cloud * (0.45 + 0.35 * wx.rain + 0.2 * wx.storm), wx.fog * 0.9);
  const grey = mix('#171b23', '#a3aab4', day * (1 - 0.4 * wx.rain - 0.25 * wx.storm)); // rain skies are darker
  const tint = SEASON_TINT[seasonName];
  return {
    sky: pal.sky.map((c) => mix(c, grey, overcast * 0.8)),
    ridge: pal.ridge.map((c, i) => {
      const t = tint && i >= 1 ? mix(c, tint, 0.22 * day * (i / 3)) : c;
      return mix(t, mix('#0d1016', '#6d7480', day), overcast * 0.35);
    }),
    haze: pal.haze.map((c) => mix(c, grey, overcast * 0.6)),
    stars: pal.stars,
    caps: seasonName === 'winter' ? mix('#3a4150', '#f2f5f8', day) : null,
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
    if (i === 0 && pal.caps) {
      // Snow on the peaks only: down from each point above a snow line high on the ridge.
      const top = Math.min(...L.pts.map(([, y]) => y));
      const line = top + (L.base * h - top) * 0.72;
      g.fillStyle = pal.caps;
      g.beginPath();
      L.pts.forEach(([x, y], k) => (k ? g.lineTo(x, y) : g.moveTo(x, y)));
      for (let k = L.pts.length - 1; k >= 0; k--) {
        const [x, y] = L.pts[k];
        g.lineTo(x, y + Math.max(0, line - y) * 0.45);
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

function drawRays(g, st, h, now) {
  for (const ray of st.rays) {
    const sway = Math.sin(now * 0.00022 + ray.p) * 50;
    const grad = g.createLinearGradient(0, 0, 0, h * 0.8);
    grad.addColorStop(0, 'rgba(127, 211, 224, 0.10)');
    grad.addColorStop(1, 'rgba(127, 211, 224, 0)');
    g.fillStyle = grad;
    g.beginPath();
    g.moveTo(ray.x + sway, 0);
    g.lineTo(ray.x + sway + ray.wd, 0);
    g.lineTo(ray.x + sway * 3 + ray.wd * 3, h * 0.8);
    g.lineTo(ray.x + sway * 3 - ray.wd, h * 0.8);
    g.fill();
  }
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
      amp: 6 + r() * 16,
      f: 1.2 + r() * 2,
      p: r() * TAU,
      g: 0.88 + r() * 0.22,
    };
  },
  path(p, life) {
    const ph = life * TAU * p.f + p.p;
    return { x: p.x0 + Math.sin(ph) * p.amp, y: p.y0 - p.rise * life ** 1.25, scale: p.g + 0.15 * life }; // no tilt: rotated text costs ~15 fps
  },
  build(w, h) {
    const r = rng(23);
    const [bg, g] = layer(w, h);
    const sea = g.createLinearGradient(0, 0, 0, h);
    sea.addColorStop(0, '#0f5d76');
    sea.addColorStop(0.12, '#0a3f5a');
    sea.addColorStop(0.45, '#052238');
    sea.addColorStop(1, '#01070f');
    g.fillStyle = sea;
    g.fillRect(0, 0, w, h);
    // Surface shimmer.
    g.drawImage(glow('#8fe3f0', 200), w * 0.2, -260, w * 0.6, 360);

    const floor = ridge(r, w, h * 0.93, h * 0.08, 0.6);
    g.fillStyle = '#02060c';
    g.beginPath();
    g.moveTo(0, h);
    for (const [x, y] of floor) g.lineTo(x, y);
    g.lineTo(w, h);
    g.fill();

    const snow = Array.from({ length: 150 }, () => ({ x: r() * w, y: r() * h, s: 0.6 + r() * 1.4, v: 0.004 + r() * 0.012, p: r() * TAU }));
    const rays = Array.from({ length: 6 }, (_, i) => ({ x: w * (0.1 + i * 0.15 + r() * 0.08), wd: 30 + r() * 70, p: r() * TAU }));
    const kelp = Array.from({ length: 10 }, () => ({ x: r() * w, hgt: h * (0.15 + r() * 0.25), p: r() * TAU, wd: 3 + r() * 4 }));
    return { bg, snow, rays, kelp, wxs: buildWeather(r, w, h) };
  },
  frame(ctx, st, w, h, now) {
    const day = st.tod?.day ?? 1;
    const wx = st.tod?.wx ?? CLEAR_WX;
    ctx.drawImage(st.bg, 0, 0, w, h);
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
    // The rays sway slowly: redraw them at half resolution ~15 times a second, blit every frame.
    if (!st.rayLayer) {
      st.rayLayer = document.createElement('canvas');
      st.rayLayer.width = Math.max(1, Math.ceil(w / 2));
      st.rayLayer.height = Math.max(1, Math.ceil((h * 0.8) / 2));
      st.rayAt = -Infinity;
    }
    if (now - st.rayAt > 66) {
      st.rayAt = now;
      const g = st.rayLayer.getContext('2d');
      g.setTransform(0.5, 0, 0, 0.5, 0, 0);
      g.clearRect(0, 0, w, h);
      drawRays(g, st, h, now);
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
    ctx.strokeStyle = '#05241f';
    ctx.lineCap = 'round';
    for (const k of st.kelp) {
      const sway = Math.sin(now * 0.0007 + k.p) * 26;
      ctx.lineWidth = k.wd;
      ctx.beginPath();
      ctx.moveTo(k.x, h);
      ctx.quadraticCurveTo(k.x - sway * 0.6, h - k.hgt * 0.5, k.x + sway, h - k.hgt);
      ctx.stroke();
    }
    // Rain: rings spreading on the underside of the surface; murkier water.
    const nr = Math.round(wx.rain * st.wxs.ripples.length);
    if (nr) {
      ctx.strokeStyle = mix('#5d8796', '#b9e3ee', day);
      ctx.lineWidth = 1;
      for (let i = 0; i < nr; i++) {
        const rp = st.wxs.ripples[i];
        const t = (now / 1400 + rp.p) % 1;
        const slot = Math.floor(now / 1400 + rp.p);
        const x = ((rp.x + slot * 0.618) % 1) * w;
        const y = 8 + rp.y * 46 * (1 + wx.wind);
        ctx.globalAlpha = (1 - t) * 0.5;
        ctx.beginPath();
        ctx.ellipse(x, y, 4 + t * 30, 1 + t * 5, 0, 0, TAU);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    // Fog above and rain stir the water: shorter visibility.
    const murk = Math.max(wx.fog * 0.5, wx.rain * 0.18);
    if (murk > 0.02) {
      ctx.fillStyle = rgba(mix('#06121a', '#2f5864', day), murk);
      ctx.fillRect(0, 0, w, h);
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
