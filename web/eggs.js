// Easter eggs: rare, quiet moments drawn over a scene's background and under the names, so a red
// (suspicious) name is never covered (proposal G2). Timing and paths are plain functions for node --test;
// createEggs draws them with canvas only, like the scenes.

import { SURFACE, surfaceY } from './scenes.js';
import { ICE_DRIFT, SEAS, drawSwimmer, mixHex } from './sea.js';
import { DAY_ONLY, NIGHT_ONLY, WILD, drawGust, drawWild, planGust, planWild } from './wildlife.js';
import { gustAt } from './weather.js';

const TAU = Math.PI * 2;
const seaWater = (tod, night) => (SEAS[tod?.sea] ?? SEAS.temperate)[night ? 'night' : 'water'];

// --- timing (G1): never in the first 1.5-2.5 minutes, then one every 3-6 minutes; one in five is rare.
export const FIRST_S = [90, 150];
export const GAP_S = [180, 360];
export const RETRY_S = 45; // when the scene's egg can't run now (a shooting star by day)
export const RARE = 0.2;

// Each scene's main egg, and the secret word (X1) that plays it.
export const MAIN = { space: 'ufo', ocean: 'whale', landscape: 'star', classic: 'merkle' };
export const WORDS = { ufo: 'space', whale: 'ocean', star: 'landscape', merkle: 'classic' };

export function createEggTimer(random = Math.random) {
  let next = Infinity;
  const span = ([a, b]) => (a + random() * (b - a)) * 1000;
  return {
    start(now) {
      if (next === Infinity) next = now + span(FIRST_S);
    },
    due: (now) => now >= next,
    done(now) {
      next = now + span(GAP_S);
    },
    retry(now) {
      next = now + RETRY_S * 1000;
    },
    rare: () => random() < RARE,
  };
}

// The newest words typed, matched against WORDS. Returns the scene to show, or null.
// Every egg a scene can show, with how often it comes up relative to the others (batch 4). The main
// egg stays the most common. pickEgg chooses one; `can(kind)` rules out what cannot run now.
export const POOL = {
  space: { ufo: 3, astronaut: 1, satellite: 1.5, flare: 0.8, padlock: 1, probe: 1, station: 1, blackhole: 0.5, morse: 0.8 },
  ocean: { whale: 2.5, bottle: 1, jelly: 1.2, fish: 1.2, angler: 0.8, chest: 0.8, turtle: 1, periscope: 0.6, lighthouse: 0.8, ship: 1.2, bear: 2 },
  // Landscape: the shooting star, then animals through the camp and larger game on the meadow (wildlife.js).
  // gust: a small animal blown about by a storm's gusts, the likeliest animal while a storm blows (and only then).
  landscape: { star: 3, chipmunk: 1, squirrel: 1, rabbit: 1, raccoon: 1, skunk: 0.7, fox: 0.8, deer: 1.2, elk: 0.8, moose: 0.6, blackbear: 0.5, gust: 2.5 },
  classic: { merkle: 1 },
};
// Santa's sleigh crosses the sky of every scene, in December only (inSeason).
for (const pool of Object.values(POOL)) pool.santa = 1;
export const inSeason = (kind, date) => kind !== 'santa' || date.getMonth() === 11;
// Eggs that only make sense at night (a shooting star, a lure in the dark, a lighthouse beam, nocturnal animals).
export const NIGHT = new Set(['star', 'angler', 'lighthouse', ...NIGHT_ONLY]);
// Eggs that only make sense by day: animals that are asleep at night.
export const needsDay = (kind) => DAY_ONLY.has(kind);
// Night only: those everywhere, and Santa under a sky with a day (landscape, ocean); any time in space or classic.
export const needsNight = (kind, scene) => NIGHT.has(kind) || (kind === 'santa' && (scene === 'landscape' || scene === 'ocean'));
// Eggs that need a storm blowing (thunder or blizzard).
export const needsStorm = (kind) => kind === 'gust';
// Eggs that belong to one kind of sea: a polar bear only on polar ice, a turtle never there.
export const fitsSea = (kind, sea) => (kind === 'bear' ? sea === 'polar' : kind !== 'turtle' || sea !== 'polar');
// The anglerfish's depth band, as fractions of the height: the deep water above the sea floor.
export const DEEP = [0.62, 0.84];
const OCEAN = new Set(['bottle', 'jelly', 'fish', 'angler', 'chest', 'turtle', 'periscope', 'lighthouse', 'ship', 'bear']);
export function pickEgg(scene, random = Math.random, can = () => true) {
  const items = Object.entries(POOL[scene] ?? {}).filter(([k]) => can(k));
  const total = items.reduce((a, [, wt]) => a + wt, 0);
  let x = random() * total;
  for (const [k, wt] of items) if ((x -= wt) < 0) return k;
  return items.at(-1)?.[0] ?? null;
}

export function secretWord(buffer) {
  for (const word of Object.keys(WORDS)) if (buffer.endsWith(word)) return WORDS[word];
  return null;
}

// --- paths. t is seconds since the egg began; each returns done once it is off screen.

export const UFO_S = 10;
// A saucer crossing the upper sky on a lazy wobble, tilting into its motion.
export function ufoAt(p, t, w) {
  const k = t / p.dur;
  const x = p.dir > 0 ? -60 + k * (w + 120) : w + 60 - k * (w + 120);
  const wob = Math.sin(t * TAU * p.f + p.ph);
  return { x, y: p.y0 + (p.dy ?? 0) * k + wob * p.amp, tilt: 0.12 * Math.cos(t * TAU * p.f + p.ph) * p.dir, done: k >= 1 };
}

// An abduction: fly in to hover above the target, beam it up, then leave the other way.
export const BEAM = { in: 3.2, hover: 1.2, lift: 2.4, out: 3.2 };
export function ufoBeamAt(p, t, w) {
  const { in: a, hover, lift, out } = BEAM;
  const startX = p.dir > 0 ? -60 : w + 60;
  const ease = (k) => k * k * (3 - 2 * k);
  const bob = Math.sin(t * TAU * 0.5) * 4;
  if (t < a) {
    const k = ease(t / a);
    return { x: startX + (p.tx - startX) * k, y: p.hy + bob, tilt: 0.1 * (1 - k) * p.dir, phase: 'in', done: false };
  }
  if (t < a + hover + lift) return { x: p.tx, y: p.hy + bob, tilt: 0, phase: t < a + hover ? 'hover' : 'lift', beam: (t - a - hover) / lift, done: false };
  const done = t >= a + hover + lift + out;
  const k = done ? 1 : (t - a - hover - lift) / out;
  const endX = p.dir > 0 ? w + 60 : -60;
  return { x: p.tx + (endX - p.tx) * k * k, y: p.hy - k * 40 + bob, tilt: 0.12 * k * p.dir, phase: 'out', done };
}

// A shooting star: a fast streak down and across the upper sky, kept above the ridges.
export const STAR_S = 1.1;
export function starAt(p, t) {
  const k = t / STAR_S;
  return { x: p.x0 + Math.cos(p.ang) * p.len * k, y: p.y0 + Math.sin(p.ang) * p.len * k, fade: Math.sin(Math.PI * Math.min(1, k)), done: k >= 1 };
}

// A whale gliding across the deep, rising and falling a little.
export const WHALE_S = 30;
export function whaleAt(p, t, w) {
  const k = t / WHALE_S;
  const x = p.dir > 0 ? -p.len + k * (w + p.len * 2) : w + p.len - k * (w + p.len * 2);
  const span = w + p.len * 2;
  const dy = p.dy ?? 0; // in at one depth, out at another: a slow climb or descent across
  return { x, y: p.y0 + dy * k + Math.sin(t * 0.35) * 14, pitch: Math.cos(t * 0.35) * 0.04 + Math.atan(dy / span) * p.dir, done: k >= 1 };
}

// A Merkle tree over leaf points: each level pairs neighbours into a parent placed between and above
// them, up to a single root. Leaves are a power of two.
export const MERKLE_RISE = 46;
export function merkleLevels(leaves) {
  const levels = [leaves];
  while (levels[levels.length - 1].length > 1) {
    const prev = levels[levels.length - 1];
    const next = [];
    for (let i = 0; i < prev.length; i += 2) {
      const [a, b] = [prev[i], prev[i + 1]];
      next.push({ x: (a.x + b.x) / 2, y: Math.min(a.y, b.y) - MERKLE_RISE });
    }
    levels.push(next);
  }
  return levels;
}
export const MERKLE_STEP_S = 0.7; // per level
export const MERKLE_HOLD_S = 1.8;
export const MERKLE_FADE_S = 1.5;

// The n names closest to `seed` (itself included), by the centres of their boxes.
export function nearest(sparks, seed, n) {
  const c = (s) => [s.box.x + s.box.w / 2, s.box.y + s.box.h / 2];
  const [sx, sy] = c(seed);
  return [...sparks].sort((a, b) => Math.hypot(c(a)[0] - sx, c(a)[1] - sy) - Math.hypot(c(b)[0] - sx, c(b)[1] - sy)).slice(0, n);
}

// A straight, slow crossing from one side to the other, with a gentle bob; dur in seconds.
export function crossAt(p, t, w) {
  const k = t / p.dur;
  const x = p.dir > 0 ? -p.pad + k * (w + 2 * p.pad) : w + p.pad - k * (w + 2 * p.pad);
  return { x, y: p.y0 + p.dy * k + Math.sin(t * 0.6 + p.ph) * p.bob, k, done: k >= 1 };
}

// A rise, hold and fade envelope (seconds): 0..1.
export function envelope(t, rise, hold, fall) {
  if (t < 0) return 0;
  if (t < rise) return t / rise;
  if (t < rise + hold) return 1;
  return Math.max(0, 1 - (t - rise - hold) / fall);
}

// The padlock constellation (S7): star positions in units of its width, and the lines joining them,
// drawn in order: the shackle's arch, then the body, then the keyhole.
export const PADLOCK = {
  stars: [[0.22, 0.5], [0.2, 0.28], [0.32, 0.08], [0.5, 0.0], [0.68, 0.08], [0.8, 0.28], [0.78, 0.5], [0.0, 0.5], [1.0, 0.5], [1.0, 1.1], [0.0, 1.1], [0.5, 0.72], [0.5, 0.9]],
  lines: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [7, 8], [8, 9], [9, 10], [10, 7], [11, 12]],
};
export const PADLOCK_S = { draw: 2.6, hold: 3, fade: 1.8 };

// Morse code (S11) for the pulsar: [on, seconds] steps, from a dit length.
const CODE = { C: '-.-.', T: '-' };
export function morse(text, dit = 0.11) {
  const out = [];
  [...text].forEach((ch, i) => {
    if (i) out.push([false, dit * 3]);
    [...CODE[ch]].forEach((m, j) => {
      if (j) out.push([false, dit]);
      out.push([true, m === '-' ? dit * 3 : dit]);
    });
  });
  return out;
}
// Whether the Morse signal is on `t` seconds in.
export function morseOn(steps, t) {
  for (const [on, d] of steps) {
    if (t < d) return on;
    t -= d;
  }
  return false;
}

// --- drawing

const hex4 = (r) => Math.floor(r() * 0xffff).toString(16).padStart(4, '0');

// Detailed drawings are painted once into an image at the size they are shown, then reused each
// frame (only lights and glints are live), so detail costs nothing per frame.
const SPRITES = new Map();
function cached(key, W, H, scale, paint) {
  const dpr = globalThis.devicePixelRatio || 1;
  const id = `${key}:${scale.toFixed(3)}:${dpr}`;
  let c = SPRITES.get(id);
  if (!c) {
    c = document.createElement('canvas');
    c.width = Math.max(1, Math.ceil(W * scale * dpr));
    c.height = Math.max(1, Math.ceil(H * scale * dpr));
    const g = c.getContext('2d');
    g.setTransform(scale * dpr, 0, 0, scale * dpr, (W * scale * dpr) / 2, (H * scale * dpr) / 2);
    paint(g);
    SPRITES.set(id, c);
  }
  return c;
}
function blit(ctx, c, W, H, scale) {
  ctx.drawImage(c, (-W * scale) / 2, (-H * scale) / 2, W * scale, H * scale);
}
// A cylinder seen side-on along x (or y when `vertical`), shaded across its width like lit metal.
function cylinder(g, x, y, len, wid, vertical, base = '#e9ecef') {
  const grad = vertical ? g.createLinearGradient(x - wid / 2, 0, x + wid / 2, 0) : g.createLinearGradient(0, y - wid / 2, 0, y + wid / 2);
  grad.addColorStop(0, '#5d646c');
  grad.addColorStop(0.25, base);
  grad.addColorStop(0.55, '#c4cad0');
  grad.addColorStop(1, '#4b5158');
  g.fillStyle = grad;
  g.beginPath();
  if (vertical) g.roundRect(x - wid / 2, y, wid, len, wid * 0.3);
  else g.roundRect(x, y - wid / 2, len, wid, wid * 0.3);
  g.fill();
  g.strokeStyle = 'rgba(40, 46, 52, 0.45)'; // segment seams
  g.lineWidth = 0.35;
  g.beginPath();
  for (let i = 1; i < 4; i++) {
    const v = (len * i) / 4;
    if (vertical) {
      g.moveTo(x - wid / 2, y + v);
      g.lineTo(x + wid / 2, y + v);
    } else {
      g.moveTo(x + v, y - wid / 2);
      g.lineTo(x + v, y + wid / 2);
    }
  }
  g.stroke();
}
// A solar array blanket: cells in a grid, a darker frame, and a soft sheen across it.
function solarPanel(g, x, y, w, h, base, dark, cellsX, cellsY) {
  const grad = g.createLinearGradient(x, y, x + w, y + h);
  grad.addColorStop(0, base);
  grad.addColorStop(1, dark);
  g.fillStyle = grad;
  g.fillRect(x, y, w, h);
  g.strokeStyle = 'rgba(0, 0, 0, 0.35)';
  g.lineWidth = 0.25;
  g.beginPath();
  for (let i = 1; i < cellsX; i++) {
    g.moveTo(x + (w * i) / cellsX, y);
    g.lineTo(x + (w * i) / cellsX, y + h);
  }
  for (let j = 1; j < cellsY; j++) {
    g.moveTo(x, y + (h * j) / cellsY);
    g.lineTo(x + w, y + (h * j) / cellsY);
  }
  g.stroke();
  const sheen = g.createLinearGradient(x, y, x + w * 0.6, y + h);
  sheen.addColorStop(0, 'rgba(255, 255, 255, 0)');
  sheen.addColorStop(0.5, 'rgba(255, 255, 255, 0.16)');
  sheen.addColorStop(1, 'rgba(255, 255, 255, 0)');
  g.fillStyle = sheen;
  g.fillRect(x, y, w, h);
  g.strokeStyle = 'rgba(30, 24, 12, 0.6)';
  g.lineWidth = 0.4;
  g.strokeRect(x, y, w, h);
}

