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
