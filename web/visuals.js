// Visual field. Domains are drawn with canvas fillText only; everything else uses textContent.
// createSparks is plain logic (no DOM) so the bounds run under node --test. The scene (scenes.js)
// draws the background and a mark beside each name; placement and overlap rules are shared.
import { SCENES, DEFAULT_SCENE } from './scenes.js';

export const SPARK_MAX = 120;
export const SPARK_MS = 8000;
export const MAX_LEN = 64;
const FLASH_MS = 700;
const POP_MS = 600; // a played name swells, glows and rings as its note sounds
const ROW_PX = 16;
const SAMPLES = 8; // points along each path checked for collisions
const TRIES = 40;
const PAD_X = 20;
const PAD_Y = 8;

export const truncate = (s) => (s.length > MAX_LEN ? `${s.slice(0, MAX_LEN - 1)}…` : s);

// Live sparks: at most SPARK_MAX (oldest evicted), each for SPARK_MS.
export function createSparks() {
  let list = [];
  return {
    get size() {
      return list.length;
    },
    all: () => list,
    add(item, kind, now, place) {
      const s = { item, kind, born: now, ...place };
      list.push(s);
      if (list.length > SPARK_MAX) list = list.slice(-SPARK_MAX);
      return s;
    },
    drop(fn) {
      list = list.filter((s) => !fn(s));
    },
    expire(now) {
      list = list.filter((s) => now - s.born < SPARK_MS);
    },
    clear() {
      list = [];
    },
    // The newest spark under (x, y), using the box recorded at its last draw.
    hit(x, y) {
      for (let i = list.length - 1; i >= 0; i--) {
        const s = list[i];
        if (s.box && x >= s.box.x && x <= s.box.x + s.box.w && y >= s.box.y && y <= s.box.y + s.box.h) return s;
      }
      return null;
    },
  };
}

const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

const CA_KEYS = ['letsencrypt', 'google', 'digicert', 'sectigo'];
const CA_NAMES = { letsencrypt: "Let's Encrypt", google: 'Google Trust Services', digicert: 'DigiCert', sectigo: 'Sectigo' };
const day = (ms) => new Date(ms).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';

// [label, value] rows for a hover card, from what the log entry gave (the demo's synthetic names have
// only an issuer bucket).
export function certFacts(item) {
  const i = item.i ?? {};
  const rows = [['issuer', i.iss || CA_NAMES[item.ca] || 'another authority']];
  if (i.nb) rows.push(['valid from', day(i.nb)], ['expires', day(i.na)]);
  if (i.fp) rows.push([i.pre ? 'sha-256 (precert)' : 'sha-256', i.fp.slice(0, 32).match(/../g).join(':') + '…']);
  if (i.log) rows.push(['log', i.log]);
  return rows;
}

