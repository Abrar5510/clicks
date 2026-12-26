// Room from depth: photos' depth maps -> distance in every direction -> walls and openings.
// Pure functions, shared by the browser, the tools and the tests.
//
// A "ring" is 360 distances in metres, one per degree, clockwise from north, at ear height.

const DEG = Math.PI / 180;
export const CAMERA_HEIGHT = 1.5;               // metres; sets the overall scale
const BAND = [-0.45, 0.35];                     // slice of the picture around ear height, metres (down is -)
const MIN_WIDTH = 0.5, MAX_WIDTH = 3.5;         // what counts as a way through, metres
const MIN_BEYOND = 0.9;                         // how much farther it must be behind the gap
const wrap360 = d => ((d % 360) + 360) % 360;
const quantile = (xs, q) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };
const median = xs => quantile(xs, 0.5);
export const toXY = (az, r) => ({ x: r * Math.sin(az * DEG), y: r * Math.cos(az * DEG) });

// One view: `depth` is w*h metres along the camera axis. Returns distance per degree it covers.
export function scanView({ depth, w, h, yaw, hfov }) {
  const f = w / 2 / Math.tan(hfov / 2 * DEG);
  const buckets = new Map();
  const floor = [];
  for (let u = 0; u < w; u++) {
    const x = (u + 0.5 - w / 2) / f;
    const offAxis = Math.atan(x) / DEG;
    const column = [], low = [];
    for (let v = 0; v < h; v++) {
      const z = depth[v * w + u];
      const up = -z * (v + 0.5 - h / 2) / f;
      if (up > BAND[0] && up < BAND[1]) column.push(z * Math.hypot(x, 1));
      if (v > h * 0.9) low.push(-up);
    }
    // Real floor stays at one height as you look further down it. The foot of a near wall does not.
    const height = median(low);
    if (Math.max(...low) - Math.min(...low) < 0.08 * height) floor.push(height);
    if (!column.length) continue;
    const key = Math.round(yaw + offAxis);
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(median(column));
  }
  const samples = [...buckets].map(([key, d]) => ({ deg: wrap360(key), off: Math.abs(key - yaw), dist: median(d) }));
  return { samples, floor: floor.length > w * 0.1 ? median(floor) : null };
}

// Views rarely agree on scale. Line them up where they overlap, then set the overall size
// from the camera's height above the floor.
export function mergeScans(scans) {
  const maps = scans.map(s => new Map(s.samples.map(p => [p.deg, Math.log(p.dist)])));
  const links = [];
  maps.forEach((a, i) => maps.forEach((b, j) => {
    if (i === j) return;
    const diffs = [...a].filter(([deg]) => b.has(deg)).map(([deg, d]) => b.get(deg) - d);
    if (diffs.length >= 4) links.push({ i, j, shift: median(diffs), weight: Math.min(diffs.length, 20) / 20 });
  }));
  let shifts = scans.map(() => 0);
  for (let pass = 0; pass < 200; pass++) {
    shifts = shifts.map((_, i) => {
      const mine = links.filter(l => l.i === i);
      const total = mine.reduce((s, l) => s + l.weight, 0.2); // 0.2: stay near the network's own scale
      return mine.reduce((s, l) => s + l.weight * (l.shift + shifts[l.j]), 0) / total;
    });
  }
  const heights = scans.flatMap((s, i) => s.floor === null ? [] : [s.floor * Math.exp(shifts[i])]);
  const overall = heights.length ? CAMERA_HEIGHT / Math.max(0.5, median(heights)) : 1; // no floor in sight: trust the network
  const size = Math.min(1.6, Math.max(0.6, overall)); // a bed under the camera must not double the room
  const best = new Map();
  scans.forEach((s, i) => s.samples.forEach(p => {
    const kept = best.get(p.deg);
    if (!kept || p.off < kept.off) best.set(p.deg, { off: p.off, dist: p.dist * Math.exp(shifts[i]) * size });
  }));
  if (!best.size) throw new Error('No distances could be read from these photos.');
  const seen = Array.from({ length: 360 }, (_, d) => best.has(d));
  const known = [...best.keys()].sort((a, b) => a - b);
  const ring = Array.from({ length: 360 }, (_, d) => {
    if (seen[d]) return best.get(d).dist;
    const after = known.find(k => k > d) ?? known[0] + 360;
    const before = known.findLast(k => k < d) ?? known.at(-1) - 360;
    const t = (d - before) / (after - before);
    return best.get(wrap360(before)).dist * (1 - t) + best.get(wrap360(after)).dist * t;
  });
  return { ring: smooth(ring), seen, scales: shifts.map(s => Math.exp(s) * size) };
}

