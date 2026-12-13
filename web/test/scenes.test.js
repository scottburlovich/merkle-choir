import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SCENES, DEFAULT_SCENE, rgba } from '../scenes.js';

test('every scene has the fields the field relies on', () => {
  assert.ok(SCENES[DEFAULT_SCENE]);
  for (const [name, s] of Object.entries(SCENES)) {
    assert.equal(s.label, name);
    for (const fn of ['build', 'frame', 'mark', 'spawn', 'path']) assert.equal(typeof s[fn], 'function', `${name}.${fn}`);
    assert.match(s.halo, /^#[0-9a-f]{6}$/);
    assert.ok(s.markW >= 0);
  }
});

test('paths are finite, start on screen, and differ from name to name', () => {
  const w = 1200;
  const h = 700;
  for (const [name, s] of Object.entries(SCENES)) {
    const starts = new Set();
    for (let i = 0; i < 50; i++) {
      const p = s.spawn(Math.random, w, h);
      for (let k = 0; k <= 10; k++) {
        const q = s.path(p, k / 10, 1000);
        for (const v of [q.x, q.y, q.scale ?? 1, q.rot ?? 0, q.a ?? 1]) assert.ok(Number.isFinite(v), `${name} at ${k}`);
      }
      const q0 = s.path(p, 0, 0);
      assert.ok(q0.x >= -50 && q0.x <= w && q0.y >= 0 && q0.y <= h, `${name} starts on screen`);
      starts.add(`${Math.round(q0.x / 40)},${Math.round(q0.y / 40)}`);
    }
    assert.ok(starts.size > 20, `${name}: starts are spread out (${starts.size} cells)`);
  }
});

test('rgba() converts a hex colour', () => {
  assert.equal(rgba('#ff4d4d', 0.5), 'rgba(255, 77, 77, 0.5)');
});

test('the campfire burns at night only; by day its pit stays, cold', async () => {
  const { drawCampfire } = await import('../scenes.js');
  // A canvas stand-in that counts drawing calls.
  const calls = { n: 0 };
  const ctx = new Proxy({}, {
    get: (o, k) => (k in o ? o[k] : k === 'createRadialGradient' || k === 'createLinearGradient' ? () => ({ addColorStop() {} }) : () => calls.n++),
    set: (o, k, v) => ((o[k] = v), true),
  });
  globalThis.document ??= { createElement: () => ({ getContext: () => ctx }) }; // sprite() caches glows on a canvas
  globalThis.window ??= { devicePixelRatio: 1 };
  drawCampfire(ctx, 100, 100, 1, 1000, 1);
  const byDay = calls.n;
  assert.ok(byDay > 10, 'by day: the ash, stones and logs');
  calls.n = 0;
  drawCampfire(ctx, 100, 100, 1, 1000, 0);
  assert.ok(calls.n > byDay + 20, 'at night the flames and embers as well');
});

test('glow sprites are cached per whole radius, so fractional radii cannot grow the cache', async () => {
  const { glow } = await import('../scenes.js');
  globalThis.window ??= { devicePixelRatio: 1 };
  globalThis.document ??= { createElement: () => ({ getContext: () => new Proxy({}, { get: () => () => ({ addColorStop() {} }), set: () => true }) }) };
  const first = glow('#123456', 4.2);
  for (let r = 3.6; r < 4.5; r += 0.01) assert.equal(glow('#123456', r), first);
});

test('ridges: varied summit heights, and no two ranges put their peaks in the same places', async () => {
  const { ridge, weathered } = await import('../scenes.js');
  let seed = 1234567; // a small seed starts the generator near 0 for many draws
  const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const tops = (ys, k) => Array.from({ length: k }, (_, j) => { // highest point in each k-th of the width
    const seg = ys.slice(Math.floor((j * ys.length) / k), Math.floor(((j + 1) * ys.length) / k));
    return { h: 500 - Math.min(...seg), x: Math.floor((j * ys.length) / k) + seg.indexOf(Math.min(...seg)) };
  });
  let varied = 0;
  let apart = 0;
  for (let t = 0; t < 100; t++) {
    const far = ridge(r, 1000, 500, 150, 7).map(([, y]) => y);
    const mid = ridge(r, 1000, 500, 130, 5).map(([, y]) => y);
    const hs = tops(far, 5).map((p) => p.h);
    if (Math.max(...hs) > 1.4 * Math.min(...hs)) varied++;
    const top = (ys) => ys.indexOf(Math.min(...ys));
    if (Math.abs(top(far) - top(mid)) > far.length * 0.05) apart++; // more than 5% of the width apart
  }
  assert.ok(varied >= 80, `summit heights vary in ${varied} of 100 ranges`);
  // Summits land at random in the middle 60%, so about 1 in 6 pairs fall close by chance; aligned grids would fail.
  assert.ok(apart >= 70, `the two ranges' highest peaks are apart in ${apart} of 100`);
  const pal = { sky: ['#000000'], ridge: ['#101418', '#000000', '#000000', '#000000'], haze: ['#000000'], stars: 1 };
  const clear = { cloud: 0, rain: 0, storm: 0, fog: 0 };
  const night = weathered(pal, clear, 0, 'winter').caps;
  const lum = (c) => parseInt(c.slice(1, 3), 16) + parseInt(c.slice(3, 5), 16) + parseInt(c.slice(5, 7), 16);
  assert.ok(lum(night) - lum('#101418') < 100, `night snow ${night} stays near the rock's colour`);
});

test('sun rays: soft beams (3 nested wedges each) on a small canvas, scaled up as added light', async () => {
  const { drawSunRays } = await import('../scenes.js');
  const log = [];
  const proxy = (o) => new Proxy(o, {
    get: (o, k) => (k in o ? o[k] : k === 'createRadialGradient' ? () => ({ addColorStop() {} }) : (...a) => log.push([k, ...a])),
    set: (o, k, v) => ((o[k] = v), k === 'globalCompositeOperation' && log.push([v]), true),
  });
  const small = proxy({});
  const saved = globalThis.document;
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => small }) };
  try {
    drawSunRays(proxy({}), 100, 100, 800, 500, 0, 1, 1);
  } finally {
    globalThis.document = saved;
  }
  assert.equal(log.filter(([k]) => k === 'fill').length, 14 * 3);
  assert.ok(log.some(([k]) => k === 'lighter'));
  const draw = log.find(([k]) => k === 'drawImage');
  assert.deepEqual(draw.slice(2), [0, 0, 800, 500], 'the small canvas stretched over the whole view');
  assert.equal(log.at(-1)[0], 'restore');
});

