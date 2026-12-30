/**
 * The main object of a photo as a PNG with a see-through background, made inside the browser.
 * Null when the photo is see-through already. Fails with "nothing" when no object stands out.
 */
export const objectOnly = async (photo: Blob): Promise<Blob | null> => {
  const full = await createImageBitmap(photo);
  const k = Math.min(1, 1800 / Math.max(full.width, full.height));
  const bitmap =
    k === 1 ? full : await createImageBitmap(full, { resizeWidth: Math.round(full.width * k), resizeQuality: "high" });
  // A new worker each time: the model's memory is given back when it is done.
  const worker = new Worker(new URL("./cutout.worker.ts", import.meta.url), { type: "module" });
  try {
    return await new Promise<Blob | null>((done, fail) => {
      worker.onmessage = ({ data }: MessageEvent<{ blob?: Blob | null; error?: string }>) =>
        data.error ? fail(new Error(data.error)) : done(data.blob ?? null);
      worker.onerror = (event) => fail(new Error(event.message || "the cut-out could not start"));
      worker.postMessage({ photo: bitmap, model: new URL("./models/u2netp.onnx", document.baseURI).href }, [bitmap]);
    });
  } finally {
    worker.terminate();
  }
};
