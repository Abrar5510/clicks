// Click coach: finds the click in a recording, measures it and says how to make it better.
// This is measurement, not a model. The targets follow published recordings of expert
// echolocators (Thaler et al. 2017): about 3 ms long, strongest at 2-4 kHz.
import { RATE, normalise } from './echo.js';

const KEEP = 0.008;                       // seconds of sound used as "your click"
export const TARGET = { maxMs: 10, minHz: 1500, maxHz: 6000, minAboveNoise: 18 };

const resample = (x, from) => from === RATE ? Float32Array.from(x) : Float32Array.from({ length: Math.floor(x.length * RATE / from) }, (_, i) => {
  const p = i * from / RATE, k = Math.floor(p);
  return x[k] + ((x[k + 1] ?? x[k]) - x[k]) * (p - k);
});

// Loudness in 0.5 ms steps.
const STEP = Math.round(RATE * 0.0005);
const envelope = x => Float64Array.from({ length: Math.floor(x.length / STEP) }, (_, i) => {
  let s = 0;
  for (let j = i * STEP; j < (i + 1) * STEP; j++) s += x[j] * x[j];
  return Math.sqrt(s / STEP);
});

function strongestPitch(x) {
  let best = [0, 0];
  for (let f = 100; f <= 12000; f += 100) {
    let re = 0, im = 0;
    for (let i = 0; i < x.length; i++) { const a = 2 * Math.PI * f * i / RATE; re += x[i] * Math.cos(a); im += x[i] * Math.sin(a); }
    const p = re * re + im * im;
    if (p > best[1]) best = [f, p];
  }
  return best[0];
}

export function readClick(recording, rate) {
  const x = resample(recording, rate);
  const env = envelope(x);
  const peak = env.reduce((m, v) => Math.max(m, v), 0);
  if (!(peak > 1e-3)) return { ok: false, tips: ['I could not hear anything. Move closer to the microphone and try again.'] };
  const at = env.indexOf(peak);
  const quiet = [...env].sort((a, b) => a - b)[Math.floor(env.length / 2)] + 1e-6;
  const aboveNoise = 20 * Math.log10(peak / quiet);
  // How long it stays within 20 dB of its loudest moment.
  // A voice pulses, so a dip shorter than 4 ms does not end the sound.
  const loud = i => i >= 0 && i < env.length && env[i] > peak / 10;
  const next = (i, dir) => Array.from({ length: 8 }, (_, k) => i + dir * (k + 1)).find(loud);
  let from = at, to = at;
  for (let i = next(from, -1); i !== undefined; i = next(from, -1)) from = i;
  for (let i = next(to, 1); i !== undefined; i = next(to, 1)) to = i;
  const ms = (to - from + 1) * 0.5;
  const start = Math.max(0, from * STEP - 8);
  const piece = x.slice(start, start + Math.round(KEEP * RATE));
  const hz = strongestPitch(piece);
  const tips = [];
  if (aboveNoise < TARGET.minAboveNoise) tips.push('It is hard to pick out from the background. Click louder, or find a quieter spot.');
  if (ms > TARGET.maxMs) tips.push('Make it shorter. Press your tongue to the roof of your mouth, then snap it down once.');
  if (hz < TARGET.minHz) tips.push('Make it sharper. Smile slightly and keep your mouth a little open, so it sounds like "tk", not "tock".');
  if (hz > TARGET.maxHz) tips.push('That is more of a hiss. Use the flat of your tongue against the roof of your mouth.');
  const fade = i => i > piece.length * 0.75 ? 1 - (i / piece.length - 0.75) * 4 : 1;
  return { ok: tips.length === 0, tips, ms, hz, aboveNoise, click: normalise(piece.map((v, i) => v * fade(i))) };
}
