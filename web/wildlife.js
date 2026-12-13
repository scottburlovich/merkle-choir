// Wildlife for the landscape's eggs: small animals that wander through the camp, each out when it would be
// (chipmunks and squirrels by day, raccoons, skunks and foxes by night, rabbits at any hour), and larger game
// crossing the meadow below it, by day. Every animal is one shared four-legged body drawn in canvas: a species
// is its proportions, colours, head, ears, tail and markings. Paths and timing are plain functions for node --test.

import { mix } from './daytime.js';

const TAU = Math.PI * 2;

export const CAMP_KINDS = ['chipmunk', 'squirrel', 'rabbit', 'raccoon', 'skunk', 'fox'];
export const MEADOW_KINDS = ['deer', 'elk', 'moose', 'blackbear'];
export const WILD = new Set([...CAMP_KINDS, ...MEADOW_KINDS]);
// Out by day only (twilight counts), and out by night only; rabbits keep both.
export const DAY_ONLY = new Set(['chipmunk', 'squirrel', 'deer', 'elk', 'moose', 'blackbear']);
export const NIGHT_ONLY = new Set(['raccoon', 'skunk', 'fox']);

// Where an animal is `t` seconds into its walk: it covers `len` px at `v` px/s, standing still at each stop
// ([distance, seconds]) on the way. moving is false while it stands; `into` and `left` time the stop.
export function strollAt(p, t) {
  let clock = 0;
  let d0 = 0;
  for (let i = 0; i < p.stops.length; i++) {
    const [at, dur] = p.stops[i];
    const reach = clock + (at - d0) / p.v;
    if (t < reach) return { d: d0 + (t - clock) * p.v, moving: true, stop: -1, into: 0, left: 0, done: false };
    if (t < reach + dur) return { d: at, moving: false, stop: i, into: t - reach, left: reach + dur - t, done: false };
    clock = reach + dur;
    d0 = at;
  }
  const d = d0 + Math.max(0, t - clock) * p.v;
  return { d: Math.min(d, p.len), moving: d < p.len, stop: -1, into: 0, left: 0, done: d >= p.len };
}

