// Visual field. Domains are drawn with canvas fillText only; everything else uses textContent.
// createSparks is plain logic (no DOM) so the bounds run under node --test.

export const SPARK_MAX = 120;
export const SPARK_MS = 8000;
export const MAX_LEN = 64;
const FLASH_MS = 700;
const RISE_PX = 70;
const TOP_PX = 150;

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
    expire(now) {
      list = list.filter((s) => now - s.born < SPARK_MS);
    },
    clear() {
      list = [];
    },
    // The newest suspicious spark under (x, y), using the box recorded at its last draw.
    hit(x, y) {
      for (let i = list.length - 1; i >= 0; i--) {
        const s = list[i];
        if (s.kind === 'sus' && s.box && x >= s.box.x && x <= s.box.x + s.box.w && y >= s.box.y && y <= s.box.y + s.box.h) return s;
      }
      return null;
    },
  };
}

const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

// Canvas field (or, with prefers-reduced-motion, a static list that fades in and out).
export function createField({ canvas, list, why }) {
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

  function resize() {
    const dpr = window.devicePixelRatio || 1;
    w = canvas.clientWidth;
    h = canvas.clientHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener('resize', resize);
  resize();

  function draw() {
    frame = 0;
    const now = performance.now();
    sparks.expire(now);
    ctx.clearRect(0, 0, w, h);
    ctx.textBaseline = 'top';
    for (const s of sparks.all()) {
      const age = now - s.born;
      const life = age / SPARK_MS;
      const x = s.fx * w;
      const y = s.fy * h - RISE_PX * life;
      const alpha = Math.min(1, age / 150) * (1 - life) ** 1.4;
      const text = truncate(s.item.d);
      ctx.globalAlpha = alpha;
      if (s.kind === 'sus') {
        if (age < FLASH_MS) {
          const r = 30 + 110 * (age / FLASH_MS);
          const g = ctx.createRadialGradient(x + 40, y + 7, 0, x + 40, y + 7, r);
          g.addColorStop(0, `rgba(255, 77, 77, ${0.35 * (1 - age / FLASH_MS)})`);
          g.addColorStop(1, 'rgba(255, 77, 77, 0)');
          ctx.fillStyle = g;
          ctx.fillRect(x + 40 - r, y + 7 - r, r * 2, r * 2);
        }
        ctx.font = `600 14px ${font}`;
        ctx.shadowColor = red;
        ctx.shadowBlur = 6 + 16 * Math.max(0, 1 - age / FLASH_MS);
        ctx.fillStyle = red;
      } else {
        ctx.font = `${s.kind === 'accent' ? 'italic ' : ''}13px ${font}`;
        ctx.shadowBlur = 0;
        ctx.fillStyle = colors[s.item.ca] || colors.other;
      }
      ctx.fillText(text, x, y);
      s.box = { x, y, w: ctx.measureText(text).width, h: 16 };
    }
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
    if (sparks.size) frame = requestAnimationFrame(draw);
  }

  // Best of a few random spots: furthest from where recent sparks are now, clear of the mixer column.
  function place(textW, now) {
    const maxX = Math.max(0.06, (w * 0.72 - textW) / w);
    let best = null;
    let bestD = -1;
    for (let i = 0; i < 8; i++) {
      const top = Math.min(0.6, (TOP_PX + RISE_PX) / h); // risen sparks stay below the header and info line
      const c = { fx: 0.06 + Math.random() * (maxX - 0.06), fy: top + Math.random() * (0.8 - top) };
      let d = Infinity;
      for (const s of sparks.all().slice(-24)) {
        const sy = s.fy * h - RISE_PX * ((now - s.born) / SPARK_MS);
        const dx = (c.fx - s.fx) * w;
        const dy = (c.fy * h - sy) * 3; // rows collide more than columns
        d = Math.min(d, dx * dx + dy * dy);
      }
      if (d > bestD) [best, bestD] = [c, d];
    }
    return best;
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

  // The "why" panel for a suspicious spark: textContent only, the U-label isolated in <bdi>.
  function showWhy(s, x, y) {
    if (!s) {
      why.classList.add('hidden');
      return;
    }
    why.replaceChildren();
    const head = document.createElement('strong');
    head.textContent = 'looks suspicious';
    const name = document.createElement('bdi');
    name.textContent = truncate(s.item.u || s.item.d);
    const ul = document.createElement('ul');
    for (const r of s.item.why ?? []) {
      const li = document.createElement('li');
      li.textContent = r;
      ul.append(li);
    }
    const note = document.createElement('small');
    note.textContent = `${s.item.u ? `${truncate(s.item.d)} · ` : ''}Heuristic match on the name alone, not a confirmed phishing site.`;
    why.append(head, ' · ', name, ul, note);
    why.style.left = `${Math.min(x + 12, w - 380)}px`;
    why.style.top = `${Math.min(y + 18, h - 160)}px`;
    why.classList.remove('hidden');
  }

  if (!reduced) {
    canvas.addEventListener('mousemove', (e) => showWhy(sparks.hit(e.offsetX, e.offsetY), e.offsetX, e.offsetY));
    canvas.addEventListener('mouseleave', () => showWhy(null));
  }

  return {
    reduced,
    get size() {
      return reduced ? list.children.length : sparks.size;
    },
    // kind: note | accent | sus
    spark(item, kind) {
      if (reduced) return listRow(item, kind);
      const now = performance.now();
      ctx.font = `${kind === 'sus' ? '600 14px' : '13px'} ${font}`;
      sparks.add(item, kind, now, place(ctx.measureText(truncate(item.d)).width, now));
      if (!frame) frame = requestAnimationFrame(draw);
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
      if (!frame) frame = requestAnimationFrame(draw);
    },
  };
}
