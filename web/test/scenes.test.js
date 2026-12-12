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
