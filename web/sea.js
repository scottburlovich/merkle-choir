// The sea's regional character for the ocean scene: three kinds of coastal water, each with its own
// colour, seabed and fish. Tropical (the Caribbean, Red Sea, Pacific islands): clear turquoise water
// over sand and coral, reef fish, reef sharks and barracuda. Temperate (the UK, North Sea, New
// England, southern Australia): green-grey water, rocks and kelp, mackerel and herring, blue and
// basking sharks. Polar (Arctic and Antarctic coasts): cold blue-grey water, sea ice at the surface,
// polar cod and capelin, and the slow Greenland shark. Picked by latitude, or by hand.
//
// Fish swim in schools that are always passing; a predator now and then cruises through and the
// schools part around it. Every animal is painted once into an image (detailed, with countershading,
// fins and markings) with its tail beat drawn as frames, the tail turning toward and away from us.

const TAU = Math.PI * 2;

export const SEAS = {
  tropical: {
    label: 'tropical',
    stops: ['#3f9ad6', '#1c6db4', '#0b4a92', '#0a4184', '#2a72a8'],
    water: '#0d4f8e',
    night: '#03101e',
    ray: '200, 232, 255',
    floor: '#5f8f8a',
    schools: ['tang', 'snapper', 'sergeant', 'anthias', 'jack'],
    preds: { reefShark: 2, barracuda: 2, eagleRay: 1 },
    count: 5,
  },
  temperate: {
    label: 'temperate',
    stops: ['#6f9a86', '#4a7a6a', '#2f5c52', '#284f47', '#3f6a5c'],
    water: '#2c5a50',
    night: '#020b0b',
    ray: '170, 215, 190',
    floor: '#1a2a27',
    schools: ['mackerel', 'herring', 'pollack', 'sandeel', 'bass'],
    preds: { blueShark: 2, basking: 1, seal: 2 },
    count: 5,
  },
  polar: {
    label: 'polar',
    stops: ['#7aa2b6', '#46748c', '#24506a', '#1c445c', '#33627a'],
    water: '#224c64',
    night: '#020910',
    ray: '190, 225, 245',
    floor: '#0d1a22',
    schools: ['arcticCod', 'capelin', 'herring'],
    preds: { greenland: 1, seal: 2 },
    count: 4,
  },
};
export const SEA_NAMES = Object.keys(SEAS);

// Water temperature follows latitude; a time zone's principal city is close enough.
export function seaFor(lat) {
  const a = Math.abs(lat);
  return a < 27 ? 'tropical' : a < 60 ? 'temperate' : 'polar';
}

// ---------------------------------------------------------------- painting helpers

function rng(seed) {
  let s = seed % 2147483647 || 1;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}
