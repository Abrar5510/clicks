import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as E from '../src/echo.js';

const bin = readFileSync(new URL('../data/hrtf.bin', import.meta.url));
const hrtf = E.loadHrtf(bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength));
const click = E.modelClick();
const total = echoes => echoes.reduce((s, ir) => s.map((v, i) => v + ir[i]), new Float32Array(echoes[0].length));
const wallNorth = (y, half = 20) => [{ x1: -half, y1: y, x2: half, y2: y }];
// A 4 x 4 m room, you in the middle, with a 0.9 m doorway in the north wall onto a room 4 m deeper.
const doorRoom = [
  { x1: -2, y1: 2, x2: -0.45, y2: 2 }, { x1: 0.45, y1: 2, x2: 2, y2: 2 }, { x1: -0.45, y1: 6, x2: 0.45, y2: 6 },
  { x1: 2, y1: 2, x2: 2, y2: -2 }, { x1: 2, y1: -2, x2: -2, y2: -2 }, { x1: -2, y1: -2, x2: -2, y2: 2 },
];

test('a flat wall echoes at 2R/c with amplitude 1/(2R)', () => {
  for (const R of [1, 2, 3]) {
    const ir = total(E.wallEchoes(wallNorth(R)));
    const at = Math.round(2 * R / E.SOUND_SPEED * E.RATE);
    const area = ir.slice(at - 4, at + 5).reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(area * 2 * R - 1) < 0.1, `R=${R} amplitude ${area} vs ${1 / (2 * R)}`);
    assert.ok(ir.slice(0, at - 3).every(v => v === 0), 'nothing arrives early');
  }
});

test('slowing the echo 4x delays it 4x and keeps its strength', () => {
  const ir = total(E.wallEchoes(wallNorth(2), 4));
  const at = Math.round(4 * 4 / E.SOUND_SPEED * E.RATE);
  const area = ir.slice(at - 8, at + 9).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(area * 4 - 1) < 0.1, `amplitude ${area}`);
});

test('a wall on your right is louder and earlier in the right ear', () => {
  const east = [{ x1: 1.5, y1: -1, x2: 1.5, y2: 1 }];
  const { left, right } = E.hearEchoes(E.wallEchoes(east), hrtf, 0, click);
  assert.ok(E.decibels(E.energy(right) / E.energy(left)) > 6);
  const onset = x => { const p = Math.max(...x.map(Math.abs)); return x.findIndex(v => Math.abs(v) > p * 0.3); };
  assert.ok(onset(right) < onset(left));
  const turned = E.hearEchoes(E.wallEchoes(east), hrtf, 180, click);
  assert.ok(E.energy(turned.left) > E.energy(turned.right), 'turn around and it swaps sides');
});

test('with the beginner beam, a doorway is plainly quieter than a wall', () => {
  const quieter = level => {
    const echoes = E.wallEchoes(doorRoom, level.stretch);
    const [door, wall] = [0, 90].map(h => E.hearEchoes(echoes, hrtf, h, click, level.beam));
    return E.decibels((E.energy(wall.left) + E.energy(wall.right)) / (E.energy(door.left) + E.energy(door.right)));
  };
  assert.ok(quieter(E.LEVELS[0]) > 6, `${quieter(E.LEVELS[0])} dB`);
  assert.ok(quieter(E.LEVELS[0]) > quieter(E.LEVELS[4]) + 3, 'and the difference shrinks at real settings');
});

test('output never clips and its own-click level does not depend on heading', () => {
  const level = E.LEVELS[0];
  const echoes = E.wallEchoes(doorRoom, level.stretch);
  const [a, b] = [0, 90].map(heading => E.render({ echoes, hrtf, heading, click, level }));
  for (const s of [a.left, a.right, b.left, b.right]) assert.ok(s.every(v => Math.abs(v) < 1));
  assert.ok(Math.abs(Math.max(...a.left.slice(0, 200)) - Math.max(...b.left.slice(0, 200))) < 1e-3);
});

test('rendering a room is quick enough to feel instant', () => {
  const t0 = performance.now();
  const echoes = E.wallEchoes(doorRoom, 4);
  const t1 = performance.now();
  E.render({ echoes, hrtf, heading: 33, click, level: E.LEVELS[0] });
  const t2 = performance.now();
  console.log(`  room ${(t1 - t0).toFixed(0)} ms, one click ${(t2 - t1).toFixed(0)} ms`);
  assert.ok(t2 - t1 < 400);
});
