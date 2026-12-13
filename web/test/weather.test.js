import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CLEAR, PRESETS, approach, forSea, driftOf, fromConditions, nextFlash, season } from '../weather.js';

test('WMO codes map to scene weather', () => {
  assert.equal(fromConditions({ code: 0, cloud: 5 }).sky, 'clear');
  assert.equal(fromConditions({ code: 3, cloud: 100 }).cloud, 1);
  assert.equal(fromConditions({ code: 45 }).sky, 'fog');
  assert.equal(fromConditions({ code: 53 }).sky, 'rain');
  assert.ok(fromConditions({ code: 65 }).rain > fromConditions({ code: 61 }).rain);
  assert.equal(fromConditions({ code: 82 }).rain, 0.9);
  assert.equal(fromConditions({ code: 73 }).sky, 'snow');
  const storm = fromConditions({ code: 95, cloud: 40 });
  assert.equal(storm.sky, 'thunder');
  assert.equal(storm.storm, 1);
  assert.ok(storm.cloud >= 0.8, 'rain and storms come from a covered sky');
  assert.equal(fromConditions({ code: 0, wind: 40 }).wind, 1);
});

test('every preset and mapped state has every field in 0..1', () => {
  const states = [...Object.values(PRESETS), ...[0, 2, 45, 55, 63, 67, 75, 86, 99].map((code) => fromConditions({ code, cloud: 50, rain: 9, snow: 9, wind: 9 }))];
  for (const s of states) for (const f of ['cloud', 'rain', 'snow', 'fog', 'storm', 'wind']) assert.ok(s[f] >= 0 && s[f] <= 1, `${s.sky}.${f}`);
});

test('weather drifts toward its target', () => {
  const half = approach(CLEAR, PRESETS.rain, 0.5);
  assert.equal(half.sky, 'rain');
  assert.ok(Math.abs(half.rain - PRESETS.rain.rain / 2) < 1e-9);
  assert.deepEqual(approach(CLEAR, PRESETS.rain, 1), { ...PRESETS.rain });
});

test('seasons follow the hemisphere', () => {
  const dec = new Date(2026, 11, 12);
  const apr = new Date(2026, 3, 1);
  assert.equal(season(dec, 43.65), 'winter'); // Toronto
  assert.equal(season(dec, -33.87), 'summer'); // Sydney
  assert.equal(season(apr, 51.5), 'spring');
  assert.equal(season(apr, -33.87), 'autumn');
  assert.equal(season(new Date(2026, 8, 1), 48.8), 'autumn');
  assert.equal(season(dec, 1.3), 'summer'); // Singapore: no winter
});

test('what drifts by day depends on season and cold', () => {
  assert.equal(driftOf('spring', 12, CLEAR), 'petal');
  assert.equal(driftOf('summer', 25, CLEAR), 'seed');
  assert.equal(driftOf('autumn', 10, CLEAR), 'leaf');
  assert.equal(driftOf('winter', -3, CLEAR), 'snow');
  assert.equal(driftOf('winter', 8, CLEAR), 'seed');
  assert.equal(driftOf('winter', null, CLEAR), 'seed', 'no temperature (demo): not assumed cold');
  assert.equal(driftOf('summer', 20, PRESETS.snow), 'snow');
});

test('lightning comes every 8-30 s, thunder 0.3-15 s after (100 m to 5 km); a good share close', () => {
  for (const r of [0, 0.5, 0.999]) {
    const f = nextFlash(() => r);
    assert.ok(f.wait >= 8 && f.wait <= 30 && f.rumble >= 0.3 && f.rumble <= 15);
  }
  let near = 0;
  for (let i = 0; i < 1000; i++) near += nextFlash(() => (i + 0.5) / 1000).rumble < 3;
  assert.ok(near > 150 && near < 400, `${near} of 1000 within a kilometre`);
});

test('no snow falls on a tropical sea and no rain on a polar one', () => {
  assert.deepEqual(forSea(PRESETS.snow, 'tropical'), { ...PRESETS.snow, rain: 0.6, snow: 0 });
  assert.deepEqual(forSea(PRESETS.rain, 'polar'), { ...PRESETS.rain, rain: 0, snow: 0.65 });
  assert.equal(forSea(PRESETS.thunder, 'polar').rain, 0, 'a polar storm is a blizzard');
  assert.equal(forSea(PRESETS.rain, 'tropical'), PRESETS.rain);
  assert.equal(forSea(PRESETS.snow, 'temperate'), PRESETS.snow);
});

test('when the weather clears, rain and snow stop well before the clouds have gone', () => {
  let s = { ...PRESETS.thunder };
  for (let i = 0; i < 120; i++) s = approach(s, CLEAR, 1 - Math.exp(-(1 / 60) / 1.6)); // two seconds at 60 fps
  assert.ok(s.rain < 0.05, `rain ${s.rain.toFixed(3)} after 2 s`);
  assert.ok(s.cloud > 0.2, `cloud ${s.cloud.toFixed(2)} after 2 s: still clearing`);
  let r = { ...CLEAR };
  for (let i = 0; i < 120; i++) r = approach(r, PRESETS.rain, 1 - Math.exp(-(1 / 60) / 1.6));
  assert.ok(r.rain > 0.4 && r.rain < 0.65, 'rain still comes on at the ordinary rate');
});

test('blizzard: a storm of snow, wind and gusts, with no rain', () => {
  const b = PRESETS.blizzard;
  assert.equal(b.sky, 'blizzard');
  assert.equal(b.rain, 0);
  assert.ok(b.snow >= 0.9 && b.storm === 1 && b.wind >= 0.85, 'heavy snow in a full storm wind');
  assert.equal(forSea(b, 'tropical').snow, 0, 'on a tropical sea it falls as rain');
});
