// Player page wiring: the WebSocket, Tone and the DOM around app.js (lifecycle), sched.js (scheduler)
// and visuals.js (field). All server text goes in with textContent or canvas fillText, never as HTML.
import { createEngine } from './audio.js';
import { createScheduler } from './sched.js';
import { createApp } from './app.js';
import { createField, truncate } from './visuals.js';

const Tone = window.Tone;
const $ = (id) => document.getElementById(id);
const RECENT_MAX = 5;

const sched = createScheduler();
const field = createField({ canvas: $('field'), list: $('log'), why: $('why') });
let engine = null;
let loops = 0;
let lateness = 0;
let issuanceRate = 0;
let available = false;
let logs = 0;
let lastState = null;

// Keyboard-reachable record of the last few suspicious names and why (the canvas panel is hover-only).
function recent(item) {
  const li = document.createElement('li');
  const name = document.createElement('bdi');
  name.textContent = truncate(item.u || item.d);
  const why = document.createElement('span');
  why.textContent = ` — ${(item.why ?? []).join('; ')}`;
  li.append(name, why);
  const ol = $('recent');
  ol.prepend(li);
  while (ol.children.length > RECENT_MAX) ol.lastChild.remove();
}

function spark(item, kind) {
  field.spark(item, kind);
  if (kind === 'sus') recent(item);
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
  logs = Object.keys(ev.sources).length;
  $('rate').textContent = String(Math.round(issuanceRate));
  $('rateLabel').textContent = `certs/s seen in ${logs} log${logs === 1 ? '' : 's'}`;
  $('today').textContent = String(ev.today.flaggedIssuances);
  $('demo').classList.toggle('hidden', ev.mode !== 'demo');
  if (lastState) badge(lastState);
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

function badge(s) {
  const el = $('badge');
  let text = BADGE[s.conn];
  let cls = 'down';
  const n = logs ? ` · ${logs} log${logs === 1 ? '' : 's'}` : '';
  if (s.conn === 'open') {
    if (s.feed === 'live' || s.feed === 'pending') [text, cls] = [`connected${n}`, ''];
    else if (s.feed === 'degraded') [text, cls] = [`connected — some CT sources down${n}`, 'degraded'];
    else if (s.feed === 'stale') text = 'connected — feed stalled';
    else text = 'connected — no live CT sources';
  }
  el.textContent = text;
  el.className = `badge ${cls}`;
}

function onChange(s) {
  lastState = s;
  available = s.available;
  badge(s);
  if (s.conn !== 'open') $('rate').textContent = '–';
  $('retry').classList.toggle('hidden', s.conn !== 'disconnected');
  const btn = $('pause');
  btn.disabled = s.audio === 'idle';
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
    field.purge(false);
  },
  onChange,
});

$('listen').addEventListener('click', async () => {
  $('gate').classList.add('hidden');
  await app.play();
  applyMixer();
});
$('pause').addEventListener('click', () => app.toggle());
$('retry').addEventListener('click', () => app.retry());

// Mixer: native range inputs (dB) and toggle buttons, so it works from the keyboard.
for (const input of document.querySelectorAll('[data-layer]')) {
  input.addEventListener('input', () => {
    const db = Number(input.value);
    if (engine) engine.channels[input.dataset.layer].volume.rampTo(db <= -40 ? -Infinity : db, 0.1);
    input.setAttribute('aria-valuetext', db <= -40 ? 'off' : `${db} dB`);
  });
}
for (const btn of document.querySelectorAll('[data-mute],[data-solo]')) {
  btn.addEventListener('click', () => {
    const on = btn.getAttribute('aria-pressed') !== 'true';
    btn.setAttribute('aria-pressed', String(on));
    applyMixer();
  });
}
// Re-applied after the engine exists, so settings made before the first click are kept.
function applyMixer() {
  if (!engine) return;
  for (const input of document.querySelectorAll('[data-layer]')) input.dispatchEvent(new Event('input'));
  for (const btn of document.querySelectorAll('[data-mute],[data-solo]')) {
    const on = btn.getAttribute('aria-pressed') === 'true';
    if (btn.dataset.mute) engine.channels[btn.dataset.mute].mute = on;
    else engine.channels[btn.dataset.solo].solo = on;
  }
}

// Visibility never touches the audio graph or the socket; it only drops what went stale meanwhile.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) field.purge(true);
  else {
    sched.clear();
    field.purge(false);
  }
});

setInterval(() => {
  app.check();
  field.purge(false);
}, 1000);

app.connect();

// Debug handle for the browser checks.
window.__choir = {
  get pool() { return sched.size; },
  get sparks() { return field.size; },
  get overlaps() { return field.overlaps(); },
  get sockets() { return app.sockets(); },
  get loops() { return loops; },
  get lateness() { return Math.round(lateness * 1000); }, // ms
  get state() { return app.state(); },
};
