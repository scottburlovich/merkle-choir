// Rhythm section: composed patterns per scene. Plain logic (no Tone) so it runs under node --test.
// Nothing here is random: cert activity only picks which pattern plays (sparse, normal, busy), and
// only at the start of a bar, so the groove stays locked. Fills land on phrase ends.
//
// Pattern strings: one character per 16th note. X loud, x normal, o soft, . rest.
// Bass: X/x the chord's root, f its fifth, O the root an octave up. Chord: the bar's chord.
// All chords are in D major, the key of the cert voices (D major pentatonic) and the B minor sus chord.

export const CHORDS = { D: [50, 54, 57], Em: [52, 55, 59], G: [55, 59, 62], A: [57, 61, 64], Bm: [47, 50, 54] };
export const PARTS = ['kick', 'snare', 'hat', 'open', 'bass', 'chord', 'arp'];
const VEL = { X: 1, x: 0.72, o: 0.42, f: 0.72, O: 0.72 };

// steps: 16ths per bar (16), or 12 triplet 8ths for a jig in 12/8. The page steps on a 48-per-bar grid
// and takes a step every 48/steps ticks, so a bar lasts the same either way.
// melody: the tune's rhythm, composed like the drums: one pattern per level (sparse, normal, busy, picked by
// activity), X a leaned-on note (and room for a second note), x a note, . a rest. A waiting certificate
// plays on the next hit; with none waiting the hit rests. The last beat of every second bar always rests,
// so phrases breathe.
// pad: how the string section plays (bar, chord or none; see padBars in audio.js).
export const GROOVES = {
  // Space, beatless and slow: no drums at all. A sub bass held under the bar, a pad that swells each bar,
  // and a soft synth arpeggio running up the chord (in 8ths, 16ths when busy) is the only motion; a few
  // melody notes on beats 1 and 3, ringing long (see its kit).
  space: {
    pad: 'chord',
    bpm: 66,
    swing: 0,
    swingSub: '16n',
    prog: ['D', 'D', 'G', 'G', 'Bm', 'Bm', 'G', 'A'],
    melody: ['X...............', 'X.......x.......', 'X...x...X...x...'],
    levels: [
      { bass: 'X...............', arp: 'o...o...o...o...' },
      { bass: 'X...............', arp: 'x.o.x.o.x.o.x.o.' },
      { bass: 'X.......f.......', arp: 'xoooxoooxoooxooo' },
    ],
    fill: { arp: '............xoxo' },
  },
  // Dub, one-drop: kick and rim together on 3 only, skanked chords on the offbeats, a heavy roaming bass.
  // The melody answers the groove: it lands on the 8th offbeats and trails a long echo (see its kit).
  ocean: {
    pad: 'none',
    bpm: 70,
    swing: 0.3,
    swingSub: '16n',
    prog: ['Bm', 'Bm', 'Em', 'Em'],
    melody: ['..x...x...x...x.', '..x...x.X.x...x.', '..x.x.x.X.x.x.xx'], // the offbeats, answering the skank
    levels: [
      { kick: '........X.......', snare: '........x.......', hat: 'o...o...o...o...', bass: 'X.......f.......', chord: '....x.......x...' },
      { kick: '........X.......', snare: '........x.......', hat: 'o.o.o.o.o.o.o.o.', bass: 'X..x..x...f.....', chord: '....x.......x...' },
      { kick: '........X.....x.', snare: '........x.......', hat: 'o.oxo.o.o.oxo.o.', bass: 'X..x..x.O.f..x..', chord: '....x..o....x..o' },
    ],
    fill: { snare: '..........x..x.x' },
  },
  // Folk jig in 12/8: four beats of three. Kick on 1 and 3, cajon on 2 and 4, the shaker on every triplet
  // leaning on the beat, boom-chick bass, a strummed guitar on the beat and the third triplet; tambourine
  // when busy. The melody runs in triplets, with pickups on the third.
  landscape: {
    pad: 'none',
    bpm: 126,
    swing: 0,
    swingSub: '8n',
    steps: 12,
    prog: ['D', 'D', 'G', 'D', 'D', 'G', 'A', 'A'],
    melody: ['X..x..X..x..', 'X.xX.xX.xX.x', 'XxxXxxXxxX.x'], // triplet runs with pickups
    levels: [
      { kick: 'X.....X.....', snare: '...o.....o..', hat: 'o.oo.oo.oo.o', bass: 'X.....f.....', chord: 'X.....X.....' },
      { kick: 'X.....X.....', snare: '...x.....x..', hat: 'x.ox.ox.ox.o', bass: 'X..f..X..f..', chord: 'X.ox.oX.ox.o' },
      { kick: 'X....oX.....', snare: '...x.....x.o', hat: 'xoox.oxoox.o', open: '...o.....o..', bass: 'X..f..X..O.f', chord: 'X.ox.oX.ox.o' },
    ],
    fill: { kick: '.........x.x' },
  },
  // Classic (the Phase 3 sound): a straight, laid-back beat with a soft bass; a soft pickup kick on
  // the 'and' of 4 carries each bar into the next (without it, beat 4 sounded like a fade-out).
  classic: {
    bpm: 84,
    swing: 0.1,
    swingSub: '16n',
    prog: ['D', 'Bm', 'G', 'A'],
    melody: ['X...x...X...x...', 'X.x.x.x.X.x.x.x.', 'X.xxx.x.X.xxx.xx'],
    levels: [
      { kick: 'X.......X.....o.', snare: '....x.......x...', hat: 'o.o.o.o.o.o.o.o.', bass: 'X.......X.......' },
      { kick: 'X.....x.X.....o.', snare: '....x.......x...', hat: 'x.o.x.o.x.o.x.o.', bass: 'X.....x.f.......' },
      { kick: 'X.....x.X.x...o.', snare: '....x.......x...', hat: 'x.o.x.o.x.o.x...', open: '..............x.', bass: 'X.....x.f.x.....' },
    ],
    fill: { snare: '............xxox' },
  },
};

