import type { Look, PhonkEffect } from "../../types";
import { BANDS, FPS } from "../audio";
import { type Ctx, canvas, clamp } from "../../utils/draw";
import { COVER_START } from "./PhonkCoverEffects";

/**
 * Phonk's moves on the hits of the music: the card that jumps at the viewer and shakes, and the
 * effects on the background. All of it follows from the time in the song alone, so the preview,
 * a jump on the timeline and the exported video show the same.
 */

export const PHONK_EFFECTS: [PhonkEffect, string][] = [
  ["halftone", "Halftone dots"],
  ["quake", "Glitch quake"],
  ["warp", "Spread warp"],
  ["tear", "Upward tear"],
  ["zigzag", "Zigzag wave"],
];
/** How Phonk moves until you change it. */
export const PHONK_BEAT = {
  jump: 1,
  power: 1,
  sway: 1,
  effects: PHONK_EFFECTS.map(([id]) => id),
  coverPower: 1,
  cover: COVER_START,
  lights: 1,
};
export const beatOf = (look: Look) => ({ ...PHONK_BEAT, ...look.phonk });

type Hits = { frames: number[]; force: number[]; hard: number[] };
const found = new WeakMap<Uint8Array, Hits>();
/**
 * The hits of a song: the moments its bass jumps up, with how hard each is (0–1) beside the
 * hardest ones of the same song. Found once for each song.
 */
export const hitsOf = (levels: Uint8Array): Hits => {
  const kept = found.get(levels);
  if (kept) return kept;
  const count = Math.floor(levels.length / BANDS);
  const bass = new Float32Array(count);
  for (let f = 0; f < count; f++) {
    for (let b = 0; b < 6; b++) bass[f] += levels[f * BANDS + b] / (6 * 255);
  }
  const at = (f: number) => (f < 0 ? 0 : bass[f]);
  const rise = Float32Array.from(bass, (v, f) => Math.max(0, v - Math.min(at(f - 1), at(f - 2), at(f - 3))));
  const peaks: number[] = [];
  for (let f = 0; f < count; f++) {
    if (rise[f] < 0.1) continue;
    let top = true;
    for (let d = 1; d <= 4 && top; d++) top = rise[f] > (rise[f - d] ?? 0) && rise[f] >= (rise[f + d] ?? 0);
    if (top) peaks.push(f);
  }
  const sorted = peaks.map((f) => rise[f]).sort((a, b) => a - b);
  const hard = sorted[Math.floor(sorted.length * 0.9)] ?? 1;
  const hits: Hits = { frames: [], force: [], hard: [] };
  let hardest = 0;
  for (const f of peaks) {
    const part = rise[f] / hard;
    if (part < 0.45) continue;
    // The bars take a frame to rise, so the hit itself is one frame before.
    hits.frames.push(Math.max(0, f - 1));
    hits.force.push(clamp(0.25 + 0.75 * ((part - 0.45) / 0.55)));
    hits.hard.push(part > 0.85 ? hardest++ : -1);
  }
  found.set(levels, hits);
  return hits;
};

/** The last hit before a moment of a song: how long ago (seconds), how hard, and its number. */
export type Hit = {
  ago: number;
  force: number;
  number: number;
  /** For one of the song's hardest hits, its number among them; else -1. */
  hard: number;
};
/** How many of a song's hits have come by a frame. */
export const passed = (frames: number[], frame: number) => {
  let lo = 0;
  let hi = frames.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (frames[mid] <= frame) lo = mid + 1;
    else hi = mid;
  }
  return lo;
};
export const hitAt = (levels: Uint8Array | undefined, frame: number): Hit | null => {
  if (!levels) return null;
  const { frames, force, hard } = hitsOf(levels);
  const lo = passed(frames, frame);
  const ago = lo ? (frame - frames[lo - 1]) / FPS : Infinity;
  return ago < 1.2 ? { ago, force: force[lo - 1], number: lo - 1, hard: hard[lo - 1] } : null;
};

