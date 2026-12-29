import type { PhonkCoverEffect } from "../../types";
import type { Ctx } from "../../utils/draw";
import { clamp } from "../../utils/draw";
import type { Hit } from "./PhonkBeat";

/**
 * Phonk's effects on the cover's photo, on the hits of the music. Like the moves of the card they
 * follow from the time in the song alone, so the preview and the exported video show the same.
 */
export const PHONK_COVER_EFFECTS: [PhonkCoverEffect, string][] = [
  ["bounce", "Jelly bounce"],
  ["flash", "Squash flash"],
  ["negative", "Negative beat"],
  ["chaos", "Negative chaos"],
  ["tension", "Tension zoom"],
  ["vhs", "VHS signal"],
];
/** On until you change them: the ones that keep the photo whole and in its own colours. */
export const COVER_START: PhonkCoverEffect[] = ["bounce", "flash", "tension", "vhs"];
/** These take the hits in turn, so each one can be seen; the others are on for every hit. */
const TURNS: PhonkCoverEffect[] = ["flash", "negative", "chaos"];

/** The effect whose turn it is on a hit. */
export const coverTurn = (hit: Hit | null, effects: PhonkCoverEffect[]) => {
  const on = TURNS.filter((id) => effects.includes(id));
  return hit && on.length ? on[hit.number % on.length] : null;
};

const rand = (n: number) => {
  const v = Math.sin(n * 63.3 + 19.1) * 43758.5453;
  return v - Math.floor(v);
};

export type CoverBox = { x: number; y: number; size: number };
type Options = {
  box: CoverBox;
  /** The photo as the card shows it, and its negative; made only when they are needed. */
  plain: () => HTMLCanvasElement;
  negative: () => HTMLCanvasElement;
  hit: Hit | null;
  /** How near the next hit is, 0–1: the photo closes in until it comes. */
  tension: number;
  t: number;
  power: number;
  effects: PhonkCoverEffect[];
};

/**
 * Draws the photo again with its effects over the still one, inside whatever the caller clipped to.
 * False: nothing is happening at this moment, so nothing was drawn.
 */
export const drawCoverEffects = (
  ctx: Ctx,
  { box: { x, y, size }, plain, negative, hit, tension, t, power, effects }: Options,
) => {
  if (power <= 0 || !effects.length) return false;
  const force = hit ? hit.force * power * Math.exp(-4 * hit.ago) : 0;
  const turn = force > 0.03 ? coverTurn(hit, effects) : null;
  const vhs = effects.includes("vhs");
  const zoom = effects.includes("tension") ? 1 + 0.3 * tension * power : 1;
  if (!turn && !vhs && zoom < 1.002) return false;

  const cx = x + size / 2;
  const cy = y + size / 2;
  /** The photo over the whole card, closer by `by` and moved. */
  const lay = (pic: HTMLCanvasElement, by = 1, dx = 0, dy = 0) => {
    const s = size * zoom * by;
    ctx.drawImage(pic, cx - s / 2 + dx, cy - s / 2 + dy, s, s);
  };
  ctx.save();
  if (zoom >= 1.002) {
    lay(plain());
    // Streaks towards the viewer as it closes in.
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = 0.16 * tension * Math.min(1, power);
    lay(plain(), 1.05);
    lay(plain(), 1.1);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
  }

  if (vhs && force > 0.04) {
    // A smooth ripple runs down the picture; it bends but never breaks up.
    const pic = plain();
    const row = 3;
    for (let r = 0; r * row < size; r++) {
      const by = Math.sin((r * row) / 34 + t * 30) * 7 * force;
      const h = Math.min(row, size - r * row);
      const sy = (r * row * pic.height) / size;
      const from = pic.height / 2 + (sy - pic.height / 2) / zoom;
      const w = size * zoom + 44;
      ctx.drawImage(pic, 0, from, pic.width, (h * pic.height) / size / zoom, cx - w / 2 + by, y + r * row, w, h + 0.5);
    }
  }

  if (turn === "negative" && hit) {
    // One clean flip on the hit, then back.
    ctx.globalAlpha = clamp(force * 2.2) * (hit.ago < 0.09 ? 1 : Math.exp(-13 * (hit.ago - 0.09)));
    lay(negative(), 1 + 0.08 * force);
  } else if (turn === "chaos" && hit) {
    // Blocks of the negative, somewhere else 14 times a second.
    const seed = hit.number * 41 + Math.floor(hit.ago * 14) * 23;
    const blocks = Math.round(3 + 9 * Math.min(1, force));
    for (let i = 0; i < blocks; i++) {
      const w = size * (0.16 + 0.6 * rand(seed + i * 5));
      const h = size * (0.03 + 0.17 * rand(seed + i * 5 + 1));
      ctx.save();
      ctx.beginPath();
      ctx.rect(x + rand(seed + i * 5 + 2) * size - w / 2, y + rand(seed + i * 5 + 3) * size - h / 2, w, h);
      ctx.clip();
      ctx.globalAlpha = clamp(force * 4);
      lay(i % 3 ? negative() : plain(), 1.12, (rand(seed + i * 5 + 4) - 0.5) * 130 * force);
      ctx.restore();
    }
  } else if (turn === "flash") {
    // A burst of light out of the photo itself.
    ctx.globalCompositeOperation = "lighter";
    for (let i = 1; i <= 3; i++) {
      ctx.globalAlpha = Math.min(0.2, 0.18 * force);
      lay(plain(), 1 + i * 0.1 * force);
    }
    ctx.globalAlpha = Math.min(0.16, 0.15 * force);
    ctx.fillStyle = "#ffe6e6";
    ctx.fillRect(x, y, size, size);
  }

  if (vhs) {
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = `rgba(0,0,0,${0.16 * Math.min(1, power)})`;
    ctx.beginPath();
    for (let row = 0; row < size; row += 4) ctx.rect(x, y + row, size, 1.4);
    ctx.fill();
    // A band of noise that rolls down the picture, as on a worn tape.
    const roll = y - 40 + ((t * 74) % (size + 80));
    ctx.fillStyle = "#fff";
    for (let i = 0; i < 26; i++) {
      const seed = i * 7 + Math.floor(t * 20) * 131;
      ctx.globalAlpha = clamp((0.1 + 0.34 * rand(seed)) * power, 0, 0.6);
      ctx.fillRect(x + rand(seed + 1) * size, roll + rand(seed + 2) * 30, 8 + rand(seed + 3) * 70, 1.2);
    }
  }
  ctx.restore();
  return true;
};