const smooth = ring => ring.map((_, i) => median([-2, -1, 0, 1, 2].map(k => ring[wrap360(i + k)])));

// Split the ring where the distance jumps, then straighten each piece into flat walls.
// Straight walls matter: a wall that wobbles by 2 cm would scatter the echo instead of returning it.
export function planFromRing(ring) {
  const isBreak = i => {
    const a = ring[i], b = ring[wrap360(i + 1)];
    return Math.abs(b - a) > Math.max(0.25, 0.12 * Math.min(a, b));
  };
  const start = ring.findIndex((_, i) => isBreak(wrap360(i - 1)));
  const order = Array.from({ length: 360 }, (_, i) => wrap360(Math.max(0, start) + i));
  const runs = [];
  order.forEach((deg, i) => {
    if (i === 0 || isBreak(order[i - 1])) runs.push([]);
    runs.at(-1).push({ deg, r: ring[deg], ...toXY(deg, ring[deg]) });
  });
  const solid = runs.filter(run => run.length >= 3); // one or two stray degrees are blur at an edge
  const pieces = solid.length ? solid : runs;
  if (start < 0) pieces[0].push(pieces[0][0]); // no breaks at all: close the loop
  const walls = pieces.flatMap(run => {
    const pts = straighten(run, 0.1);
    return pts.slice(1).map((p, i) => ({ x1: pts[i].x, y1: pts[i].y, x2: p.x, y2: p.y }));
  });
  return { walls, openings: start < 0 ? [] : findOpenings(pieces) };
}

function straighten(pts, tolerance) {
  if (pts.length < 3) return pts;
  const a = pts[0], b = pts.at(-1);
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  const off = pts.map(p => len < 1e-6 ? Math.hypot(p.x - a.x, p.y - a.y)
    : Math.abs((b.x - a.x) * (a.y - p.y) - (a.x - p.x) * (b.y - a.y)) / len);
  const k = off.indexOf(Math.max(...off));
  if (off[k] <= tolerance * Math.max(1, pts[k].r / 3)) return [a, b];
  return [...straighten(pts.slice(0, k + 1), tolerance), ...straighten(pts.slice(k), tolerance).slice(1)];
}

// A way through: the wall stops, it is clearly farther beyond, then the wall starts again.
function findOpenings(pieces) {
  const n = pieces.length;
  const found = [];
  for (let i = 0; i < n; i++) {
    const a = pieces[i].at(-1);
    if (pieces[(i + 1) % n][0].r - a.r < 0.5) continue;
    const inside = [];
    for (let k = 1; k < n; k++) {
      const next = pieces[(i + k) % n];
      const b = next[0];
      const width = Math.hypot(b.x - a.x, b.y - a.y);
      const angle = wrap360(b.deg - a.deg);
      if (angle > 130) break;
      if (inside.length && inside.at(-1).r - b.r > 0.5 && width >= MIN_WIDTH && width <= MAX_WIDTH) {
        const beyond = inside.map(p => p.r - chordDistance(a, b, p.deg));
        if (Math.min(...beyond) > 0.2 && median(beyond) >= MIN_BEYOND) {
          found.push({ az: wrap360(a.deg + angle / 2), from: a.deg, to: b.deg, angle, width, beyond: median(beyond),
            posts: [{ x: a.x, y: a.y }, { x: b.x, y: b.y }] });
          break;
        }
      }
      inside.push(...next);
    }
  }
  return found.filter((o, i) => !found.some((q, j) => j !== i && q.angle < o.angle && wrap360(q.az - o.from) < o.angle));
}

// Distance from you to the straight line between the two door posts, in a given direction.
function chordDistance(a, b, deg) {
  const dx = Math.sin(deg * DEG), dy = Math.cos(deg * DEG);
  const ex = b.x - a.x, ey = b.y - a.y;
  const det = dx * ey - dy * ex;
  return Math.abs(det) < 1e-9 ? Infinity : (a.x * ey - a.y * ex) / det;
}

// Distance to the first wall in a direction, from the straightened plan.
export function distanceAt(walls, deg) {
  const dx = Math.sin(deg * DEG), dy = Math.cos(deg * DEG);
  return walls.reduce((best, { x1, y1, x2, y2 }) => {
    const ex = x2 - x1, ey = y2 - y1;
    const det = dx * ey - dy * ex;
    if (Math.abs(det) < 1e-9) return best;
    const t = (x1 * ey - y1 * ex) / det, s = (x1 * dy - y1 * dx) / det;
    return t > 0.05 && s >= -1e-6 && s <= 1 + 1e-6 && t < best ? t : best;
  }, Infinity);
}

