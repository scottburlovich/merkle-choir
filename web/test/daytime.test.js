import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PLAY_DAY_S, createClock, daylight, elevation, locate, mix, moonPhase, palette, skyArc, sunTimes } from '../daytime.js';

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

test('the sun moves on an arc, not two straight lines: a quarter of the way it is already 70% up', () => {
  const w = 1000;
  const at = (u) => skyArc(u, w, 600, 400);
  assert.equal(at(0).y, 600);
  assert.ok(Math.abs(at(1).y - 600) < 1e-9);
  assert.equal(at(0.5).y, 200);
  assert.ok(Math.abs(600 - at(0.25).y - 400 * Math.SQRT1_2) < 1e-9, 'a straight line would be 50% up');
  assert.ok(Math.abs(at(0.25).y - at(0.75).y) < 1e-9, 'symmetric');
  for (let u = 0.01; u <= 1; u += 0.01) assert.ok(at(u).x > at(u - 0.01).x, 'always moving right');
});

test('elevation gives the fraction of the day, or of the night, that has passed', () => {
  const sun = { rise: 6, set: 18 };
  assert.equal(elevation(6, sun).u, 0);
  assert.equal(elevation(12, sun).u, 0.5);
  assert.equal(elevation(0, sun).u, 0.5, 'midnight is halfway through the night');
  assert.ok(elevation(5.9, sun).u > 0.99);
});

// Expected times are the usual published sunrise and sunset for these places and dates, to the minute,
// written in by hand (not fetched); the tolerance is 6 minutes.
const hm = (h) => `${Math.floor(h)}:${String(Math.round((h % 1) * 60)).padStart(2, '0')}`;
const near = (got, h, m, tol = 6 / 60) => assert.ok(Math.abs(got - (h + m / 60)) <= tol, `got ${hm(got)}, want ${h}:${m}`);

test('sun times match published values for real places', () => {
  const toronto = sunTimes(new Date(2026, 5, 21), { lat: 43.65, lon: -79.38 }, 240); // EDT
  near(toronto.rise, 5, 36);
  near(toronto.set, 21, 3);
  near(toronto.noon, 13, 19);
  const sydney = sunTimes(new Date(2026, 11, 21), { lat: -33.87, lon: 151.22 }, -660); // AEDT
  near(sydney.rise, 5, 41);
  near(sydney.set, 20, 5);
  const london = sunTimes(new Date(2026, 11, 21), { lat: 51.51, lon: -0.13 }, 0);
  near(london.rise, 8, 4);
  near(london.set, 15, 54);
});

test('near the poles: polar night is a sliver of day, midnight sun is nearly all day', () => {
  const tromso = { lat: 69.65, lon: 18.96 };
  const dec = sunTimes(new Date(2026, 11, 21), tromso, -60);
  assert.equal(dec.polar, 'night');
  assert.ok(dec.set - dec.rise < 0.2);
  const jun = sunTimes(new Date(2026, 5, 21), tromso, -120);
  assert.equal(jun.polar, 'day');
  assert.ok(jun.set - jun.rise > 23.8);
  for (const s of [dec, jun]) for (let h = 0; h < 24; h += 0.5) assert.ok(Number.isFinite(elevation(h, s).e));
});

test('elevation still works when sunset falls after midnight on the clock', () => {
  const sun = { rise: 22, set: 34 }; // a day from 22:00 to 10:00 the next morning
  assert.ok(Math.abs(elevation(4, sun).e - 1) < 1e-9, 'noon at 04:00');
  assert.ok(elevation(16, sun).e < -0.99, 'midnight at 16:00');
});

test('a rough location comes from the time zone, including old link names', () => {
  assert.deepEqual(locate('America/Toronto'), { lat: 43.65, lon: -79.38, country: 'CA', zone: 'America/Toronto' });
  assert.equal(locate('US/Eastern').zone, 'America/New_York');
  assert.equal(locate('Asia/Calcutta').zone, 'Asia/Kolkata');
  assert.ok(locate('Australia/Sydney').lat < 0, 'southern hemisphere');
  const unknown = locate('Mars/Base', 300);
  assert.equal(unknown.zone, null);
  assert.equal(unknown.lon, -75);
});

test('moon phase matches known new and full moons', () => {
  const off = (p, want) => Math.min(Math.abs(p - want), 1 - Math.abs(p - want));
  assert.ok(off(moonPhase(new Date(Date.UTC(2024, 3, 8, 18, 21))), 0) < 0.03, 'new moon: the eclipse of 8 April 2024');
  assert.ok(off(moonPhase(new Date(Date.UTC(2024, 3, 23, 23, 49))), 0.5) < 0.03, 'full moon of 23 April 2024');
  const p = moonPhase(new Date());
  assert.ok(p >= 0 && p < 1);
});

test('the campfire builds up before sunset and dies down before sunrise, over FIRE_MIN minutes', async () => {
  const { fireAt, FIRE_MIN } = await import('../daytime.js');
  const sun = { rise: 7, set: 17 };
  const m = FIRE_MIN / 60;
  assert.equal(fireAt(12, sun), 0, 'out at noon');
  assert.equal(fireAt(17 - m - 0.01, sun), 0, 'not yet lit just before the build-up');
  assert.ok(Math.abs(fireAt(17 - m / 2, sun) - 0.5) < 1e-9, 'half built midway');
  assert.equal(fireAt(17, sun), 1, 'full at sunset');
  assert.equal(fireAt(23, sun), 1, 'full all night');
  assert.equal(fireAt(2, sun), 1, 'and past midnight');
  assert.ok(Math.abs(fireAt(7 - m / 2, sun) - 0.5) < 1e-9, 'half down midway to sunrise');
  assert.equal(fireAt(7, sun), 0, 'out as the sun rises');
  assert.equal(fireAt(12, { rise: 0, set: 0, polar: 'night' }), 1, 'polar night: burning');
  assert.equal(fireAt(0, { rise: 0, set: 24, polar: 'day' }), 0, 'midnight sun: out');
});

test('the dead fire smokes after sunrise, thinning away over SMOKE_MIN minutes', async () => {
  const { smokeAt, SMOKE_MIN } = await import('../daytime.js');
  const sun = { rise: 7, set: 17 };
  const m = SMOKE_MIN / 60;
  assert.equal(smokeAt(7, sun), 1, 'thickest as it goes out');
  assert.ok(Math.abs(smokeAt(7 + m / 2, sun) - 0.5) < 1e-9, 'half way through');
  assert.equal(smokeAt(7 + m, sun), 0, 'gone after SMOKE_MIN');
  assert.equal(smokeAt(6.9, sun), 0, 'none while it still burns');
  assert.equal(smokeAt(20, sun), 0, 'none in the evening');
});
