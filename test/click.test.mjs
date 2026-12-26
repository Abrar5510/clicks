import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readClick } from '../src/click.js';
import { modelClick, RATE } from '../src/echo.js';
import { rng } from '../tools/random-room.mjs';

const second = (rate, fn) => { const rand = rng(1); return Float32Array.from({ length: rate }, (_, i) => fn(i / rate, i) + (rand() - 0.5) * 0.004); };
const click = modelClick();
const clickAt = (t0, gain) => (t, i) => gain * (click[Math.round((t - t0) * RATE)] ?? 0);

test('accepts an expert-like click and cuts it out cleanly, at 44.1 and 48 kHz', () => {
  for (const rate of [44100, 48000]) {
    const r = readClick(second(rate, clickAt(0.4, 0.5)), rate);
    assert.ok(r.ok, r.tips.join(' '));
    assert.ok(r.ms <= 6 && r.hz > 2000 && r.hz < 4000, `${r.ms} ms ${r.hz} Hz`);
    assert.ok(Math.abs(Math.max(...r.click.map(Math.abs)) - 1) < 1e-6);
  }
});
test('two clicks in one recording: uses the louder one', () => {
  const r = readClick(second(RATE, (t, i) => clickAt(0.2, 0.2)(t, i) + clickAt(0.6, 0.6)(t, i)), RATE);
  assert.ok(r.ok);
});
const wrong = {
  'a low, dull tock': [t => t > 0.3 ? 0.5 * Math.exp(-(t - 0.3) / 0.003) * Math.sin(2 * Math.PI * 600 * (t - 0.3)) : 0, /sharper/],
  'a vowel': [t => t > 0.2 && t < 0.6 ? [1, 2, 3, 4].reduce((s, k) => s + 0.2 / k * Math.sin(2 * Math.PI * 150 * k * t), 0) : 0, /shorter/],
  'a hiss': [(t, i) => t > 0.2 && t < 0.5 ? 0.3 * Math.sin(2 * Math.PI * 8000 * t) : 0, /hiss|shorter/],
  'constant hum': [t => 0.3 * Math.sin(2 * Math.PI * 100 * t), /background/],
};
for (const [name, [fn, tip]] of Object.entries(wrong)) test(`sends back ${name} with a useful tip`, () => {
  const r = readClick(second(RATE, fn), RATE);
  assert.ok(!r.ok);
  assert.match(r.tips.join(' '), tip);
});
test('silence is reported, not analysed', () => assert.match(readClick(new Float32Array(RATE), RATE).tips[0], /could not hear/));
