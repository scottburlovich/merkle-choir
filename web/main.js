// Player page wiring: the WebSocket, Tone and the DOM around app.js (lifecycle), sched.js (scheduler)
// and visuals.js (field). All server text goes in with textContent or canvas fillText, never as HTML.
import { createEngine } from './audio.js';
import { createScheduler } from './sched.js';
import { GROOVES, harmonyAt, intensityOf } from './beat.js';
import { createApp } from './app.js';
import { createField, truncate } from './visuals.js';
import { createClock, daylight, elevation, locate, moonPhase } from './daytime.js';
import { CLEAR, PRESETS, SEASONS, approach, driftOf, fromConditions, nextFlash, season } from './weather.js';
import { MAIN, createEggTimer, createEggs, pickEgg, secretWord } from './eggs.js';
import { glow } from './scenes.js';

const Tone = window.Tone;
const $ = (id) => document.getElementById(id);
const RECENT_MAX = 5;

// Notes follow the current scene's chords (called per slot, after the field exists).
const sched = createScheduler({ harmony: (i) => harmonyAt(GROOVES[field.scene], i) });
// Page panels the moving names steer around, measured where they actually are.
const PANELS = ['.wordmark', '.info', '.badges', '.scene-pick', '#daytime', '#weather', '.counters', '.mixer'].map((q) => document.querySelector(q));
const avoid = () =>
  PANELS.map((el) => el.getBoundingClientRect())
    .filter((r) => r.width && r.height)
    .map((r) => ({ x: r.left, y: r.top, w: r.width, h: r.height }));
// Time of day: the visitor's clock, or the scrubber / "play day" override.
// A rough location from the browser's time zone (its principal city): no IP or location permission.
const where = locate(Intl.DateTimeFormat().resolvedOptions().timeZone);
const clock = createClock(undefined, undefined, where);
// Weather (live from the server's /weather, or a state picked in the control) and the season.
let wxLive = null; // { state, temp } from Open-Meteo via our server; null until it answers
let wxChoice = 'live';
let wx = { ...CLEAR }; // what is drawn: drifts toward the target
let seasonPick = null; // debug override (__choir.season)
let flash = 0; // performance.now() of the last lightning flash
const wxTarget = () => (wxChoice === 'live' ? (wxLive?.state ?? CLEAR) : PRESETS[wxChoice]);
const seasonNow = () => seasonPick ?? season(new Date(), where.lat);
const tod = () => {
  const hour = clock.hour();
  const el = elevation(hour, clock.sun());
  const se = seasonNow();
  return { ...el, day: daylight(el.e), hour, moon: moonPhase(new Date()), south: where.lat < 0, wx, season: se, drift: driftOf(se, wxChoice === 'live' ? wxLive?.temp : null, wx), flash };
};
const eggs = createEggs({ glowSprite: glow, sound: (kind, detail) => engine?.playEgg(kind, detail) });
const field = createField({ canvas: $('field'), list: $('log'), why: $('why'), avoid, tod, eggs });

// Scene picker; the choice is remembered on this browser only.
function savedScene() {
  try {
    return localStorage.getItem('scene');
  } catch {
    return null; // storage blocked: fall back to the default
  }
}
let engine = null;
// Each scene has its own sound kit and groove; the engine crossfades between them.
const DAYTIME_SCENES = new Set(['landscape', 'ocean']);
const setScene = (name) => {
  const chosen = field.setScene(name);
  if (engine) engine.setKit(chosen);
  $('daytime').classList.toggle('hidden', !DAYTIME_SCENES.has(chosen));
  $('weather').classList.toggle('hidden', !DAYTIME_SCENES.has(chosen));
  return chosen;
};

// The time-of-day control: dragging sets the hour, "play day" runs a day in a minute, "live" follows the clock.
const hhmm = (hour) => {
  const m = Math.floor((((hour % 24) + 24) % 24) * 60);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};
function showTime() {
  const hour = clock.hour();
  if (clock.mode !== 'manual') $('tod').value = String(Math.floor(hour * 60));
  $('tod').setAttribute('aria-valuetext', hhmm(hour));
  $('todOut').textContent = clock.mode === 'live' ? `live ${hhmm(hour)}` : hhmm(hour);
  $('todPlay').setAttribute('aria-pressed', String(clock.mode === 'play'));
  $('todLive').setAttribute('aria-pressed', String(clock.mode === 'live'));
  const day = daylight(elevation(hour, clock.sun()).e);
  engine?.setDaylight(day);
  document.body.classList.toggle('bright', DAYTIME_SCENES.has(field.scene) && day > 0.35);
  wx = approach(wx, wxTarget(), wxChoice === 'live' ? 0.03 : 0.15); // live changes drift in over ~10 s; a pick in ~2 s
  engine?.setWeather(DAYTIME_SCENES.has(field.scene) ? wx : CLEAR);
  $('wxCredit').classList.toggle('hidden', !(wxChoice === 'live' && wxLive));
  $('wxOut').textContent = wxChoice === 'live' ? (wxLive ? wxLive.state.sky : 'clear') : '';
}