test('cloudy, rain, snow and thunder close the sky over; clear and light cloud leave it open', async () => {
  const { deckOf } = await import('../scenes.js');
  const { PRESETS } = await import('../weather.js');
  for (const k of ['cloudy', 'rain', 'snow', 'thunder']) assert.ok(deckOf(PRESETS[k]) > 0.9, `${k}: ${deckOf(PRESETS[k])}`);
  assert.equal(deckOf(PRESETS.thunder), 1, 'storm cloud: nothing shows through');
  assert.equal(deckOf(PRESETS.clear), 0);
  assert.equal(deckOf({ ...PRESETS.clear, cloud: 0.4 }), 0, 'a few clouds: banks, no deck');
  assert.ok(deckOf(PRESETS.fog) < 0.5, 'fog: a veil, not a ceiling');
});

test('cloud bases sit at real heights: cloudy hides the upper range, rain and snow nearly all of it', async () => {
  const { cloudBaseM, altY, CAMP_M, PEAK_M } = await import('../scenes.js');
  const { PRESETS } = await import('../weather.js');
  const b = (k) => cloudBaseM(PRESETS[k]);
  // Overcast bases are low: stratocumulus around 1-1.5 km up, nimbostratus under 1 km, a storm's a few hundred feet.
  assert.ok(b('cloudy') >= 1000 && b('cloudy') <= 1500, `cloudy ${b('cloudy')}`);
  for (const k of ['rain', 'snow']) assert.ok(b(k) >= 500 && b(k) <= 1000, `${k} ${b(k)}`);
  assert.ok(b('thunder') >= 100 && b('thunder') <= 250, `thunder ${b('thunder')}: a storm's ceiling, 300-800 ft`);
  // Below the peaks in every case, so the range goes up into the cloud.
  for (const k of ['cloudy', 'rain', 'snow', 'thunder']) assert.ok(CAMP_M + b(k) < PEAK_M - 1000);
  // The screen scale: the camp's height at the meadow line, the highest peak at its top.
  assert.equal(altY(CAMP_M, 670, 200), 670);
  assert.equal(altY(PEAK_M, 670, 200), 200);
});

test('snow whitens the meadow and near hills as it settles', async () => {
  const { weathered } = await import('../scenes.js');
  const { palette } = await import('../daytime.js');
  const { PRESETS } = await import('../weather.js');
  const pal = palette(0.5);
  const bare = weathered(pal, PRESETS.snow, 1, 'winter', 0);
  const white = weathered(pal, PRESETS.snow, 1, 'winter', 1);
  const lum = (c) => parseInt(c.slice(1, 3), 16) + parseInt(c.slice(3, 5), 16) + parseInt(c.slice(5, 7), 16);
  assert.ok(lum(white.meadow) > lum(bare.meadow) + 150);
  assert.ok(lum(white.ridge[3]) > lum(bare.ridge[3]) + 150);
  assert.equal(white.ridge[0], bare.ridge[0], 'the far range is unchanged (it has its own snow)');
});

