import { ALL_FORMATS, BlobSource, CanvasSink, Input } from "mediabunny";
import { canvas } from "../utils/draw";
import { FPS } from "./audio";

/**
 * A short video laid over the picture: lightning, embers, rain. When it is added, its frames are made
 * into small pictures once and kept together in one file. Any frame can then be read at once, in any
 * order, without a video decoder: a few ahead are kept, and those behind are forgotten.
 */

/** Frames read ahead and kept behind, and those at the start, kept for when it begins again. */
const AHEAD = 10;
const BEHIND = 3;
const HEAD = 6;
/** The long side of the frames; the light in them is soft, so more is not seen. */
const LONGEST = 1280;
/** Of a longer video only the start is used. */
export const OVERLAY_SECONDS = 20;
const TYPE = "application/x-overlay";

type Frame = HTMLCanvasElement | OffscreenCanvas;
const NOISE = 5;
type Colour = [number, number, number];
const contextOf = (frame: Frame) =>
  frame.getContext("2d") as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
/** The green of a green screen, or null when most of the picture is not one green. */
const greenOf = (frame: Frame): Colour | null => {
  const small = canvas(32, 18);
  const g = small.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(frame, 0, 0, 32, 18);
  const { data } = g.getImageData(0, 0, 32, 18);
  const middle = (c: number) => {
    const all = data.filter((_, i) => i % 4 === c).sort();
    return all[all.length >> 1];
  };
  const green: Colour = [middle(0), middle(1), middle(2)];
  if (green[1] < 90 || green[1] - Math.max(green[0], green[2]) < 50) return null;
  let near = 0;
  for (let i = 0; i < data.length; i += 4)
    if (Math.abs(data[i] - green[0]) + Math.abs(data[i + 1] - green[1]) + Math.abs(data[i + 2] - green[2]) < 90) near++;
  return near > (data.length / 4) * 0.6 ? green : null;
};
/** Makes the green black, and takes its part out of what is see-through, such as rain. */
const dropGreen = (frame: Frame, [r, g, b]: Colour) => {
  const ctx = contextOf(frame);
  const image = ctx.getImageData(0, 0, frame.width, frame.height);
  const { data } = image;
  const most = g - Math.max(r, b);
  for (let i = 0; i < data.length; i += 4) {
    const part = Math.max(0, Math.min(1, (data[i + 1] - Math.max(data[i], data[i + 2])) / most));
    // What is left is light; a little is taken off all three, so the noise of the green is black too.
    data[i] -= part * r + NOISE;
    data[i + 1] -= part * g + NOISE;
    data[i + 2] -= part * b + NOISE;
  }
  ctx.putImageData(image, 0, 0);
};

const jpegOf = (frame: Frame) =>
  "convertToBlob" in frame
    ? frame.convertToBlob({ type: "image/jpeg", quality: 0.88 })
    : new Promise<Blob>((resolve, reject) =>
        frame.toBlob((b) => (b ? resolve(b) : reject(new Error("No picture"))), "image/jpeg", 0.88),
      );

/** Makes the file of an overlay from a video; null when this browser cannot read it. */
export const makeOverlay = async (video: Blob, onProgress: (part: number) => void) => {
  const input = new Input({ source: new BlobSource(video), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode())) return null;
    const first = await track.getFirstTimestamp();
    const seconds = Math.min(OVERLAY_SECONDS, (await track.computeDuration()) - first);
    const count = Math.max(1, Math.floor(seconds * FPS + 1e-3));
    const k = Math.min(1, LONGEST / Math.max(track.displayWidth, track.displayHeight));
    const width = Math.max(2, Math.round(track.displayWidth * k));
    const height = Math.max(2, Math.round(track.displayHeight * k));
    const sink = new CanvasSink(track, { width, height, fit: "fill" });
    const times = Array.from({ length: count }, (_, n) => first + n / FPS + 1e-4);
    const pictures: Promise<Blob>[] = [];
    let green: Colour | null = null;
    for await (const read of sink.canvasesAtTimestamps(times)) {
      if (!read) return null;
      if (!pictures.length) green = greenOf(read.canvas);
      if (green) dropGreen(read.canvas, green);
      pictures.push(jpegOf(read.canvas));
      // Only a few wait to be made at a time.
      await pictures[pictures.length - 4];
      onProgress(pictures.length / count);
    }
    if (!pictures.length) return null;
    const made = await Promise.all(pictures);
    const sizes = new Uint32Array([made.length, ...made.map((b) => b.size)]);
    return new Blob([sizes, ...made], { type: TYPE });
  } catch {
    return null;
  } finally {
    input.dispose();
  }
};