/**
 * How far the squares of light are thrown at a moment, and how much they swing round. The last few
 * hits add up, each rising fast and fading slowly, so the lights never snap from one place to another.
 */
export const burstAt = (levels: Uint8Array | undefined, frame: number) => {
  const burst = { push: 0, spin: 0 };
  if (!levels) return burst;
  const { frames, force } = hitsOf(levels);
  for (let i = passed(frames, frame) - 1; i >= 0; i--) {
    const ago = (frame - frames[i]) / FPS;
    if (ago > 2.5) break;
    // Soft hits hardly move them: this is for the strong ones.
    const throwBy = force[i] ** 2 * (1 - Math.exp(-20 * ago)) * Math.exp(-3 * ago);
    burst.push += throwBy;
    burst.spin += throwBy * (i % 2 ? 1 : -1);
  }
  return burst;
};

type Notes = { frames: number[]; force: number[]; loud: Float32Array };
const foundNotes = new WeakMap<Uint8Array, Notes>();
/**
 * The notes of a song above its bass: guitar, piano, melody and voice, from about 230 Hz up. A note
 * is a moment some of these bands jump up together. Also how loud they are at each frame, averaged
 * over about a second. Found once for each song.
 */
export const notesOf = (levels: Uint8Array): Notes => {
  const kept = foundNotes.get(levels);
  if (kept) return kept;
  const [from, to] = [7, 25];
  const count = Math.floor(levels.length / BANDS);
  const at = (f: number, b: number) => (f < 0 ? 0 : levels[f * BANDS + b] / 255);
  const rise = new Float32Array(count);
  const sum = new Float32Array(count + 1);
  for (let f = 0; f < count; f++) {
    let level = 0;
    for (let b = from; b < to; b++) {
      level += at(f, b) / (to - from);
      rise[f] += Math.max(0, at(f, b) - Math.min(at(f - 1, b), at(f - 2, b))) / (to - from);
    }
    sum[f + 1] = sum[f] + level;
  }
  const loud = Float32Array.from({ length: count }, (_, f) => {
    const [a, b] = [Math.max(0, f - 12), Math.min(count, f + 13)];
    return (sum[b] - sum[a]) / (b - a);
  });
  const peaks: number[] = [];
  for (let f = 0; f < count; f++) {
    if (rise[f] < 0.018) continue;
    let top = true;
    for (let d = 1; d <= 3 && top; d++) top = rise[f] > (rise[f - d] ?? 0) && rise[f] >= (rise[f + d] ?? 0);
    if (top) peaks.push(f);
  }
  // Beside the usual note of the song, not its loudest: soft playing still moves the picture.
  const sorted = peaks.map((f) => rise[f]).sort((a, b) => a - b);
  const usual = sorted[Math.floor(sorted.length * 0.6)] ?? 1;
  const notes: Notes = { frames: [], force: [], loud };
  for (const f of peaks) {
    notes.frames.push(Math.max(0, f - 1));
    notes.force.push(clamp(rise[f] / usual, 0.35, 1));
  }
  foundNotes.set(levels, notes);
  return notes;
};

/**
 * The background between the hits: a slow sway that is never quite still, wider while the music is
 * louder, and a small jerk with a little light on each note. Smooth: the last few notes add up.
 */