function hex(c) {
  return [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
}
export function mixHex(a, b, k) {
  const [x, y] = [hex(a), hex(b)];
  return `#${x.map((v, i) => Math.round(v + (y[i] - v) * k).toString(16).padStart(2, '0')).join('')}`;
}
function rgbaOf(c, a) {
  return `rgba(${hex(c).join(', ')}, ${a})`;
}

// ---------------------------------------------------------------- fish

// Each species: display length in px, body depth as a fraction of length, tail shape, colours
// (back, belly, fins), a pattern painted over the body, fins (dorsal and anal as [from, to, height]
// in body units: the body runs from the snout at x = 50 to the tail's tip at x = -50), school size
// and cruising speed in px/s. Predators are drawn by `shark` or have their own build.
const FISH = {
  // Tropical reef fish.
  tang: { len: 17, depth: 0.56, tail: 'square', back: '#1c4fb6', belly: '#3d86de', fin: '#1a3f8c', tailC: '#f2c230', n: [10, 18], speed: 34, dorsal: [[30, -30, 14]], anal: [[8, -30, 12]], pattern: 'tang', eye: 3.4 },
  snapper: { len: 22, depth: 0.32, tail: 'fork', back: '#7b98ad', belly: '#e7edf0', fin: '#e5c23c', tailC: '#f0cb36', n: [12, 22], speed: 46, dorsal: [[20, -22, 9]], anal: [[-8, -26, 8]], pattern: 'yellowtail', eye: 3.2 },
  sergeant: { len: 13, depth: 0.5, tail: 'fork', back: '#d9cf6e', belly: '#e6ece6', fin: '#c9c47e', n: [14, 26], speed: 30, dorsal: [[24, -26, 10]], anal: [[4, -26, 9]], pattern: 'bars', eye: 3.4 },
  anthias: { len: 9, depth: 0.38, tail: 'lunate', back: '#f07a52', belly: '#f8b58c', fin: '#e9608a', n: [26, 44], speed: 26, dorsal: [[26, -24, 9]], anal: [[0, -24, 7]], pattern: 'anthias', eye: 3.6 },
  jack: { len: 26, depth: 0.36, tail: 'fork', back: '#5b7d8f', belly: '#e3eaee', fin: '#9cb3bf', n: [10, 18], speed: 60, dorsal: [[18, -28, 8]], anal: [[0, -28, 6]], pattern: 'scutes', eye: 3.6 },
  // Temperate.
  mackerel: { len: 22, depth: 0.22, tail: 'fork', back: '#2f6f63', belly: '#e4eae7', fin: '#5f7d76', n: [18, 34], speed: 58, dorsal: [[26, 14, 7], [2, -8, 5]], anal: [[-2, -10, 4]], pattern: 'mackerel', finlets: true, eye: 3 },
  herring: { len: 16, depth: 0.24, tail: 'fork', back: '#35617f', belly: '#dfe6ea', fin: '#8aa1ae', n: [26, 46], speed: 44, dorsal: [[8, -6, 7]], anal: [[-16, -28, 4]], pattern: 'sheen', eye: 3.6 },
  pollack: { len: 28, depth: 0.26, tail: 'square', back: '#5a5838', belly: '#cbc6aa', fin: '#6b6848', n: [8, 14], speed: 36, dorsal: [[26, 12, 8], [8, -8, 7], [-12, -26, 6]], anal: [[4, -10, 6], [-12, -26, 5]], pattern: 'pollack', jaw: true, eye: 3.4 },
  sandeel: { len: 11, depth: 0.1, tail: 'fork', back: '#7d9898', belly: '#eef4f2', fin: '#a7b9b8', n: [30, 50], speed: 40, dorsal: [[20, -30, 2]], anal: [[-6, -30, 2]], pattern: 'sheen', eye: 2.2 },
  bass: { len: 30, depth: 0.28, tail: 'square', back: '#56687a', belly: '#e1e6ea', fin: '#738394', n: [6, 10], speed: 38, dorsal: [[24, 6, 10], [2, -20, 8]], anal: [[-6, -22, 7]], pattern: 'sheen', eye: 3.2 },
  // Polar.
  arcticCod: { len: 14, depth: 0.22, tail: 'fork', back: '#5d5a4d', belly: '#d4d2c6', fin: '#6d6a5c', n: [24, 40], speed: 30, dorsal: [[24, 12, 6], [8, -6, 5], [-10, -26, 5]], anal: [[4, -10, 5], [-12, -26, 4]], pattern: 'speckle', eye: 4.2 },
  capelin: { len: 11, depth: 0.18, tail: 'fork', back: '#4c6a58', belly: '#e1ebe4', fin: '#7b9286', n: [30, 50], speed: 36, dorsal: [[6, -6, 6]], anal: [[-12, -26, 5]], pattern: 'sheen', eye: 3.2 },
  // Predators.
  barracuda: { barracuda: true, group: true, len: 98, depth: 0.13, tail: 'fork', back: '#56656d', belly: '#e3e8ea', fin: '#4a565c', speed: 46, dorsal: [[22, 12, 6], [-14, -22, 5]], anal: [[-14, -22, 4]], pattern: 'barracuda', jaw: true, eye: 2.6, solo: true },
  reefShark: { len: 160, shark: { back: '#6b6f68', belly: '#eceee8', depth: 0.2, dorsal: 15, pec: 20, gills: 5 }, speed: 42, solo: true },
  blueShark: { len: 196, shark: { back: '#2f4f86', belly: '#f0f2f2', depth: 0.15, dorsal: 12, pec: 30, gills: 5, slender: true }, speed: 44, solo: true },
  basking: { len: 400, shark: { back: '#5b5a53', belly: '#8d8b80', depth: 0.22, dorsal: 18, pec: 16, gills: 5, basking: true }, speed: 24, solo: true, shallow: true },
  greenland: { len: 290, shark: { back: '#4a4a46', belly: '#6d6c64', depth: 0.2, dorsal: 6, pec: 10, gills: 5, stubby: true }, speed: 16, solo: true, deep: true },
  seal: { len: 100, seal: true, speed: 70, solo: true },
  eagleRay: { len: 95, ray: true, group: true, speed: 34, solo: true },
};
export const SPECIES = FISH;

// The outline of a bony fish: a fusiform body from snout to the caudal peduncle.
function bodyPath(f) {
  const D = f.depth * 100;
  const p = new Path2D();
  p.moveTo(50, 1);
  p.bezierCurveTo(46, -D * 0.42, 18, -D * 0.56, -6, -D * 0.44);
  p.bezierCurveTo(-22, -D * 0.34, -30, -D * 0.14, -36, -D * 0.09);
  p.lineTo(-36, D * 0.09);
  p.bezierCurveTo(-30, D * 0.14, -22, D * 0.32, -6, D * 0.42);
  p.bezierCurveTo(18, D * 0.52, 46, D * 0.38, 50, 1);
  p.closePath();
  return p;
}
function tailPath(f) {
  const D = f.depth * 100;
  const T = Math.max(D * 0.5, 11);
  const p = new Path2D();
  const b = D * 0.08;
  p.moveTo(-34, -b);
  if (f.tail === 'fork') {
    p.quadraticCurveTo(-42, -T * 0.6, -51, -T);
    p.quadraticCurveTo(-46, -T * 0.4, -43, 0);
    p.quadraticCurveTo(-46, T * 0.4, -51, T);
    p.quadraticCurveTo(-42, T * 0.6, -34, b);
  } else if (f.tail === 'lunate') {
    p.quadraticCurveTo(-40, -T * 0.5, -52, -T * 1.1);
    p.quadraticCurveTo(-42, 0, -52, T * 1.1);
    p.quadraticCurveTo(-40, T * 0.5, -34, b);
  } else {
    p.quadraticCurveTo(-42, -T * 0.7, -49, -T * 0.85);
    p.quadraticCurveTo(-47, 0, -49, T * 0.85);
    p.quadraticCurveTo(-42, T * 0.7, -34, b);
  }
  p.closePath();
  return p;
}
function finPath(x0, x1, h, y, up) {
  const s = up ? -1 : 1;
  const p = new Path2D();
  p.moveTo(x0, y);
  p.quadraticCurveTo(x0 - 2, y + s * h * 1.05, x0 - (x0 - x1) * 0.35, y + s * h);
  p.quadraticCurveTo(x1 + (x0 - x1) * 0.2, y + s * h * 0.4, x1, y);
  p.closePath();
  return p;
}
// Where the body's upper and lower edges are at x (for setting fins on it).
function edgeAt(f, x, up) {
  const D = f.depth * 100;
  const u = (50 - x) / 86; // 0 at the snout, 1 at the peduncle
  const h = Math.sin(Math.PI * Math.min(1, Math.pow(u, 0.75))) * 0.5 + 0.09 * u;
  return (up ? -1 : 1) * D * Math.max(0.09, Math.min(0.5, h));
}

// A great barracuda: long and slender, a long pointed head with the lower jaw jutting past the
// upper and fangs showing, a small eye, two small dorsal fins set far apart, a dark forked tail with
// pale tips; dark grey-green back, bright silver flanks with faint dark bars above the lateral line
// and scattered inky blotches on the lower rear flank.
function paintBarracuda(g) {
  const smooth = (pts) => {
    const p = new Path2D();
    p.moveTo(...pts[0]);
    for (let i = 1; i < pts.length - 1; i++) p.quadraticCurveTo(...pts[i], (pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2);
    p.lineTo(...pts[pts.length - 1]);
    p.closePath();
    return p;
  };
  const fin = (pts, c) => {
    const p = smooth(pts);
    g.fillStyle = c;
    g.fill(p);
  };
  // Tail: deeply forked, dark, with pale tips.
  const tail = smooth([[-33, -2], [-40, -5], [-47, -10], [-53, -13], [-49, -6], [-44, 0], [-49, 6], [-53, 13], [-47, 10], [-40, 5], [-33, 2]]);
  const tg = g.createLinearGradient(-33, 0, -53, 0);
  tg.addColorStop(0, '#3a4448');
  tg.addColorStop(0.75, '#2c3438');
  tg.addColorStop(1, '#d9dfe1');
  g.fillStyle = tg;
  g.fill(tail);
  // Fins: first dorsal spiny and small, second dorsal over the anal fin, pelvic under the middle.
  fin([[18, -6.6], [14, -12], [11, -11.5], [8, -6.8]], '#3b474d');
  fin([[-14, -5], [-18, -10], [-22, -9], [-24, -4.4]], '#3b474d');
  fin([[-14, 5], [-18, 9], [-22, 8.5], [-24, 3.9]], '#6d7a80');
  fin([[6, 6.2], [2, 10], [-1, 9.5], [-2, 6]], '#8a979c');
  // Body.
  const body = smooth([
    [54.5, -0.6], [50, -2.6], [42, -5], [30, -6.8], [14, -7.4], [-4, -6.6], [-20, -4.6], [-34, -2.2],
    [-34, 2.2], [-20, 4.4], [-4, 6.2], [16, 6.8], [32, 5.6], [44, 3.4], [52, 2.2], [59, 1.6], [58.5, 0.7], [54, 0.4],
  ]);
  const bg = g.createLinearGradient(0, -7.5, 0, 7);
  bg.addColorStop(0, '#36454b');
  bg.addColorStop(0.3, '#6f7f86');
  bg.addColorStop(0.5, '#c7d1d5');
  bg.addColorStop(0.8, '#e6ecee');
  bg.addColorStop(1, '#f3f6f7');
  g.fillStyle = bg;
  g.fill(body);
  g.save();
  g.clip(body);
  // Faint oblique bars on the back.
  g.strokeStyle = 'rgba(30, 40, 45, 0.22)';
  g.lineWidth = 1.6;
  g.beginPath();
  for (let x = 30; x > -30; x -= 4.6) {
    g.moveTo(x, -8);
    g.lineTo(x - 2.4, -1.5);
  }
  g.stroke();
  // Inky blotches on the lower rear flank.
  const r = rng(17);
  g.fillStyle = 'rgba(15, 18, 20, 0.8)';
  for (let i = 0; i < 11; i++) {
    const x = -30 + r() * 34;
    const y = 0.8 + r() * 3.4;
    g.beginPath();
    g.ellipse(x, y, 0.8 + r() * 1.3, 0.6 + r() * 0.7, (r() - 0.5) * 0.8, 0, TAU);
    g.fill();
  }
  // Lateral line, straight along the side.
  g.strokeStyle = 'rgba(40, 50, 55, 0.35)';
  g.lineWidth = 0.4;
  g.beginPath();
  g.moveTo(36, -1.8);
  g.lineTo(-34, -0.2);
  g.stroke();
  // Sheen.
  const sh = g.createLinearGradient(0, -5, 0, 2);
  sh.addColorStop(0, 'rgba(255, 255, 255, 0)');
  sh.addColorStop(0.6, 'rgba(255, 255, 255, 0.28)');
  sh.addColorStop(1, 'rgba(255, 255, 255, 0)');
  g.fillStyle = sh;
  g.fillRect(-40, -6, 100, 9);
  // Gill cover.
  g.strokeStyle = 'rgba(30, 38, 42, 0.4)';
  g.lineWidth = 0.6;
  g.beginPath();
  g.moveTo(33, -5.2);
  g.quadraticCurveTo(29, 0, 33, 5.2);
  g.stroke();
  g.restore();
  // Pectoral fin, low behind the gill.
  g.fillStyle = 'rgba(120, 135, 140, 0.7)';
  g.beginPath();
  g.moveTo(30, 2.2);
  g.quadraticCurveTo(24, 3.6, 21, 5.4);
  g.quadraticCurveTo(25, 2.6, 30, 1);
  g.fill();
  // Mouth: a long gape, and fangs.
  g.strokeStyle = 'rgba(20, 24, 26, 0.7)';
  g.lineWidth = 0.5;
  g.beginPath();
  g.moveTo(58, 0.9);
  g.lineTo(41, 1.4);
  g.stroke();
  g.fillStyle = '#f4f4ee';
  g.beginPath();
  for (const tx of [55, 51.5, 48, 45]) {
    g.moveTo(tx, 0.9);
    g.lineTo(tx - 0.5, 2);
    g.lineTo(tx - 1, 0.95);
  }
  g.fill();
  // Eye: small, high and well back from the snout.
  g.fillStyle = '#c9c39a';
  g.beginPath();
  g.arc(44, -2.4, 1.5, 0, TAU);
  g.fill();
  g.fillStyle = '#07090b';
  g.beginPath();
  g.arc(44.2, -2.4, 1, 0, TAU);
  g.fill();
  g.fillStyle = 'rgba(255, 255, 255, 0.9)';
  g.beginPath();
  g.arc(44.5, -2.8, 0.3, 0, TAU);
  g.fill();
}

function paintBony(g, f) {
  const D = f.depth * 100;
  const body = bodyPath(f);
  const fins = (list, up) => {
    for (const [x0, x1, h] of list ?? []) {
      const y = edgeAt(f, (x0 + x1) / 2, up) * 0.92;
      const fp = finPath(x0, x1, h, y, up);
      g.fillStyle = rgbaOf(f.fin, 0.82);
      g.fill(fp);
      g.save();
      g.clip(fp);
      g.strokeStyle = 'rgba(0, 0, 0, 0.18)'; // fin rays
      g.lineWidth = 0.5;
      g.beginPath();
      for (let x = x0; x > x1; x -= 2.2) {
        g.moveTo(x, y);
        g.lineTo(x - 2, y + (up ? -1 : 1) * h * 1.1);
      }
      g.stroke();
      g.restore();
    }
  };
  fins(f.dorsal, true);
  fins(f.anal, false);
  // Tail.
  const tail = tailPath(f);
  const tc = f.tailC ?? f.fin;
  const tg = g.createLinearGradient(-34, 0, -52, 0);
  tg.addColorStop(0, rgbaOf(tc, 0.95));
  tg.addColorStop(1, rgbaOf(tc, 0.7));
  g.fillStyle = tg;
  g.fill(tail);
  g.save();
  g.clip(tail);
  g.strokeStyle = 'rgba(0, 0, 0, 0.16)';
  g.lineWidth = 0.5;
  g.beginPath();
  for (let a = -1; a <= 1; a += 0.18) {
    g.moveTo(-34, a * D * 0.06);
    g.lineTo(-54, a * Math.max(D * 0.6, 13));
  }
  g.stroke();
  g.restore();
  if (f.finlets) {
    g.fillStyle = rgbaOf(f.tailC ?? '#c9c46a', 0.9);
    for (let x = -14; x > -34; x -= 4) {
      for (const up of [true, false]) {
        const y = edgeAt(f, x, up);
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x - 2.4, y + (up ? -2.2 : 2.2));
        g.lineTo(x - 2.6, y);
        g.fill();
      }
    }
  }
  // The body: countershaded, dark back to silver belly.
  const bg = g.createLinearGradient(0, -D * 0.55, 0, D * 0.5);
  bg.addColorStop(0, mixHex(f.back, '#000000', 0.25));
  bg.addColorStop(0.35, f.back);
  bg.addColorStop(0.62, mixHex(f.back, f.belly, 0.7));
  bg.addColorStop(1, f.belly);
  g.fillStyle = bg;
  g.fill(body);
  g.save();
  g.clip(body);
  pattern(g, f, D);
  // Scales: a faint net.
  g.strokeStyle = 'rgba(255, 255, 255, 0.07)';
  g.lineWidth = 0.4;
  g.beginPath();
  for (let x = 30; x > -36; x -= 3.2) {
    for (let y = -D * 0.5; y < D * 0.5; y += 3.2) {
      g.moveTo(x + 1.6, y);
      g.arc(x, y, 1.6, 0, Math.PI);
    }
  }
  g.stroke();
  // Lateral line.
  g.strokeStyle = 'rgba(0, 0, 0, 0.2)';
  g.lineWidth = 0.7;
  g.beginPath();
  g.moveTo(32, -D * 0.2);
  g.quadraticCurveTo(0, -D * 0.28, -34, 0);
  g.stroke();
  // Sheen: light from above along the upper flank.
  const sh = g.createLinearGradient(0, -D * 0.4, 0, D * 0.1);
  sh.addColorStop(0, 'rgba(255, 255, 255, 0)');
  sh.addColorStop(0.55, 'rgba(255, 255, 255, 0.2)');
  sh.addColorStop(1, 'rgba(255, 255, 255, 0)');
  g.fillStyle = sh;
  g.fillRect(-40, -D * 0.5, 92, D);
  // Gill cover.
  g.strokeStyle = 'rgba(0, 0, 0, 0.28)';
  g.lineWidth = 0.9;
  g.beginPath();
  g.arc(48, 2, Math.max(16, D * 0.42), Math.PI * 0.72, Math.PI * 1.28);
  g.stroke();
  g.restore();
  // Pectoral fin, translucent, behind the gill.
  g.fillStyle = rgbaOf(f.fin, 0.55);
  const py = D * 0.08;
  g.beginPath();
  g.moveTo(30, py);
  g.quadraticCurveTo(22, py + 4, 14, py + 9);
  g.quadraticCurveTo(20, py + 2, 30, py - 2);
  g.fill();
  // Mouth and jaw.
  g.strokeStyle = 'rgba(0, 0, 0, 0.45)';
  g.lineWidth = 0.8;
  g.beginPath();
  g.moveTo(50, 1.5);
  g.lineTo(f.jaw ? 40 : 45, f.jaw ? 3 : 2.5);
  g.stroke();
  if (f.jaw) {
    g.fillStyle = f.belly;
    g.beginPath();
    g.moveTo(52, 2.6);
    g.lineTo(40, 3.5);
    g.lineTo(42, 5);
    g.fill();
  }
  // Eye: a dark pupil in a gold-silver iris with a catchlight.
  const ex = 41;
  const ey = -D * 0.12;
  const er = f.eye;
  g.fillStyle = '#d8cfa8';
  g.beginPath();
  g.arc(ex, ey, er, 0, TAU);
  g.fill();
  g.fillStyle = '#07090b';
  g.beginPath();
  g.arc(ex, ey, er * 0.66, 0, TAU);
  g.fill();
  g.fillStyle = 'rgba(255, 255, 255, 0.9)';
  g.beginPath();
  g.arc(ex + er * 0.25, ey - er * 0.3, er * 0.22, 0, TAU);
  g.fill();
}

function pattern(g, f, D) {
  const r = rng(f.len * 31 + D * 7);
  switch (f.pattern) {
    case 'tang': {
      // The black "palette" from the eye sweeping back to the tail, with a blue patch inside it.
      g.fillStyle = '#0a0f1a';
      g.beginPath();
      g.moveTo(42, -D * 0.2);
      g.bezierCurveTo(20, -D * 0.45, -10, -D * 0.2, -36, -D * 0.05);
      g.lineTo(-36, D * 0.08);
      g.bezierCurveTo(-14, -D * 0.05, 10, D * 0.12, 36, -D * 0.02);
      g.closePath();
      g.fill();
      g.fillStyle = '#2e6fd8';
      g.beginPath();
      g.ellipse(4, -D * 0.12, 10, D * 0.07, -0.1, 0, TAU);
      g.fill();
      break;
    }
    case 'yellowtail':
      g.fillStyle = '#f2c634';
      g.fillRect(-40, -D * 0.06, 92, D * 0.13);
      g.fillStyle = 'rgba(240, 205, 70, 0.55)';
      for (let i = 0; i < 20; i++) {
        g.beginPath();
        g.arc(-30 + r() * 60, -D * 0.4 + r() * D * 0.3, 1.2, 0, TAU);
        g.fill();
      }
      break;
    case 'bars':
      g.fillStyle = 'rgba(15, 18, 20, 0.85)';
      for (let i = 0; i < 5; i++) g.fillRect(28 - i * 13, -D, 4.5, D * 2);
      break;
    case 'anthias':
      g.strokeStyle = 'rgba(160, 60, 160, 0.6)';
      g.lineWidth = 1.3;
      g.beginPath();
      g.moveTo(44, D * 0.02);
      g.lineTo(26, D * 0.16);
      g.stroke();
      break;
    case 'scutes':
      g.fillStyle = 'rgba(30, 40, 46, 0.6)';
      g.fillRect(-36, -1, 22, 2.4);
      g.fillStyle = 'rgba(20, 24, 28, 0.7)';
      g.beginPath();
      g.arc(36, -D * 0.22, 2, 0, TAU); // the dark spot on the gill cover
      g.fill();
      break;
    case 'mackerel':
      // Wavy dark tiger bars across the back, above the lateral line.
      g.strokeStyle = 'rgba(8, 16, 14, 0.85)';
      g.lineWidth = 1.6;
      for (let x = 34; x > -34; x -= 5) {
        g.beginPath();
        g.moveTo(x, -D * 0.55);
        g.bezierCurveTo(x - 3, -D * 0.4, x + 3, -D * 0.25, x - 2, -D * 0.1);
        g.stroke();
      }
      g.fillStyle = 'rgba(190, 220, 210, 0.35)';
      g.fillRect(-40, -D * 0.05, 92, D * 0.12);
      break;
    case 'pollack':
      g.strokeStyle = 'rgba(30, 30, 18, 0.65)';
      g.lineWidth = 1.2;
      g.beginPath();
      g.moveTo(34, -D * 0.25);
      g.quadraticCurveTo(10, -D * 0.38, -6, -D * 0.05);
      g.lineTo(-34, 0);
      g.stroke();
      g.fillStyle = 'rgba(180, 150, 80, 0.25)';
      g.fillRect(-40, -D * 0.3, 92, D * 0.2);
      break;
    case 'speckle':
      g.fillStyle = 'rgba(30, 28, 22, 0.5)';
      for (let i = 0; i < 40; i++) {
        g.beginPath();
        g.arc(-34 + r() * 76, -D * 0.45 + r() * D * 0.5, 0.6 + r() * 0.8, 0, TAU);
        g.fill();
      }
      break;
    case 'barracuda':
      g.fillStyle = 'rgba(30, 38, 42, 0.45)';
      for (let x = 30; x > -30; x -= 7) g.fillRect(x, -D * 0.5, 3, D * 0.45);
      g.fillStyle = 'rgba(15, 18, 20, 0.7)';
      for (let i = 0; i < 9; i++) {
        g.beginPath();
        g.arc(-30 + r() * 50, D * 0.12 + r() * D * 0.2, 1, 0, TAU);
        g.fill();
      }
      break;
    default: {
      // 'sheen': a bright silver band down the flank.
      const s = g.createLinearGradient(0, -D * 0.2, 0, D * 0.15);
      s.addColorStop(0, 'rgba(210, 235, 245, 0)');
      s.addColorStop(0.5, 'rgba(210, 235, 245, 0.45)');
      s.addColorStop(1, 'rgba(210, 235, 245, 0)');
      g.fillStyle = s;
      g.fillRect(-40, -D * 0.2, 92, D * 0.35);
    }
  }
}

// A shark in profile: pointed snout, five gill slits, the tall first dorsal, long pectorals, the
// heterocercal tail with its long upper lobe; dark above, pale below, with a crisp line between.
function paintShark(g, s) {
  const D = s.depth * 100;
  const body = new Path2D();
  body.moveTo(52, 2);
  body.bezierCurveTo(50, -D * 0.3, 36, -D * 0.5, 10, -D * 0.5);
  body.bezierCurveTo(-12, -D * 0.46, -28, -D * 0.2, -38, -D * 0.1);
  body.lineTo(-38, D * 0.08);
  body.bezierCurveTo(-24, D * 0.2, -4, D * 0.44, 14, D * 0.46);
  body.bezierCurveTo(36, D * 0.46, 50, D * 0.28, 52, 2);
  body.closePath();
  const fill = (path, top) => {
    const gr = g.createLinearGradient(0, -D * 0.5, 0, D * 0.5);
    gr.addColorStop(0, mixHex(top, '#000000', 0.2));
    gr.addColorStop(1, top);
    g.fillStyle = gr;
    g.fill(path);
  };
  const fin = (pts) => {
    const p = new Path2D();
    p.moveTo(...pts[0]);
    for (let i = 1; i < pts.length; i += 2) p.quadraticCurveTo(...pts[i], ...pts[i + 1]);
    p.closePath();
    return p;
  };
  const tailTip = s.basking ? -54 : -58;
  // Tail: upper lobe long, lower lobe shorter.
  const tail = fin([[-36, -D * 0.1], [-44, -D * 0.3], [tailTip, -D * (s.stubby ? 0.65 : 1.05)], [-48, -D * 0.2], [-44, -D * 0.05], [-46, D * 0.2], [-50, D * (s.stubby ? 0.45 : 0.62)], [-42, D * 0.25], [-36, D * 0.08]]);
  fill(tail, s.back);
  // Far-side pectoral, behind the body.
  const pec = (dx) => fin([[26 + dx, D * 0.3], [22 + dx, D * 0.4 + s.pec * 0.4], [12 + dx - s.pec * 0.35, D * 0.4 + s.pec * 0.55], [16 + dx, D * 0.42], [18 + dx, D * 0.32]]);
  g.globalAlpha = 0.7;
  fill(pec(-4), mixHex(s.back, '#000000', 0.3));
  g.globalAlpha = 1;
  // Fins on the back and belly.
  fill(fin([[16, -D * 0.48], [10, -D * 0.5 - s.dorsal * 0.8], [2, -D * 0.5 - s.dorsal], [2, -D * 0.6], [-6, -D * 0.4]]), s.back);
  fill(fin([[-22, -D * 0.28], [-24, -D * 0.38], [-28, -D * 0.42], [-27, -D * 0.3], [-29, -D * 0.2]]), s.back);
  fill(fin([[-10, D * 0.36], [-16, D * 0.48], [-20, D * 0.52], [-18, D * 0.38], [-20, D * 0.32]]), s.back);
  fill(fin([[-26, D * 0.18], [-28, D * 0.28], [-31, D * 0.3], [-30, D * 0.2], [-32, D * 0.14]]), s.back);
  // Body with countershading.
  fill(body, s.back);
  g.save();
  g.clip(body);
  g.fillStyle = s.belly;
  g.beginPath();
  g.moveTo(54, 5);
  g.bezierCurveTo(36, D * 0.14, 20, D * 0.06, 0, D * 0.16);
  g.bezierCurveTo(-16, D * 0.22, -28, D * 0.06, -40, D * 0.04);
  g.lineTo(-40, D);
  g.lineTo(54, D);
  g.fill();
  const sh = g.createLinearGradient(0, -D * 0.5, 0, D * 0.1);
  sh.addColorStop(0, 'rgba(255, 255, 255, 0)');
  sh.addColorStop(0.6, 'rgba(255, 255, 255, 0.14)');
  sh.addColorStop(1, 'rgba(255, 255, 255, 0)');
  g.fillStyle = sh;
  g.fillRect(-40, -D * 0.5, 94, D * 0.6);
  // Skin: soft mottling, darker and lighter, heavier on the basking and Greenland sharks.
  const mr = rng(Math.round(D * 13 + s.dorsal * 7));
  const heavy = s.basking || s.stubby;
  for (let i = 0; i < (heavy ? 90 : 24); i++) {
    g.fillStyle = mr() < 0.5 ? `rgba(0, 0, 0, ${heavy ? 0.07 : 0.035})` : `rgba(255, 255, 255, ${heavy ? 0.05 : 0.025})`;
    g.beginPath();
    g.ellipse(-36 + mr() * 86, -D * 0.5 + mr() * D * 0.8, 1 + mr() * 4, 0.6 + mr() * 2, mr() * 3, 0, TAU);
    g.fill();
  }
  // Gill slits: grooves, a shadowed edge and a lit one; the basking shark's nearly ring its head.
  for (let i = 0; i < s.gills; i++) {
    const gx = 31 - i * (s.basking ? 3.4 : 2.2);
    const top = s.basking ? -D * 0.42 : -D * 0.12;
    const bottom = s.basking ? D * 0.36 : D * 0.14;
    const path = (dx) => {
      g.beginPath();
      g.moveTo(gx + 1.2 + dx, top);
      g.quadraticCurveTo(gx - 1.4 + dx, (top + bottom) / 2, gx + 0.6 + dx, bottom);
    };
    g.strokeStyle = `rgba(0, 0, 0, ${s.basking ? 0.15 : 0.24})`;
    g.lineWidth = s.basking ? 1.1 : 0.8;
    path(0);
    g.stroke();
    g.strokeStyle = `rgba(255, 255, 255, ${s.basking ? 0.06 : 0.1})`;
    g.lineWidth = 0.6;
    path(0.9);
    g.stroke();
  }
  g.restore();
  // Near pectoral, in front of the body.
  fill(pec(0), s.back);
  // Mouth: a curved line under the snout, or the basking shark's huge gape with its gill rakers.
  if (s.basking) {
    // The gape: wide open under the overhanging snout. Inside, deep shadow, with the pale gill
    // arches faintly showing as curves at the back of the throat and the bristly rakers on them.
    const gape = new Path2D();
    gape.moveTo(51, 1);
    gape.quadraticCurveTo(44, -0.5, 34, 1);
    gape.quadraticCurveTo(36, 10, 46, 11);
    gape.quadraticCurveTo(51.5, 7.5, 51, 1);
    const inside = g.createRadialGradient(40, 5, 0.5, 44, 5, 10);
    inside.addColorStop(0, '#0b0a09');
    inside.addColorStop(0.7, '#1a1714');
    inside.addColorStop(1, '#3a332c');
    g.fillStyle = inside;
    g.fill(gape);
    g.save();
    g.clip(gape);
    for (let i = 0; i < 4; i++) {
      g.strokeStyle = `rgba(200, 188, 165, ${0.16 - i * 0.03})`;
      g.lineWidth = 1.1;
      g.beginPath();
      g.ellipse(46 - i * 1.8, 5.5, 8 - i * 1.5, 5.5 - i * 0.8, 0.1, Math.PI * 0.6, Math.PI * 1.4);
      g.stroke();
    }
    g.strokeStyle = 'rgba(160, 150, 130, 0.12)';
    g.lineWidth = 0.3;
    g.beginPath();
    for (let i = 0; i < 26; i++) {
      const a = Math.PI * (0.6 + (i / 25) * 0.8);
      const ex = 46 + Math.cos(a) * 7;
      const ey = 5.5 + Math.sin(a) * 4.8;
      g.moveTo(ex, ey);
      g.lineTo(ex + 1.2, ey + 0.3);
    }
    g.stroke();
    g.restore();
    g.strokeStyle = mixHex(s.belly, '#ffffff', 0.15); // the lip of the dropped lower jaw
    g.lineWidth = 1.1;
    g.beginPath();
    g.moveTo(34, 1.5);
    g.quadraticCurveTo(36, 10.5, 46.5, 11.3);
    g.stroke();
  } else {
    g.strokeStyle = 'rgba(30, 30, 30, 0.55)';
    g.lineWidth = 0.8;
    g.beginPath();
    g.moveTo(48, 6);
    g.quadraticCurveTo(42, 8, 38, 6.5);
    g.stroke();
  }
  // Eye, and a catchlight.
  const er = s.basking ? 0.9 : s.stubby ? 1.2 : 1.6; // the plankton-eaters' eyes are small
  g.fillStyle = s.stubby ? '#6d7a72' : '#070809';
  g.beginPath();
  g.arc(43, -2.2, er, 0, TAU);
  g.fill();
  g.fillStyle = 'rgba(255, 255, 255, 0.7)';
  g.beginPath();
  g.arc(43.5, -2.8, er * 0.35, 0, TAU);
  g.fill();
}

// A grey seal: a sleek torpedo of a body, a dog-like head with whiskers, fore-flippers tucked, the
// hind flippers together as its tail; mottled dark grey above, paler below.
function paintSeal(g) {
  const body = new Path2D();
  body.moveTo(54, 1);
  body.bezierCurveTo(54, -3, 50, -8, 42, -8.5); // the rounded head and muzzle
  body.bezierCurveTo(36, -9, 33, -8, 30, -9); // the neck
  body.bezierCurveTo(20, -14, -6, -15, -22, -9);
  body.bezierCurveTo(-30, -6, -34, -3, -38, -2);
  body.lineTo(-38, 2);
  body.bezierCurveTo(-30, 6, -8, 15, 12, 13);
  body.bezierCurveTo(24, 12, 30, 8, 34, 6.5);
  body.bezierCurveTo(40, 6.5, 46, 6, 50, 4.5);
  body.bezierCurveTo(53, 3.6, 54, 2.5, 54, 1);
  body.closePath();
  // Hind flippers: a pair of feet, closed and pressed together as a seal holds them while it glides,
  // so they make a narrow point behind it rather than a fan: each a slim, folded paddle with its toes
  // bunched at the end, the claws just showing. The far one is darker and a fraction lower.
  const hind = (dy, shade) => {
    g.save();
    g.translate(-35, dy);
    const p = new Path2D();
    p.moveTo(0, -2.2);
    p.bezierCurveTo(-6, -2.6, -13, -2.6, -19, -1.9);
    p.quadraticCurveTo(-22.5, -1.6, -23.5, -0.6); // the folded toes
    p.quadraticCurveTo(-22, 0.2, -23.2, 0.9);
    p.quadraticCurveTo(-21, 1.8, -18, 1.6);
    p.bezierCurveTo(-12, 1.6, -6, 2, 0, 2.2);
    p.closePath();
    const fg = g.createLinearGradient(0, -2.5, 0, 2.5);
    fg.addColorStop(0, mixHex(shade, '#000000', 0.2));
    fg.addColorStop(1, mixHex(shade, '#ffffff', 0.15));
    g.fillStyle = fg;
    g.fill(p);
    g.strokeStyle = 'rgba(0, 0, 0, 0.22)'; // folds of the webbing between the toes
    g.lineWidth = 0.35;
    g.beginPath();
    for (const y of [-1, 0, 1]) {
      g.moveTo(-10, y * 0.8);
      g.lineTo(-21.5, y * 0.6);
    }
    g.stroke();
    g.fillStyle = 'rgba(30, 24, 18, 0.75)'; // claws
    for (const [cx, cy] of [[-23.3, -0.5], [-23, 0.8]]) {
      g.beginPath();
      g.arc(cx, cy, 0.35, 0, TAU);
      g.fill();
    }
    g.restore();
  };
  hind(1.4, '#555956'); // the far foot, behind
  hind(-0.4, '#6e726d');
  g.fillStyle = '#4a4d4b';
  g.beginPath();
  g.ellipse(-36.5, -1.8, 2.2, 1, 0, 0, TAU);
  g.fill();
  const gr = g.createLinearGradient(0, -14, 0, 14);
  gr.addColorStop(0, '#3e4241');
  gr.addColorStop(0.5, '#6d716c');
  gr.addColorStop(1, '#a9aba2');
  g.fillStyle = gr;
  g.fill(body);
  g.save();
  g.clip(body);
  const r = rng(77);
  g.fillStyle = 'rgba(20, 22, 22, 0.35)';
  for (let i = 0; i < 26; i++) {
    g.beginPath();
    g.ellipse(-30 + r() * 60, -12 + r() * 16, 1 + r() * 2.5, 0.7 + r() * 1.5, r() * 3, 0, TAU);
    g.fill();
  }
  g.restore();
  g.fillStyle = '#4b4e4c'; // fore-flipper
  g.beginPath();
  g.moveTo(22, 8);
  g.quadraticCurveTo(14, 16, 4, 17);
  g.quadraticCurveTo(12, 11, 16, 6);
  g.fill();
  g.fillStyle = '#0a0b0b';
  g.beginPath();
  g.ellipse(44, -3.6, 2.1, 1.8, 0, 0, TAU); // eye
  g.fill();
  g.beginPath();
  g.ellipse(52.6, -1.2, 0.9, 0.6, 0.4, 0, TAU); // nostril
  g.fill();
  g.strokeStyle = 'rgba(230, 230, 220, 0.6)'; // whiskers
  g.lineWidth = 0.3;
  g.beginPath();
  for (let i = 0; i < 4; i++) {
    g.moveTo(51.5, 1.4 + i * 0.5);
    g.lineTo(60, -0.5 + i * 1.8);
  }
  g.stroke();
}

// A spotted eagle ray, seen side on as it flies past (+x is forward). Modelled in 3D and
// projected: x along the body, z across it (the wings' span), y up. Each wing bends up and down
// more toward its tip, with the bend running outward along it; whichever face of a wing turns
// toward us shows: the dark, spotted top or the pale underside. beat: the wingbeat's phase.
function paintRay(g, beat) {
  const E = 0.1; // seen from the side, from only a touch above, like the rest of the sea's life
  const ce = Math.cos(E);
  const se = Math.sin(E);
  const S = 48; // half span
  const A = 34; // wingtip travel
  const lift = (s) => A * s ** 1.4 * Math.sin(beat - s * 1.1) + 2 * s;
  const P = (x, z) => [x, -lift(Math.min(1, Math.abs(z) / S)) * ce + z * se];
  const lead = (s) => 34 - 42 * s ** 1.3; // leading edge, x at a fraction s of the span
  const trail = (s) => -22 + 14 * s ** 1.6;
  const smooth = (pts) => {
    const p = new Path2D();
    const mid = (i) => [(pts[i][0] + pts[(i + 1) % pts.length][0]) / 2, (pts[i][1] + pts[(i + 1) % pts.length][1]) / 2];
    p.moveTo(...mid(pts.length - 1));
    for (let i = 0; i < pts.length; i++) p.quadraticCurveTo(...pts[i], ...mid(i));
    p.closePath();
    return p;
  };
  // Tail: a long thin whip, trailing behind with a slight wave.
  g.strokeStyle = '#262a31';
  g.lineCap = 'round';
  for (let i = 0; i < 12; i++) {
    const u0 = i / 12;
    const u1 = (i + 1) / 12;
    const at = (u) => P(-22 - u * 80, 0).map((v, k) => v + (k ? Math.sin(beat - u * 3) * 3 * u : 0));
    g.lineWidth = 1.6 * (1 - u0) + 0.3;
    g.beginPath();
    g.moveTo(...at(u0));
    g.lineTo(...at(u1));
    g.stroke();
  }
  const r = rng(91);
  const spots = Array.from({ length: 30 }, () => [0.12 + r() * 0.8, 0.15 + r() * 0.7, 0.5 + r() * 0.7, 0.45 + r() * 0.3]);
  const wing = (d) => {
    const pts = [];
    for (let i = 0; i <= 10; i++) {
      const sp = 0.08 + (i / 10) * 0.92;
      pts.push(P(lead(sp), d * sp * S));
    }
    for (let i = 10; i >= 0; i--) {
      const sp = 0.08 + (i / 10) * 0.92;
      pts.push(P(trail(sp), d * sp * S));
    }
    // Which face we see: from the wing's slope across its span at the middle.
    const dy = (lift(0.65) - lift(0.55)) / 0.1 / S;
    const top = Math.min(1, Math.max(0, 0.5 + ((-d * dy * ce + se) / se) * 0.6 - 0.1));
    const path = smooth(pts);
    const [, y0] = P(0, d * S * 0.5);
    const gr = g.createLinearGradient(0, y0 - 20, 0, y0 + 20);
    gr.addColorStop(0, mixHex('#d3d9dc', '#323844', top));
    gr.addColorStop(1, mixHex('#b9c1c6', '#22262e', top));
    g.fillStyle = gr;
    g.fill(path);
    g.strokeStyle = `rgba(15, 18, 22, ${0.25 + 0.2 * top})`;
    g.lineWidth = 0.5;
    g.stroke(path);
    if (top > 0.25) {
      for (const [sp, c, rad, a] of spots) {
        const x = lead(sp) + (trail(sp) - lead(sp)) * c;
        const [px, py] = P(x, d * sp * S);
        g.fillStyle = `rgba(228, 234, 238, ${a * (top - 0.25) / 0.75})`;
        g.beginPath();
        g.ellipse(px, py, rad, rad * 0.75, 0, 0, TAU);
        g.fill();
      }
    }
  };
  wing(-1); // the far wing, behind the body
  // Body: a thick, rounded trunk with the eagle ray's domed head and blunt, duck-billed snout.
  // From the side: a deep, domed head and trunk tapering to the tail, belly flatter than the back.
  const body = smooth([[54, 1], [50, -2.5], [44, -6], [36, -8.5], [22, -9.5], [6, -8.5], [-10, -6], [-22, -2.5], [-24, 0], [-22, 2], [-8, 4.5], [10, 5.5], [30, 5], [42, 4], [50, 3]]);
  const bg = g.createLinearGradient(0, -10, 0, 6);
  bg.addColorStop(0, '#2c323b');
  bg.addColorStop(0.6, '#3a414b');
  bg.addColorStop(0.75, '#c9d0d4'); // the pale belly
  bg.addColorStop(1, '#b3bbc0');
  g.fillStyle = bg;
  g.fill(body);
  g.fillStyle = 'rgba(228, 234, 238, 0.55)';
  for (const [px, py] of [[30, -6], [18, -7], [8, -5], [-4, -4.5], [24, -3.5], [12, -2.5]]) {
    g.beginPath();
    g.arc(px, py, 0.7, 0, TAU);
    g.fill();
  }
  wing(1); // the near wing, in front
  // Eye on the side of the head.
  const [ex, ey] = [42, -3];
  g.fillStyle = '#0a0b0d';
  g.beginPath();
  g.arc(ex, ey, 1.3, 0, TAU);
  g.fill();
}

// Paint a species once, at the resolution it is shown, into a canvas the swimmers reuse. The image
// spans body units x -60..62 (plus a tail for the ray), y as deep as it needs.
const SPRITES = new Map();
// Kept most-recently-used first, within a pixel budget (~64 MB): predators come in many sizes, and
// each size has its own frames.
let spritePx = 0;
const SPRITE_BUDGET = 16e6;
function cacheGet(key) {
  const c = SPRITES.get(key);
  if (c) {
    SPRITES.delete(key);
    SPRITES.set(key, c);
  }
  return c;
}
function cachePut(key, c) {
  SPRITES.set(key, c);
  spritePx += c.width * c.height;
  for (const [k, old] of SPRITES) {
    if (spritePx <= SPRITE_BUDGET || old === c) break;
    SPRITES.delete(k);
    spritePx -= old.width * old.height;
  }
}
// Tail-beat frames for school fish (their fastest beat lasts under half a second, their slowest
// about 1.25 s: 72 frames keep even that slow one at 60 fps). Predators beat far slower and are bent
// live instead (liveSwimmer).
const FRAMES = 72;
function baseOf(kind, px, frame) {
  const f = FISH[kind];
  const dpr = globalThis.devicePixelRatio || 1;
  const scale = (px / 100) * dpr * 1.15; // a little over size so slight enlargements stay crisp
  const key = `${kind}:${Math.round(scale * 20)}:base${f.ray ? frame : ''}`;
  let c = cacheGet(key);
  if (c) return c;
  const halfH = f.ray ? 60 : f.shark ? f.shark.depth * 100 + 30 : f.seal ? 22 : Math.max(f.depth * 100 * 0.62, 15) + Math.max(...(f.dorsal ?? [[0, 0, 0]]).map((d) => d[2]));
  const left = f.ray ? 104 : 60;
  c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil((left + 62) * scale));
  c.height = Math.max(1, Math.ceil(halfH * 2 * scale));
  const g = c.getContext('2d');
  g.setTransform(scale, 0, 0, scale, left * scale, halfH * scale);
  if (f.shark) paintShark(g, f.shark);
  else if (f.seal) paintSeal(g);
  else if (f.ray) paintRay(g, 0);
  else if (f.barracuda) paintBarracuda(g, f);
  else paintBony(g, f);
  c.meta = { left, halfH };
  cachePut(key, c);
  return c;
}
// A ray is repainted every frame at its exact point in the wingbeat (one animal, a few paths), so the
// flapping is as smooth as the display, not stepped through stored frames.
const LIVE = new Map();
function liveRay(px, beat) {
  const dpr = globalThis.devicePixelRatio || 1;
  const scale = (px / 100) * dpr * 1.15;
  const key = Math.round(scale * 20);
  let c = LIVE.get(key);
  if (!c) {
    LIVE.clear();
    c = document.createElement('canvas');
    c.width = Math.ceil((104 + 62) * scale);
    c.height = Math.ceil(120 * scale);
    c.meta = { left: 104, halfH: 60 };
    LIVE.set(key, c);
  }
  const g = c.getContext('2d');
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, c.width, c.height);
  g.setTransform(scale, 0, 0, scale, 104 * scale, 60 * scale);
  paintRay(g, beat);
  return c;
}