// Canvas field (or, with prefers-reduced-motion, a static list that fades in and out).
export function createField({ canvas, list, why, avoid = () => [], tod = null, eggs = null }) {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const sparks = createSparks();
  const ctx = canvas.getContext('2d');
  const colors = {};
  for (const ca of ['letsencrypt', 'google', 'digicert', 'sectigo', 'other']) colors[ca] = css(`--ca-${ca}`);
  const red = css('--sus');
  const font = css('--mono');
  let w = 0;
  let h = 0;
  let frame = 0;
  let scene = SCENES[DEFAULT_SCENE];
  let state = null;
  const kick = () => {
    if (!frame) frame = requestAnimationFrame(draw);
  };

  function resize() {
    const dpr = window.devicePixelRatio || 1;
    w = canvas.clientWidth;
    h = canvas.clientHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!reduced && w && h) state = scene.build(w, h);
    kick();
  }
  window.addEventListener('resize', resize);

  function draw() {
    frame = 0;
    if (!state) return;
    const now = performance.now();
    sparks.expire(now);
    ctx.clearRect(0, 0, w, h);
    state.tod = tod ? tod() : undefined; // time of day, for the scenes that follow it
    ctx.save();
    scene.frame(ctx, state, w, h, now);
    ctx.restore();
    eggs?.draw(ctx, w, h, now, state.tod, sparks.all(), state); // over the background, under every name
    ctx.globalAlpha = 1;
    ctx.textBaseline = 'top';
    ctx.lineJoin = 'round';
    for (const s of sparks.all()) {
      if (s.gone) continue; // taken by an egg
      const age = now - s.born;
      const life = age / SPARK_MS;
      const q = { ...scene.path(s.p, life, now) };
      let sc = q.scale ?? 1;
      let alpha = Math.min(1, age / 150) * (1 - life) ** 2.2 * (q.a ?? 1); // older names recede quickly
      if (s.bend) {
        // Passing near the black hole egg: pushed aside a little (never a red name).
        q.x += s.bend.dx;
        q.y += s.bend.dy;
      }
      if (s.lift) {
        // Being beamed up: rise into the saucer, shrinking and fading.
        const k = s.lift.k * s.lift.k;
        q.x += (s.lift.x - (s.tw * sc * (1 - k)) / 2 - q.x) * k;
        q.y += (s.lift.y - q.y) * k;
        sc *= 1 - 0.6 * k;
        alpha *= 1 - s.lift.k;
      }
      const text = truncate(s.item.d);
      const color = s.kind === 'sus' ? red : colors[s.item.ca] || colors.other;
      ctx.save();
      ctx.translate(q.x, q.y);
      if (q.rot) ctx.rotate(q.rot);
      if (sc !== 1) ctx.scale(sc, sc);
      const tx = scene.markW;
      const pop = s.kind !== 'sus' && age < POP_MS ? (1 - age / POP_MS) ** 2 : 0;
      if (pop) {
        ctx.scale(1 + 0.3 * pop, 1 + 0.3 * pop);
        ctx.globalAlpha = 0.7 * pop;
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(6, 7, 6 + 26 * (1 - pop), 0, Math.PI * 2);
        ctx.stroke();
      }
      if (s.kind === 'sus' && age < FLASH_MS) {
        const r = 30 + 110 * (age / FLASH_MS);
        const g = ctx.createRadialGradient(tx + 40, 7, 0, tx + 40, 7, r);
        g.addColorStop(0, `rgba(255, 77, 77, ${0.35 * (1 - age / FLASH_MS)})`);
        g.addColorStop(1, 'rgba(255, 77, 77, 0)');
        ctx.fillStyle = g;
        ctx.fillRect(tx + 40 - r, 7 - r, r * 2, r * 2);
      }
      ctx.save();
      scene.mark(ctx, state, s, 6, 7, alpha, color, now);
      ctx.restore();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = scene.halo;
      ctx.lineWidth = 4;
      ctx.font = s.kind === 'sus' ? `600 14px ${font}` : `${s.kind === 'accent' ? 'italic ' : ''}13px ${font}`;
      ctx.strokeText(text, tx, 0); // outline in the scene's dark keeps neighbours legible
      if (pop) {
        ctx.globalAlpha = Math.max(alpha, pop);
        ctx.shadowColor = color;
        ctx.shadowBlur = 14 * pop;
      }
      if (s.kind === 'sus') {
        ctx.shadowColor = red;
        ctx.shadowBlur = 6 + 16 * Math.max(0, 1 - age / FLASH_MS);
      }
      ctx.fillStyle = color;
      ctx.fillText(text, tx, 0);
      ctx.restore();
      s.box = { x: q.x, y: q.y, w: s.tw * sc, h: ROW_PX * sc };
    }
    ctx.globalAlpha = 1;
    if (scene.animated || sparks.size || eggs?.active) kick();
  }

  // A name's box at a point in its life, following the scene's path.
  function boxAt(p, life, tw) {
    const q = scene.path(p, life, 0);
    const sc = q.scale ?? 1;
    return { x: q.x, y: q.y, w: tw * sc, h: ROW_PX * sc };
  }

  const near = (a, b, px, py) => a.x < b.x + b.w + px && b.x < a.x + a.w + px && a.y < b.y + b.h + py && b.y < a.y + a.h + py;

  // Paths differ per name, so a new name is checked against every live name at SAMPLES points over its
  // life. It must also stay on screen and clear of the page's own panels while it is still bright.
  // First clean candidate wins; failing that the least overlap, and the ordinary names in the way make
  // room (red ones never do).
  function place(tw, now) {
    const rects = avoid();
    const future = [];
    for (let k = 0; k <= SAMPLES; k++) {
      const t = now + (k * SPARK_MS) / SAMPLES;
      future.push(sparks.all().filter((o) => t - o.born < SPARK_MS).map((o) => ({ o, b: boxAt(o.p, (t - o.born) / SPARK_MS, o.tw) })));
    }
    const clear = (b) =>
      b.x > 8 && b.y > 8 && b.x + b.w < w - 8 && b.y + b.h < h - 8 && !rects.some((r) => near(b, r, 14, 10));
    let best = null;
    let bestO = Infinity;
    for (let i = 0; i < TRIES; i++) {
      const p = scene.spawn(Math.random, w, h);
      const hit = new Set();
      let ok = true;
      for (let k = 0; k <= SAMPLES && ok; k++) {
        const b = boxAt(p, k / SAMPLES, tw);
        if (k <= SAMPLES * 0.75 && !clear(b)) ok = false;
        else for (const f of future[k]) if (near(b, f.b, PAD_X, PAD_Y)) hit.add(f.o);
      }
      if (!ok) continue;
      if (hit.size === 0) return { p, tw };
      let o = 0;
      for (const x of hit) o += (x.kind === 'sus' ? 50 : 1) * (1 - (now - x.born) / SPARK_MS);
      if (o < bestO) [best, bestO] = [{ p, tw, hit }, o];
    }
    if (!best) return { p: scene.spawn(Math.random, w, h), tw }; // nowhere clear: rare on tiny screens
    sparks.drop((s) => best.hit.has(s) && s.kind !== 'sus');
    return { p: best.p, tw };
  }

  // Reduced motion: newest first in a list; rows fade via CSS, red gets a border instead of a glow.
  function listRow(item, kind) {
    const li = document.createElement('li');
    li.dataset.born = String(performance.now());
    const d = truncate(item.d);
    if (kind === 'sus') {
      li.className = 'sus';
      li.textContent = `looks suspicious  ${d}`;
    } else {
      li.className = `ca-${item.ca}`;
      li.textContent = `${item.ca.padEnd(11)} ${kind === 'accent' ? `[${item.accent}] ` : ''}${d}`;
    }
    list.prepend(li);
    while (list.children.length > 14) list.lastChild.remove();
  }

  // The hover card for a spark: its certificate's issuer, validity, fingerprint and log; for a suspicious
  // one, why first. textContent only, the U-label isolated in <bdi>.
  function showWhy(s, x, y) {
    if (!s) {
      why.classList.add('hidden');
      return;
    }
    why.replaceChildren();
    const sus = s.kind === 'sus';
    why.classList.toggle('plain', !sus);
    const head = document.createElement('strong');
    head.textContent = sus ? 'looks suspicious' : s.kind === 'accent' ? s.item.accent : 'issued';
    head.className = sus ? '' : `ca-${CA_KEYS.includes(s.item.ca) ? s.item.ca : 'other'}`;
    const name = document.createElement('bdi');
    name.textContent = truncate(s.item.u || s.item.d);
    const ul = document.createElement('ul');
    for (const r of s.item.why ?? []) {
      const li = document.createElement('li');
      li.textContent = r;
      ul.append(li);
    }
    const dl = document.createElement('dl');
    for (const [k, v] of certFacts(s.item)) {
      const dt = document.createElement('dt');
      const dd = document.createElement('dd');
      dt.textContent = k;
      dd.textContent = v;
      dl.append(dt, dd);
    }
    why.append(head, ' · ', name, ul, dl);
    if (sus) {
      const note = document.createElement('small');
      note.textContent = `${s.item.u ? `${truncate(s.item.d)} · ` : ''}Heuristic match on the name alone, not a confirmed phishing site.`;
      why.append(note);
    }
    why.style.left = `${Math.min(x + 12, w - 380)}px`;
    why.style.top = `${Math.min(y + 18, h - 160)}px`;
    why.classList.remove('hidden');
  }

  resize();

  if (!reduced) {
    canvas.addEventListener('mousemove', (e) => showWhy(sparks.hit(e.offsetX, e.offsetY), e.offsetX, e.offsetY));
    canvas.addEventListener('mouseleave', () => showWhy(null));
  }
  // A passing ship can be clicked to sound its horn.
  canvas.addEventListener('click', (e) => eggs?.click(e.offsetX, e.offsetY, performance.now()));
  canvas.addEventListener('mousemove', (e) => {
    canvas.style.cursor = eggs?.over(e.offsetX, e.offsetY) ? 'pointer' : '';
  });

  return {
    reduced,
    get size() {
      return reduced ? list.children.length : sparks.size;
    },
    // Debug: pairs of names whose drawn boxes intersect right now.
    overlaps() {
      const b = sparks.all().filter((s) => s.box).map((s) => s.box);
      let n = 0;
      for (let i = 0; i < b.length; i++) for (let j = i + 1; j < b.length; j++) if (near(b[i], b[j], 0, -2)) n++;
      return n;
    },
    // kind: note | accent | sus
    spark(item, kind) {
      if (reduced) return listRow(item, kind);
      const now = performance.now();
      ctx.font = `${kind === 'sus' ? '600 14px' : '13px'} ${font}`;
      const s = sparks.add(item, kind, now, place(scene.markW + ctx.measureText(truncate(item.d)).width, now));
      if (scene.onSpark && state) scene.onSpark(state, s, w, h, now);
      kick();
    },
    // all: on hide; otherwise drop only what expired.
    purge(all) {
      if (reduced) {
        const now = performance.now();
        for (const li of [...list.children]) if (all || now - Number(li.dataset.born) > SPARK_MS) li.remove();
        return;
      }
      if (all) {
        sparks.clear();
        showWhy(null);
      } else sparks.expire(performance.now());
      kick();
    },
    get scene() {
      return scene.label;
    },
    // Start an easter egg now (eggs.js); false if it can't run (reduced motion, one already running,
    // or too few names for a Merkle tree).
    egg(kind, rare = false) {
      if (reduced || !state || !eggs) return false;
      const ok = eggs.play(kind, performance.now(), w, h, { sparks: sparks.all(), rare, scene: scene.label });
      kick();
      return ok;
    },
    get eggActive() {
      return Boolean(eggs?.active);
    },
    // Switch the scene; live names stay where they are.
    setScene(name) {
      eggs?.clear(sparks.all());
      scene = SCENES[name] || SCENES[DEFAULT_SCENE];
      sparks.clear(); // paths belong to the scene that placed them
      if (!reduced && w && h) state = scene.build(w, h);
      kick();
      return scene.label;
    },
  };
}
