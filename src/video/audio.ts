export const FPS = 24;
export const BANDS = 28; // mirrored to 56 bars on screen

/**
 * How loud a song plays `t` seconds into it, 1 as recorded: its own volume, and its fades in and
 * out. The preview and the exported video use the same, so they sound alike.
 */
export const songGain = (song: { frames: number; volume?: number; fadeIn?: number; fadeOut?: number }, t: number) => {
  const db = song.volume ?? 0;
  if (db <= -60) return 0;
  let level = 10 ** (db / 20);
  if (song.fadeIn) level *= Math.min(1, Math.max(0, t / song.fadeIn));
  if (song.fadeOut) level *= Math.min(1, Math.max(0, (song.frames / FPS - t) / song.fadeOut));
  return level;
};
/** Whether a song plays as recorded, so its sound can be copied as it is. */
export const plain = (song: { volume?: number; fadeIn?: number; fadeOut?: number }) =>
  !song.volume && !song.fadeIn && !song.fadeOut;

const RATE = 22050;
const FFT = 2048;

/** Decodes any audio file the browser can play, resampled to `rate`. */
export const decode = async (blob: Blob, rate: number) =>
  new OfflineAudioContext(2, 1, rate).decodeAudioData(await blob.arrayBuffer());

const table = (n: number, fn: (i: number) => number) => Float64Array.from({ length: n }, (_, i) => fn(i));
const hann = table(FFT, (i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / FFT));
const cosT = table(FFT / 2, (i) => Math.cos((2 * Math.PI * i) / FFT));
const sinT = table(FFT / 2, (i) => -Math.sin((2 * Math.PI * i) / FFT));
const edges = table(BANDS + 1, (i) => (70 * (7500 / 70) ** (i / BANDS) * FFT) / RATE);

const fft = (re: Float64Array, im: Float64Array) => {
  for (let i = 1, j = 0; i < FFT; i++) {
    let bit = FFT >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) [re[i], re[j]] = [re[j], re[i]]; // input is real, so im is all zero here
  }
  for (let size = 2; size <= FFT; size <<= 1) {
    const half = size >> 1;
    const step = FFT / size;
    for (let start = 0; start < FFT; start += size) {
      for (let k = 0; k < half; k++) {
        const a = start + k;
        const b = a + half;
        const wr = cosT[k * step];
        const wi = sinT[k * step];
        const tr = re[b] * wr - im[b] * wi;
        const ti = re[b] * wi + im[b] * wr;
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
      }
    }
  }
};

/** Measures a song once, so preview and export both draw the bars without touching the audio again. */
export const analyse = async (blob: Blob): Promise<{ frames: number; levels: Uint8Array }> => {
  const audio = await decode(blob, RATE);
  const left = audio.getChannelData(0);
  const right = audio.getChannelData(audio.numberOfChannels > 1 ? 1 : 0);
  const frames = Math.max(1, Math.ceil(audio.duration * FPS));
  const raw = new Float32Array(frames * BANDS);
  const re = new Float64Array(FFT);
  const im = new Float64Array(FFT);
  for (let f = 0; f < frames; f++) {
    const start = Math.round((f / FPS) * RATE) - FFT / 2;
    for (let i = 0; i < FFT; i++) {
      const s = start + i;
      re[i] = s < 0 || s >= left.length ? 0 : ((left[s] + right[s]) / 2) * hann[i];
    }
    im.fill(0);
    fft(re, im);
    for (let b = 0; b < BANDS; b++) {
      const lo = Math.max(1, Math.floor(edges[b]));
      const hi = Math.max(lo + 1, Math.ceil(edges[b + 1]));
      let peak = 0;
      for (let k = lo; k < hi; k++) peak = Math.max(peak, re[k] * re[k] + im[k] * im[k]);
      // Music loses energy towards the treble; the tilt keeps the outer bars alive.
      raw[f * BANDS + b] = 20 * Math.log10(Math.sqrt(peak) / (FFT / 4) + 1e-6) + b * 0.6;
    }
    if (f % 600 === 599) await new Promise((r) => setTimeout(r)); // keep the page responsive
  }
  // Scale to this song's own loudness, so quiet songs still move.
  const sorted = Float32Array.from(raw).sort();
  const top = Math.max(-55, sorted[Math.floor(sorted.length * 0.985)]);
  const levels = new Uint8Array(frames * BANDS);
  const level = new Float32Array(BANDS);
  for (let f = 0; f < frames; f++) {
    for (let b = 0; b < BANDS; b++) {
      let sum = 0;
      let weight = 0;
      for (let d = -2; d <= 2; d++) {
        if (b + d < 0 || b + d >= BANDS) continue;
        const w = [1, 0.7, 0.3][Math.abs(d)];
        sum += w * Math.min(1, Math.max(0, 1 + (raw[f * BANDS + b + d] - top) / 38));
        weight += w;
      }
      const target = (sum / weight) ** 1.8;
      const seconds = target > level[b] ? 0.05 : 0.2; // fast attack, soft release
      level[b] += (target - level[b]) * (1 - Math.exp(-1 / (FPS * seconds)));
      levels[f * BANDS + b] = Math.round(level[b] * 255);
    }
  }
  return { frames, levels };
};

export const clock = (seconds: number) => {
  const s = Math.round(seconds);
  const pad = (n: number) => String(n).padStart(2, "0");
  const h = Math.floor(s / 3600);
  return `${h ? `${h}:` : ""}${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
};
