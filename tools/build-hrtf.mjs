// Packs the MIT KEMAR "compact" ear responses (horizontal plane) into data/hrtf.bin.
// Usage: node tools/build-hrtf.mjs <folder with elev0/*.wav>
// Layout: Int16 LE, [37 azimuths 0..180 step 5][left, right][128 samples] at 44.1 kHz.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2];
if (!dir) throw new Error('Pass the folder that holds elev0/');
const TAPS = 128;
const out = new Int16Array(37 * 2 * TAPS);
for (let a = 0; a < 37; a++) {
  const file = join(dir, 'elev0', `H0e${String(a * 5).padStart(3, '0')}a.wav`);
  const wav = readFileSync(file);
  if (wav.readUInt32LE(24) !== 44100 || wav.readUInt16LE(22) !== 2) throw new Error(`Unexpected format: ${file}`);
  const start = wav.indexOf('data') + 8;
  for (let i = 0; i < TAPS; i++) {
    out[(a * 2) * TAPS + i] = wav.readInt16LE(start + i * 4);
    out[(a * 2 + 1) * TAPS + i] = wav.readInt16LE(start + i * 4 + 2);
  }
}
writeFileSync(new URL('../data/hrtf.bin', import.meta.url), Buffer.from(out.buffer));
console.log('data/hrtf.bin', out.byteLength, 'bytes');