// Species, in units of body length (rump to chest = 1), facing right with the feet on y = 0.
// legH: ground to the body's midline. depth: body depth. hump: withers above the back. rump: hips above it.
// neck: length, width, angle above level when up and when grazing. head: length, depth, how pointed the snout
// is, and its tilt (nose down). gait: walk (one leg at a time) or bound (pairs together, the body arcing).
// stride: ground covered per cycle. tail: a bushy curve (pts from the rump, radius from base to widest) or a puff.
const SPECIES = {
  chipmunk: {
    thigh: 0.24, arm: 0.14, legH: 0.3, depth: 0.42, rump: 0.04, legW: 0.07, gait: 'bound', stride: 0.9, bounce: 0.12, vL: 5, size: 9, camp: 'look',
    neck: { len: 0.1, w: 0.3, up: 0.5, graze: -0.3 }, head: { len: 0.38, depth: 0.32, snout: 0.6, rot: 0.15 },
    ears: { len: 0.11, w: 0.09, tilt: 0.3, round: true },
    col: { top: '#7a4a26', belly: '#e6c79a', legs: '#6a4024', head: '#8a5a32' },
    tail: { pts: [[0, 0], [-0.3, -0.15], [-0.38, -0.55], [-0.25, -0.85]], r: [0.04, 0.1], col: '#6d4426', tip: '#3d2817', tipAt: 0.75 },
    marks: ['stripes', 'cheek'],
  },
  squirrel: {
    thigh: 0.26, arm: 0.14, legH: 0.34, depth: 0.4, rump: 0.06, legW: 0.07, gait: 'bound', stride: 1.0, bounce: 0.18, vL: 5, size: 12, camp: 'look',
    neck: { len: 0.1, w: 0.3, up: 0.55, graze: -0.3 }, head: { len: 0.36, depth: 0.32, snout: 0.5, rot: 0.1 },
    ears: { len: 0.14, w: 0.08, tilt: 0.15 },
    col: { top: '#77736c', belly: '#ddd6c8', legs: '#6b665f', head: '#7e7a73' },
    tail: { pts: [[0, 0], [-0.45, -0.05], [-0.3, -0.95], [0.15, -1.0]], r: [0.07, 0.25], col: '#7d786f', tip: '#a8a296', tipAt: 0.85, fringe: '#b9b3a8' },
    marks: [],
  },
  rabbit: {
    thigh: 0.5, arm: 0.14, legH: 0.28, depth: 0.55, rump: 0.12, legW: 0.08, gait: 'bound', stride: 1.3, bounce: 0.3, vL: 4, size: 13, camp: 'sniff',
    neck: { len: 0.08, w: 0.36, up: 0.6, graze: -0.4 }, head: { len: 0.42, depth: 0.38, snout: 0.35, rot: 0.2 },
    ears: { len: 0.55, w: 0.13, tilt: 0.3 },
    col: { top: '#86735c', belly: '#d9cdb8', legs: '#7b6a55', head: '#8d7a62' },
    puff: { r: 0.12, col: '#f2efe8' },
    marks: ['eyering'],
  },
  raccoon: {
    thigh: 0.26, arm: 0.2, legH: 0.36, depth: 0.5, rump: 0.12, legW: 0.1, gait: 'walk', stride: 0.7, vL: 1.5, size: 22, camp: 'sniff', eyeshine: '#ffd27a',
    neck: { len: 0.15, w: 0.36, up: 0.25, graze: -0.6 }, head: { len: 0.4, depth: 0.36, snout: 0.75, rot: 0.15 },
    ears: { len: 0.12, w: 0.11, tilt: 0.2, round: true, rim: '#d8d2c8' },
    col: { top: '#6e6862', belly: '#a8a29a', legs: '#2f2b28', head: '#8f8a83' },
    tail: { pts: [[0, 0], [-0.3, 0.02], [-0.55, 0.12], [-0.78, 0.3]], r: [0.07, 0.13], col: '#857e76', ring: '#2b2826' },
    marks: ['mask'],
  },
  skunk: {
    thigh: 0.26, arm: 0.2, legH: 0.26, depth: 0.5, rump: 0.14, legW: 0.1, gait: 'walk', stride: 0.6, vL: 1.2, size: 19, camp: 'sniff', eyeshine: '#ffcf8a',
    neck: { len: 0.1, w: 0.36, up: 0.2, graze: -0.6 }, head: { len: 0.38, depth: 0.34, snout: 0.7, rot: 0.2 },
    ears: { len: 0.07, w: 0.08, tilt: 0.2, round: true },
    col: { top: '#1b1a1a', belly: '#121111', legs: '#0f0e0e', head: '#1d1c1c' },
    tail: { pts: [[0, 0], [-0.25, -0.5], [0.0, -0.98], [0.35, -1.02]], r: [0.1, 0.24], col: '#1d1c1c', tip: '#e8e6e0', tipAt: 0.9, fringe: '#d9d6cf' },
    marks: ['stripe'],
  },
  fox: {
    thigh: 0.22, arm: 0.16, legH: 0.5, depth: 0.42, rump: 0.02, legW: 0.07, gait: 'walk', stride: 1.0, vL: 2.2, size: 25, camp: 'look', eyeshine: '#d9ff9a',
    neck: { len: 0.22, w: 0.26, up: 0.55, graze: -0.6 }, head: { len: 0.42, depth: 0.3, snout: 0.9, rot: 0.15 },
    ears: { len: 0.2, w: 0.14, tilt: 0.1, dark: '#2a1d17' },
    col: { top: '#b85a26', belly: '#e9dccb', legs: '#2a1d17', head: '#c0642c' },
    tail: { pts: [[0, 0], [-0.35, 0.08], [-0.7, 0.22], [-1.0, 0.28]], r: [0.07, 0.17], col: '#b55a28', tip: '#f2ece2', tipAt: 0.86 },
    marks: ['bib'],
  },
  deer: {
    thigh: 0.24, arm: 0.17, legH: 0.95, depth: 0.5, hump: 0.04, legW: 0.07, gait: 'walk', stride: 0.95, vL: 1.6, size: 0.026,
    neck: { len: 0.5, w: 0.2, up: 1.0, graze: -1.15 }, head: { len: 0.36, depth: 0.2, snout: 0.6, rot: 0.55 },
    ears: { len: 0.22, w: 0.12, tilt: 0.95 },
    col: { top: '#8a6644', belly: '#d8c8b0', legs: '#7b5a3c', head: '#866244' },
    puff: { r: 0.08, col: '#f4f0e8' },
    marks: ['throat'],
  },
  elk: {
    thigh: 0.27, arm: 0.2, legH: 0.9, depth: 0.56, hump: 0.07, legW: 0.08, gait: 'walk', stride: 0.95, vL: 1.5, size: 0.032,
    neck: { len: 0.48, w: 0.28, up: 0.85, graze: -1.1 }, head: { len: 0.42, depth: 0.22, snout: 0.5, rot: 0.6 },
    ears: { len: 0.16, w: 0.1, tilt: 0.9 },
    col: { top: '#b5966c', belly: '#8f7050', legs: '#4a3424', head: '#5e4330', neck: '#5a3d28' },
    puff: { r: 0.07, col: '#e8d9b8' },
    marks: ['rumppatch'],
  },
  moose: {
    thigh: 0.28, arm: 0.22, legH: 1.05, depth: 0.62, hump: 0.15, legW: 0.09, gait: 'walk', stride: 0.95, vL: 1.2, size: 0.036,
    neck: { len: 0.32, w: 0.34, up: 0.4, graze: -1.25 }, head: { len: 0.56, depth: 0.26, snout: 0.15, rot: 0.75 },
    ears: { len: 0.18, w: 0.1, tilt: 1.05 },
    col: { top: '#3b2c22', belly: '#2b2018', legs: '#8a7a68', head: '#3f3026' },
    marks: ['bell'],
  },
  blackbear: {
    thigh: 0.36, arm: 0.3, legH: 0.42, depth: 0.62, hump: 0.1, rump: 0.05, legW: 0.16, gait: 'walk', stride: 0.6, vL: 1.4, size: 0.026,
    neck: { len: 0.14, w: 0.44, up: 0.15, graze: -0.7 }, head: { len: 0.4, depth: 0.34, snout: 0.5, rot: 0.2 },
    ears: { len: 0.1, w: 0.1, tilt: 0.2, round: true },
    col: { top: '#1d1a18', belly: '#171412', legs: '#141210', head: '#221e1b' },
    marks: ['muzzle'],
  },
};
export { SPECIES };

