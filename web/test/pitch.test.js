import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fnv1a, degree, midiFor, SCALE, FLOOR, CEIL, REGISTER } from '../pitch.js';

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
