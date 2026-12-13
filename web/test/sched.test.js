import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createScheduler, backlogLevel, density, expired, LATE_MS, POOL_MAX, FRESH_MS, MAX_EVENT_AGE_MS, SOUR_EVERY_MS, ACCENT_COOLDOWN,
  DENSITY_MIN, DENSITY_MAX, placement, createRange,
} from '../sched.js';

// Small seeded PRNG (mulberry32) so failures reproduce.
function rng(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let seq = 0;
const note = (ca = 'letsencrypt', a = 500) => ({ d: `n${seq++}.example`, u: '', ca, more: 0, a });
const accent = (kind = 'wildcard', a = 500) => ({ d: `*.w${seq++}.example`, ca: 'sectigo', kind, a });
const sus = (a = 500) => ({ d: `acmebank-login-verify-${seq++}.example`, u: '', ca: 'letsencrypt', score: 6, a, why: [] });
const ev = ({ notes = [], accents = [], s = [], issuances = 400 } = {}) =>
  ({ v: 2, counts: { issuances }, notes, accents, sus: s });
const always = () => 0; // random() = 0: every slot plays, first candidate is chosen

test('density stays within bounds and rises with the level', () => {
  assert.equal(density(0), DENSITY_MIN);
  assert.equal(density(-1), DENSITY_MIN);
  assert.equal(density(1), DENSITY_MAX);
  assert.equal(density(5), DENSITY_MAX);
  assert.ok(density(0.3) < density(0.7));
});

test('pool is bounded and a slot plays at most one candidate', () => {
  const sc = createScheduler({ random: rng(1) });
  let t = 0;
  for (let tick = 0; tick < 200; tick++, t += 500) {
    sc.ingest(ev({ notes: [note(), note(), note(), note()], accents: [accent(), accent('sensitive')] }), t);
    assert.ok(sc.size <= POOL_MAX);
    const before = sc.size;
    const r = sc.slot(tick * 3 + 1, t);
    assert.ok(sc.size >= before - 1);
    if (r) assert.ok(r.type === 'note' || r.type === 'accent');
  }
});

test('playback rate follows density, far below the supply', () => {
  const sc = createScheduler({ random: rng(2) });
  let played = 0;
  let slots = 0;
  let want = 0;
  for (let tick = 0; tick < 400; tick++) {
    const t = tick * 500;
    sc.ingest(ev({ notes: [note(), note(), note(), note()], issuances: 100 }), t); // 200/s
    for (let i = 0; i < 3; i++, slots++) {
      want += density(0.5) * placement(slots); // a steady rate sits mid-range
      if (sc.slot(slots, t + i * 170)) played++;
    }
  }
  want /= slots;
  assert.ok(Math.abs(played / slots - want) < 0.06, `played ${played / slots} want ~${want}`);
});

test('a note waiting longer than 2 s expires and never plays', () => {
  const sc = createScheduler({ random: always });
  sc.ingest(ev({ notes: [note()] }), 0);
  assert.equal(sc.slot(1, FRESH_MS + 1), null);
  assert.equal(sc.size, 0);
});

test('a stale accent (old issuance) never plays', () => {
  const sc = createScheduler({ random: always });
  sc.ingest(ev({ accents: [accent('wildcard', MAX_EVENT_AGE_MS - 10)] }), 0);
  assert.equal(sc.slot(1, 50), null);
  assert.equal(sc.size, 0);
  // and one that is fresh does
  sc.ingest(ev({ accents: [accent()] }), 100);
  assert.equal(sc.slot(1, 150)?.type, 'accent');
});

test('a stale sus neither plays the chord nor draws', () => {
  const sc = createScheduler({ random: always });
  assert.deepEqual(sc.ingest(ev({ s: [sus(MAX_EVENT_AGE_MS + 1)] }), 0), []);
  const fresh = sc.ingest(ev({ s: [sus()] }), 10);
  assert.equal(fresh.length, 1);
  assert.equal(fresh[0].type, 'sour');
});

test('expired() applies both the pool and issuance-age limits', () => {
  assert.equal(expired({ arrived: 0, a: 0 }, FRESH_MS), false);
  assert.equal(expired({ arrived: 0, a: 0 }, FRESH_MS + 1), true);
  assert.equal(expired({ arrived: 0, a: MAX_EVENT_AGE_MS }, 0), false);
  assert.equal(expired({ arrived: 0, a: MAX_EVENT_AGE_MS }, 1), true);
});

test('accent cooldown: accents cannot starve notes', () => {
  const sc = createScheduler({ random: rng(3) });
  const played = [];
  for (let tick = 0; tick < 300; tick++) {
    const t = tick * 500;
    sc.ingest(ev({ notes: [note(), note(), note(), note()], accents: [accent(), accent()] }), t);
    for (let i = 0; i < 3; i++) {
      const r = sc.slot(tick * 6 + i * 2 + 1, t + i * 100);
      if (r) played.push(r.type);
    }
  }
  for (let i = 0; i < played.length; i++) {
    if (played[i] !== 'accent') continue;
    const next = played.slice(i + 1, i + 1 + ACCENT_COOLDOWN);
    assert.ok(next.every((x) => x === 'note'), `accent at ${i} followed by ${next}`);
  }
  assert.ok(played.filter((x) => x === 'accent').length > 10, 'accents did play');
  assert.ok(played.filter((x) => x === 'note').length > played.length / 2);
});

test('with no notes waiting, an accent may play during the cooldown', () => {
  const sc = createScheduler({ random: always });
  sc.ingest(ev({ accents: [accent(), accent()] }), 0);
  assert.equal(sc.slot(1, 10)?.type, 'accent');
  assert.equal(sc.slot(3, 20)?.type, 'accent');
});

test('sour chord is rate-limited; every other fresh sus plays a sting', () => {
  const sc = createScheduler({ random: always });
  let sour = 0;
  let sting = 0;
  const ms = 40000;
  for (let t = 0; t < ms; t += 500) {
    for (const a of sc.ingest(ev({ s: [sus(), sus()] }), t)) a.type === 'sour' ? sour++ : a.type === 'sting' ? sting++ : assert.fail(a.type);
  }
  assert.equal(sour, ms / SOUR_EVERY_MS);
  assert.equal(sour + sting, (ms / 500) * 2); // nothing fresh is silent
});

test('the random choice keeps the per-CA mix of the pool', () => {
  const r = rng(4);
  const counts = { letsencrypt: 0, google: 0 };
  for (let i = 0; i < 4000; i++) {
    let call = 0;
    const sc = createScheduler({ random: () => (call++ === 0 ? 0 : r()) }); // first draw passes density, second picks
    sc.ingest(ev({ notes: [note('letsencrypt'), note('letsencrypt'), note('letsencrypt'), note('google')], issuances: 1e5 }), 0);
    const p = sc.slot(1, 1);
    if (p) counts[p.item.ca]++;
  }
  const share = counts.letsencrypt / (counts.letsencrypt + counts.google);
  assert.ok(Math.abs(share - 0.75) < 0.05, `letsencrypt share ${share}`);
});

test('each issuance is played or drawn at most once', () => {
  const sc = createScheduler({ random: rng(5) });
  const seen = new Set();
  const once = (item) => {
    assert.ok(!seen.has(item), `drawn twice: ${item.d}`);
    seen.add(item);
  };
  let s = 0;
  for (let tick = 0; tick < 500; tick++) {
    const t = tick * 500;
    for (const a of sc.ingest(ev({ notes: [note(), note(), note()], accents: [accent()], s: tick % 3 ? [] : [sus()] }), t)) once(a.item);
    for (let i = 0; i < 3; i++) {
      const at = t + i * 170;
      const r = sc.slot(s, at);
      if (r) once(r.item);
      const x = sc.extra(s++, at);
      if (x) once(x.item);
    }
  }
  assert.ok(seen.size > 300);
});

test('clear() empties the pool', () => {
  const sc = createScheduler({ random: always });
  sc.ingest(ev({ notes: [note(), note()] }), 0);
  sc.clear();
  assert.equal(sc.size, 0);
  assert.equal(sc.slot(1, 1), null);
});

const G = [55, 59, 62]; // G major

test('notes follow the harmony: chord tones on strong beats, the root at the phrase cadence', () => {
  const harmony = (i) => ({ chord: G, phase: (i % 64) / 64 });
  const sc = createScheduler({ random: always, harmony });
  const notes = Array.from({ length: 8 }, (_, i) => ({ ...note(), d: `beat${i}.example` }));
  sc.ingest(ev({ notes }), 0);
  const strong = sc.slot(4, 1);
  assert.ok([7, 11, 2].includes(strong.midi % 12), `strong beat on a G chord tone (${strong.midi})`);
  const weak = sc.slot(5, 1);
  assert.ok([2, 4, 6, 9, 11].includes(weak.midi % 12), `weak beat in D major pentatonic (${weak.midi})`);
  const cadence = sc.slot(60, 1);
  assert.equal(cadence.midi % 12, 7, 'phrase ends on the root');
});

test('accents take a chord tone from the harmony, so they vary with the music', () => {
  const sc = createScheduler({ random: always, harmony: () => ({ chord: G, phase: 0.3 }) });
  const pcs = new Set();
  for (let i = 0; i < 30; i++) {
    sc.ingest(ev({ accents: [{ ...accent(), d: `acc${i}.example` }] }), i * 100);
    const r = sc.slot(i * 4 + 1, i * 100 + 1);
    assert.equal(r.type, 'accent');
    assert.ok([7, 11, 2].includes(r.midi % 12), `chord tone (${r.midi})`);
    pcs.add(r.midi % 12);
  }
  assert.ok(pcs.size > 1, 'more than one tone');
});

test('a strong beat never goes silent for want of a fitting note', () => {
  const sc = createScheduler({ random: always });
  sc.ingest(ev({ notes: [note()] }), 0);
  assert.equal(sc.slot(0, 1)?.type, 'note');
});

test('extra() adds a quieter note, never an accent, and never the same issuance twice', () => {
  const sc = createScheduler({ random: always });
  sc.ingest(ev({ notes: [note(), note()], accents: [accent()] }), 0);
  const first = sc.slot(4, 1);
  assert.equal(first.type, 'accent');
  const second = sc.extra(4, 1);
  assert.equal(second.type, 'note');
  const third = sc.extra(4, 1);
  assert.notEqual(third.item, second.item);
  assert.equal(sc.extra(4, 1), null, 'only accents are left');
  assert.ok(Math.abs(second.velocity - 0.7 * (0.55 + 0.35 * Math.sin((4 * Math.PI) / 64))) < 1e-9, 'quieter by 0.7');
});

test('extra() dyads land on the beat only', () => {
  const sc = createScheduler({ random: always });
  sc.ingest(ev({ notes: [note(), note(), note()] }), 0);
  for (const i of [1, 2, 3, 5, 6, 7]) assert.equal(sc.extra(i, 1), null);
  assert.ok(sc.extra(8, 1));
});

test('notes favour the beat, and every second bar ends with a breath', () => {
  for (let bar = 0; bar < 4; bar++) {
    for (let s = 0; s < 12; s++) {
      const i = bar * 16 + s;
      if (s % 4 === 0) assert.equal(placement(i), 1);
      else assert.ok(placement(i) < (s % 2 === 0 ? 1 : placement(i - 1)));
    }
  }
  for (let i = 28; i < 32; i++) assert.ok(placement(i) <= 0.15 && placement(i + 32) <= 0.15);
  for (let i = 12; i < 16; i++) assert.ok(placement(i) > 0.15, 'odd bars run on');
});

test('with a composed melody rhythm, notes land only on its hits, waiting until the next one', () => {
  const rhythm = 'X...x...........'; // hits on steps 0 and 4
  const harmony = (i) => ({ chord: [50, 54, 57], phase: 0, beat: i % 4 === 0, hit: { X: 1, x: 0.72 }[rhythm[i % 16]] ?? 0 });
  const sc = createScheduler({ random: always, harmony });
  sc.ingest(ev({ notes: [note(), note(), note()] }), 0);
  const played = [];
  for (let i = 0; i < 16; i++) if (sc.slot(i, 1)) played.push(i);
  assert.deepEqual(played, [0, 4], 'the third note waits for the next bar (and then goes stale)');
  assert.equal(sc.extra(4, 1), null, 'second notes only on a leaned-on hit');
});

test('a burst picks a busier melody pattern while it waits, and a late note plays on a rest', () => {
  const pats = ['X...............', 'X.......x.......', 'X...x...x...x...'];
  const levels = [];
  const harmony = (i, level = 0) => (levels.push(level), { chord: [50, 54, 57], phase: 0, beat: i % 4 === 0, hit: { X: 1, x: 0.72 }[pats[level][i % 16]] ?? 0 });
  const sc = createScheduler({ random: always, harmony });
  sc.ingest(ev({ notes: [note(), note(), note(), note()] }), 0);
  const played = [];
  for (let i = 0; i < 16; i++) if (sc.slot(i, 1)) played.push(i);
  // 4 waiting at step 0 (busy pattern), 3 then 2 waiting (mid: its x at 8); 1 left (sparse: nothing more this bar).
  assert.deepEqual(played, [0, 8], 'the sparse pattern alone would play only step 0');
  assert.equal(backlogLevel(1), 0);
  assert.equal(backlogLevel(4), 2);
  assert.ok(sc.slot(1, LATE_MS - 1) === null, 'a rest, not yet late');
  assert.equal(sc.slot(1, LATE_MS)?.type, 'note', 'late: it plays on the next step, rest or not');
  assert.equal(sc.slot(2, LATE_MS)?.type, 'note', 'and the last one on the step after');
  assert.equal(sc.size, 0, 'the whole burst played, none dropped');
});

test('late notes all play together on the next step: nothing the server sent is skipped', () => {
  const harmony = (i) => ({ chord: [50, 54, 57], phase: 0, beat: i % 4 === 0, hit: 0 }); // all rests
  const sc = createScheduler({ random: always, harmony });
  sc.ingest(ev({ notes: [note(), note(), note(), note()] }), 0);
  sc.ingest(ev({ notes: [note(), note(), note(), note()] }), 500);
  assert.equal(sc.slot(1, 100), null, 'a rest, nothing late yet');
  const t = 500 + LATE_MS;
  const plays = [sc.slot(2, t)];
  for (let r; (r = sc.extra(2, t)); ) plays.push(r);
  assert.equal(plays.filter(Boolean).length, 8, 'both bursts, at once');
  assert.equal(sc.size, 0);
});

test('the level follows the rate within its own recent range', () => {
  const r = createRange();
  assert.equal(r.level(300), 0.5, 'no range yet');
  for (let i = 0; i < 600; i++) r.add(250 + 110 * (0.5 + 0.5 * Math.sin(i / 40))); // live-like: 250-360/s
  assert.ok(r.level(255) < 0.15, `a lull ${r.level(255)}`);
  assert.ok(r.level(355) > 0.85, `a rise ${r.level(355)}`);
  assert.ok(Math.abs(r.level(305) - 0.5) < 0.1);
  const flat = createRange();
  for (let i = 0; i < 600; i++) flat.add(300 + (i % 2 ? 3 : -3)); // a steady feed's noise
  assert.ok(Math.abs(flat.level(303) - 0.5) < 0.1, `noise not stretched ${flat.level(303)}`);
  for (let i = 0; i < 600; i++) r.add(900); // the range moves with the feed
  assert.ok(Math.abs(r.level(900) - 0.5) < 0.1);
});

test('the level moves with the feed\'s minutes, not its batches', () => {
  const sc = createScheduler({ random: rng(5) });
  const levels = [];
  for (let tick = 0; tick < 1200; tick++) {
    // Batches: every other tick empty, the rest about 300; a busier stretch in the second 5 minutes.
    const busy = tick >= 600 ? 1.3 : 1;
    sc.ingest(ev({ issuances: tick % 2 ? 0 : Math.round(300 * busy * (0.6 + 0.8 * rng(tick)())) }), tick * 500);
    levels.push(sc.level);
  }
  // Steady stretches (after the first minute, and away from the step up) barely wobble.
  let jump = 0;
  for (let i = 120; i < levels.length; i++) {
    if (i < 600 || i >= 700) jump = Math.max(jump, Math.abs(levels[i] - levels[i - 2]));
  }
  assert.ok(jump < 0.1, `level step per second ${jump}`);
  assert.ok(levels[640] > 0.85, `rises when the feed gets busier: ${levels[640]}`);
});
