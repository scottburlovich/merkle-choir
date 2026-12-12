// Pure pitch logic (no Tone dependency) so it can be unit-tested under node --test.

// D major pentatonic, as semitone offsets from D.
export const SCALE = [0, 2, 4, 7, 9];
export const STRONG_DEGREES = new Set([0, 2, 3]); // scale degrees 1, 3 and 5

// Voice registers keep every CA voice within FLOOR..CEIL (28 semitones, under 2.5 octaves).
export const FLOOR = 50; // D3
export const CEIL = 78; // F#5
export const REGISTER = {
  sectigo: 50, // D3, low strings
  digicert: 50, // D3, low strings
  letsencrypt: 62, // D4, marimba
  other: 62, // D4, sine
  google: 74, // D5, harp (folded below CEIL)
};

const enc = new TextEncoder();

// 32-bit FNV-1a over the UTF-8 bytes.
export function fnv1a(str) {
  let h = 0x811c9dc5;
  for (const b of enc.encode(str)) {
    h ^= b;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

export function degree(domain) {
  return fnv1a(domain) % SCALE.length;
}

// Same registrable domain + same CA always gives the same MIDI note.
export function midiFor(domain, ca) {
  let n = (REGISTER[ca] ?? REGISTER.other) + SCALE[degree(domain)];
  while (n > CEIL) n -= 12;
  while (n < FLOOR) n += 12;
  return n;
}

// D major pentatonic as pitch classes (D = 2), for the notes between strong beats.
const PENTA_PCS = SCALE.map((x) => (2 + x) % 12);

// Chord-following melody. The name's hash picks which chord tone (strong beats) or scale tone
// (others) it plays, so a domain keeps its place in the harmony; the octave is the one closest to
// where the line is heading: near the previous note of this voice, drawn along a phrase arc that
// rises then falls over 4 bars (phase 0..1). Strong beats in the last bar's second half land on
// the root, so phrases resolve.
export function melodyNote(domain, ca, chord, strong, prev, phase) {
  const h = fnv1a(domain);
  const pcs = strong && phase >= 0.875 ? [chord[0] % 12] : strong ? chord.map((m) => m % 12) : PENTA_PCS;
  const pc = pcs[h % pcs.length];
  const home = Math.min(CEIL - 2, (REGISTER[ca] ?? REGISTER.other) + 5 * Math.sin(phase * Math.PI));
  const target = prev === undefined ? home : 0.6 * prev + 0.4 * home;
  let best = FLOOR;
  let dist = Infinity;
  for (let m = FLOOR; m <= CEIL; m++) {
    if (m % 12 === pc && Math.abs(m - target) < dist) [best, dist] = [m, Math.abs(m - target)];
  }
  return best;
}
