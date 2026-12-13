import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CAMP_KINDS, DAY_ONLY, MEADOW_KINDS, NIGHT_ONLY, SPECIES, drawAnimal, drawWild, planWild, strollAt } from '../wildlife.js';
import { NIGHT, POOL, needsDay } from '../eggs.js';

const seq = (seed = 1) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

test('a stroll moves at its speed, stands at each stop, then walks off', () => {
  const p = { len: 100, v: 10, stops: [[30, 2], [60, 1]] };
  assert.deepEqual([strollAt(p, 1).d, strollAt(p, 1).moving], [10, true]);
  const at = strollAt(p, 4);
  assert.deepEqual([at.d, at.moving, at.stop], [30, false, 0], 'standing at the first stop');
  assert.ok(Math.abs(at.into - 1) < 1e-9 && Math.abs(at.left - 1) < 1e-9);
  assert.equal(strollAt(p, 6).d, 30 + 10, 'walking again after 2 s');
  assert.equal(strollAt(p, 8.5).moving, false, 'the second stop');
  assert.equal(strollAt(p, 12.9).done, false);
  assert.equal(strollAt(p, 13.1).done, true, 'gone: 100 px at 10 px/s plus 3 s of stops');
});

test('day animals keep to the day, nocturnal ones to the night, rabbits to either', () => {
  for (const k of ['chipmunk', 'squirrel', 'deer', 'elk', 'moose', 'blackbear']) assert.ok(needsDay(k) && !NIGHT.has(k), k);
  for (const k of ['raccoon', 'skunk', 'fox']) assert.ok(NIGHT.has(k) && !needsDay(k), k);
  assert.ok(!needsDay('rabbit') && !NIGHT.has('rabbit'));
  for (const k of [...CAMP_KINDS, ...MEADOW_KINDS]) assert.ok(POOL.landscape[k] > 0, `${k} in the landscape pool`);
  const top = Math.max(...Object.entries(POOL.landscape).filter(([k]) => k !== 'star').map(([, v]) => v));
  assert.ok(POOL.landscape.star > top, 'the shooting star stays the most common');
  assert.equal(DAY_ONLY.size + NIGHT_ONLY.size, 9);
});

test('plans: camp animals stop in the camp, game stops on the meadow either side of the knoll, herds follow', () => {
  const w = 1440;
  const h = 900;
  for (const kind of [...CAMP_KINDS, ...MEADOW_KINDS]) {
    for (let i = 0; i < 20; i++) {
      const pl = planWild(kind, seq(i + 1), w, h, i % 2 === 0);
      const x = (d) => (pl.p.dir > 0 ? -pl.pad + d : w + pl.pad - d);
      const xs = pl.p.stops.map(([d]) => x(d) / w);
      assert.equal(pl.where, MEADOW_KINDS.includes(kind) ? 'meadow' : 'camp');
      if (pl.where === 'camp') assert.ok(xs.every((f) => f > 0.29 && f < 0.85), `${kind} stops in camp: ${xs}`);
      else assert.ok(xs.some((f) => f < 0.14) && xs.some((f) => f > 0.88), `${kind} stops beyond the terrace: ${xs}`);
      assert.ok(pl.p.stops[0][0] <= pl.p.stops[1][0], 'stops in walking order');
      // Every animal starts and ends off screen.
      const spread = Math.max(...pl.herd.map((m) => m.off)) * pl.L;
      assert.ok(x(0) + (pl.p.dir > 0 ? 0 : 0) <= -pl.L * 2 || x(0) >= w + pl.L * 2);
      assert.ok(pl.p.len - spread >= w + 2 * pl.pad - 1e-6);
    }
  }
  const deer = planWild('deer', seq(3), w, h, true);
  assert.equal(deer.herd.length, 3);
  assert.equal(deer.herd.filter((m) => m.fawn).length, 1, 'a rare herd brings a fawn');
  assert.equal(planWild('elk', seq(5), w, h).herd.filter((m) => m.antlers).length, 1, 'one bull leads the elk');
});

// A canvas stand-in: counts drawing calls, and fails on non-finite numbers (a broken pose would show as NaN).
function fakeCtx() {
  const calls = { n: 0 };
  const ctx = new Proxy({}, {
    get: (o, k) => {
      if (k in o) return o[k];
      if (k === 'createLinearGradient' || k === 'createRadialGradient') return () => ({ addColorStop() {} });
      return (...a) => {
        for (const v of a) if (typeof v === 'number') assert.ok(Number.isFinite(v), `${String(k)} got ${v}`);
        calls.n++;
      };
    },
    set: (o, k, v) => ((o[k] = v), true),
  });
  return { ctx, calls };
}

