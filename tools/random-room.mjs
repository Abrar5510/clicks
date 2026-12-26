// Random rooms with known doorways, seen from a random spot. For tests and for training the listener.
import { distanceAt } from '../src/room.js';

export function rng(seed) { // mulberry32
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function randomRoom(rand, doors = 1 + Math.floor(rand() * 3)) {
  const between = (a, b) => a + (b - a) * rand();
  const w = between(3, 7), h = between(3, 6.5);
  const px = between(0.8, w - 0.8), py = between(0.8, h - 0.8);
  const sides = [[0, h, w, h], [w, h, w, 0], [w, 0, 0, 0], [0, 0, 0, h]]; // N E S W, clockwise
  const chosen = [0, 1, 2, 3].map(s => [rand(), s]).sort((a, b) => a[0] - b[0]).slice(0, doors).map(x => x[1]);
  const walls = [], gaps = [];
  sides.forEach(([x1, y1, x2, y2], s) => {
    const len = Math.hypot(x2 - x1, y2 - y1), ux = (x2 - x1) / len, uy = (y2 - y1) / len;
    const at = (d, out = 0) => [x1 + ux * d - uy * out, y1 + uy * d + ux * out];
    const wall = (a, b) => walls.push({ x1: a[0], y1: a[1], x2: b[0], y2: b[1] });
    if (!chosen.includes(s)) return wall(at(0), at(len));
    const width = between(0.75, Math.min(1.8, len - 0.8));
    const from = between(0.3, len - width - 0.3), deep = between(2, 5);
    wall(at(0), at(from)); wall(at(from + width), at(len));
    // The space beyond is a wider box, so you see its far wall and perhaps a side.
    const l = from - between(0.3, 2), r = from + width + between(0.3, 2);
    wall(at(l), at(l, deep)); wall(at(l, deep), at(r, deep)); wall(at(r, deep), at(r));
    gaps.push([at(from), at(from + width)]);
  });
  if (rand() < 0.5) { // a wardrobe or a desk
    const cx = between(0.5, w - 0.5), cy = between(0.5, h - 0.5);
    if (Math.hypot(cx - px, cy - py) > 1.3) {
      const s = between(0.2, 0.45), c = [[-s, -s], [s, -s], [s, s], [-s, s]].map(([a, b]) => [cx + a, cy + b]);
      c.forEach((p, i) => { const q = c[(i + 1) % 4]; walls.push({ x1: p[0], y1: p[1], x2: q[0], y2: q[1] }); });
    }
  }
  const turn = rand() * 2 * Math.PI, cos = Math.cos(turn), sin = Math.sin(turn);
  const see = ([x, y]) => { const a = x - px, b = y - py; return [a * cos - b * sin, a * sin + b * cos]; };
  const moved = walls.map(q => { const a = see([q.x1, q.y1]), b = see([q.x2, q.y2]); return { x1: a[0], y1: a[1], x2: b[0], y2: b[1] }; });
  const bearing = ([x, y]) => (Math.atan2(x, y) * 180 / Math.PI + 360) % 360;
  const truth = gaps.map(([a, b]) => {
    const from = bearing(see(a)), angle = (bearing(see(b)) - from + 360) % 360;
    return { az: (from + angle / 2) % 360, angle, width: Math.hypot(b[0] - a[0], b[1] - a[1]) };
  });
  return { ring: castRing(moved), truth };
}

export const castRing = walls => Array.from({ length: 360 }, (_, d) => Math.min(12, distanceAt(walls, d)));
