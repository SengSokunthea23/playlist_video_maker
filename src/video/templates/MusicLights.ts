import { BANDS } from "../audio";
import type { Theme } from "../themes";
import type { Song } from "../../types";
import { type Ctx, clamp } from "../../utils/draw";

/**
 * Soft lights behind the cards that jump with the music: bass moves the big light in the middle,
 * voices and melody the upper ones, treble the small sparks. Everything is worked out from the
 * song's measured levels, so the preview and the export are always the same.
 * The lights rise fast and fade slowly, to feel lively without flickering.
 */

type Rgb = [number, number, number];

const BASS = [0, 6] as const;
const MIDDLE = [8, 18] as const;
const TREBLE = [19, BANDS] as const;

const LIGHTS = [
  { x: 0.5, y: 0.42, r: 0.44, bands: BASS, power: 1 },
  { x: 0.1, y: 0.2, r: 0.36, bands: MIDDLE, power: 0.95 },
  { x: 0.9, y: 0.2, r: 0.36, bands: MIDDLE, power: 0.95 },
  { x: 0.16, y: 0.92, r: 0.34, bands: BASS, power: 0.95 },
  { x: 0.84, y: 0.92, r: 0.34, bands: BASS, power: 0.95 },
];
const SPARKS = 22;

const rnd = (i: number, salt: number) => {
  const x = Math.sin(i * 91.7 + salt * 271.3) * 43758.5453;
  return x - Math.floor(x);
};

const energy = (levels: Uint8Array, frame: number, [from, to]: readonly [number, number]) => {
  let sum = 0;
  for (let b = from; b < to; b++) sum += levels[frame * BANDS + b] ?? 0;
  return sum / (to - from) / 255;
};

/** 0–1: how hard the music hits now, compared with the moment before; a hit fades out over about half a second. */
const hit = (levels: Uint8Array, frame: number, bands: readonly [number, number]) => {
  let strongest = 0;
  for (let back = 0; back < 12 && frame - back >= 0; back++) {
    const at = frame - back;
    let sum = 0;
    let count = 0;
    for (let f = Math.max(0, at - 16); f <= at; f++, count++) sum += energy(levels, f, bands);
    const jump = clamp((energy(levels, at, bands) - sum / count) * 3.4);
    strongest = Math.max(strongest, jump * 0.84 ** back);
  }
  return clamp(0.25 * energy(levels, frame, bands) + 0.85 * strongest);
};

/** A clear, bright version of a colour; greys stay grey. */
const vivid = ([r, g, b]: Rgb): Rgb => {
  const top = Math.max(r, g, b, 1);
  const low = Math.min(r, g, b);
  const colour = (top - low) / top;
  const boost = colour > 0.12 ? Math.max(1, 0.72 / colour) : 1;
  return [r, g, b].map((v) => clamp(1 - (1 - v / top) * boost) * 235) as Rgb;
};

const hex = (colour: string): Rgb => [1, 3, 5].map((i) => parseInt(colour.slice(i, i + 2), 16)) as Rgb;

/** How hard the bass hits now, 0–1. */
export const bassHit = (song: Song, local: number) => hit(song.levels, local, BASS);

const fromPhoto = new WeakMap<HTMLCanvasElement, Rgb[]>();
/** The colours of the blurred photo where the lights are. */
export const photoColours = (backdrop: HTMLCanvasElement): Rgb[] => {
  let colours = fromPhoto.get(backdrop);
  if (!colours) {
    const ctx = backdrop.getContext("2d", { willReadFrequently: true })!;
    colours = LIGHTS.map(({ x, y }) => {
      const [r, g, b] = ctx.getImageData(Math.floor(x * backdrop.width), Math.floor(y * backdrop.height), 1, 1).data;
      return vivid([r, g, b]);
    });
    fromPhoto.set(backdrop, colours);
  }
  return colours;
};
export const themeColours = (theme: Theme): Rgb[] =>
  [theme.glow, theme.from, theme.glow, theme.from, theme.glow].map(hex);

export const blend = (a: Rgb[], b: Rgb[], amount: number) =>
  a.map((colour, i) => colour.map((v, ch) => v + (b[i][ch] - v) * amount) as Rgb);

const glow = (ctx: Ctx, x: number, y: number, r: number, [red, green, blue]: Rgb, alpha: number) => {
  const paint = (a: number) => `rgba(${Math.round(red)},${Math.round(green)},${Math.round(blue)},${a})`;
  const fill = ctx.createRadialGradient(x, y, 0, x, y, r);
  fill.addColorStop(0, paint(alpha));
  fill.addColorStop(0.35, paint(alpha * 0.66));
  fill.addColorStop(0.7, paint(alpha * 0.2));
  fill.addColorStop(1, paint(0));
  ctx.fillStyle = fill;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
};

export const drawMusicLights = (
  ctx: Ctx,
  options: { song: Song; local: number; t: number; colours: Rgb[]; strength: number; w: number; h: number },
) => {
  const { song, local, t, colours, strength, w, h } = options;
  const hits = new Map([BASS, MIDDLE, TREBLE].map((bands) => [bands, hit(song.levels, local, bands)] as const));
  const size = Math.max(w, h);
  ctx.save();
  // A darker background leaves room for the lights, also on bright photos.
  ctx.fillStyle = `rgba(0,0,0,${0.32 * strength})`;
  ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = "screen";
  LIGHTS.forEach(({ x, y, r, bands, power }, i) => {
    const force = hits.get(bands)!;
    const drift = 0.035 * size;
    glow(
      ctx,
      x * w + Math.sin(t * 0.37 + i * 2.1) * drift,
      y * h + Math.cos(t * 0.29 + i * 1.7) * drift,
      r * size * (0.72 + 0.38 * force),
      colours[i],
      power * strength * (0.12 + 0.88 * force),
    );
  });
  // Sparks: each follows its own part of the sound, so they light up one after another.
  const treble = hits.get(TREBLE)!;
  for (let i = 0; i < SPARKS; i++) {
    const band = 8 + (i % (BANDS - 8));
    const level = energy(song.levels, local, [band, band + 1]);
    const alpha = strength * clamp(level * level * 0.8 + treble * 0.7);
    if (alpha < 0.01) continue;
    const y = 1.05 - ((rnd(i, 2) + t * (0.012 + rnd(i, 3) * 0.02)) % 1.1);
    const [r, g, b] = colours[i % colours.length];
    const light: Rgb = [(r + 255) / 2, (g + 255) / 2, (b + 255) / 2];
    const radius = (4 + rnd(i, 4) * 15) * (0.8 + 0.5 * level);
    const px = (rnd(i, 1) + Math.sin(t * 0.3 + i) * 0.012) * w;
    glow(ctx, px, y * h, radius * 3.2, light, alpha * 0.6);
    ctx.globalAlpha = alpha * 0.6;
    ctx.fillStyle = `rgb(${light.map(Math.round).join(",")})`;
    ctx.beginPath();
    ctx.arc(px, y * h, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  ctx.restore();
};
