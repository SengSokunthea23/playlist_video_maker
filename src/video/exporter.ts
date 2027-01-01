import {
  AudioBufferSource,
  BufferTarget,
  CanvasSource,
  MovOutputFormat,
  Mp4OutputFormat,
  WavOutputFormat,
  WebMOutputFormat,
  Output,
  StreamTarget,
  canEncodeAudio,
  getFirstEncodableAudioCodec,
  getFirstEncodableVideoCodec,
} from "mediabunny";
import { FPS, decode, plain, songGain } from "./audio";
import { drawWhole, ownOverlays } from "./overlay";
import { Renderer, type Scene, sizeOf, totalFrames } from "./renderer";

const RATE = 48000; // divides evenly by 24 fps, so sound and picture never drift

export type Height = 2160 | 1440 | 1080 | 720 | 480;
export type Codec = "avc" | "hevc" | "vp9" | "av1";
export type Container = "mp4" | "mov" | "webm";
export type SoundFormat = "m4a" | "wav";

export const CODECS: Record<Codec, { name: string; note: string; thrift: number }> = {
  avc: { name: "H.264", note: "Plays everywhere; best for YouTube", thrift: 1 },
  hevc: { name: "HEVC (H.265)", note: "Smaller file, same picture; newer players", thrift: 0.7 },
  vp9: { name: "VP9", note: "Open format for the web", thrift: 0.75 },
  av1: { name: "AV1", note: "Smallest file; slow to make, newest players", thrift: 0.6 },
};
/** The codecs each kind of file can hold. */
export const CONTAINERS: Record<Container, { mime: string; codecs: Codec[] }> = {
  mp4: { mime: "video/mp4", codecs: ["avc", "hevc", "av1", "vp9"] },
  mov: { mime: "video/quicktime", codecs: ["avc", "hevc"] },
  webm: { mime: "video/webm", codecs: ["vp9", "av1"] },
};

type Span = {
  scene: Scene;
  /** Frame range, for short test clips. */
  from: number;
  to: number;
  /** Fades the sound in and out, for a part cut from the middle of a song. */
  fade?: boolean;
  /** Writes straight to disk when the browser allows it; otherwise the file is kept in memory. */
  file?: FileSystemFileHandle;
  signal: AbortSignal;
  /** True while the page is used for something else: it then gets a turn after every frame, not every second. */
  sharing?: () => boolean;
  onProgress: (done: number, total: number) => void;
};

export type ExportOptions = Span & {
  height: Height;
  /** Bits per second of the picture. */
  bitrate: number;
  /** Frames a second of the file; the video itself moves in steps of 1/24 s, drawn in between. */
  fps?: number;
  codec?: Codec;
  container?: Container;
  /** How much of the finishing is done, 0–1, once every frame is drawn. */
  onFinishing?: (part: number) => void;
};

/** The long side of the picture, always even, as encoders need: 854 at 480p, where 16:9 gives 853⅓. */
export const longSide = (height: Height) => Math.round((height * 8) / 9) * 2;
/** More frames a second need more bits for the same picture. */
export const fpsBits = (fps: number) => (fps > 30 ? 1.5 : fps > 25 ? 1.15 : 1);
/** The recommended bits per second of an H.264 picture at a size, at 24 fps. */
export const videoBitrate = (height: Height) =>
  ({ 2160: 16_000_000, 1440: 8_000_000, 1080: 4_000_000, 720: 2_200_000, 480: 1_200_000 })[height];
export const AUDIO_BITRATE = 192_000;
/** WAV is not compressed: 2 channels of 16 bits. */
export const WAV_BITRATE = RATE * 2 * 16;

const nextTurn = () =>
  new Promise<void>((resolve) => {
    const { port1, port2 } = new MessageChannel(); // unlike a timer, not slowed down in background tabs
    port1.onmessage = () => {
      port1.close();
      resolve();
    };
    port2.postMessage(0);
  });

/** The sound of the frames from `from` to `to`, one second at a time, as the preview plays it. */
async function* soundOf(scene: Scene, from: number, to: number, fade?: boolean) {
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
      yield { piece, f, stop, last };
    }
  }
}

/** Firefox and some Linux browsers have no AAC encoder of their own. */
const addAac = async () => {
  if (!(await canEncodeAudio("aac", { numberOfChannels: 2, sampleRate: RATE }))) {
    await import("@mediabunny/aac-encoder").then((m) => m.registerAacEncoder()).catch(() => undefined);
  }
};

/** Runs the making of a file; Stop works at any moment, also while the encoder is busy or stuck. */
const stoppable = async (output: Output, signal: AbortSignal, make: () => Promise<void>) => {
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
};

/** Makes the sound alone, as its own file. Returns it, or null if it was written straight to disk. */
export const exportSound = async ({
  scene,
  from,
  to,
  fade,
  file,
  format,
  signal,
  onProgress,
}: Span & { format: SoundFormat }) => {
  const wav = format === "wav";
  if (!wav) await addAac();
  const writable = await file?.createWritable();
  const memory = new BufferTarget();
  const output = new Output({
    format: wav ? new WavOutputFormat() : new Mp4OutputFormat({ fastStart: writable ? false : "in-memory" }),
    target: writable ? new StreamTarget(writable as never, { chunked: true }) : memory,
  });
  const audio = new AudioBufferSource(wav ? { codec: "pcm-s16" } : { codec: "aac", bitrate: AUDIO_BITRATE });
  output.addAudioTrack(audio);
  await stoppable(output, signal, async () => {
    await output.start();
    for await (const { piece, f, stop, last } of soundOf(scene, from, to, fade)) {
      signal.throwIfAborted();
      await audio.add(piece);
      onProgress(stop - from, last - from);
      if (f % (FPS * 10) === 0) await nextTurn();
    }
    await output.finalize();
  });
  return writable ? null : new Blob([memory.buffer!], { type: wav ? "audio/wav" : "audio/mp4" });
};

