import { test } from 'node:test';
import assert from 'node:assert/strict';
import { certFacts, createSparks, truncate, SPARK_MAX, SPARK_MS, MAX_LEN } from '../visuals.js';

const item = (d) => ({ d, ca: 'letsencrypt' });

test('sparks are capped at 120, oldest evicted first', () => {
  const s = createSparks();
  for (let i = 0; i < SPARK_MAX + 30; i++) s.add(item(`n${i}.example`), 'note', i, {});
  assert.equal(s.size, SPARK_MAX);
  assert.equal(s.all()[0].item.d, 'n30.example');
});

test('sparks live 8 s', () => {
  const s = createSparks();
  s.add(item('a.example'), 'note', 0, {});
  s.add(item('b.example'), 'note', 1000, {});
  s.expire(SPARK_MS - 1);
  assert.equal(s.size, 2);
  s.expire(SPARK_MS);
  assert.equal(s.size, 1);
  s.clear();
  assert.equal(s.size, 0);
});

test('hit() finds any spark under the pointer, newest on top', () => {
  const s = createSparks();
  const box = { x: 10, y: 10, w: 100, h: 16 };
  Object.assign(s.add(item('old.example'), 'sus', 0, {}), { box });
  Object.assign(s.add(item('new.example'), 'sus', 1, {}), { box });
  assert.equal(s.hit(50, 15).item.d, 'new.example');
  Object.assign(s.add(item('note.example'), 'note', 2, {}), { box });
  assert.equal(s.hit(50, 15).item.d, 'note.example', 'ordinary names have a card too');
  assert.equal(s.hit(200, 15), null);
});

test('display text is truncated to 64 characters', () => {
  assert.equal(truncate('a'.repeat(MAX_LEN)), 'a'.repeat(MAX_LEN));
  const t = truncate('b'.repeat(200));
  assert.equal(t.length, MAX_LEN);
  assert.ok(t.endsWith('…'));
});

test('drop() removes the matching sparks only', () => {
  const s = createSparks();
  s.add(item('a.example'), 'note', 0, {});
  s.add(item('b.example'), 'sus', 0, {});
  s.drop((x) => x.kind === 'note');
  assert.deepEqual(s.all().map((x) => x.item.d), ['b.example']);
});

test('hover card: issuer, validity, fingerprint and log from the entry; the issuer bucket when there are none', () => {
  const fp = 'ab'.repeat(32);
  const rows = Object.fromEntries(certFacts({ ca: 'letsencrypt', i: { iss: "Let's Encrypt R11", nb: Date.UTC(2026, 11, 12, 9, 30), na: Date.UTC(2027, 2, 12, 9, 29), fp, pre: true, log: 'argon2026h2' } }));
  assert.equal(rows.issuer, "Let's Encrypt R11");
  assert.equal(rows['valid from'], '2026-12-12 09:30 UTC');
  assert.equal(rows.expires, '2027-03-12 09:29 UTC');
  assert.equal(rows['sha-256 (precert)'], 'ab:'.repeat(15) + 'ab…');
  assert.equal(rows.log, 'argon2026h2');
  assert.deepEqual(certFacts({ ca: 'google' }), [['issuer', 'Google Trust Services']], 'the demo: issuer only');
});
