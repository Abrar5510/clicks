// The listener: a small neural network that hears only what reaches your two ears and says
// what is ahead. It never sees the room. Trained on random rooms (tools/make-echo-data.mjs,
// tools/train_listener.py). The tutor uses it to know how hard each round really is.
import { RATE, decibels } from './echo.js';

const PITCHES = [1200, 2000, 2800, 3800, 5200, 8000];
const SLICES = 12, SLICE_SECONDS = 0.004;     // 48 ms of echo at real speed: about 8 m
const QUIET = 3e-6;                           // energy below this counts as silence

// Loudness per ear, pitch band and time slice, plus how exaggerated the sound is.
export function features({ left, right }, level) {
  const slice = Math.round(SLICE_SECONDS * level.stretch * RATE);
  const cells = [left, right].flatMap(x => PITCHES.flatMap(f => {
    const r = 0.92, c = 2 * r * Math.cos(2 * Math.PI * f / RATE);
    const sums = new Float64Array(SLICES);
    const end = Math.min(x.length, slice * SLICES);
    let y1 = 0, y2 = 0;
    for (let i = 0; i < end; i++) {
      const y = x[i] + c * y1 - r * r * y2;
      sums[Math.floor(i / slice)] += y * y;
      y2 = y1; y1 = y;
    }
    return Array.from(sums, s => decibels(s / QUIET + 1) / 10);
  }));
  return [...cells, level.stretch / 4, Math.min(level.beam, 180) / 180];
}

// Three answers, each with the listener's typical error: { open, near, side }.
// open: a way through ahead (higher = surer). near: log distance ahead. side: + when the left wall is closer.
export function listen(net, x) {
  const out = net.layers.reduce((h, { w, b }, i) => {
    const y = b.map((bias, j) => w[j].reduce((s, v, k) => s + v * h[k], bias));
    return i < net.layers.length - 1 ? y.map(v => Math.max(0, v)) : y;
  }, x.map((v, i) => (v - net.mean[i]) / net.std[i]));
  return { open: out[0], near: out[1], side: out[2] };
}
