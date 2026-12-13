// Player page wiring: the WebSocket, Tone and the DOM around app.js (lifecycle), sched.js (scheduler)
// and visuals.js (field). All server text goes in with textContent or canvas fillText, never as HTML.
import { createEngine } from './audio.js';
import { SEA_NAMES, seaFor } from './sea.js';
import { createScheduler } from './sched.js';
import { GROOVES, harmonyAt, stepsOf } from './beat.js';
import { createApp } from './app.js';
import { createField, truncate } from './visuals.js';
import { createClock, daylight, elevation, fireAt, locate, moonPhase, smokeAt } from './daytime.js';
import { CLEAR, PRESETS, SEASONS, approach, forSea, driftOf, fromConditions, gustAt, nextFlash, season } from './weather.js';
import { MAIN, createEggTimer, fitsSea, inSeason, needsDay, needsNight, needsStorm, createEggs, pickEgg, secretWord } from './eggs.js';
import { glow } from './scenes.js';

const Tone = window.Tone;
const $ = (id) => document.getElementById(id);
const RECENT_MAX = 5;

// Notes follow the current scene's chords (called per slot, after the field exists).
// The melody follows the scene's chords and its composed rhythm at the feed's activity level.
const sched = createScheduler({ harmony: (i, level) => harmonyAt(GROOVES[field.scene], i, level) }); // level: how many notes wait
// Page panels the moving names steer around, measured where they actually are.
const PANELS = ['.wordmark', '.info', '.badges', '.scene-pick', '#daytime', '#weather', '#seaPick', '.counters', '.mixer'].map((q) => document.querySelector(q));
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
let flashDist = 5; // its thunder's delay in seconds (3 s a km): where the bolt lands and how bright
const wxTarget = () => {
  const s = wxChoice === 'live' ? (wxLive?.state ?? CLEAR) : PRESETS[wxChoice];
  return field.scene === 'ocean' ? forSea(s, seaNow()) : s;
};
// The weather menu offers only what can fall on the ocean's sea: no snow or blizzard on a tropical sea,
// no rain on a polar one (a picked one that no longer fits becomes the nearest that does).
function fitWeather() {
  const no = field.scene === 'ocean' ? { tropical: ['snow', 'blizzard'], polar: ['rain'] }[seaNow()] ?? [] : [];
  for (const o of $('wx').options) o.disabled = no.includes(o.value);
  if (no.includes(wxChoice)) {
    wxChoice = { snow: 'rain', blizzard: 'thunder', rain: 'snow' }[wxChoice];
    $('wx').value = wxChoice;
    showTime();
  }
}
const seasonNow = () => seasonPick ?? season(new Date(), where.lat);
// The sea's character (ocean scene): by latitude, or picked; the pick is remembered on this browser.
let seaChoice = 'auto';
try {
  seaChoice = SEA_NAMES.includes(localStorage.getItem('sea')) ? localStorage.getItem('sea') : 'auto';
} catch {
  // storage blocked: auto
}
const seaNow = () => (seaChoice === 'auto' ? seaFor(where.lat) : seaChoice);
const tod = () => {
  const hour = clock.hour();
  const sun = clock.sun();
  const el = elevation(hour, sun);
  const se = seasonNow();
  return { ...el, busy: available ? sched.level : 0.5, day: daylight(el.e), fire: fireAt(hour, sun), smoke: smokeAt(hour, sun), hour, moon: moonPhase(new Date()), south: where.lat < 0, wx, sea: seaNow(), season: se, drift: driftOf(se, wxChoice === 'live' ? wxLive?.temp : null, wx), flash, flashDist };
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
  $('seaPick').classList.toggle('hidden', chosen !== 'ocean');
  fitWeather();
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
  engine?.setWeather(DAYTIME_SCENES.has(field.scene) ? wx : CLEAR);
  engine?.setSea(seaNow());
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
$('sea').value = seaChoice;
$('seaOut').textContent = seaChoice === 'auto' ? seaNow() : '';
$('sea').addEventListener('change', (e) => {
  seaChoice = e.target.value;
  $('seaOut').textContent = seaChoice === 'auto' ? seaNow() : '';
  fitWeather();
  engine?.setSea(seaNow());
  try {
    localStorage.setItem('sea', seaChoice);
  } catch {
    // not remembered; still switched
  }
});
$('wx').addEventListener('change', (e) => {
  wxChoice = e.target.value;
  showTime();
});
// Lightning in a storm: the scene flashes now, the thunder follows by the storm's distance.
(function storm() {
  const f = nextFlash();
  setTimeout(() => {
    if (wx.storm > 0.5 && wx.sky !== 'blizzard' && DAYTIME_SCENES.has(field.scene) && !document.hidden) {
      flash = performance.now();
      flashDist = f.rumble;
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
setInterval(() => engine?.setGust(gustAt(performance.now())), 50); // storm gusts last under 2 s
// The drawn weather eases toward the chosen one every frame, so waves and rain change smoothly:
// live changes drift in over ~10 s, a pick over ~2 s.
let wxAt = performance.now();
(function easeWeather(now) {
  const dt = Math.min(0.1, (now - wxAt) / 1000);
  wxAt = now;
  wx = approach(wx, wxTarget(), 1 - Math.exp(-dt / (wxChoice === 'live' ? 8 : 1.6)));
  requestAnimationFrame(easeWeather);
})(wxAt);

// Easter eggs (docs/easter-eggs.md): rare, only while the music plays and the page is in view. A
// shooting star waits for the night.
const eggTimer = createEggTimer();
const playEgg = (kind, rare = false) => field.egg(kind ?? MAIN[field.scene], rare);
setInterval(() => {
  if (lastState?.audio !== 'playing' || document.hidden || field.reduced) return;
  const now = performance.now();
  eggTimer.start(now);
  if (!eggTimer.due(now)) return;
  const kind = pickEgg(field.scene, Math.random, (k) => (!needsNight(k, field.scene) || tod().day <= 0.25) && (!needsDay(k) || tod().day >= 0.3) && (!needsStorm(k) || wx.storm > 0.5) && fitsSea(k, tod().sea) && inSeason(k, new Date())); // a storm's egg in a storm; Santa in December (at night over land and sea); a shooting star, a lure, a lighthouse, nocturnal animals need night; day animals need day
  if (!kind || field.eggActive || !playEgg(kind, eggTimer.rare())) eggTimer.retry(now);
  else eggTimer.done(now);
}, 1000);

// Display mode: for leaving it running on a screen. Full screen hides everything but the scene; Esc leaves.
// Hiding works even where full screen is refused (some embedded browsers).
const leaveDisplay = () => {
  document.body.classList.remove('display');
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
};
$('display').addEventListener('click', () => {
  document.body.classList.add('display');
  document.documentElement.requestFullscreen?.().catch(() => {});
});
document.addEventListener('keydown', (e) => e.key === 'Escape' && leaveDisplay());
document.addEventListener('fullscreenchange', () => !document.fullscreenElement && leaveDisplay());
let stillTimer;
document.addEventListener('pointermove', () => {
  document.body.classList.remove('still');
  clearTimeout(stillTimer);
  stillTimer = setTimeout(() => document.body.classList.add('still'), 2000);
});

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
  let tick = 0; // 48 per bar: a 16th every 3, a triplet 8th every 4, so scenes switch grid on the bar
  new Tone.Loop((time) => {
    const per = 48 / stepsOf(GROOVES[field.scene]);
    if (tick++ % per !== 0) return;
    lateness = Math.max(lateness * 0.98, Tone.getContext().currentTime - time);
    // The music follows the rate's place in its own recent range (sched.level), not a fixed scale.
    engine.setRainRate(available ? sched.level : 0);
    engine.setActivity(available ? sched.level : 0, issuanceRate > 0 ? lastPerSec / issuanceRate : 1);
    const now = performance.now();
    const i = (tick - 1) / per;
    engine.beat(i, time);
    // The slot's note, then any others with it: a dyad, or every note that is late (so none is skipped).
    const plays = [sched.slot(i, now)];
    for (let r; (r = sched.extra(i, now)); ) plays.push(r);
    for (const r of plays) {
      if (!r) continue;
      // On the grid (quantized), with +-12% in touch so repeated notes don't sound machine-stamped.
      if (r.type === 'note') engine.playNote(r.item.ca, r.midi, r.velocity * (0.88 + 0.24 * Math.random()), time);
      else engine.playAccent(r.item.accent, time, r.midi);
      drawAt(r.item, r.type, time);
    }
  }, '48n').start(0);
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
  engine.grains(ev.counts.issuances, Tone.now() + 0.05); // every certificate of the tick, as a soft grain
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
  get level() { return sched.level; }, // the rate's place in its recent range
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
  flash(delay = 4) { flash = performance.now(); flashDist = delay; engine?.thunder(delay, 1); },
  egg: (kind, rare) => playEgg(kind, rare), // show an egg now, for review (G5)
  get sockets() { return app.sockets(); },
  get loops() { return loops; },
  get lateness() { return Math.round(lateness * 1000); }, // ms
  get state() { return app.state(); },
};