function saucer(ctx, x, y, tilt, now, glowSprite) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(tilt);
  const pulse = 0.55 + 0.45 * Math.sin(now * 0.006);
  ctx.globalAlpha = 0.45 * pulse;
  ctx.drawImage(glowSprite('#7ff5d0', 34), -34, -14, 68, 68);
  ctx.globalAlpha = 1;
  // Underside: a shallow dark dish with a glowing ring at its centre.
  const under = ctx.createRadialGradient(0, 3, 1, 0, 3, 22);
  under.addColorStop(0, '#9ff7e0');
  under.addColorStop(0.18, '#3d5560');
  under.addColorStop(1, '#1b2129');
  ctx.fillStyle = under;
  ctx.beginPath();
  ctx.ellipse(0, 1.5, 22, 5.5, 0, 0, Math.PI);
  ctx.fill();
  // The hull: polished metal, lit from above, with a bright specular band and a rim.
  const hull = ctx.createLinearGradient(0, -6, 0, 3);
  hull.addColorStop(0, '#f4f6fa');
  hull.addColorStop(0.35, '#b7bfcc');
  hull.addColorStop(0.55, '#e9edf3');
  hull.addColorStop(1, '#5c6473');
  ctx.fillStyle = hull;
  ctx.beginPath();
  ctx.ellipse(0, 0, 25, 5.6, 0, Math.PI, 0);
  ctx.ellipse(0, 0, 25, 2.4, 0, 0, Math.PI);
  ctx.fill();
  ctx.strokeStyle = 'rgba(40, 46, 58, 0.7)';
  ctx.lineWidth = 0.7;
  ctx.beginPath();
  ctx.ellipse(0, 0, 25, 2.4, 0, 0, Math.PI);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(70, 78, 92, 0.5)'; // panel lines on the upper hull
  ctx.lineWidth = 0.4;
  ctx.beginPath();
  for (const px of [-15, -7, 7, 15]) {
    ctx.moveTo(px, -0.5);
    ctx.lineTo(px * 0.7, -4.5);
  }
  ctx.stroke();
  // The dome: tinted glass with a soft inner glow and a sharp highlight.
  const dome = ctx.createRadialGradient(-3, -9, 1, 0, -5, 11);
  dome.addColorStop(0, 'rgba(230, 255, 255, 0.9)');
  dome.addColorStop(0.45, 'rgba(120, 210, 230, 0.55)');
  dome.addColorStop(1, 'rgba(40, 90, 110, 0.75)');
  ctx.fillStyle = dome;
  ctx.beginPath();
  ctx.ellipse(0, -4.5, 10, 8.5, 0, Math.PI, 0);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.ellipse(-1, -5, 7, 6, 0, Math.PI * 1.15, Math.PI * 1.45);
  ctx.stroke();
  for (let i = 0; i < 7; i++) {
    // Rim lights chasing round.
    const on = Math.sin(now * 0.008 - i * 1.1) > 0.2;
    const lx = -21 + i * 7;
    if (on) {
      ctx.globalAlpha = 0.8;
      ctx.drawImage(glowSprite('#ffe28a', 4), lx - 4, -2.5, 8, 8);
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = on ? '#fff4c2' : '#5f5a48';
    ctx.beginPath();
    ctx.arc(lx, 1.5, 1.2, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

// A humpback in profile, painted rather than outlined: drawn facing right, 300 units long, then scaled.
// Proportions from the animal: a long flat-topped snout with the mouth line running back to just under
// the eye, throat grooves to mid-belly, the deepest body at the flippers, a small dorsal hump two thirds
// back, and a deep, narrow tail stock. The flippers are about a third of the body long, white, set on the
// flank behind the head and swept down and back, with knobs on the leading edge. The flukes are
// horizontal and beat up and down, so side-on they show as a flat, slightly open pair of lobes that tilt
// with each stroke. Countershaded: dark back, white belly. The water swallows it toward the tail; at
// night it is moonlit from above and stirs up glowing plankton.
export function drawWhale(ctx, x, y, pitch, dir, len, now, night, sprite) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(pitch);
  ctx.scale(dir * (len / 300), len / 300);
  const beat = Math.sin(now * 0.0014);
  const water = night > 0.5 ? '2, 8, 16' : '8, 44, 64';
  const stockY = beat * 4; // the tail stock rides up and down with the stroke

  const body = new Path2D();
  body.moveTo(153, 3); // snout tip
  body.bezierCurveTo(146, -7, 122, -16, 92, -23); // flat-topped rostrum
  body.bezierCurveTo(60, -30, 20, -32, -20, -29); // back, deepest over the flippers
  body.quadraticCurveTo(-40, -28, -46, -33); // dorsal hump
  body.quadraticCurveTo(-52, -27, -66, -23);
  body.bezierCurveTo(-96, -16, -124, -9 + stockY * 0.5, -146, -6 + stockY); // tail stock, deep and narrow
  body.lineTo(-146, 6 + stockY);
  body.bezierCurveTo(-120, 11 + stockY * 0.5, -86, 18, -40, 25);
  body.bezierCurveTo(10, 33, 64, 31, 104, 22); // belly
  body.bezierCurveTo(128, 16, 148, 10, 153, 3); // lower jaw
  body.closePath();

  // Flukes: u back from the tail stock, v across (up negative); the stroke tilts the whole fluke.
  const flex = beat * 0.3;
  const fc = Math.cos(flex);
  const fs = Math.sin(flex);
  const fp = (u, v) => [-144 - u * fc - v * fs, stockY - u * fs + v * fc];
  const lobe = (side, spread) => {
    const path = new Path2D();
    path.moveTo(...fp(0, side * 3));
    path.bezierCurveTo(...fp(14, side * (3 + spread * 0.5)), ...fp(34, side * (4 + spread * 0.95)), ...fp(54, side * (4 + spread))); // leading edge, swept back to the tip
    for (let i = 1; i <= 5; i++) {
      // Ragged trailing edge, back in to the notch.
      const t = i / 5;
      const u = 54 - t * 18;
      const v = side * ((4 + spread) * (1 - t) + 0.5);
      path.quadraticCurveTo(...fp(u + 2, v + side * 1.6), ...fp(u, v));
    }
    path.closePath();
    return path;
  };
  const farFluke = lobe(-1, 7); // the upper, further lobe
  const nearFluke = lobe(1, 15); // the nearer lobe, more open, its pale underside showing

  // Flipper: an axis from the root on the flank to the tip, wide at the root and tapering, knobbed in front.
  const fin = new Path2D();
  {
    const swing = Math.sin(now * 0.0009) * 0.06;
    const root = [74, 12];
    const reach = 104;
    const ang = 2.55 + swing; // down and back
    const ax = Math.cos(ang);
    const ay = Math.sin(ang);
    const nx = -ay; // across the fin, toward the leading (front, lower) edge
    const ny = ax;
    const at = (t, off) => [root[0] + ax * reach * t + nx * off, root[1] + ay * reach * t + ny * off];
    const width = (t) => 7.5 + 2.5 * Math.sin(Math.PI * Math.min(1, t * 1.6)) - 4.5 * t; // slim at the root, broadest a third out
    fin.moveTo(...at(0, -width(0)));
    const knobs = 7;
    let prev = 0;
    for (let i = 1; i <= knobs; i++) {
      const t = (i / knobs) * 0.95;
      const mid = (prev + t) / 2;
      fin.quadraticCurveTo(...at(mid, width(mid) + 1.1), ...at(t, width(t)));
      prev = t;
    }
    fin.quadraticCurveTo(...at(1.03, 0), ...at(0.95, -width(0.95))); // rounded tip
    fin.bezierCurveTo(...at(0.7, -width(0.7) - 1), ...at(0.3, -width(0.3) - 1), ...at(0, -width(0)));
    fin.closePath();
  }

  // Countershading.
  const shade = ctx.createLinearGradient(0, -33, 0, 33);
  shade.addColorStop(0, '#18232b');
  shade.addColorStop(0.42, '#283741');
  shade.addColorStop(0.6, '#4f5f68');
  shade.addColorStop(0.78, '#a4b1b6');
  shade.addColorStop(1, '#d8e0e2');

  ctx.fillStyle = '#16212a';
  ctx.fill(farFluke);
  ctx.fillStyle = shade;
  ctx.fill(body);
  const flukeShade = ctx.createLinearGradient(0, stockY - 4, 0, stockY + 14);
  flukeShade.addColorStop(0, '#26343e');
  flukeShade.addColorStop(1, '#b9c5c9'); // pale underside
  ctx.fillStyle = flukeShade;
  ctx.fill(nearFluke);

  ctx.save();
  ctx.clip(body);
  // Throat grooves: long pleats from chin to mid-belly.
  ctx.strokeStyle = 'rgba(52, 64, 70, 0.35)';
  ctx.lineWidth = 0.7;
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    ctx.moveTo(146 - i * 3, 9 + i * 2.2);
    ctx.bezierCurveTo(110, 16 + i * 2.2, 60, 22 + i * 1.6, 10 + i * 2, 25 + i * 0.9);
  }
  ctx.stroke();
  // Mouth line, from the snout tip back to just under the eye.
  ctx.strokeStyle = 'rgba(12, 18, 22, 0.75)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(152, 3.5);
  ctx.bezierCurveTo(130, 6, 104, 8, 84, 8);
  ctx.stroke();
  // Knobs (tubercles) along the top of the snout and the lower jaw.
  ctx.fillStyle = 'rgba(78, 94, 102, 0.6)';
  for (let i = 0; i < 8; i++) {
    ctx.beginPath();
    ctx.arc(146 - i * 7.5, -6 - i * 2.1 + (i % 2) * 1.5, 1.3, 0, TAU);
    ctx.fill();
  }
  for (let i = 0; i < 4; i++) {
    ctx.beginPath();
    ctx.arc(144 - i * 9, 9 + i * 0.6, 1.1, 0, TAU);
    ctx.fill();
  }
  // Light from above: a soft sheen along the back.
  const sheen = ctx.createLinearGradient(0, -33, 0, -12);
  sheen.addColorStop(0, `rgba(${night > 0.5 ? '170, 200, 255' : '210, 240, 255'}, ${night > 0.5 ? 0.14 : 0.18})`);
  sheen.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(-160, -40, 320, 40);
  ctx.restore();

  // Eye, just above the end of the mouth line.
  ctx.fillStyle = '#0b1115';
  ctx.beginPath();
  ctx.ellipse(86, 3.5, 2.4, 1.7, 0, 0, TAU);
  ctx.fill();
  ctx.fillStyle = 'rgba(230, 240, 245, 0.7)';
  ctx.beginPath();
  ctx.arc(86.8, 2.9, 0.6, 0, TAU);
  ctx.fill();

  // Flipper over the flank: white, the trailing edge in shadow.
  const finShade = ctx.createLinearGradient(74, 12, 74 + 104 * Math.cos(2.55), 12 + 104 * Math.sin(2.55));
  finShade.addColorStop(0, '#c3ced2');
  finShade.addColorStop(0.3, '#e6ecee');
  finShade.addColorStop(1, '#bcc8cc');
  ctx.fillStyle = finShade;
  ctx.fill(fin);
  ctx.strokeStyle = 'rgba(70, 84, 90, 0.35)';
  ctx.lineWidth = 0.7;
  ctx.stroke(fin);

  // Distance: the water swallows it toward the tail, and darkens it at night.
  for (const path of [body, farFluke, nearFluke, fin]) {
    const haze = ctx.createLinearGradient(150, 0, -200, 0);
    haze.addColorStop(0, `rgba(${water}, ${0.1 + 0.5 * night})`);
    haze.addColorStop(1, `rgba(${water}, ${0.45 + 0.35 * night})`);
    ctx.fillStyle = haze;
    ctx.fill(path);
  }
  ctx.restore();

  // At night it disturbs plankton, which glow along its flanks and in its wake.
  if (night > 0.05) {
    for (let i = 0; i < 16; i++) {
      const along = ((i * 37) % 300) - 170;
      const flick = 0.5 + 0.5 * Math.sin(now * 0.004 + i * 2.1);
      const off = (i % 2 ? 1 : -1) * (26 + ((i * 13) % 14));
      const px = x + (dir * along * len) / 300;
      const py = y + ((off + Math.sin(now * 0.001 + i) * 4) * len) / 300;
      sprite('#5cf2d6', 3 + (i % 3), px, py, night * flick * 0.7);
    }
  }
}

// --- space eggs (batch 4): small, stylized silhouettes lit by a cool rim, nothing red.

// An astronaut in a spacesuit (S4), in units 70 x 80: the white suit shaded as cloth over hard parts,
// ringed joints at shoulders, elbows, knees, grey gloves and boots, the backpack behind, the chest
// control box, a red commander's stripe, and the helmet with its gold visor and two lights.
export function astronaut(ctx, x, y, rot, s) {
  const W = 70;
  const H = 80;
  const scale = s * 0.5;
  const img = cached('astro', W, H, scale, (g) => {
    const cloth = (x0, y0, x1, y1) => {
      const gr = g.createLinearGradient(x0, y0 - 4, x0 + 4, y0 + 4);
      gr.addColorStop(0, '#ffffff');
      gr.addColorStop(1, '#b9bfc8');
      return gr;
    };
    const limb = (pts, width, end) => {
      g.lineCap = 'round';
      g.lineJoin = 'round';
      g.strokeStyle = '#8b929c'; // shadow side
      g.lineWidth = width + 1.6;
      g.beginPath();
      pts.forEach(([px, py], i) => (i ? g.lineTo(px, py) : g.moveTo(px, py)));
      g.stroke();
      g.strokeStyle = cloth(pts[0][0], pts[0][1]);
      g.lineWidth = width;
      g.stroke();
      g.strokeStyle = 'rgba(120, 128, 138, 0.8)'; // joint rings
      g.lineWidth = 1;
      for (const [px, py] of pts.slice(1, -1)) {
        g.beginPath();
        g.arc(px, py, width * 0.45, 0, TAU);
        g.stroke();
      }
      const [ex, ey] = pts.at(-1);
      g.fillStyle = end;
      g.beginPath();
      g.arc(ex, ey, width * 0.55, 0, TAU);
      g.fill();
    };
    g.fillStyle = '#c9ced5'; // backpack, behind
    g.beginPath();
    g.roundRect(-14, -20, 28, 30, 4);
    g.fill();
    g.strokeStyle = 'rgba(100, 108, 118, 0.6)';
    g.lineWidth = 0.6;
    g.stroke();
    limb([[-10, -10], [-20, 0], [-24, 12]], 7, '#9aa1aa'); // arms
    limb([[10, -10], [22, -14], [30, -24]], 7, '#9aa1aa');
    limb([[-6, 14], [-9, 26], [-10, 36]], 8, '#7c838c'); // legs, boots
    limb([[6, 14], [12, 25], [16, 34]], 8, '#7c838c');
    g.strokeStyle = '#c0392b'; // commander's stripe on the left leg
    g.lineWidth = 1.4;
    g.beginPath();
    g.moveTo(-7.5, 18);
    g.lineTo(-9.5, 30);
    g.stroke();
    const torso = g.createLinearGradient(-12, -14, 12, 16);
    torso.addColorStop(0, '#ffffff');
    torso.addColorStop(0.6, '#d9dde3');
    torso.addColorStop(1, '#9ea5ae');
    g.fillStyle = torso;
    g.beginPath();
    g.roundRect(-12, -14, 24, 30, 7);
    g.fill();
    g.fillStyle = '#d3d7dc'; // chest control box
    g.fillRect(-6, -4, 12, 7);
    g.fillStyle = '#2c3138';
    g.fillRect(-4, -2.5, 4, 2);
    g.fillStyle = '#b8483a';
    g.fillRect(1.5, -2.5, 2, 2);
    // Helmet: a clear bubble over a white hood, and the gold visor.
    const helm = g.createRadialGradient(-3, -26, 2, 0, -23, 11);
    helm.addColorStop(0, '#ffffff');
    helm.addColorStop(1, '#a9b0ba');
    g.fillStyle = helm;
    g.beginPath();
    g.arc(0, -23, 10.5, 0, TAU);
    g.fill();
    const visor = g.createLinearGradient(-6, -28, 7, -17);
    visor.addColorStop(0, '#fff0b8');
    visor.addColorStop(0.35, '#d8a640');
    visor.addColorStop(1, '#5e4210');
    g.fillStyle = visor;
    g.beginPath();
    g.ellipse(1.5, -22.5, 7.4, 6, 0, 0, TAU);
    g.fill();
    g.strokeStyle = 'rgba(255, 255, 255, 0.75)'; // a reflection across the visor
    g.lineWidth = 1;
    g.beginPath();
    g.arc(1.5, -22.5, 5, Math.PI * 1.1, Math.PI * 1.45);
    g.stroke();
    g.fillStyle = '#f2f4f6'; // helmet lights
    g.fillRect(-9, -31, 3, 2.4);
    g.fillRect(6, -31, 3, 2.4);
  });
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  blit(ctx, img, W, H, scale);
  ctx.restore();
}

// A communications satellite (S5), in units 130 x 56: a box bus wrapped in crinkled gold foil, two
// long solar wings of dark blue cells on yokes, a white dish and feed horn on its face; its beacon blinks.
export function satellite(ctx, x, y, ang, now, sprite, scale = 0.42) {
  const W = 130;
  const H = 56;
  const img = cached('sat', W, H, scale, (g) => {
    for (const sx of [-1, 1]) {
      g.strokeStyle = '#9aa2ab'; // yoke
      g.lineWidth = 1.2;
      g.beginPath();
      g.moveTo(sx * 10, 0);
      g.lineTo(sx * 17, 0);
      g.stroke();
      for (let i = 0; i < 3; i++) solarPanel(g, sx > 0 ? 17 + i * 15.5 : -17 - (i + 1) * 15.5, -8, 15, 16, '#2c4374', '#111a33', 4, 4);
    }
    const foil = g.createLinearGradient(-10, -10, 10, 10);
    foil.addColorStop(0, '#f3d98d');
    foil.addColorStop(0.35, '#b98a2c');
    foil.addColorStop(0.6, '#e6c26a');
    foil.addColorStop(1, '#7a5a1c');
    g.fillStyle = foil;
    g.fillRect(-10, -10, 20, 20);
    let seed = 11;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    g.lineWidth = 0.4; // crinkles in the foil
    for (let i = 0; i < 26; i++) {
      g.strokeStyle = rnd() < 0.5 ? 'rgba(255, 245, 200, 0.5)' : 'rgba(90, 60, 10, 0.45)';
      const cx = -9 + rnd() * 18;
      const cy = -9 + rnd() * 18;
      g.beginPath();
      g.moveTo(cx, cy);
      g.lineTo(cx + (rnd() - 0.5) * 6, cy + (rnd() - 0.5) * 6);
      g.stroke();
    }
    const dish = g.createRadialGradient(-2, -14, 1, 0, -12, 9);
    dish.addColorStop(0, '#ffffff');
    dish.addColorStop(1, '#a9b0b8');
    g.fillStyle = dish;
    g.beginPath();
    g.ellipse(0, -12, 9, 4, -0.2, 0, TAU);
    g.fill();
    g.strokeStyle = '#7d858d';
    g.lineWidth = 0.6;
    g.beginPath();
    g.moveTo(0, -12);
    g.lineTo(4, -20);
    g.stroke();
    g.fillStyle = '#c9ced3';
    g.fillRect(3, -22, 3, 3);
  });
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(ang);
  blit(ctx, img, W, H, scale);
  ctx.restore();
  if (Math.floor(now / 1200) % 2 === 0 && now % 1200 < 160) sprite('#e9fff4', 6, x, y - 10 * scale, 0.9); // the beacon blinks
}

// The International Space Station (S9), from below, in units 240 x 170: the long integrated truss with
// its four pairs of gold solar wings at the ends (each wing two cell blankets either side of a mast)
// and white radiators; across it the pressurized modules (Harmony with Kibo and Columbus, Destiny,
// Unity, then the Russian Zarya and Zvezda with its own blue wings, and a Soyuz docked at the end).
export function station(ctx, x, y, now, sprite, scale = 0.62) {
  const W = 240;
  const H = 170;
  const img = cached('iss', W, H, scale, (g) => {
    // Radiators, behind the truss.
    for (const rx of [-42, 42]) {
      g.fillStyle = '#e7ebee';
      g.fillRect(rx - 6, 6, 12, 40);
      g.strokeStyle = 'rgba(120, 130, 140, 0.6)';
      g.lineWidth = 0.35;
      g.beginPath();
      for (let i = 1; i < 8; i++) {
        g.moveTo(rx - 6, 6 + i * 5);
        g.lineTo(rx + 6, 6 + i * 5);
      }
      g.stroke();
    }
    for (const rx of [-70, 70]) {
      g.fillStyle = '#dfe3e6';
      g.fillRect(rx - 3, -22, 6, 16);
    }
    // Solar wings: four pairs, each reaching out both sides of the truss.
    for (const wx of [-106, -88, 88, 106]) {
      for (const [y0, y1] of [[-80, -6], [6, 80]]) {
        solarPanel(g, wx - 7, y0, 6.3, y1 - y0, '#c99b4c', '#6f4e1e', 2, 16);
        solarPanel(g, wx + 0.7, y0, 6.3, y1 - y0, '#c39446', '#6a4a1c', 2, 16);
        g.fillStyle = '#9aa1a8'; // the mast between the blankets
        g.fillRect(wx - 0.7, y0, 1.4, y1 - y0);
      }
      g.fillStyle = '#7b828a'; // rotary joint
      g.fillRect(wx - 4, -5, 8, 10);
    }
    // The truss: a lattice girder.
    const tg = g.createLinearGradient(0, -3.5, 0, 3.5);
    tg.addColorStop(0, '#dfe3e7');
    tg.addColorStop(1, '#7d848b');
    g.fillStyle = tg;
    g.fillRect(-116, -3.5, 232, 7);
    g.strokeStyle = 'rgba(60, 66, 72, 0.55)';
    g.lineWidth = 0.3;
    g.beginPath();
    for (let lx = -116; lx < 116; lx += 5) {
      g.moveTo(lx, -3.5);
      g.lineTo(lx + 5, 3.5);
      g.moveTo(lx + 5, -3.5);
      g.lineTo(lx, 3.5);
    }
    g.stroke();
    // Russian segment, toward -y: Zarya, Zvezda with its blue wings, a Soyuz docked at the end.
    solarPanel(g, -34, -46, 22, 6, '#3f5578', '#1d2b45', 6, 2);
    solarPanel(g, 12, -46, 22, 6, '#3f5578', '#1d2b45', 6, 2);
    cylinder(g, 0, -26, -22, 9, true);
    cylinder(g, 0, -6, -20, 8.5, true, '#eceee8');
    cylinder(g, 0, -58, 8, 5, true, '#cfd3c6'); // Soyuz
    solarPanel(g, -12, -55, 8, 3, '#3f5578', '#1d2b45', 3, 1);
    solarPanel(g, 4, -55, 8, 3, '#3f5578', '#1d2b45', 3, 1);
    // US segment, toward +y: Unity, Destiny, Harmony; Kibo and Columbus off Harmony's sides.
    cylinder(g, 0, 4, 8, 9, true);
    cylinder(g, 0, 12, 24, 9, true);
    cylinder(g, 0, 36, 9, 9, true);
    cylinder(g, -30, 40.5, 25, 9, false, '#f1f2f0'); // Kibo
    cylinder(g, 5, 40.5, 14, 8, false); // Columbus
    cylinder(g, -4.5, 45, 9, 4.5, true, '#d8dcdf'); // a visiting vehicle at Harmony
  });
  ctx.save();
  ctx.translate(x, y);
  blit(ctx, img, W, H, scale);
  ctx.restore();
  // Running lights: white strobes at the truss ends, a steady green on the side.
  const end = 116 * scale;
  if (now % 1500 < 120) sprite('#ffffff', 7, x - end, y, 0.95);
  if ((now + 750) % 1500 < 120) sprite('#ffffff', 7, x + end, y, 0.95);
  sprite('#7dffb0', 4, x + 6 * scale, y + 46 * scale, 0.45 + 0.35 * Math.sin(now * 0.004));
}

// A Voyager-like probe (S8), in units 160 x 130: the great white high-gain dish seen at an angle with
// its feed on struts, the ten-sided bus under it in foil, the golden record on its side, the RTG boom
// with its three finned power units, the science boom and scan platform, and the long, thin
// magnetometer boom.
export function probe(ctx, x, y, rot, s) {
  const W = 160;
  const H = 130;
  const scale = s * 0.5;
  const img = cached('probe', W, H, scale, (g) => {
    g.strokeStyle = 'rgba(170, 178, 190, 0.55)'; // magnetometer boom
    g.lineWidth = 0.5;
    g.beginPath();
    g.moveTo(-6, -4);
    g.lineTo(-76, -58);
    g.stroke();
    g.strokeStyle = '#9aa2ae'; // RTG and science booms
    g.lineWidth = 1.2;
    g.beginPath();
    g.moveTo(-6, 6);
    g.lineTo(-54, 32);
    g.moveTo(8, 6);
    g.lineTo(46, 20);
    g.stroke();
    for (let i = 0; i < 3; i++) {
      // RTGs: finned cylinders end to end
      const cx = -42 - i * 7;
      const cy = 26 + i * 3.8;
      cylinder(g, cx - 3.5, cy, 7, 5, false, '#4c4f55');
      g.strokeStyle = 'rgba(20, 20, 24, 0.8)';
      g.lineWidth = 0.4;
      g.beginPath();
      g.moveTo(cx - 3.5, cy - 4);
      g.lineTo(cx - 3.5, cy + 4);
      g.moveTo(cx + 3.5, cy - 4);
      g.lineTo(cx + 3.5, cy + 4);
      g.stroke();
    }
    g.fillStyle = '#6d7480'; // scan platform with its cameras
    g.fillRect(44, 15, 10, 8);
    cylinder(g, 54, 17, 8, 3, false, '#c9ced6');
    cylinder(g, 54, 21, 6, 2.4, false, '#c9ced6');
    // The bus: ten-sided, foil-wrapped.
    const bus = g.createLinearGradient(-10, 0, 10, 0);
    bus.addColorStop(0, '#3e434b');
    bus.addColorStop(0.4, '#8a8f97');
    bus.addColorStop(1, '#2d3138');
    g.fillStyle = bus;
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * TAU;
      g.lineTo(Math.cos(a) * 11, 4 + Math.sin(a) * 5);
    }
    g.lineTo(11, 12);
    g.lineTo(-11, 12);
    g.closePath();
    g.fill();
    g.fillStyle = '#d9a83e'; // the golden record
    g.beginPath();
    g.arc(6, 8, 3.4, 0, TAU);
    g.fill();
    g.strokeStyle = '#8a6418';
    g.lineWidth = 0.4;
    g.beginPath();
    g.arc(6, 8, 2.2, 0, TAU);
    g.stroke();
    // The high-gain dish: a shallow bowl seen from slightly below, shaded inside.
    const outer = g.createLinearGradient(-30, -24, 30, -6);
    outer.addColorStop(0, '#ffffff');
    outer.addColorStop(1, '#9ca4ae');
    g.fillStyle = outer;
    g.beginPath();
    g.ellipse(0, -12, 30, 10, 0, 0, TAU);
    g.fill();
    const inner = g.createRadialGradient(-6, -15, 2, 0, -12, 28);
    inner.addColorStop(0, '#f6f7f8');
    inner.addColorStop(0.7, '#c3c9d0');
    inner.addColorStop(1, '#8c949e');
    g.fillStyle = inner;
    g.beginPath();
    g.ellipse(0, -13, 27, 8, 0, 0, TAU);
    g.fill();
    g.strokeStyle = '#7d8590'; // feed struts and the subreflector
    g.lineWidth = 0.6;
    g.beginPath();
    g.moveTo(-14, -10);
    g.lineTo(0, -30);
    g.lineTo(14, -10);
    g.moveTo(0, -13);
    g.lineTo(0, -30);
    g.stroke();
    g.fillStyle = '#d5d9de';
    g.beginPath();
    g.ellipse(0, -31, 4, 1.6, 0, 0, TAU);
    g.fill();
  });
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  blit(ctx, img, W, H, scale);
  ctx.restore();
}

// --- ocean (batch 4)

// A school of fish parts round the names (O4): the push that moves a point at (x, y) out of every
// name's way, so it ends at least `rad` from each name's centre. boxes: [{x, y, w, h}].
export function partAround(x, y, boxes, rad) {
  let dx = 0;
  let dy = 0;
  for (const b of boxes) {
    const cx = b.x + b.w / 2;
    const cy = b.y + b.h / 2;
    // An ellipse round the name: wider than tall, like the name itself.
    const rx = b.w / 2 + rad;
    const ry = b.h / 2 + rad * 0.6;
    const ux = (x + dx - cx) / rx;
    const uy = (y + dy - cy) / ry;
    const d = Math.hypot(ux, uy);
    if (d >= 1) continue;
    const k = d < 1e-6 ? 1 : (1 - d) / d;
    dx += (d < 1e-6 ? 0 : ux * k * rx);
    dy += (d < 1e-6 ? -ry : uy * k * ry);
  }
  return { dx, dy };
}