// The plan for one appearance: its side, speed, stops, and the animals in it (a herd follows its leader at
// fixed gaps). Sizes: camp animals by the camp's scale, meadow game by the height (it is far off).
export function planWild(kind, r, w, h, rare = false) {
  const sp = SPECIES[kind];
  const meadow = MEADOW_KINDS.includes(kind);
  const cs = (1.9 * Math.min(w, h)) / 900; // the camp's scale, as in the landscape
  const L = meadow ? sp.size * h : sp.size * cs;
  const dir = r() < 0.5 ? 1 : -1;
  let herd = [{ off: 0, scale: 1, dy: 0, ph: r() * TAU, lead: true }];
  if (kind === 'deer') {
    const n = rare ? 3 : 1 + Math.floor(r() * 2);
    for (let i = 1; i < n; i++) herd.push({ off: 1.6 * i + r() * 0.5, scale: rare && i === n - 1 ? 0.6 : 0.9 + r() * 0.12, dy: (r() - 0.5) * 0.25, ph: r() * TAU, fawn: rare && i === n - 1 });
  } else if (kind === 'elk') {
    const n = rare ? 4 : 2 + Math.floor(r() * 2);
    for (let i = 1; i < n; i++) herd.push({ off: 1.5 * i + r() * 0.5, scale: 0.85 + r() * 0.1, dy: (r() - 0.5) * 0.3, ph: r() * TAU });
  } else if (kind === 'blackbear' && rare) {
    herd.push({ off: 1.4, scale: 0.5, dy: 0.1, ph: r() * TAU, cub: true });
  } else if (!meadow && rare) {
    herd.push({ off: 2.2, scale: 0.9, dy: 0.15, ph: r() * TAU }); // a pair
  }
  if (kind === 'elk') herd[0].antlers = 'elk';
  if (kind === 'moose') herd[0].antlers = 'moose';
  // Far-off animals in front: drawn last (lower on the slope).
  herd = herd.sort((a, b) => a.dy - b.dy);
  const spread = Math.max(...herd.map((m) => m.off));
  const pad = L * (2.2 + spread);
  const len = w + 2 * pad;
  const at = (fx) => (dir > 0 ? fx * w + pad : w * (1 - fx) + pad); // a place on screen as distance walked
  // Stops where the animal can be seen: in the camp, or on the meadow beyond either end of the camp's terrace.
  const spots = meadow ? [0.03 + r() * 0.1, 0.89 + r() * 0.07] : [0.3 + r() * 0.2, 0.62 + r() * 0.22];
  const hold = meadow ? () => 5 + r() * 4 : () => (sp.vL > 3 ? 1.5 + r() * 2 : 3 + r() * 2.5);
  const stops = spots.map((fx) => [at(fx), hold()]).sort((a, b) => a[0] - b[0]);
  // Each animal its own: it sets off and halts a moment after the one ahead (lag), stands a little longer or
  // shorter, and grazes and lifts its head on its own rhythm (rate, ph). Small enough not to close the gaps.
  // The second stop gives back what the first took, so the drift never builds: at most v × 0.7 s, under a gap.
  for (const m of herd) {
    const j = m.lead ? 0 : (r() - 0.5) * 0.6;
    m.lag = m.lead ? 0 : r() * 0.4;
    m.stops = stops.map(([d, dur], i) => [d, dur + (i ? -j : j)]);
    m.rate = 0.5 + r() * 0.6;
  }
  return { where: meadow ? 'meadow' : 'camp', L, pad, herd, p: { dir, len: len + spread * L, v: sp.vL * L, stops } };
}

// The meadow's crest at x, from the ridge points (evenly spaced across the width).
function lineY(pts, w, x) {
  const f = Math.max(0, Math.min(pts.length - 1.001, (x / w) * (pts.length - 1)));
  const k = Math.floor(f);
  return pts[k][1] + (pts[k + 1][1] - pts[k][1]) * (f - k);
}

const ease = (v) => v * v * (3 - 2 * v);

// One frame of a wildlife egg. st: the landscape's state (its camp and meadow); false until it walks off.
export function drawWild(ctx, e, t, now, w, h, tod, st, glowSprite) {
  const camp = st?.camp;
  const meadowPts = st?.ridges?.[3]?.pts;
  if (!camp || !meadowPts) return true; // not the landscape: nothing to walk on
  const sp = SPECIES[e.kind];
  const meadow = e.where === 'meadow';
  const dir = e.p.dir;
  const pathY = meadow
    ? (x) => lineY(meadowPts, w, x) + h * 0.014
    : (x) => Math.min(h + e.L, Math.max(camp.y + 22 * camp.s, camp.edge(x) + 10 * camp.s));
  const xAt = (d) => (dir > 0 ? -e.pad + d : w + e.pad - d);
  const day = tod?.day ?? 1;
  const night = 1 - day;
  const look = {
    night, // the light falls on game crossing at dusk too
    warm: meadow ? 0 : night * (tod?.fire ?? night) * 0.18, // firelight on the side towards it
    haze: meadow ? mix('#5f6b78', '#a9b6c2', day) : null, // far off: a little of the air's colour
    hazeK: 0.2,
    glowSprite,
  };
  const kind = meadow ? 'graze' : sp.camp;
  ctx.save();
  if (meadow) {
    // The meadow lies beyond the camp's knoll: hide what is behind it.
    ctx.beginPath();
    ctx.moveTo(0, -10);
    ctx.lineTo(w, -10);
    for (let x = w; x >= 0; x -= 12) ctx.lineTo(x, camp.edge(x));
    ctx.closePath();
    ctx.clip();
  }
  const hits = [];
  let done = true;
  for (const m of e.herd) {
    // Its own walk: the herd's path and stops, with its own lag and stop lengths.
    const s = strollAt(m.stops ? { ...e.p, stops: m.stops } : e.p, t - (m.lag ?? 0));
    done &&= s.done;
    // Head: down while it stands (grazing, sniffing), up while it walks; eased in and out of each stop. A
    // grazing animal lifts its head now and then to look round, on its own rhythm.
    const settle = s.moving ? 0 : ease(Math.min(1, s.into / 0.7, s.left / 0.7));
    const glance = kind === 'graze' ? ease(Math.max(0, Math.min(1, (Math.sin(t * (m.rate ?? 0.8) + m.ph) - 0.55) * 4))) : 0;
    const down = kind === 'look' ? 0 : settle * (1 - glance);
    const lookUp = kind === 'look' ? (s.moving ? 0 : ease(Math.min(1, s.into / 0.4, s.left / 0.4))) : 0;
    const L = e.L * m.scale;
    const d = s.d - m.off * e.L;
    const x = xAt(d);
    if (x < -L * 3 || x > w + L * 3) continue;
    const y = pathY(x) + m.dy * e.L;
    const slope = Math.atan2(pathY(x + 4) - pathY(x - 4), 8);
    const pose = {
      ph: (d / (sp.stride * L)) * TAU + m.ph,
      moving: s.moving,
      head: down * (kind === 'sniff' ? 0.45 : 1) * (m.cub || m.fawn ? 0.6 : 1), // sniffing: a dip, ears still up
      up: lookUp,
      t: now / 1000 + m.ph,
      antlers: m.antlers,
      fawn: m.fawn,
    };
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.max(-0.4, Math.min(0.4, slope)));
    // Its shadow on the ground.
    ctx.globalAlpha = meadow ? 0.18 : 0.28 * (0.5 + 0.5 * day);
    ctx.fillStyle = '#0b0d0a';
    ctx.beginPath();
    ctx.ellipse(0, 0, L * 0.62, L * 0.07, 0, 0, TAU);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.scale(dir * L, L);
    drawAnimal(ctx, sp, pose, look);
    ctx.restore();
    const top = sp.legH + sp.depth * 0.6 + sp.neck.len + sp.head.depth;
    hits.push({ x0: x - L * 0.8, x1: x + L * 0.8, y0: y - L * top, y1: y + 2 });
  }
  ctx.restore();
  e.hit = hits;
  return done;
}

