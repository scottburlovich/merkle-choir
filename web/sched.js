// Scheduler: plain logic, no Tone and no DOM, so it runs under node --test.
// The server's sample is a menu, not a queue: most candidates are deliberately dropped.
import { degree, midiFor, STRONG_DEGREES } from './pitch.js';

export const BPM = 84;
export const SLOTS_PER_SEC = (BPM / 60) * 4; // 16th notes: 5.6 slots/s
export const POOL_MAX = 8;
export const FRESH_MS = 2000; // max time a candidate may wait in the pool
// shortcut: mirrors the server's default stream.maxEventAge; send it in the event if it ever becomes per-deployment.
export const MAX_EVENT_AGE_MS = 120000;
export const ACCENT_COOLDOWN = 3; // played note slots after an accent
export const SOUR_EVERY_MS = 4000;
export const DENSITY_MIN = 0.15;
export const DENSITY_MAX = 0.6;

// Smoothed issuances/s -> probability that a slot plays: 20/s -> 0.15, 800/s and above -> 0.6.
export function density(rate) {
  if (!(rate > 0)) return DENSITY_MIN;
  const d = DENSITY_MIN + ((DENSITY_MAX - DENSITY_MIN) * Math.log10(rate / 20)) / Math.log10(40);
  return Math.min(DENSITY_MAX, Math.max(DENSITY_MIN, d));
}

// Same rule for notes, accents and sus.
export function expired(item, now) {
  const waited = now - item.arrived;
  return waited > FRESH_MS || item.a + waited > MAX_EVENT_AGE_MS;
}

export function createScheduler({ random = Math.random } = {}) {
  let pool = [];
  let rate = 0;
  let cooldown = 0;
  let lastSour = -Infinity;

  const purge = (now) => {
    pool = pool.filter((c) => !expired(c, now));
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
    // returned as actions: {type:'sour'} plays the chord, {type:'spark'} is a silent red spark.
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
          actions.push({ type: 'spark', item });
        }
      }
      return actions;
    },

    // Decide one 16th-note slot. Returns null (silence) or a play action; the chosen item leaves the pool,
    // so each issuance is played and drawn at most once.
    slot(index, now) {
      purge(now);
      if (pool.length === 0 || random() >= density(rate)) return null;

      const notes = pool.filter((c) => c.kind === 'note');
      const accents = pool.filter((c) => c.kind === 'accent');
      const useAccent = accents.length > 0 && (cooldown === 0 || notes.length === 0);
      const candidates = useAccent ? accents : notes;
      if (candidates.length === 0) return null;
      const item = candidates[Math.floor(random() * candidates.length)];

      if (item.kind === 'note' && index % 4 === 0 && !STRONG_DEGREES.has(degree(item.d))) {
        return null; // strong beats prefer degrees 1, 3, 5: skip rather than bend
      }
      pool = pool.filter((c) => c !== item);

      if (item.kind === 'accent') {
        cooldown = ACCENT_COOLDOWN;
        return { type: 'accent', item };
      }
      cooldown = Math.max(0, cooldown - 1);
      // 4-bar swell (64 slots).
      const velocity = 0.55 + 0.35 * Math.sin(((index % 64) / 64) * Math.PI);
      return { type: 'note', item, midi: midiFor(item.d, item.ca), velocity };
    },
  };
}
