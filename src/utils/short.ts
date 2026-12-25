import type { Song } from "../types";
import { BANDS, FPS } from "../video/audio";

/** A short 9:16 video: one part of one song. Without a chosen song it is always the first one. */
export type Short = { songId: string | null; start: number; seconds: number };
export const SHORT_DEFAULTS: Short = { songId: null, start: 0, seconds: 60 };

/** Always under two minutes. */
export const SHORT_MAX = 119;
export const SHORT_MIN = 5;

export type Clip = {
  index: number;
  song: Song;
  /** Frames within the song. */
  start: number;
  length: number;
  /** Frames within the whole video. */
  from: number;
  to: number;
};

export const clipOf = (songs: Song[], short: Short): Clip | null => {
  const index = Math.max(
    0,
    songs.findIndex((song) => song.id === short.songId),
  );
  const song = songs[index];
  if (!song) return null;
  const seconds = Math.min(SHORT_MAX, Math.max(SHORT_MIN, short.seconds));
  const length = Math.min(song.frames, Math.round(seconds * FPS));
  const start = Math.max(0, Math.min(song.frames - length, Math.round(short.start * FPS)));
  const from = songs.slice(0, index).reduce((sum, s) => sum + s.frames, 0) + start;
  return { index, song, start, length, from, to: from + length };
};

/** Loudness of every frame, 0–1. */
export const loudness = (song: Song) =>
  Float32Array.from({ length: song.frames }, (_, f) => {
    let sum = 0;
    for (let b = 0; b < BANDS; b++) sum += song.levels[f * BANDS + b];
    return sum / BANDS / 255;
  });

/** Start, in seconds, of the part with the most sound: usually the chorus. */
export const liveliestStart = (song: Song, length: number) => {
  const loud = loudness(song);
  let sum = 0;
  for (let f = 0; f < length; f++) sum += loud[f] ?? 0;
  let best = sum;
  let start = 0;
  for (let f = length; f < loud.length; f++) {
    sum += loud[f] - loud[f - length];
    if (sum > best + 1e-3) [best, start] = [sum, f - length + 1];
  }
  return start / FPS;
};