// A frame of the tail beat. Seen side-on a fish's tail sweeps toward and away from us, so it doesn't
// move up and down: the rear of the body and the tail fin foreshorten as they turn, a wave running
// back along the body to the tail. Built once per frame by laying the image's columns behind the
// hinge closer together by the cosine of how far each has turned.
function spriteOf(kind, px, frame) {
  const base = baseOf(kind, px, frame);
  if (FISH[kind].ray) return base;
  const key = `${kind}:${base.width}:${frame}`;
  let c = cacheGet(key);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = base.width;
  c.height = base.height;
  bend(c.getContext('2d'), base, FISH[kind], (frame / FRAMES) * TAU);
  c.meta = base.meta;
  cachePut(key, c);
  return c;
}
// A predator (a few on screen at most, its beat several seconds long) is bent afresh every frame at
// its exact phase, into a canvas reused per species and size, so its tail moves as smoothly as the display.
const LIVE_FISH = new Map();
function liveSwimmer(kind, px, beat) {
  const base = baseOf(kind, px, 0);
  const key = `${kind}:${base.width}`;
  let c = LIVE_FISH.get(key);
  if (!c) {
    c = document.createElement('canvas');
    c.width = base.width;
    c.height = base.height;
    c.meta = base.meta;
    LIVE_FISH.set(key, c);
    if (LIVE_FISH.size > 8) LIVE_FISH.delete(LIVE_FISH.keys().next().value);
  }
  const g = c.getContext('2d');
  g.clearRect(0, 0, c.width, c.height);
  bend(g, base, FISH[kind], beat);
  return c;
}
function bend(g, base, f, phase) {
  const { left } = base.meta;
  const unit = base.width / (left + 62);
  const hx = Math.round((left + (f.shark ? 4 : -2)) * unit); // where the body starts to bend
  g.drawImage(base, hx, 0, base.width - hx, base.height, hx, 0, base.width - hx, base.height);
  const swing = f.shark ? 1.05 : f.seal ? 0.35 : 1.25; // the tail's greatest turn, radians (a seal's feet sweep gently)
  let dx = hx;
  let last = hx;
  for (let sx = hx - 1; sx >= 0; sx--) {
    const u = (hx - sx) / hx;
    dx -= Math.cos(swing * u ** 1.2 * Math.sin(phase - 2.4 * u));
    const col = Math.floor(dx);
    if (col < last) {
      g.drawImage(base, sx, 0, 1, base.height, col, 0, last - col, base.height);
      last = col;
    }
  }
}

