// Player page wiring: the WebSocket, Tone and the DOM around app.js (lifecycle) and sched.js (scheduler).
// Phase 3 renders what plays as a plain list; Phase 4 replaces it with the visual field and mixer.
// All server text goes in with textContent, never as HTML.
import { createEngine } from './audio.js';
import { createScheduler } from './sched.js';
import { createApp } from './app.js';

const Tone = window.Tone;
const $ = (id) => document.getElementById(id);
const SPARK_MS = 8000;
const SPARK_MAX = 14; // the Phase 3 list; the Phase 4 field allows 120
const MAX_LEN = 64;

const sched = createScheduler();
let engine = null;
let loops = 0;
let lateness = 0;
let issuanceRate = 0;
let available = false;

function show(text) {
  return text.length > MAX_LEN ? `${text.slice(0, MAX_LEN - 1)}…` : text;
}

// One row per issuance that plays (or one red row per fresh sus), drawn once.
function spark(item, kind) {
  const li = document.createElement('li');
  li.dataset.born = String(performance.now());
  const d = show(item.d);
  if (kind === 'sus') {
    li.className = 'sus';
    li.textContent = `looks suspicious  ${d}`;
    if (item.u) li.title = item.u;
  } else {
    li.className = `ca-${item.ca}`;
    li.textContent = `${item.ca.padEnd(11)} ${kind === 'accent' ? `[${item.accent}] ` : ''}${d}`;
  }
  const ol = $('log');
  ol.prepend(li);
  while (ol.children.length > SPARK_MAX) ol.lastChild.remove();
}

function purgeSparks(all) {
  const now = performance.now();
  for (const li of [...$('log').children]) {
    if (all || now - Number(li.dataset.born) > SPARK_MS) li.remove();
  }
}

// Draw in sync with the audio; Tone.Draw drops callbacks more than 0.25 s late.
const drawAt = (item, kind, time) => Tone.getDraw().schedule(() => spark(item, kind), time);

function createAudio() {
  engine = createEngine(Tone);
  let index = 0;
  new Tone.Loop((time) => {
    lateness = Math.max(lateness * 0.98, Tone.getContext().currentTime - time);
    engine.setRainRate(available ? issuanceRate : 0);
    const now = performance.now();
    const i = index++;
    for (const r of [sched.slot(i, now), sched.extra(i, now)]) {
      if (!r) continue;
      if (r.type === 'note') engine.playNote(r.item.ca, r.midi, r.velocity, time);
      else engine.playAccent(r.item.accent, time);
      drawAt(r.item, r.type, time);
    }
  }, '16n').start(0);
  loops++;
  return engine;
}

function onEvent(ev, play) {
  const perSec = ev.counts.issuances * 2;
  issuanceRate = issuanceRate === 0 ? perSec : issuanceRate * 0.8 + perSec * 0.2;
  const logs = Object.keys(ev.sources).length;
  $('rate').textContent = String(Math.round(issuanceRate));
  $('rateLabel').textContent = `certs/s seen in ${logs} log${logs === 1 ? '' : 's'}`;
  $('today').textContent = String(ev.today.flaggedIssuances);
  $('demo').classList.toggle('hidden', ev.mode !== 'demo');
  if (!play) return;
  // Several in one tick are staggered so each is heard.
  const t0 = Tone.now();
  sched.ingest(ev, performance.now()).forEach((a, i) => {
    const t = t0 + i * 0.15;
    if (a.type === 'sour') engine.playSour(t);
    else engine.playSting(t);
    drawAt(a.item, 'sus', t);
  });
}

const BADGE = {
  connecting: 'connecting…',
  reconnecting: 'reconnecting…',
  disconnected: 'disconnected',
};

function onChange(s) {
  available = s.available;
  const badge = $('badge');
  let text = BADGE[s.conn];
  let cls = 'down';
  if (s.conn === 'open') {
    if (s.feed === 'live' || s.feed === 'pending') [text, cls] = ['connected', ''];
    else if (s.feed === 'degraded') [text, cls] = ['connected — some CT sources down', 'degraded'];
    else if (s.feed === 'stale') text = 'connected — feed stalled';
    else text = 'connected — no live CT sources';
  }
  badge.textContent = text;
  badge.className = `badge ${cls}`;
  $('retry').classList.toggle('hidden', s.conn !== 'disconnected');
  const btn = $('pause');
  btn.classList.toggle('hidden', s.audio === 'idle');
  btn.textContent = s.audio === 'paused' ? 'resume' : 'pause';
  btn.setAttribute('aria-pressed', String(s.audio === 'paused'));
}

const app = createApp({
  openSocket() {
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    const sock = { close: () => ws.close() };
    ws.onopen = () => sock.onopen();
    ws.onmessage = (m) => sock.onmessage(m.data);
    ws.onclose = () => sock.onclose();
    return sock;
  },
  createAudio,
  onEvent,
  onPurge() {
    sched.clear();
    purgeSparks(false);
  },
  onChange,
});

$('listen').addEventListener('click', async () => {
  $('gate').classList.add('hidden');
  await app.play();
});
$('pause').addEventListener('click', () => app.toggle());
$('retry').addEventListener('click', () => app.retry());

// Visibility never touches the audio graph or the socket; it only drops what went stale meanwhile.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) purgeSparks(true);
  else {
    sched.clear();
    purgeSparks(false);
  }
});

setInterval(() => {
  app.check();
  purgeSparks(false);
}, 1000);

app.connect();

// Debug handle for the browser checks.
window.__choir = {
  get pool() { return sched.size; },
  get sparks() { return $('log').children.length; },
  get sockets() { return app.sockets(); },
  get loops() { return loops; },
  get lateness() { return Math.round(lateness * 1000); }, // ms
  get state() { return app.state(); },
};
