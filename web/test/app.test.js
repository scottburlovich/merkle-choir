import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp, STALE_MS, MAX_FAILURES, RECONNECT_MAX_MS } from '../app.js';

// Fakes for every injected dependency; nothing here touches a real socket, timer or AudioContext.
function harness() {
  const h = { clock: 0, sockets: [], timers: [], engines: [], events: [], purges: 0 };
  h.app = createApp({
    openSocket: () => {
      const s = { closed: false, close() { this.closed = true; } };
      h.sockets.push(s);
      return s;
    },
    createAudio: () => {
      const e = { calls: [], active: null };
      for (const m of ['start', 'pause', 'resume']) e[m] = async () => { e.calls.push(m); };
      e.setActive = (a) => { e.calls.push(`active:${a}`); e.active = a; };
      h.engines.push(e);
      return e;
    },
    onEvent: (ev, play) => h.events.push({ ev, play }),
    onPurge: () => h.purges++,
    now: () => h.clock,
    random: () => 1,
    setTimer: (fn, ms) => { const t = { fn, ms }; h.timers.push(t); return t; },
    clearTimer: (t) => { if (t) t.cleared = true; },
  });
  h.sock = () => h.sockets.at(-1);
  h.msg = (feed, extra = {}) => h.sock().onmessage(JSON.stringify({ v: 2, feed, notes: [], accents: [], sus: [], ...extra }));
  h.fire = () => { const t = h.timers.filter((x) => !x.cleared && !x.fired).at(-1); t.fired = true; t.fn(); };
  return h;
}

test('feed down on an open socket: unavailable, and fades are triggered', async () => {
  const h = harness();
  h.app.connect();
  h.sock().onopen();
  h.msg('live');
  await h.app.play();
  assert.equal(h.app.state().available, true);
  assert.equal(h.engines[0].active, true);

  h.msg('down');
  assert.equal(h.app.state().conn, 'open');
  assert.equal(h.app.state().available, false);
  assert.equal(h.engines[0].active, false);
  assert.equal(h.events.at(-1).play, false);

  h.msg('degraded');
  assert.equal(h.engines[0].active, true);
  assert.equal(h.events.at(-1).play, true);
});

test('silence on an open socket makes the feed stale', async () => {
  const h = harness();
  h.app.connect();
  h.sock().onopen();
  h.msg('live');
  await h.app.play();
  h.clock = STALE_MS;
  h.app.check();
  assert.equal(h.app.state().feed, 'live');
  h.clock = STALE_MS + 1;
  h.app.check();
  assert.equal(h.app.state().feed, 'stale');
  assert.equal(h.engines[0].active, false);
  h.msg('live');
  assert.equal(h.engines[0].active, true);
});

test('a reconnect while the user has paused keeps audio paused', async () => {
  const h = harness();
  h.app.connect();
  h.sock().onopen();
  h.msg('live');
  await h.app.play();
  await h.app.pause();
  const e = h.engines[0];
  const callsAtPause = e.calls.length;

  h.sock().onclose();
  assert.equal(h.app.state().conn, 'reconnecting');
  h.fire();
  h.sock().onopen();
  h.msg('live');

  assert.equal(h.app.state().audio, 'paused');
  assert.deepEqual(e.calls.slice(callsAtPause), [], 'engine untouched while paused');
  assert.equal(h.events.at(-1).play, false);

  await h.app.resume();
  assert.equal(h.app.state().audio, 'playing');
  assert.deepEqual(e.calls.slice(callsAtPause), ['resume', 'active:true']);
});

test('20 rounds of play/pause/resume and 20 connect() calls leave one engine and one socket', async () => {
  const h = harness();
  for (let i = 0; i < 20; i++) {
    h.app.connect();
    await h.app.play();
    await h.app.pause();
    h.app.toggle();
    await h.app.resume();
  }
  assert.equal(h.engines.length, 1);
  assert.equal(h.sockets.length, 1);
  assert.equal(h.app.sockets(), 1);
  h.sock().onopen();
  for (let i = 0; i < 20; i++) h.app.connect();
  assert.equal(h.sockets.length, 1);
  assert.equal(h.engines[0].calls.filter((c) => c === 'start').length, 1);
});

test('backoff: full jitter capped at 30 s, disconnected after 5 failures, retries continue', () => {
  const h = harness();
  h.app.connect();
  for (let i = 1; i <= MAX_FAILURES + 3; i++) {
    h.sock().onclose();
    const t = h.timers.at(-1);
    assert.ok(t.ms <= RECONNECT_MAX_MS);
    assert.equal(h.app.state().conn, i >= MAX_FAILURES ? 'disconnected' : 'reconnecting');
    h.fire();
  }
  assert.equal(h.timers.at(-1).ms, RECONNECT_MAX_MS);
  assert.equal(h.app.sockets(), 1);

  // the retry button resets the count without opening a second socket
  h.app.retry();
  assert.equal(h.sockets.length, MAX_FAILURES + 4);
  h.sock().onopen();
  assert.equal(h.app.state().conn, 'open');
  assert.equal(h.app.state().failures, 0);
});

test('a late callback from a replaced socket is ignored', () => {
  const h = harness();
  h.app.connect();
  const old = h.sock();
  old.onclose();
  h.fire();
  old.onopen();
  old.onmessage(JSON.stringify({ v: 2, feed: 'live' }));
  assert.equal(h.app.state().conn, 'reconnecting');
  assert.equal(h.events.length, 0);
});

test('events of an unknown version or bad JSON are ignored', () => {
  const h = harness();
  h.app.connect();
  h.sock().onopen();
  h.sock().onmessage('{nope');
  h.sock().onmessage(JSON.stringify({ v: 3, feed: 'live' }));
  assert.equal(h.events.length, 0);
});

test('recovery purges the pool', () => {
  const h = harness();
  h.app.connect();
  h.sock().onopen();
  const p = h.purges;
  h.msg('live');
  assert.equal(h.purges, p + 1);
  h.msg('live');
  assert.equal(h.purges, p + 1);
});

test('a fresh socket is pending, not down, until its first event', () => {
  const h = harness();
  h.app.connect();
  h.sock().onopen();
  assert.equal(h.app.state().feed, 'pending');
  assert.equal(h.app.state().available, false);
  h.msg('down');
  assert.equal(h.app.state().feed, 'down');
  h.sock().onclose();
  h.fire();
  h.sock().onopen();
  assert.equal(h.app.state().feed, 'pending');
});
