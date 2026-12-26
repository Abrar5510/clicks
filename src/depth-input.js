// The picture size and scaling the depth network expects. Shared by the browser and the tools.
export const VIEW = { w: 518, h: 392 }; // multiples of 14, 4:3
const MEAN = [0.485, 0.456, 0.406], STD = [0.229, 0.224, 0.225];

export function toTensor(pixels, channels) {
  const n = VIEW.w * VIEW.h;
  if (pixels.length !== n * channels) throw new Error('Picture is the wrong size for the depth network');
  const out = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) out[c * n + i] = (pixels[i * channels + c] / 255 - MEAN[c]) / STD[c];
  return out;
}
