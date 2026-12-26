// Echo engine: walls + a click + the way you face -> what your two ears would hear.
// Pure functions, no browser APIs. The app, the tests and the demo video all use this file.
//
// Coordinates: metres, you at (0, 0). Azimuth in degrees, clockwise, 0 = the room's "north" (+y).
// Walls are vertical: { x1, y1, x2, y2 }.

export const RATE = 44100;
export const SOUND_SPEED = 343;
export const BINS = 72;                 // directions kept apart, 5 degrees each
const BIN_DEG = 360 / BINS;
const TAPS = 128;                       // KEMAR ear response length
const PATCH = 0.02;                     // metres: finer than 1/4 wavelength at 4 kHz
const FLOOR = -1.5, CEILING = 1.0;      // relative to the mouth
const NEAREST = 0.4, FARTHEST = 12;     // metres
const OWN_CLICK = 4.2;                  // your click at your own ear, relative to 1 m in front of you
const OWN_CLICK_PEAK = 0.4;             // where that lands in the output

// Practice starts exaggerated and ends at the real thing. Three things fade together:
// stretch (how much later echoes arrive), boost (dB louder than real) and
// beam (degrees: a torch at first, a real mouth's wide spread at the end).
export const LEVELS = [
  { name: 'Slowed 4x, loud, narrow beam', stretch: 4, boost: 18, beam: 30 },
  { name: 'Slowed 3x, loud, narrow beam', stretch: 3, boost: 14, beam: 40 },
  { name: 'Slowed 2x, a little loud', stretch: 2, boost: 10, beam: 60 },
  { name: 'Slowed 1.5x', stretch: 1.5, boost: 5, beam: 100 },
  { name: 'Real speed, loudness and beam', stretch: 1, boost: 0, beam: Infinity },
];

export const wrap = deg => ((deg % 360) + 360) % 360;
export const signed = deg => { const d = wrap(deg); return d > 180 ? d - 360 : d; };

// A mouth click as Thaler et al. (2017) describe expert clicks: about 3 ms, tones under a
// fast decay, most energy at 2-4 kHz and a little near 10 kHz.
export function modelClick() {
  const tones = [[2600, 1, 0.9e-3], [3500, 0.7, 0.7e-3], [10000, 0.12, 0.4e-3]];
  const n = Math.round(0.006 * RATE);
  const raw = Float32Array.from({ length: n }, (_, i) => {
    const t = i / RATE;
    const attack = 1 - Math.exp(-t / 0.15e-3);
    return attack * tones.reduce((s, [f, a, tau]) => s + a * Math.exp(-t / tau) * Math.sin(2 * Math.PI * f * t), 0);
  });
  return normalise(raw);
}

export function normalise(x) {
  const peak = x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  return peak > 0 ? x.map(v => v / peak) : x;
}

export function loadHrtf(arrayBuffer) {
  const ints = new Int16Array(arrayBuffer);
  if (ints.length !== 37 * 2 * TAPS) throw new Error('hrtf.bin has the wrong size');
  return Float32Array.from(ints, v => v / 32768);
}

// Ear response for a sound `rel` degrees to the right of your nose, blended between measurements.
function earResponse(hrtf, rel) {
  const d = signed(rel);
  const a = Math.abs(d) / 5;
  const lo = Math.min(36, Math.floor(a)), hi = Math.min(36, lo + 1), f = a - lo;
  const ear = side => {
    const at = i => (i * 2 + side) * TAPS;
    return Float32Array.from({ length: TAPS }, (_, i) => hrtf[at(lo) + i] * (1 - f) + hrtf[at(hi) + i] * f);
  };
  // Measured on the right side only; the head is symmetrical, so swap ears for the left.
  return d >= 0 ? { left: ear(0), right: ear(1) } : { left: ear(1), right: ear(0) };
}

// Clicks leave the mouth evenly within about 30 degrees of straight ahead, then fade.
export function mouthGain(rel) {
  const d = Math.abs(signed(rel));
  if (d <= 30) return 1;
  return 0.25 + 0.75 * (1 + Math.cos((d - 30) * Math.PI / 150)) / 2;
}

