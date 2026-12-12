import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSparks, truncate, SPARK_MAX, SPARK_MS, MAX_LEN } from '../visuals.js';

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

test('hit() finds only suspicious sparks, newest on top', () => {
  const s = createSparks();
  const box = { x: 10, y: 10, w: 100, h: 16 };
  Object.assign(s.add(item('note.example'), 'note', 0, {}), { box });
  Object.assign(s.add(item('old.example'), 'sus', 0, {}), { box });
  Object.assign(s.add(item('new.example'), 'sus', 1, {}), { box });
  assert.equal(s.hit(50, 15).item.d, 'new.example');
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
