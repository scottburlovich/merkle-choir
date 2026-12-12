// Visual field. Domains are drawn with canvas fillText only; everything else uses textContent.
// createSparks is plain logic (no DOM) so the bounds run under node --test.

export const SPARK_MAX = 120;
export const SPARK_MS = 8000;
export const MAX_LEN = 64;
const FLASH_MS = 700;
const RISE_PX = 70;
const TOP_PX = 150;
const ROW_PX = 16;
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
  const bg = css('--bg');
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
    ctx.strokeStyle = bg;
    ctx.lineWidth = 4;
    ctx.lineJoin = 'round';
    for (const s of sparks.all()) {
      const age = now - s.born;
      const life = age / SPARK_MS;
      const x = s.fx * w;
      const y = s.fy * h - RISE_PX * life;
      const alpha = Math.min(1, age / 150) * (1 - life) ** 2.2; // older names recede quickly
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
        ctx.strokeText(text, x, y); // background-coloured halo keeps neighbours legible
      }
      ctx.fillText(text, x, y);
      s.box = { x, y, w: ctx.measureText(text).width, h: 16 };
    }
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
    if (sparks.size) frame = requestAnimationFrame(draw);
  }

  // Where the sparks' text boxes are now. They all rise at the same speed, so boxes placed apart stay apart.
  function boxes(now) {
    return sparks.all().map((s) => ({
      s,
      sus: s.kind === 'sus',
      x: s.fx * w,
      y: s.fy * h - RISE_PX * ((now - s.born) / SPARK_MS),
      w: s.tw,
      fade: 1 - (now - s.born) / SPARK_MS,
    }));
  }

  // First of up to 30 random spots whose padded box overlaps no other; failing that, the least overlap,
  // weighted toward names that are nearly gone, and those ordinary names make way (red ones never do).
  // Kept below the header and clear of the mixer column.
  function place(textW, now) {
    const maxX = Math.max(0.06, (w * 0.72 - textW) / w);
    const top = Math.min(0.6, (TOP_PX + RISE_PX) / h);
    const others = boxes(now);
    let best = null;
    let bestO = Infinity;
    for (let i = 0; i < 30; i++) {
      const c = { fx: 0.06 + Math.random() * (maxX - 0.06), fy: top + Math.random() * (0.8 - top), tw: textW };
      const cx = c.fx * w;
      const cy = c.fy * h;
      const hits = others.filter((b) => overlap(cx, cy, textW, b));
      if (hits.length === 0) return c;
      const o = hits.reduce((sum, b) => sum + b.fade * (b.sus ? 50 : 1), 0);
      if (o < bestO) [best, bestO, c.hits] = [c, o, hits];
    }
    const evict = new Set(best.hits.filter((b) => !b.sus).map((b) => b.s));
    sparks.drop((s) => evict.has(s));
    delete best.hits;
    return best;
  }

  function overlap(cx, cy, cw, b) {
    return Math.min(cx + cw, b.x + b.w) + PAD_X > Math.max(cx, b.x) && Math.abs(cy - b.y) < ROW_PX + PAD_Y;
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
    // Debug: pairs of names whose drawn boxes intersect right now.
    overlaps() {
      const b = boxes(performance.now());
      let n = 0;
      for (let i = 0; i < b.length; i++)
        for (let j = i + 1; j < b.length; j++)
          if (b[i].x < b[j].x + b[j].w && b[j].x < b[i].x + b[i].w && Math.abs(b[i].y - b[j].y) < ROW_PX) n++;
      return n;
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
