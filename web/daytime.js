// Time of day for the landscape and ocean scenes: plain logic, no DOM, so it runs under node --test.
// The sun follows the visitor's local clock. No location is asked for: day length comes from the date at a
// nominal mid latitude, so sunrise and sunset are approximate (the proposal's T2).

const LAT = (45 * Math.PI) / 180;
export const PLAY_DAY_S = 60; // "play day": a whole day in about a minute

// Day of year, 0-based.
function dayOfYear(d) {
  return Math.floor((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(d.getFullYear(), 0, 1)) / 86400000);
}

// Local sunrise and sunset in hours (0..24). Solar noon is 12:00, or 13:00 while daylight saving is on.
export function sunTimes(d) {
  const decl = (-23.44 * Math.PI) / 180 * Math.cos((2 * Math.PI * (dayOfYear(d) + 10)) / 365);
  const half = (Math.acos(-Math.tan(LAT) * Math.tan(decl)) * 12) / Math.PI; // half the day length, hours
  const jan = new Date(d.getFullYear(), 0, 1).getTimezoneOffset();
  const jul = new Date(d.getFullYear(), 6, 1).getTimezoneOffset();
  const noon = 12 + (d.getTimezoneOffset() < Math.max(jan, jul) ? 1 : 0);
  return { rise: noon - half, set: noon + half };
}

// Sun elevation, normalised: 0 at sunrise and sunset, 1 at noon, -1 at midnight. `rising` is true before noon.
export function elevation(hour, { rise, set }) {
  const h = ((hour % 24) + 24) % 24;
  if (h >= rise && h <= set) return { e: Math.sin((Math.PI * (h - rise)) / (set - rise)), rising: h < (rise + set) / 2 };
  const night = 24 - (set - rise);
  const into = (h - set + 24) % 24; // hours since sunset
  return { e: -Math.sin((Math.PI * into) / night), rising: into > night / 2 };
}

// Daylight 0..1: dark until the sun is well below the horizon, full once it is a little above it.
export const daylight = (e) => Math.min(1, Math.max(0, (e + 0.18) / 0.4));

// A clock that is live, set by hand (the scrubber), or playing a day fast from a given hour.
export function createClock(now = () => new Date(), ms = () => Date.now()) {
  let mode = 'live';
  let manual = 12;
  let from = 0;
  let started = 0;
  const live = () => {
    const d = now();
    return d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600;
  };
  return {
    get mode() {
      return mode;
    },
    hour() {
      if (mode === 'manual') return manual;
      if (mode === 'play') {
        const h = from + ((ms() - started) / 1000) * (24 / PLAY_DAY_S);
        if (h - from >= 24) {
          mode = 'live'; // one full day, then back to now
          return live();
        }
        return h % 24;
      }
      return live();
    },
    set(hour) {
      mode = 'manual';
      manual = ((hour % 24) + 24) % 24;
    },
    play() {
      from = this.hour();
      started = ms();
      mode = 'play';
    },
    live() {
      mode = 'live';
    },
    sun() {
      return sunTimes(now());
    },
  };
}

// --- colour keyframes by elevation. Sunsets stay orange and pink, never red: red is the suspicious signal.

export function mix(a, b, t) {
  const pa = parseInt(a.slice(1), 16);
  const pb = parseInt(b.slice(1), 16);
  const ch = (s) => Math.round(((pa >> s) & 255) * (1 - t) + ((pb >> s) & 255) * t);
  return `#${((1 << 24) | (ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).slice(1)}`;
}

// Landscape: sky gradient (top to horizon), the four ridges far to near, haze over the three far ones.
const KEYS = [
  { e: -1, sky: ['#03050f', '#080b22', '#11132e', '#1b1a3a', '#242043', '#2a2448'], ridge: ['#1a1830', '#121226', '#0b0c1a', '#05060b'], haze: ['#2c2850', '#221f40', '#1a1832'], stars: 1 },
  { e: -0.12, sky: ['#050817', '#121536', '#33244a', '#6e3f58', '#a25a58', '#b8705c'], ridge: ['#3c2d4f', '#271f3c', '#151529', '#08090f'], haze: ['#b0686a', '#8a4f60', '#4c3352'], stars: 0.75 },
  { e: 0.04, sky: ['#2b3a6b', '#5a5c8e', '#b07a8c', '#e59a7c', '#f4b878', '#f7cf8e'], ridge: ['#5a4a6a', '#3e3554', '#262238', '#100f18'], haze: ['#f0a88a', '#c98a80', '#7a5a6a'], stars: 0.1 },
  { e: 0.2, sky: ['#4a78b8', '#6f97c8', '#a9b9cf', '#e4c79e', '#f2cf92', '#f5d9a2'], ridge: ['#6b7090', '#4c5670', '#2f3a48', '#141a1e'], haze: ['#e8c9a0', '#b8a890', '#6e7078'], stars: 0 },
  { e: 1, sky: ['#2f6fb8', '#4a86c6', '#6fa2d4', '#93bbdd', '#b3cfe4', '#c7dbe6'], ridge: ['#7b8fa8', '#56708a', '#35505e', '#18262a'], haze: ['#c4d6e2', '#9fb6c4', '#6e8a94'], stars: 0 },
];

export function palette(e) {
  let i = 0;
  while (i < KEYS.length - 2 && e > KEYS[i + 1].e) i++;
  const a = KEYS[i];
  const b = KEYS[i + 1];
  const t = Math.min(1, Math.max(0, (e - a.e) / (b.e - a.e)));
  const m = (x, y) => x.map((c, k) => mix(c, y[k], t));
  return { sky: m(a.sky, b.sky), ridge: m(a.ridge, b.ridge), haze: m(a.haze, b.haze), stars: a.stars + (b.stars - a.stars) * t };
}