// ---------------------------------------------------------------- the shared body

// Colours in the current light: darker at night (with a little firelight), hazier far off.
function shade(c, look) {
  let o = c;
  if (look.haze) o = mix(o, look.haze, look.hazeK);
  if (look.night) o = mix(o, '#0c0b0a', look.night * 0.55);
  if (look.warm) o = mix(o, '#ff9a4a', look.warm);
  return o;
}

// A two-bone leg from top to foot, bending at the knee (front: the joint forward) or hock (hind: back). It is
// shaped, not a stick: muscled at the top in the body's colour (the thigh or shoulder), tapering to a slim
// lower leg, with a hoof or paw.
function leg(ctx, tx, ty, fx, fy, l1, l2, bend, w, top, low, foot) {
  let dx = fx - tx;
  let dy = fy - ty;
  let dist = Math.hypot(dx, dy);
  const max = (l1 + l2) * 0.999;
  if (dist > max) {
    dx *= max / dist;
    dy *= max / dist;
    dist = max;
  }
  const a = Math.atan2(dy, dx);
  const c = Math.max(-1, Math.min(1, (l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist || 1)));
  const k = a + bend * Math.acos(c);
  const kx = tx + Math.cos(k) * l1;
  const ky = ty + Math.sin(k) * l1;
  const ex = tx + dx;
  const ey = ty + dy;
  // A tapered limb segment from (x0, y0) to (x1, y1), w0 wide at one end and w1 at the other, round-ended.
  const seg = (x0, y0, x1, y1, w0, w1, col) => {
    const ang = Math.atan2(y1 - y0, x1 - x0);
    const nx = -Math.sin(ang);
    const ny = Math.cos(ang);
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(x0 + nx * w0 * 0.5, y0 + ny * w0 * 0.5);
    ctx.quadraticCurveTo((x0 + x1) / 2 + nx * (w0 + w1) * 0.3, (y0 + y1) / 2 + ny * (w0 + w1) * 0.3, x1 + nx * w1 * 0.5, y1 + ny * w1 * 0.5);
    ctx.lineTo(x1 - nx * w1 * 0.5, y1 - ny * w1 * 0.5);
    ctx.quadraticCurveTo((x0 + x1) / 2 - nx * (w0 + w1) * 0.3, (y0 + y1) / 2 - ny * (w0 + w1) * 0.3, x0 - nx * w0 * 0.5, y0 - ny * w0 * 0.5);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x1, y1, w1 * 0.5, 0, TAU);
    ctx.fill();
  };
  seg(tx, ty, kx, ky, w[0], w[1], top);
  seg(kx, ky, ex, ey, w[1], w[2], low);
  ctx.fillStyle = foot;
  ctx.beginPath();
  ctx.ellipse(ex + w[2] * 0.15, ey - w[2] * 0.25, w[2] * 0.75, w[2] * 0.42, 0, 0, TAU);
  ctx.fill();
}

// A bushy tail: circles along a curve, swelling from the base to its widest and rounding off at the tip.
function tail(ctx, sp, ax, ay, sway, look) {
  const T = sp.tail;
  const P = T.pts.map(([x, y], i) => [ax + x + (i ? sway * i * 0.06 : 0), ay + y + (i ? Math.abs(sway) * i * 0.02 : 0)]);
  const at = (u) => {
    const v = 1 - u;
    return [0, 1].map((j) => v * v * v * P[0][j] + 3 * v * v * u * P[1][j] + 3 * v * u * u * P[2][j] + u * u * u * P[3][j]);
  };
  const n = 22;
  const radius = (u) => T.r[0] + (T.r[1] - T.r[0]) * Math.sin(Math.min(1, u * 1.25) * Math.PI * 0.5) * (u > 0.85 ? 1 - (u - 0.85) * 3 : 1);
  if (T.fringe) {
    // A frosted rim: guard hairs paler than the tail.
    ctx.fillStyle = shade(T.fringe, look);
    for (let i = 2; i <= n; i++) {
      const [x, y] = at(i / n);
      ctx.beginPath();
      ctx.arc(x, y, radius(i / n) * 1.12, 0, TAU);
      ctx.fill();
    }
  }
  for (let i = 0; i <= n; i++) {
    const u = i / n;
    const [x, y] = at(u);
    ctx.fillStyle = shade(T.ring && Math.floor(u * 9) % 2 ? T.ring : T.tip && u >= T.tipAt ? T.tip : T.col, look);
    ctx.beginPath();
    ctx.arc(x, y, radius(u), 0, TAU);
    ctx.fill();
  }
}