// The periscope (O9), seen from under the sea, moving as a submarine does. It changes depth only while
// under way, steered by its planes, with the hull pitched along its path (bow up to climb, down to
// dive, at a shallow angle), never sliding up level like a lift:
// - in from one side, deep, at speed; bow up and a long, shallow climb, levelling off at periscope depth;
// - slowing to a stop there; the mast goes up, the head looks one way and the other, the mast comes down;
// - under way again, bow down into a shallow dive, levelling off deep, and out the far side.
// `across` 0..1 is how far over it is; speed is (1 + cos 2πu) times the mean, so it stops exactly
// mid-crossing. `knots` scales that to a 20-knot top speed, for the prop wash (none under 5 knots).
// `depth` 0..1 (0 at periscope depth) and its slope per unit of `across` come from where it is, so the
// climb and the dive happen along the way, never in place.
export const PERISCOPE_S = { rise: 9, up: 2, look: 6, down: 2, sink: 9 };
export const SUB = { topKnots: 20, wakeKnots: 5, climbTo: 0.45, diveFrom: 0.55 };
export function subDepth(across) {
  const { climbTo, diveFrom } = SUB;
  const s = (v) => (1 - Math.cos(Math.PI * Math.min(1, Math.max(0, v)))) / 2;
  const ds = (v) => (v <= 0 || v >= 1 ? 0 : (Math.PI / 2) * Math.sin(Math.PI * v));
  if (across < climbTo) return { depth: 1 - s(across / climbTo), slope: -ds(across / climbTo) / climbTo };
  if (across > diveFrom) return { depth: s((across - diveFrom) / (1 - diveFrom)), slope: ds((across - diveFrom) / (1 - diveFrom)) / (1 - diveFrom) };
  return { depth: 0, slope: 0 };
}
export function periscopeAt(t) {
  const { rise, up, look, down, sink } = PERISCOPE_S;
  const total = rise + up + look + down + sink;
  const ease = (k) => k * k * (3 - 2 * k);
  const c = (v) => Math.min(1, Math.max(0, v));
  const mast = ease(c((t - rise) / up)) - ease(c((t - rise - up - look) / down)); // 0 down, 1 at the surface
  const look_ = c((t - rise - up) / look);
  const u = c(t / total);
  const across = u + Math.sin(TAU * u) / TAU;
  const knots = (SUB.topKnots * (1 + Math.cos(TAU * u))) / 2;
  return { ...subDepth(across), mast, look: Math.sin(look_ * Math.PI * 2), across, knots, total, done: t > total };
}

// A glass bottle with a cork and a rolled note, `len` long, drawn along +x: green glass, darker at
// its edges where it is thickest, a punted base, shoulders and neck with a lip, highlights along the
// glass, a cork with its grain, and the note inside rolled and tied with string.
export function bottle(ctx, x, y, tilt, len, night) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(tilt);
  ctx.scale(len / 100, len / 100);
  const body = new Path2D();
  body.moveTo(-48, -14);
  body.lineTo(10, -14);
  body.bezierCurveTo(22, -14, 26, -6, 32, -5.5);
  body.lineTo(44, -5);
  body.lineTo(44, -6.4); // the lip
  body.lineTo(47, -6.4);
  body.lineTo(47, 6.4);
  body.lineTo(44, 6.4);
  body.lineTo(44, 5);
  body.lineTo(32, 5.5);
  body.bezierCurveTo(26, 6, 22, 14, 10, 14);
  body.lineTo(-48, 14);
  body.quadraticCurveTo(-52, 0, -48, -14);
  // The note behind the glass: a rolled sheet, its edge curling, tied with string.
  ctx.fillStyle = night ? '#8f8468' : '#efe2c2';
  ctx.beginPath();
  ctx.roundRect(-38, -7, 46, 14, 7);
  ctx.fill();
  ctx.strokeStyle = night ? 'rgba(80, 70, 50, 0.6)' : 'rgba(150, 120, 80, 0.55)';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.ellipse(-38, 0, 2.6, 7, 0, -Math.PI / 2, Math.PI / 2);
  for (let i = 0; i < 4; i++) {
    ctx.moveTo(-30 + i * 9, -6);
    ctx.lineTo(-31 + i * 9, 6); // faint lines of writing showing through
  }
  ctx.stroke();
  ctx.strokeStyle = night ? '#6a4b30' : '#a0522d';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(-14, -7);
  ctx.lineTo(-14, 7);
  ctx.stroke();
  // The glass: tinted green, thick and dark at the edges, clearer in the middle.
  const glass = ctx.createLinearGradient(0, -14, 0, 14);
  const a = night ? 0.6 : 0.5;
  glass.addColorStop(0, `rgba(30, 80, 50, ${a + 0.25})`);
  glass.addColorStop(0.25, `rgba(110, 175, 130, ${a - 0.15})`);
  glass.addColorStop(0.7, `rgba(80, 150, 105, ${a - 0.2})`);
  glass.addColorStop(1, `rgba(20, 60, 38, ${a + 0.3})`);
  ctx.fillStyle = glass;
  ctx.fill(body);
  ctx.strokeStyle = night ? 'rgba(40, 80, 60, 0.8)' : 'rgba(30, 90, 55, 0.8)';
  ctx.lineWidth = 0.8;
  ctx.stroke(body);
  ctx.fillStyle = `rgba(20, 60, 38, ${a})`; // the punt in the base
  ctx.beginPath();
  ctx.ellipse(-47, 0, 3, 9, 0, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = night ? 'rgba(200, 230, 215, 0.4)' : 'rgba(235, 255, 245, 0.8)'; // highlights
  ctx.lineCap = 'round';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-42, -10);
  ctx.lineTo(8, -10);
  ctx.quadraticCurveTo(20, -10, 26, -5);
  ctx.stroke();
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(-40, 10);
  ctx.lineTo(-10, 10);
  ctx.moveTo(33, -3);
  ctx.lineTo(43, -3);
  ctx.stroke();
  // The cork, pushed into the neck, with its grain.
  const cork = ctx.createLinearGradient(0, -5, 0, 5);
  cork.addColorStop(0, night ? '#6a5136' : '#c49a68');
  cork.addColorStop(1, night ? '#3a2a1a' : '#7d5634');
  ctx.fillStyle = cork;
  ctx.beginPath();
  ctx.roundRect(41, -5.2, 12, 10.4, 1.5);
  ctx.fill();
  ctx.fillStyle = 'rgba(60, 40, 20, 0.5)';
  for (const [cx, cy] of [[45, -2], [49, 2], [47, -3.5], [51, -1], [44, 2.5]]) {
    ctx.beginPath();
    ctx.arc(cx, cy, 0.6, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

// A jellyfish (O3), never red (red jellyfish are the scene's suspicious names): a moon jelly. A
// translucent bell with a fringe of fine tentacles round its rim, four horseshoe gonads showing
// through it, and four frilled oral arms trailing beneath. `pulse` 0..1 is the bell's contraction.
export function jelly(ctx, x, y, size, pulse, now, night, sprite) {
  const w = size * (1 - 0.2 * pulse);
  const hgt = size * (0.5 + 0.16 * pulse);
  if (night) sprite('#9ad8ff', size * 1.6, x, y, 0.35);
  ctx.save();
  ctx.translate(x, y);
  const t = now * 0.001;
  // Fine marginal tentacles, many and short, trailing and waving.
  ctx.strokeStyle = night ? 'rgba(170, 220, 255, 0.4)' : 'rgba(230, 235, 255, 0.35)';
  ctx.lineWidth = 0.5;
  ctx.beginPath();
  for (let i = 0; i <= 28; i++) {
    const tx = (i / 28 - 0.5) * w;
    ctx.moveTo(tx, 0);
    ctx.quadraticCurveTo(tx + Math.sin(t * 2 + i) * 3, size * 0.25, tx * 0.9 + Math.sin(t * 1.6 + i * 0.7) * 5, size * (0.45 + 0.15 * Math.sin(i * 1.3)));
  }
  ctx.stroke();
  // Oral arms: four frilled ribbons, wider at the top.
  for (let i = 0; i < 4; i++) {
    const ax = (i / 3 - 0.5) * w * 0.28;
    const len = size * (0.8 + 0.15 * Math.sin(i * 2.1));
    ctx.fillStyle = night ? 'rgba(160, 200, 255, 0.28)' : 'rgba(235, 215, 245, 0.32)';
    ctx.beginPath();
    ctx.moveTo(ax - 2.5, 0);
    for (let k = 0; k <= 8; k++) {
      const yy = (k / 8) * len;
      ctx.lineTo(ax - 2.5 * (1 - k / 10) + Math.sin(t * 1.8 + i + k * 0.8) * 3 * (k / 8) + Math.sin(k * 3.1) * 1.2, yy);
    }
    for (let k = 8; k >= 0; k--) {
      const yy = (k / 8) * len;
      ctx.lineTo(ax + 2.5 * (1 - k / 10) + Math.sin(t * 1.8 + i + k * 0.8) * 3 * (k / 8) - Math.sin(k * 2.7) * 1.2, yy);
    }
    ctx.fill();
  }
  // The bell: clear, faintly milky at the crown, brighter at the rim.
  const bellPath = new Path2D();
  bellPath.moveTo(-w / 2, 0);
  bellPath.bezierCurveTo(-w / 2, -hgt * 1.25, w / 2, -hgt * 1.25, w / 2, 0);
  bellPath.quadraticCurveTo(0, hgt * 0.16, -w / 2, 0);
  const bell = ctx.createRadialGradient(0, -hgt * 0.6, 1, 0, -hgt * 0.2, w * 0.62);
  bell.addColorStop(0, night ? 'rgba(200, 235, 255, 0.55)' : 'rgba(245, 242, 255, 0.5)');
  bell.addColorStop(0.7, night ? 'rgba(130, 185, 255, 0.18)' : 'rgba(215, 210, 245, 0.18)');
  bell.addColorStop(1, night ? 'rgba(170, 215, 255, 0.45)' : 'rgba(240, 238, 255, 0.45)');
  ctx.fillStyle = bell;
  ctx.fill(bellPath);
  ctx.save();
  ctx.clip(bellPath);
  // Four horseshoe gonads, faint lilac, seen softly through the bell.
  ctx.fillStyle = night ? 'rgba(170, 160, 255, 0.22)' : 'rgba(200, 150, 215, 0.28)';
  for (const [gx, rx] of [[-0.17, 0.11], [0.17, 0.11], [-0.04, 0.06], [0.06, 0.06]]) {
    ctx.beginPath();
    ctx.ellipse(gx * w, -hgt * 0.4, rx * w, hgt * 0.16, 0, 0, TAU);
    ctx.ellipse(gx * w, -hgt * 0.4, rx * w * 0.45, hgt * 0.07, 0, 0, TAU, true);
    ctx.fill('evenodd');
  }
  // Radial canals.
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 0.5;
  ctx.beginPath();
  for (let i = 0; i < 9; i++) {
    const a = Math.PI + (i / 8) * Math.PI;
    ctx.moveTo(0, -hgt * 0.75);
    ctx.lineTo(Math.cos(a) * w * 0.5, Math.sin(a) * hgt * 0.1);
  }
  ctx.stroke();
  ctx.restore();
  ctx.strokeStyle = night ? 'rgba(200, 235, 255, 0.6)' : 'rgba(255, 255, 255, 0.55)'; // the rim
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(-w / 2, 0);
  ctx.quadraticCurveTo(0, hgt * 0.16, w / 2, 0);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)'; // a sheen across the crown
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.ellipse(-w * 0.05, -hgt * 0.62, w * 0.3, hgt * 0.32, 0, Math.PI * 1.1, Math.PI * 1.5);
  ctx.stroke();
  ctx.restore();
}

// A green sea turtle in profile along +x (O8): a domed carapace of mottled brown scutes edged by
// marginals, the pale plastron beneath, the head with its plates and hooked beak, the long front
// flipper sweeping with `stroke` (-1..1), scaled and pale-edged, and the small rear flipper.
export function turtle(ctx, x, y, dir, size, stroke, night) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale((dir * size) / 100, size / 100);
  const dk = (c) => (night ? mixHex(c, '#05090a', 0.6) : c);
  const flipper = (px, py, rot, len, wid) => {
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(rot);
    const p = new Path2D();
    p.moveTo(0, -wid * 0.4);
    p.bezierCurveTo(-len * 0.3, -wid * 0.2, -len * 0.75, wid * 0.4, -len, wid);
    p.bezierCurveTo(-len * 0.6, wid * 0.9, -len * 0.25, wid * 0.8, 0, wid * 0.5);
    p.closePath();
    const g = ctx.createLinearGradient(0, -wid, 0, wid);
    g.addColorStop(0, dk('#6b6a45'));
    g.addColorStop(1, dk('#3d4230'));
    ctx.fillStyle = g;
    ctx.fill(p);
    ctx.save();
    ctx.clip(p);
    ctx.strokeStyle = dk('#d7cfa6'); // scales, pale-edged
    ctx.globalAlpha *= 0.3;
    ctx.lineWidth = 0.5;
    for (let sx = -4; sx > -len; sx -= 5) {
      for (let sy = -wid; sy < wid * 1.2; sy += 5) {
        ctx.beginPath();
        ctx.rect(sx - 2 + ((sy / 5) % 2) * 2.5, sy, 4.4, 4.2);
        ctx.stroke();
      }
    }
    ctx.restore();
    ctx.strokeStyle = dk('#d9d2b0'); // the pale leading edge
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(0, -wid * 0.4);
    ctx.bezierCurveTo(-len * 0.3, -wid * 0.2, -len * 0.75, wid * 0.4, -len, wid);
    ctx.stroke();
    ctx.restore();
  };
  flipper(-32, 8, -(0.5 + stroke * 0.2), 22, 6); // rear flipper, far side
  // The plastron (underside), pale yellow.
  ctx.fillStyle = dk('#d7c98e');
  ctx.beginPath();
  ctx.moveTo(-42, 6);
  ctx.quadraticCurveTo(0, 16, 40, 5);
  ctx.quadraticCurveTo(0, 8, -42, 6);
  ctx.fill();
  // Head and neck: olive skin with pale-edged plates, a hooked beak, a dark eye.
  const head = new Path2D();
  head.moveTo(34, -2);
  head.bezierCurveTo(44, -9, 58, -10, 64, -4);
  head.quadraticCurveTo(67, 0, 63, 4); // the beak
  head.bezierCurveTo(56, 8, 44, 9, 34, 7);
  head.closePath();
  const hg = ctx.createLinearGradient(0, -10, 0, 9);
  hg.addColorStop(0, dk('#5e5a34'));
  hg.addColorStop(1, dk('#a39a62'));
  ctx.fillStyle = hg;
  ctx.fill(head);
  ctx.save();
  ctx.clip(head);
  ctx.strokeStyle = dk('#e2dbb4');
  ctx.globalAlpha *= 0.6;
  ctx.lineWidth = 0.7;
  for (const [hx, hy, hw, hh] of [[47, -8, 8, 5], [55, -8, 6, 4], [41, -5, 6, 5], [50, -3, 6, 4], [44, 1, 7, 5], [52, 2, 5, 4]]) {
    ctx.beginPath();
    ctx.roundRect(hx, hy, hw, hh, 1.5);
    ctx.stroke();
  }
  ctx.restore();
  ctx.strokeStyle = 'rgba(20, 20, 10, 0.6)'; // mouth line
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(64, 1.5);
  ctx.quadraticCurveTo(60, 3, 55, 2);
  ctx.stroke();
  ctx.fillStyle = '#0a0d0c';
  ctx.beginPath();
  ctx.ellipse(56, -3.5, 2.4, 2, 0, 0, TAU);
  ctx.fill();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
  ctx.beginPath();
  ctx.arc(56.8, -4.2, 0.7, 0, TAU);
  ctx.fill();
  // The carapace: a dome of scutes, each shaded and streaked, edged by the marginals.
  const shell = new Path2D();
  shell.moveTo(-46, 6);
  shell.bezierCurveTo(-42, -30, 34, -33, 42, 4);
  shell.quadraticCurveTo(0, 10, -46, 6);
  const sg = ctx.createLinearGradient(0, -28, 0, 8);
  sg.addColorStop(0, dk('#7a6232'));
  sg.addColorStop(1, dk('#3a2e18'));
  ctx.fillStyle = sg;
  ctx.fill(shell);
  ctx.save();
  ctx.clip(shell);
  const scute = (pts, c) => {
    const [cx, cy] = pts.reduce((a, p) => [a[0] + p[0] / pts.length, a[1] + p[1] / pts.length], [0, 0]);
    const g = ctx.createRadialGradient(cx - 3, cy - 3, 1, cx, cy, 14);
    g.addColorStop(0, dk(mixHex(c, '#e0c27a', 0.35)));
    g.addColorStop(1, dk(c));
    ctx.fillStyle = g;
    ctx.beginPath();
    pts.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = dk('#d8c690');
    ctx.lineWidth = 0.9;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(30, 20, 8, 0.35)'; // streaks radiating in the scute
    ctx.lineWidth = 0.5;
    ctx.beginPath();
    for (const [px, py] of pts) {
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + (px - cx) * 0.7, cy + (py - cy) * 0.7);
    }
    ctx.stroke();
  };
  // Vertebral scutes along the top, costals below them, then the marginal ring.
  scute([[-30, -16], [-16, -24], [-4, -20], [-10, -8], [-26, -6]], '#6e5428');
  scute([[-4, -20], [10, -27], [22, -20], [16, -8], [-10, -8]], '#7a5c2c');
  scute([[22, -20], [32, -12], [36, -2], [24, -2], [16, -8]], '#6a5026');
  scute([[-44, 2], [-30, -16], [-26, -6], [-30, 4]], '#5e4520');
  scute([[-26, -6], [-10, -8], [-6, 2], [-30, 4]], '#6a4e24');
  scute([[-10, -8], [16, -8], [12, 3], [-6, 2]], '#715426');
  scute([[16, -8], [24, -2], [40, 2], [12, 3]], '#5e4620');
  ctx.strokeStyle = dk('#d8c690');
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(-46, 6);
  ctx.quadraticCurveTo(0, 8, 42, 4);
  for (let mx = -42; mx < 40; mx += 7) {
    ctx.moveTo(mx, 7 - Math.abs(mx) * 0.03);
    ctx.lineTo(mx + 1, 2 - Math.abs(mx) * 0.02);
  }
  ctx.stroke();
  ctx.restore();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.12)'; // the dome's sheen
  ctx.beginPath();
  ctx.ellipse(-4, -18, 22, 5, -0.1, 0, TAU);
  ctx.fill();
  flipper(20, 7, -(0.75 + stroke * 0.45), 50, 9); // the front flipper, near side, sweeping down and back
  ctx.restore();
}

