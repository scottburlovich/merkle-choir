// Scheduler: plain logic, no Tone and no DOM, so it runs under node --test.
// The server's sample is a menu, not a queue: most candidates are deliberately dropped.
import { melodyNote } from './pitch.js';

export const BPM = 84;
export const SLOTS_PER_SEC = (BPM / 60) * 4; // 16th notes: 5.6 slots/s
export const POOL_MAX = 8;
export const FRESH_MS = 2000; // max time a candidate may wait in the pool
// shortcut: mirrors the server's default stream.maxEventAge; send it in the event if it ever becomes per-deployment.
export const MAX_EVENT_AGE_MS = 120000;
export const ACCENT_COOLDOWN = 3; // played note slots after an accent
export const SOUR_EVERY_MS = 4000;
export const DENSITY_MIN = 0.4;
export const DENSITY_MAX = 1.0;

export const EXTRA_SHARE = 0.2; // chance of a second note in a slot, as a share of density

// Smoothed issuances/s -> probability that a slot plays: 20/s -> 0.4, 800/s and above -> 1.0.
// Raised from 0.15-0.6 at the owner's listening check; with extra() the demo plays ~4.5 notes/s.
export function density(rate) {
  if (!(rate > 0)) return DENSITY_MIN;
  const d = DENSITY_MIN + ((DENSITY_MAX - DENSITY_MIN) * Math.log10(rate / 20)) / Math.log10(40);
  return Math.min(DENSITY_MAX, Math.max(DENSITY_MIN, d));
}

// Where in the bar a note may land, as a share of density: on the beat, then the 8ths, seldom the
// 16ths between; the last beat of every second bar mostly rests, so phrases breathe. Notes on any
// 16th with equal chance sounded generated.
export function placement(index) {
  if (index % 32 >= 28) return 0.15;
  const s = index % 4;
  return s === 0 ? 1 : s === 2 ? 0.75 : 0.35;
}

// Same rule for notes, accents and sus.
export function expired(item, now) {
  const waited = now - item.arrived;
  return waited > FRESH_MS || item.a + waited > MAX_EVENT_AGE_MS;
}

// harmony(index) -> { chord: [midi...], phase: 0..1 through the 4-bar phrase }; the page passes the
// current scene's groove so notes follow its chords.
const D_MAJOR = { chord: [50, 54, 57], phase: 0 };

export function createScheduler({ random = Math.random, harmony = () => D_MAJOR } = {}) {
  let pool = [];
  let rate = 0;
  let cooldown = 0;
  let lastSour = -Infinity;

  const purge = (now) => {
    pool = pool.filter((c) => !expired(c, now));
  };

  const last = {}; // previous note per CA voice, for smooth lines

  // Uniform among candidates, which keeps the server's per-CA mix; the chosen item leaves the pool.
  const take = (candidates) => {
    const item = candidates[Math.floor(random() * candidates.length)];
    pool = pool.filter((c) => c !== item);
    return item;
  };

  // Pitch follows the harmony; loudness swells over the 4-bar phrase (64 slots).
  const noteAction = (item, index, gain) => {
    const { chord, phase } = harmony(index);
    const midi = melodyNote(item.d, item.ca, chord, index % 4 === 0, last[item.ca], phase);
    last[item.ca] = midi;
    const lean = index % 4 === 0 ? 1 : 0.82; // a player leans on the beat
    return { type: 'note', item, midi, velocity: gain * lean * (0.55 + 0.35 * Math.sin(((index % 64) / 64) * Math.PI)) };
  };

  return {
    get size() {
      return pool.length;
    },
    get rate() {
      return rate;
    },

    // Drop everything waiting: on resume, visibility return, reconnect and feed recovery.
    clear() {
      pool = [];
    },

    // Take one server event. Notes and accents go to the pool; sus items are decided now and
    // returned as actions, every fresh one audible: {type:'sour'} plays the full chord (at most
    // one every 4 s), {type:'sting'} a short, quieter sour sting while the chord is on cooldown.
    // A stale sus returns nothing: it only appears in the counters.
    ingest(ev, now) {
      const perSec = (ev.counts?.issuances ?? 0) * 2; // one tick is 500 ms
      rate = rate === 0 ? perSec : rate * 0.8 + perSec * 0.2;

      for (const n of ev.notes ?? []) pool.push({ kind: 'note', d: n.d, u: n.u, ca: n.ca, a: n.a, arrived: now });
      for (const x of ev.accents ?? []) pool.push({ kind: 'accent', accent: x.kind, d: x.d, ca: x.ca, a: x.a, arrived: now });
      if (pool.length > POOL_MAX) pool = pool.slice(-POOL_MAX); // oldest first out

      const actions = [];
      for (const s of ev.sus ?? []) {
        const item = { kind: 'sus', d: s.d, u: s.u, ca: s.ca, a: s.a, score: s.score, why: s.why, arrived: now };
        if (expired(item, now)) continue;
        if (now - lastSour >= SOUR_EVERY_MS) {
          lastSour = now;
          actions.push({ type: 'sour', item });
        } else {
          actions.push({ type: 'sting', item });
        }
      }
      return actions;
    },

    // Decide one 16th-note slot. Returns null (silence) or a play action; the chosen item leaves the pool,
    // so each issuance is played and drawn at most once.
    slot(index, now) {
      purge(now);
      if (pool.length === 0 || random() >= density(rate) * placement(index)) return null;

      const notes = pool.filter((c) => c.kind === 'note');
      const accents = pool.filter((c) => c.kind === 'accent');
      const useAccent = accents.length > 0 && (cooldown === 0 || notes.length === 0);
      const candidates = useAccent ? accents : notes;
      if (candidates.length === 0) return null;
      const item = take(candidates);

      if (item.kind === 'accent') {
        cooldown = ACCENT_COOLDOWN;
        const { chord, phase } = harmony(index);
        return { type: 'accent', item, midi: melodyNote(item.d, 'other', chord, true, undefined, Math.min(phase, 0.8)) };
      }
      cooldown = Math.max(0, cooldown - 1);
      return noteAction(item, index, 1);
    },

    // A second, quieter note in the same slot (a dyad, on the beat only), never an accent. Call after slot().
    extra(index, now) {
      purge(now);
      if (index % 4 !== 0 || random() >= density(rate) * EXTRA_SHARE) return null;
      const notes = pool.filter((c) => c.kind === 'note');
      if (notes.length === 0) return null;
      return noteAction(take(notes), index, 0.7);
    },
  };
}
