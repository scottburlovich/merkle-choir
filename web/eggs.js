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
    } else return false;
    egg = start;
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
    clear() {
      if (egg?.target) delete egg.target.lift;
      egg = null;
    },
    // Called each frame after the scene's background, before the names.
    draw(ctx, w, h, now, tod) {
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
      } else done = drawMerkle(ctx, egg, t);
      ctx.restore();
      if (done) egg = null;
    },
  };
}
