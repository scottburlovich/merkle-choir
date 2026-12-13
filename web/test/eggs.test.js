import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BEAM, FIRST_S, GAP_S, MAIN, MERKLE_RISE, RARE, RETRY_S, STAR_S, UFO_S, WHALE_S, WORDS,
  createEggTimer, drawSanta, fitsSea, needsNight, merkleLevels, nearest, secretWord, starAt, ufoAt, ufoBeamAt, whaleAt,
} from '../eggs.js';

function rng(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('eggs are rare: none in the first 1.5 minutes, then 3 to 6 minutes apart', () => {
  for (let seed = 1; seed < 50; seed++) {
    const timer = createEggTimer(rng(seed));
    assert.equal(timer.due(1e12), false, 'nothing before start');
    timer.start(0);
    timer.start(5000); // a second start does not move it
    assert.equal(timer.due(FIRST_S[0] * 1000 - 1), false);
    assert.equal(timer.due(FIRST_S[1] * 1000), true);
    timer.done(0);
    assert.equal(timer.due(GAP_S[0] * 1000 - 1), false);
    assert.equal(timer.due(GAP_S[1] * 1000), true);
    timer.retry(0);
    assert.equal(timer.due(RETRY_S * 1000 - 1), false);
    assert.equal(timer.due(RETRY_S * 1000), true);
  }
});

test('about one egg in five is the rare variant', () => {
  const timer = createEggTimer(rng(7));
  let n = 0;
  for (let i = 0; i < 5000; i++) if (timer.rare()) n++;
  assert.ok(Math.abs(n / 5000 - RARE) < 0.02, `${n / 5000}`);
});

test('every scene has a main egg and a secret word that leads to it', () => {
  for (const scene of ['space', 'ocean', 'landscape', 'classic']) {
    assert.ok(MAIN[scene]);
    assert.ok(Object.values(WORDS).includes(scene));
  }
  assert.equal(secretWord('xxufo'), 'space');
  assert.equal(secretWord('hello merkle'), 'classic');
  assert.equal(secretWord('whal'), null);
});

test('a UFO crosses the upper sky, finite, and finishes', () => {
  const w = 1200;
  const p = { dir: 1, y0: 150, dur: UFO_S, amp: 15, f: 0.5, ph: 1 };
  for (let t = 0; t <= UFO_S; t += 0.25) {
    const a = ufoAt(p, t, w);
    assert.ok(Number.isFinite(a.x) && Number.isFinite(a.y));
    assert.ok(Math.abs(a.y - 150) <= 15);
  }
  assert.ok(ufoAt(p, 0, w).x < 0 && ufoAt(p, UFO_S, w).x > w);
  assert.equal(ufoAt(p, UFO_S, w).done, true);
  const back = ufoAt({ ...p, dir: -1 }, 0, w);
  assert.ok(back.x > w);
});

test('an abduction flies in, hovers over the name, beams, and leaves', () => {
  const w = 1200;
  const p = { dir: 1, tx: 600, hy: 200 };
  const total = BEAM.in + BEAM.hover + BEAM.lift + BEAM.out;
  assert.ok(ufoBeamAt(p, 0, w).x < 0);
  const hover = ufoBeamAt(p, BEAM.in + 0.5, w);
  assert.equal(hover.phase, 'hover');
  assert.equal(hover.x, 600);
  const lift = ufoBeamAt(p, BEAM.in + BEAM.hover + BEAM.lift / 2, w);
  assert.equal(lift.phase, 'lift');
  assert.ok(Math.abs(lift.beam - 0.5) < 1e-9);
  const end = ufoBeamAt(p, total, w);
  assert.equal(end.done, true);
  assert.ok(end.x > w);
});

test('a shooting star stays in the upper sky, above the ridges', () => {
  const h = 900;
  for (const ang of [0.45, Math.PI - 0.45]) {
    const p = { x0: 500, y0: h * 0.18, ang, len: 360 };
    for (let t = 0; t <= STAR_S; t += 0.05) assert.ok(starAt(p, t).y < h * 0.45);
    assert.equal(starAt(p, STAR_S).done, true);
  }
});

test('the whale crosses the whole width in about half a minute', () => {
  const w = 1400;
  const p = { dir: -1, len: 460, y0: 600 };
  assert.ok(whaleAt(p, 0, w).x > w);
  assert.ok(whaleAt(p, WHALE_S, w).x < 0);
  assert.equal(whaleAt(p, WHALE_S, w).done, true);
  assert.equal(whaleAt(p, WHALE_S / 2, w).done, false);
});

test('a Merkle tree pairs neighbours up to one root, each parent above its children', () => {
  for (const n of [4, 8]) {
    const leaves = Array.from({ length: n }, (_, i) => ({ x: 100 + i * 120, y: 500 + (i % 3) * 40 }));
    const levels = merkleLevels(leaves);
    assert.equal(levels.length, Math.log2(n) + 1);
    assert.equal(levels.at(-1).length, 1);
    for (let l = 1; l < levels.length; l++) {
      levels[l].forEach((p, i) => {
        const [a, b] = [levels[l - 1][i * 2], levels[l - 1][i * 2 + 1]];
        assert.equal(p.x, (a.x + b.x) / 2);
        assert.equal(p.y, Math.min(a.y, b.y) - MERKLE_RISE);
      });
    }
  }
});

test('a Merkle tree grows from a cluster: the names nearest the seed', () => {
  const at = (x, y) => ({ box: { x, y, w: 100, h: 16 } });
  const near = [at(500, 500), at(520, 540), at(470, 470), at(560, 520)];
  const far = [at(50, 50), at(1300, 800), at(1200, 100)];
  const picked = nearest([...far, ...near], near[0], 4);
  assert.deepEqual(new Set(picked), new Set(near));
});

test('an 8-leaf tree dissolves before its freshest-picked leaves (under 1.5 s old) fade out', async () => {
  const { SPARK_MS } = await import('../visuals.js');
  const { MERKLE_STEP_S, MERKLE_HOLD_S, MERKLE_FADE_S } = await import('../eggs.js');
  const tree = 3 * MERKLE_STEP_S + MERKLE_HOLD_S + MERKLE_FADE_S;
  assert.ok(1.5 + tree < SPARK_MS / 1000, `${1.5 + tree} s`);
});

test('the timer picks from the scene pool, main egg most often, and skips what cannot run', async () => {
  const { POOL, pickEgg } = await import('../eggs.js');
  let seed = 1;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const counts = {};
  for (let i = 0; i < 6000; i++) {
    const k = pickEgg('space', rnd);
    counts[k] = (counts[k] ?? 0) + 1;
  }
  assert.deepEqual(Object.keys(counts).sort(), Object.keys(POOL.space).sort(), 'every space egg comes up');
  assert.ok(Object.entries(counts).every(([k, n]) => k === 'ufo' || n < counts.ufo), 'the UFO is the most common');
  assert.equal(pickEgg('landscape', rnd, () => false), null, 'nothing left: null, so the timer retries');
  assert.equal(pickEgg('space', () => 0.999, (k) => k === 'morse'), 'morse');
});

test('crossings go fully across and finish', async () => {
  const { crossAt } = await import('../eggs.js');
  const p = { dir: -1, dur: 20, pad: 40, y0: 100, dy: 50, bob: 0, ph: 0 };
  assert.equal(crossAt(p, 0, 1000).x, 1040);
  assert.ok(Math.abs(crossAt(p, 20, 1000).x + 40) < 1e-9);
  assert.equal(crossAt(p, 20, 1000).y, 150);
  assert.ok(!crossAt(p, 19.9, 1000).done && crossAt(p, 20, 1000).done);
});

test('envelopes rise, hold and fall', async () => {
  const { envelope } = await import('../eggs.js');
  assert.equal(envelope(-1, 1, 2, 3), 0);
  assert.equal(envelope(0.5, 1, 2, 3), 0.5);
  assert.equal(envelope(2, 1, 2, 3), 1);
  assert.equal(envelope(4.5, 1, 2, 3), 0.5);
  assert.equal(envelope(9, 1, 2, 3), 0);
});

test('the padlock constellation joins real stars, arch then body then keyhole', async () => {
  const { PADLOCK } = await import('../eggs.js');
  for (const [i, j] of PADLOCK.lines) assert.ok(PADLOCK.stars[i] && PADLOCK.stars[j]);
  const ys = PADLOCK.stars.map(([, y]) => y);
  assert.equal(Math.min(...ys), 0, 'the top of the shackle');
  assert.ok(PADLOCK.lines.length === 11);
});

test('the pulsar spells CT in Morse', async () => {
  const { morse, morseOn } = await import('../eggs.js');
  const dit = 0.1;
  const steps = morse('CT', dit);
  const pattern = steps.filter(([on]) => on).map(([, d]) => (d > dit * 1.5 ? '-' : '.')).join('');
  assert.equal(pattern, '-.-.-'); // C = -.-.  T = -
  const gaps = steps.filter(([on]) => !on).map(([, d]) => Math.round(d / dit));
  assert.deepEqual(gaps, [1, 1, 1, 3], 'one dit inside a letter, three between letters');
  assert.equal(morseOn(steps, 0.05), true);
  assert.equal(morseOn(steps, 0.35), false);
  assert.equal(morseOn(steps, 99), false);
});

test('the black hole: the sky flows inward over time, turning faster close in, unwarped at the edge', async () => {
  const { lensMap, HOLE } = await import('../eggs.js');
  const R = 40;
  const big = R * HOLE.reach;
  const edge = lensMap(big, R, 15);
  assert.ok(Math.abs(edge.src - big) < 1e-9 && edge.turn === 0, 'no seam at the edge');
  assert.ok(lensMap(R * 3, R, 10).src > lensMap(R * 3, R, 2).src, 'over time each ring shows sky from further out: the sky moves in');
  assert.ok(lensMap(R * 2, R, 10).turn > lensMap(R * 4, R, 10).turn, 'inner rings turn more');
  assert.equal(lensMap(R * 0.9, R, 5), null, 'inside the shadow is black');
  assert.equal(lensMap(R * 1.1, R, 15) === null || lensMap(R * 1.1, R, 15).src > R * 1.1, true, 'near the shadow, sky from much further out');
});

test('ocean eggs: all in the pool, night ones marked', async () => {
  const { POOL, NIGHT, pickEgg } = await import('../eggs.js');
  for (const k of ['whale', 'bottle', 'jelly', 'fish', 'angler', 'chest', 'turtle', 'periscope', 'lighthouse']) assert.ok(POOL.ocean[k] > 0, k);
  assert.ok(NIGHT.has('angler') && NIGHT.has('lighthouse') && NIGHT.has('star'));
  for (let i = 0; i < 200; i++) assert.ok(!NIGHT.has(pickEgg('ocean', Math.random, (k) => !NIGHT.has(k))), 'by day, no night eggs');
});

test('fish part round names: a fish on a name is pushed clear of it, one far away is left alone', async () => {
  const { partAround } = await import('../eggs.js');
  const box = { x: 100, y: 100, w: 120, h: 14 };
  const cx = 160;
  const cy = 107;
  for (const [x, y] of [[cx, cy], [cx + 30, cy + 2], [cx - 50, cy - 4]]) {
    const { dx, dy } = partAround(x, y, [box], 20);
    const ux = (x + dx - cx) / (60 + 20);
    const uy = (y + dy - cy) / (7 + 12);
    assert.ok(Math.hypot(ux, uy) >= 0.999, `pushed clear from ${x},${y}`);
  }
  assert.deepEqual(partAround(500, 500, [box], 20), { dx: 0, dy: 0 });
});

test('periscope: moves like a submarine: climbs and dives only under way, stops to look, prop wash over 5 knots', async () => {
  const { periscopeAt, PERISCOPE_S, SUB, subDepth } = await import('../eggs.js');
  const { rise, up, look, down, sink } = PERISCOPE_S;
  const total = rise + up + look + down + sink;
  assert.equal(periscopeAt(0).across, 0);
  assert.equal(periscopeAt(0).depth, 1, 'comes in deep');
  assert.ok(Math.abs(periscopeAt(total).across - 1) < 1e-9, 'leaves by the far side');
  assert.ok(periscopeAt(total).depth > 0.999, 'leaves deep');
  assert.ok(periscopeAt(total / 2).knots < 1e-9, 'stops mid-crossing');
  let prev = -1;
  for (let tt = 0; tt <= total; tt += 0.1) {
    const p = periscopeAt(tt);
    assert.ok(p.across >= prev, 'never goes backwards');
    prev = p.across;
    if (p.mast > 0) {
      assert.equal(p.depth, 0, 'the mast is up only at periscope depth');
      assert.ok(Math.abs(p.slope) < 1e-12, 'and level');
    }
    // Depth changes only while it is moving: where it is level in depth, slope 0.
    if (p.knots < 1) assert.ok(Math.abs(p.slope) < 1e-12, `no change of depth while (nearly) stopped, t=${tt.toFixed(1)}`);
  }
  // The climb is a smooth S along the way: level at both ends, steepest in the middle.
  assert.ok(Math.abs(subDepth(0).slope) < 1e-12);
  assert.ok(Math.abs(subDepth(SUB.climbTo).slope) < 1e-12);
  assert.ok(subDepth(SUB.climbTo / 2).slope < 0);
  assert.ok(subDepth((1 + SUB.diveFrom) / 2).slope > 0);
  // Knots: top speed at the ends, under the wake threshold well before it stops.
  assert.ok(Math.abs(periscopeAt(0).knots - SUB.topKnots) < 1e-9);
  const quiet = [];
  for (let tt = 0; tt <= total; tt += 0.1) if (periscopeAt(tt).knots < SUB.wakeKnots) quiet.push(tt);
  assert.ok(quiet[0] < total / 2 - 3, 'bubbles stop seconds before it stops');
});

test('crossings come in at one height and leave at another', async () => {
  const { ufoAt, UFO_S, whaleAt, WHALE_S } = await import('../eggs.js');
  const w = 1000;
  const u = { dir: 1, y0: 100, dy: 80, dur: UFO_S, amp: 0, f: 0.5, ph: 0 };
  assert.equal(ufoAt(u, 0, w).y, 100);
  assert.equal(ufoAt(u, UFO_S, w).y, 180);
  const wh = { dir: -1, len: 300, y0: 500, dy: -60 };
  assert.ok(Math.abs(whaleAt(wh, WHALE_S, w).y - (whaleAt(wh, 0, w).y - 60)) < 30, 'the whale leaves about 60 px higher');
  assert.ok(whaleAt({ ...wh, dy: undefined }, 0, w).y === 500, 'old paths without dy still work');
});

test('a polar bear belongs only to the polar sea, a turtle anywhere else', () => {
  assert.equal(fitsSea('bear', 'polar'), true);
  assert.equal(fitsSea('bear', 'tropical'), false);
  assert.equal(fitsSea('bear', 'temperate'), false);
  assert.equal(fitsSea('turtle', 'polar'), false);
  assert.equal(fitsSea('turtle', 'tropical'), true);
  assert.equal(fitsSea('whale', 'polar'), true);
});

test('Santa comes only in December, to every scene', async () => {
  const { POOL, inSeason } = await import('../eggs.js');
  for (const scene of Object.keys(POOL)) assert.ok(POOL[scene].santa > 0, scene);
  assert.equal(inSeason('santa', new Date(2026, 11, 12)), true);
  assert.equal(inSeason('santa', new Date(2026, 10, 30)), false);
  assert.equal(inSeason('santa', new Date(2027, 0, 1)), false);
  assert.equal(inSeason('ufo', new Date(2026, 6, 1)), true);
});

test('in space, Santa and each of his nine reindeer wear a bubble helmet', () => {
  const count = () => {
    const n = { arc: 0 };
    const ctx = new Proxy({}, { get: (o, k) => (k in o ? o[k] : k === 'arc' ? () => n.arc++ : () => {}), set: (o, k, v) => ((o[k] = v), true) });
    return [ctx, n];
  };
  const [plain, a] = count();
  drawSanta(plain, 0, 0, 1, 200, 1, 0, null);
  const [space, b] = count();
  drawSanta(space, 0, 0, 1, 200, 1, 0, null, true);
  assert.equal(b.arc - a.arc, 10 * 2, 'a bubble and a glint each, for Santa and all nine reindeer');
});

test('Santa flies at night over land and sea, any time in space and classic', () => {
  assert.ok(needsNight('santa', 'landscape') && needsNight('santa', 'ocean'));
  assert.ok(!needsNight('santa', 'space') && !needsNight('santa', 'classic'));
  assert.ok(needsNight('star', 'space'), 'the other night eggs are unchanged');
});
