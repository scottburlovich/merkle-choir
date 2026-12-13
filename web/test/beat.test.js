import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CHORDS, GROOVES, PARTS, createBeat, harmonyAt, levelOf, stepsOf } from '../beat.js';
import { SCENES } from '../scenes.js';

const run = (g, bars, intensity, burst = 1) => {
  const b = createBeat();
  const out = [];
  for (let i = 0; i < bars * stepsOf(g); i++) out.push(b.step(g, i, intensity, burst));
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
        assert.match(line, new RegExp(`^[XxofO.]{${stepsOf(g)}}$`), `${name}.${part}`);
      }
    }
    assert.equal(g.melody?.length, 3, `${name}: a melody rhythm per level`);
    for (const m of g.melody) assert.match(m, new RegExp(`^[Xx.]{${stepsOf(g)}}$`), `${name}.melody`);
    assert.ok(g.melody.every((m) => m[0] !== '.' || name === 'ocean'), `${name}: the tune starts on the one`);
    assert.ok([12, 16].includes(stepsOf(g)), `${name}: bars must divide the 48-tick grid into 4 beats`);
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
  const g = GROOVES.classic;
  const opens = [];
  for (let i = 0; i < 16; i++) opens.push(b.step(g, i, i < 8 ? 0 : 1, 1).filter((h) => h.part === 'open').length);
  assert.equal(opens[14], 0); // jumped mid-bar: level 0 has no open hat on step 14, level 2 would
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
    const first = bars[bar * stepsOf(g)].find((h) => h.part === 'bass');
    assert.equal(first.notes[0] % 12, CHORDS[g.prog[bar]][0] % 12);
    assert.ok(first.notes[0] >= 36 && first.notes[0] < 48);
  }
});

test('level maps the intensity', () => {
  assert.equal(levelOf(0), 0);
  assert.equal(levelOf(0.5), 1);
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

test('each scene has its own feel', () => {
  const { space, ocean, landscape } = GROOVES;
  const all = (g, part) => g.levels.every((l) => !l[part]);
  assert.ok(all(space, 'snare') && all(space, 'kick') && all(space, 'hat'), 'space has no drums');
  assert.ok(space.bpm < ocean.bpm && ocean.bpm < landscape.bpm, 'tempos spread out');
  assert.ok(space.levels.slice(1).every((l) => l.arp), 'space runs an arpeggio');
  assert.equal(stepsOf(landscape), 12, 'landscape is a jig in 12/8');
  const hits = (g, level) => [...g.melody[level]].filter((c) => c !== '.').length / stepsOf(g);
  assert.ok(hits(space, 1) < hits(landscape, 1), 'space sparse, the jig busy');
  const melody = (g, i) => harmonyAt(g, i, 1).hit;
  assert.ok(melody(ocean, 2) > 0 && melody(ocean, 0) === 0, 'ocean melody on the offbeats');
  assert.ok(melody(space, 4) === 0 && melody(space, 0) > 0, 'space melody on the strong beats only');
  assert.ok(harmonyAt(landscape, 3).beat && !harmonyAt(landscape, 2).beat, 'jig beats fall every 3 steps');
  assert.equal(melody(landscape, 12 + 9), 0, 'every second bar ends with a breath');
  assert.ok(melody(landscape, 9) > 0, 'the first bar runs on');
});

test('the arpeggio walks up the chord', () => {
  const b = createBeat();
  const notes = [];
  for (let i = 0; i < 16; i++) for (const h of b.step(GROOVES.space, i, 0.5, 1)) if (h.part === 'arp') notes.push(h.notes[0]);
  const [r, t, f] = CHORDS.D;
  assert.deepEqual(notes.slice(0, 4), [r + 12, t + 12, f + 12, r + 24]);
});

test('the string pad: every bar in classic, once per chord in space, none at sea or the campfire', async () => {
  const { padBars } = await import('../audio.js');
  const bars = (g) => Array.from({ length: g.prog.length }, (_, b) => padBars(g, b * stepsOf(g)));
  assert.deepEqual(bars(GROOVES.classic), [1, 1, 1, 1]);
  assert.deepEqual(bars(GROOVES.space), [2, 0, 2, 0, 2, 0, 1, 1]); // D D G G Bm Bm G A
  assert.equal(padBars(GROOVES.space, 3), 0, 'only on a bar start');
  assert.ok(bars(GROOVES.ocean).every((b) => b === 0) && bars(GROOVES.landscape).every((b) => b === 0));
});

test('one grain per issuance: the buffer\'s energy follows the count', async () => {
  const { fillGrains, GRAIN_SPAN } = await import('../audio.js');
  const sr = 48000;
  let seed = 7;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const energy = (count) => {
    const l = new Float32Array(sr * GRAIN_SPAN);
    const r = new Float32Array(sr * GRAIN_SPAN);
    fillGrains(l, r, sr, count, random);
    let e = 0;
    for (let i = 0; i < l.length; i++) e += l[i] * l[i] + r[i] * r[i];
    return e;
  };
  assert.equal(energy(0), 0);
  const e150 = energy(150); // about 300 certificates/s
  const e300 = energy(300);
  assert.ok(e150 > 0);
  assert.ok(Math.abs(e300 / e150 - 2) < 0.4, `twice the certificates, twice the energy: ${e300 / e150}`);
});