export const swayAt = (levels: Uint8Array | undefined, frame: number, amount: number) => {
  if (!levels || amount <= 0) return null;
  const { frames, force, loud } = notesOf(levels);
  if (!loud.length) return null;
  const t = frame / FPS;
  // From rest at the start of a song and back to rest at its end, so songs join without a jump.
  const ends = clamp(Math.min(t, loud.length / FPS - t) / 1.5);
  const f = clamp(frame, 0, loud.length - 1);
  const before = Math.floor(f);
  const heard = loud[before] + (loud[Math.min(loud.length - 1, before + 1)] - loud[before]) * (f - before);
  const wide = ends * amount * (0.6 + 0.8 * clamp(heard * 2));
  const move = {
    x: 7 * wide * Math.sin(t * 0.9),
    y: 4.5 * wide * Math.sin(t * 0.67 + 0.8),
    turn: 0.003 * wide * Math.sin(t * 0.51),
    // Always a little larger than the video, so no edge shows.
    zoom: 1 + 0.055 * amount,
    glow: 0,
  };
  for (let i = passed(frames, frame) - 1; i >= 0; i--) {
    const ago = (frame - frames[i]) / FPS;
    if (ago > 1.2) break;
    const jerk = ends * amount * force[i] * (1 - Math.exp(-28 * ago)) * Math.exp(-5.5 * ago);
    // Each note pushes its own way, and the picture swings back past its place once.
    const way = rand(i + 0.5) * Math.PI * 2;
    const swing = Math.cos(ago * 13);
    move.x += 13 * jerk * swing * Math.cos(way);
    move.y += 8 * jerk * swing * Math.sin(way);
    move.turn += 0.004 * jerk * swing * (i % 2 ? 1 : -1);
    move.zoom += 0.016 * jerk;
    move.glow += jerk;
  }
  // Fast runs of notes add up only so far.
  const far = Math.hypot(move.x / 18, move.y / 11) / amount;
  if (far > 1) {
    move.x /= far;
    move.y /= far;
  }
  move.turn = clamp(move.turn, -0.008 * amount, 0.008 * amount);
  move.glow = clamp(move.glow);
  return move;
};
export type Sway = NonNullable<ReturnType<typeof swayAt>>;

/** How near the next hit is: 0 long before it, up to its force just before it, then 0 again. */
export const tensionAt = (levels: Uint8Array | undefined, frame: number) => {
  if (!levels) return 0;
  const { frames, force } = hitsOf(levels);
  const next = passed(frames, frame);
  if (next >= frames.length) return 0;
  const since = next ? frames[next - 1] : 0;
  const room = Math.min(1.4 * FPS, frames[next] - since);
  return force[next] * clamp(1 - (frames[next] - frame) / Math.max(1, room)) ** 2.4;
};

const rand = (n: number) => {
  const v = Math.sin(n * 91.7 + 47.3) * 43758.5453;
  return v - Math.floor(v);
};

/**
 * The card on a hit: it jumps at the viewer, shaking and tilting, squashes like jelly by `bounce`,
 * and settles. Null: it is still.
 */
export const cardMove = (hit: Hit | null, jump: number, bounce: number) => {
  if (!hit || (jump <= 0 && bounce <= 0)) return null;
  const { ago, force, number } = hit;
  const left = force * jump * Math.exp(-5.5 * ago);
  const soft = 0.1 * force * bounce * Math.exp(-4.2 * ago);
  if (left < 0.012 && soft < 0.003) return null;
  const side = number % 2 ? 1 : -1;
  const scale = 1 + 0.2 * force * jump * Math.min(1, ago / 0.05) * Math.exp(-6.5 * ago);
  const squash = soft * Math.min(1, ago / 0.03) * Math.cos(ago * 25);
  return {
    wide: scale * (1 + squash),
    tall: scale * (1 - squash),
    turn: side * 0.075 * left * Math.sin(ago * 44),
    x: side * 20 * left * Math.sin(ago * 57),
    y: 13 * left * Math.sin(ago * 49 + 0.6),
    /** For the ghost of the card that flies on towards the viewer: how far it is, and how clear. */
    ghost: 1 + 0.5 * force * jump * (1 - Math.exp(-7 * ago)),
    ghostAlpha: Math.min(0.32, 0.4 * force * jump) * Math.exp(-9 * ago),
  };
};