// Kirchhoff approximation: every small patch of wall sends back a bit of the click. Summed,
// flat walls give a crisp echo, wall edges give a faint one and openings give almost none.
// Returns one impulse response per 5-degree direction; turning your head just re-weights them.
export function wallEchoes(walls, stretch = 1) {
  const perMetre = 2 * stretch * RATE / SOUND_SPEED;
  const length = Math.ceil(FARTHEST * perMetre) + 2;
  const sums = Array.from({ length: BINS }, () => new Float32Array(length));
  const zSteps = Math.round((CEILING - FLOOR) / PATCH);
  for (const { x1, y1, x2, y2 } of walls) {
    const len = Math.hypot(x2 - x1, y2 - y1);
    if (len < 1e-6) continue;
    const steps = Math.max(1, Math.round(len / PATCH));
    const area = (len / steps) * PATCH;
    const offset = Math.abs(x1 * y2 - x2 * y1) / len; // your distance to the wall's line
    for (let i = 0; i < steps; i++) {
      const f = (i + 0.5) / steps;
      const x = x1 + (x2 - x1) * f, y = y1 + (y2 - y1) * f;
      const flat2 = Math.max(x * x + y * y, NEAREST * NEAREST);
      const az = wrap(Math.atan2(x, y) * 180 / Math.PI) / BIN_DEG;
      const b0 = Math.floor(az) % BINS, b1 = (b0 + 1) % BINS, bf = az - Math.floor(az);
      for (let k = 0; k < zSteps; k++) {
        const z = FLOOR + (k + 0.5) * PATCH;
        const r2 = flat2 + z * z, r = Math.sqrt(r2);
        if (r >= FARTHEST) continue;
        const w = (offset / r) * area / (2 * Math.PI * SOUND_SPEED * r2);
        const t = r * perMetre, n = Math.floor(t), tf = t - n;
        sums[b0][n] += w * (1 - bf) * (1 - tf); sums[b0][n + 1] += w * (1 - bf) * tf;
        sums[b1][n] += w * bf * (1 - tf); sums[b1][n + 1] += w * bf * tf;
      }
    }
  }
  const scale = stretch * RATE;
  return sums.map(s => s.map((v, i) => (v - (i ? s[i - 1] : 0)) * scale));
}

function convolveInto(out, x, h, gain) {
  for (let i = 0; i < x.length; i++) {
    const v = x[i] * gain;
    if (v === 0) continue;
    for (let j = 0; j < h.length; j++) out[i + j] += v * h[j];
  }
}

// What you hear after one click while facing `heading`. Echo only (no direct click), per ear.
export function hearEchoes(echoes, hrtf, heading, click, beam = Infinity) {
  const n = echoes[0].length + TAPS;
  const left = new Float32Array(n), right = new Float32Array(n);
  echoes.forEach((ir, k) => {
    const rel = k * BIN_DEG - heading;
    const ear = earResponse(hrtf, rel);
    const gain = mouthGain(rel) * Math.exp(-0.5 * (signed(rel) / beam) ** 2);
    if (gain < 1e-4) return;
    convolveInto(left, ir, ear.left, gain);
    convolveInto(right, ir, ear.right, gain);
  });
  const wet = { left: new Float32Array(n + click.length), right: new Float32Array(n + click.length) };
  convolveInto(wet.left, left, click, 1);
  convolveInto(wet.right, right, click, 1);
  return wet;
}

// Your own click plus its echoes, ready to play. The gain never depends on the heading,
// so loudness stays an honest clue when you compare two directions.
export function render({ echoes, hrtf, heading, click, level }) {
  const wet = hearEchoes(echoes, hrtf, heading, click, level.beam);
  const wetGain = OWN_CLICK_PEAK / OWN_CLICK * 10 ** (level.boost / 20);
  const mix = side => side.map((v, i) => Math.tanh(v * wetGain + (i < click.length ? click[i] * OWN_CLICK_PEAK : 0)));
  return { left: mix(wet.left), right: mix(wet.right) };
}

export const energy = x => x.reduce((s, v) => s + v * v, 0);
export const decibels = ratio => 10 * Math.log10(Math.max(ratio, 1e-12));

