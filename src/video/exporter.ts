import {
  AudioBufferSource,
  BufferTarget,
  CanvasSource,
  Mp4OutputFormat,
  WebMOutputFormat,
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
  /** Picture quality: the bitrate × this; 1 is the recommended one. */
  quality?: number;
  /** Frames a second of the file; the video itself moves in steps of 1/24 s, drawn in between. */
  fps?: number;
  format?: VideoFormat;
  signal: AbortSignal;
  onProgress: (done: number, total: number) => void;
};

/** Makes the MP4 inside the browser. Returns the file, or null if it was written straight to disk. */
export type VideoFormat = "mp4-avc" | "mp4-hevc" | "webm-vp9";
export const FORMATS: Record<
  VideoFormat,
  { name: string; note: string; ext: string; codec: "avc" | "hevc" | "vp9"; mime: string; thrift: number }
> = {
  "mp4-avc": {
    name: "MP4 · H.264",
    note: "Plays everywhere; best for YouTube",
    ext: "mp4",
    codec: "avc",
    mime: "video/mp4",
    thrift: 1,
  },
  "mp4-hevc": {
    name: "MP4 · HEVC (H.265)",
    note: "Smaller file, same picture; newer players",
    ext: "mp4",
    codec: "hevc",
    mime: "video/mp4",
    thrift: 0.7,
  },
  "webm-vp9": {
    name: "WebM · VP9",
    note: "Open format for the web",
    ext: "webm",
    codec: "vp9",
    mime: "video/webm",
    thrift: 0.75,
  },
};
/** More frames a second need more bits for the same picture. */
export const fpsBits = (fps: number) => (fps > 30 ? 1.5 : fps > 25 ? 1.15 : 1);
/** Bits per second of the picture at a size, before the quality setting. */
export const videoBitrate = (height: number) => (height === 1440 ? 7_000_000 : height === 1080 ? 4_000_000 : 2_200_000);
export const AUDIO_BITRATE = 192_000;

export const exportVideo = async ({
  scene,
  height,
  from,
  to,
  fade,
  file,
  quality = 1,
  fps = FPS,
  format = "mp4-avc",
  signal,
  onProgress,
}: ExportOptions) => {
  if (!("VideoEncoder" in window)) {
    throw new Error("This browser cannot make videos. Please use a recent Chrome or Edge on a computer.");
  }
  const scale = height / 1080;
  const canvas = document.createElement("canvas");
  const { w, h } = sizeOf(scene.settings);
  const size = { width: Math.round(w * scale), height: Math.round(h * scale) };
  const renderer = new Renderer(canvas, scale);
  renderer.draw(scene, from);

  const kind = FORMATS[format];
  const webm = kind.ext === "webm";
  const videoCodec = await getFirstEncodableVideoCodec([kind.codec], size);
  if (!videoCodec) {
    throw new Error(`This browser cannot make ${kind.name} at this size. Choose MP4 · H.264, or a smaller size.`);
  }
  if (!(await canEncodeAudio("aac", { numberOfChannels: 2, sampleRate: RATE }))) {
    // Firefox and some Linux browsers have no AAC encoder of their own.
    await import("@mediabunny/aac-encoder").then((m) => m.registerAacEncoder()).catch(() => undefined);
  }
  const audioCodec = await getFirstEncodableAudioCodec(webm ? ["opus"] : ["aac", "opus"], {
    numberOfChannels: 2,
    sampleRate: RATE,
  });
  if (!audioCodec) {
    throw new Error("This browser cannot make MP4 files. Please use a recent Chrome or Edge on a computer.");
  }

  const writable = await file?.createWritable();
  const memory = new BufferTarget();
  const output = new Output({
    format: webm ? new WebMOutputFormat() : new Mp4OutputFormat({ fastStart: writable ? false : "in-memory" }),
    target: writable ? new StreamTarget(writable as never, { chunked: true }) : memory,
  });
  const video = new CanvasSource(canvas, {
    codec: videoCodec,
    bitrate: Math.round(videoBitrate(height) * quality * kind.thrift * fpsBits(fps)),
    keyFrameInterval: 4,
  });
  const audio = new AudioBufferSource({ codec: audioCodec, bitrate: AUDIO_BITRATE });
  output.addVideoTrack(video, { frameRate: fps });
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
        // The file's own frames in this second: at 24 fps one for each frame of the video,
        // at other rates the moments in between, so the movement stays smooth.
        const first = Math.ceil(((f - from) * fps) / FPS - 1e-9);
        const after = Math.ceil(((stop - from) * fps) / FPS - 1e-9);
        for (let n = first; n < after; n++) {
          signal.throwIfAborted();
          renderer.draw(scene, from + (n * FPS) / fps);
          await video.add(n / fps, 1 / fps);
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