export class OverlayClip {
  /** The frame asked for last that was not there yet: the picture is drawn again once it is. */
  missed: number | null = null;
  private kept = new Map<number, ImageBitmap>();
  private reading = new Map<number, Promise<void>>();
  private last: ImageBitmap | null = null;
  private wanted = 0;
  private closed = false;
  private failed = false;

  private constructor(
    readonly blob: Blob,
    /** Where each frame begins in the file, and where the last one ends. */
    private places: number[],
  ) {}

  /** Opens the file of an overlay; null when it is not one. */
  static async open(blob: Blob) {
    try {
      const [count] = new Uint32Array(await blob.slice(0, 4).arrayBuffer());
      const sizes = new Uint32Array(await blob.slice(4, 4 + count * 4).arrayBuffer());
      let place = 4 + count * 4;
      const places = [place, ...Array.from(sizes, (size) => (place += size))];
      if (!count || place !== blob.size) return null;
      const clip = new OverlayClip(blob, places);
      return (await clip.ready(0)) ? clip : null;
    } catch {
      return null;
    }
  }

  /** Its length, in frames of the video. */
  get frames() {
    return this.places.length - 1;
  }
  /** Frame `n`, or the last one shown while it is being read. */
  at(n: number) {
    this.want(n);
    const frame = this.kept.get(n);
    this.missed = frame || this.failed || this.closed ? null : n;
    if (frame) this.last = frame;
    return frame ?? this.last;
  }
  /** Whether the frame that was missing is here now. */
  get arrived() {
    return this.missed !== null && this.kept.has(this.missed);
  }
  /** Waits for frame `n`; false when it cannot be read. */
  async ready(n: number) {
    while (!this.kept.has(n) && !this.closed && !this.failed) {
      this.want(n);
      await this.reading.get(n);
    }
    return this.kept.has(n);
  }
  close() {
    this.closed = true;
    this.kept.clear();
    this.last = null;
  }

  /** Reads frame `n` and a few after it, round the end to the start, and forgets those no longer near. */
  private want(n: number) {
    if (this.closed || this.failed) return;
    this.wanted = n;
    for (let i = 0; i <= Math.min(AHEAD, this.frames - 1); i++) {
      const next = (n + i) % this.frames;
      if (!this.kept.has(next) && !this.reading.has(next)) this.reading.set(next, this.read(next));
    }
    for (const old of this.kept.keys()) if (!this.near(old)) this.kept.delete(old);
  }
  private near(n: number) {
    const after = (n - this.wanted + this.frames) % this.frames;
    return n < HEAD || after <= AHEAD || after >= this.frames - BEHIND;
  }
  private async read(n: number) {
    try {
      const picture = await createImageBitmap(this.blob.slice(this.places[n], this.places[n + 1], "image/jpeg"));
      if (!this.closed && this.near(n)) this.kept.set(n, picture);
    } catch {
      this.failed = true;
    }
    this.reading.delete(n);
  }
}

type WithOverlays = { overlays?: Record<string, OverlayClip> };
const clipsOf = (scene: WithOverlays) => Object.values(scene.overlays ?? {});

/** Forgets what was missing, before a picture is drawn. */
export const beginOverlays = (scene: WithOverlays) => {
  for (const clip of clipsOf(scene)) clip.missed = null;
};
/** Whether a picture drawn without one of its frames can be drawn whole now. */
export const overlaysArrived = (scene: WithOverlays) => clipsOf(scene).some((clip) => clip.arrived);

/** Draws a picture, and again if frames of its overlays had to be read first. */
export const drawWhole = async (scene: WithOverlays, draw: () => void) => {
  for (let tries = 0; tries < 5; tries++) {
    beginOverlays(scene);
    draw();
    const missing = clipsOf(scene).filter((clip) => clip.missed !== null);
    if (!missing.length) return;
    await Promise.all(missing.map((clip) => clip.ready(clip.missed!)));
  }
};

/** The same scene with its overlays opened again, for an export: the preview then never moves them. */
export const ownOverlays = async <S extends WithOverlays>(scene: S) => {
  const own: Record<string, OverlayClip> = {};
  for (const [id, { blob }] of Object.entries(scene.overlays ?? {})) {
    const clip = await OverlayClip.open(blob);
    if (!clip) throw new Error("An overlay video could not be read. Take it away, or add it again.");
    own[id] = clip;
  }
  return {
    scene: { ...scene, overlays: own },
    close: () => clipsOf({ overlays: own }).forEach((clip) => clip.close()),
  };
};