// Draw one animal at (x, y), heading `ang` (flipped upright when heading left), `px` long, at tail-beat
// phase `beat` (radians).
export function drawSwimmer(ctx, kind, x, y, ang, flip, px, beat, alpha, sea = null, tint = null) {
  const frame = Math.floor(((((beat % TAU) + TAU) % TAU) / TAU) * FRAMES) % FRAMES;
  const size = FISH[kind].solo ? px : FISH[kind].len * 1.15; // schooling fish share one size of image
  let c = FISH[kind].ray ? liveRay(size, beat) : FISH[kind].solo ? liveSwimmer(kind, size, beat) : spriteOf(kind, size, frame);
  const { left, halfH } = c.meta;
  if (sea) c = immerse(c, sea);
  else if (tint) c = tinted(c, tint.water, tint.haze);
  const k = px / 100;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  ctx.rotate(ang);
  if (flip) ctx.scale(1, -1);
  ctx.scale(k, k);
  if (sea) ctx.filter = `blur(${sea.blur.toFixed(2)}px)`; // softened by the water between us and it
  ctx.drawImage(c, -left, -halfH, left + 62, halfH * 2);
  ctx.restore();
}

// Put a large animal in the water rather than on it: the rippling light from the surface plays over
// its back, and the water between us and it tints it toward the sea's colour, more the deeper it is.
// sea: { water (hex), haze 0..1, light 0..1, t (seconds), blur (px) }.
let causticTile = null;
function caustics() {
  if (causticTile) return causticTile;
  // Bright, wavy lines where the light focuses, as on a pool floor: the edges between cells, with the
  // space warped so the cells aren't regular, lines thicker and brighter in some places than others,
  // and seeds of uneven spacing. Everything repeats every S px so the tile wraps.
  const S = 256;
  const raw = document.createElement('canvas');
  raw.width = raw.height = S;
  const g = raw.getContext('2d');
  const r = rng(61);
  const seeds = Array.from({ length: 22 }, () => [r() * S, r() * S]);
  const P = TAU / S;
  const ph = Array.from({ length: 6 }, () => r() * TAU);
  const img = g.createImageData(S, S);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const wx = x + 9 * Math.sin(y * P * 3 + ph[0]) + 5 * Math.sin((x + y) * P * 5 + ph[1]);
      const wy = y + 9 * Math.sin(x * P * 2 + ph[2]) + 5 * Math.sin((x - y) * P * 4 + ph[3]);
      let d1 = Infinity;
      let d2 = Infinity;
      for (const [sx, sy] of seeds) {
        let dx = Math.abs((((wx - sx) % S) + S) % S);
        let dy = Math.abs((((wy - sy) % S) + S) % S);
        if (dx > S / 2) dx = S - dx;
        if (dy > S / 2) dy = S - dy;
        const d = Math.hypot(dx, dy);
        if (d < d1) {
          d2 = d1;
          d1 = d;
        } else if (d < d2) d2 = d;
      }
      // Patches where the light is stronger, and the lines broader.
      const lum = 0.55 + 0.45 * Math.sin(x * P * 2 + ph[4]) * Math.sin(y * P * 3 + ph[5]);
      const v = Math.exp(-(d2 - d1) / (1.2 + 2.2 * lum)) * lum;
      const i = (y * S + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
      img.data[i + 3] = Math.round(255 * Math.min(1, v * 1.3));
    }
  }
  g.putImageData(img, 0, 0);
  causticTile = document.createElement('canvas');
  causticTile.width = causticTile.height = S;
  const cg = causticTile.getContext('2d');
  cg.filter = 'blur(1.4px)';
  cg.drawImage(raw, 0, 0);
  return causticTile;
}
// A sprite tinted toward the water's colour by `haze`, kept for reuse (schools draw many at once).
const TINTS = new WeakMap();
function tinted(c, water, haze) {
  let m = TINTS.get(c);
  if (!m) TINTS.set(c, (m = new Map()));
  const key = `${water}:${haze}`;
  let t = m.get(key);
  if (!t) {
    if (m.size > 24) m.delete(m.keys().next().value);
    t = document.createElement('canvas');
    t.width = c.width;
    t.height = c.height;
    const g = t.getContext('2d');
    g.drawImage(c, 0, 0);
    g.globalCompositeOperation = 'source-atop';
    g.globalAlpha = haze;
    g.fillStyle = water;
    g.fillRect(0, 0, t.width, t.height);
    t.meta = c.meta;
    m.set(key, t);
  }
  return t;
}
const WORK = new Map();
function immerse(c, sea) {
  let w = WORK.get(c);
  if (!w) {
    w = document.createElement('canvas');
    w.width = c.width;
    w.height = c.height;
    WORK.set(c, w);
    if (WORK.size > 64) WORK.delete(WORK.keys().next().value);
  }
  const g = w.getContext('2d');
  g.globalCompositeOperation = 'source-over';
  g.globalAlpha = 1;
  g.clearRect(0, 0, w.width, w.height);
  g.drawImage(c, 0, 0);
  g.globalCompositeOperation = 'source-atop';
  // Caustics: on the upper body only, drifting.
  if (sea.light > 0.02) {
    const pat = g.createPattern(caustics(), 'repeat');
    pat.setTransform(new DOMMatrix().translate(-sea.t * 14, sea.t * 5).scale(Math.max(0.6, w.width / 900)));
    g.save();
    g.beginPath();
    g.rect(0, 0, w.width, w.height * 0.55);
    g.clip();
    g.globalAlpha = 0.2 * sea.light;
    g.fillStyle = pat;
    g.fillRect(0, 0, w.width, w.height * 0.55);
    g.globalAlpha = 1;
    g.restore();
  }
  // The water's own colour over it.
  g.globalAlpha = sea.haze;
  g.fillStyle = sea.water;
  g.fillRect(0, 0, w.width, w.height);
  g.globalAlpha = 1;
  g.globalCompositeOperation = 'source-over';
  return w;
}

