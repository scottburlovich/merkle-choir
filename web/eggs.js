// Easter eggs: rare, quiet moments drawn over a scene's background and under the names, so a red
// (suspicious) name is never covered (proposal G2). Timing and paths are plain functions for node --test;
// createEggs draws them with canvas only, like the scenes.

const TAU = Math.PI * 2;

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
  ocean: { whale: 1 },
  landscape: { star: 1 },
  classic: { merkle: 1 },
};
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
  return { x, y: p.y0 + wob * p.amp, tilt: 0.12 * Math.cos(t * TAU * p.f + p.ph) * p.dir, done: k >= 1 };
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
  return { x, y: p.y0 + Math.sin(t * 0.35) * 14, pitch: Math.cos(t * 0.35) * 0.04, done: k >= 1 };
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

function saucer(ctx, x, y, tilt, now, glowSprite) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(tilt);
  const pulse = 0.55 + 0.45 * Math.sin(now * 0.006);
  ctx.globalAlpha = 0.5 * pulse;
  ctx.drawImage(glowSprite('#7ff5d0', 34), -34, -16, 68, 68);
  ctx.globalAlpha = 0.9;
  ctx.fillStyle = 'rgba(160, 235, 255, 0.55)'; // dome
  ctx.beginPath();
  ctx.ellipse(0, -5, 10, 9, 0, Math.PI, 0);
  ctx.fill();
  const body = ctx.createLinearGradient(0, -6, 0, 6);
  body.addColorStop(0, '#d9dee8');
  body.addColorStop(0.5, '#8d95a6');
  body.addColorStop(1, '#4a5162');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.ellipse(0, 0, 24, 6, 0, 0, TAU);
  ctx.fill();
  for (let i = 0; i < 5; i++) {
    const on = Math.sin(now * 0.008 - i * 1.3) > 0;
    ctx.fillStyle = on ? '#ffe28a' : '#5f5a48';
    ctx.beginPath();
    ctx.arc(-16 + i * 8, 1.5, 1.6, 0, TAU);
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

export function astronaut(ctx, x, y, rot, s) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.scale(s, s);
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(30, 36, 52, 0.9)';
  const suit = '#e6eaf1';
  const limb = (x1, y1, x2, y2) => {
    ctx.lineWidth = 5;
    ctx.strokeStyle = suit;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  };
  ctx.lineCap = 'round';
  limb(-5, -2, -11, 6); // arms
  limb(5, -2, 12, -6);
  limb(-3, 9, -5, 19); // legs
  limb(3, 9, 7, 18);
  ctx.fillStyle = '#c9ced8'; // backpack
  ctx.fillRect(-7, -9, 14, 16);
  ctx.fillStyle = suit;
  ctx.beginPath();
  ctx.roundRect(-6, -7, 12, 17, 4);
  ctx.fill();
  ctx.beginPath(); // helmet
  ctx.arc(0, -11, 6.5, 0, TAU);
  ctx.fill();
  const visor = ctx.createLinearGradient(-4, -14, 4, -8);
  visor.addColorStop(0, '#f6d58a');
  visor.addColorStop(1, '#8a6a2c');
  ctx.fillStyle = visor;
  ctx.beginPath();
  ctx.ellipse(1, -11, 4.2, 3.2, 0, 0, TAU);
  ctx.fill();
  ctx.restore();
}

export function satellite(ctx, x, y, ang, now, sprite) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(ang);
  ctx.fillStyle = '#2b4f86';
  ctx.strokeStyle = '#7fa6d8';
  ctx.lineWidth = 0.6;
  for (const sx of [-1, 1]) {
    ctx.fillRect(sx > 0 ? 7 : -23, -4, 16, 8);
    ctx.beginPath();
    for (let i = 1; i < 4; i++) {
      const gx = (sx > 0 ? 7 : -23) + i * 4;
      ctx.moveTo(gx, -4);
      ctx.lineTo(gx, 4);
    }
    ctx.stroke();
  }
  ctx.fillStyle = '#d8c48a';
  ctx.fillRect(-6, -5, 12, 10);
  ctx.strokeStyle = '#cfd6e2';
  ctx.beginPath();
  ctx.moveTo(0, -5);
  ctx.lineTo(0, -11);
  ctx.stroke();
  ctx.restore();
  if (Math.floor(now / 1200) % 2 === 0 && now % 1200 < 160) sprite('#e9fff4', 6, x, y - 6, 0.9); // the beacon blinks
}

