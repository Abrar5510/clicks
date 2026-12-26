import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../src/room.js';
import { rng, randomRoom, castRing } from '../tools/random-room.mjs';

const apart = (a, b) => Math.abs(((a - b + 540) % 360) - 180);
const box = [[-2, 3, 2, 3], [2, 3, 2, -1.5], [2, -1.5, -2, -1.5], [-2, -1.5, -2, 3]].map(([x1, y1, x2, y2]) => ({ x1, y1, x2, y2 }));

test('a plain box becomes four straight walls and no openings', () => {
  const { walls, openings } = R.planFromRing(castRing(box));
  assert.equal(openings.length, 0);
  assert.ok(walls.length <= 6, `${walls.length} walls`);
  assert.ok(Math.abs(R.distanceAt(walls, 0) - 3) < 0.1);
  assert.ok(Math.abs(R.distanceAt(walls, 90) - 2) < 0.1);
});

test('doorways in 300 random rooms are found in the right place, with few false ones', () => {
  let visible = 0, hit = 0, reported = 0, wrong = 0;
  for (let seed = 1; seed <= 300; seed++) {
    const { ring, truth } = randomRoom(rng(seed));
    const { openings } = R.planFromRing(ring);
    const clear = truth.filter(t => t.angle >= 12);
    visible += clear.length;
    hit += clear.filter(t => openings.some(o => apart(o.az, t.az) < 10)).length;
    reported += openings.length;
    wrong += openings.filter(o => !truth.some(t => apart(o.az, t.az) < 15)).length;
  }
  console.log(`  found ${hit}/${visible} doorways, ${wrong}/${reported} reports wrong`);
  assert.ok(hit / visible > 0.85);
  assert.ok(wrong / reported < 0.08);
});

test('walls survive 3% noise in the distances', () => {
  const rand = rng(5);
  const noisy = castRing(box).map(r => r * (1 + (rand() - 0.5) * 0.06));
  const { walls, openings } = R.planFromRing(noisy);
  assert.equal(openings.length, 0);
  assert.ok(Math.abs(R.distanceAt(walls, 0) - 3) < 0.25);
});

// Draw the depth map a camera would see inside the box, to test the photo path end to end.
function drawDepth(walls, yaw, hfov, scale = 1, w = 160, h = 120) {
  const f = w / 2 / Math.tan(hfov / 2 * Math.PI / 180);
  const depth = new Float32Array(w * h);
  for (let u = 0; u < w; u++) {
    const x = (u + 0.5 - w / 2) / f;
    const wall = R.distanceAt(walls, yaw + Math.atan(x) * 180 / Math.PI) / Math.hypot(x, 1);
    for (let v = 0; v < h; v++) {
      const down = (v + 0.5 - h / 2) / f;
      const surface = down > 0 ? 1.5 / down : 1 / -down; // floor 1.5 m below, ceiling 1 m above
      depth[v * w + u] = Math.min(wall, surface) * scale;
    }
  }
  return { depth, w, h, yaw, hfov };
}

test('six photos with mismatched scales rebuild the room', () => {
  const views = [0, 60, 120, 180, 240, 300].map((yaw, i) => drawDepth(box, yaw, 75, [1, 1.3, 0.9, 1.2, 0.8, 1.1][i]));
  const { ring, seen } = R.mergeScans(views.map(R.scanView));
  assert.ok(seen.every(Boolean));
  for (const [deg, truth] of [[0, 3], [90, 2], [180, 1.5], [270, 2]]) {
    assert.ok(Math.abs(ring[deg] / truth - 1) < 0.15, `${deg} deg: ${ring[deg].toFixed(2)} vs ${truth}`);
  }
});

test('a single photo still gives a closed room, and says what it did not see', () => {
  const { ring, seen } = R.mergeScans([R.scanView(drawDepth(box, 0, 70))]);
  assert.ok(ring.every(r => r > 0.3 && r < 12));
  assert.ok(seen[0] && !seen[180]);
});

test('the doorways visible in the real sample photos are the ones found', async () => {
  const { readFileSync } = await import('node:fs');
  // Read off the panoramas by eye: degrees clockwise from the left edge of the photo.
  const seenInPhoto = { small_empty_house: [31, 76, 196, 305], lebombo: [123], photo_studio_loft_hall: [345] };
  for (const [id, truth] of Object.entries(seenInPhoto)) {
    const room = JSON.parse(readFileSync(new URL(`../data/rooms/${id}.json`, import.meta.url)));
    const { openings } = R.planFromRing(room.ring);
    assert.equal(openings.length, truth.length, id);
    for (const az of truth) assert.ok(openings.some(o => apart(o.az, az) < 8), `${id}: doorway at ${az}`);
  }
});