// ---------------------------------------------------------------- schools and predators

function gauss(r) {
  return (r() + r() + r() - 1.5) / 1.5;
}
function pickWeighted(r, weights) {
  const entries = Object.entries(weights);
  let t = r() * entries.reduce((s, [, v]) => s + v, 0);
  for (const [k, v] of entries) if ((t -= v) <= 0) return k;
  return entries[0][0];
}

// A school crossing the view: an unseen leader follows a gently undulating line across, and each fish
// swims for its own wandering place around it, at its own pace: they close up, spread and overtake,
// and each turns away on its own from a predator.
function newSchool(r, w, h, sea, top, t, along = 0) {
  const kind = SEAS[sea].schools[Math.floor(r() * SEAS[sea].schools.length)];
  const f = FISH[kind];
  // Every school different: sometimes a big shoal, sometimes a few fish or a loner; tight balls,
  // long loose streams, flat sheets.
  const form = r();
  const n = form < 0.15 ? 1 + Math.floor(r() * 4) : Math.round((f.n[0] + r() * (f.n[1] - f.n[0])) * (form > 0.75 ? 1.6 : 1.1));
  const loose = form < 0.15 ? 2 + r() * 2 : 0.6 + r() * 1.1;
  const flat = 0.22 + r() * 0.5;
  const spread = f.len * (2.4 + Math.sqrt(n) * 0.9) * loose;
  const lo = top + 30 + spread * 0.5;
  const hi = h * 0.86 - spread * 0.5;
  const y0 = lo + r() * Math.max(1, hi - lo);
  const speed = f.speed * (0.65 + r() * 0.7) * (form < 0.15 ? 0.7 : 1);
  const pad = spread * 2.2 + f.len * 2;
  // Each fish keeps a loose place in the school that drifts about, and steers toward it on its own.
  const members = Array.from({ length: n }, () => ({
    sx: gauss(r) * spread * (r() < 0.1 ? 2.2 : 1), // a few stragglers
    sy: gauss(r) * spread * flat,
    a1: 0.1 + r() * 0.5,
    a2: 0.1 + r() * 0.45,
    ph: r() * TAU,
    s: 0.72 + r() * 0.5,
    pace: 0.75 + r() * 0.5,
    beat: r() * TAU,
    x: null,
  }));
  const dur = (w + 2 * pad) / speed;
  return {
    kind,
    dir: r() < 0.5 ? 1 : -1,
    speed,
    pad,
    y0,
    lo,
    hi,
    amp: 4 + r() * 40,
    freq: 0.015 + r() * 0.08,
    p: r() * TAU,
    climb: (r() - 0.5) * 0.25 * (hi - lo),
    members,
    born: t - along * dur,
    dur,
  };
}
function schoolAt(s, tau, w) {
  const u = tau / s.dur;
  const x = s.dir > 0 ? -s.pad + s.speed * tau : w + s.pad - s.speed * tau;
  const y = Math.min(s.hi, Math.max(s.lo, s.y0 + s.climb * u + s.amp * Math.sin(tau * s.freq * TAU + s.p)));
  const vy = s.amp * s.freq * TAU * Math.cos(tau * s.freq * TAU + s.p) + s.climb / s.dur;
  return { x, y, vx: s.dir * s.speed, vy };
}