// An anglerfish (O6), in profile facing +x: a huge head and gaping underbite with needle teeth, a
// small eye, a tapering body with soft fins and a rounded tail, and the rod (illicium) arching from
// its forehead to the glowing lure (esca). Lit only by the lure: pale cyan on the parts nearest it,
// fading to near black. `size` is its length in px.
// `phase` is the tail beat's phase (it advances faster the faster it swims) and `swim` 0..1 how hard
// it is swimming: the tail and the rear fins sweep in a travelling wave, the head rocks a little the
// other way, and the side fins scull gently, most when it hovers.
export function angler(ctx, x, y, dir, size, now, sprite, phase = now * 0.002, swim = 0) {
  const k = size / 200;
  const sway = Math.sin(now * 0.0015);
  const L = [92, -78 + sway * 4]; // the lure, in body units
  const lx = x + dir * L[0] * k;
  const ly = y + L[1] * k;
  sprite('#7ff6e2', size * 0.55, lx, ly, 0.35);
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(dir * k, k);
  const sweep = Math.sin(phase) * (0.1 + 0.34 * swim); // tail angle
  const lag = Math.sin(phase - 0.9) * (0.05 + 0.16 * swim); // the rear fins, a beat behind
  ctx.rotate(-sweep * 0.12); // the head yaws against the tail
  // Skin, lit from the lure.
  const skin = ctx.createRadialGradient(L[0], L[1], 10, L[0] - 40, L[1] + 40, 190);
  skin.addColorStop(0, '#3c5a58');
  skin.addColorStop(0.35, '#1d2526');
  skin.addColorStop(0.7, '#0e1012');
  skin.addColorStop(1, '#060708');
  // Fins first, behind the body.
  ctx.fillStyle = 'rgba(30, 40, 42, 0.85)';
  ctx.save(); // tail: a rounded fan, hinged at the tail stalk, cupping as it sweeps
  ctx.translate(-60, 1);
  ctx.rotate(sweep);
  const cup = Math.sin(phase - 0.5) * 6 * (0.3 + swim);
  ctx.beginPath();
  ctx.moveTo(-2, -3);
  ctx.quadraticCurveTo(-32 + cup, -36, -50, -24 + cup);
  ctx.quadraticCurveTo(-60 + cup, 0, -50, 24 + cup);
  ctx.quadraticCurveTo(-32 + cup, 36, -2, 5);
  ctx.fill();
  ctx.restore();
  ctx.save(); // the soft dorsal and anal fins near the tail ripple with it
  ctx.translate(-30, 0);
  ctx.rotate(lag);
  ctx.beginPath();
  ctx.moveTo(16, -42);
  ctx.quadraticCurveTo(-6, -60, -26, -16);
  ctx.lineTo(-10, -20);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(10, 38);
  ctx.quadraticCurveTo(-10, 56, -28, 12);
  ctx.lineTo(-14, 18);
  ctx.fill();
  ctx.restore();
  // Body: head deep and round, mouth open, tapering to the tail.
  ctx.fillStyle = skin;
  ctx.beginPath();
  ctx.moveTo(72, -26); // upper jaw tip
  ctx.bezierCurveTo(62, -52, 30, -62, 0, -58); // forehead
  ctx.bezierCurveTo(-30, -54, -50, -30, -64, -6); // back to the tail stalk
  ctx.lineTo(-64, 8);
  ctx.bezierCurveTo(-44, 36, -10, 56, 30, 52); // belly
  ctx.bezierCurveTo(66, 48, 92, 34, 96, 12); // lower jaw, jutting well past the upper
  ctx.lineTo(88, 10); // into the mouth
  ctx.bezierCurveTo(56, 12, 34, 4, 72, -26);
  ctx.fill();
  // The mouth's dark inside.
  ctx.fillStyle = '#020203';
  ctx.beginPath();
  ctx.moveTo(72, -26);
  ctx.bezierCurveTo(40, -2, 52, 14, 88, 10);
  ctx.bezierCurveTo(60, 6, 46, -4, 72, -26);
  ctx.fill();
  // Needle teeth, curving in, pale and a little translucent, of uneven length.
  ctx.strokeStyle = 'rgba(205, 225, 220, 0.75)';
  ctx.lineWidth = 1.3;
  ctx.lineCap = 'round';
  const up = [[70, -24, 12], [65, -18, 16], [60, -12, 10], [55, -6, 14], [52, 0, 9]];
  const lo = [[94, 12, 14], [88, 11, 18], [81, 11, 12], [74, 10, 17], [67, 9, 11], [60, 8, 9]];
  ctx.beginPath();
  for (const [tx, ty, l] of up) {
    ctx.moveTo(tx, ty);
    ctx.quadraticCurveTo(tx - 1, ty + l * 0.6, tx - 4, ty + l);
  }
  for (const [tx, ty, l] of lo) {
    ctx.moveTo(tx, ty);
    ctx.quadraticCurveTo(tx + 1, ty - l * 0.6, tx - 3, ty - l);
  }
  ctx.stroke();
  // Pectoral fin, a fan behind the gill.
  ctx.fillStyle = 'rgba(48, 66, 66, 0.8)';
  ctx.save(); // sculling: a slow beat of its own, strongest while it hovers
  ctx.translate(6, 14);
  ctx.rotate(Math.sin(now * 0.005) * (0.4 - 0.25 * swim));
  ctx.beginPath();
  ctx.moveTo(0, -4);
  ctx.quadraticCurveTo(-22, -14, -32, 2);
  ctx.quadraticCurveTo(-20, 16, 0, 4);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = 'rgba(90, 120, 118, 0.35)'; // gill slit and fin rays
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(14, -6);
  ctx.quadraticCurveTo(8, 10, 14, 26);
  ctx.stroke();
  // Warty skin: a scatter of faint bumps.
  ctx.fillStyle = 'rgba(120, 150, 150, 0.12)';
  for (const [bx, by] of [[20, -40], [-6, -44], [-28, -30], [34, -30], [10, 30], [-18, 26], [40, 36], [-40, -8]]) {
    ctx.beginPath();
    ctx.arc(bx, by, 2, 0, TAU);
    ctx.fill();
  }
  // The eye: small and dull, with a faint catchlight from the lure.
  ctx.fillStyle = '#0a0d0e';
  ctx.beginPath();
  ctx.arc(36, -34, 5, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = 'rgba(150, 190, 185, 0.4)';
  ctx.stroke();
  ctx.fillStyle = 'rgba(200, 255, 245, 0.7)';
  ctx.beginPath();
  ctx.arc(38, -36, 1.2, 0, TAU);
  ctx.fill();
  // The rod, from the forehead, arching forward to the lure; the lure a bulb with a filament.
  ctx.strokeStyle = 'rgba(70, 92, 92, 0.95)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(30, -58);
  ctx.bezierCurveTo(40, -100, 80, -104, L[0], L[1] - 6);
  ctx.stroke();
  ctx.fillStyle = 'rgba(180, 255, 240, 0.9)';
  ctx.beginPath();
  ctx.ellipse(L[0], L[1], 4, 5, 0, 0, TAU);
  ctx.fill();
  ctx.restore();
  const pulse = 0.75 + 0.25 * Math.sin(now * 0.004);
  sprite('#7ff6e2', size * 0.3, lx, ly, 0.6 * pulse);
  sprite('#f0fffc', size * 0.06, lx, ly, pulse);
}

// A small sea chest on the sea floor (O7); `open` 0..1 lifts the lid. Oak planks with grain, iron
// straps with rivets and a hasp, a domed lid, weed and barnacles from long under water, half sunk
// in the sand.
export function chest(ctx, x, y, size, open, night) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 60, size / 60);
  const dk = (c) => (night ? mixHex(c, '#05080a', 0.65) : c);
  const planks = (x0, y0, wd, ht, n, seed) => {
    let sd = seed;
    const rnd = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < n; i++) {
      const py = y0 + (ht * i) / n;
      const g = ctx.createLinearGradient(0, py, 0, py + ht / n);
      g.addColorStop(0, dk('#6e4a28'));
      g.addColorStop(1, dk('#4a3019'));
      ctx.fillStyle = g;
      ctx.fillRect(x0, py, wd, ht / n);
      ctx.strokeStyle = dk('#2e1d0e');
      ctx.lineWidth = 0.6;
      ctx.strokeRect(x0, py, wd, ht / n);
      ctx.strokeStyle = 'rgba(30, 18, 8, 0.4)'; // grain
      ctx.lineWidth = 0.35;
      ctx.beginPath();
      for (let k = 0; k < 3; k++) {
        const gy = py + (ht / n) * (0.25 + k * 0.25);
        ctx.moveTo(x0, gy);
        ctx.bezierCurveTo(x0 + wd * 0.3, gy + (rnd() - 0.5) * 2, x0 + wd * 0.6, gy + (rnd() - 0.5) * 2, x0 + wd, gy);
      }
      ctx.stroke();
    }
  };
  const strap = (sx, y0, ht) => {
    const g = ctx.createLinearGradient(sx, 0, sx + 5, 0);
    g.addColorStop(0, dk('#3c3a36'));
    g.addColorStop(0.5, dk('#6a655a'));
    g.addColorStop(1, dk('#2c2a26'));
    ctx.fillStyle = g;
    ctx.fillRect(sx, y0, 5, ht);
    ctx.fillStyle = dk('#8a5a32'); // rust
    ctx.globalAlpha *= 0.5;
    ctx.fillRect(sx, y0 + ht * 0.6, 5, ht * 0.4);
    ctx.globalAlpha /= 0.5;
    ctx.fillStyle = dk('#9a948a');
    for (let ry = y0 + 2; ry < y0 + ht - 1; ry += 6) {
      ctx.beginPath();
      ctx.arc(sx + 2.5, ry, 0.9, 0, TAU);
      ctx.fill();
    }
  };
  // The box.
  planks(-30, -24, 60, 24, 3, 11);
  strap(-22, -24, 24);
  strap(17, -24, 24);
  // The inside, dark, seen when the lid lifts.
  if (open > 0.02) {
    ctx.fillStyle = '#0a0604';
    ctx.beginPath();
    ctx.moveTo(-30, -24);
    ctx.lineTo(30, -24);
    ctx.lineTo(26, -27);
    ctx.lineTo(-26, -27);
    ctx.fill();
  }
  // The lid, hinged at the back (top left of the box): domed planks and straps, swings up and back.
  ctx.save();
  ctx.translate(-30, -24);
  ctx.rotate(-open * 1.15);
  const lid = new Path2D();
  lid.moveTo(0, 0);
  lid.lineTo(0, -6);
  lid.quadraticCurveTo(30, -20, 60, -6);
  lid.lineTo(60, 0);
  lid.closePath();
  ctx.save();
  ctx.clip(lid);
  planks(0, -20, 60, 20, 3, 5);
  strap(8, -20, 20);
  strap(47, -20, 20);
  ctx.restore();
  ctx.strokeStyle = dk('#2e1d0e');
  ctx.lineWidth = 0.8;
  ctx.stroke(lid);
  ctx.fillStyle = dk('#5c574c'); // the hasp hanging from the lid's front
  ctx.fillRect(28, -2, 5, 7);
  ctx.restore();
  ctx.fillStyle = dk('#4a463e'); // the lock plate and its keyhole
  ctx.fillRect(-4.5, -21, 9, 9);
  ctx.fillStyle = '#080604';
  ctx.beginPath();
  ctx.arc(0, -17.5, 1.3, 0, TAU);
  ctx.fill();
  ctx.fillRect(-0.6, -17.5, 1.2, 3);
  // Barnacles and weed from long under water.
  ctx.fillStyle = dk('#c9c3b2');
  for (const [bx, by] of [[-27, -3], [-24, -6], [26, -4], [22, -2], [-10, -2], [8, -21]]) {
    ctx.beginPath();
    ctx.arc(bx, by, 1.5, 0, TAU);
    ctx.fill();
    ctx.fillStyle = 'rgba(40, 36, 30, 0.7)';
    ctx.beginPath();
    ctx.arc(bx, by, 0.6, 0, TAU);
    ctx.fill();
    ctx.fillStyle = dk('#c9c3b2');
  }
  ctx.strokeStyle = dk('#4f6a2a');
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const wx of [-28, 27]) {
    ctx.moveTo(wx, 0);
    ctx.quadraticCurveTo(wx + 3, -8, wx - 1, -14);
  }
  ctx.stroke();
  // Half sunk in the sand.
  const sand = ctx.createLinearGradient(0, -6, 0, 4);
  sand.addColorStop(0, 'rgba(150, 135, 100, 0)');
  sand.addColorStop(1, dk('#8a7a58'));
  ctx.fillStyle = sand;
  ctx.beginPath();
  ctx.ellipse(0, 2, 40, 7, 0, 0, TAU);
  ctx.fill();
  ctx.restore();
}

// A polar bear (O12), in profile facing +x, standing on the ice at (x, y), `size` px long. One
// silhouette, nose to rump with the near legs part of it, shaded as a single form: lit cream on the
// back, cool blue-grey in the belly and legs, with the far legs behind in shadow. The proportions of a
// polar bear: long neck, small narrow head with a straight Roman nose, small ears, rump higher than the
// shoulders, big forepaws turned slightly in. `walk` is the gait's phase (the legs swing when
// `moving`); `sniff` 0..1 lowers the head to the ice.
export function polarBear(ctx, x, y, dir, size, walk, moving, sniff, night) {
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.translate(x, y);
  ctx.scale((dir * size) / 100, size / 100);
  const dk = (c) => (night ? mixHex(c, '#3a4a5c', 0.45) : c);
  // Leg swing: x shift of each paw and how far it lifts. Near and far legs alternate.
  const gait = (ph) => (moving ? [Math.sin(walk + ph) * 7, Math.max(0, Math.cos(walk + ph)) * 3.5] : [0, 0]);
  // The head and neck turn down about the base of the neck when it sniffs.
  const pivot = [22, -46];
  const turn = 0.08 + sniff * 0.6;
  const rot = ([px, py], k = 1) => {
    const a = turn * k;
    const dx = px - pivot[0];
    const dy = py - pivot[1];
    return [pivot[0] + dx * Math.cos(a) - dy * Math.sin(a), pivot[1] + dx * Math.sin(a) + dy * Math.cos(a)];
  };
  const smooth = (pts) => {
    const p = new Path2D();
    const mid = (i) => [(pts[i][0] + pts[(i + 1) % pts.length][0]) / 2, (pts[i][1] + pts[(i + 1) % pts.length][1]) / 2];
    p.moveTo(...mid(pts.length - 1));
    for (let i = 0; i < pts.length; i++) p.quadraticCurveTo(...pts[i], ...mid(i));
    p.closePath();
    return p;
  };
  const leg = (hind, [sx, lift]) =>
    hind
      ? [[-49, -36], [-46, -22], [-44 + sx * 0.6, -10 - lift], [-45 + sx, -1 - lift], [-38 + sx, 0.5 - lift], [-29 + sx, -0.5 - lift], [-31 + sx * 0.6, -10 - lift], [-29, -22], [-22, -30]]
      : [[13, -28], [15 + sx * 0.4, -14 - lift], [15 + sx, -2 - lift], [20 + sx, 0.5 - lift], [32 + sx, 0 - lift], [30 + sx, -4 - lift], [28 + sx * 0.4, -15 - lift], [27, -30]];
  const silhouette = (gh, gf) => {
    const head = [[36, -49], [42, -51], [50, -48], [58, -45], [63, -42], [64, -39.5], [60, -37], [52, -36], [44, -36], [37, -38]].map((pt) => rot(pt));
    const neck = [[24, -51], [30, -39]].map((pt) => rot(pt, 0.5));
    return [
      neck[0], ...head.slice(0, 7), ...head.slice(7), neck[1],
      [30, -34], // chest
      ...leg(false, gf),
      [8, -27], [-6, -26], [-18, -29], // belly
      ...leg(true, gh).reverse(),
      [-52, -46], [-46, -57], [-32, -61], [-14, -59], [2, -57], [14, -56],
    ];
  };
  // Shadow on the snow.
  const sh = ctx.createRadialGradient(-6, 0, 2, -6, 0, 50);
  sh.addColorStop(0, night ? 'rgba(10, 20, 35, 0.35)' : 'rgba(70, 110, 140, 0.3)');
  sh.addColorStop(1, 'rgba(70, 110, 140, 0)');
  ctx.fillStyle = sh;
  ctx.beginPath();
  ctx.ellipse(-6, 0.5, 50, 4, 0, 0, TAU);
  ctx.fill();
  // The far legs, behind and in shade.
  const far = smooth([...leg(false, gait(Math.PI)), [10, -40], [22, -40]].map(([px, py]) => [px + 5, py]));
  const farH = smooth([...leg(true, gait(0)), [-30, -44], [-46, -44]].map(([px, py]) => [px + 5, py]));
  for (const p of [far, farH]) {
    const g = ctx.createLinearGradient(0, -36, 0, 0);
    g.addColorStop(0, dk('#cfc8b4'));
    g.addColorStop(1, dk('#8f949a'));
    ctx.fillStyle = g;
    ctx.fill(p);
  }
  // The bear.
  const body = smooth(silhouette(gait(Math.PI), gait(0)));
  const lit = ctx.createRadialGradient(-8, -70, 4, -2, -40, 70);
  lit.addColorStop(0, dk('#fffcf2'));
  lit.addColorStop(0.45, dk('#f3ead3'));
  lit.addColorStop(0.8, dk('#d6cbb0'));
  lit.addColorStop(1, dk('#a7a596'));
  ctx.fillStyle = lit;
  ctx.fill(body);
  ctx.save();
  ctx.clip(body);
  // Belly and legs fall into cool shadow; a little blue light comes up off the ice.
  const belly = ctx.createLinearGradient(0, -38, 0, 0);
  belly.addColorStop(0, 'rgba(110, 120, 130, 0)');
  belly.addColorStop(0.35, night ? 'rgba(40, 55, 75, 0.35)' : 'rgba(110, 125, 140, 0.28)');
  belly.addColorStop(0.85, night ? 'rgba(40, 55, 75, 0.3)' : 'rgba(120, 140, 155, 0.22)');
  belly.addColorStop(1, night ? 'rgba(80, 110, 140, 0.2)' : 'rgba(170, 205, 225, 0.35)');
  ctx.fillStyle = belly;
  ctx.fillRect(-60, -40, 130, 42);
  // Soft shade behind the shoulder and down the back of the thigh: the form's turning edges.
  for (const [cx, cy, rx, ry] of [[6, -40, 10, 14], [-40, -38, 9, 16]]) {
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(rx, ry));
    g.addColorStop(0, night ? 'rgba(40, 55, 75, 0.12)' : 'rgba(120, 125, 125, 0.09)');
    g.addColorStop(1, 'rgba(120, 125, 125, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, TAU);
    ctx.fill();
  }
  // Fur: short strokes lying back along the body, lighter on top.
  let sd = 3;
  const rnd = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
  ctx.lineWidth = 0.45;
  for (let i = 0; i < 160; i++) {
    const fx = -52 + rnd() * 90;
    const fy = -62 + rnd() * 60;
    ctx.strokeStyle = fy < -48 ? 'rgba(255, 255, 250, 0.4)' : 'rgba(120, 118, 105, 0.16)';
    ctx.beginPath();
    ctx.moveTo(fx, fy);
    ctx.lineTo(fx - 2.4, fy + (fy < -30 ? 0.8 : 2));
    ctx.stroke();
  }
  ctx.restore();
  // A fringe of longer fur along the belly and backs of the legs.
  ctx.strokeStyle = dk('#e9e1cb');
  ctx.lineWidth = 0.6;
  ctx.beginPath();
  for (let bx = -20; bx < 10; bx += 2.6) {
    ctx.moveTo(bx, -27.5);
    ctx.lineTo(bx - 1, -25.5);
  }
  ctx.stroke();
  // Head details, turned with the head: ear, eye, nose, mouth.
  const [ex, ey] = rot([38, -50.5]);
  ctx.fillStyle = dk('#eee6d0');
  ctx.beginPath();
  ctx.ellipse(ex, ey, 2.6, 2.2, turn - 0.3, 0, TAU);
  ctx.fill();
  ctx.fillStyle = 'rgba(110, 100, 85, 0.5)';
  ctx.beginPath();
  ctx.ellipse(ex + 0.3, ey + 0.4, 1.2, 1, turn - 0.3, 0, TAU);
  ctx.fill();
  const [nx, ny] = rot([63.2, -40.6]);
  ctx.fillStyle = '#0b0b0c';
  ctx.beginPath();
  ctx.ellipse(nx, ny, 2, 1.7, turn, 0, TAU);
  ctx.fill();
  const [yx, yy] = rot([49, -44.8]);
  ctx.beginPath();
  ctx.ellipse(yx, yy, 1.1, 0.9, turn, 0, TAU);
  ctx.fill();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
  ctx.beginPath();
  ctx.arc(nx + 0.5, ny - 0.6, 0.45, 0, TAU);
  ctx.arc(yx + 0.3, yy - 0.3, 0.3, 0, TAU);
  ctx.fill();
  const m0 = rot([62, -37.6]);
  const m1 = rot([56, -37]);
  ctx.strokeStyle = 'rgba(30, 28, 24, 0.55)';
  ctx.lineWidth = 0.6;
  ctx.beginPath();
  ctx.moveTo(...m0);
  ctx.lineTo(...m1);
  ctx.stroke();
  // Toes on the near paws.
  ctx.strokeStyle = 'rgba(60, 55, 45, 0.5)';
  ctx.lineWidth = 0.6;
  ctx.beginPath();
  for (const [px, [sx, lift]] of [[22, gait(0)], [-36, gait(Math.PI)]]) {
    for (const tx of [3, 6, 9]) {
      ctx.moveTo(px + sx + tx, -1 - lift);
      ctx.lineTo(px + sx + tx + 0.8, 0.5 - lift);
    }
  }
  ctx.stroke();
  ctx.restore();
}

