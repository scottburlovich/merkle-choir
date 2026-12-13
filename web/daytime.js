// Time of day for the landscape and ocean scenes: plain logic, no DOM, so it runs under node --test.
// The sun follows the visitor's local clock at a rough location taken from the browser's time zone: each
// IANA zone's principal city (zones.js, from the tz database). No IP address or location permission is
// used. Sunrise, sunset and solar noon come from the NOAA solar equations for that place and date.
import { LINKS, ZONES } from './zones.js';

export const PLAY_DAY_S = 60; // "play day": a whole day in about a minute
const RAD = Math.PI / 180;

// A rough location from an IANA time zone name: { lat, lon, country, zone }. Unknown zones fall back to a
// mid latitude and the longitude implied by the UTC offset (15 degrees an hour).
export function locate(zone, offsetMin = new Date().getTimezoneOffset()) {
  const name = ZONES[zone] ? zone : LINKS[zone];
  if (name) {
    const [lat, lon, country] = ZONES[name];
    return { lat, lon, country, zone: name };
  }
  return { lat: 45, lon: (-offsetMin / 60) * 15, country: null, zone: null };
}

// Day of year, 1-based, of a local date.
function dayOfYear(d) {
  return Math.floor((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(d.getFullYear(), 0, 0)) / 86400000);
}

// Local sunrise, sunset and solar noon in clock hours for a place and date (NOAA's equations: equation of
// time and declination from the fractional year; the sun's upper limb at the horizon, with refraction).
// offsetMin is Date.getTimezoneOffset() for that date (UTC minus local). Near the poles: polar night
// gives a sliver of day at noon, midnight sun a day of almost 24 hours, so the scene keeps working.
export function sunTimes(d, loc = { lat: 45, lon: (-d.getTimezoneOffset() / 60) * 15 }, offsetMin = d.getTimezoneOffset()) {
  const g = ((2 * Math.PI) / 365) * (dayOfYear(d) - 1);
  const eqtime = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const lat = loc.lat * RAD;
  const noon = (720 - 4 * loc.lon - eqtime - offsetMin) / 60; // local clock hours
  const cosHa = Math.cos(90.833 * RAD) / (Math.cos(lat) * Math.cos(decl)) - Math.tan(lat) * Math.tan(decl);
  const half = cosHa >= 1 ? 0.05 : cosHa <= -1 ? 11.95 : Math.acos(cosHa) / RAD / 15; // hours
  const wrap = (h) => ((h % 24) + 24) % 24;
  const rise = wrap(noon - half);
  return { rise, set: rise + 2 * half, noon: wrap(noon), polar: cosHa >= 1 ? 'night' : cosHa <= -1 ? 'day' : null };
}

// Sun elevation, normalised: 0 at sunrise and sunset, 1 at noon, -1 at midnight. `rising` is true before
// noon. `u` is how far through the day (sunrise 0 .. sunset 1) or the night (sunset 0 .. sunrise 1) it is:
// the sun's place on its arc by day, the moon's by night.
export function elevation(hour, { rise, set }) {
  const day = set - rise;
  const into = (((hour - rise) % 24) + 24) % 24; // hours since sunrise
  if (into <= day) {
    const u = into / day;
    return { e: Math.sin(Math.PI * u), rising: u < 0.5, u };
  }
  const u = (into - day) / (24 - day);
  return { e: -Math.sin(Math.PI * u), rising: u > 0.5, u };
}

// A body's place on its arc across the sky: up from the left horizon, over the top, down to the right.
// u: 0..1 through its time above the horizon.
export function skyArc(u, w, horizon, height) {
  return { x: w * (0.08 + 0.84 * u), y: horizon - Math.sin(Math.PI * u) * height };
}

// The campfire's size 0..1 at `hour`: out by day; built up over the FIRE_MIN minutes before sunset, so it is
// burning fully as the sun goes down; full all night; dying down over the FIRE_MIN before sunrise, out as it rises.
export const FIRE_MIN = 8;
export function fireAt(hour, { rise, set, polar }) {
  if (polar) return polar === 'night' ? 1 : 0;
  const ramp = FIRE_MIN / 60;
  const ahead = (t) => (((t - hour) % 24) + 24) % 24; // hours until t
  if (ahead(set) <= ramp) return 1 - ahead(set) / ramp;
  if (ahead(rise) <= ramp) return ahead(rise) / ramp;
  return ahead(rise) < ahead(set) ? 1 : 0; // sunrise comes first: it is night
}

// Smoke from the dead fire 0..1: thickest as it goes out at sunrise, thinning away over SMOKE_MIN.
export const SMOKE_MIN = 45;
export function smokeAt(hour, { rise, polar }) {
  if (polar) return 0;
  const since = (((hour - rise) % 24) + 24) % 24; // hours since sunrise
  return Math.max(0, 1 - since / (SMOKE_MIN / 60));
}

// Daylight 0..1: dark until the sun is well below the horizon, full once it is a little above it.
export const daylight = (e) => Math.min(1, Math.max(0, (e + 0.18) / 0.4));

// A clock that is live, set by hand (the scrubber), or playing a day fast from a given hour.
export function createClock(now = () => new Date(), ms = () => Date.now(), loc = null) {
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
    get location() {
      return loc;
    },
    sun() {
      const d = now();
      return sunTimes(d, loc ?? undefined, d.getTimezoneOffset());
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

// Moon phase on a date: 0 new, 0.25 first quarter, 0.5 full, 0.75 last quarter. Mean synodic month from
// the new moon of 2000-01-06 18:14 UTC: within about half a day, enough to draw. The phase is the same
// everywhere; the southern hemisphere sees it mirrored (the scene flips it by latitude).
const SYNODIC_DAYS = 29.530588853;
const NEW_MOON_2000 = Date.UTC(2000, 0, 6, 18, 14);
export function moonPhase(date) {
  const days = (date.getTime() - NEW_MOON_2000) / 86400000;
  return (((days / SYNODIC_DAYS) % 1) + 1) % 1;
}
