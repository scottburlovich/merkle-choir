import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BEAM, FIRST_S, GAP_S, MAIN, MERKLE_RISE, RARE, RETRY_S, STAR_S, UFO_S, WHALE_S, WORDS,
  createEggTimer, merkleLevels, nearest, secretWord, starAt, ufoAt, ufoBeamAt, whaleAt,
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
