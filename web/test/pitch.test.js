import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fnv1a, degree, midiFor, melodyNote, SCALE, FLOOR, CEIL, REGISTER } from '../pitch.js';

test('fnv1a matches the reference vectors', () => {
  assert.equal(fnv1a(''), 0x811c9dc5);
  assert.equal(fnv1a('a'), 0xe40c292c);
  assert.equal(fnv1a('foobar'), 0xbf9cf968);
});

test('the same domain always maps to the same note', () => {
  for (const d of ['bakery.example', 'münchen.example', 'a.test']) {
    assert.equal(midiFor(d, 'letsencrypt'), midiFor(d, 'letsencrypt'));
    assert.equal(degree(d), degree(d));
  }
});

test('every note is in D major pentatonic and inside the voice range', () => {
  const pcs = new Set(SCALE.map((s) => (2 + s) % 12)); // D = pitch class 2
  for (const ca of [...Object.keys(REGISTER), 'unknown-ca']) {
    for (let i = 0; i < 500; i++) {
      const n = midiFor(`host${i}.example`, ca);
      assert.ok(n >= FLOOR && n <= CEIL, `${n} out of range for ${ca}`);
      assert.ok(pcs.has(n % 12), `${n} not in scale`);
    }
  }
});

test('degrees spread across the whole scale', () => {
  const seen = new Set();
  for (let i = 0; i < 200; i++) seen.add(degree(`h${i}.example`));
  assert.equal(seen.size, SCALE.length);
});

const D = [50, 54, 57];
const Bm = [47, 50, 54];
const PENTA = new Set([2, 4, 6, 9, 11]);

test('melodyNote: chord tones on strong beats, pentatonic between, root at the cadence, in range', () => {
  for (let i = 0; i < 300; i++) {
    const d = `m${i}.example`;
    for (const ca of Object.keys(REGISTER)) {
      for (const chord of [D, Bm]) {
        const s = melodyNote(d, ca, chord, true, undefined, 0.3);
        assert.ok(chord.map((m) => m % 12).includes(s % 12));
        assert.ok(PENTA.has(melodyNote(d, ca, chord, false, undefined, 0.3) % 12));
        assert.equal(melodyNote(d, ca, chord, true, undefined, 0.9) % 12, chord[0] % 12);
        for (const n of [s, melodyNote(d, ca, chord, false, 70, 0.5)]) assert.ok(n >= FLOOR && n <= CEIL);
      }
    }
  }
});

test('melodyNote: same name, same context, same note; different chords can differ', () => {
  assert.equal(melodyNote('a.example', 'google', D, true, 70, 0.2), melodyNote('a.example', 'google', D, true, 70, 0.2));
  let differs = false;
  for (let i = 0; i < 50; i++) if (melodyNote(`c${i}.example`, 'other', D, true, 62, 0.2) !== melodyNote(`c${i}.example`, 'other', Bm, true, 62, 0.2)) differs = true;
  assert.ok(differs);
});

test('melodyNote: lines move by small steps, not leaps', () => {
  let prev;
  let leaps = 0;
  for (let i = 0; i < 400; i++) {
    const n = melodyNote(`s${i}.example`, 'letsencrypt', i % 32 < 16 ? D : Bm, i % 4 === 0, prev, (i % 64) / 64);
    if (prev !== undefined && Math.abs(n - prev) > 7) leaps++;
    prev = n;
  }
  assert.ok(leaps < 20, `${leaps} leaps over a fifth in 400 notes`);
});
