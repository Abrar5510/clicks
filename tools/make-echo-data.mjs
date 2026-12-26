// Random rooms -> what two ears would hear -> training rows for the listener.
// Usage: node tools/make-echo-data.mjs <out.f32> <rows> [seed]
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { readFileSync, writeFileSync } from 'node:fs';
import * as E from '../src/echo.js';
import { planFromRing } from '../src/room.js';
import { truthAt } from '../src/rounds.js';
import { features } from '../src/listener.js';
import { rng, randomRoom } from './random-room.mjs';

function makeRows(count, seed) {
  const bin = readFileSync(new URL('../data/hrtf.bin', import.meta.url));
  const hrtf = E.loadHrtf(bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength));
  const click = E.modelClick(), rand = rng(seed), rows = [];
  while (rows.length < count) {
    const { ring } = randomRoom(rand);
    const plan = planFromRing(ring);
    const l = Math.floor(rand() * E.LEVELS.length), level = E.LEVELS[l];
    const echoes = E.wallEchoes(plan.walls, level.stretch);
    const headings = [...plan.openings.slice(0, 2).map(o => o.az + (rand() - 0.5) * o.angle * 0.5), rand() * 360, rand() * 360];
    for (const heading of headings) {
      const heard = E.hearEchoes(echoes, hrtf, heading, click, level.beam);
      const t = truthAt(plan, heading);
      rows.push([...features(heard, level), l, t.open, t.near, t.side]);
    }
  }
  return rows.slice(0, count);
}

if (isMainThread && process.argv[1]?.endsWith('make-echo-data.mjs')) {
  const [file, total, seed = '1'] = process.argv.slice(2);
  const THREADS = 7, each = Math.ceil(Number(total) / THREADS);
  const parts = await Promise.all(Array.from({ length: THREADS }, (_, i) => new Promise((ok, fail) => {
    const w = new Worker(new URL(import.meta.url), { workerData: { count: each, seed: Number(seed) * 1000 + i } });
    w.on('message', ok); w.on('error', fail);
  })));
  const rows = parts.flat();
  writeFileSync(file, Buffer.from(Float32Array.from(rows.flat()).buffer));
  console.log(rows.length, 'rows of', rows[0].length);
} else if (!isMainThread) parentPort.postMessage(makeRows(workerData.count, workerData.seed));