test('cloud texture: fractal noise that tiles across the width, and a base that thins out instead of ending', async () => {
  const { fbm, cloudDensity } = await import('../scenes.js');
  for (const y of [0.1, 0.37, 0.8]) assert.ok(Math.abs(fbm(0, y) - fbm(1, y)) < 1e-9, 'seamless across the tile');
  const vals = Array.from({ length: 400 }, (_, i) => fbm((i % 20) / 20, Math.floor(i / 20) / 20));
  assert.ok(Math.min(...vals) >= 0 && Math.max(...vals) <= 1);
  assert.ok(Math.max(...vals) - Math.min(...vals) > 0.3, 'it varies');
  // Solid well above the base, clear well below, and at the base it depends on the turbulence, not a line.
  assert.equal(cloudDensity(3, 0.5), 1);
  assert.equal(cloudDensity(-3, 0.5), 0);
  assert.ok(cloudDensity(0, 0.25) < 0.3 && cloudDensity(0, 0.75) > 0.7);
});

test('lightning within 2 km strikes the ground with forks; farther flashes only light the cloud', async () => {
  const { makeBoltForTest } = await import('../scenes.js');
  let strikes = 0;
  for (let k = 0; k < 40; k++) {
    let seed = 1000 + k * 7919;
    const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const d = 0.3 + (k % 14);
    const b = makeBoltForTest(r, 1440, 900, 500, d);
    assert.ok(b.glowX > 0 && b.glowX < 1440);
    assert.equal(b.lines.length > 0, d < 6, `thunder ${d} s: a ground strike exactly when within 2 km`);
    if (!b.lines.length) continue;
    strikes++;
    const main = b.lines[0][0];
    assert.equal(main[0][1], 500, 'starts where it is told (inside the cloud)');
    const y = main.at(-1)[1];
    if (d < 3) assert.ok(y >= 900 * 0.725 && y <= 900 * 0.77, `thunder ${d} s: lands on the meadow before the trees`);
    else assert.ok(y >= 900 * 0.635 && y <= 900 * 0.675, `thunder ${d} s: lands behind the trees`);
    assert.ok(b.lines.length >= 4, 'forks');
  }
  assert.equal(strikes, 18, 'every flash within 2 km strikes the ground');
  // The same strike seen near and far: close by, it lands lower (nearer) and always reaches the ground.
  const at = (d) => { let seed = 42; const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647); return makeBoltForTest(r, 1440, 900, 500, d); };
  assert.ok(at(0.5).lines[0][0].at(-1)[1] > at(5.5).lines[0][0].at(-1)[1] + 50);
  assert.ok(at(0.5).near > 0.9 && at(5.5).near < 0.1 && at(14).near < 0.1);
});

test('storm wind: a steady base speed with frequent, sharp, short gusts', async () => {
  const { rainSlant } = await import('../scenes.js');
  const { PRESETS, gustAt } = await import('../weather.js');
  const g = Array.from({ length: 6000 }, (_, i) => gustAt(i * 100)); // ten minutes
  const calm = g.filter((x) => x < 0.02).length / g.length;
  const strong = g.filter((x) => x > 0.5).length / g.length;
  assert.ok(calm > 0.5 && calm < 0.8, `${Math.round(calm * 100)}% of the time at the base speed`);
  assert.ok(strong > 0.12 && strong < 0.35, `${Math.round(strong * 100)}% of the time in a strong gust`);
  let gusts = 0, len = 0, longest = 0;
  for (let i = 1; i < g.length; i++) {
    gusts += g[i - 1] < 0.02 && g[i] >= 0.02;
    len = g[i] >= 0.02 ? len + 0.1 : 0;
    longest = Math.max(longest, len);
  }
  assert.ok(gusts >= 70 && gusts <= 120, `${gusts} separate gusts in ten minutes`);
  assert.ok(longest < 3, `longest gust ${longest.toFixed(1)} s: short-lived`);
  for (let i = 1; i < g.length; i++) assert.ok(Math.abs(g[i] - g[i - 1]) < 0.4, 'a gust builds over a few tenths of a second, never snaps on');
  const storm = g.map((_, i) => rainSlant(PRESETS.thunder, i * 100));
  assert.ok(Math.min(...storm) > 0.7 && Math.max(...storm) > 1.6, 'storm rain: slanted at the base, near-sideways in gusts');
  assert.ok(rainSlant(PRESETS.rain, 0) < 0.4, 'ordinary rain falls near-straight');
});

test('a busier certificate feed throws up more embers from the campfire', async () => {
  const { drawCampfire } = await import('../scenes.js');
  const embers = (busy) => {
    let n = 0;
    const ctx = new Proxy({}, {
      get: (o, k) => (k in o ? o[k] : k === 'fillRect' ? () => n++ : k.startsWith('create') ? () => ({ addColorStop() {} }) : () => {}),
      set: (o, k, v) => ((o[k] = v), true),
    });
    drawCampfire(ctx, 100, 100, 1, 1000, 0, undefined, 1, 0, 0, busy);
    return n;
  };
  assert.equal(embers(1) - embers(0), 22, 'quiet 3 embers, busy 25');
  assert.ok(embers(0) < embers(0.5) && embers(0.5) < embers(1));
});