/** The background as printed dots in one colour. Kept while the background stays the same. */
let cachedDots: { back: HTMLCanvasElement; image: HTMLCanvasElement } | null = null;
const dotsOf = (back: HTMLCanvasElement, W: number, H: number, colour: string) => {
  if (cachedDots?.back === back) return cachedDots.image;
  const cell = 11;
  const cols = Math.ceil(W / cell) + 1;
  const rows = Math.ceil(H / cell) + 1;
  const small = canvas(cols, rows);
  const s = small.getContext("2d", { willReadFrequently: true })!;
  s.drawImage(back, 0, 0, cols, rows);
  const { data } = s.getImageData(0, 0, cols, rows);
  const light = Array.from({ length: cols * rows }, (_, i) => Math.max(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]));
  const top = Math.max(40, ...light.filter((_, i) => i % 3 === 0));
  const image = canvas(back.width, back.height);
  const g = image.getContext("2d")!;
  g.scale(back.width / W, back.height / H);
  g.fillStyle = colour;
  g.beginPath();
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const size = cell * 0.62 * Math.sqrt(clamp(light[r * cols + c] / top));
      if (size < 0.8) continue;
      const x = c * cell + (r % 2 ? cell / 2 : 0);
      g.moveTo(x + size, r * cell);
      g.arc(x, r * cell, size, 0, Math.PI * 2);
    }
  g.fill();
  cachedDots = { back, image };
  return image;
};

/** Bands of the picture jump sideways, with a doubled, shifted copy, and the whole of it shakes. */
const quake = (ctx: Ctx, back: HTMLCanvasElement, W: number, H: number, force: number, hit: Hit) => {
  const ky = back.height / H;
  // It jumps from one broken picture to the next, 16 times a second.
  const seed = hit.number * 17 + Math.floor(hit.ago * 16) * 5;
  const zoom = 1 + 0.06 * force;
  ctx.save();
  ctx.translate(W / 2 + (rand(seed) - 0.5) * 46 * force, H / 2 + (rand(seed + 1) - 0.5) * 34 * force);
  ctx.scale(zoom, zoom);
  ctx.translate(-W / 2, -H / 2);
  ctx.drawImage(back, 0, 0, W, H);
  let y = 0;
  for (let i = 0; y < H; i++) {
    const h = Math.min(H - y, 14 + rand(seed + i * 3) * 90);
    if (rand(seed + i * 3 + 1) < 0.6) {
      const by = (rand(seed + i * 3 + 2) - 0.5) * 240 * force;
      ctx.drawImage(back, 0, y * ky, back.width, h * ky, by, y, W, h);
      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha = 0.55 * Math.min(1, force);
      ctx.drawImage(back, 0, y * ky, back.width, h * ky, by + 30 * force, y, W, h);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
    }
    y += h;
  }
  ctx.restore();
};

/** A wave runs out from the middle and swells the picture as it passes, with streaks of light. */
const warp = (ctx: Ctx, back: HTMLCanvasElement, W: number, H: number, cy: number, force: number, hit: Hit) => {
  const far = Math.hypot(W / 2, Math.max(cy, H - cy));
  const front = far * (1 - Math.exp(-4.5 * hit.ago)) * 1.15;
  const rings = 26;
  const at = (zoom: number) => ctx.drawImage(back, (W / 2) * (1 - zoom), cy * (1 - zoom), W * zoom, H * zoom);
  for (let i = rings; i > 0; i--) {
    const r = (far * i) / rings;
    const near = Math.exp(-(((r - front) / (far * 0.2)) ** 2));
    ctx.save();
    ctx.beginPath();
    ctx.arc(W / 2, cy, r, 0, Math.PI * 2);
    ctx.clip();
    at(1 + (0.06 + 0.42 * near) * force);
    ctx.restore();
  }
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  for (let i = 1; i <= 4; i++) {
    ctx.globalAlpha = Math.min(0.24, 0.2 * force);
    at(1 + i * 0.13 * force);
  }
  ctx.restore();
};

