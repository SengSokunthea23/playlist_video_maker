import {
  AudioBufferSource,
  BufferTarget,
  CanvasSource,
  Mp4OutputFormat,
  Output,
  StreamTarget,
  canEncodeAudio,
  getFirstEncodableAudioCodec,
  getFirstEncodableVideoCodec,
} from "mediabunny";
import { FPS, decode, plain, songGain } from "./audio";
import { Renderer, type Scene, sizeOf, totalFrames } from "./renderer";

const RATE = 48000; // divides evenly by 24 fps, so sound and picture never drift

export type ExportOptions = {
  scene: Scene;
  height: 1440 | 1080 | 720;
  /** Frame range, for short test clips. */
  from: number;
  to: number;
  /** Fades the sound in and out, for a part cut from the middle of a song. */
  fade?: boolean;
  /** Writes straight to disk when the browser allows it; otherwise the file is kept in memory. */
  file?: FileSystemFileHandle;
  signal: AbortSignal;
  onProgress: (done: number, total: number) => void;
};

/** Makes the MP4 inside the browser. Returns the file, or null if it was written straight to disk. */
export const exportVideo = async ({ scene, height, from, to, fade, file, signal, onProgress }: ExportOptions) => {
  if (!("VideoEncoder" in window)) {
    throw new Error("This browser cannot make videos. Please use a recent Chrome or Edge on a computer.");
  }
  const scale = height / 1080;
  const canvas = document.createElement("canvas");
  const { w, h } = sizeOf(scene.settings);
  const size = { width: Math.round(w * scale), height: Math.round(h * scale) };
  const renderer = new Renderer(canvas, scale);
  renderer.draw(scene, from);

  const videoCodec = await getFirstEncodableVideoCodec(["avc", "hevc", "vp9", "av1"], size);
  if (!(await canEncodeAudio("aac", { numberOfChannels: 2, sampleRate: RATE }))) {
    // Firefox and some Linux browsers have no AAC encoder of their own.
    await import("@mediabunny/aac-encoder").then((m) => m.registerAacEncoder()).catch(() => undefined);
  }
  const audioCodec = await getFirstEncodableAudioCodec(["aac", "opus"], { numberOfChannels: 2, sampleRate: RATE });
  if (!videoCodec || !audioCodec) {
    throw new Error("This browser cannot make MP4 files. Please use a recent Chrome or Edge on a computer.");
  }

  const writable = await file?.createWritable();
  const memory = new BufferTarget();
  const output = new Output({
    format: new Mp4OutputFormat({ fastStart: writable ? false : "in-memory" }),
    target: writable ? new StreamTarget(writable as never, { chunked: true }) : memory,
  });
  const video = new CanvasSource(canvas, {
    codec: videoCodec,
    bitrate: height === 1440 ? 7_000_000 : height === 1080 ? 4_000_000 : 2_200_000,
    keyFrameInterval: 4,
  });
  const audio = new AudioBufferSource({ codec: audioCodec, bitrate: 192_000 });
  output.addVideoTrack(video, { frameRate: FPS });
  output.addAudioTrack(audio);

  const make = async () => {
    await output.start();
    const last = Math.min(to, totalFrames(scene.songs));
    let start = 0;
    // Pieces cut from one long file share it: it is decoded once.
    let decoded = null as { blob: Blob; sound: AudioBuffer } | null;
    for (const song of scene.songs) {
      const songStart = start;
      const songEnd = start + song.frames;
      start = songEnd;
      if (songEnd <= from || songStart >= last) continue;
      if (decoded?.blob !== song.blob) decoded = { blob: song.blob, sound: await decode(song.blob, RATE) };
      const { sound } = decoded;
      const base = Math.round((song.start ?? 0) * RATE);
      const end = Math.min(last, songEnd);
      for (let f = Math.max(from, songStart); f < end; f += FPS) {
        const stop = Math.min(end, f + FPS);
        const perFrame = RATE / FPS;
        const piece = new AudioBuffer({ length: (stop - f) * perFrame, numberOfChannels: 2, sampleRate: RATE });
        const offset = base + (f - songStart) * perFrame;
        for (const channel of [0, 1]) {
          const data = sound.getChannelData(Math.min(channel, sound.numberOfChannels - 1));
          const part = data.slice(offset, offset + piece.length);
          if (!plain(song)) {
            // The song's own volume and fades, as the preview plays them.
            const at = (f - songStart) * perFrame;
            for (let i = 0; i < part.length; i++)
              part[i] = Math.max(-1, Math.min(1, part[i] * songGain(song, (at + i) / RATE)));
          }
          if (fade) {
            const [fadeIn, fadeOut] = [0.25 * RATE, Math.min(1.5 * RATE, ((last - from) * perFrame) / 3)];
            const before = (f - from) * perFrame;
            const left = (last - f) * perFrame;
            for (let i = 0; i < part.length; i++) part[i] *= Math.min(1, (before + i) / fadeIn, (left - i) / fadeOut);
          }
          piece.copyToChannel(part, channel);
        }
        await audio.add(piece);
        for (let frame = f; frame < stop; frame++) {
          signal.throwIfAborted();
          renderer.draw(scene, frame);
          await video.add((frame - from) / FPS, 1 / FPS);
        }
        onProgress(stop - from, last - from);
        await new Promise<void>((resolve) => {
          const { port1, port2 } = new MessageChannel(); // unlike a timer, not slowed down in background tabs
          port1.onmessage = () => {
            port1.close();
            resolve();
          };
          port2.postMessage(0);
        });
      }
    }
    await output.finalize();
  };
  // Stop must work at any moment, also while the browser's encoder is busy, stuck or finishing the file.
  let onStop = () => {};
  const stopped = new Promise<never>((_, reject) => {
    onStop = () => reject(signal.reason);
    signal.addEventListener("abort", onStop);
  });
  try {
    signal.throwIfAborted();
    await Promise.race([make(), stopped]);
  } catch (error) {
    // Cleaning up waits for the encoder, so after Stop it goes on in the background.
    const cleanup = output.cancel().catch(() => undefined);
    if (!signal.aborted) await cleanup;
    throw error;
  } finally {
    signal.removeEventListener("abort", onStop);
  }
  return writable ? null : new Blob([memory.buffer!], { type: "video/mp4" });
};
