// Phase 0 audio sketch: drives the real engine (audio.js) and pitch mapping (pitch.js)
// from hard-coded synthetic domains on reserved names, to validate the musical direction.
import { createEngine } from './audio.js';
import { midiFor, degree, STRONG_DEGREES } from './pitch.js';

const Tone = window.Tone;
const $ = (id) => document.getElementById(id);

const WORDS = ['bakery', 'harbor', 'lantern', 'orchard', 'meadow', 'atlas', 'quill', 'ember', 'willow', 'copper',
  'tide', 'juniper', 'garnet', 'sparrow', 'cedar', 'violet', 'summit', 'fable', 'marble', 'thistle'];
const TLDS = ['example', 'test', 'example.com', 'example.net', 'example.org'];
const CAS = [['letsencrypt', 0.62], ['google', 0.16], ['sectigo', 0.1], ['digicert', 0.07], ['other', 0.05]];
const SUS = ['acmebank-verify.test', 'globexpay-login.example', 'acrnebank.test', 'secure-acmebank-account.example'];

const pick = (a) => a[Math.floor(Math.random() * a.length)];
function pickCA() {
  let r = Math.random();
  for (const [ca, w] of CAS) if ((r -= w) < 0) return ca;
  return 'other';
}
function fakeIssuance() {
  const d = `${pick(WORDS)}-${pick(WORDS)}.${pick(TLDS)}`;
  const r = Math.random();
  return { d, ca: pickCA(), kind: r < 0.03 ? 'wildcard' : r < 0.04 ? 'sensitive' : 'note', born: performance.now() };
}

let engine;
let rate = 300;
let pool = [];
let slot = 0;
let lastSour = -Infinity;
let accentCooldown = 0;

const density = () => Math.min(0.6, Math.max(0.15, 0.15 + (0.45 * Math.log10(rate / 20)) / Math.log10(40)));

function log(text, cls) {
  const li = document.createElement('li');
  li.textContent = text;
  if (cls) li.className = cls;
  const ol = $('log');
  ol.prepend(li);
  while (ol.children.length > 14) ol.lastChild.remove();
}

// Server stand-in: ~8 note candidates per second into a bounded pool, 2 s freshness.
setInterval(() => {
  if (!engine) return;
  for (let i = 0; i < 4; i++) pool.push(fakeIssuance());
  const now = performance.now();
  pool = pool.filter((c) => now - c.born < 2000).slice(-8);
}, 500);

function schedule(time) {
  const s = slot++;
  engine.setRainRate(rate);
  if (Math.random() > density() || pool.length === 0) return;

  const accents = pool.filter((c) => c.kind !== 'note');
  const useAccent = accents.length > 0 && accentCooldown === 0;
  const candidates = useAccent ? accents : pool.filter((c) => c.kind === 'note');
  if (candidates.length === 0) return;
  const c = pick(candidates);

  if (c.kind === 'note') {
    // Strong beats prefer scale degrees 1, 3, 5; skip rather than bend.
    if (s % 4 === 0 && !STRONG_DEGREES.has(degree(c.d))) return;
    const bar = Math.floor(s / 16) % 4;
    const swell = 0.55 + 0.35 * Math.sin(((bar * 16 + (s % 16)) / 64) * Math.PI);
    engine.playNote(c.ca, midiFor(c.d, c.ca), swell, time);
    accentCooldown = Math.max(0, accentCooldown - 1);
  } else {
    engine.playAccent(c.kind, time);
    accentCooldown = 3;
  }
  pool = pool.filter((x) => x !== c);
  Tone.getDraw().schedule(() => log(`${c.ca.padEnd(11)} ${c.kind === 'note' ? '' : `[${c.kind}] `}${c.d}`, `ca-${c.ca}`), time);
}

function maybeSour(time) {
  const now = performance.now();
  if (now - lastSour < 9000 + Math.random() * 6000) return;
  lastSour = now;
  const d = pick(SUS);
  engine.playSour(time);
  Tone.getDraw().schedule(() => log(`looks suspicious  ${d}`, 'sus'), time);
}

$('listen').addEventListener('click', async () => {
  if (!engine) {
    engine = createEngine(Tone);
    new Tone.Loop(schedule, '16n').start(0);
    new Tone.Loop(maybeSour, '1m').start('2m');
  }
  await engine.start();
  $('gate').classList.add('hidden');
});

$('rate').addEventListener('input', (e) => {
  rate = Number(e.target.value);
  $('rateOut').textContent = String(rate);
});

for (const input of document.querySelectorAll('[data-layer]')) {
  input.addEventListener('input', () => {
    if (engine) engine.channels[input.dataset.layer].volume.rampTo(Number(input.value), 0.1);
  });
}
for (const btn of document.querySelectorAll('[data-mute],[data-solo]')) {
  btn.addEventListener('click', () => {
    if (!engine) return;
    const on = btn.getAttribute('aria-pressed') !== 'true';
    btn.setAttribute('aria-pressed', String(on));
    if (btn.dataset.mute) engine.channels[btn.dataset.mute].mute = on;
    else engine.channels[btn.dataset.solo].solo = on;
  });
}
$('pause').addEventListener('click', async (e) => {
  if (!engine) return;
  const paused = e.target.getAttribute('aria-pressed') === 'true';
  e.target.setAttribute('aria-pressed', String(!paused));
  e.target.textContent = paused ? 'pause' : 'resume';
  if (paused) await engine.resume();
  else await engine.pause();
});
