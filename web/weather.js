// Weather and seasons for the landscape and ocean scenes: plain logic, no DOM, so it runs under
// node --test. Live conditions come from the server's /weather (Open-Meteo, CC BY 4.0); without them
// the sky stays clear.

// What the scenes draw: each field 0..1 (sky is the headline state, for the control and for sound).
export const CLEAR = Object.freeze({ sky: 'clear', cloud: 0, rain: 0, snow: 0, fog: 0, storm: 0, wind: 0.15 });

// Settings for the weather control, so every state can be seen whatever the real weather is.
export const PRESETS = Object.freeze({
  clear: CLEAR,
  cloudy: { sky: 'cloudy', cloud: 0.85, rain: 0, snow: 0, fog: 0, storm: 0, wind: 0.35 },
  rain: { sky: 'rain', cloud: 1, rain: 0.65, snow: 0, fog: 0.15, storm: 0, wind: 0.45 },
  snow: { sky: 'snow', cloud: 0.9, rain: 0, snow: 0.6, fog: 0.1, storm: 0, wind: 0.25 },
  fog: { sky: 'fog', cloud: 0.6, rain: 0, snow: 0, fog: 0.85, storm: 0, wind: 0.05 },
  thunder: { sky: 'thunder', cloud: 1, rain: 0.85, snow: 0, fog: 0.1, storm: 1, wind: 0.85 },
  // A storm's wind and gusts with heavy snow and no lightning; the fog is the white-out of blowing snow.
  blizzard: { sky: 'blizzard', cloud: 1, rain: 0, snow: 1, fog: 0.5, storm: 1, wind: 0.9 },
});

const clamp = (v) => Math.max(0, Math.min(1, v));

// The weather as it falls on a given sea: no snow on a tropical sea (it comes down as rain), and on a
// polar sea what falls is snow.
export function forSea(s, sea) {
  if (sea === 'tropical' && s.snow) return { ...s, rain: Math.max(s.rain, s.snow), snow: 0 };
  if (sea === 'polar' && s.rain) return { ...s, snow: Math.max(s.snow, s.rain), rain: 0 };
  return s;
}

// Server conditions ({code: WMO, cloud %, rain mm, snow cm, wind m/s, temp °C}) to a scene state.
export function fromConditions({ code, cloud = 0, rain = 0, snow = 0, wind = 0 }) {
  const s = { ...CLEAR, cloud: clamp(cloud / 100), wind: clamp(wind / 14) };
  const level = (light, mid, heavy) => ({ [light]: 0.3, [mid]: 0.6, [heavy]: 0.9 });
  if (code === 45 || code === 48) Object.assign(s, { sky: 'fog', fog: 0.85 });
  else if (code >= 51 && code <= 57) Object.assign(s, { sky: 'rain', rain: 0.25, fog: 0.15 }); // drizzle
  else if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) {
    const lv = { ...level(61, 63, 65), ...level(80, 81, 82), 66: 0.3, 67: 0.9 }[code];
    Object.assign(s, { sky: 'rain', rain: Math.max(lv, clamp(rain / 2)) });
  } else if ((code >= 71 && code <= 77) || code === 85 || code === 86) {
    const lv = { ...level(71, 73, 75), 77: 0.3, 85: 0.4, 86: 0.85 }[code];
    Object.assign(s, { sky: 'snow', snow: Math.max(lv, clamp(snow / 1.5)) });
  } else if (code >= 95) Object.assign(s, { sky: 'thunder', rain: 0.85, storm: 1 });
  else if (code >= 2) s.sky = 'cloudy';
  if (s.sky !== 'clear' && s.sky !== 'cloudy') s.cloud = Math.max(s.cloud, 0.8);
  return s;
}

// Move a state toward a target by `k` (0..1), so weather changes drift in rather than cut.
export function approach(from, to, k) {
  if (k >= 1) return { ...to };
  const out = { sky: to.sky };
  // Rain and snow stop three times faster than the clouds clear: easing them at one rate left a thin
  // drizzle hanging on long after the sky had changed.
  const stop = 1 - (1 - k) ** 3;
  for (const f of ['cloud', 'rain', 'snow', 'fog', 'storm', 'wind']) out[f] = from[f] + (to[f] - from[f]) * ((f === 'rain' || f === 'snow') && to[f] < from[f] ? stop : k);
  return out;
}

// Season by date and latitude, flipped in the southern hemisphere; meteorological seasons (whole
// months). Near the equator there is no winter or autumn to speak of, so it stays summer.
export const SEASONS = ['winter', 'spring', 'summer', 'autumn'];
export function season(date, lat) {
  if (Math.abs(lat) < 23.5) return 'summer';
  const m = date.getMonth(); // 0 = January
  const north = SEASONS[Math.floor(((m + 1) % 12) / 3)];
  return lat >= 0 ? north : SEASONS[(SEASONS.indexOf(north) + 2) % 4];
}

// What drifts past the names by day in landscape: blossom, seeds, leaves, or snow when it is cold.
export function driftOf(seasonName, temp, wx) {
  if (wx.snow > 0.2) return 'snow';
  if (seasonName === 'spring') return 'petal';
  if (seasonName === 'autumn') return 'leaf';
  if (seasonName === 'winter' && temp != null && temp < 2) return 'snow';
  return 'seed';
}

// A gust at time t (ms, performance.now()): 0 at the steady base wind, up to 1 at a gust's height.
// Storm gusts are sharp and brief, one every 5 s or so: each slams in over 0.4 s, holds 0.4-1.4 s and drops
// away within a second. Worked out from the time alone, so the picture and the sound share them.
const slotHash = (n, k) => { const x = Math.sin(n * 127.1 + k * 311.7) * 43758.5453; return x - Math.floor(x); };
export function gustAt(t) {
  const SLOT = 5000;
  const n = Math.floor(t / SLOT);
  let g = 0;
  for (const m of [n - 1, n]) {
    if (slotHash(m, 1) < 0.2) continue; // now and then a lull with no gust
    const start = m * SLOT + slotHash(m, 2) * 2500;
    const hold = 400 + slotHash(m, 3) * 1000;
    const peak = 0.6 + 0.4 * slotHash(m, 4);
    const u = t - start;
    const rise = Math.min(1, Math.max(0, u / 400));
    const fall = Math.min(1, Math.max(0, 1 - (u - 400 - hold) / 1000));
    const k = Math.min(rise, fall);
    g = Math.max(g, peak * k * k * (3 - 2 * k));
  }
  return g;
}

// Seconds to the next lightning flash in a storm (one every 8-30 s), and the thunder's delay after it:
// sound travels about 3 s a kilometre, and the strike is from 100 m to 5 km off, most a few km away
// with now and then one right on top of the camp. The scene places the bolt by the same delay.
export function nextFlash(random = Math.random) {
  return { wait: 8 + random() * 22, rumble: 0.3 + random() ** 1.4 * 14.7 };
}
