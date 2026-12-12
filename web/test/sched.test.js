import { test } from 'node:test';
import assert from 'node:assert/strict';
import { degree, STRONG_DEGREES } from '../pitch.js';
import {
  createScheduler, density, expired, POOL_MAX, FRESH_MS, MAX_EVENT_AGE_MS, SOUR_EVERY_MS, ACCENT_COOLDOWN,
  DENSITY_MIN, DENSITY_MAX,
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

test('density stays within bounds and rises with the rate', () => {
  assert.equal(density(0), DENSITY_MIN);
  assert.equal(density(1), DENSITY_MIN);
  assert.equal(density(1e6), DENSITY_MAX);
  assert.ok(density(100) < density(400));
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
  for (let tick = 0; tick < 400; tick++) {
    const t = tick * 500;
    sc.ingest(ev({ notes: [note(), note(), note(), note()], issuances: 100 }), t); // 200/s
    for (let i = 0; i < 3; i++, slots++) if (sc.slot(slots * 2 + 1, t + i * 170)) played++;
  }
  const want = density(200);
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

// Names whose degree does / does not fit a strong beat.
function namesBy(strong, n) {
  const out = [];
  for (let i = 0; out.length < n; i++) {
    const d = `beat${i}.example`;
    if (STRONG_DEGREES.has(degree(d)) === strong) out.push(d);
  }
  return out;
}

test('a strong beat picks a fitting note instead of going silent', () => {
  const [weak] = namesBy(false, 1);
  const [strong] = namesBy(true, 1);
  for (let k = 0; k < 50; k++) {
    const sc = createScheduler({ random: rng(10 + k) });
    sc.ingest(ev({ notes: [{ ...note(), d: weak }, { ...note(), d: strong }], issuances: 1e5 }), 0);
    const r = sc.slot(0, 1);
    if (r) assert.equal(r.item.d, strong);
  }
  // only non-fitting notes: the strong beat is silent and the note stays for a later slot
  const sc = createScheduler({ random: always });
  sc.ingest(ev({ notes: [{ ...note(), d: weak }] }), 0);
  assert.equal(sc.slot(0, 1), null);
  assert.equal(sc.slot(1, 2)?.item.d, weak);
});

test('extra() adds a quieter note, never an accent, and never the same issuance twice', () => {
  const sc = createScheduler({ random: always });
  sc.ingest(ev({ notes: [note(), note()], accents: [accent()] }), 0);
  const first = sc.slot(1, 1);
  assert.equal(first.type, 'accent');
  const second = sc.extra(1, 1);
  assert.equal(second.type, 'note');
  const third = sc.extra(1, 1);
  assert.notEqual(third.item, second.item);
  assert.equal(sc.extra(1, 1), null, 'only accents are left');
  assert.ok(Math.abs(second.velocity - 0.7 * (0.55 + 0.35 * Math.sin(Math.PI / 64))) < 1e-9, 'quieter by 0.7');
});
