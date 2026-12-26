// Runs the depth network on the user's photos, on their device.
import * as ort from 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/ort.wasm.min.mjs';
import { VIEW, toTensor } from './depth-input.js';
import { scanView, mergeScans, paintPanorama } from './room.js';

const MODEL = 'https://huggingface.co/Rishabh12j/depth-anything-v2-metric-indoor-small-ONNX/resolve/9997d351b740748a0e9d6fa9ccd307a2d7553732/onnx/model_quantized.onnx';
const STORE = 'clicks-depth-v1';
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
let session;

async function modelBytes() {
  const store = await caches.open(STORE).catch(() => null); // private windows may refuse storage
  const kept = await store?.match(MODEL);
  if (kept) return kept.arrayBuffer();
  const r = await fetch(MODEL);
  if (!r.ok) throw new Error('The depth network could not be downloaded. Check your connection and add the photos again.');
  const total = Number(r.headers.get('content-length')) || 27284935;
  const parts = [];
  let got = 0;
  for (const reader = r.body.getReader(); ;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value); got += value.length;
    self.postMessage({ note: { stage: 'download', part: got / total } });
  }
  const blob = new Blob(parts);
  await store?.put(MODEL, new Response(blob)).catch(() => {});
  return blob.arrayBuffer();
}

// Crop to 4:3, the shape the network gets.
function pixels(photo) {
  const { w, h } = VIEW, canvas = new OffscreenCanvas(w, h), ctx = canvas.getContext('2d');
  const scale = Math.max(w / photo.width, h / photo.height);
  ctx.drawImage(photo, (w - photo.width * scale) / 2, (h - photo.height * scale) / 2, photo.width * scale, photo.height * scale);
  return ctx.getImageData(0, 0, w, h).data;
}

async function measure({ photos, step }) {
  session ??= await ort.InferenceSession.create(await modelBytes());
  const views = [];
  for (const [i, photo] of photos.entries()) {
    self.postMessage({ note: { stage: 'measure', part: i / photos.length, photo: i + 1 } });
    const rgba = pixels(photo);
    // Typical phone main camera: 67 degrees across when held sideways, 53 when upright.
    const hfov = photo.width >= photo.height ? 67 : 53;
    const input = new ort.Tensor('float32', toTensor(rgba, 4), [1, 3, VIEW.h, VIEW.w]);
    const { predicted_depth: d } = await session.run({ pixel_values: input });
    views.push({ depth: d.data, w: VIEW.w, h: VIEW.h, yaw: i * step, hfov, rgba });
  }
  const { ring, seen, scales } = mergeScans(views.map(scanView));
  return { ring, seen: seen.filter(Boolean).length / 360, ...paintPanorama(views, scales, ring) };
}

self.onmessage = async ({ data: { id, args } }) => {
  try { self.postMessage({ id, result: await measure(args) }); } catch (error) { self.postMessage({ id, error: error.message }); }
};