function newPredator(r, w, h, sea, top, t, kind = pickWeighted(r, SEAS[sea].preds)) {
  const f = FISH[kind];
  // Sizes on one scale, about 70 px per metre of a typical adult (great barracuda 1.4 m, reef shark
  // 2.3 m, blue shark 2.8 m, seal 1.4-1.8 m, Greenland shark 4 m, basking shark squeezed from 7 m to
  // fit, eagle ray 1 m across the body), each animal within 18% either way so the order holds.
  const px = Math.min(f.len, w * (f.len / 1400)) * (0.82 + r() * 0.36);
  // Always wholly under the water: the dorsal fin's tip stays below the troughs.
  const lo = f.deep ? h * 0.62 : top + 24 + px * 0.34;
  const hi = f.shallow ? lo + px * 0.3 : f.deep ? h * 0.84 : h * 0.8;
  const y0 = lo + r() * Math.max(1, hi - lo);
  const y1 = lo + r() * Math.max(1, hi - lo);
  const speed = f.speed * (0.8 + r() * 0.4) * Math.max(0.7, w / 1400);
  const pad = px * 1.2;
  return { kind, px, dir: r() < 0.5 ? 1 : -1, y0, y1, speed, pad, born: t, dur: (w + 2 * pad) / speed, ph: 0, wob: r() * TAU };
}
function predatorAt(p, tau, w) {
  const u = Math.min(1, tau / p.dur);
  const e = u * u * (3 - 2 * u);
  const x = p.dir > 0 ? -p.pad + p.speed * tau : w + p.pad - p.speed * tau;
  const y = p.y0 + (p.y1 - p.y0) * e + Math.sin(tau * 0.25 + p.wob) * 6;
  const vy = ((p.y1 - p.y0) * 6 * u * (1 - u)) / p.dur + Math.cos(tau * 0.25 + p.wob) * 1.5;
  return { x, y, vx: p.dir * p.speed, vy };
}

export function createLife(seed = 5) {
  return { r: rng(seed), schools: [], preds: [], sea: null, next: [], nextPred: 0, last: null };
}

// Advance and draw the sea's life. t: seconds; top: the waterline's mean y; day: 0..1 daylight.
export function drawLife(ctx, life, w, h, t, sea, top, day) {
  const r = life.r;
  const def = SEAS[sea];
  const dt = life.last == null ? 0 : Math.min(0.1, Math.max(0, t - life.last));
  life.last = t;
  if (life.sea !== sea || life.w !== w || life.h !== h) {
    // A new sea (or size): start with schools already part-way across, so the water is never empty.
    life.sea = sea;
    life.w = w;
    life.h = h;
    life.schools = Array.from({ length: def.count }, (_, i) => newSchool(r, w, h, sea, top, t, (i + 0.3 + r() * 0.4) / def.count));
    life.preds = [];
    life.next = [];
    life.nextPred = t + 6 + r() * 14;
  }
  // Retire schools that have crossed; send in new ones after a short gap.
  life.schools = life.schools.filter((s) => {
    const done = t - s.born > s.dur + s.pad / s.speed;
    if (done) life.next.push(t + r() * 8);
    return !done;
  });
  life.next = life.next.filter((at) => {
    if (t < at) return true;
    life.schools.push(newSchool(r, w, h, sea, top, t));
    return false;
  });
  life.preds = life.preds.filter((p) => t - p.born < p.dur);
  // Visitors arrive on their own schedule, so now and then two or three different ones overlap;
  // rays and barracuda sometimes come as a small group, loosely spread and a little apart in time.
  if (t > life.nextPred && life.preds.length < 3) {
    const first = newPredator(r, w, h, sea, top, t);
    const n = Math.min(3 - life.preds.length, FISH[first.kind].group && r() < 0.4 ? 2 + Math.floor(r() * 2) : 1);
    life.preds.push(first);
    for (let i = 1; i < n; i++) life.preds.push(newPredator(r, w, h, sea, top, t + i * (0.6 + r() * 2.5), first.kind));
    life.preds.sort((a, b) => a.px - b.px); // smaller (farther-looking) ones behind
    life.nextPred = t + 25 + r() * 60;
  }
  const preds = life.preds.map((p) => ({ p, at: predatorAt(p, t - p.born, w) }));
  const light = 0.3 + 0.7 * day;
  const fade = (y) => light * (1 - 0.5 * Math.min(1, Math.max(0, (y - top) / (h - top))));
  // Schools, the smaller fish first, tinted by the water between us and them (in steps, so the
  // tinted images can be reused).
  const dayQ = Math.round(day * 8) / 8;
  const waterQ = mixHex(def.water, def.night, 1 - dayQ);
  for (const s of life.schools) {
    const f = FISH[s.kind];
    const tau = t - s.born;
    const lead = schoolAt(s, tau, w);
    for (const m of s.members) {
      const tx = lead.x + m.sx + Math.sin(tau * m.a1 + m.ph) * f.len * 1.6;
      const ty = lead.y + m.sy + Math.cos(tau * m.a2 + m.ph * 1.7) * f.len * 0.9;
      if (m.x == null) {
        m.x = tx;
        m.y = ty;
        m.vx = lead.vx;
        m.vy = 0;
      }
      // Anything hunting nearby: a fish reacts to the predator's body, not its centre (the nearest point
      // on a line along it), within a short distance, and darts away to the side, so the school parts
      // around a predator and closes up behind it rather than the whole school swinging round it.
      let fear = 0;
      let ax = 0;
      let ay = 0;
      for (const { p, at } of preds) {
        const sp = Math.hypot(at.vx, at.vy) || 1;
        const ux = at.vx / sp;
        const uy = at.vy / sp;
        const half = p.px * 0.5;
        const along = Math.min(half * 0.7, Math.max(-half, (m.x - at.x) * ux + (m.y - at.y) * uy));
        const ex = m.x - (at.x + ux * along);
        const ey = m.y - (at.y + uy * along);
        const d = Math.hypot(ex, ey) || 1;
        const R = p.px * 0.12 + 45;
        if (d < R) {
          const k = (R - d) / R;
          fear = Math.max(fear, k);
          ax += (ex / d) * s.speed * 2.2 * k;
          ay += (ey / d) * s.speed * 2.2 * k;
        }
      }
      // Where it wants to go: with the school and toward its place in it (that pull let go while it
      // flees, so it doesn't fight its way back past the predator), plus the dart away.
      const hold = 0.6 * (1 - fear);
      let dvx = lead.vx * m.pace + (tx - m.x) * hold + ax;
      let dvy = lead.vy + (ty - m.y) * hold + ay;
      const vmax = s.speed * (1.4 + 0.8 * fear);
      const v = Math.hypot(dvx, dvy);
      if (v > vmax) {
        dvx *= vmax / v;
        dvy *= vmax / v;
      }
      const turn = Math.min(1, dt * (1.6 + 4 * fear));
      m.vx += (dvx - m.vx) * turn;
      m.vy += (dvy - m.vy) * turn;
      m.x += m.vx * dt;
      m.y = Math.max(top + 14, m.y + m.vy * dt);
      const sp = Math.hypot(m.vx, m.vy);
      m.beat += dt * (5 + (9 * sp) / s.speed); // beats faster the faster it swims
      if (m.x < -60 || m.x > w + 60) continue;
      const k = Math.min(1, Math.max(0, (m.y - top) / (h - top)));
      const haze = Math.round((0.14 + 0.42 * k + 0.32 * (1 - dayQ)) * 20) / 20;
      drawSwimmer(ctx, s.kind, m.x, m.y, Math.atan2(m.vy, m.vx), m.vx < 0, f.len * m.s, m.beat, 0.92, null, { water: waterQ, haze });
    }
  }
  // Predators over the schools.
  for (const { p, at } of preds) {
    const f = FISH[p.kind];
    const tau = t - p.born;
    p.ph += dt * (f.seal ? 3.2 : (2.4 * f.speed) / 40);
    const ang = Math.atan2(at.vy, at.vx);
    const deep = Math.min(1, Math.max(0, (at.y - top) / (h - top)));
    const water = mixHex(def.water, def.night, 1 - day);
    drawSwimmer(ctx, p.kind, at.x, at.y, ang, p.dir < 0, p.px, f.ray ? tau * 2.9 : p.ph, 0.95, { water, haze: 0.22 + 0.4 * deep + 0.25 * (1 - day), light: day * (1 - deep), t, blur: 0.5 + deep * 0.8 });
  }
}

// ---------------------------------------------------------------- the water and the seabed