/** Strips of the picture are torn upwards, each its own way, with light at the torn edges. */
const tear = (ctx: Ctx, back: HTMLCanvasElement, W: number, H: number, colour: string, force: number, hit: Hit) => {
  const kx = back.width / W;
  let x = 0;
  for (let i = 0; x < W; i++) {
    const w = Math.min(W - x, 16 + rand(hit.number * 31 + i) * 74);
    const up = (0.15 + 0.85 * rand(hit.number * 7 + i * 5)) * H * 0.42 * force;
    // Stretched up from the bottom, so the strip still fills the video.
    ctx.drawImage(back, x * kx, 0, w * kx, back.height, x, -up, w + 0.5, H + up);
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = Math.min(0.5, 0.45 * force);
    ctx.drawImage(back, x * kx, 0, w * kx, back.height, x, -up * 2.2, w + 0.5, H + up * 2.2);
    if (rand(i * 9 + hit.number) > 0.55) {
      ctx.fillStyle = colour;
      ctx.globalAlpha = Math.min(0.8, 0.7 * force);
      const long = H * (0.15 + 0.4 * rand(i + 3)) * force;
      ctx.fillRect(x, H * (0.3 + 0.7 * rand(i * 3 + hit.number)) - up * 1.6, 1.6, long);
    }
    ctx.restore();
    x += w;
  }
};

/** The background smeared sideways, for the zigzag. Kept while the background stays the same. */
let cachedSmear: { back: HTMLCanvasElement; image: HTMLCanvasElement } | null = null;
const smearOf = (back: HTMLCanvasElement) => {
  if (cachedSmear?.back === back) return cachedSmear.image;
  const image = canvas(back.width, back.height);
  const g = image.getContext("2d")!;
  // Each copy counts the same: the first is whole, the second half, the third a third…
  for (let i = 0; i < 12; i++) {
    g.globalAlpha = 1 / (i + 1);
    g.drawImage(back, (i % 2 ? 1 : -1) * Math.ceil(i / 2) * back.width * 0.0035, 0);
  }
  cachedSmear = { back, image };
  return image;
};

/** Teeth from -1 to 1, one for each whole number. */
const teeth = (n: number) => 4 * Math.abs(n - Math.floor(n + 0.5)) - 1;

/**
 * The hardest hits: the middle of the picture shakes into zigzag waves, while its edges are swept
 * round in curved streaks.
 */