export function station(ctx, x, y, now, sprite) {
  ctx.save();
  ctx.translate(x, y);
  ctx.strokeStyle = '#b9c2d2';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(-62, 0);
  ctx.lineTo(62, 0);
  ctx.stroke();
  for (const px of [-56, -40, 40, 56]) {
    // solar wings, gold-brown
    ctx.fillStyle = '#9c7a3c';
    ctx.fillRect(px - 6, -26, 12, 22);
    ctx.fillRect(px - 6, 4, 12, 22);
    ctx.strokeStyle = 'rgba(40, 30, 10, 0.6)';
    ctx.lineWidth = 0.5;
    ctx.beginPath();
    for (let i = 1; i < 5; i++) {
      ctx.moveTo(px - 6, -26 + i * 4.4);
      ctx.lineTo(px + 6, -26 + i * 4.4);
      ctx.moveTo(px - 6, 4 + i * 4.4);
      ctx.lineTo(px + 6, 4 + i * 4.4);
    }
    ctx.stroke();
  }
  ctx.fillStyle = '#dfe4ec';
  for (const [mx, mw, mh] of [[-18, 26, 8], [10, 22, 7], [-2, 8, 16]]) ctx.fillRect(mx - mw / 2, -mh / 2, mw, mh);
  ctx.fillStyle = '#eef1f6';
  ctx.fillRect(-26, -3, 6, 6);
  ctx.restore();
  // Running lights: white strobe at the ends, green on the side.
  if (now % 1500 < 120) sprite('#ffffff', 7, x - 62, y, 0.95);
  if ((now + 750) % 1500 < 120) sprite('#ffffff', 7, x + 62, y, 0.95);
  sprite('#7dffb0', 5, x + 10, y + 5, 0.5 + 0.4 * Math.sin(now * 0.004));
}

export function probe(ctx, x, y, rot, s) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.scale(s, s);
  ctx.strokeStyle = '#aeb6c4';
  ctx.lineWidth = 0.8;
  ctx.beginPath(); // booms
  ctx.moveTo(0, 2);
  ctx.lineTo(-28, 14);
  ctx.moveTo(0, 2);
  ctx.lineTo(24, 10);
  ctx.moveTo(0, 0);
  ctx.lineTo(0, -30);
  ctx.stroke();
  ctx.fillStyle = '#e8ebf0'; // dish, seen at an angle
  ctx.beginPath();
  ctx.ellipse(0, -6, 13, 5, 0, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#9aa3b2';
  ctx.fillRect(-5, -2, 10, 7);
  ctx.fillStyle = '#e0b24c'; // the golden record
  ctx.beginPath();
  ctx.arc(5, 2, 2.6, 0, TAU);
  ctx.fill();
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

// sound(kind, detail): quiet in-key signatures, played by the engine (G7).
export function createEggs({ glowSprite, sound = () => {}, random = Math.random }) {
  let egg = null;

  function play(kind, now, w, h, { sparks = [], rare = false } = {}) {
    if (egg) return false; // one at a time
    const r = random;
    const start = { kind, t0: now, w, h, rare };
    if (kind === 'ufo') {
      const dir = r() < 0.5 ? 1 : -1;
      // Now and then (S3) a lone saucer takes an ordinary name; red ones are never taken.
      const targets = rare ? [] : sparks.filter((s) => s.kind !== 'sus' && s.box && !s.lift && now - s.born < 3500 && s.box.y > h * 0.3);
      if (targets.length && r() < 0.45) {
        const s = targets[Math.floor(r() * targets.length)];
        Object.assign(start, { mode: 'beam', target: s, p: { dir, tx: s.box.x + 30, hy: Math.max(70, s.box.y - 130) } });
      } else {
        const p = { dir, y0: h * (0.12 + r() * 0.25), dur: UFO_S, amp: 10 + r() * 10, f: 0.4 + r() * 0.3, ph: r() * TAU };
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
      start.p = { dir: r() < 0.5 ? 1 : -1, len, y0: h * (0.55 + r() * 0.15) };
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
      start.p = { dir, dur: 38, pad: 80, y0: h * (0.08 + r() * 0.18), dy: h * 0.06, bob: 0, ph: 0 };
      sound('station');
    } else if (kind === 'probe') {
      const dir = r() < 0.5 ? 1 : -1;
      start.p = { dir, dur: 34, pad: 40, y0: h * (0.18 + r() * 0.3), dy: -h * 0.08, bob: 3, ph: r() * TAU };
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
    } else return false;
    egg = start;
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
      return u.done;
    }
    const a = ufoAt(e.p, t, e.w);
    saucer(ctx, a.x, a.y, a.tilt, now, glowSprite);
    if (e.mode !== 'pair') return a.done;
    const b = ufoAt(e.q, Math.max(0, t - 0.9), e.w); // the second one chases
    saucer(ctx, b.x, b.y, b.tilt, now, glowSprite);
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
    clear(sparks = []) {
      if (egg?.target) delete egg.target.lift;
      for (const s of sparks) delete s.bend;
      egg = null;
    },
    // Called each frame after the scene's background, before the names.
    draw(ctx, w, h, now, tod, sparks = [], scene = {}) {
      if (!egg) return;
      const t = (now - egg.t0) / 1000;
      ctx.save();
      let done;
      if (egg.kind === 'ufo') done = drawUfoEgg(ctx, egg, t, now);
      else if (egg.kind === 'star') done = drawStar(ctx, egg, t);
      else if (egg.kind === 'whale') {
        const p = whaleAt(egg.p, t, w);
        drawWhale(ctx, p.x, p.y, p.pitch, egg.p.dir, egg.p.len, now, 1 - (tod?.day ?? 1), (c, r, sx, sy, a) => {
          ctx.globalAlpha = a;
          ctx.drawImage(glowSprite(c, r), sx - r, sy - r, r * 2, r * 2);
          ctx.globalAlpha = 1;
        });
        done = p.done;
      } else if (egg.kind === 'merkle') done = drawMerkle(ctx, egg, t);
      else done = drawSpace(ctx, egg, t, now, w, h, sparks, scene);
      ctx.restore();
      if (done) egg = null;
    },
  };
}