// Live weather for the time zone's city, every 15 minutes while the tab is in view. No zone, no fetch:
// the fallback location is a guess. 404 means the server has weather off (demo mode): stop asking.
async function fetchWeather() {
  if (document.hidden || !where.zone) return;
  try {
    const res = await fetch(`/weather?lat=${where.lat}&lon=${where.lon}`);
    if (res.status === 404) return clearInterval(wxTimer);
    if (res.status === 503) return void setTimeout(fetchWeather, 60 * 1000); // the server is spacing out calls
    if (!res.ok) return;
    const c = await res.json();
    wxLive = { state: fromConditions(c), temp: c.temp };
  } catch {
    // offline: keep what we had
  }
}
const wxTimer = setInterval(fetchWeather, 15 * 60 * 1000);
fetchWeather();
$('wx').addEventListener('change', (e) => {
  wxChoice = e.target.value;
  showTime();
});
// Lightning in a storm: the scene flashes now, the thunder follows by the storm's distance.
(function storm() {
  const f = nextFlash();
  setTimeout(() => {
    if (wx.storm > 0.5 && DAYTIME_SCENES.has(field.scene) && !document.hidden) {
      flash = performance.now();
      engine?.thunder(f.rumble, wx.storm);
    }
    storm();
  }, f.wait * 1000);
})();
$('tod').addEventListener('input', (e) => {
  clock.set(Number(e.target.value) / 60);
  showTime();
});
$('todPlay').addEventListener('click', () => {
  clock.play();
  showTime();
});
$('todLive').addEventListener('click', () => {
  clock.live();
  showTime();
});
setInterval(showTime, 250);

// Easter eggs (docs/easter-eggs.md): rare, only while the music plays and the page is in view. A
// shooting star waits for the night.
const eggTimer = createEggTimer();
const playEgg = (kind, rare = false) => field.egg(kind ?? MAIN[field.scene], rare);
setInterval(() => {
  if (lastState?.audio !== 'playing' || document.hidden || field.reduced) return;
  const now = performance.now();
  eggTimer.start(now);
  if (!eggTimer.due(now)) return;
  const kind = pickEgg(field.scene, Math.random, (k) => k !== 'star' || tod().day <= 0.25); // a shooting star needs night
  if (!kind || field.eggActive || !playEgg(kind, eggTimer.rare())) eggTimer.retry(now);
  else eggTimer.done(now);
}, 1000);

// Secret words (X1): typing a scene's word goes there and plays its egg.
let typed = '';
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1 || e.target.closest?.('input, select, textarea')) return;
  typed = (typed + e.key.toLowerCase()).slice(-12);
  const scene = secretWord(typed);
  if (!scene) return;
  typed = '';
  if (field.scene !== scene) {
    $('scene').value = setScene(scene);
    setTimeout(() => playEgg(), 1500); // after the scene's first names arrive
  } else playEgg();
});
$('scene').value = setScene(savedScene());
$('scene').addEventListener('change', (e) => {
  e.target.value = setScene(e.target.value);
  try {
    localStorage.setItem('scene', e.target.value);
  } catch {
    // not remembered; still switched
  }
});
let loops = 0;
let lateness = 0;
let issuanceRate = 0;
let lastPerSec = 0;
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
  // A playback-sized audio buffer: latency doesn't matter for ambient music, and the default
  // interactive buffer (~5 ms) crackles under a heavy kit.
  Tone.setContext(new Tone.Context({ latencyHint: 'playback' }));
  engine = createEngine(Tone);
  engine.setKit(field.scene);
  let index = 0;
  new Tone.Loop((time) => {
    lateness = Math.max(lateness * 0.98, Tone.getContext().currentTime - time);
    engine.setRainRate(available ? issuanceRate : 0);
    engine.setActivity(available ? intensityOf(issuanceRate) : 0, issuanceRate > 0 ? lastPerSec / issuanceRate : 1);
    const now = performance.now();
    const i = index++;
    engine.beat(i, time);
    for (const r of [sched.slot(i, now), sched.extra(i, now)]) {
      if (!r) continue;
      // Played, not sequenced: up to 12 ms behind the grid and +-12% in touch.
      if (r.type === 'note') engine.playNote(r.item.ca, r.midi, r.velocity * (0.88 + 0.24 * Math.random()), time + Math.random() * 0.012);
      else engine.playAccent(r.item.accent, time, r.midi);
      drawAt(r.item, r.type, time);
    }
  }, '16n').start(0);
  loops++;
  return engine;
}

function onEvent(ev, play) {
  const perSec = ev.counts.issuances * 2;
  issuanceRate = issuanceRate === 0 ? perSec : issuanceRate * 0.8 + perSec * 0.2;
  lastPerSec = perSec;
  logs = Object.keys(ev.sources).length;
  $('rate').textContent = String(Math.round(issuanceRate));
  $('rateLabel').textContent = `certs/s seen in ${logs} log${logs === 1 ? '' : 's'}`;
  $('today').textContent = String(ev.today.flaggedIssuances);
  $('demo').classList.toggle('hidden', ev.mode !== 'demo');
  if (lastState) badge(lastState);
  if (!play) return;
  // Each lands on the 8th-note grid; several in one tick go an 8th apart so each is heard.
  sched.ingest(ev, performance.now()).forEach((a, i) => {
    const t = engine.susTime(i);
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
  get scene() { return field.scene; },
  get peak() { return engine ? engine.peak() : -Infinity; },
  get spectrum() { return engine ? engine.spectrum() : null; },
  get engine() { return engine; }, // for level checks from the console
  get clock() { return clock; },
  get where() { return where; },
  get weather() { return { choice: wxChoice, live: wxLive, drawn: wx, season: seasonNow() }; },
  season(name) { seasonPick = SEASONS.includes(name) ? name : null; },
  flash() { flash = performance.now(); engine?.thunder(4, 1); },
  egg: (kind, rare) => playEgg(kind, rare), // show an egg now, for review (G5)
  get sockets() { return app.sockets(); },
  get loops() { return loops; },
  get lateness() { return Math.round(lateness * 1000); }, // ms
  get state() { return app.state(); },
};