/** Makes the video inside the browser, with overlay videos of its own. */
export const exportVideo = async (options: ExportOptions) => {
  const { scene, close } = await ownOverlays(options.scene);
  try {
    return await makeVideo({ ...options, scene });
  } finally {
    close();
  }
};

/** Makes the video. Returns the file, or null if it was written straight to disk. */
const makeVideo = async ({
  scene,
  height,
  from,
  to,
  fade,
  file,
  bitrate,
  fps = FPS,
  codec = "avc",
  container = "mp4",
  signal,
  sharing,
  onProgress,
  onFinishing,
}: ExportOptions) => {
  if (!("VideoEncoder" in window)) {
    throw new Error("This browser cannot make videos. Please use a recent Chrome or Edge on a computer.");
  }
  const scale = longSide(height) / 1920;
  const canvas = document.createElement("canvas");
  const { w, h } = sizeOf(scene.settings);
  const size = { width: Math.round(w * scale), height: Math.round(h * scale) };
  const renderer = new Renderer(canvas, scale);
  renderer.draw(scene, from);

  const webm = container === "webm";
  const videoCodec = await getFirstEncodableVideoCodec([codec], size);
  if (!videoCodec) {
    throw new Error(`This browser cannot make ${CODECS[codec].name} at this size. Choose H.264, or a smaller size.`);
  }
  await addAac();
  const audioCodec = await getFirstEncodableAudioCodec(webm ? ["opus"] : ["aac", "opus"], {
    numberOfChannels: 2,
    sampleRate: RATE,
  });
  if (!audioCodec) {
    throw new Error("This browser cannot make MP4 files. Please use a recent Chrome or Edge on a computer.");
  }

  const writable = await file?.createWritable();
  const memory = new BufferTarget();
  const fastStart = writable ? false : "in-memory";
  const output = new Output({
    format: webm
      ? new WebMOutputFormat()
      : container === "mov"
        ? new MovOutputFormat({ fastStart })
        : new Mp4OutputFormat({ fastStart }),
    target: writable ? new StreamTarget(writable as never, { chunked: true }) : memory,
  });
  // Frames are drawn faster than the graphics card compresses them, so many can still wait in the encoder
  // when the last one is drawn. The finishing is counted from what really comes out of it: the frames that
  // waited, then, for a file kept in memory, the bytes put together into it.
  const count = { drawn: 0, encoded: 0, bytes: 0, written: 0 };
  let waiting: number | null = null;
  let told = 0;
  const finishing = () => {
    if (waiting === null || signal.aborted) return;
    const now = performance.now();
    if (told && now - told < 200) return;
    told = now;
    const left = count.drawn - count.encoded;
    const encoded = waiting > 0 ? 1 - left / waiting : 1;
    const written = writable ? 0 : Math.min(1, count.written / Math.max(1, count.bytes));
    onFinishing?.(Math.max(0, Math.min(0.99, encoded * 0.95 + written * 0.05)));
  };
  const video = new CanvasSource(canvas, {
    codec: videoCodec,
    bitrate: Math.round(bitrate),
    keyFrameInterval: 4,
    onEncodedPacket: (packet) => {
      count.encoded++;
      count.bytes += packet.byteLength;
      finishing();
    },
  });
  const audio = new AudioBufferSource({
    codec: audioCodec,
    bitrate: AUDIO_BITRATE,
    onEncodedPacket: (packet) => {
      count.bytes += packet.byteLength;
    },
  });
  output.target.on("write", ({ start, end }) => {
    count.written += end - start;
    finishing();
  });
  output.addVideoTrack(video, { frameRate: fps });
  output.addAudioTrack(audio);

  await stoppable(output, signal, async () => {
    await output.start();
    for await (const { piece, f, stop, last } of soundOf(scene, from, to, fade)) {
      await audio.add(piece);
      // The file's own frames in this second: at 24 fps one for each frame of the video,
      // at other rates the moments in between, so the movement stays smooth.
      const first = Math.ceil(((f - from) * fps) / FPS - 1e-9);
      const after = Math.ceil(((stop - from) * fps) / FPS - 1e-9);
      for (let n = first; n < after; n++) {
        signal.throwIfAborted();
        await drawWhole(scene, () => renderer.draw(scene, from + (n * FPS) / fps));
        await video.add(n / fps, 1 / fps);
        count.drawn++;
        if (sharing?.() && !document.hidden) await nextTurn();
      }
      onProgress(stop - from, last - from);
      if (stop === last) {
        waiting = count.drawn - count.encoded;
        finishing();
      }
      await nextTurn();
    }
    await output.finalize();
  });
  return writable ? null : new Blob([memory.buffer!], { type: CONTAINERS[container].mime });
};
