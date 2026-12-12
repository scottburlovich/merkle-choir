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
    st.comets = st.comets.filter((c) => now - c.born < COMET_MS);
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
        ctx.moveTo(x, y);
        ctx.lineTo(tx, ty);
        ctx.stroke();
      }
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
    return { stars, ridges, front, fg, mist, twinkles, paintedAt: -Infinity, key: null };
  },
  frame(ctx, st, w, h, now) {
    const tod = st.tod ?? DUSK;
    const pal = palette(tod.e);
    // Sky: a live gradient (one fill a frame).
    const sky = ctx.createLinearGradient(0, 0, 0, h * 0.9);
    pal.sky.forEach((c, i) => sky.addColorStop([0, 0.35, 0.58, 0.7, 0.78, 1][i], c));
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);
    if (pal.stars > 0.01) {
      ctx.globalAlpha = pal.stars;
      ctx.drawImage(st.stars, 0, 0, w, h);
      for (const t of st.twinkles) sprite(ctx, '#ffffff', 3, t.x, t.y, pal.stars * (0.2 + 0.6 * (0.5 + 0.5 * Math.sin(now * t.v + t.p)) ** 2));
    }
    // Sun by day, moon by night, each on an arc from the left horizon over the top to the right, by how far
    // through the day (or night) it is; they rise and set behind the ridges.
    const horizon = h * 0.62;
    const isDay = tod.e >= 0;
    const sunU = isDay ? tod.u : tod.u < 0.5 ? 1 + tod.u * 0.1 : -(1 - tod.u) * 0.1; // just below either horizon
    const moonU = isDay ? (tod.u < 0.5 ? 1 + tod.u * 0.1 : -(1 - tod.u) * 0.1) : tod.u;
    if (tod.e > -0.12) {
      const { x, y } = skyArc(sunU, w, horizon, h * 0.5);
      const low = 1 - Math.min(1, Math.max(0, tod.e) / 0.25);
      sprite(ctx, mix('#fff1c4', '#ffb070', low), 120, x, y, 0.5);
      ctx.globalAlpha = 1;
      ctx.fillStyle = mix('#fffbe8', '#ffd08a', low);
      ctx.beginPath();
      ctx.arc(x, y, 22, 0, TAU);
      ctx.fill();
    }
    if (tod.e < 0.12) {
      const { x, y } = skyArc(moonU, w, horizon, h * 0.5);
      const a = 1 - (tod.day ?? 0);
      sprite(ctx, '#cdbfe8', 150, x, y, 0.6 * a);
      ctx.globalAlpha = a;
      ctx.fillStyle = '#efe7d3';
      ctx.beginPath();
      ctx.arc(x, y, 24, 0, TAU);
      ctx.fill();
      ctx.fillStyle = 'rgba(120, 110, 100, 0.18)';
      for (const [dx, dy, rr] of [[-7, -5, 7], [6, 4, 5], [-2, 9, 4], [9, -8, 3]]) {
        ctx.beginPath();
        ctx.arc(x + dx, y + dy, rr, 0, TAU);
        ctx.fill();
      }
    }
    // Ridges and haze: repainted only when the light has changed, at most 10 times a second.
    const key = pal.ridge.join() + pal.haze.join();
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
      ctx.globalAlpha = 0.07;
      ctx.drawImage(m, x, s.y - 30, w * 0.7, 60);
    }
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
    if (day > 0) {
      const sway = Math.sin(now * 0.002 + s.born) * 0.3;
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
    return { bg, snow, rays, kelp };
  },
  frame(ctx, st, w, h, now) {
    const day = st.tod?.day ?? 1;
    ctx.drawImage(st.bg, 0, 0, w, h);
    // Night: the water darkens and the moon leaves a faint shimmer at the surface.
    if (day < 1) {
      ctx.fillStyle = `rgba(1, 5, 14, ${0.78 * (1 - day)})`;
      ctx.fillRect(0, 0, w, h);
      sprite(ctx, '#9fb8ff', 160, w * 0.62, -40, 0.18 * (1 - day));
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
    if (day > 0.02) {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = day;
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