// Surface ships (O11), in profile facing +x, drawn about their waterline (y = 0) in units of 200 long:
// what is above the water against the sky, and the hull below it seen from under the sea, darker and
// hazed toward the water's colour. kind: cargo (a container ship: raked bow with a bulb below the
// water, containers on deck, the bridge and funnel aft, rudder and propeller), yacht (a sloop: white
// hull, fin keel with a bulb, mast, mainsail and jib) or trawler (raised bow, wheelhouse forward, a
// gantry and outrigger aft). `water` is the sea's colour for the haze.
export const SHIPS = {
  cargo: { len: [230, 0.17], dur: 52, knots: 16 },
  yacht: { len: [110, 0.08], dur: 30, knots: 7 },
  trawler: { len: [150, 0.11], dur: 40, knots: 9 },
};
export function ship(ctx, x, y, dir, kind, len, tilt, night, water) {
  const k = len / 200;
  const [W, H] = { cargo: [240, 180], yacht: [240, 400], trawler: [320, 220] }[kind];
  const img = cached(`ship-${kind}-${night ? 1 : 0}-${water}`, W, H, k, (g) => paintShip(g, kind, night, water));
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(tilt);
  ctx.scale(dir, 1);
  blit(ctx, img, W, H, k);
  ctx.restore();
}
function paintShip(g, kind, night, water) {
  const dim = (c) => (night ? mixHex(c, '#05080c', 0.72) : c);
  let seed = { cargo: 7, yacht: 5, trawler: 9 }[kind];
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const vgrad = (y0, y1, a, b) => {
    const gr = g.createLinearGradient(0, y0, 0, y1);
    gr.addColorStop(0, dim(a));
    gr.addColorStop(1, dim(b));
    return gr;
  };
  // Below the waterline: lit from the surface, darker with depth, hazed toward the water.
  const underwater = (path, top, depth) => {
    const gr = g.createLinearGradient(0, 0, 0, depth);
    gr.addColorStop(0, top);
    gr.addColorStop(1, '#04080b');
    g.fillStyle = gr;
    g.fill(path);
    g.save();
    g.globalAlpha = 0.5;
    g.fillStyle = water;
    g.fill(path);
    g.restore();
  };
  const line = (pts, color, width) => {
    g.strokeStyle = color;
    g.lineWidth = width;
    g.beginPath();
    pts.forEach(([px, py], i) => (i ? g.lineTo(px, py) : g.moveTo(px, py)));
    g.stroke();
  };
  const lamp = (px, py, color, r = 1.2) => {
    if (!night) return;
    const gl = g.createRadialGradient(px, py, 0, px, py, r * 5);
    gl.addColorStop(0, color);
    gl.addColorStop(1, 'rgba(0, 0, 0, 0)');
    g.fillStyle = gl;
    g.fillRect(px - r * 5, py - r * 5, r * 10, r * 10);
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.arc(px, py, r * 0.5, 0, TAU);
    g.fill();
  };
  // Window panes: dark glass by day with a sky glint; at night some are lit.
  const windows = (x0, x1, y, wdt, ht, gap) => {
    for (let wx = x0; wx + wdt <= x1; wx += wdt + gap) {
      const on = night && rnd() < 0.55;
      g.fillStyle = on ? '#ffd79a' : dim('#22313a');
      g.fillRect(wx, y, wdt, ht);
      if (!night) {
        g.fillStyle = 'rgba(200, 225, 240, 0.35)';
        g.fillRect(wx, y, wdt, ht * 0.35);
      }
    }
  };
  // Rust running down from a point, fading.
  const rust = (px, py, len) => {
    const gr = g.createLinearGradient(0, py, 0, py + len);
    gr.addColorStop(0, dim('#7a4a2a'));
    gr.addColorStop(1, 'rgba(122, 74, 42, 0)');
    g.fillStyle = gr;
    g.globalAlpha = 0.55;
    g.fillRect(px - 0.35, py, 0.7 + rnd() * 0.6, len);
    g.globalAlpha = 1;
  };

  if (kind === 'cargo') {
    // Under the water: red anti-fouling, the bulbous bow, rudder and a five-bladed propeller.
    const below = new Path2D();
    below.moveTo(95, 0);
    below.bezierCurveTo(105, 3, 105, 11, 96, 12.5);
    below.quadraticCurveTo(90, 14.5, 82, 14.5);
    below.lineTo(-78, 14.5);
    below.quadraticCurveTo(-90, 13.5, -95, 6);
    below.lineTo(-99, 0);
    below.closePath();
    underwater(below, '#7a2e24', 15);
    g.fillStyle = '#0c1317';
    g.beginPath();
    g.moveTo(-98, 1);
    g.lineTo(-104.5, 1.5);
    g.lineTo(-105, 13.5);
    g.lineTo(-98.5, 13.5);
    g.closePath();
    g.fill();
    for (let i = 0; i < 5; i++) {
      g.save();
      g.translate(-95, 8);
      g.rotate((i / 5) * TAU + 0.3);
      g.beginPath();
      g.ellipse(0, -3, 1.1, 3, 0, 0, TAU);
      g.fill();
      g.restore();
    }
    // The hull: a sheer rising to the forecastle, a raked stem, a flat transom.
    const hull = new Path2D();
    hull.moveTo(-101, -16);
    hull.lineTo(58, -16);
    hull.quadraticCurveTo(86, -16, 102, -23);
    hull.lineTo(95, 0);
    hull.lineTo(-99, 0);
    hull.quadraticCurveTo(-101.5, -8, -101, -16);
    g.fillStyle = vgrad(-23, 0, '#33495a', '#1a2832');
    g.fill(hull);
    g.save();
    g.clip(hull);
    g.fillStyle = dim('#8a3026'); // boot-top: the red showing above the waterline in ballast
    g.fillRect(-110, -4, 220, 4);
    g.fillStyle = dim('#d9dddf');
    g.fillRect(-110, -4.6, 220, 0.6);
    g.strokeStyle = 'rgba(255, 255, 255, 0.07)'; // shell plating
    g.lineWidth = 0.4;
    g.beginPath();
    for (let px = -96; px < 100; px += 7.5) {
      g.moveTo(px, -24);
      g.lineTo(px, -4.6);
    }
    g.moveTo(-102, -10);
    g.lineTo(102, -10);
    g.stroke();
    g.fillStyle = 'rgba(255, 255, 255, 0.12)'; // bulwark top catching the light
    g.fillRect(-102, -16, 160, 1);
    g.restore();
    line([[58, -15.4], [86, -15.6], [101.5, -22.4]], 'rgba(255, 255, 255, 0.14)', 1);
    for (const dx of [93, -97]) for (let dy = -1.5; dy > -11; dy -= 2) line([[dx, dy], [dx + 1.4, dy]], dim('#e8ebec'), 0.5); // draught marks
    g.fillStyle = dim('#0e161b'); // hawse pipe and anchor
    g.beginPath();
    g.ellipse(87, -15, 1.4, 1, 0, 0, TAU);
    g.fill();
    g.fillStyle = dim('#3a4146');
    g.fillRect(86.3, -14, 1.4, 4);
    rust(87, -13.5, 9);
    for (let i = 0; i < 10; i++) rust(-90 + rnd() * 170, -15, 3 + rnd() * 6);
    // Hatch covers, then the containers: corrugated boxes in muted company colours, lashing bridges between bays.
    g.fillStyle = dim('#4a545a');
    g.fillRect(-60, -18, 140, 2);
    const cols = ['#8e3f2a', '#2f5878', '#6f7d84', '#2c6a62', '#a0782e', '#574569', '#b0b4b0', '#1f3c5a', '#7a2f33'];
    let tiers = 4;
    for (let bx = -60; bx < 78; bx += 10.6) {
      tiers = Math.max(3, Math.min(6, tiers + Math.round((rnd() - 0.5) * 2)));
      const n = bx > 62 ? Math.min(tiers, 3) : tiers; // lower forward, for the bridge's view
      for (let j = 0; j < n; j++) {
        const cy = -18 - (j + 1) * 4.9;
        const c = cols[Math.floor(rnd() * cols.length)];
        g.fillStyle = vgrad(cy, cy + 4.7, mixHex(c, '#ffffff', 0.12), mixHex(c, '#000000', 0.25));
        g.fillRect(bx, cy, 10.2, 4.7);
        g.strokeStyle = 'rgba(0, 0, 0, 0.22)';
        g.lineWidth = 0.22;
        g.beginPath();
        for (let cx = bx + 0.8; cx < bx + 10; cx += 0.8) {
          g.moveTo(cx, cy + 0.4);
          g.lineTo(cx, cy + 4.4);
        }
        g.stroke();
        g.fillStyle = 'rgba(255, 255, 255, 0.18)';
        g.fillRect(bx, cy, 10.2, 0.4);
      }
      g.fillStyle = dim('#8b9398');
      g.fillRect(bx - 0.4, -18 - 2 * 4.9, 0.4, 2 * 4.9);
    }
    g.fillStyle = vgrad(-30, -16, '#6d777d', '#4a5359'); // breakwater forward of the boxes
    g.beginPath();
    g.moveTo(80, -16);
    g.lineTo(82, -27);
    g.lineTo(84, -27);
    g.lineTo(85, -17);
    g.fill();
    line([[93, -21], [93, -40]], dim('#c9cdd0'), 0.8); // foremast
    lamp(93, -40, 'rgba(255, 250, 230, 0.9)');
    // The accommodation block aft: five decks, rows of windows, the bridge with its wings above.
    const sx0 = -88;
    const sx1 = -63;
    for (let d = 0; d < 5; d++) {
      const y0 = -16 - (d + 1) * 6.4;
      const inset = d * 0.3;
      g.fillStyle = vgrad(y0, y0 + 6.4, '#f4f5f4', '#c8cdcf');
      g.fillRect(sx0 + inset, y0, sx1 - sx0 - inset, 6.4);
      g.fillStyle = 'rgba(0, 0, 0, 0.25)';
      g.fillRect(sx0 + inset, y0 + 6, sx1 - sx0 - inset, 0.4);
      windows(sx0 + 1.5 + inset, sx1 - 1, y0 + 2, 1.5, 1.6, 1.4);
    }
    g.fillStyle = vgrad(-56, -48, '#f4f5f4', '#cfd3d5'); // bridge deck with wings
    g.fillRect(-93, -56, 35, 8);
    g.fillStyle = dim('#1a2730');
    g.fillRect(-92, -54.5, 33, 3.4);
    g.strokeStyle = dim('#cfd3d5');
    g.lineWidth = 0.35;
    g.beginPath();
    for (let mx = -90; mx < -59; mx += 2.6) {
      g.moveTo(mx, -54.5);
      g.lineTo(mx, -51.1);
    }
    g.stroke();
    if (night) {
      g.fillStyle = 'rgba(120, 170, 190, 0.35)';
      g.fillRect(-92, -54.5, 33, 3.4);
    }
    g.fillStyle = dim('#e6e9ea');
    g.fillRect(-94, -57, 37, 1.2);
    line([[-77, -57], [-77, -74]], dim('#c3c8cb'), 1.2); // radar mast, cross-arm, two scanners
    line([[-82, -70], [-72, -70]], dim('#c3c8cb'), 0.7);
    g.fillStyle = dim('#2a3238');
    g.fillRect(-84, -63, 9, 1.2);
    g.fillRect(-76, -67, 7, 1.1);
    lamp(-77, -74, 'rgba(255, 250, 230, 0.9)');
    lamp(-93.5, -55, 'rgba(255, 70, 60, 0.9)', 1);
    lamp(-57.5, -55, 'rgba(80, 255, 140, 0.9)', 1);
    // The funnel: raked, buff with a company band and a black top.
    const fun = new Path2D();
    fun.moveTo(-100, -16);
    fun.lineTo(-91, -16);
    fun.lineTo(-88.5, -54);
    fun.lineTo(-97.5, -54);
    fun.closePath();
    const fg = g.createLinearGradient(-100, 0, -89, 0);
    fg.addColorStop(0, dim('#a9a394'));
    fg.addColorStop(0.4, dim('#e4ded0'));
    fg.addColorStop(1, dim('#9b9586'));
    g.fillStyle = fg;
    g.fill(fun);
    g.save();
    g.clip(fun);
    g.fillStyle = dim('#1f4e7a');
    g.fillRect(-101, -44, 14, 4);
    g.fillStyle = dim('#15191c');
    g.fillRect(-101, -54, 14, 3.5);
    g.restore();
    // The free-fall lifeboat on its ramp over the stern.
    g.save();
    g.translate(-100, -25);
    g.rotate(0.5);
    g.fillStyle = dim('#5b6468');
    g.fillRect(-2, 2.4, 15, 0.8);
    const lb = g.createLinearGradient(0, -2.4, 0, 2.4);
    lb.addColorStop(0, dim('#ff8a3c'));
    lb.addColorStop(1, dim('#c2501a'));
    g.fillStyle = lb;
    g.beginPath();
    g.roundRect(0, -2.4, 13, 4.8, 2.2);
    g.fill();
    g.fillStyle = dim('#2a2f33');
    for (let i = 0; i < 4; i++) g.fillRect(2.5 + i * 2.4, -1.4, 1.2, 0.9);
    g.restore();
    lamp(-101, -16, 'rgba(255, 250, 230, 0.9)'); // stern light
  } else if (kind === 'yacht') {
    // Under the water: the canoe body, a fin keel with its bulb, a spade rudder; dark anti-fouling.
    const below = new Path2D();
    below.moveTo(93, 0);
    below.quadraticCurveTo(40, 9, -80, 3);
    below.lineTo(-90, 0);
    below.closePath();
    below.moveTo(12, 5);
    below.lineTo(-10, 5);
    below.lineTo(-15, 44);
    below.lineTo(1, 44);
    below.closePath();
    below.ellipse(-7, 46, 17, 4.5, 0, 0, TAU);
    below.moveTo(-68, 3);
    below.lineTo(-76, 3);
    below.lineTo(-79, 27);
    below.quadraticCurveTo(-74, 28, -71, 26);
    below.closePath();
    underwater(below, '#1d2738', 50);
    // The hull: white topsides, a gentle sheer, a raked stem and a reverse transom.
    const hull = new Path2D();
    hull.moveTo(100, -12.5);
    hull.quadraticCurveTo(20, -8, -86, -9.5);
    hull.lineTo(-91, 0);
    hull.lineTo(93, 0);
    hull.closePath();
    g.fillStyle = vgrad(-13, 0, '#ffffff', '#cfd6da');
    g.fill(hull);
    g.save();
    g.clip(hull);
    g.fillStyle = dim('#1b3a5c');
    g.fillRect(-100, -2.2, 200, 2.2); // boot stripe
    g.fillStyle = 'rgba(30, 50, 70, 0.12)'; // the flare's shadow under the sheer
    g.fillRect(-100, -10, 200, 2.5);
    g.restore();
    line([[100, -12.5], [40, -9.3], [-86, -9.5]], dim('#a07a4c'), 0.9); // teak toe rail
    // Coachroof with its long ports; the cockpit and wheel aft.
    g.fillStyle = vgrad(-18, -9, '#ffffff', '#d7dde0');
    g.beginPath();
    g.moveTo(42, -9.6);
    g.lineTo(36, -17);
    g.lineTo(-30, -17.8);
    g.lineTo(-38, -9.6);
    g.fill();
    g.fillStyle = night ? '#ffd79a' : dim('#1b2731');
    g.beginPath();
    g.roundRect(-26, -15.6, 56, 2.6, 1.3);
    g.fill();
    if (!night) {
      g.fillStyle = 'rgba(200, 225, 240, 0.4)';
      g.fillRect(-24, -15.4, 52, 0.7);
    }
    g.fillStyle = dim('#e9ecee'); // sprayhood
    g.beginPath();
    g.moveTo(-30, -17.8);
    g.quadraticCurveTo(-36, -24, -44, -10);
    g.lineTo(-38, -9.6);
    g.fill();
    g.strokeStyle = dim('#8d949a');
    g.lineWidth = 0.8;
    g.beginPath();
    g.arc(-62, -16, 5.5, 0, TAU);
    g.moveTo(-62, -16);
    g.lineTo(-62, -9.5);
    g.stroke();
    // Stanchions and lifelines; the bow pulpit.
    g.strokeStyle = dim('#c7ccd0');
    g.lineWidth = 0.5;
    g.beginPath();
    for (let px = 86; px > -86; px -= 13) {
      const dy = -9.4 - 2.6 * Math.max(0, (px - 20) / 80) ** 2;
      g.moveTo(px, dy);
      g.lineTo(px, dy - 7);
    }
    g.moveTo(92, -19.5);
    g.quadraticCurveTo(20, -16, -86, -16.5);
    g.moveTo(92, -16);
    g.quadraticCurveTo(20, -12.8, -86, -13);
    g.moveTo(98, -12.5);
    g.quadraticCurveTo(100, -20, 90, -20);
    g.stroke();
    // The rig: an aluminium mast with two sets of spreaders, shrouds, forestay and backstay, the boom.
    const mg = g.createLinearGradient(12.6, 0, 15.4, 0);
    mg.addColorStop(0, dim('#8d949a'));
    mg.addColorStop(0.5, dim('#f0f2f3'));
    mg.addColorStop(1, dim('#9aa1a6'));
    g.fillStyle = mg;
    g.fillRect(12.6, -182, 2.8, 172);
    line([[8, -80], [20, -80]], dim('#b9bfc3'), 0.8);
    line([[9, -130], [19, -130]], dim('#b9bfc3'), 0.8);
    g.strokeStyle = 'rgba(110, 118, 124, 0.7)';
    g.lineWidth = 0.35;
    g.beginPath();
    g.moveTo(14, -182);
    g.lineTo(19, -130);
    g.lineTo(20, -80);
    g.lineTo(16, -10);
    g.moveTo(14, -180);
    g.lineTo(-88, -10);
    g.moveTo(14, -172);
    g.lineTo(98, -12.5);
    g.stroke();
    // Genoa: overlapping the mast, its foot sweeping aft; panels run to the clew.
    const jib = new Path2D();
    jib.moveTo(16, -168);
    jib.quadraticCurveTo(52, -88, 96, -14);
    jib.quadraticCurveTo(40, -16, -12, -22);
    jib.quadraticCurveTo(-4, -96, 16, -168);
    const jg = g.createLinearGradient(-12, 0, 96, 0);
    jg.addColorStop(0, dim('#c9c3b6'));
    jg.addColorStop(0.5, dim('#ece7dc'));
    jg.addColorStop(1, dim('#d9d3c6'));
    g.fillStyle = jg;
    g.fill(jib);
    g.save();
    g.clip(jib);
    g.strokeStyle = 'rgba(120, 110, 95, 0.25)';
    g.lineWidth = 0.35;
    g.beginPath();
    for (let i = 1; i < 9; i++) {
      g.moveTo(-12, -22);
      g.lineTo(16 + i * 10, -168 + i * 19);
    }
    g.stroke();
    g.restore();
    // Mainsail: roached leech with battens, horizontal panel seams, the shadow of its belly.
    const main = new Path2D();
    main.moveTo(12, -178);
    main.quadraticCurveTo(-28, -104, -72, -34);
    main.lineTo(12, -32);
    main.closePath();
    const mgr = g.createLinearGradient(-72, 0, 12, 0);
    mgr.addColorStop(0, dim('#e7e1d4'));
    mgr.addColorStop(0.6, dim('#fbf8f1'));
    mgr.addColorStop(1, dim('#d4cec1'));
    g.fillStyle = mgr;
    g.fill(main);
    g.save();
    g.clip(main);
    g.strokeStyle = 'rgba(120, 110, 95, 0.22)';
    g.lineWidth = 0.35;
    g.beginPath();
    for (let sy = -170; sy < -34; sy += 11) {
      g.moveTo(-80, sy + 2);
      g.lineTo(14, sy);
    }
    g.stroke();
    g.strokeStyle = 'rgba(110, 100, 88, 0.45)';
    g.lineWidth = 0.8;
    g.beginPath();
    for (const [by, bl] of [[-150, 10], [-120, 14], [-90, 16], [-60, 16]]) {
      const lx = -28 + (by + 104) * -0.55 - 2;
      g.moveTo(lx, by);
      g.lineTo(lx + bl, by - 0.4);
    }
    g.stroke();
    g.restore();
    const boom = g.createLinearGradient(0, -34, 0, -31);
    boom.addColorStop(0, dim('#eef0f1'));
    boom.addColorStop(1, dim('#80878c'));
    g.fillStyle = boom;
    g.fillRect(-74, -34, 88, 2.6);
    line([[14, -26], [-6, -33]], dim('#8d949a'), 0.8); // kicker
    lamp(14, -183, 'rgba(255, 250, 230, 0.95)', 1.4); // masthead tricolour
    lamp(90, -13, 'rgba(80, 255, 140, 0.9)', 1);
  } else {
    // A stern trawler. Under the water: the deep forefoot, keel, rudder and a propeller in its nozzle.
    const below = new Path2D();
    below.moveTo(94, 0);
    below.quadraticCurveTo(86, 22, 50, 26);
    below.lineTo(-60, 24);
    below.quadraticCurveTo(-88, 21, -98, 0);
    below.closePath();
    underwater(below, '#5e231c', 28);
    g.fillStyle = '#0c1317';
    g.fillRect(-99, 10, 7, 16);
    g.fillRect(-89, 13, 2.2, 11);
    g.fillRect(-82, 13, 2.2, 11);
    // The hull: a high bow sweeping down to a low working deck aft, red topsides, white strake.
    const hull = new Path2D();
    hull.moveTo(-99, 0);
    hull.lineTo(-98, -13);
    hull.lineTo(28, -16);
    hull.quadraticCurveTo(72, -18, 102, -31);
    hull.lineTo(94, 0);
    hull.closePath();
    g.fillStyle = vgrad(-31, 0, '#b8402f', '#6e231b');
    g.fill(hull);
    g.save();
    g.clip(hull);
    g.fillStyle = dim('#1a1d20');
    g.fillRect(-110, -3, 220, 3); // black boot-top
    line([[-98, -10], [28, -13], [74, -15.5], [102, -28]], dim('#eceae4'), 1.6); // rubbing strake
    g.fillStyle = 'rgba(0, 0, 0, 0.35)'; // freeing ports aft
    for (let px = -92; px < 10; px += 12) g.fillRect(px, -12.6, 4, 1.8);
    g.restore();
    for (let i = 0; i < 18; i++) rust(-92 + rnd() * 180, -13 + rnd() * 3, 4 + rnd() * 8);
    rust(86, -24, 14);
    g.fillStyle = dim('#f2f0ea'); // registration letters on the bow
    g.font = 'bold 6px sans-serif';
    g.fillText('PZ 512', 62, -21);
    g.fillStyle = dim('#a33a2b'); // bulwark rail
    g.fillRect(-98, -16.5, 126, 1.2);
    // The wheelhouse forward: two tiers, the upper windows raked forward, rust weeping from them.
    g.fillStyle = vgrad(-31, -16, '#efede6', '#c9c6bc');
    g.fillRect(18, -31, 40, 15);
    g.beginPath();
    g.moveTo(24, -31);
    g.lineTo(24, -44);
    g.lineTo(54, -44);
    g.lineTo(58, -31);
    g.fill();
    g.fillStyle = night ? '#ffd79a' : dim('#1c2832');
    g.beginPath();
    g.moveTo(28, -41.5);
    g.lineTo(53, -41.5);
    g.lineTo(55.5, -34);
    g.lineTo(28, -34);
    g.fill();
    g.strokeStyle = dim('#efede6');
    g.lineWidth = 0.6;
    g.beginPath();
    for (let mx = 33; mx < 55; mx += 5) {
      g.moveTo(mx, -41.5);
      g.lineTo(mx + 0.8, -34);
    }
    g.stroke();
    windows(22, 56, -27, 2.4, 2.2, 3.6);
    for (let i = 0; i < 5; i++) rust(30 + i * 5, -33.5, 6 + rnd() * 6);
    g.fillStyle = dim('#2c3034');
    g.fillRect(14, -36, 4, 20); // exhaust stack
    g.fillRect(13.5, -37, 5, 1.5);
    // Mast: radar, lights, whip aerials.
    line([[40, -44], [40, -84]], dim('#d9d7d0'), 1.4);
    line([[34, -70], [46, -70]], dim('#d9d7d0'), 0.8);
    g.fillStyle = dim('#2a3238');
    g.fillRect(33, -62, 14, 1.4);
    line([[46, -70], [49, -96]], dim('#9aa0a4'), 0.35);
    line([[34, -70], [31, -92]], dim('#9aa0a4'), 0.35);
    lamp(40, -85, 'rgba(255, 250, 230, 0.95)');
    lamp(40, -78, 'rgba(255, 250, 230, 0.95)');
    lamp(36, -72, 'rgba(80, 255, 140, 0.9)', 1);
    // Aft: the net drum, the A-frame gantry with its blocks, the warps running down into the sea.
    g.fillStyle = dim('#3d4247');
    g.fillRect(-64, -31, 2, 15);
    g.fillRect(-46, -31, 2, 15);
    g.fillStyle = vgrad(-30, -17, '#5d8a5a', '#2f4f33');
    g.fillRect(-62, -29.5, 16, 13);
    g.strokeStyle = 'rgba(20, 35, 20, 0.6)';
    g.lineWidth = 0.3;
    g.beginPath();
    for (let i = -62; i < -46; i += 1.6) {
      g.moveTo(i, -29.5);
      g.lineTo(i + 3, -16.5);
      g.moveTo(i + 3, -29.5);
      g.lineTo(i, -16.5);
    }
    g.stroke();
    g.fillStyle = dim('#e4b43a'); // the gantry, painted yellow
    g.beginPath();
    g.moveTo(-90, -13);
    g.lineTo(-86, -62);
    g.lineTo(-74, -62);
    g.lineTo(-70, -13);
    g.lineTo(-73, -13);
    g.lineTo(-76.5, -58);
    g.lineTo(-83.5, -58);
    g.lineTo(-87, -13);
    g.closePath();
    g.fill();
    g.fillStyle = dim('#3d4247');
    for (const bx of [-84, -76]) {
      g.beginPath();
      g.arc(bx, -56, 1.8, 0, TAU);
      g.fill();
    }
    g.strokeStyle = night ? 'rgba(110, 120, 120, 0.7)' : 'rgba(40, 44, 46, 0.85)';
    g.lineWidth = 0.6;
    g.beginPath();
    g.moveTo(-84, -56);
    g.lineTo(-150, 40);
    g.moveTo(-76, -56);
    g.lineTo(-146, 44);
    g.stroke();
    lamp(-80, -63, 'rgba(255, 230, 170, 0.95)', 1.6); // deck floodlight
    lamp(-99, -14, 'rgba(255, 250, 230, 0.9)');
  }
}