// Ears, antlers and markings on the head, in head coordinates (+x to the nose, y down).
function head(ctx, sp, look, pose, far) {
  const H = sp.head;
  const L = H.len;
  const D = H.depth;
  const E = sp.ears;
  const ear = (dx, back, col) => {
    ctx.save();
    ctx.translate(L * 0.18 + dx, -D * 0.42);
    ctx.rotate(-Math.PI / 2 + E.tilt * (Math.PI / 2) + back + Math.sin(pose.t * 1.7) * 0.05);
    ctx.fillStyle = col;
    ctx.beginPath();
    if (E.round) ctx.ellipse(E.len * 0.5, 0, E.len * 0.6, E.w * 0.6, 0, 0, TAU);
    else {
      ctx.moveTo(0, -E.w * 0.5);
      ctx.quadraticCurveTo(E.len * 0.7, -E.w * 0.55, E.len, 0);
      ctx.quadraticCurveTo(E.len * 0.7, E.w * 0.55, 0, E.w * 0.5);
    }
    ctx.fill();
    ctx.restore();
  };
  const hc = shade(sp.col.head, look);
  ear(-L * 0.08, 0.15, shade(E.dark ?? mix(sp.col.head, '#000000', 0.35), look)); // the far ear, behind
  // Antlers, behind the near ear: an elk's sweeping beams with tines, a moose's broad palms.
  // Antlers stay level-ish as the head tips down (they belong to the skull, but a tipped head would point them
  // skyward): turned back by most of the head's tilt, about their base on the crown.
  if (pose.antlers) {
    ctx.save();
    ctx.translate(L * 0.12, -D * 0.45);
    ctx.rotate(-(pose.rot ?? 0) * 0.8);
    ctx.translate(-L * 0.12, D * 0.45);
  }
  if (pose.antlers === 'elk') {
    ctx.strokeStyle = shade('#d9c9a8', look);
    ctx.lineCap = 'round';
    ctx.lineWidth = 0.035;
    ctx.beginPath();
    ctx.moveTo(L * 0.15, -D * 0.5);
    ctx.bezierCurveTo(L * 0.0, -D * 2.4, -L * 0.7, -D * 3.2, -L * 1.2, -D * 3.4);
    for (const [u, len] of [[0.12, 0.35], [0.3, 0.3], [0.5, 0.32], [0.7, 0.26]]) {
      const bx = L * 0.15 + (-L * 1.35) * u;
      const by = -D * 0.5 - D * 2.9 * Math.sin(u * Math.PI * 0.6);
      ctx.moveTo(bx, by);
      ctx.lineTo(bx + len * 0.5, by - len * 0.75);
    }
    ctx.stroke();
  } else if (pose.antlers === 'moose') {
    // Broad palms reaching out and back from the crown, tines along their upper edge.
    ctx.fillStyle = shade('#cdbb98', look);
    ctx.beginPath();
    ctx.moveTo(L * 0.12, -D * 0.45);
    ctx.quadraticCurveTo(L * 0.05, -D * 1.0, -L * 0.15, -D * 1.15);
    const tines = 6;
    for (let k = 0; k <= tines; k++) {
      const u = k / tines;
      const bx = -L * 0.15 - u * L * 0.85;
      const by = -D * (1.2 + 0.6 * Math.sin(u * Math.PI * 0.8));
      ctx.lineTo(bx + L * 0.04, by - D * (k % 2 ? 0.15 : 0.55));
      ctx.lineTo(bx - L * 0.06, by);
    }
    ctx.quadraticCurveTo(-L * 0.95, -D * 0.95, -L * 0.6, -D * 0.95);
    ctx.quadraticCurveTo(-L * 0.2, -D * 0.95, L * 0.02, -D * 0.35);
    ctx.fill();
  }
  if (pose.antlers) ctx.restore();
  // The head: a rounded crown tapering to the muzzle.
  const sn = H.snout;
  ctx.fillStyle = hc;
  ctx.beginPath();
  ctx.moveTo(-L * 0.15, -D * 0.05);
  ctx.bezierCurveTo(-L * 0.12, -D * 0.62, L * 0.32, -D * 0.62, L * 0.55, -D * 0.42);
  ctx.bezierCurveTo(L * 0.78, -D * (0.32 - 0.12 * sn), L * 0.98, -D * (0.2 - 0.1 * sn), L, D * (0.05 + 0.1 * (1 - sn)));
  ctx.bezierCurveTo(L * 1.0, D * (0.3 + 0.15 * (1 - sn)), L * 0.62, D * 0.46, L * 0.32, D * 0.46);
  ctx.bezierCurveTo(L * 0.05, D * 0.48, -L * 0.2, D * 0.32, -L * 0.15, -D * 0.05);
  ctx.fill();
  const marks = sp.marks;
  if (marks.includes('mask')) {
    // A raccoon's black mask across the eyes, white above and on the muzzle.
    ctx.fillStyle = shade('#e4ded4', look);
    ctx.beginPath();
    ctx.ellipse(L * 0.55, -D * 0.28, L * 0.2, D * 0.1, -0.15, 0, TAU);
    ctx.ellipse(L * 0.82, D * 0.12, L * 0.18, D * 0.16, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = shade('#1a1817', look);
    ctx.beginPath();
    ctx.ellipse(L * 0.48, -D * 0.08, L * 0.24, D * 0.13, 0.25, 0, TAU);
    ctx.fill();
  }
  if (marks.includes('stripe')) {
    ctx.fillStyle = shade('#ebe8e2', look);
    ctx.beginPath();
    ctx.ellipse(L * 0.45, -D * 0.38, L * 0.32, D * 0.07, -0.25, 0, TAU);
    ctx.fill();
  }
  if (marks.includes('bib') || marks.includes('throat')) {
    ctx.fillStyle = shade(marks.includes('bib') ? '#efe6d8' : '#ece4d4', look);
    ctx.beginPath();
    ctx.ellipse(L * 0.55, D * 0.32, L * 0.3, D * 0.13, 0.1, 0, TAU);
    ctx.fill();
  }
  if (marks.includes('cheek')) {
    ctx.fillStyle = shade('#efe0c4', look);
    ctx.beginPath();
    ctx.ellipse(L * 0.5, D * 0.12, L * 0.2, D * 0.1, 0.1, 0, TAU);
    ctx.fill();
  }
  if (marks.includes('muzzle')) {
    ctx.fillStyle = shade('#8a6a4c', look);
    ctx.beginPath();
    ctx.ellipse(L * 0.82, D * 0.08, L * 0.2, D * 0.2, 0, 0, TAU);
    ctx.fill();
  }
  if (marks.includes('bell')) {
    // A moose's bell, hanging under the throat.
    ctx.fillStyle = hc;
    ctx.beginPath();
    ctx.moveTo(L * 0.05, D * 0.4);
    ctx.quadraticCurveTo(L * 0.1, D * 1.3, L * 0.18, D * 1.4);
    ctx.quadraticCurveTo(L * 0.26, D * 0.9, L * 0.3, D * 0.42);
    ctx.fill();
  }
  ear(0, 0, shade(E.dark ?? sp.col.head, look)); // the near ear
  if (E.rim) {
    ctx.strokeStyle = shade(E.rim, look);
    ctx.lineWidth = 0.02;
    ctx.beginPath();
    ctx.ellipse(L * 0.18 + E.len * 0.3, -D * 0.42 - E.len * 0.35, E.len * 0.45, E.w * 0.45, -1.2, 0, TAU);
    ctx.stroke();
  }
  // Eye, and the shine of firelight in it at night; then the nose.
  const ex = L * 0.5;
  const ey = -D * 0.14;
  if (marks.includes('eyering')) {
    ctx.fillStyle = shade('#e8dcc6', look);
    ctx.beginPath();
    ctx.arc(ex, ey, D * 0.15, 0, TAU);
    ctx.fill();
  }
  ctx.fillStyle = '#0a0908';
  ctx.beginPath();
  ctx.arc(ex, ey, D * 0.09, 0, TAU);
  ctx.fill();
  if (sp.eyeshine && look.night > 0.4 && look.glowSprite && !far) {
    const r = D * 0.5;
    ctx.globalAlpha = (look.night - 0.4) * 1.4;
    ctx.drawImage(look.glowSprite(sp.eyeshine, 12), ex - r, ey - r, r * 2, r * 2);
    ctx.globalAlpha = 1;
  }
  ctx.fillStyle = shade('#151211', look);
  ctx.beginPath();
  ctx.arc(L * 0.98, D * 0.02, D * 0.09, 0, TAU);
  ctx.fill();
}

// One animal, facing right, feet on y = 0, in units of its body length.
export function drawAnimal(ctx, sp, pose, look) {
  const { ph, moving } = pose;
  const bound = sp.gait === 'bound';
  const bounce = moving && bound ? -Math.abs(Math.sin(ph / 2)) * sp.bounce : 0;
  const t = -sp.legH + bounce; // the body's midline
  const d = sp.depth;
  const hm = sp.hump ?? 0;
  const ru = sp.rump ?? 0;
  const l1 = sp.legH * 0.52; // a little over the leg's height in all: nearly straight when standing
  const l2 = sp.legH * 0.52;
  const swing = sp.stride * 0.18;
  const lift = sp.legH * 0.18;
  // Legs: [top x, phase offset (cycles), bend, near]. Walk: one foot at a time; bound: pairs together.
  const offs = bound ? [0, 0.06, 0.5, 0.56] : [0, 0.5, 0.25, 0.75];
  const legs = [
    [-0.32, offs[0], 1, true], // near hind
    [-0.3, offs[1], 1, false], // far hind
    [0.3, offs[2], -1, true], // near fore
    [0.32, offs[3], -1, false], // far fore
  ];
  const foot = (x0, o) => {
    if (!moving) return [x0 + (o > 0.4 ? 0.04 : -0.04), 0];
    const f = ph + o * TAU;
    return [x0 + Math.sin(f) * swing, -Math.max(0, Math.cos(f)) * lift];
  };
  const far = (c) => mix(c, '#000000', 0.3);
  const legCol = shade(sp.col.legs, look);
  const upCol = shade(mix(sp.col.top, sp.col.legs, 0.35), look);
  const hoof = shade(sp.col.foot ?? mix(sp.col.legs, '#000000', 0.5), look);
  const lw = sp.legW;
  const drawLegs = (near) => {
    for (const [x0, o, bend, n] of legs) {
      if (n !== near) continue;
      const [fx, fy] = foot(x0, o);
      const hind = x0 < 0;
      const top = t + (hind ? -ru * 0.5 : -hm * 0.3);
      // Thigh or shoulder at the top, the joint, the slim lower leg.
      const w = hind ? [sp.thigh ?? lw * 3, lw * 1.25, lw * 0.85] : [sp.arm ?? lw * 2.3, lw * 1.1, lw * 0.8];
      leg(ctx, x0, top, fx, fy, l1, l2, bend, w, near ? upCol : far(upCol), near ? legCol : far(legCol), near ? hoof : far(hoof));
    }
  };
  drawLegs(false);
  // The tail, behind the body (the squirrel's and skunk's arch over it, drawn after).
  const sway = Math.sin(pose.t * (moving ? 6 : 2.2)) * (moving ? 1 : 0.6);
  const ax = -0.48;
  const ay = t - d * 0.15 - ru;
  const over = sp.tail && sp.tail.pts[3][1] < -0.6;
  if (sp.tail && !over) tail(ctx, sp, ax, ay, sway, look);
  // The neck, under the body's front edge.
  const na = sp.neck.up + (sp.neck.graze - sp.neck.up) * pose.head + 0.25 * (pose.up ?? 0);
  const nb = [0.36, t - d * 0.25 - hm * 0.6];
  const nx = nb[0] + Math.cos(na) * sp.neck.len;
  const ny = nb[1] - Math.sin(na) * sp.neck.len;
  const neckCol = shade(sp.col.neck ?? sp.col.top, look);
  // A neck that grows out of the body: its crest from the withers, its throat from the chest, curving to the head.
  const hw = sp.neck.w * 0.36;
  const px = Math.sin(na);
  const py = Math.cos(na);
  const wx0 = 0.22;
  const wy0 = t - d * 0.52 - hm;
  const cx0 = 0.5;
  const cy0 = t + d * 0.15;
  ctx.fillStyle = neckCol;
  ctx.beginPath();
  ctx.moveTo(wx0, wy0);
  ctx.quadraticCurveTo(nb[0] + Math.cos(na) * sp.neck.len * 0.5 - px * sp.neck.w * 0.5, nb[1] - Math.sin(na) * sp.neck.len * 0.5 - py * sp.neck.w * 0.5, nx - px * hw, ny - py * hw);
  ctx.lineTo(nx + px * hw, ny + py * hw);
  ctx.quadraticCurveTo(nb[0] + Math.cos(na) * sp.neck.len * 0.45 + px * sp.neck.w * 0.6, nb[1] - Math.sin(na) * sp.neck.len * 0.45 + py * sp.neck.w * 0.6, cx0, cy0);
  ctx.lineTo(0.3, t);
  ctx.closePath();
  ctx.fill();
  // The body: rump, back rising to the withers, chest, belly; lighter underneath.
  const g = ctx.createLinearGradient(0, t - d * 0.6, 0, t + d * 0.5);
  g.addColorStop(0, shade(sp.col.top, look));
  g.addColorStop(0.55, shade(sp.col.top, look));
  g.addColorStop(1, shade(sp.col.belly, look));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(-0.5, t + d * 0.05);
  ctx.bezierCurveTo(-0.53, t - d * 0.45 - ru, -0.4, t - d * 0.56 - ru, -0.2, t - d * 0.52 - ru * 0.7);
  ctx.bezierCurveTo(0.02, t - d * 0.5, 0.16, t - d * 0.55 - hm, 0.3, t - d * 0.55 - hm);
  ctx.bezierCurveTo(0.46, t - d * 0.55 - hm, 0.56, t - d * 0.2, 0.52, t + d * 0.15);
  ctx.bezierCurveTo(0.5, t + d * 0.45, 0.36, t + d * 0.5, 0.2, t + d * 0.48);
  ctx.bezierCurveTo(0.0, t + d * 0.42, -0.25, t + d * 0.5, -0.38, t + d * 0.4);
  ctx.bezierCurveTo(-0.5, t + d * 0.32, -0.53, t + d * 0.2, -0.5, t + d * 0.05);
  ctx.fill();
  if (sp.marks.includes('stripes') || sp.marks.includes('stripe') || sp.marks.includes('rumppatch')) {
    ctx.save();
    ctx.clip();
    if (sp.marks.includes('stripes')) {
      // A chipmunk's stripes: dark and pale, along the back.
      ctx.lineWidth = 0.05;
      for (const [dy, c] of [[-0.42, '#2b1a10'], [-0.3, '#efe2c8'], [-0.2, '#2b1a10']]) {
        ctx.strokeStyle = shade(c, look);
        ctx.beginPath();
        ctx.moveTo(-0.5, t + d * dy);
        ctx.quadraticCurveTo(0, t + d * (dy - 0.12), 0.45, t + d * (dy + 0.05));
        ctx.stroke();
      }
    }
    if (sp.marks.includes('stripe')) {
      // A skunk's white band from the head along the back.
      ctx.fillStyle = shade('#ebe8e2', look);
      ctx.beginPath();
      ctx.ellipse(-0.02, t - d * 0.5 - ru * 0.4, 0.55, d * 0.17, -0.05, 0, TAU);
      ctx.fill();
    }
    if (sp.marks.includes('rumppatch')) {
      ctx.fillStyle = shade('#e3d2ae', look);
      ctx.beginPath();
      ctx.ellipse(-0.5, t - d * 0.1, 0.16, d * 0.42, 0, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }
  if (sp.puff) {
    // A short white tail, flicking.
    ctx.fillStyle = shade(sp.puff.col, look);
    ctx.beginPath();
    ctx.ellipse(-0.52, t - d * 0.3 - ru + Math.sin(pose.t * 3) * 0.015, sp.puff.r, sp.puff.r * 0.8, 0, 0, TAU);
    ctx.fill();
  }
  if (sp.tail && over) tail(ctx, sp, ax, ay, sway, look);
  // The head at the end of the neck, nose tipping down to graze or sniff, up to look.
  ctx.save();
  ctx.translate(nx, ny);
  pose.rot = sp.head.rot + (1.25 - sp.head.rot) * pose.head - 0.3 * (pose.up ?? 0);
  ctx.rotate(pose.rot);
  head(ctx, sp, look, pose, false);
  ctx.restore();
  drawLegs(true);
}

// ---------------------------------------------------------------- the storm egg

// A small animal caught in a storm's gusts (eggs.js 'gust'): each gust lifts it off its feet and tumbles it
// downwind across the camp, legs going; in the lull it lands, rights itself and trudges back into the wind,
// until the next gust bowls it over again. Leaves fly with it; in the rare one a camp mug clatters along too.
// gust(now): the gust 0..1 (weather.js gustAt, times the storm).
// Which animal it is waits for the first frame, which knows the time of day.
export function planGust(r, w, h) {
  const L = SPECIES.squirrel.size * ((1.9 * Math.min(w, h)) / 900);
  return {
    critter: null,
    pick: r(),
    L,
    x: -L * 2,
    air: 0,
    vy: 0,
    spin: 0,
    calm: 0,
    ph: 0,
    at: null,
    leaves: Array.from({ length: 9 }, () => ({ x: -r() * w * 0.35 - L, y: 0.3 + r() * 0.5, k: 0.7 + r() * 0.6, p: r() * TAU, c: ['#a8632a', '#c9902f', '#7d5a2a', '#9a3f22'][Math.floor(r() * 4)] })),
    mug: null,
  };
}

export function drawGust(ctx, e, now, w, h, tod, st, gust, glowSprite) {
  const camp = st?.camp;
  if (!camp) return true;
  if (!e.critter) {
    e.critter = (tod?.day ?? 1) < 0.3 ? 'raccoon' : e.pick < 0.5 ? 'squirrel' : 'chipmunk';
    e.L = SPECIES[e.critter].size * camp.s * 1.6; // larger than true scale, or the joke is lost at 10 px
    e.x = -e.L * 2;
  }
  const sp = SPECIES[e.critter];
  const dt = Math.min(0.05, Math.max(0, (now - (e.at ?? now)) / 1000));
  e.at = now;
  // Once the storm has passed it is blown on out of the scene rather than left stranded.
  const g = (tod?.wx?.storm ?? 0) > 0.5 ? gust : 0.7;
  const L = e.L;
  const ground = (x) => Math.min(h + L, Math.max(camp.y + 22 * camp.s, camp.edge(x) + 10 * camp.s));
  // In the air while the gust is up: carried downwind, tumbling, held aloft by it.
  if (g > 0.3) {
    e.calm = 0;
    e.x += dt * w * 0.5 * g;
    e.vy += dt * (L * 9 * g - L * 5); // lift against gravity, in body lengths a second squared
    e.spin += dt * 11 * g;
    e.ph += dt * 24;
  } else {
    e.calm += dt;
    e.vy -= dt * L * 14;
    if (e.air <= 0) {
      // Down: it rights itself, then, after a moment to gather its wits, sets off back into the wind.
      e.spin += (Math.round(e.spin / TAU) * TAU - e.spin) * Math.min(1, dt * 10);
      if (e.calm > 0.8) {
        e.x -= dt * sp.vL * L * 0.35;
        e.ph += dt * 10;
      }
    }
  }
  e.air = Math.max(0, Math.min(L * 3.2, e.air + e.vy * dt));
  if (e.air <= 0) e.vy = Math.max(0, e.vy);
  if (e.air >= L * 3.2) e.vy = Math.min(0, e.vy);
  const day = tod?.day ?? 1;
  const look = { night: 1 - day, warm: (1 - day) * (tod?.fire ?? 1 - day) * 0.18, haze: null, hazeK: 0, glowSprite };
  // The leaves: carried a little faster than it, fluttering.
  for (const f of e.leaves) {
    f.x += dt * w * (0.02 + 0.6 * g) * f.k;
    const y = ground(Math.max(0, Math.min(w, f.x))) - L * (0.2 + 2.4 * g * f.y) + Math.sin(now * 0.006 * f.k + f.p) * L * 0.4 * g;
    ctx.save();
    ctx.translate(f.x, y);
    ctx.rotate(now * 0.01 * f.k + f.p);
    ctx.fillStyle = mix(f.c, '#0c0b0a', look.night * 0.55);
    ctx.beginPath();
    ctx.ellipse(0, 0, L * 0.11, L * 0.05, 0, 0, TAU);
    ctx.fill();
    ctx.restore();
  }
  if (e.mug) {
    // The rare one: a tin mug rolling and bouncing ahead of it.
    e.mug.x += dt * w * (0.01 + 0.45 * g);
    const my = ground(Math.max(0, Math.min(w, e.mug.x))) - Math.abs(Math.sin(e.mug.x * 0.05)) * L * 0.3 * g - L * 0.12;
    ctx.save();
    ctx.translate(e.mug.x, my);
    ctx.rotate(e.mug.x / (L * 0.12));
    ctx.fillStyle = mix(mix('#3d6d8a', '#2a2f36', look.night * 0.6), '#ffffff', 0.05);
    ctx.fillRect(-L * 0.12, -L * 0.12, L * 0.24, L * 0.24);
    ctx.strokeStyle = mix('#d8dde0', '#3a3d40', look.night * 0.6);
    ctx.lineWidth = Math.max(1, L * 0.03);
    ctx.strokeRect(-L * 0.12, -L * 0.12, L * 0.24, L * 0.24);
    ctx.beginPath();
    ctx.arc(L * 0.16, 0, L * 0.06, -1.3, 1.3);
    ctx.stroke();
    ctx.restore();
  }
  const x = e.x;
  const y = ground(Math.max(0, Math.min(w, x)));
  const walking = e.air <= 0 && e.calm > 0.8;
  const dir = walking ? -1 : 1; // blown along facing downwind; trudging back, into the wind
  ctx.save();
  // Its shadow, shrinking as it is lifted.
  ctx.globalAlpha = 0.28 * (0.5 + 0.5 * day) * Math.max(0.2, 1 - e.air / (L * 3));
  ctx.fillStyle = '#0b0d0a';
  ctx.beginPath();
  ctx.ellipse(x, y, L * 0.6, L * 0.07, 0, 0, TAU);
  ctx.fill();
  ctx.globalAlpha = 1;
  // Tumbling about its middle; leaning hard into the wind as it trudges back.
  const mid = sp.legH * L;
  ctx.translate(x, y - e.air - mid);
  ctx.rotate(walking ? -0.35 * dir : e.spin);
  ctx.translate(0, mid);
  ctx.scale(dir * L, L);
  drawAnimal(ctx, sp, { ph: e.ph, moving: e.air > 0 || walking, head: 0, up: walking ? 0 : 1, t: now / 1000 }, look);
  ctx.restore();
  e.hit = [{ x0: x - L, x1: x + L, y0: y - e.air - L * 1.3, y1: y + 2 }];
  return x > w + L * 3 && e.leaves.every((f) => f.x > w + L) && (!e.mug || e.mug.x > w + L);
}