const zigzag = (ctx: Ctx, back: HTMLCanvasElement, W: number, H: number, cy: number, force: number, hit: Hit) => {
  const push = Math.min(1.3, force);
  ctx.save();
  ctx.translate(W / 2, cy);
  const turns = 14;
  for (let i = 0; i < turns; i++) {
    ctx.save();
    ctx.globalAlpha = 1 / (i + 1);
    ctx.rotate((i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.026 * push);
    const zoom = 1 + 0.3 * push + i * 0.012 * push;
    ctx.scale(zoom, zoom);
    ctx.drawImage(back, -W / 2, -cy, W, H);
    ctx.restore();
  }
  ctx.restore();
  const smear = smearOf(back);
  const row = 3;
  const reach = H * 0.36;
  const k = back.height / H;
  for (let y = 0; y < H; y += row) {
    // Whole in the middle, gone towards the top and the bottom.
    const near = clamp(1.25 - Math.abs(y - cy) / reach);
    if (near <= 0) continue;
    const by =
      (teeth(y / 30 + hit.ago * 4) * 62 + Math.sin(y / 85 + hit.ago * 14 + hit.number) * 80) *
      push *
      (0.4 + 0.6 * near);
    const wide = W * (1 + 0.2 * push);
    ctx.globalAlpha = near;
    ctx.drawImage(smear, 0, y * k, smear.width, row * k, (W - wide) / 2 + by, y, wide, row + 0.4);
  }
  // Fine lines, as on an old screen.
  ctx.globalAlpha = Math.min(0.26, 0.3 * push);
  ctx.fillStyle = "#000";
  ctx.beginPath();
  for (let y = 0; y < H; y += 5) ctx.rect(0, y, W, 1.6);
  ctx.fill();
  ctx.globalAlpha = 1;
};

/** Where an effect is drawn before it is laid over the background, so it can fade out. */
let stage: HTMLCanvasElement | null = null;

/**
 * The background with its effects, all of it moving softly with the notes (`sway`). The dots are always there, faint, and come out on a hit; the
 * other effects that are on take the hits in turn, so each one can be seen. On a hit they use
 * `clear`, a sharper background, so there is something to see moving.
 */
export const drawBackEffects = (
  ctx: Ctx,
  back: HTMLCanvasElement,
  clear: () => HTMLCanvasElement,
  /** As `clear`, with the brightest parts of the photo white. */
  hot: () => HTMLCanvasElement,
  { W, H, cy }: { W: number; H: number; cy: number },
  colour: string,
  hit: Hit | null,
  { power, effects }: { power: number; effects: PhonkEffect[] },
  sway: Sway | null,
) => {
  ctx.save();
  if (sway) {
    ctx.translate(W / 2 + sway.x, H / 2 + sway.y);
    ctx.rotate(sway.turn);
    ctx.scale(sway.zoom, sway.zoom);
    ctx.translate(-W / 2, -H / 2);
  }
  ctx.drawImage(back, 0, 0, W, H);
  if (sway && sway.glow > 0.01) {
    // On a note the photo comes a little out of the blur, with some light.
    ctx.globalAlpha = 0.4 * sway.glow;
    ctx.drawImage(clear(), 0, 0, W, H);
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = 0.3 * sway.glow;
    ctx.drawImage(back, 0, 0, W, H);
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
  }
  if (power > 0) drawHit(ctx, back, clear, hot, { W, H, cy }, colour, hit, { power, effects }, sway?.glow ?? 0);
  ctx.restore();
};

/** The dots, and the effect of the hit the song is on. */
const drawHit = (
  ctx: Ctx,
  back: HTMLCanvasElement,
  clear: () => HTMLCanvasElement,
  hot: () => HTMLCanvasElement,
  { W, H, cy }: { W: number; H: number; cy: number },
  colour: string,
  hit: Hit | null,
  { power, effects }: { power: number; effects: PhonkEffect[] },
  glow: number,
) => {
  const force = hit ? hit.force * power * Math.exp(-4.2 * hit.ago) : 0;
  const turns = PHONK_EFFECTS.map(([id]) => id).filter(
    (id) => id !== "halftone" && id !== "zigzag" && effects.includes(id),
  );
  // Zigzag is kept for the hardest hits: every other one, or all when no other effect is on.
  const wave = Boolean(hit && hit.hard >= 0 && effects.includes("zigzag") && (hit.hard % 2 === 0 || !turns.length));
  ctx.save();
  if (hit && force > 0.02 && (wave || turns.length)) {
    if (stage?.width !== back.width || stage.height !== back.height) stage = canvas(back.width, back.height);
    const g = stage.getContext("2d")!;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, stage.width, stage.height);
    g.setTransform(stage.width / W, 0, 0, stage.height / H, 0, 0);
    const now = turns[hit.number % turns.length];
    if (wave) zigzag(g, hot(), W, H, cy, force, hit);
    else if (now === "quake") quake(g, clear(), W, H, force, hit);
    else if (now === "warp") warp(g, clear(), W, H, cy, force, hit);
    else tear(g, clear(), W, H, colour, force, hit);
    ctx.globalAlpha = clamp(force * 3.5);
    ctx.drawImage(stage, 0, 0, W, H);
  }
  if (effects.includes("halftone")) {
    // Darker between the dots, so they read as print and the card still stands out.
    ctx.globalAlpha = 1;
    ctx.fillStyle = `rgba(0,0,0,${clamp(0.12 * power + (wave ? 0 : 0.5) * force, 0, 0.6)})`;
    ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = clamp(0.13 * power + (wave ? 0 : 0.34) * force + 0.12 * glow, 0, 0.6);
    ctx.drawImage(dotsOf(back, W, H, colour), 0, 0, W, H);
  }
  ctx.restore();
};
