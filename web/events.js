// Bare event logger for Phase 2: connects to /ws and lists each tick's buckets.
// All server text is inserted with textContent, never as HTML.
const log = document.getElementById('log');
const badge = document.getElementById('badge');
const stats = document.getElementById('stats');
const MAX_ROWS = 200;
let sizes = [];

function row(cls, text) {
  const li = document.createElement('li');
  if (cls) li.className = cls;
  li.textContent = text;
  return li;
}

function connect(attempt = 0) {
  const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  ws.onopen = () => { attempt = 0; };
  ws.onmessage = (m) => {
    sizes.push(m.data.length);
    if (sizes.length > 120) sizes.shift();
    const ev = JSON.parse(m.data);
    const srcs = Object.entries(ev.sources).map(([k, v]) => `${k}:${v}`).join(' ');
    badge.textContent = `${ev.mode.toUpperCase()} · feed ${ev.feed} · ${Object.keys(ev.sources).length} source(s)`;
    const c = ev.counts;
    const avg = Math.round(sizes.reduce((a, b) => a + b, 0) / sizes.length);
    stats.textContent = `entries ${c.entries}/tick · issuances ${c.issuances}/tick (seen in ${Object.keys(ev.sources).length} selected logs) · `
      + `flagged today ${ev.today.flaggedIssuances} · msg ${m.data.length} B (avg ${avg} B) · ${srcs}`;
    const frag = document.createDocumentFragment();
    const t = new Date(ev.t).toISOString().slice(11, 23);
    for (const s of ev.sus) frag.append(row('sus', `${t} looks suspicious  ${s.d}${s.u ? ` (${s.u})` : ''} [${s.ca}] score ${s.score}, ${s.a} ms old: ${s.why.join('; ')}`));
    for (const a of ev.accents) frag.append(row('acc', `${t} accent ${a.kind}  ${a.d} [${a.ca}] ${a.a} ms`));
    for (const n of ev.notes) frag.append(row('', `${t} note  ${n.d}${n.u ? ` (${n.u})` : ''} [${n.ca}] +${n.more} ${n.a} ms`));
    if (ev.overflow.sus) frag.append(row('sus', `${t} +${ev.overflow.sus} more suspicious this tick`));
    log.prepend(frag);
    while (log.children.length > MAX_ROWS) log.lastChild.remove();
  };
  ws.onclose = () => {
    badge.textContent = 'reconnecting…';
    const delay = Math.random() * Math.min(30000, 1000 * 2 ** attempt);
    setTimeout(() => connect(attempt + 1), delay);
  };
}
connect();
