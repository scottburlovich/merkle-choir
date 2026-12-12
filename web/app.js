// Lifecycle: three independent states, plain logic with injected I/O so it runs under node --test.
//   audio: idle | playing | paused          (only the user changes it)
//   conn:  connecting | open | reconnecting | disconnected   (the WebSocket)
//   feed:  pending | live | degraded | down | stale   (server's feed field; pending until the first
//          event on a socket; stale after 5 s of silence)
// Certificate-driven activity is available only when conn = open and feed is live or degraded.

export const STALE_MS = 5000;
export const RECONNECT_BASE_MS = 1000;
export const RECONNECT_MAX_MS = 30000;
export const MAX_FAILURES = 5; // after this many the badge says disconnected; retries continue in the background

export function createApp(deps) {
  const {
    openSocket, // () => socket with onopen/onmessage/onclose and close()
    createAudio, // () => engine {start, pause, resume, setActive}; called once, on the first click
    onEvent = () => {}, // (ev, play) every parsed event; play is true when it may drive sound
    onPurge = () => {}, // drop pooled candidates and expired sparks
    onChange = () => {}, // (state) for the UI
    now = () => performance.now(),
    random = Math.random,
    setTimer = setTimeout,
    clearTimer = clearTimeout,
  } = deps;

  const s = { audio: 'idle', conn: 'connecting', feed: 'pending', failures: 0 };
  let ws = null;
  let timer = null;
  let lastMsg = 0;
  let engine = null;
  let wasAvailable = false;
  let ops = Promise.resolve(); // engine pause/resume run one at a time

  const available = () => s.conn === 'open' && (s.feed === 'live' || s.feed === 'degraded');
  const run = (fn) => (ops = ops.then(fn, fn));

  function update() {
    const a = available();
    if (a !== wasAvailable) {
      wasAvailable = a;
      onPurge(); // on loss: clear the pool; on recovery: drop anything stale
      if (s.audio === 'playing') engine.setActive(a);
    }
    onChange({ ...s, available: a });
  }

  function connect() {
    if (ws) return; // at most one socket, open or connecting
    clearTimer(timer);
    timer = null;
    const sock = openSocket();
    ws = sock;
    sock.onopen = () => {
      if (ws !== sock) return;
      s.conn = 'open';
      s.feed = 'pending';
      s.failures = 0;
      lastMsg = now();
      onPurge();
      update();
    };
    sock.onmessage = (data) => {
      if (ws !== sock) return;
      let ev;
      try {
        ev = JSON.parse(data);
      } catch {
        return;
      }
      if (ev?.v !== 2) return;
      lastMsg = now();
      s.feed = ev.feed;
      update();
      onEvent(ev, s.audio === 'playing' && available());
    };
    sock.onclose = () => {
      if (ws !== sock) return;
      ws = null;
      s.failures++;
      s.conn = s.failures >= MAX_FAILURES ? 'disconnected' : 'reconnecting';
      const cap = Math.min(RECONNECT_MAX_MS, RECONNECT_BASE_MS * 2 ** (s.failures - 1));
      timer = setTimer(connect, random() * cap); // full jitter
      update();
    };
    if (s.conn !== 'open') update();
  }

  return {
    state: () => ({ ...s, available: available() }),
    sockets: () => (ws ? 1 : 0),
    connect,

    // The retry button: reconnect now instead of waiting out the backoff.
    retry() {
      s.failures = 0;
      if (ws) return;
      if (s.conn === 'disconnected') s.conn = 'reconnecting';
      connect();
    },

    // Called about once a second: a quiet open socket means the feed is stale.
    check() {
      if (s.conn === 'open' && s.feed !== 'stale' && now() - lastMsg > STALE_MS) {
        s.feed = 'stale';
        update();
      }
    },

    // The listen/pause button.
    toggle() {
      if (s.audio === 'idle') return this.play();
      return s.audio === 'playing' ? this.pause() : this.resume();
    },

    play() {
      if (s.audio !== 'idle') return ops;
      s.audio = 'playing';
      engine = createAudio();
      onChange({ ...s, available: available() });
      return run(async () => {
        await engine.start();
        engine.setActive(available());
      });
    },

    pause() {
      if (s.audio !== 'playing') return ops;
      s.audio = 'paused';
      onChange({ ...s, available: available() });
      return run(() => engine.pause());
    },

    resume() {
      if (s.audio !== 'paused') return ops;
      s.audio = 'playing';
      onChange({ ...s, available: available() });
      return run(async () => {
        await engine.resume();
        onPurge();
        engine.setActive(available());
      });
    },
  };
}