export const stepsOf = (g) => g.steps ?? 16;

// The chord and the place in the 4-bar phrase at a 16th-note step; drums and melody share it.
// beat: the step starts a beat; hit: the melody's weight there at this activity level (0: a rest).
export function harmonyAt(g, i, level = 1) {
  const n = stepsOf(g);
  const s = i % n;
  const beat = s % (n / 4) === 0;
  const breath = Math.floor(i / n) % 2 === 1 && s >= (n * 3) / 4;
  const c = g.melody?.[level][s];
  const hit = c === undefined ? undefined : breath ? 0 : (VEL[c] ?? 0);
  return { chord: CHORDS[g.prog[Math.floor(i / n) % g.prog.length]], phase: (i % (4 * n)) / (4 * n), beat, hit };
}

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
      const n = stepsOf(g);
      const s = i % n;
      const bar = Math.floor(i / n);
      if (s === 0 || !chord) {
        level = levelOf(intensity);
        fill = bar % 8 === 7 || (bar % 4 === 3 && burst > 1.3);
        chord = harmonyAt(g, i).chord;
      }
      const out = [];
      for (const part of PARTS) {
        const line = fill && s >= (n * 3) / 4 && g.fill[part] ? g.fill[part] : g.levels[level][part];
        const c = line?.[s];
        if (!c || c === '.') continue;
        const hit = { part, vel: VEL[c] };
        if (part === 'bass') {
          const root = 36 + ((chord[0] - 36) % 12); // octave 2
          hit.notes = [c === 'f' ? root + 7 : c === 'O' ? root + 12 : root];
        } else if (part === 'chord') hit.notes = chord;
        else if (part === 'arp') hit.notes = [[chord[0], chord[1], chord[2], chord[0] + 12][(c === 'o' && s % 2 ? s : s >> 1) % 4] + 12]; // up the chord in 8ths; soft 16ths between run on
        out.push(hit);
      }
      return out;
    },
  };
}
