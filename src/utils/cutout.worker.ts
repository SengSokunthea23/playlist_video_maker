import * as ort from "onnxruntime-web/wasm";
import wasm from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";

/**
 * Finds the main object of a photo and makes everything round it see-through, off the page's own
 * thread. The model is U²-Net-p (Apache 2.0); it comes with the site and runs here, so the photo
 * is never sent anywhere.
 */

const SIDE = 320;
const MEAN = [0.485, 0.456, 0.406];
const SPREAD = [0.229, 0.224, 0.225];
const clamp = (n: number) => Math.min(1, Math.max(0, n));

/** The mean of the pixels up to `r` away from each one. */
const boxMean = (from: Float32Array, w: number, h: number, r: number) => {
  const mid = new Float32Array(from.length);
  const out = new Float32Array(from.length);
  for (let y = 0; y < h; y++) {
    let sum = 0;
    const row = y * w;
    for (let x = 0; x < Math.min(r, w); x++) sum += from[row + x];
    for (let x = 0; x < w; x++) {
      if (x + r < w) sum += from[row + x + r];
      if (x - r - 1 >= 0) sum -= from[row + x - r - 1];
      mid[row + x] = sum / (Math.min(w - 1, x + r) - Math.max(0, x - r) + 1);
    }
  }
  const sums = new Float64Array(w);
  for (let y = 0; y < Math.min(r, h); y++) for (let x = 0; x < w; x++) sums[x] += mid[y * w + x];
  for (let y = 0; y < h; y++) {
    const rows = Math.min(h - 1, y + r) - Math.max(0, y - r) + 1;
    for (let x = 0; x < w; x++) {
      if (y + r < h) sums[x] += mid[(y + r) * w + x];
      if (y - r - 1 >= 0) sums[x] -= mid[(y - r - 1) * w + x];
      out[y * w + x] = sums[x] / rows;
    }
  }
  return out;
};

/** Pulls the soft edge of the small mask onto the real edge in the photo (a guided filter). */
const refine = (mask: Float32Array, grey: Float32Array, w: number, h: number, r: number) => {
  const times = (a: Float32Array, b: Float32Array) => a.map((v, i) => v * b[i]);
  const meanI = boxMean(grey, w, h, r);
  const meanP = boxMean(mask, w, h, r);
  const a = boxMean(times(grey, mask), w, h, r);
  const variance = boxMean(times(grey, grey), w, h, r);
  const b = new Float32Array(mask.length);
  for (let i = 0; i < a.length; i++) {
    a[i] = (a[i] - meanI[i] * meanP[i]) / (variance[i] - meanI[i] ** 2 + 0.0004);
    b[i] = meanP[i] - a[i] * meanI[i];
  }
  const meanA = boxMean(a, w, h, r);
  const meanB = boxMean(b, w, h, r);
  return meanA.map((v, i) => v * grey[i] + meanB[i]);
};

/** Takes away the specks: parts far smaller than the largest one. Returns how much of it is left, 0–1. */
const dropSpecks = (mask: Float32Array) => {
  const part = new Int32Array(mask.length);
  const sizes = [0];
  const queue = new Int32Array(mask.length);
  for (let start = 0; start < mask.length; start++) {
    if (part[start] || mask[start] < 0.2) continue;
    const id = sizes.length;
    let end = 0;
    queue[end++] = start;
    part[start] = id;
    for (let i = 0; i < end; i++) {
      const at = queue[i];
      const x = at % SIDE;
      for (const next of [x > 0 ? at - 1 : -1, x < SIDE - 1 ? at + 1 : -1, at - SIDE, at + SIDE])
        if (next >= 0 && next < mask.length && !part[next] && mask[next] >= 0.2) {
          part[next] = id;
          queue[end++] = next;
        }
    }
    sizes.push(end);
  }
  const largest = Math.max(...sizes);
  let left = 0;
  for (let i = 0; i < mask.length; i++) {
    if (sizes[part[i]] < largest * 0.08) mask[i] = 0;
    left += mask[i] > 0.5 ? 1 : 0;
  }
  return left / mask.length;
};

const cutOut = async (photo: ImageBitmap, model: string) => {
  const { width: w, height: h } = photo;
  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(photo, 0, 0);
  const image = ctx.getImageData(0, 0, w, h);
  const { data } = image;
  let clear = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] < 20) clear++;
  // See-through already: there is nothing to take away.
  if (clear > w * h * 0.02) return null;

  const small = new OffscreenCanvas(SIDE, SIDE);
  const s = small.getContext("2d", { willReadFrequently: true })!;
  s.imageSmoothingQuality = "high";
  s.drawImage(photo, 0, 0, SIDE, SIDE);
  const seen = s.getImageData(0, 0, SIDE, SIDE);
  const input = new Float32Array(3 * SIDE * SIDE);
  for (let i = 0; i < SIDE * SIDE; i++)
    for (let c = 0; c < 3; c++) input[c * SIDE * SIDE + i] = (seen.data[i * 4 + c] / 255 - MEAN[c]) / SPREAD[c];
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmPaths = { wasm };
  const session = await ort.InferenceSession.create(model, { executionProviders: ["wasm"] });
  const result = await session.run({ [session.inputNames[0]]: new ort.Tensor("float32", input, [1, 3, SIDE, SIDE]) });
  const mask = Float32Array.from(result[session.outputNames[0]].data as Float32Array);
  let [low, high] = [1, 0];
  for (const v of mask) {
    if (v < low) low = v;
    if (v > high) high = v;
  }
  if (high < 0.3) throw new Error("nothing");
  for (let i = 0; i < mask.length; i++) mask[i] = (mask[i] - low) / (high - low || 1);
  if (dropSpecks(mask) < 0.01) throw new Error("nothing");

  // Back to the photo's size, then onto its edges.
  for (let i = 0; i < mask.length; i++) seen.data[i * 4 + 3] = 255 * mask[i];
  s.putImageData(seen, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(small, 0, 0, w, h);
  const large = ctx.getImageData(0, 0, w, h).data;
  const soft = new Float32Array(w * h);
  const grey = new Float32Array(w * h);
  for (let i = 0; i < soft.length; i++) {
    soft[i] = large[i * 4 + 3] / 255;
    grey[i] = (0.3 * data[i * 4] + 0.59 * data[i * 4 + 1] + 0.11 * data[i * 4 + 2]) / 255;
  }
  const fine = refine(soft, grey, w, h, Math.max(2, Math.round((Math.max(w, h) / SIDE) * 2)));
  for (let i = 0; i < fine.length; i++) {
    // A little inside the edge, so no line of the old background is left round the object.
    const t = clamp((fine[i] - 0.4) / 0.5);
    data[i * 4 + 3] = 255 * t * t * (3 - 2 * t);
  }
  ctx.putImageData(image, 0, 0);
  return canvas.convertToBlob({ type: "image/png" });
};

self.onmessage = ({ data }: MessageEvent<{ photo: ImageBitmap; model: string }>) => {
  cutOut(data.photo, data.model).then(
    (blob) => self.postMessage({ blob }),
    (error) => self.postMessage({ error: error instanceof Error ? error.message : String(error) }),
  );
};
