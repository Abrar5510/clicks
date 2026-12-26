// Turns 360-degree room photos into the sample rooms, with the same model and code the app runs.
// Usage: node tools/build-rooms.mjs <panorama folder> <model.onnx> [room ids...]
// Writes data/rooms/<id>.json (ring, walls, openings), <id>.jpg (photo) and <id>-depth.png.
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { scanView, mergeScans, planFromRing } from '../src/room.js';
import { VIEW, toTensor } from '../src/depth-input.js';

const require = createRequire(import.meta.url);
const sharp = require('sharp'), ort = require('onnxruntime-node');
const [photos, modelPath, ...only] = process.argv.slice(2);
if (!modelPath) throw new Error('Usage: build-rooms.mjs <panorama folder> <model.onnx> [ids]');
const ROOMS = {
  small_empty_house: 'Empty house', lebombo: 'Sunny flat', photo_studio_loft_hall: 'Old loft',
};
const DEG = Math.PI / 180, HFOV = 75, STEP = 30, PW = 2048, PH = 1024, DW = 1024, DH = 512, MAX_M = 12;
const session = await ort.InferenceSession.create(modelPath);
const out = new URL('../data/rooms/', import.meta.url).pathname;
mkdirSync(out, { recursive: true });

// A flat photo taken from inside the panorama.
function lookAt(pano, yaw) {
  const { w, h } = VIEW, f = w / 2 / Math.tan(HFOV / 2 * DEG);
  const rgb = new Uint8Array(w * h * 3);
  for (let v = 0; v < h; v++) for (let u = 0; u < w; u++) {
    const x = (u + 0.5 - w / 2) / f, y = (v + 0.5 - h / 2) / f;
    const az = Math.atan(x) / DEG + yaw, el = Math.atan2(-y, Math.hypot(x, 1)) / DEG;
    const px = Math.floor((((az / 360) % 1) + 1) % 1 * PW), py = Math.min(PH - 1, Math.floor((0.5 - el / 180) * PH));
    for (let c = 0; c < 3; c++) rgb[(v * w + u) * 3 + c] = pano[(py * PW + px) * 3 + c];
  }
  return rgb;
}

// Distance for every pixel of the panorama, taken from the view that looks at it most directly.
function depthPanorama(views, scales) {
  const { w, h } = VIEW, f = w / 2 / Math.tan(HFOV / 2 * DEG);
  const img = new Uint8Array(DW * DH);
  for (let py = 0; py < DH; py++) for (let px = 0; px < DW; px++) {
    const az = (px + 0.5) / DW * 360, el = (0.5 - (py + 0.5) / DH) * 180;
    const i = Math.round(az / STEP) % views.length;
    const off = ((az - views[i].yaw + 540) % 360 - 180) * DEG;
    const x = Math.tan(off), y = -Math.tan(el * DEG) * Math.hypot(x, 1);
    const u = Math.floor(x * f + w / 2), v = Math.min(h - 1, Math.max(0, Math.floor(y * f + h / 2)));
    const outside = Math.abs(y * f) > h / 2;
    // Above and below the photos, continue the ceiling or floor plane.
    const z = views[i].depth[v * w + u] * scales[i];
    const edge = z * Math.hypot(x, (v + 0.5 - h / 2) / f, 1);
    const r = outside ? Math.abs(z * (v + 0.5 - h / 2) / f / Math.sin(el * DEG)) : edge;
    img[py * DW + px] = Math.round(Math.min(1, r / MAX_M) * 255);
  }
  return img;
}

for (const [id, name] of Object.entries(ROOMS).filter(([id]) => !only.length || only.includes(id))) {
  const photo = sharp(join(photos, `${id}.jpg`)).resize(PW, PH).removeAlpha();
  const pano = await photo.clone().raw().toBuffer();
  const views = [];
  for (let yaw = 0; yaw < 360; yaw += STEP) {
    const input = new ort.Tensor('float32', toTensor(lookAt(pano, yaw), 3), [1, 3, VIEW.h, VIEW.w]);
    const { predicted_depth: d } = await session.run({ pixel_values: input });
    views.push({ depth: d.data, w: VIEW.w, h: VIEW.h, yaw, hfov: HFOV });
  }
  const { ring, scales } = mergeScans(views.map(scanView));
  const { walls, openings } = planFromRing(ring);
  const round = x => Math.round(x * 100) / 100;
  const tidy = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, round(v)]));
  writeFileSync(join(out, `${id}.json`), JSON.stringify({ id, name, credit: 'Photo: Poly Haven (CC0)', maxMetres: MAX_M,
    ring: ring.map(round), walls: walls.map(tidy), openings: openings.map(tidy) }));
  await photo.clone().jpeg({ quality: 78 }).toFile(join(out, `${id}.jpg`));
  await sharp(depthPanorama(views, scales), { raw: { width: DW, height: DH, channels: 1 } }).png().toFile(join(out, `${id}-depth.png`));
  console.log(name, '| scales', scales.map(s => s.toFixed(2)).join(' '), '\n  walls', walls.length,
    '| openings', openings.map(o => `${o.az.toFixed(0)} deg, ${o.width.toFixed(1)} m wide, ${o.beyond.toFixed(1)} m beyond`).join('; ') || 'none');
}
