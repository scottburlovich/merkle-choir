import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PLAY_DAY_S, createClock, daylight, elevation, mix, palette, sunTimes } from '../daytime.js';

test('sunrise and sunset are plausible through the year, longest in June', () => {
  const june = sunTimes(new Date(2026, 5, 21));
  const dec = sunTimes(new Date(2026, 11, 21));
  const len = (s) => s.set - s.rise;
  assert.ok(len(june) > 15 && len(june) < 16, `june ${len(june)}`);
  assert.ok(len(dec) > 8.5 && len(dec) < 9.5, `dec ${len(dec)}`);
  for (const s of [june, dec]) assert.ok(s.rise > 3 && s.rise < 9 && s.set > 15 && s.set < 22);
});

test('elevation: 0 at sunrise and sunset, 1 at noon, -1 at midnight, continuous', () => {
  const sun = { rise: 6, set: 18 };
  assert.ok(Math.abs(elevation(6, sun).e) < 1e-9);
  assert.ok(Math.abs(elevation(18, sun).e) < 1e-9);
  assert.ok(Math.abs(elevation(12, sun).e - 1) < 1e-9);
  assert.ok(Math.abs(elevation(0, sun).e + 1) < 1e-9);
  assert.equal(elevation(8, sun).rising, true);
  assert.equal(elevation(16, sun).rising, false);
  assert.equal(elevation(4, sun).rising, true, 'before dawn the sun is on its way up');
  let prev = elevation(0, sun).e;
  for (let h = 0.01; h <= 24; h += 0.01) {
    const e = elevation(h, sun).e;
    assert.ok(Math.abs(e - prev) < 0.01, `jump at ${h}`);
    prev = e;
  }
});

test('daylight is 0 deep in the night and 1 by mid-morning', () => {
  assert.equal(daylight(-1), 0);
  assert.equal(daylight(-0.2), 0);
  assert.equal(daylight(0.3), 1);
  assert.ok(daylight(0) > 0 && daylight(0) < 1);
});

test('the clock is live, then manual on a scrub, then plays one day fast and returns to live', () => {
  let t = 0;
  const clock = createClock(() => new Date(2026, 0, 1, 9, 30), () => t);
  assert.equal(clock.mode, 'live');
  assert.equal(clock.hour(), 9.5);
  clock.set(25);
  assert.equal(clock.mode, 'manual');
  assert.equal(clock.hour(), 1);
  clock.set(18);
  clock.play();
  t = (PLAY_DAY_S * 1000) / 4;
  assert.ok(Math.abs(clock.hour() - 0) < 1e-9, 'a quarter of the run is six hours later: midnight');
  t = PLAY_DAY_S * 1000 + 1;
  assert.equal(clock.hour(), 9.5);
  assert.equal(clock.mode, 'live');
});

test('palette: night is dark with stars, noon is bright with none, colours are valid', () => {
  const lum = (hex) => {
    const n = parseInt(hex.slice(1), 16);
    return ((n >> 16) & 255) + ((n >> 8) & 255) + (n & 255);
  };
  const night = palette(-1);
  const noon = palette(1);
  assert.equal(night.stars, 1);
  assert.equal(noon.stars, 0);
  assert.ok(lum(noon.sky[0]) > lum(night.sky[0]) + 200);
  for (let e = -1; e <= 1; e += 0.05) {
    const p = palette(e);
    for (const c of [...p.sky, ...p.ridge, ...p.haze]) assert.match(c, /^#[0-9a-f]{6}$/);
  }
  assert.equal(mix('#000000', '#ffffff', 0.5), '#808080');
});

test('sunset colours stay warm but never red (red is the suspicious signal)', () => {
  for (let e = -0.2; e <= 0.3; e += 0.02) {
    for (const c of palette(e).sky) {
      const n = parseInt(c.slice(1), 16);
      const [r, g] = [(n >> 16) & 255, (n >> 8) & 255];
      assert.ok(!(r > 180 && g < 0.55 * r), `${c} at ${e.toFixed(2)} reads as red`);
    }
  }
});
