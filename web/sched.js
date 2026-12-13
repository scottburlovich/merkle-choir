// Scheduler: plain logic, no Tone and no DOM, so it runs under node --test.
// The server's sample is already a small share of issuance; the pool spreads each burst over the beats.
import { melodyNote } from './pitch.js';

export const BPM = 84;
export const SLOTS_PER_SEC = (BPM / 60) * 4; // 16th notes: 5.6 slots/s
export const POOL_MAX = 24; // a safety cap only: late notes play several to a step, so it is not reached
// Real CT logs publish in batches: a burst of up to 4 notes per tick, every 1-2.5 s. A burst is spread over
// the beats until the next one. Once a note has waited LATE_MS it plays on the next step, rest or not, with
// the other late ones beside it (extra), so none is skipped; FRESH_MS is a backstop for a stalled clock.
export const FRESH_MS = 3000;
export const LATE_MS = 900;
// Notes waiting -> which of the scene's melody patterns (sparse, mid, busy) they play on.
export const backlogLevel = (n) => (n <= 1 ? 0 : n <= 3 ? 1 : 2);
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

// harmony(index, level) -> { chord: [midi...], phase: 0..1 through the 4-bar phrase, beat?, hit? }; the page
// passes the current scene's groove so notes follow its chords, and level picks its melody pattern.
const D_MAJOR = (i) => ({ chord: [50, 54, 57], phase: (i % 64) / 64 });

export function createScheduler({ random = Math.random, harmony = D_MAJOR } = {}) {
  let pool = [];
  let rate = 0;
  let cooldown = 0;
  let lastSour = -Infinity;

  const purge = (now) => {
    pool = pool.filter((c) => !expired(c, now));
  };

  const last = {}; // previous note per CA voice, for smooth lines
  // The more notes are waiting, the busier the melody pattern they play on.
  const waiting = () => pool.filter((c) => c.kind === 'note');
  const harmonyNow = (index) => harmony(index, backlogLevel(waiting().length));
  // The scene's grid: its beats and where its melody lands (the default 16th grid when it gives none).
  const onBeat = (index) => harmonyNow(index).beat ?? index % 4 === 0;
  // A composed melody rhythm (the scene's hit) where there is one; else the default chance per step.

  // Uniform among candidates, which keeps the server's per-CA mix; the chosen item leaves the pool.
  const take = (candidates) => {
    const item = candidates[Math.floor(random() * candidates.length)];
    pool = pool.filter((c) => c !== item);
    return item;
  };

  // Pitch follows the harmony; loudness swells over the 4-bar phrase.
  const noteAction = (item, index, gain) => {
    const { chord, phase, hit } = harmonyNow(index);
    const midi = melodyNote(item.d, item.ca, chord, onBeat(index), last[item.ca], phase);
    last[item.ca] = midi;
    const lean = hit === undefined ? (onBeat(index) ? 1 : 0.82) : hit === 1 ? 1 : 0.82; // a player leans on the beat
    return { type: 'note', item, midi, velocity: gain * lean * (0.55 + 0.35 * Math.sin(phase * Math.PI)) };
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

      for (const n of ev.notes ?? []) pool.push({ kind: 'note', d: n.d, u: n.u, ca: n.ca, a: n.a, i: n.i, arrived: now });
      for (const x of ev.accents ?? []) pool.push({ kind: 'accent', accent: x.kind, d: x.d, ca: x.ca, a: x.a, i: x.i, arrived: now });
      if (pool.length > POOL_MAX) pool = pool.slice(-POOL_MAX); // oldest first out

      const actions = [];
      for (const s of ev.sus ?? []) {
        const item = { kind: 'sus', d: s.d, u: s.u, ca: s.ca, a: s.a, score: s.score, why: s.why, i: s.i, arrived: now };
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
      const hit = harmonyNow(index).hit;
      // A melody rest still plays a note that has waited LATE_MS, so a burst drains before the next arrives.
      const late = waiting().some((c) => now - c.arrived >= LATE_MS);
      if (pool.length === 0 || (hit === undefined ? random() >= density(rate) * placement(index) : !hit && !late)) return null;

      const notes = pool.filter((c) => c.kind === 'note');
      const accents = pool.filter((c) => c.kind === 'accent');
      const useAccent = accents.length > 0 && (cooldown === 0 || notes.length === 0);
      const candidates = useAccent ? accents : notes;
      if (candidates.length === 0) return null;
      const item = take(candidates);

      if (item.kind === 'accent') {
        cooldown = ACCENT_COOLDOWN;
        const { chord, phase } = harmonyNow(index);
        return { type: 'accent', item, midi: melodyNote(item.d, 'other', chord, true, undefined, Math.min(phase, 0.8)) };
      }
      cooldown = Math.max(0, cooldown - 1);
      return noteAction(item, index, 1);
    },

    // Another, quieter note in the same slot, never an accent: a dyad on a leaned-on beat, or any late note
    // (call it again until null to play them all). Call after slot().
    extra(index, now) {
      purge(now);
      const late = waiting().filter((c) => now - c.arrived >= LATE_MS);
      if (late.length) return noteAction(take(late), index, 0.7);
      const hit = harmonyNow(index).hit;
      if ((hit === undefined ? !onBeat(index) : hit < 1) || random() >= density(rate) * EXTRA_SHARE) return null;
      const notes = waiting();
      if (notes.length === 0) return null;
      return noteAction(take(notes), index, 0.7);
    },
  };
}