// Paint the water and seabed for a sea into the scene's background layer.
export function paintSea(g, w, h, sea) {
  // Reef, rocks and weed are painted on a layer of their own, then put into the water: tinted
  // toward the sea's colour (more toward the back), darkened at their bases, softened a little. The
  // layer and the floor beneath also make the mask the moving light from the surface falls on.
  const layerOf = () => {
    const c = document.createElement('canvas');
    c.width = g.canvas.width;
    c.height = g.canvas.height;
    const lg = c.getContext('2d');
    lg.setTransform(g.getTransform());
    return [c, lg];
  };
  const [fc, fg] = layerOf();
  const [mc, mg] = layerOf();
  const def = SEAS[sea];
  const r = rng(29 + sea.length);
  const water = g.createLinearGradient(0, 0, 0, h);
  def.stops.forEach((c, i) => water.addColorStop([0, 0.12, 0.4, 0.75, 1][i], c));
  g.fillStyle = water;
  g.fillRect(0, 0, w, h);
  // Light through the surface.
  const sun = g.createRadialGradient(w * 0.5, -h * 0.1, 0, w * 0.5, -h * 0.1, h * 0.6);
  sun.addColorStop(0, `rgba(${def.ray}, 0.22)`);
  sun.addColorStop(1, `rgba(${def.ray}, 0)`);
  g.fillStyle = sun;
  g.fillRect(0, 0, w, h);
  const ground = (base, amp) => {
    const pts = [];
    for (let x = 0; x <= w + 40; x += 40) pts.push([x, base + Math.sin(x * 0.004) * amp * 0.5 + (r() - 0.5) * amp * 0.3]);
    return pts;
  };
  const fillGround = (pts, top, bottom, floor = false) => {
    const gr = g.createLinearGradient(0, Math.min(...pts.map((p) => p[1])), 0, h);
    gr.addColorStop(0, top);
    gr.addColorStop(1, bottom);
    g.fillStyle = gr;
    g.beginPath();
    g.moveTo(0, h);
    for (let i = 0; i < pts.length - 1; i++) g.quadraticCurveTo(...pts[i], (pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2);
    g.lineTo(w, h);
    g.fill();
    if (floor) {
      mg.fillStyle = '#fff';
      mg.beginPath();
      mg.moveTo(0, h);
      for (const [x, y] of pts) mg.lineTo(x, y);
      mg.lineTo(w, h);
      mg.fill();
    }
  };
  const haze = (c, k) => mixHex(c, def.stops[3], k); // colours fade toward the water with distance
  // The floor: a band of lighter, hazy water where it meets the distance, then the bed itself, lit
  // from above and fading into the water at the back, with broad soft light and shade and fine grain.
  // cols: four colours back to front; glow, dark: "r, g, b".
  const bed = (base, amp, cols, glow, dark) => {
    const pts = ground(base, amp);
    const top = Math.min(...pts.map((p) => p[1]));
    const gl = g.createLinearGradient(0, top - h * 0.16, 0, top + 4);
    gl.addColorStop(0, `rgba(${glow}, 0)`);
    gl.addColorStop(1, `rgba(${glow}, 0.45)`);
    g.fillStyle = gl;
    g.fillRect(0, top - h * 0.16, w, h * 0.16 + 4);
    const sg = g.createLinearGradient(0, top, 0, h);
    cols.forEach((c, i) => sg.addColorStop([0, 0.3, 0.7, 1][i], c));
    g.fillStyle = sg;
    g.beginPath();
    g.moveTo(0, h);
    for (let i = 0; i < pts.length - 1; i++) g.quadraticCurveTo(...pts[i], (pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2);
    g.lineTo(w, h);
    g.fill();
    mg.fillStyle = '#fff';
    mg.beginPath();
    mg.moveTo(0, h);
    for (const [x, y] of pts) mg.lineTo(x, y);
    mg.lineTo(w, h);
    mg.fill();
    for (let i = 0; i < 40; i++) {
      const x = r() * w;
      const y = top + 6 + r() * (h - top);
      const k = (y - top) / (h - top);
      const rx = 40 + r() * 160 * (0.4 + k);
      const sh = g.createRadialGradient(x, y, 0, x, y, rx);
      sh.addColorStop(0, r() < 0.5 ? 'rgba(255, 255, 255, 0.1)' : `rgba(${dark}, 0.1)`);
      sh.addColorStop(1, 'rgba(255, 255, 255, 0)');
      g.fillStyle = sh;
      g.beginPath();
      g.ellipse(x, y, rx, rx * 0.12, 0, 0, TAU);
      g.fill();
    }
    for (let i = 0; i < w * 0.6; i++) {
      g.fillStyle = r() < 0.5 ? 'rgba(255, 255, 255, 0.12)' : `rgba(${dark}, 0.14)`;
      g.fillRect(r() * w, top + r() * (h - top), 1, 1);
    }
    return pts;
  };
  const shade = (x, y, rx, c) => {
    const sh = g.createRadialGradient(x, y, 0, x, y, rx);
    sh.addColorStop(0, `rgba(${c}, 0.3)`);
    sh.addColorStop(1, `rgba(${c}, 0)`);
    g.fillStyle = sh;
    g.beginPath();
    g.ellipse(x, y, rx, rx * 0.22, 0, 0, TAU);
    g.fill();
  };
  if (sea === 'tropical') {
    // A distant reef wall, then sand with coral heads, branching coral, sea fans and sponges.
    fillGround(ground(h * 0.82, h * 0.03), haze('#245a86', 0.7), haze('#2b6a95', 0.6));
    const sand = bed(h * 0.86, h * 0.02, ['#5d9cc4', '#97c3d4', '#c4dde0', '#d7e7e4'], '90, 170, 210', '40, 90, 120');
    const groundY = (x) => sand[Math.min(sand.length - 1, Math.max(0, Math.round(x / 40)))][1];
    // Two rows of reef: the far row smaller and hazier, the near row larger, clearer and lower.
    for (const [row, scale, mist, drop] of [[0, 0.6, 0.62, 2], [1, 1, 0.35, 18]]) {
      for (let x = 6 + row * 20; x < w; x += (row ? 40 : 30) + r() * (row ? 90 : 70)) {
        const kind = r();
        const y = groundY(x) + drop + r() * (row ? 16 : 6);
        const m = mist + r() * 0.12;
        const sz = scale * (0.8 + r() * 0.4);
        shade(x, y + 1, 26 * sz, '20, 50, 80');
        if (kind < 0.28) brainCoral(fg, x, y, (22 + r() * 30) * sz, haze(['#b98a52', '#8f9a5a', '#c7a06a'][Math.floor(r() * 3)], m), r);
        else if (kind < 0.55) branching(fg, x, y, (50 + r() * 60) * sz, haze(['#d0a066', '#c98a5e', '#a77fb3'][Math.floor(r() * 3)], m), r, 4);
        else if (kind < 0.75) seaFan(fg, x, y, (50 + r() * 60) * sz, haze(['#8a4fa0', '#b8506a', '#c87a3a'][Math.floor(r() * 3)], m + 0.05), r);
        else tubeSponge(fg, x, y, (34 + r() * 40) * sz, haze(['#d06a3c', '#8c5aa8', '#c9a23a'][Math.floor(r() * 3)], m + 0.05), r);
      }
    }
  } else if (sea === 'temperate') {
    // North Atlantic, as off Britain: green, cloudier water, a gravelly sand floor with rocks and
    // boulders covered in weed, fading into green haze at the back.
    fillGround(ground(h * 0.82, h * 0.04), haze('#2e5a50', 0.7), haze('#3a6658', 0.6));
    const sand = bed(h * 0.87, h * 0.02, ['#4f7a68', '#748f7a', '#94a28c', '#a3ac94'], '90, 140, 115', '35, 50, 40');
    const at = (x) => sand[Math.min(sand.length - 1, Math.max(0, Math.round(x / 40)))][1];
    for (const [row, scale, mist, drop] of [[0, 0.55, 0.62, 2], [1, 1, 0.32, 16]]) {
      for (let x = r() * 40; x < w; x += (row ? 70 : 50) + r() * (row ? 140 : 110)) {
        const y = at(x) + drop + r() * (row ? 18 : 6);
        const sz = (18 + r() * 42) * scale;
        shade(x, y + 1, sz * 1.1, '20, 40, 30');
        boulder(fg, x, y, sz, haze(['#6c7066', '#5e655c', '#77725f'][Math.floor(r() * 3)], mist), r);
        for (let k = 0; k < 3; k++) weed(fg, x + (r() - 0.5) * sz * 1.4, y - sz * 0.3 + r() * sz * 0.3, (8 + r() * 16) * scale, haze(['#56702e', '#7a3a34', '#8a6b2a'][Math.floor(r() * 3)], mist), r);
      }
    }
  } else {
    // Arctic: cold blue-green water, clear but dim, over pale grey silt with scattered stones and
    // the odd sea star.
    fillGround(ground(h * 0.83, h * 0.03), haze('#24506a', 0.72), haze('#2e5c74', 0.6));
    const silt = bed(h * 0.88, h * 0.015, ['#4a7488', '#7a96a2', '#9fb1b6', '#afbec0'], '90, 140, 170', '30, 45, 55');
    const at = (x) => silt[Math.min(silt.length - 1, Math.max(0, Math.round(x / 40)))][1];
    for (let x = r() * 60; x < w; x += 60 + r() * 160) {
      const near = r();
      const y = at(x) + 4 + near * (h - at(x) - 10);
      const sz = (8 + r() * 20) * (0.5 + near * 0.7);
      shade(x, y + 1, sz * 1.2, '25, 40, 50');
      boulder(fg, x, y, sz, haze('#5c666a', 0.55 - near * 0.3), r);
    }
    for (let i = 0; i < 6; i++) {
      const x = r() * w;
      const y = h * 0.94 + r() * h * 0.05;
      fg.fillStyle = haze('#b5643a', 0.4);
      fg.beginPath();
      for (let a = 0; a < 10; a++) {
        const rad = a % 2 ? 2 : 6;
        fg.lineTo(x + Math.cos((a / 10) * TAU) * rad, y + Math.sin((a / 10) * TAU) * rad * 0.5);
      }
      fg.fill();
    }
  }
  // Into the water: the sea's colour over the features, thicker toward the back; shade at the bases.
  const k = fc.height / h;
  fg.save();
  fg.setTransform(1, 0, 0, 1, 0, 0);
  fg.globalCompositeOperation = 'source-atop';
  const tint = fg.createLinearGradient(0, h * 0.7 * k, 0, h * k);
  tint.addColorStop(0, rgbaOf(def.stops[2], 0.55));
  tint.addColorStop(0.55, rgbaOf(def.stops[2], 0.22));
  tint.addColorStop(1, rgbaOf(def.stops[3], 0.12));
  fg.fillStyle = tint;
  fg.fillRect(0, 0, fc.width, fc.height);
  fg.restore();
  g.save();
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.filter = `blur(${(0.6 * k).toFixed(2)}px)`;
  g.drawImage(fc, 0, 0);
  g.restore();
  mg.save();
  mg.setTransform(1, 0, 0, 1, 0, 0);
  mg.drawImage(fc, 0, 0);
  mg.restore();
  return mc;
}

function brainCoral(g, x, y, s, c, r) {
  const gr = g.createRadialGradient(x - s * 0.3, y - s * 0.6, 1, x, y - s * 0.3, s);
  gr.addColorStop(0, mixHex(c, '#ffffff', 0.25));
  gr.addColorStop(1, mixHex(c, '#000000', 0.35));
  g.fillStyle = gr;
  g.beginPath();
  g.ellipse(x, y, s, s * 0.7, 0, Math.PI, 0);
  g.fill();
  g.save();
  g.beginPath();
  g.ellipse(x, y, s, s * 0.7, 0, Math.PI, 0);
  g.clip();
  g.strokeStyle = 'rgba(0, 0, 0, 0.25)';
  g.lineWidth = 0.8;
  for (let i = 0; i < s * 0.6; i++) {
    g.beginPath();
    let px = x - s + r() * s * 2;
    let py = y - r() * s * 0.7;
    g.moveTo(px, py);
    for (let j = 0; j < 4; j++) {
      px += (r() - 0.5) * 8;
      py += (r() - 0.5) * 5;
      g.lineTo(px, py);
    }
    g.stroke();
  }
  g.restore();
}
function branching(g, x, y, s, c, r, depth) {
  g.lineCap = 'round';
  const grow = (bx, by, ang, len, wd, d) => {
    const ex = bx + Math.cos(ang) * len;
    const ey = by + Math.sin(ang) * len;
    const gr = g.createLinearGradient(bx, by, ex, ey);
    gr.addColorStop(0, mixHex(c, '#000000', 0.3));
    gr.addColorStop(1, mixHex(c, '#ffffff', d === 0 ? 0.35 : 0.1));
    g.strokeStyle = gr;
    g.lineWidth = wd;
    g.beginPath();
    g.moveTo(bx, by);
    g.quadraticCurveTo(bx + Math.cos(ang + 0.3) * len * 0.5, by + Math.sin(ang + 0.3) * len * 0.5, ex, ey);
    g.stroke();
    if (d > 0) {
      const n = 2 + (r() < 0.4 ? 1 : 0);
      for (let i = 0; i < n; i++) grow(ex, ey, ang + (r() - 0.5) * 1.3, len * (0.6 + r() * 0.2), wd * 0.72, d - 1);
    }
  };
  for (let i = 0; i < 3; i++) grow(x + (r() - 0.5) * 8, y, -Math.PI / 2 + (r() - 0.5) * 0.9, s * 0.35, 4, depth - 1);
}
// A sea fan (gorgonian): a flat, fan-shaped lattice of fine branches on a short trunk, the branches
// dividing again and again and joining across into a mesh, thinner toward the edge.
function seaFan(g, x, y, s, c, r) {
  g.strokeStyle = c;
  g.lineCap = 'round';
  const tips = [];
  const grow = (bx, by, ang, len, wd, d) => {
    const ex = bx + Math.cos(ang) * len;
    const ey = by + Math.sin(ang) * len;
    g.lineWidth = wd;
    g.beginPath();
    g.moveTo(bx, by);
    g.quadraticCurveTo((bx + ex) / 2 + (r() - 0.5) * len * 0.2, (by + ey) / 2, ex, ey);
    g.stroke();
    if (d > 0) for (const da of [-0.32, 0.32]) grow(ex, ey, ang + da + (r() - 0.5) * 0.25, len * 0.8, wd * 0.72, d - 1);
    else tips.push([ex, ey]);
  };
  grow(x, y, -Math.PI / 2 + (r() - 0.5) * 0.2, s * 0.16, 2.6, 7);
  // Cross-links between neighbouring branches: the mesh.
  g.lineWidth = 0.35;
  g.globalAlpha = 0.7;
  g.beginPath();
  tips.sort((a, b) => Math.atan2(a[1] - y, a[0] - x) - Math.atan2(b[1] - y, b[0] - x));
  for (let ring = 0.55; ring <= 1.001; ring += 0.15) {
    tips.forEach(([tx, ty], i) => {
      const px = x + (tx - x) * ring;
      const py = y + (ty - y) * ring;
      if (i) g.lineTo(px + (r() - 0.5) * 1.5, py + (r() - 0.5) * 1.5);
      else g.moveTo(px, py);
    });
  }
  g.stroke();
  g.globalAlpha = 1;
}
function tubeSponge(g, x, y, s, c, r) {
  for (let i = 0; i < 3; i++) {
    const tx = x + (i - 1) * s * 0.3 + (r() - 0.5) * 4;
    const th = s * (0.6 + r() * 0.6);
    const wd = s * 0.22;
    const gr = g.createLinearGradient(tx - wd / 2, 0, tx + wd / 2, 0);
    gr.addColorStop(0, mixHex(c, '#000000', 0.35));
    gr.addColorStop(0.4, mixHex(c, '#ffffff', 0.15));
    gr.addColorStop(1, mixHex(c, '#000000', 0.4));
    g.fillStyle = gr;
    g.beginPath();
    g.roundRect(tx - wd / 2, y - th, wd, th, [wd / 2, wd / 2, 0, 0]);
    g.fill();
    g.fillStyle = mixHex(c, '#000000', 0.6);
    g.beginPath();
    g.ellipse(tx, y - th + 1, wd * 0.36, wd * 0.14, 0, 0, TAU);
    g.fill();
  }
}
function boulder(g, x, y, s, c, r) {
  const pts = Array.from({ length: 9 }, (_, i) => {
    const a = Math.PI + (i / 8) * Math.PI;
    const rad = s * (0.75 + r() * 0.3);
    return [x + Math.cos(a) * rad * 1.3, y + Math.sin(a) * rad * 0.8];
  });
  const gr = g.createLinearGradient(0, y - s, 0, y);
  gr.addColorStop(0, mixHex(c, '#ffffff', 0.18));
  gr.addColorStop(1, mixHex(c, '#000000', 0.5));
  g.fillStyle = gr;
  g.beginPath();
  g.moveTo(...pts[0]);
  for (let i = 1; i < pts.length; i++) {
    const [px, py] = pts[i];
    const [qx, qy] = pts[i - 1];
    g.quadraticCurveTo(qx, qy, (px + qx) / 2, (py + qy) / 2);
  }
  g.lineTo(...pts.at(-1));
  g.closePath();
  g.fill();
  g.fillStyle = 'rgba(160, 190, 150, 0.12)'; // encrusting growth
  for (let i = 0; i < s * 0.5; i++) {
    g.beginPath();
    g.arc(x + (r() - 0.5) * s * 2, y - r() * s * 0.6, 1 + r() * 2, 0, TAU);
    g.fill();
  }
}
function weed(g, x, y, s, c, r) {
  g.strokeStyle = c;
  g.lineWidth = 1.2;
  for (let i = 0; i < 5; i++) {
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(x + (r() - 0.5) * s, y - s * 0.5, x + (r() - 0.5) * s * 0.8, y - s * (0.6 + r() * 0.5));
    g.stroke();
  }
}

// Light from the waves playing over the floor (tropical: clear, shallow water): the caustic web,
// drifting, added onto the sand.
let floorWork = null;
export function drawFloorLight(ctx, w, h, t, day, mask, strength) {
  if (day < 0.05 || !mask) return;
  const top = h * 0.7;
  if (!floorWork || floorWork.width !== Math.ceil(w / 4) || floorWork.height !== Math.ceil((h - top) / 4)) {
    floorWork = document.createElement('canvas');
    floorWork.width = Math.ceil(w / 4);
    floorWork.height = Math.ceil((h - top) / 4);
  }
  const g = floorWork.getContext('2d');
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalCompositeOperation = 'source-over';
  g.clearRect(0, 0, floorWork.width, floorWork.height);
  g.setTransform(0.25, 0, 0, 0.25, 0, -top * 0.25);
  // Two copies at different sizes sliding different ways: where they cross the light flickers and
  // the pattern never settles into a regular grid. Flattened, as seen on the floor.
  g.globalAlpha = 0.6;
  for (const [sc, vx, vy] of [[3, 7, -2], [2.2, -5, 3]]) {
    const pat = g.createPattern(caustics(), 'repeat');
    pat.setTransform(new DOMMatrix().translate(t * vx, top + t * vy).scale(sc * 1.4, sc * 0.6));
    g.fillStyle = pat;
    g.fillRect(0, top, w, h - top);
  }
  g.globalAlpha = 1;
  g.globalCompositeOperation = 'destination-in'; // only on the floor and what stands on it
  g.drawImage(mask, 0, 0, w, h);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = strength * day;
  ctx.drawImage(floorWork, 0, top, w, h - top);
  ctx.restore();
}

// The underside of the surface, seen from below: bright, rippled light just under the waterline,
// brightest above the sun, fading downward into the blue.
let underWork = null;
export function drawUnderside(ctx, w, h, top, t, day, tint) {
  if (day < 0.05) return;
  const band = h * 0.07; // a thin shimmer right under the waterline, not reaching down into the water
  if (!underWork || underWork.width !== Math.ceil(w / 4) || underWork.height !== Math.ceil(band / 4)) {
    underWork = document.createElement('canvas');
    underWork.width = Math.ceil(w / 4);
    underWork.height = Math.ceil(band / 4);
  }
  const g = underWork.getContext('2d');
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalCompositeOperation = 'source-over';
  g.globalAlpha = 1;
  g.clearRect(0, 0, underWork.width, underWork.height);
  g.setTransform(0.25, 0, 0, 0.25, 0, 0);
  for (const [sc, vx] of [[2.6, 6], [1.8, -4]]) {
    const pat = g.createPattern(caustics(), 'repeat');
    pat.setTransform(new DOMMatrix().translate(t * vx, t * 2).scale(sc * 1.6, sc * 0.45));
    g.globalAlpha = 0.7;
    g.fillStyle = pat;
    g.fillRect(0, 0, w, band);
  }
  // Fade down from the surface, and toward the sides away from the sun.
  g.globalAlpha = 1;
  g.globalCompositeOperation = 'destination-in';
  const down = g.createLinearGradient(0, 0, 0, band);
  down.addColorStop(0, 'rgba(0, 0, 0, 1)');
  down.addColorStop(0.4, 'rgba(0, 0, 0, 0.4)');
  down.addColorStop(1, 'rgba(0, 0, 0, 0)');
  g.fillStyle = down;
  g.fillRect(0, 0, w, band);
  ctx.save();
  // A broad glow under the sun, then the ripples on it.
  const sun = ctx.createRadialGradient(w * 0.5, top, 0, w * 0.5, top, w * 0.45);
  sun.addColorStop(0, `rgba(${tint}, ${0.28 * day})`);
  sun.addColorStop(1, `rgba(${tint}, 0)`);
  ctx.fillStyle = sun;
  ctx.fillRect(0, top, w, h - top);
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = 0.35 * day;
  ctx.drawImage(underWork, 0, top, w, band);
  ctx.restore();
}

// Kelp (temperate): a stipe rising from the holdfast, gas bladders, and long blades streaming
// from it that sway with the swell.
export function drawKelp(ctx, kelp, h, now, day) {
  for (const k of kelp) {
    const sway = Math.sin(now * 0.0007 + k.p) * 26;
    const at = (u) => {
      const x = k.x + (-sway * 0.6 * 2 * u * (1 - u) + sway * u * u);
      return [x, h - k.hgt * u];
    };
    ctx.strokeStyle = mixHex('#4a3e1c', '#0a0d08', 0.3 + 0.5 * (1 - day));
    ctx.lineWidth = k.wd * 0.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let u = 0; u <= 1.001; u += 0.1) ctx.lineTo(...at(u));
    ctx.stroke();
    for (let i = 1; i <= 9; i++) {
      const u = i / 9.5;
      const [x, y] = at(u);
      const side = i % 2 ? 1 : -1;
      const len = k.wd * (6 + (i % 3) * 1.5) * (1 - u * 0.3);
      const flow = sway * 0.3 + side * len * 0.5;
      const gr = ctx.createLinearGradient(x, y, x + flow, y - len * 0.6);
      gr.addColorStop(0, mixHex('#6b5a22', '#0a0d08', 0.35 + 0.5 * (1 - day)));
      gr.addColorStop(1, mixHex('#8a7a32', '#0a0d08', 0.4 + 0.5 * (1 - day)));
      ctx.fillStyle = gr;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + flow * 0.5, y - len * 0.2 - 3, x + flow, y - len * 0.6);
      ctx.quadraticCurveTo(x + flow * 0.4, y - len * 0.1 + 3, x, y);
      ctx.fill();
      ctx.fillStyle = mixHex('#7a6a2a', '#0a0d08', 0.4 + 0.5 * (1 - day)); // a bladder at the blade's base
      ctx.beginPath();
      ctx.arc(x + side * 1.5, y - 1, k.wd * 0.32, 0, TAU);
      ctx.fill();
    }
  }
}