// A golden padlock, the TLS lock (O7's treasure), centred at x, y.
export function goldLock(ctx, x, y, size, a) {
  ctx.save();
  ctx.globalAlpha = a;
  ctx.translate(x, y);
  ctx.scale(size / 20, size / 20);
  ctx.strokeStyle = '#f4d27a';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(0, -4, 5, Math.PI, 0);
  ctx.lineTo(5, 0);
  ctx.moveTo(-5, 0);
  ctx.lineTo(-5, -4);
  ctx.stroke();
  ctx.fillStyle = '#e8b94a';
  ctx.fillRect(-8, 0, 16, 12);
  ctx.fillStyle = '#5a3e10';
  ctx.beginPath();
  ctx.arc(0, 5, 1.8, 0, TAU);
  ctx.fill();
  ctx.fillRect(-0.8, 5, 1.6, 4);
  ctx.restore();
}

// A distant submarine and its periscope (O9), in profile facing +x (dir flips it). A long teardrop
// hull (round bow, parallel middle, tapering stern) lit from the surface above, a sail with dive
// planes, cruciform stern fins and a shrouded propeller; seams and limber holes for scale. Far off,
// so it is hazed toward the water's colour by `haze` 0..1. The mast rises from the sail to mastTop,
// and its head turns (`look` -1..1) so its window swings from one side to the other.
export function submarine(ctx, x, y, dir, len, mastTop, look, a, haze = 0.3, water = '#0a3f5a', pitch = 0) {
  const k = len / 200;
  ctx.save();
  ctx.globalAlpha = a;
  ctx.translate(x, y);
  ctx.rotate(pitch);
  ctx.save();
  ctx.scale(dir * k, k);
  const hull = new Path2D();
  hull.moveTo(100, 0);
  hull.bezierCurveTo(100, -8, 94, -11, 84, -11); // round bow
  hull.lineTo(-34, -11); // parallel middle body
  hull.bezierCurveTo(-60, -11, -84, -5, -98, -1.5); // tapering stern
  hull.lineTo(-98, 1.5);
  hull.bezierCurveTo(-84, 5, -60, 11, -34, 11);
  hull.lineTo(84, 11);
  hull.bezierCurveTo(94, 11, 100, 8, 100, 0);
  const sail = new Path2D();
  sail.moveTo(18, -10);
  sail.bezierCurveTo(19, -24, 24, -31, 34, -31); // rounded leading edge
  sail.lineTo(46, -31);
  sail.lineTo(48, -10); // near-vertical trailing edge
  sail.closePath();
  const fins = new Path2D();
  fins.moveTo(-74, -6); // upper rudder
  fins.lineTo(-84, -19);
  fins.lineTo(-92, -19);
  fins.lineTo(-90, -3);
  fins.moveTo(-74, 6); // lower rudder
  fins.lineTo(-84, 19);
  fins.lineTo(-92, 19);
  fins.lineTo(-90, 3);
  const shade = ctx.createLinearGradient(0, -31, 0, 12);
  shade.addColorStop(0, '#5f7f8c'); // lit from above
  shade.addColorStop(0.45, '#2c4552');
  shade.addColorStop(0.75, '#14242d');
  shade.addColorStop(1, '#070e13');
  ctx.fillStyle = shade;
  ctx.fill(fins);
  ctx.fill(hull);
  ctx.fill(sail);
  // The sail's dive planes and the stern's horizontal planes, edge on.
  ctx.fillRect(28, -22, 14, 2.2);
  ctx.fillRect(-92, -1, 14, 2);
  // The propeller in its shroud at the very stern.
  ctx.fillStyle = '#1b2c35';
  ctx.beginPath();
  ctx.ellipse(-100, 0, 2.5, 7, 0, 0, TAU);
  ctx.fill();
  // A highlight along the deck and the sail's top; faint seams; limber holes along the casing.
  ctx.strokeStyle = 'rgba(170, 210, 225, 0.45)';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(86, -10.6);
  ctx.lineTo(-36, -10.6);
  ctx.moveTo(26, -30.6);
  ctx.lineTo(46, -30.6);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.3)';
  ctx.beginPath();
  for (const sx of [70, 40, 6, -22, -50]) {
    ctx.moveTo(sx, -10.5);
    ctx.lineTo(sx, 10.5);
  }
  ctx.stroke();
  ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
  for (let hx = -30; hx < 80; hx += 6) ctx.fillRect(hx, -6.5, 3, 1.2);
  // Haze: far off, it takes on the water's colour.
  ctx.globalAlpha = a * haze;
  ctx.fillStyle = water;
  ctx.fill(hull);
  ctx.fill(sail);
  ctx.fill(fins);
  ctx.globalAlpha = a;
  ctx.restore();
  // The periscope mast, from the sail up to mastTop (px, absolute): tapering, with its head.
  const top = y - 31 * k;
  const sx = dir * 40 * k;
  if (mastTop < top - 1) {
    const mt = mastTop - y;
    const mg = ctx.createLinearGradient(sx - 2, 0, sx + 2, 0);
    mg.addColorStop(0, '#2c4552');
    mg.addColorStop(0.4, '#7a98a4');
    mg.addColorStop(1, '#1c2e38');
    ctx.fillStyle = mg;
    ctx.beginPath();
    ctx.moveTo(sx - 2.2, top - y);
    ctx.lineTo(sx - 1.5, mt + 6);
    ctx.lineTo(sx + 1.5, mt + 6);
    ctx.lineTo(sx + 2.2, top - y);
    ctx.fill();
    // The head: a short, slightly wider cylinder; its window shows on the side it faces, foreshortened.
    ctx.fillRect(sx - 2.8, mt, 5.6, 7);
    const wx = sx + look * 2.2;
    const ww = 1.2 + 1.6 * (1 - Math.abs(look));
    ctx.fillStyle = `rgba(210, 245, 255, ${0.5 + 0.4 * Math.abs(look)})`;
    ctx.fillRect(wx - ww / 2, mt + 1.5, ww, 2.5);
  }
  ctx.restore();
}

// The black hole (S10): the scene's own background, flowing into it. Nothing is painted on top; each
// frame a wide area round the hole is redrawn from the live sky through a warp that depends only on
// time, so the real stars and nebula drift inward along spirals and disappear into the black.
// - Inflow like water down a drain: the picture at radius r shows the sky from s = sqrt(r^2 + 2kt),
//   so the area swallowed grows steadily and stars move faster the closer they get.
// - Swirl: the angle turned by time t grows close in, winding the inflow into spirals.
// - A mild lens: light passing near is bent, stretching the sky outward round the shadow.
// Each effect tapers to nothing at the edge of the area, so it meets the unwarped sky with no seam.
// When it ends the warped area fades out over the plain sky.
export const HOLE = { reach: 8, rings: 56, inflow: 0.45, spin: 1.1, lens: 1.25, fringe: 2 };
// Where the picture at radius r comes from, t seconds in: {src, turn}, or null for the black.
export function lensMap(r, R, t) {
  const big = R * HOLE.reach;
  const taper = Math.max(0, 1 - (r / big) ** 2) ** 2;
  const E = HOLE.lens * R;
  const src = Math.sqrt(r * r + 2 * HOLE.inflow * R * R * t * taper) - ((E * E) / r) * taper;
  if (r <= R) return null;
  // Near the shadow the bend is strong enough to smear a little sky into a thin ring (an Einstein
  // ring) rather than cut to black; the fringe darkening hides it into the shadow.
  // The twist is there from the start (so it reads at once) and winds tighter as time goes on.
  return { src: Math.max(src, r * 0.03), turn: HOLE.spin * (1.5 + t) * (R / r) ** 1.5 * taper };
}
export function drawLens(ctx, cache, x, y, R, alpha, t) {
  const m = ctx.getTransform().a; // device pixels per CSS pixel
  const big = R * HOLE.reach;
  const size = big * 2;
  const canvas = (key) => {
    if (!cache[key]) {
      cache[key] = document.createElement('canvas');
      cache[key].width = cache[key].height = Math.ceil(size * m);
    }
    const g = cache[key].getContext('2d');
    g.setTransform(m, 0, 0, m, big * m, big * m); // origin at the hole, CSS px
    return g;
  };
  const sg = canvas('src');
  sg.clearRect(-big, -big, size, size);
  sg.drawImage(ctx.canvas, (x - big) * m, (y - big) * m, size * m, size * m, -big, -big, size, size);
  const g = canvas('work');
  g.clearRect(-big, -big, size, size);
  g.fillStyle = '#000000';
  const { rings } = HOLE;
  for (let i = rings; i >= 1; i--) {
    const r1 = R + (big - R) * (i / rings) ** 1.8; // thinner rings close in, where it changes fast
    const r0 = R + (big - R) * ((i - 1) / rings) ** 1.8;
    const r = (r0 + r1) / 2;
    const map = lensMap(r, R, t);
    g.save();
    g.beginPath();
    g.arc(0, 0, r1 + 0.5, 0, TAU);
    g.arc(0, 0, Math.max(0, r0 - 0.5), 0, TAU, true);
    if (!map) {
      g.fill('evenodd');
    } else {
      g.clip('evenodd');
      const k = map.src / r;
      g.rotate(-map.turn);
      g.scale(k, k);
      g.drawImage(cache.src, -big, -big, size, size);
    }
    g.restore();
  }
  // A soft edge: the sky darkens gradually into the shadow, as light there is bent away or redshifted.
  const fr = R * HOLE.fringe;
  const fringe = g.createRadialGradient(0, 0, R * 0.9, 0, 0, fr);
  fringe.addColorStop(0, 'rgba(0, 0, 0, 1)');
  fringe.addColorStop(0.25, 'rgba(0, 0, 0, 0.85)');
  fringe.addColorStop(0.55, 'rgba(0, 0, 0, 0.4)');
  fringe.addColorStop(1, 'rgba(0, 0, 0, 0)');
  g.fillStyle = fringe;
  g.beginPath();
  g.arc(0, 0, fr, 0, TAU);
  g.fill();
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.drawImage(cache.work, x - big, y - big, size, size);
  ctx.restore();
}