// The same room heard from another spot (metres from where the photos were taken).
export function standAt({ walls, openings }, spot) {
  return {
    spot,
    walls: walls.map(w => ({ x1: w.x1 - spot.x, y1: w.y1 - spot.y, x2: w.x2 - spot.x, y2: w.y2 - spot.y })),
    openings: openings.map(o => {
      const posts = o.posts.map(p => ({ x: p.x - spot.x, y: p.y - spot.y }));
      const [from, to] = posts.map(p => wrap360(Math.atan2(p.x, p.y) / DEG));
      const angle = wrap360(to - from);
      return { ...o, posts, from, to, angle, az: wrap360(from + angle / 2) };
    }).filter(o => o.angle > 8 && o.angle < 130),
  };
}

// Places worth standing: clear of the walls, in plain view of the photo spot, spread out.
export function placesToStand(plan, count = 4, clearance = 0.8, reach = 1.7) {
  const options = [];
  for (let x = -reach; x <= reach; x += 0.4) for (let y = -reach; y <= reach; y += 0.4) {
    const far = Math.hypot(x, y);
    if (far > reach || far < 0.5) continue;
    if (distanceAt(plan.walls, wrap360(Math.atan2(x, y) / DEG)) < far + clearance) continue;
    const here = standAt(plan, { x, y });
    const gap = Math.min(...Array.from({ length: 24 }, (_, i) => distanceAt(here.walls, i * 15)));
    if (gap >= clearance) options.push({ x, y });
  }
  const chosen = [{ x: 0, y: 0 }];
  while (chosen.length < count && options.length) {
    const room = o => Math.min(...chosen.map(c => Math.hypot(c.x - o.x, c.y - o.y)));
    const next = options.reduce((a, b) => room(b) > room(a) ? b : a);
    if (room(next) < 0.6) break;
    chosen.push(next);
  }
  return chosen;
}

// One 360-degree picture with a distance for every pixel, stitched from the views, so the
// room can be lit up by sound. Directions nobody photographed stay dark.
export const PANO = { w: 1024, h: 512, maxMetres: 12 };
export function paintPanorama(views, scales, ring) {
  const { w: W, h: H, maxMetres } = PANO;
  const depth = new Uint8ClampedArray(W * H), color = new Uint8ClampedArray(W * H * 4);
  const lens = views.map(v => v.w / 2 / Math.tan(v.hfov / 2 * DEG));
  for (let px = 0; px < W; px++) {
    const az = (px + 0.5) / W * 360;
    const offs = views.map(v => ((az - v.yaw + 540) % 360) - 180);
    const i = offs.reduce((b, o, k) => Math.abs(o) < Math.abs(offs[b]) ? k : b, 0);
    const view = views[i], f = lens[i], x = Math.tan(offs[i] * DEG);
    const inside = Math.abs(offs[i]) < view.hfov / 2;
    for (let py = 0; py < H; py++) {
      const el = (0.5 - (py + 0.5) / H) * 180, at = py * W + px;
      color[at * 4 + 3] = 255;
      if (!inside) { // guessed: a wall as far away as its neighbours
        const flat = ring[Math.floor(az)] / Math.max(0.05, Math.cos(el * DEG));
        const plane = (el < 0 ? CAMERA_HEIGHT : 1) / Math.max(0.01, Math.abs(Math.sin(el * DEG)));
        depth[at] = Math.min(flat, plane) / maxMetres * 255;
        color.set([46, 36, 70], at * 4);
        continue;
      }
      const y = -Math.tan(el * DEG) * Math.hypot(x, 1);
      const u = Math.min(view.w - 1, Math.max(0, Math.floor(x * f + view.w / 2)));
      const row = Math.floor(y * f + view.h / 2), v = Math.min(view.h - 1, Math.max(0, row));
      const z = view.depth[v * view.w + u] * scales[i];
      const yv = (v + 0.5 - view.h / 2) / f;
      const r = row === v ? z * Math.hypot(x, yv, 1) : Math.abs(z * yv / Math.sin(el * DEG)); // past the photo: carry on the floor or ceiling
      depth[at] = Math.min(1, r / maxMetres) * 255;
      if (view.rgba) { // fade out where the photo ends, instead of smearing its last row
        const k = (v * view.w + u) * 4, dim = row === v ? 1 : Math.max(0.15, 1 - Math.abs(row - v) / 60);
        for (let c = 0; c < 3; c++) color[at * 4 + c] = view.rgba[k + c] * dim;
      }
    }
  }
  return { depth, color };
}