// Sea ice (polar): floes riding the swell, a little white above the waterline and a pale, green-blue
// bulk below it, drifting slowly.
export function drawIce(ctx, floes, w, now, surfaceAt, day) {
  for (const f of floes) {
    const span = w + f.wd * 2;
    const x0 = ((((f.x + (now / 1000) * ICE_DRIFT * f.v) % span) + span) % span) - f.wd;
    const steps = 8;
    const top = [];
    const bottom = [];
    for (let i = 0; i <= steps; i++) {
      const x = x0 + (f.wd * i) / steps;
      const sea = surfaceAt(x0 + f.wd / 2) + (surfaceAt(x) - surfaceAt(x0 + f.wd / 2)) * 0.3; // rigid: barely bends with the waves
      const edge = Math.sin((Math.PI * i) / steps) ** 0.5; // floes thin toward their broken edges
      top.push([x, sea - f.up * edge - f.jag[i] * edge]);
      bottom.push([x, sea + f.down * edge * (0.6 + f.jag[(i + 3) % f.jag.length] / 8)]);
    }
    // Under the water: translucent green-blue.
    const under = ctx.createLinearGradient(0, bottom[0][1] - f.down, 0, bottom[0][1]);
    under.addColorStop(0, `rgba(${mix3([180, 235, 240], [40, 70, 80], 1 - day)}, 0.75)`);
    under.addColorStop(1, `rgba(${mix3([120, 190, 205], [20, 40, 50], 1 - day)}, 0.45)`);
    ctx.fillStyle = under;
    ctx.beginPath();
    top.forEach(([x, y], i) => (i ? ctx.lineTo(x, y + f.up) : ctx.moveTo(x, y + f.up)));
    for (let i = bottom.length - 1; i >= 0; i--) ctx.lineTo(...bottom[i]);
    ctx.fill();
    // Above: white, lit from the sky.
    const above = ctx.createLinearGradient(0, top[0][1] - f.up, 0, top[0][1] + f.up);
    above.addColorStop(0, `rgb(${mix3([250, 253, 255], [110, 125, 140], 1 - day)})`);
    above.addColorStop(1, `rgb(${mix3([205, 225, 235], [70, 85, 100], 1 - day)})`);
    ctx.fillStyle = above;
    ctx.beginPath();
    top.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    for (let i = top.length - 1; i >= 0; i--) ctx.lineTo(top[i][0], top[i][1] + f.up + f.jag[i] * 0.5);
    ctx.fill();
  }
}
function mix3(a, b, k) {
  return a.map((v, i) => Math.round(v + (b[i] - v) * k)).join(', ');
}
// How fast the sea ice drifts, px/s: one way, with the wind and the current.
export const ICE_DRIFT = 12;
export function iceFloes(w, seed = 13) {
  const r = rng(seed);
  return Array.from({ length: Math.max(3, Math.round(w / 260)) }, (_, i) => ({
    x: (i / Math.max(3, Math.round(w / 260))) * (w + 200) + r() * 80,
    wd: 50 + r() * 170,
    up: 3 + r() * 5,
    down: 12 + r() * 26,
    v: 0.85 + r() * 0.3,
    jag: Array.from({ length: 9 }, () => r() * 5),
  }));
}