test('every species draws, walking and standing, by day and by night', () => {
  for (const [name, sp] of Object.entries(SPECIES)) {
    for (const moving of [true, false]) {
      for (const night of [0, 1]) {
        const { ctx, calls } = fakeCtx();
        drawAnimal(ctx, sp, { ph: 1.3, moving, head: moving ? 0 : 1, up: 0, t: 2, antlers: name === 'elk' ? 'elk' : name === 'moose' ? 'moose' : null }, { night, warm: night * 0.1, haze: null, glowSprite: () => ({}) });
        assert.ok(calls.n > 15, `${name} drew ${calls.n} calls`);
      }
    }
  }
});

test('a wildlife egg walks over the landscape, and ends at once anywhere else', () => {
  const w = 1440;
  const h = 900;
  const st = { camp: { x: w * 0.62, y: h * 0.84, s: 1.9, edge: (x) => h * 0.7 + ((x - w * 0.62) / w) ** 2 * h * 1.2 }, ridges: [0, 1, 2, { pts: Array.from({ length: 257 }, (_, i) => [(i / 256) * w, h * 0.8]) }] };
  for (const kind of ['fox', 'deer']) {
    const e = { kind, ...planWild(kind, seq(9), w, h, true) };
    const { ctx } = fakeCtx();
    assert.equal(drawWild(ctx, e, 3, 3000, w, h, { day: kind === 'fox' ? 0 : 1, fire: 1 }, st, () => ({})), false);
    assert.ok(e.hit.length >= 1, `${kind} is on screen and can be hovered`);
    assert.equal(drawWild(ctx, e, 1e4, 1e7, w, h, { day: 1 }, st, () => ({})), true, 'walked off');
  }
  const { ctx } = fakeCtx();
  assert.equal(drawWild(ctx, { kind: 'fox', ...planWild('fox', seq(2), w, h) }, 1, 1000, w, h, {}, {}, () => ({})), true);
});

test('a herd is not in lockstep: followers lag, stand for their own time, and look up on their own', () => {
  const pl = planWild('elk', seq(11), 1440, 900, true);
  const f = pl.herd.filter((m) => !m.lead);
  assert.ok(f.length >= 3);
  assert.ok(f.some((m) => m.lag > 0.05), 'followers set off a moment later');
  assert.ok(new Set(f.map((m) => m.stops[0][1].toFixed(3))).size > 1, 'stops of their own length');
  assert.ok(new Set(pl.herd.map((m) => m.rate.toFixed(3))).size === pl.herd.length, 'each grazes on its own rhythm');
  // The gaps hold: simulate every kind's herds and check no animal ever closes on the one ahead.
  for (const kind of ['deer', 'elk', 'blackbear', 'fox', 'chipmunk']) {
    for (let k = 0; k < 10; k++) {
      const h = planWild(kind, seq(100 + k), 1440, 900, true);
      if (h.herd.length < 2) continue;
      const byOff = [...h.herd].sort((a, b) => a.off - b.off);
      for (let t = 0; t < 120; t += 0.1) {
        const d = byOff.map((m) => strollAt({ ...h.p, stops: m.stops }, t - m.lag).d - m.off * h.L);
        for (let i = 1; i < d.length; i++) assert.ok(d[i - 1] - d[i] > 0.3 * h.L, `${kind} ${k}: gap ${((d[i - 1] - d[i]) / h.L).toFixed(2)} L at ${t.toFixed(1)} s`);
      }
    }
  }
});

test('the storm egg: gusts carry the animal downwind and up off its feet, it trudges back in the lulls, and leaves', async () => {
  const { planGust, drawGust } = await import('../wildlife.js');
  const { gustAt } = await import('../weather.js');
  const w = 1440;
  const h = 900;
  const st = { camp: { x: w * 0.62, y: h * 0.84, s: 1.9, edge: () => h * 0.75 } };
  for (const day of [1, 0]) {
    const e = planGust(seq(4), w, h);
    const { ctx } = fakeCtx();
    let maxAir = 0, back = 0, prevX = null, done = false, t = 0;
    for (; t < 120000 && !done; t += 16.7) {
      done = drawGust(ctx, e, t, w, h, { day, fire: 1, wx: { storm: 1 } }, st, gustAt(t - 250), () => ({}));
      maxAir = Math.max(maxAir, e.air);
      if (prevX !== null && e.x < prevX) back++;
      prevX = e.x;
    }
    assert.equal(e.critter === 'raccoon', day === 0, `${e.critter}: by day a squirrel or chipmunk, at night a raccoon`);
    assert.ok(done, 'blown right across and out of the scene');
    assert.ok(t > 6000 && t < 60000, `${(t / 1000).toFixed(0)} s to cross`);
    assert.ok(maxAir > e.L, 'lifted off its feet');
    assert.ok(back > 30, 'walks back into the wind between gusts');
    assert.ok(e.hit.length === 1);
  }
  // When the storm passes it is blown out anyway rather than stranded.
  const e = planGust(seq(5), w, h);
  const { ctx } = fakeCtx();
  let t = 0;
  while (t < 20000 && !drawGust(ctx, e, t, w, h, { day: 1, wx: { storm: 0 } }, st, 0, () => ({}))) t += 16.7;
  assert.ok(t < 20000, 'cleared within 20 s of calm');
});