// Santa in his sleigh, pulled by four pairs of reindeer and one more alone at the front with a glowing
// red nose, seen from the side heading +x (flipped for dir < 0), `len` px from the lead reindeer's nose
// to the back of the sleigh. Drawn in units of a TEAM-long team: the sleigh at x -80..0, the pairs from
// 30, the lead at 218 (nose at 245). A trail of sparkles follows it.
// helmet: in space, Santa and every reindeer wear a glass bubble helmet on a metal collar.
export function drawSanta(ctx, x, y, dir, len, t, night, glowSprite, helmet = false) {
  const a = ctx.globalAlpha;
  const k = len / SANTA_TEAM;
  // Sparkles behind, in screen space, falling away.
  for (let i = 0; i < 16; i++) {
    const u = ((t * 0.9 + i / 16) % 1);
    const sx = x - dir * (len * SANTA_BACK + u * len * 0.6);
    const sy = y + k * (6 + Math.sin(i * 2.3 + t) * 6 + u * u * 30);
    const rad = k * (5 + 4 * night) * (1 - u);
    if (glowSprite && rad > 0.5) {
      ctx.globalAlpha = a * (1 - u) * (0.5 + 0.4 * night);
      ctx.drawImage(glowSprite('#ffe9a8', rad), sx - rad, sy - rad, rad * 2, rad * 2);
    }
  }
  ctx.globalAlpha = a;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(dir * k, k);
  ctx.rotate(-0.07); // climbing a little
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // A space helmet: a metal collar at the neck, a faintly blue glass bubble, its rim and a glint.
  const bubble = (bx, by, r, nx, ny, collar) => {
    ctx.fillStyle = '#9aa3ad';
    ctx.beginPath();
    ctx.ellipse(nx, ny, collar, collar * 0.32, -0.25, 0, TAU);
    ctx.fill();
    ctx.fillStyle = 'rgba(190, 225, 255, 0.16)';
    ctx.strokeStyle = 'rgba(225, 242, 255, 0.75)';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.arc(bx, by, r, 0, TAU);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(bx, by, r * 0.72, -2.5, -1.7);
    ctx.stroke();
  };
  // Reindeer: far ones first (darker, a little higher), each pair a step ahead of the last.
  const deer = (cx, cy, shade, ph, nose = false) => {
    const run = t * 9 + ph;
    ctx.strokeStyle = shade;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    for (const [lx, p] of [[-8, 0], [-5, 1.3], [7, 2.6], [10, 3.9]]) {
      const sw = Math.sin(run + p) * 0.75;
      ctx.moveTo(cx + lx, cy + 3);
      ctx.lineTo(cx + lx + Math.sin(sw) * 9, cy + 3 + Math.cos(sw) * 9);
    }
    ctx.stroke();
    ctx.fillStyle = shade;
    ctx.beginPath();
    ctx.ellipse(cx, cy, 13, 5.5, -0.05, 0, TAU); // body
    ctx.fill();
    ctx.beginPath(); // neck and head
    ctx.moveTo(cx + 8, cy - 3);
    ctx.quadraticCurveTo(cx + 13, cy - 9, cx + 15, cy - 12);
    ctx.lineTo(cx + 19, cy - 11);
    ctx.quadraticCurveTo(cx + 15, cy - 5, cx + 12, cy + 1);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(cx + 19, cy - 12, 4.2, 2.4, 0.35, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#f2eee6'; // pale tail
    ctx.beginPath();
    ctx.ellipse(cx - 13, cy - 2, 2.2, 1.6, 0, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = '#c9b48a'; // antlers
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(cx + 17, cy - 14);
    ctx.quadraticCurveTo(cx + 13, cy - 22, cx + 9, cy - 24);
    ctx.moveTo(cx + 15, cy - 18);
    ctx.lineTo(cx + 18, cy - 23);
    ctx.moveTo(cx + 12, cy - 21);
    ctx.lineTo(cx + 13, cy - 26);
    ctx.stroke();
    if (nose) {
      // The lead's red nose, glowing (more at night), with a slow pulse.
      const nx = cx + 22.8;
      const ny = cy - 11;
      const glowA = (0.55 + 0.45 * night) * (0.75 + 0.25 * Math.sin(t * 3));
      if (glowSprite) {
        const r = 9 + 5 * night;
        ctx.globalAlpha = a * glowA;
        ctx.drawImage(glowSprite('#ff3b2f', Math.max(2, Math.round(r * k))), nx - r, ny - r, r * 2, r * 2);
        ctx.globalAlpha = a;
      }
      ctx.fillStyle = '#ff3b2f';
      ctx.beginPath();
      ctx.arc(nx, ny, 1.9, 0, TAU);
      ctx.fill();
    }
    if (helmet) bubble(cx + 15, cy - 17, 11, cx + 12, cy - 6, 5);
  };
  // Four pairs: the far row first (darker, a little higher), the harness, then the near row; the lead alone.
  const pairs = [42, 86, 130, 174];
  pairs.forEach((px, i) => deer(px, -3 - (i % 2) * 2, '#5b3d24', 1.7 + i * 1.3));
  ctx.strokeStyle = '#3a2a1c';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(-2, -4);
  ctx.lineTo(36, -3);
  for (const px of [...pairs.slice(1), 218]) {
    ctx.moveTo(px - 38, -3);
    ctx.lineTo(px - 6, -3);
  }
  ctx.stroke();
  pairs.forEach((px, i) => deer(px + 6, -(i % 2) * 2, '#7d5534', i * 2.2));
  deer(218, -1.5, '#7d5534', 0.9, true);
  // The sleigh: a red body with a curled front, gold trim and a gold runner.
  ctx.fillStyle = '#b3202a';
  ctx.beginPath();
  ctx.moveTo(-80, -14);
  ctx.quadraticCurveTo(-82, 4, -66, 6);
  ctx.lineTo(-10, 6);
  ctx.quadraticCurveTo(4, 4, 4, -10);
  ctx.quadraticCurveTo(4, -18, -3, -17);
  ctx.quadraticCurveTo(-8, -16, -8, -10);
  ctx.lineTo(-20, -6);
  ctx.lineTo(-62, -6);
  ctx.quadraticCurveTo(-66, -20, -80, -14);
  ctx.fill();
  ctx.strokeStyle = '#e2b54a';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(-76, -2);
  ctx.lineTo(-8, -2);
  ctx.stroke();
  ctx.lineWidth = 1.8;
  ctx.beginPath(); // runner, curling up at the front
  ctx.moveTo(-78, 11);
  ctx.lineTo(-6, 11);
  ctx.quadraticCurveTo(10, 11, 10, 2);
  ctx.quadraticCurveTo(10, -3, 6, -2);
  ctx.moveTo(-64, 6);
  ctx.lineTo(-64, 11);
  ctx.moveTo(-18, 6);
  ctx.lineTo(-18, 11);
  ctx.stroke();
  // The sack of presents, behind him.
  ctx.fillStyle = '#7a5a33';
  ctx.beginPath();
  ctx.ellipse(-66, -14, 10, 9, -0.3, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = '#4e3a20';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(-60, -22);
  ctx.lineTo(-56, -25);
  ctx.stroke();
  // Santa: red coat with white fur trim and a black belt, white beard, red hat with a pompom.
  ctx.fillStyle = '#c42630';
  ctx.beginPath();
  ctx.ellipse(-38, -13, 10, 10, 0, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#141414';
  ctx.fillRect(-48, -12, 19, 2.4);
  ctx.strokeStyle = '#c42630'; // arm, holding the reins out
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(-34, -16);
  ctx.lineTo(-24, -12);
  ctx.stroke();
  ctx.fillStyle = '#f4f1ea';
  ctx.beginPath();
  ctx.arc(-23, -12, 2.2, 0, TAU); // mitten cuff
  ctx.fill();
  ctx.strokeStyle = '#6b4a2a'; // reins to the lead pair
  ctx.lineWidth = 0.7;
  ctx.beginPath();
  ctx.moveTo(-22, -12);
  ctx.quadraticCurveTo(80, -2, 226, -10); // reins to the lead
  ctx.stroke();
  ctx.fillStyle = '#f1c7a5'; // face
  ctx.beginPath();
  ctx.arc(-33, -27, 5, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#f4f1ea'; // beard
  ctx.beginPath();
  ctx.moveTo(-37, -26);
  ctx.quadraticCurveTo(-36, -15, -30, -16);
  ctx.quadraticCurveTo(-27, -20, -28.5, -26);
  ctx.quadraticCurveTo(-33, -23, -37, -26);
  ctx.fill();
  ctx.fillStyle = '#c42630'; // hat, flopping back
  ctx.beginPath();
  ctx.moveTo(-38.5, -29);
  ctx.quadraticCurveTo(-33, -39, -27.5, -30);
  ctx.quadraticCurveTo(-36, -34, -44, -30);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#f4f1ea';
  ctx.fillRect(-39, -31, 11.5, 2.6); // brim
  ctx.beginPath();
  ctx.arc(-44.5, -30, 2.2, 0, TAU); // pompom
  ctx.fill();
  if (helmet) bubble(-35.5, -29, 11.5, -33, -19, 7);
  ctx.restore();
}

// The team's length in drawing units (sleigh back -80 to the lead's nose 245), and how far behind the
// origin the sleigh's back is, as a share of it.
export const SANTA_TEAM = 325;
const SANTA_BACK = 80 / SANTA_TEAM;

// sound(kind, detail): quiet in-key signatures, played by the engine (G7).
export function createEggs({ glowSprite, sound = () => {}, random = Math.random }) {
  let egg = null;

  function play(kind, now, w, h, { sparks = [], rare = false, scene = '' } = {}) {
    if (egg) return false; // one at a time
    const r = random;
    const start = { kind, t0: now, w, h, rare };
    if (kind === 'santa') {
      // High in the sky: in the ocean scene, in the strip of sky above the waves, and smaller.
      const sea = scene === 'ocean';
      const len = sea ? Math.min(240, w * 0.19) : Math.min(420, w * 0.32); // a long team: eight and a lead
      const dir = r() < 0.5 ? 1 : -1;
      start.p = { dir, dur: 18, pad: len, y0: sea ? h * 0.05 : h * (0.1 + r() * 0.15), dy: sea ? 0 : -h * 0.04, bob: sea ? 1.5 : 5, ph: r() * TAU };
      start.len = len;
      start.helmet = scene === 'space';
      start.ho = false;
      sound('santa', { part: 'bells', dur: 18, dir });
    } else if (WILD.has(kind)) {
      Object.assign(start, planWild(kind, r, w, h, rare));
    } else if (kind === 'gust') {
      Object.assign(start, planGust(r, w, h));
      if (rare) start.mug = { x: -w * 0.08 };
    } else if (kind === 'ufo') {
      const dir = r() < 0.5 ? 1 : -1;
      // Now and then (S3) a lone saucer takes an ordinary name; red ones are never taken.
      const targets = rare ? [] : sparks.filter((s) => s.kind !== 'sus' && s.box && !s.lift && now - s.born < 3500 && s.box.y > h * 0.3);
      if (targets.length && r() < 0.45) {
        const s = targets[Math.floor(r() * targets.length)];
        Object.assign(start, { mode: 'beam', target: s, p: { dir, tx: s.box.x + 30, hy: Math.max(70, s.box.y - 130) } });
      } else {
        // In at one height, out at another, both in the upper sky.
        const y0 = h * (0.12 + r() * 0.25);
        const p = { dir, y0, dy: h * (0.1 + r() * 0.3) - y0 + h * 0.02, dur: UFO_S, amp: 10 + r() * 10, f: 0.4 + r() * 0.3, ph: r() * TAU };
        Object.assign(start, { mode: rare ? 'pair' : 'fly', p, q: { ...p, y0: p.y0 + 34, ph: p.ph + 1.7 } });
      }
      sound('ufo', { pair: start.mode === 'pair' });
    } else if (kind === 'star') {
      const dir = r() < 0.5 ? 1 : -1;
      const make = (dx, dy) => ({ x0: w * (dir > 0 ? 0.15 + r() * 0.4 : 0.45 + r() * 0.4) + dx, y0: h * (0.06 + r() * 0.12) + dy, ang: dir > 0 ? 0.45 : Math.PI - 0.45, len: Math.min(w * 0.3, 360) });
      start.stars = [make(0, 0)];
      if (rare) start.stars.push({ ...make(0, 0), x0: start.stars[0].x0 + dir * 40, y0: start.stars[0].y0 + 26, delay: 0.35 });
      sound('star', { double: rare });
    } else if (kind === 'whale') {
      const len = Math.min(w * 0.42, 460);
      const y0 = h * (0.5 + r() * 0.22);
      start.p = { dir: r() < 0.5 ? 1 : -1, len, y0, dy: h * (0.5 + r() * 0.22) - y0 };
      sound('whale');
    } else if (kind === 'merkle') {
      // Leaves: a cluster of nearby, still-bright ordinary names (8 if there are enough, else 4), so the
      // tree is compact; left to right.
      // Fresh names only (under 1.5 s old), so every leaf is still on screen when the tree dissolves.
      const pool = sparks.filter((s) => s.kind !== 'sus' && s.box && now - s.born < 1500 && s.box.y > h * 0.3);
      const n = pool.length >= 8 ? 8 : pool.length >= 4 ? 4 : 0;
      if (!n) return false;
      start.leaves = nearest(pool, pool[Math.floor(r() * pool.length)], n).sort((a, b) => a.box.x - b.box.x);
      start.hashes = Array.from({ length: n * 2 }, () => hex4(r));
      start.played = -1;
    } else if (kind === 'astronaut') {
      const dir = r() < 0.5 ? 1 : -1;
      start.p = { dir, dur: 40, pad: 40, y0: h * (0.15 + r() * 0.35), dy: h * (r() - 0.5) * 0.25, bob: 6, ph: r() * TAU, spin: (r() < 0.5 ? 1 : -1) * (0.12 + r() * 0.1) };
      sound('astronaut');
    } else if (kind === 'satellite') {
      const dir = r() < 0.5 ? 1 : -1;
      start.p = { dir, dur: 22, pad: 30, y0: h * (0.06 + r() * 0.2), dy: h * 0.12 * (r() - 0.3), bob: 0, ph: 0 };
      sound('satellite');
    } else if (kind === 'station') {
      const dir = r() < 0.5 ? 1 : -1;
      start.p = { dir, dur: 38, pad: 80, y0: h * (0.08 + r() * 0.18), dy: h * 0.14 * (r() - 0.5), bob: 0, ph: 0 };
      sound('station');
    } else if (kind === 'probe') {
      const dir = r() < 0.5 ? 1 : -1;
      start.p = { dir, dur: 34, pad: 40, y0: h * (0.18 + r() * 0.3), dy: h * 0.18 * (r() - 0.5), bob: 3, ph: r() * TAU };
      start.sent = false;
    } else if (kind === 'flare') {
      start.from = { x: r() < 0.5 ? -w * 0.1 : w * 1.1, y: h * (0.1 + r() * 0.5) };
      sound('flare');
    } else if (kind === 'padlock') {
      const size = Math.min(150, w * 0.14);
      // Somewhere in the upper sky, clear of the centre where names start.
      const x = r() < 0.5 ? w * (0.12 + r() * 0.18) : w * (0.66 + r() * 0.16);
      start.lock = { x, y: h * (0.12 + r() * 0.22), size };
      start.played = -1;
    } else if (kind === 'blackhole') {
      start.hole = { x: w * (0.2 + r() * 0.6), y: h * (0.2 + r() * 0.45), R: Math.min(40, w * 0.03), vx: 0 }; // still: the sky flows into one place
      sound('blackhole');
    } else if (kind === 'morse') {
      start.steps = morse('CT');
      start.at = { x: w * (0.15 + r() * 0.7), y: h * (0.08 + r() * 0.3) };
      sound('morse', { steps: start.steps });
    } else if (kind === 'bottle') {
      // Its message is a real cert's domain: a name seen just now (never a red one).
      const names = sparks.filter((sp) => sp.kind !== 'sus' && sp.item?.d);
      start.note = names.length ? names[Math.floor(r() * names.length)].item.d : 'example.org';
      // It stays at the surface: only its side and a slight drift in its float line vary.
      start.p = { dir: r() < 0.5 ? 1 : -1, dur: 36, pad: 60, y0: 16 + r() * 8, dy: (r() - 0.5) * 8, bob: 3, ph: r() * TAU };
      sound('bottle');
    } else if (kind === 'jelly') {
      start.j = { x: w * (0.12 + r() * 0.76), y0: h * (0.88 + r() * 0.1), y1: h * (SURFACE + 0.08 + r() * 0.18), size: Math.min(34, w * 0.025), drift: (r() - 0.5) * w * 0.16 };
      sound('jelly');
    } else if (kind === 'fish') {
      const dir = r() < 0.5 ? 1 : -1;
      start.p = { dir, dur: 16, pad: 160, y0: h * (0.3 + r() * 0.35), dy: h * (r() - 0.5) * 0.15, bob: 20, ph: r() * TAU };
      // Each fish keeps a place in the school, with its own wiggle.
      start.fish = Array.from({ length: 42 }, () => ({ u: (r() - 0.5) * 220, v: (r() - 0.5) * 90, p: r() * TAU, len: 9 + r() * 6 }));
      sound('fish');
    } else if (kind === 'angler') {
      // It settles beside a red name if one is on screen (its lure next to the name, its body
      // further off, never over it), else in the open water.
      // An anglerfish lives deep: it keeps to the bottom band, and only a red name down there draws it.
      const red = sparks.filter((sp) => sp.kind === 'sus' && sp.box && sp.box.y > DEEP[0] * h && sp.box.y < h * 0.85);
      const dir = r() < 0.5 ? 1 : -1;
      const size = Math.min(60, w * 0.042); // its length: well under the far-off submarine's 150 px
      let tx = w * (0.25 + r() * 0.5);
      let ty = h * (DEEP[0] + 0.05 + r() * 0.1);
      if (red.length) {
        start.target = red[Math.floor(r() * red.length)];
        const b = start.target.box;
        // The lure (0.46 of its length ahead, 0.39 up) a little way off the name's end, level with it.
        tx = dir > 0 ? b.x - 24 - size * 0.46 : b.x + b.w + 24 + size * 0.46;
        ty = b.y + b.h / 2 + size * 0.39;
        start.near = true;
      }
      ty = Math.max(h * DEEP[0], Math.min(ty, h * DEEP[1] - size * 0.3)); // deep, its belly above the counters
      const deep = () => Math.min(h * (DEEP[0] + r() * (DEEP[1] - DEEP[0])), h * DEEP[1] - size * 0.3); // anywhere in its band
      start.a = { dir, size, tx, ty, x0: dir > 0 ? -size * 2 : w + size * 2, yIn: deep(), yOut: deep() };
      sound('angler');
    } else if (kind === 'chest') {
      // On the floor between the counters (bottom left) and the mixer (bottom right), never under them.
      start.c = { x: w * (0.32 + r() * 0.34), y: h * 0.94, size: Math.min(72, w * 0.05) };
      start.stage = 0;
    } else if (kind === 'turtle') {
      start.p = { dir: r() < 0.5 ? 1 : -1, dur: 46, pad: 80, y0: h * (0.35 + r() * 0.25), dy: h * (r() - 0.5) * 0.1, bob: 8, ph: r() * TAU };
      sound('turtle');
    } else if (kind === 'periscope') {
      // It crosses the whole width and raises the mast mid-screen, between the top-left text and the
      // top-right controls, so the mast is never hidden behind them.
      start.s = { dir: r() < 0.5 ? 1 : -1, len: Math.min(150, w * 0.1), dropIn: h * (0.12 + r() * 0.12), dropOut: h * (0.12 + r() * 0.12) };
      start.pinged = false;
    } else if (kind === 'ship') {
      const kinds = Object.keys(SHIPS);
      const sk = kinds[Math.floor(r() * kinds.length)];
      const spec = SHIPS[sk];
      const len = Math.min(spec.len[0], w * spec.len[1]);
      start.ship = { kind: sk, len };
      // Along the surface: only its side and speed vary; it always rides the waterline.
      start.p = { dir: r() < 0.5 ? 1 : -1, dur: spec.dur * (0.85 + r() * 0.3), pad: len * 0.75, y0: 0, dy: 0, bob: 0, ph: 0 };
      sound('ship', { kind: sk });
    } else if (kind === 'bear') {
      // A floe drifting in from one side with a bear on it; it crosses slowly, the bear pacing and
      // stopping to sniff, and carries on out of the other side.
      const fw = Math.min(260, w * 0.18);
      start.floe = { w: fw, up: 10 + r() * 4, down: 26 + r() * 16, jag: Array.from({ length: 11 }, () => r() * 4) };
      start.bear = { size: Math.min(80, fw * 0.36), at: (r() - 0.5) * 0.3, dir: 1, walk: 0, sniff: 0, plan: 0 };
      // It drifts with the rest of the ice: the same way, at the same slow pace.
      start.p = { dir: 1, dur: (w + fw * 1.2) / ICE_DRIFT, pad: fw * 0.6, y0: 0, dy: 0, bob: 0, ph: 0 };
      start.bear.dir = r() < 0.7 ? start.p.dir : -start.p.dir;
      sound('bear');
    } else if (kind === 'lighthouse') {
      start.from = r() < 0.5 ? 1 : -1;
      sound('lighthouse');
    } else return false;
    egg = start;
    return true;
  }

  function drawOcean(ctx, e, t, now, w, h, sparks, tod) {
    const night = 1 - (tod?.day ?? 1) > 0.5;
    const spr = (c, rad, x, y, a) => {
      ctx.globalAlpha = a;
      ctx.drawImage(glowSprite(c, rad), x - rad, y - rad, rad * 2, rad * 2);
      ctx.globalAlpha = 1;
    };
    const fadeOf = (k) => Math.min(1, k * 12, (1 - k) * 12);
    if (e.kind === 'bottle') {
      const c = crossAt(e.p, t, w);
      const f = fadeOf(c.k);
      ctx.globalAlpha = f;
      const len = 46;
      // It rides the waves: sitting low in the water at the waterline, tilting with the slope.
      const wx = tod?.wx;
      const sy = surfaceY(c.x, now, h, wx);
      const slope = (surfaceY(c.x + 8, now, h, wx) - surfaceY(c.x - 8, now, h, wx)) / 16;
      c.y = sy + 2;
      bottle(ctx, c.x, c.y, Math.atan(slope) + Math.sin(t * 0.9 + e.p.ph) * 0.05, len, night);
      e.hit = [{ x0: c.x - len * 0.6, x1: c.x + len * 0.6, y0: c.y - 16, y1: c.y + 16 }];
      // The message, as if read through the glass: the domain in a hand-written style, underneath.
      ctx.globalAlpha = f * 0.75;
      ctx.font = 'italic 13px Georgia, "Times New Roman", serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillStyle = night ? '#b9c9c0' : '#f1e8cf';
      ctx.fillText(`“${e.note}”`, c.x, c.y + 18);
      ctx.textAlign = 'start';
      ctx.globalAlpha = 1;
      return c.done;
    }
    if (e.kind === 'jelly') {
      const life = 34;
      const k = t / life;
      // It rises in pulses: each contraction pushes it up, then it coasts.
      const ph = (t / 1.8) % 1;
      const pulse = ph < 0.3 ? Math.sin((ph / 0.3) * Math.PI) : 0;
      const rise = (Math.floor(t / 1.8) + Math.min(1, ph / 0.45)) / (life / 1.8);
      const y = e.j.y0 + (e.j.y1 - e.j.y0) * Math.min(1, rise);
      const x = e.j.x + e.j.drift * k + Math.sin(t * 0.3) * 8;
      ctx.globalAlpha = Math.min(1, t / 3, (life - t) / 3);
      jelly(ctx, x, y, e.j.size, pulse, now, night, (c, rad, sx, sy, a) => spr(c, rad, sx, sy, a * Math.min(1, t / 3, (life - t) / 3)));
      ctx.globalAlpha = 1;
      return t > life;
    }
    if (e.kind === 'fish') {
      const c = crossAt(e.p, t, w);
      const boxes = sparks.filter((sp) => sp.box).map((sp) => sp.box); // every name, red ones too
      const f = fadeOf(c.k);
      for (const fi of e.fish) {
        const wig = Math.sin(t * 2 + fi.p);
        let x = c.x + fi.u * e.p.dir + wig * 6;
        let y = c.y + fi.v + Math.cos(t * 1.3 + fi.p) * 6;
        const { dx, dy } = partAround(x, y, boxes, 26);
        x += dx;
        y += dy;
        const ang = (e.p.dir > 0 ? 0 : Math.PI) + Math.atan2(dy * 0.1 + wig * 2, 60) * e.p.dir;
        const kind = { tropical: 'jack', polar: 'capelin' }[tod?.sea] ?? 'herring'; // the local silver fish
        drawSwimmer(ctx, kind, x, y, ang, e.p.dir < 0, fi.len * 1.3, t * 12 + fi.p, f * (night ? 0.45 : 0.9));
      }
      ctx.globalAlpha = 1;
      return c.done;
    }
    if (e.kind === 'angler') {
      const { dir, size, x0 } = e.a;
      // Names rise in the ocean, so it follows its red name while it is on screen, gliding after it.
      const tg = e.target;
      // ... only while the name is still down in the deep; once it rises out, it lets it go.
      if (tg?.box && !tg.gone && t < 17 && tg.box.y > h * DEEP[0]) {
        const b = tg.box;
        const wantX = dir > 0 ? b.x - 24 - size * 0.46 : b.x + b.w + 24 + size * 0.46;
        const wantY = Math.max(h * DEEP[0], Math.min(b.y + b.h / 2 + size * 0.39, h * DEEP[1] - size * 0.3));
        const f = Math.min(1, Math.max(0, t - (e.followT ?? t)) * 1.2);
        e.a.tx += (wantX - e.a.tx) * f;
        e.a.ty += (wantY - e.a.ty) * f;
      }
      e.followT = t;
      const { tx, ty } = e.a;
      const ease = (k) => k * k * (3 - 2 * k);
      const IN = 7;
      const HOLD = 10;
      const OUT = 12; // across the rest of the screen, unhurried
      let x;
      if (t < IN) x = x0 + (tx - x0) * ease(t / IN);
      else if (t < IN + HOLD) x = tx;
      else {
        // It swims on, forward, out the far side: easing back up to speed.
        const x1 = dir > 0 ? w + size * 2 : -size * 2;
        const u = Math.min(1, (t - IN - HOLD) / OUT);
        x = tx + (x1 - tx) * u * u;
      }
      // How hard it swims follows its speed, and the tail beats faster. It holds its depth: no bobbing;
      // it changes depth only by gliding after its name. While it hovers, a slow beat keeps it in place.
      const dt = Math.min(0.1, Math.max(0, t - (e.lastT ?? t)));
      const speed = e.lastX === undefined ? 0 : Math.abs(x - e.lastX) / Math.max(dt, 1e-3);
      e.lastT = t;
      e.lastX = x;
      e.swim = (e.swim ?? 0) + (Math.min(1, speed / (size * 0.9)) - (e.swim ?? 0)) * Math.min(1, dt * 3);
      e.ph = (e.ph ?? 0) + dt * TAU * (0.5 + 1.6 * e.swim);
      // In at one depth, gliding to its place; out at another depth: all within its deep band.
      let y = ty;
      if (t < IN) y = e.a.yIn + (ty - e.a.yIn) * ease(t / IN);
      else if (t >= IN + HOLD) y = ty + (e.a.yOut - ty) * ease(Math.min(1, (t - IN - HOLD) / OUT));
      ctx.globalAlpha = Math.min(1, t / 2, (IN + HOLD + OUT - t) / 2);
      angler(ctx, x, y, dir, size, now, spr, e.ph, e.swim);
      ctx.globalAlpha = 1;
      return t > IN + HOLD + OUT;
    }
    if (e.kind === 'chest') {
      const { x, y, size } = e.c;
      e.hit = [{ x0: x - size * 0.75, x1: x + size * 0.75, y0: y - size, y1: y + size * 0.25 }];
      const a = envelope(t, 2, 9, 2);
      const open = t < 3 ? 0 : t < 5 ? (t - 3) / 2 : t < 9 ? 1 : t < 10.5 ? 1 - (t - 9) / 1.5 : 0;
      if (e.stage === 0 && t > 3) {
        e.stage = 1;
        sound('chest', { part: 'creak' });
      }
      if (e.stage === 1 && t > 4.6) {
        e.stage = 2;
        sound('chest', { part: 'lock' });
      }
      ctx.globalAlpha = a;
      // The lock rises out of the open chest, glowing, then sinks back as the lid closes.
      const lift = Math.min(1, Math.max(0, open * 1.4 - 0.4));
      const ly = y - size * 0.4 - lift * size * 0.55;
      if (lift > 0) {
        spr('#ffd77a', size * 0.9, x, ly, 0.55 * lift * a);
        goldLock(ctx, x, ly, size * 0.42, lift * a);
      }
      ctx.globalAlpha = a;
      chest(ctx, x, y, size, open, night);
      // A few bubbles escape as it opens.
      if (t > 3 && t < 8) {
        ctx.fillStyle = 'rgba(200, 235, 245, 0.6)';
        for (let i = 0; i < 5; i++) {
          const u = (t - 3 - i * 0.4) / 3;
          if (u < 0 || u > 1) continue;
          ctx.globalAlpha = a * (1 - u);
          ctx.beginPath();
          ctx.arc(x + Math.sin(i * 2.3 + u * 6) * 8, y - size * 0.4 - u * size * 2.4, 1.5 + i * 0.4, 0, TAU);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
      return t > 13;
    }
    if (e.kind === 'turtle') {
      const c = crossAt(e.p, t, w);
      ctx.globalAlpha = fadeOf(c.k) * (night ? 0.75 : 1);
      turtle(ctx, c.x, c.y, e.p.dir, Math.min(110, w * 0.075), Math.sin(t * 1.3), night);
      ctx.globalAlpha = 1;
      return c.done;
    }
    if (e.kind === 'periscope') {
      const p = periscopeAt(t);
      const { dir, len } = e.s;
      const pad = len * 0.6;
      const span = w + 2 * pad;
      const x = dir > 0 ? -pad + p.across * span : w + pad - p.across * span;
      const top = h * SURFACE + 40 + len * 0.2; // periscope depth: the sail kept under even a storm's troughs
      const drop = p.across < 0.5 ? e.s.dropIn : e.s.dropOut; // how deep it comes in, and how deep it leaves
      const y = top + p.depth * drop;
      const pitch = Math.atan((p.slope * drop) / span) * dir; // bow up while climbing, down while diving
      const sailTop = y - (len / 200) * 31;
      // The mast's head rises clear of the waves: 18 px above the waterline over the sail at full height.
      const mx = x + dir * 40 * (len / 200);
      const sea = surfaceY(mx, now, h, tod?.wx);
      const mastTop = sailTop - (sailTop - (sea - 18)) * p.mast;
      e.hit = [{ x0: x - len * 0.55, x1: x + len * 0.55, y0: Math.min(mastTop, y - len * 0.2), y1: y + len * 0.12 }];
      if (!e.pinged && p.mast > 0.95) {
        e.pinged = true;
        sound('periscope');
      }
      // Prop wash: bubbles from the propeller above wakeKnots, more and thrown harder the faster it
      // goes; none as it slows below that. Each drifts in the still water, slows, rises and fades.
      const dt = Math.min(0.1, Math.max(0, t - (e.lastT ?? t)));
      e.lastT = t;
      e.bubbles ??= [];
      const k = len / 200;
      const px = x - dir * 101 * k * Math.cos(pitch);
      const py = y - dir * 101 * k * Math.sin(pitch);
      const over = p.done ? 0 : Math.max(0, p.knots - SUB.wakeKnots); // gone off screen: no more wash
      e.owed = (e.owed ?? 0) + over * 4 * dt; // bubbles per second: 4 per knot over the threshold
      const throwV = over * 5; // px/s, backward from the prop
      while (e.owed >= 1) {
        e.owed -= 1;
        e.bubbles.push({ x: px + (random() - 0.5) * 3, y: py + (random() - 0.5) * 5, vx: -dir * throwV * (0.6 + random() * 0.6), vy: (random() - 0.5) * 12, age: 0, life: 2.2 + random() * 1.8, r: 0.6 + random() * 1.2 });
      }
      for (const b of e.bubbles) {
        b.age += dt;
        const drag = Math.exp(-2 * dt);
        b.vx *= drag;
        b.vy = b.vy * drag - 14 * dt; // buoyant: they drift upward as the throw dies
        b.x += b.vx * dt;
        b.y += b.vy * dt;
      }
      e.bubbles = e.bubbles.filter((b) => b.age < b.life);
      const haze = 0.25 + 0.55 * p.depth;
      ctx.fillStyle = night ? 'rgba(150, 190, 210, 1)' : 'rgba(210, 240, 250, 1)';
      for (const b of e.bubbles) {
        ctx.globalAlpha = (1 - b.age / b.life) * 0.55 * (1 - haze * 0.6);
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.r * (1 + b.age * 0.35), 0, TAU);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      submarine(ctx, x, y, dir, len, mastTop, p.look, 1 - 0.45 * p.depth, haze, seaWater(tod, night), pitch);
      // Where the mast breaks the surface: a little white water round it, and rings spreading away.
      if (mastTop < sea - 2) {
        const up = Math.min(1, (sea - mastTop) / 18);
        ctx.strokeStyle = `rgba(240, 250, 252, ${0.75 * up})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.ellipse(mx, sea, 6 + 2 * Math.sin(t * 3), 1.8, 0, 0, TAU);
        ctx.stroke();
        for (let i = 0; i < 2; i++) {
          const v = (t * 0.6 + i * 0.5) % 1;
          ctx.globalAlpha = (1 - v) * 0.5 * up;
          ctx.beginPath();
          ctx.ellipse(mx, sea, 8 + v * 30, 1.5 + v * 3, 0, 0, TAU);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }
      return p.done && !e.bubbles.length;
    }
    if (e.kind === 'bear') {
      const c = crossAt(e.p, t, w);
      const { floe: fl, bear: b } = e;
      const wx = tod?.wx;
      // The floe rides the swell as one piece: heaving with the water under its middle, tilting
      // with the slope across it.
      const sl = surfaceY(c.x - fl.w * 0.4, now, h, wx);
      const sr = surfaceY(c.x + fl.w * 0.4, now, h, wx);
      const sea = (sl + sr) / 2;
      const tilt = Math.atan2(sr - sl, fl.w * 0.8) * 0.7;
      e.hit = [{ x0: c.x - fl.w * 0.5, x1: c.x + fl.w * 0.5, y0: sea - fl.up - b.size * 0.75, y1: sea + 10 }];
      ctx.save();
      ctx.translate(c.x, sea);
      ctx.rotate(tilt);
      const n = fl.jag.length - 1;
      const xs = (i) => -fl.w / 2 + (fl.w * i) / n;
      const edge = (i) => Math.sin((Math.PI * i) / n) ** 0.4;
      // Below the waterline: pale green-blue ice, fading with depth.
      const under = ctx.createLinearGradient(0, 0, 0, fl.down);
      under.addColorStop(0, night ? 'rgba(70, 110, 125, 0.8)' : 'rgba(185, 235, 240, 0.8)');
      under.addColorStop(1, night ? 'rgba(30, 55, 70, 0.3)' : 'rgba(110, 185, 205, 0.35)');
      ctx.fillStyle = under;
      ctx.beginPath();
      ctx.moveTo(xs(0), 0);
      for (let i = 0; i <= n; i++) ctx.lineTo(xs(i), fl.down * edge(i) * (0.7 + fl.jag[(i + 4) % (n + 1)] / 10));
      ctx.lineTo(xs(n), 0);
      ctx.fill();
      // Above: the slab, snow on top, its broken side face shaded blue.
      const topAt = (i) => -fl.up * edge(i) - fl.jag[i] * 0.4 * edge(i);
      ctx.fillStyle = night ? '#4d6272' : '#b9dbe8';
      ctx.beginPath();
      ctx.moveTo(xs(0), 0);
      for (let i = 0; i <= n; i++) ctx.lineTo(xs(i), topAt(i));
      ctx.lineTo(xs(n), 0);
      ctx.fill();
      ctx.fillStyle = night ? '#8193a0' : '#f8fcff';
      ctx.beginPath();
      ctx.moveTo(xs(0), topAt(0));
      for (let i = 0; i <= n; i++) ctx.lineTo(xs(i), topAt(i));
      for (let i = n; i >= 0; i--) ctx.lineTo(xs(i), topAt(i) + 2.5 * edge(i));
      ctx.fill();
      ctx.strokeStyle = night ? 'rgba(150, 175, 190, 0.4)' : 'rgba(240, 250, 252, 0.8)'; // water lapping its edge
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(xs(0) - 4, 0.5);
      ctx.lineTo(xs(n) + 4, 0.5);
      ctx.stroke();
      // The bear paces up and down the floe, stops, and sniffs at the ice.
      const dt = Math.min(0.1, Math.max(0, t - (e.lastT ?? t)));
      e.lastT = t;
      if (t > b.plan) {
        b.moving = !b.moving;
        b.plan = t + (b.moving ? 3 + random() * 4 : 2 + random() * 4);
        if (b.moving && random() < 0.5) b.dir = -b.dir;
      }
      const lim = 0.5 - b.size / fl.w / 2 - 0.04;
      if (b.moving) {
        b.at += (b.dir * dt * b.size * 0.25) / fl.w;
        if (Math.abs(b.at) > lim) {
          b.at = Math.sign(b.at) * lim;
          b.dir = -b.dir;
        }
        b.walk += dt * 4;
      }
      b.sniff += ((b.moving ? 0 : 1) - b.sniff) * Math.min(1, dt * 1.5);
      const bi = (b.at + 0.5) * n;
      const by = topAt(Math.round(bi)) + 1;
      polarBear(ctx, b.at * fl.w, by, b.dir, b.size, b.walk, b.moving, b.sniff, night);
      ctx.restore();
      return c.done;
    }
    if (e.kind === 'ship') {
      const c = crossAt(e.p, t, w);
      const { kind: sk, len } = e.ship;
      const wx = tod?.wx;
      // It rides the waves: heave from the water under it, pitch from bow to stern; a longer ship
      // spans more waves, so it moves less.
      const half = len / 2;
      const sb = surfaceY(c.x + half * e.p.dir, now, h, wx);
      const ss = surfaceY(c.x - half * e.p.dir, now, h, wx);
      const sm = surfaceY(c.x, now, h, wx);
      const y = (sb + ss + 2 * sm) / 4 + 2;
      const tilt = Math.atan((sb - ss) / len) * e.p.dir * 0.8;
      // The wake: white water off the stern at the surface, and prop wash under it, fading behind.
      const dt = Math.min(0.1, Math.max(0, t - (e.lastT ?? t)));
      e.lastT = t;
      e.wash ??= [];
      e.owed = (e.owed ?? 0) + dt * (SHIPS[sk].knots - 5) * 3;
      const sx = c.x - e.p.dir * half * 0.98;
      while (e.owed >= 1) {
        e.owed -= 1;
        e.wash.push({ x: sx, y: y + 2 + random() * 6, vx: -e.p.dir * (10 + random() * 20), vy: (random() - 0.3) * 6, age: 0, life: 2 + random() * 2.5, r: 0.7 + random() });
      }
      for (const b of e.wash) {
        b.age += dt;
        b.vx *= Math.exp(-1.5 * dt);
        b.vy = b.vy * Math.exp(-1.5 * dt) - 6 * dt;
        b.x += b.vx * dt;
        b.y = Math.max(surfaceY(b.x, now, h, wx) + 1, b.y + b.vy * dt);
      }
      e.wash = e.wash.filter((b) => b.age < b.life);
      ctx.fillStyle = night ? 'rgba(170, 200, 215, 1)' : 'rgba(235, 248, 252, 1)';
      for (const b of e.wash) {
        ctx.globalAlpha = (1 - b.age / b.life) * 0.6;
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.r * (1 + b.age * 0.4), 0, TAU);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      ship(ctx, c.x, y, e.p.dir, sk, len, tilt, night, seaWater(tod, night));
      e.hit = [{ x0: c.x - half, x1: c.x + half, y0: y - len * 0.5, y1: y + len * 0.08 }]; // where a click finds it
      // Foam where the bow cuts the water.
      const bx = c.x + e.p.dir * half * 0.96;
      ctx.strokeStyle = 'rgba(240, 250, 252, 0.6)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(bx, sb + 1);
      ctx.quadraticCurveTo(bx - e.p.dir * 8, sb - 2, bx - e.p.dir * 18, sb + 1);
      ctx.stroke();
      return c.done && !e.wash.length;
    }
    if (e.kind === 'lighthouse') {
      // Three sweeps of a distant beam across the surface above, and the faint light it sends down.
      const SWEEP = 5.5;
      const n = Math.floor(t / SWEEP);
      const k = (t % SWEEP) / SWEEP;
      const x = e.from > 0 ? -w * 0.2 + k * w * 1.4 : w * 1.2 - k * w * 1.4;
      const a = Math.sin(k * Math.PI) * 0.7;
      const g = ctx.createRadialGradient(x, 0, 0, x, 0, w * 0.22);
      g.addColorStop(0, `rgba(255, 244, 210, ${0.5 * a})`);
      g.addColorStop(0.4, `rgba(220, 230, 210, ${0.16 * a})`);
      g.addColorStop(1, 'rgba(200, 220, 210, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - w * 0.22, 0, w * 0.44, h * 0.3);
      return n >= 3;
    }
    return true;
  }

  function drawSpace(ctx, e, t, now, w, h, sparks, scene) {
    const spr = (c, rad, x, y, a) => {
      ctx.globalAlpha = a;
      ctx.drawImage(glowSprite(c, rad), x - rad, y - rad, rad * 2, rad * 2);
      ctx.globalAlpha = 1;
    };
    if (e.kind === 'astronaut' || e.kind === 'satellite' || e.kind === 'station' || e.kind === 'probe') {
      const c = crossAt(e.p, t, w);
      const fade = Math.min(1, c.k * 12, (1 - c.k) * 12);
      const R = { astronaut: 32, satellite: 55, station: 110, probe: 55 }[e.kind];
      e.hit = [{ x0: c.x - R, x1: c.x + R, y0: c.y - R * 0.6, y1: c.y + R * 0.6 }];
      ctx.globalAlpha = fade;
      if (e.kind === 'astronaut') {
        spr('#cfd9ff', 26, c.x, c.y, 0.18 * fade);
        ctx.globalAlpha = fade;
        astronaut(ctx, c.x, c.y, t * e.p.spin, 1.1);
      } else if (e.kind === 'satellite') satellite(ctx, c.x, c.y, -0.3 * e.p.dir, now, spr);
      else if (e.kind === 'station') station(ctx, c.x, c.y, now, spr);
      else {
        probe(ctx, c.x, c.y, 0.2 * Math.sin(t * 0.2), 1.1);
        // Halfway, it plays back a note from its golden record: rings spread from the dish.
        if (!e.sent && c.k > 0.45) {
          e.sent = t;
          sound('probe');
        }
        if (e.sent) {
          const u = t - e.sent;
          for (let i = 0; i < 3; i++) {
            const v = u - i * 0.5;
            if (v < 0 || v > 2.5) continue;
            ctx.globalAlpha = (1 - v / 2.5) * 0.5 * fade;
            ctx.strokeStyle = '#ffe2a0';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.arc(c.x, c.y - 7, 8 + v * 30, 0, TAU);
            ctx.stroke();
          }
        }
      }
      ctx.globalAlpha = 1;
      return c.done;
    }
    if (e.kind === 'flare') {
      const a = envelope(t, 1.4, 0.8, 5);
      const g = ctx.createRadialGradient(e.from.x, e.from.y, 0, e.from.x, e.from.y, w * 0.9);
      g.addColorStop(0, `rgba(255, 220, 150, ${0.55 * a})`);
      g.addColorStop(0.4, `rgba(255, 204, 130, ${0.2 * a})`);
      g.addColorStop(1, 'rgba(255, 196, 120, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      return t > 7.2;
    }
    if (e.kind === 'padlock') {
      const { draw, hold, fade } = PADLOCK_S;
      const { x, y, size } = e.lock;
      e.hit = [{ x0: x - 10, x1: x + size + 10, y0: y - 10, y1: y + size * 1.1 + 10 }];
      const at = ([u, v]) => [x + u * size, y + v * size];
      const shown = (t / draw) * PADLOCK.lines.length;
      const a = t < draw + hold ? 1 : Math.max(0, 1 - (t - draw - hold) / fade);
      PADLOCK.stars.forEach((st) => {
        const [sx, sy] = at(st);
        spr('#dfe7ff', 6, sx, sy, 0.9 * a * Math.min(1, t * 2));
      });
      ctx.strokeStyle = '#b9c7ef';
      ctx.lineWidth = 1;
      PADLOCK.lines.forEach(([i, j], n) => {
        const k = Math.min(1, Math.max(0, shown - n));
        if (k <= 0) return;
        if (n > e.played) {
          e.played = n;
          sound('padlock', { n, of: PADLOCK.lines.length });
        }
        const [x1, y1] = at(PADLOCK.stars[i]);
        const [x2, y2] = at(PADLOCK.stars[j]);
        ctx.globalAlpha = 0.5 * a;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x1 + (x2 - x1) * k, y1 + (y2 - y1) * k);
        ctx.stroke();
      });
      ctx.globalAlpha = 1;
      return t > draw + hold + fade;
    }
    if (e.kind === 'blackhole') {
      const life = 18;
      const a = envelope(t, 3, life - 6, 3);
      const { R } = e.hole;
      const x = e.hole.x + e.hole.vx * t;
      const y = e.hole.y;
      const big = R * HOLE.reach;
      e.cache ??= {};
      drawLens(ctx, e.cache, x, y, R, a, t);
      // What the hole has swallowed so far, for the scene: a comet whose head gets this close is gone.
      scene.sink = { x, y, r: lensMap(R * 1.2, R, t).src };
      // Ordinary names close by are drawn in and swept round a little, but never into the shadow;
      // red names are never touched.
      for (const s of sparks) {
        if (s.kind === 'sus' || !s.box) continue;
        const dx = s.box.x + s.box.w / 2 - x - (s.bend?.dx ?? 0);
        const dy = s.box.y + s.box.h / 2 - y - (s.bend?.dy ?? 0);
        const d = Math.hypot(dx, dy);
        if (d < big && d > R * 1.8) {
          const taper = (1 - (d / big) ** 2) ** 2;
          const pull = Math.min((a * R * R * 1.4 * taper) / d, d - R * 1.8);
          const sweep = (a * R * R * 0.8 * taper) / d;
          s.bend = { dx: (-dx / d) * pull + (-dy / d) * sweep, dy: (-dy / d) * pull + (dx / d) * sweep };
        } else delete s.bend;
      }
      const done = t > life;
      if (done) delete scene.sink;
      if (done) for (const s of sparks) delete s.bend;
      return done;
    }
    if (e.kind === 'morse') {
      // A pulsar flashing in time with its ticks.
      const total = e.steps.reduce((acc, [, d]) => acc + d, 0);
      const on = morseOn(e.steps, t - 0.6);
      spr('#e6f0ff', on ? 14 : 4, e.at.x, e.at.y, on ? 0.95 : 0.4 * envelope(t, 0.6, total + 1, 1));
      return t > total + 2.2;
    }
    return true;
  }

  function drawUfoEgg(ctx, e, t, now) {
    if (e.mode === 'beam') {
      const u = ufoBeamAt(e.p, t, e.w);
      const s = e.target;
      if (u.phase === 'hover' && !e.beeped) {
        e.beeped = true;
        sound('beam');
      }
      if (u.phase === 'lift' || (u.phase === 'out' && !s.gone)) {
        const k = Math.min(1, u.beam ?? 1);
        const top = u.y + 6;
        const bottom = (s.box?.y ?? u.y + 120) + 16;
        const beam = ctx.createLinearGradient(0, top, 0, bottom);
        beam.addColorStop(0, 'rgba(160, 255, 220, 0.32)');
        beam.addColorStop(1, 'rgba(160, 255, 220, 0.04)');
        ctx.globalAlpha = Math.sin(Math.PI * Math.min(1, k * 1.05));
        ctx.fillStyle = beam;
        ctx.beginPath();
        ctx.moveTo(u.x - 10, top);
        ctx.lineTo(u.x + 10, top);
        ctx.lineTo(u.x + 44, bottom);
        ctx.lineTo(u.x - 44, bottom);
        ctx.fill();
        ctx.globalAlpha = 1;
        if (!s.gone) s.lift = { x: u.x, y: top, k }; // the field draws the name rising and fading
        if (k >= 1) s.gone = true;
      }
      saucer(ctx, u.x, u.y, u.tilt, now, glowSprite);
      e.hit = [{ x0: u.x - 45, x1: u.x + 45, y0: u.y - 25, y1: u.y + 20 }];
      return u.done;
    }
    const a = ufoAt(e.p, t, e.w);
    saucer(ctx, a.x, a.y, a.tilt, now, glowSprite);
    e.hit = [{ x0: a.x - 45, x1: a.x + 45, y0: a.y - 25, y1: a.y + 20 }];
    if (e.mode !== 'pair') return a.done;
    const b = ufoAt(e.q, Math.max(0, t - 0.9), e.w); // the second one chases
    saucer(ctx, b.x, b.y, b.tilt, now, glowSprite);
    e.hit.push({ x0: b.x - 45, x1: b.x + 45, y0: b.y - 25, y1: b.y + 20 });
    return a.done && b.done;
  }

  function drawStar(ctx, e, t) {
    let done = true;
    for (const p of e.stars) {
      const s = starAt(p, t - (p.delay ?? 0));
      if (t < (p.delay ?? 0)) {
        done = false;
        continue;
      }
      if (!s.done) done = false;
      const tail = 120;
      const tx = s.x - Math.cos(p.ang) * tail;
      const ty = s.y - Math.sin(p.ang) * tail;
      const g = ctx.createLinearGradient(tx, ty, s.x, s.y);
      g.addColorStop(0, 'rgba(255, 255, 255, 0)');
      g.addColorStop(1, `rgba(255, 250, 235, ${0.9 * s.fade})`);
      ctx.strokeStyle = g;
      ctx.lineWidth = 1.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(s.x, s.y);
      ctx.stroke();
      ctx.globalAlpha = s.fade;
      ctx.drawImage(glowSprite('#fffbe8', 6), s.x - 6, s.y - 6, 12, 12);
      ctx.globalAlpha = 1;
    }
    return done;
  }

  function drawMerkle(ctx, e, t) {
    // Leaves follow their names as they drift; parents are recomputed from them every frame.
    const leaves = e.leaves.map((s) => ({ x: (s.box?.x ?? 0) + 4, y: (s.box?.y ?? 0) - 4 }));
    const levels = merkleLevels(leaves);
    const shown = t / MERKLE_STEP_S; // levels revealed so far, fractional
    const end = (levels.length - 1) * MERKLE_STEP_S + MERKLE_HOLD_S;
    const fade = t < end ? 1 : Math.max(0, 1 - (t - end) / MERKLE_FADE_S);
    const level = Math.min(levels.length - 1, Math.floor(shown));
    if (level > e.played) {
      e.played = level;
      sound('merkle', { level, top: levels.length - 1 });
    }
    ctx.lineWidth = 1;
    ctx.font = '9px ui-monospace, monospace';
    ctx.textAlign = 'left';
    let hash = 0;
    for (let l = 1; l < levels.length; l++) {
      const grow = Math.min(1, Math.max(0, shown - (l - 1)));
      if (grow <= 0) break;
      levels[l].forEach((p, i) => {
        const kids = [levels[l - 1][i * 2], levels[l - 1][i * 2 + 1]];
        ctx.globalAlpha = 0.55 * fade;
        ctx.strokeStyle = '#b9c7e6';
        ctx.beginPath();
        for (const c of kids) {
          ctx.moveTo(c.x, c.y);
          ctx.lineTo(c.x + (p.x - c.x) * grow, c.y + (p.y - c.y) * grow);
        }
        ctx.stroke();
        if (grow >= 1) {
          const root = l === levels.length - 1;
          ctx.globalAlpha = fade;
          ctx.drawImage(glowSprite(root ? '#ffe7a3' : '#b9c7e6', root ? 22 : 9), p.x - (root ? 22 : 9), p.y - (root ? 22 : 9), root ? 44 : 18, root ? 44 : 18);
          ctx.fillStyle = root ? '#fff3cf' : '#dfe7f7';
          ctx.globalAlpha = 0.8 * fade;
          ctx.fillText(root ? 'root' : e.hashes[hash], p.x + (root ? 26 : 12), p.y + 3); // beside the node, clear of its glow
        }
        hash++;
      });
    }
    ctx.textAlign = 'start';
    ctx.globalAlpha = 1;
    return t > end + MERKLE_FADE_S;
  }

  return {
    get active() {
      return egg !== null;
    },
    get kind() {
      return egg?.kind ?? null;
    },
    play,
    // Is (x, y) on something that answers a click? (A passing ship.)
    over(x, y) {
      return !!egg?.hit?.some((b) => x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1);
    },
    // A click on an egg makes its sound: a ship's horn, a polar bear's roar, a whale's call, and so on
    // (not more than once every 2.5 s, so it can't be spammed).
    click(x, y, now) {
      if (!this.over(x, y) || now - (egg.clicked ?? -1e9) < 2500) return false;
      egg.clicked = now;
      sound(egg.kind, { click: true, kind: egg.ship?.kind, part: 'lock', n: PADLOCK.lines.length - 1, of: PADLOCK.lines.length });
      return true;
    },
    clear(sparks = []) {
      if (egg?.target) delete egg.target.lift;
      for (const s of sparks) delete s.bend;
      egg = null;
    },
    // Called each frame after the scene's background, before the names.
    draw(ctx, w, h, now, tod, sparks = [], scene = {}) {
      if (!egg) return;
      if (tod && !fitsSea(egg.kind, tod.sea)) return this.clear(sparks); // the sea was switched under it
      const t = (now - egg.t0) / 1000;
      ctx.save();
      let done;
      if (egg.kind === 'ufo') done = drawUfoEgg(ctx, egg, t, now);
      else if (egg.kind === 'star') done = drawStar(ctx, egg, t);
      else if (egg.kind === 'santa') {
        const c = crossAt(egg.p, t, w);
        const fade = Math.min(1, c.k * 12, (1 - c.k) * 12);
        ctx.globalAlpha = fade;
        drawSanta(ctx, c.x, c.y, egg.p.dir, egg.len, t, 1 - (tod?.day ?? 1), glowSprite, egg.helmet);
        ctx.globalAlpha = 1;
        const L = egg.len;
        const back = c.x - egg.p.dir * L * SANTA_BACK;
        const front = c.x + egg.p.dir * L * (1 - SANTA_BACK);
        egg.hit = [{ x0: Math.min(back, front), x1: Math.max(back, front), y0: c.y - L * 0.13, y1: c.y + L * 0.08 }];
        // As he passes the middle of the sky he calls out, unasked.
        if (!egg.ho && Math.abs(c.x - w / 2) < w * 0.08) {
          egg.ho = true;
          sound('santa', { part: 'ho' });
        }
        done = c.done;
      }
      else if (egg.kind === 'whale') {
        const p = whaleAt(egg.p, t, w);
        drawWhale(ctx, p.x, p.y, p.pitch, egg.p.dir, egg.p.len, now, 1 - (tod?.day ?? 1), (c, r, sx, sy, a) => {
          ctx.globalAlpha = a;
          ctx.drawImage(glowSprite(c, r), sx - r, sy - r, r * 2, r * 2);
          ctx.globalAlpha = 1;
        });
        egg.hit = [{ x0: p.x - egg.p.len * 0.5, x1: p.x + egg.p.len * 0.5, y0: p.y - egg.p.len * 0.2, y1: p.y + egg.p.len * 0.2 }];
        done = p.done;
      } else if (egg.kind === 'merkle') done = drawMerkle(ctx, egg, t);
      else if (WILD.has(egg.kind)) done = drawWild(ctx, egg, t, now, w, h, tod, scene, glowSprite);
      else if (egg.kind === 'gust') done = drawGust(ctx, egg, now, w, h, tod, scene, (tod?.wx?.storm ?? 0) * gustAt(now - 250), glowSprite);
      else if (OCEAN.has(egg.kind)) done = drawOcean(ctx, egg, t, now, w, h, sparks, tod);
      else done = drawSpace(ctx, egg, t, now, w, h, sparks, scene);
      ctx.restore();
      if (done) egg = null;
    },
  };
}
