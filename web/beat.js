// Rhythm section: composed patterns per scene. Plain logic (no Tone) so it runs under node --test.
// Nothing here is random: cert activity only picks which pattern plays (sparse, normal, busy), and
// only at the start of a bar, so the groove stays locked. Fills land on phrase ends.
//
// Pattern strings: one character per 16th note. X loud, x normal, o soft, . rest.
// Bass: X/x the chord's root, f its fifth, O the root an octave up. Chord: the bar's chord.
// All chords are in D major, the key of the cert voices (D major pentatonic) and the B minor sus chord.

export const CHORDS = { D: [50, 54, 57], Em: [52, 55, 59], G: [55, 59, 62], A: [57, 61, 64], Bm: [47, 50, 54] };
export const PARTS = ['kick', 'snare', 'hat', 'open', 'bass', 'chord'];
const VEL = { X: 1, x: 0.72, o: 0.42, f: 0.72, O: 0.72 };

export const GROOVES = {
  // Slow synthwave: deep kick, a clap on 3, offbeat ticks, a sub bass and a pad that swells each bar.
  space: {
    bpm: 72,
    swing: 0,
    swingSub: '16n',
    prog: ['D', 'D', 'G', 'G', 'Bm', 'Bm', 'G', 'A'],
    levels: [
      { kick: 'X.......x.......', hat: '..o...o...o...o.', bass: 'X...............', chord: 'x...............' },
      { kick: 'X.......x.......', snare: '........x.......', hat: '..o...o...o...o.', bass: 'X.......f.......', chord: 'x...............' },
      { kick: 'X...x...X...x...', snare: '........x.......', hat: 'o.x.o.x.o.x.o.x.', bass: 'X..x....f..x..O.', chord: 'x...............' },
    ],
    fill: { snare: '............o.ox' },
  },
  // Dub, one-drop: kick and rim together on 3 only, skanked chords on the offbeats, a heavy roaming bass.
  ocean: {
    bpm: 70,
    swing: 0.3,
    swingSub: '16n',
    prog: ['Bm', 'Bm', 'Em', 'Em'],
    levels: [
      { kick: '........X.......', snare: '........x.......', hat: 'o...o...o...o...', bass: 'X.......f.......', chord: '....x.......x...' },
      { kick: '........X.......', snare: '........x.......', hat: 'o.o.o.o.o.o.o.o.', bass: 'X..x..x...f.....', chord: '....x.......x...' },
      { kick: '........X.....x.', snare: '........x.......', hat: 'o.oxo.o.o.oxo.o.', bass: 'X..x..x.O.f..x..', chord: '....x..o....x..o' },
    ],
    fill: { snare: '..........x..x.x' },
  },
  // Folk shuffle: boom-chick bass, cajon on 2 and 4, a shaker, a strummed guitar; tambourine when busy.
  landscape: {
    bpm: 96,
    swing: 0.55,
    swingSub: '8n',
    prog: ['D', 'D', 'G', 'D', 'D', 'G', 'A', 'A'],
    levels: [
      { kick: 'X.......X.......', snare: '....o.......o...', hat: 'o.o.o.o.o.o.o.o.', bass: 'X.......f.......', chord: 'X.......X.......' },
      { kick: 'X.......X.......', snare: '....x.......x...', hat: 'x.o.x.o.x.o.x.o.', bass: 'X...f...X...f...', chord: 'X...x.o.X...x.o.' },
      { kick: 'X.....o.X.......', snare: '....x.......x...', hat: 'x.o.x.o.x.o.x.o.', open: '....o.......o...', bass: 'X...f...X.f.O.f.', chord: 'X.o.x.o.X.o.x.o.' },
    ],
    fill: { kick: '............x.x.' },
  },
  // Classic (the Phase 3 sound): a straight, laid-back beat with a soft bass; a soft pickup kick on
  // the 'and' of 4 carries each bar into the next (without it, beat 4 sounded like a fade-out).
  classic: {
    bpm: 84,
    swing: 0.1,
    swingSub: '16n',
    prog: ['D', 'Bm', 'G', 'A'],
    levels: [
      { kick: 'X.......X.....o.', snare: '....x.......x...', hat: 'o.o.o.o.o.o.o.o.', bass: 'X.......X.......' },
      { kick: 'X.....x.X.....o.', snare: '....x.......x...', hat: 'x.o.x.o.x.o.x.o.', bass: 'X.....x.f.......' },
      { kick: 'X.....x.X.x...o.', snare: '....x.......x...', hat: 'x.o.x.o.x.o.x...', open: '..............x.', bass: 'X.....x.f.x.....' },
    ],
    fill: { snare: '............xxox' },
  },
};

// The chord and the place in the 4-bar phrase at a 16th-note step; drums and melody share it.
export const harmonyAt = (g, i) => ({ chord: CHORDS[g.prog[Math.floor(i / 16) % g.prog.length]], phase: (i % 64) / 64 });

// Smoothed issuance rate on a log scale: 20/s -> 0, 800/s -> 1.
export const intensityOf = (rate) => (rate > 20 ? Math.min(1, Math.log10(rate / 20) / Math.log10(40)) : 0);
export const levelOf = (intensity) => (intensity < 0.3 ? 0 : intensity < 0.65 ? 1 : 2);

// Steps through a groove. step(groove, i, intensity, burst) -> [{ part, vel, notes? (midi) }].
// burst = this tick's rate over the smoothed rate; a busier moment fills the end of a 4-bar phrase.
export function createBeat() {
  let level = 0;
  let fill = false;
  let chord = null;
  return {
    step(g, i, intensity, burst) {
      const s = i % 16;
      const bar = Math.floor(i / 16);
      if (s === 0 || !chord) {
        level = levelOf(intensity);
        fill = bar % 8 === 7 || (bar % 4 === 3 && burst > 1.3);
        chord = harmonyAt(g, i).chord;
      }
      const out = [];
      for (const part of PARTS) {
        const line = fill && s >= 12 && g.fill[part] ? g.fill[part] : g.levels[level][part];
        const c = line?.[s];
        if (!c || c === '.') continue;
        const hit = { part, vel: VEL[c] };
        if (part === 'bass') {
          const root = 36 + ((chord[0] - 36) % 12); // octave 2
          hit.notes = [c === 'f' ? root + 7 : c === 'O' ? root + 12 : root];
        } else if (part === 'chord') hit.notes = chord;
        out.push(hit);
      }
      return out;
    },
  };
}
