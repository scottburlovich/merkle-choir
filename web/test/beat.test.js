import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CHORDS, GROOVES, PARTS, createBeat, intensityOf, levelOf } from '../beat.js';
import { SCENES } from '../scenes.js';

const run = (g, bars, intensity, burst = 1) => {
  const b = createBeat();
  const out = [];
  for (let i = 0; i < bars * 16; i++) out.push(b.step(g, i, intensity, burst));
  return out;
};

test('every scene has a well-formed groove', () => {
  for (const name of Object.keys(SCENES)) {
    const g = GROOVES[name];
    assert.ok(g, name);
    assert.equal(g.levels.length, 3);
    for (const c of g.prog) assert.ok(CHORDS[c], `${name}: ${c}`);
    for (const lines of [...g.levels, g.fill]) {
      for (const [part, line] of Object.entries(lines)) {
        assert.ok(PARTS.includes(part), `${name}: ${part}`);
        assert.match(line, /^[XxofO.]{16}$/, `${name}.${part}`);
      }
    }
  }
});

test('the groove is not random: the same input gives the same bars', () => {
  for (const g of Object.values(GROOVES)) assert.deepEqual(run(g, 8, 0.5, 1.1), run(g, 8, 0.5, 1.1));
});

test('repeating bars repeat exactly (apart from the chord)', () => {
  const g = GROOVES.classic;
  const bars = run(g, 2, 0.5);
  const drums = (steps) => steps.map((h) => h.filter((x) => x.part !== 'bass').map((x) => `${x.part}${x.vel}`).join());
  assert.deepEqual(drums(bars.slice(0, 16)), drums(bars.slice(16, 32)));
});

test('more activity picks a busier pattern, and only at the start of a bar', () => {
  for (const [name, g] of Object.entries(GROOVES)) {
    const count = (i) => run(g, 4, i).flat().length;
    assert.ok(count(0.9) > count(0.05), name);
  }
  const b = createBeat();
  const g = GROOVES.space;
  const hats = [];
  for (let i = 0; i < 16; i++) hats.push(b.step(g, i, i < 8 ? 0 : 1, 1).filter((h) => h.part === 'hat').length);
  assert.equal(hats[8], 0); // jumped mid-bar: level 0 has no hat on step 8, level 2 would
});

test('fills land on phrase ends only', () => {
  const g = GROOVES.classic;
  const bars = run(g, 8, 0.5, 1);
  const snares = (bar) => bars.slice(bar * 16, bar * 16 + 16).flat().filter((h) => h.part === 'snare').length;
  assert.equal(snares(3), snares(0)); // no burst: no fill on bar 4
  assert.ok(snares(7) > snares(0)); // every 8th bar fills
  const busy = run(g, 4, 0.5, 2);
  assert.ok(busy.slice(48).flat().filter((h) => h.part === 'snare').length > snares(0)); // burst: bar 4 fills
});

test('bass follows the chord progression in octave 2', () => {
  const g = GROOVES.landscape;
  const bars = run(g, 8, 0.1);
  for (let bar = 0; bar < 8; bar++) {
    const first = bars[bar * 16].find((h) => h.part === 'bass');
    assert.equal(first.notes[0] % 12, CHORDS[g.prog[bar]][0] % 12);
    assert.ok(first.notes[0] >= 36 && first.notes[0] < 48);
  }
});

test('intensity and level map the rate', () => {
  assert.equal(intensityOf(0), 0);
  assert.equal(intensityOf(800), 1);
  assert.equal(levelOf(0), 0);
  assert.equal(levelOf(intensityOf(150)), 1);
  assert.equal(levelOf(1), 2);
});

test('the suspicious swell takes the darker side of the current chord, in key', async () => {
  const { darkOf } = await import('../audio.js');
  const pcs = (ns) => ns.map((m) => m % 12);
  assert.deepEqual(pcs(darkOf(CHORDS.D)), [11, 11, 2, 6]); // Bm, over a low B
  assert.deepEqual(pcs(darkOf(CHORDS.G)), [4, 4, 7, 11]); // Em
  assert.deepEqual(pcs(darkOf(CHORDS.A)), [6, 6, 9, 1]); // F#m
  assert.deepEqual(pcs(darkOf(CHORDS.Bm)), [11, 11, 2, 6]); // already minor: itself
  for (const c of Object.values(CHORDS)) {
    const [low, root] = darkOf(c);
    assert.ok(root >= 59 && root < 71, 'chord in the mids');
    assert.equal(low, root - 12);
    for (const pc of pcs(darkOf(c))) assert.ok([1, 2, 4, 6, 7, 9, 11].includes(pc), 'in D major');
  }
});

test('the string section voices each chord: cellos root and fifth low, violins third and fifth above', async () => {
  const { padVoicing } = await import('../audio.js');
  for (const c of Object.values(CHORDS)) {
    const { low, high } = padVoicing(c);
    assert.equal(low[0] % 12, c[0] % 12);
    assert.equal(low[1] - low[0], 7);
    assert.ok(low[0] >= 38 && low[0] < 50);
    assert.deepEqual(high.map((m) => m % 12), [c[1] % 12, c[2] % 12]);
    for (const m of high) assert.ok(m >= 62 && m < 74);
  }
});
