import type { Scene } from "../renderer";
import type { BeastEffect, BeastPart, Look, PhotoFrame, Settings, TextStyle, Typography } from "../../types";
import { FPS } from "../audio";
import { BEAST_TYPE, themeOf } from "../themes";
import { type Clip, NO_CLIP } from "../clips";
import { type Ctx, canvas, cased, clamp, ellipsis, family, isKhmer } from "../../utils/draw";
import { hitsOf, notesOf, passed } from "./PhonkBeat";
import { fontOf, rgba, typeOf } from "./PlayCard";
import { photoFor } from "./PlayerCard";

/**
 * "Beast" template, for gym and hard phonk mixes: a bright glow in one colour with black corners,
 * a huge black title across the video, a cut-out figure in black and white standing in front of
 * it, a small spaced line on top and black dust in the air. The song's name is in a corner.
 * On the bass the figure comes at the viewer, whole and smooth, and its eyes and the glow light up.
 * Drawn in a 1280 × 720 design (720 × 1280 for 9:16), × 1.5 for 1080p.
 */

const S = 1.5;
type Pic = CanvasImageSource & { width: number; height: number };
const isTall = (scene: Scene) => scene.settings.layout === "portrait";
const sizeOf = (tall: boolean) => (tall ? { W: 720, H: 1280 } : { W: 1280, H: 720 });

/** How Beast looks and moves until you change it. */
export const BEAST = {
  /** Small moves all the time and on the notes, the bass hits, the light of the glow, and the dust: 0–1.5. */
  sway: 1,
  hits: 1,
  glow: 1,
  dust: 1,
  /** How much of a plain background is taken away from a picture, 0–1. */
  cut: 0.35,
  mono: true,
  /** Room between the two halves of the title in 16:9, for the head, in design pixels. */
  gap: 130,
};
export const BEAST_EFFECTS: [BeastEffect, string][] = [
  ["shake", "Shake"],
  ["lines", "Speed lines"],
  ["wave", "Shock wave"],
  ["slam", "Title slam"],
  ["beams", "Eye beams"],
  ["flash", "Black flash"],
];
export const beastOf = (look: Look) => ({ ...BEAST, effects: BEAST_EFFECTS.map(([id]) => id), ...look.beast });
/** How strong one of its effects is: the bass hits, or 0 when it is off. */
const strengthOf = (moves: ReturnType<typeof beastOf>, id: BeastEffect) =>
  moves.effects.includes(id) ? moves.hits : 0;

/** Beast's layers, front first, as the design has them. */
export const BEAST_ORDER: BeastPart[] = ["list", "panel", "eyebrow", "credit", "title"];
export const beastOrder = (look: Look): BeastPart[] => {
  const own = (look.beast?.order ?? []).filter((id, i, list) => BEAST_ORDER.includes(id) && list.indexOf(id) === i);
  return [...own, ...BEAST_ORDER.filter((id) => !own.includes(id))];
};

const mix = (hex: string, target: number, amount: number) =>
  `rgb(${[1, 3, 5]
    .map((i) => Math.round((parseInt(hex.slice(i, i + 2), 16) || 0) * (1 - amount) + target * amount))
    .join(",")})`;

/** A number from 0 to 1 that is always the same for the same `n`. */
const rand = (n: number) => {
  const v = Math.sin(n * 113.3 + 71.9) * 43758.5453;
  return v - Math.floor(v);
};

/**
 * The hardest hits that flash the picture black: never more than two a second, as faster flashing
 * is hard on the eyes and can harm some viewers. Found once for each song.
 */
const foundFlashes = new WeakMap<Uint8Array, number[]>();
const flashesOf = (levels: Uint8Array) => {
  const kept = foundFlashes.get(levels);
  if (kept) return kept;
  const { frames, hard } = hitsOf(levels);
  const flashes: number[] = [];
  frames.forEach((frame, i) => {
    if (hard[i] >= 0 && frame - (flashes.at(-1) ?? -FPS) >= FPS * 0.6) flashes.push(frame);
  });
  foundFlashes.set(levels, flashes);
  return flashes;
};

/**
 * What the music does at a moment, from the time in the song alone. On the bass: `hit` is its
 * force, gone in half a second; `punch` jumps out at once, swings back past its place and settles,
 * and pulls back a little just before the next hit; `x`, `y` and `turn` shake the whole picture;
 * `burst` throws the dust. `note` is the guitar, piano and voice.
 */
const pulseAt = (levels: Uint8Array | undefined, frame: number) => {
  const pulse = {
    hit: 0,
    punch: 0,
    x: 0,
    y: 0,
    turn: 0,
    note: 0,
    burst: 0,
    /** Seconds since the last hit, its force and its number, for the lines and the shock wave. */
    ago: 9,
    force: 0,
    number: 0,
    flash: false,
  };
  if (!levels) return pulse;
  const { frames, force } = hitsOf(levels);
  const last = passed(frames, frame) - 1;
  // Soft hits are felt, too; the hardest are full.
  const power = (i: number) => 0.4 + 0.6 * force[i];
  for (let i = last; i >= 0; i--) {
    const ago = (frame - frames[i]) / FPS;
    if (ago > 2.5) break;
    const rise = 1 - Math.exp(-70 * ago);
    pulse.hit += power(i) * rise * Math.exp(-6 * ago);
    pulse.punch += power(i) * rise * Math.exp(-7 * ago) * Math.cos(ago * 15);
    const shake = power(i) * rise * Math.exp(-8.5 * ago);
    const way = rand(i + 0.3) * Math.PI * 2;
    pulse.x += shake * Math.cos(ago * 62 + way);
    pulse.y += shake * Math.sin(ago * 53 + way);
    pulse.turn += shake * (i % 2 ? 1 : -1) * Math.cos(ago * 40);
    pulse.burst += power(i) ** 2 * (1 - Math.exp(-22 * ago)) * Math.exp(-2.4 * ago);
  }
  if (last >= 0) {
    pulse.ago = (frame - frames[last]) / FPS;
    pulse.force = power(last);
    pulse.number = last;
  }
  const next = last + 1 < frames.length ? (frames[last + 1] - frame) / FPS : 9;
  // Only after some rest: in a fast run of hits there is no time to pull back.
  if (next < 0.16 && pulse.ago > 0.2) pulse.punch -= 0.32 * power(last + 1) * (1 - next / 0.16) ** 2;
  pulse.flash = flashesOf(levels).some((at) => frame >= at + 0.5 && frame < at + 2.5);
  const notes = notesOf(levels);
  for (let i = passed(notes.frames, frame) - 1; i >= 0; i--) {
    const ago = (frame - notes.frames[i]) / FPS;
    if (ago > 1.2) break;
    pulse.note += notes.force[i] * (1 - Math.exp(-24 * ago)) * Math.exp(-5 * ago);
  }
  // At rest at the end of a song, so the next one starts without a jump.
  const left = clamp((notes.loud.length - frame) / FPS / 0.6);
  pulse.hit = Math.min(1.25, pulse.hit) * left;
  pulse.punch = clamp(pulse.punch, -0.5, 1.2) * left;
  pulse.x = clamp(pulse.x, -1.2, 1.2) * left;
  pulse.y = clamp(pulse.y, -1.2, 1.2) * left;
  pulse.turn = clamp(pulse.turn, -1.2, 1.2) * left;
  pulse.note = Math.min(1, pulse.note) * left;
  pulse.burst = Math.min(1.5, pulse.burst) * left;
  pulse.force *= left;
  return pulse;
};
type Pulse = ReturnType<typeof pulseAt>;

/** The whole picture shaken by the bass, round its middle and a little larger; the caller restores it. */
const shaken = (ctx: Ctx, W: number, H: number, pulse: Pulse, amount: number) => {
  if (amount <= 0) return;
  ctx.translate(W / 2 + 13 * pulse.x * amount, H / 2 + 10 * pulse.y * amount);
  ctx.rotate(0.011 * pulse.turn * amount);
  ctx.scale(1 + 0.035 * pulse.hit * amount, 1 + 0.035 * pulse.hit * amount);
  ctx.translate(-W / 2, -H / 2);
};

/** Speed lines, as in a comic: sharp wedges that shoot out from behind the figure and are gone. */
const speedLines = (ctx: Ctx, W: number, H: number, cy: number, pulse: Pulse, amount: number, light: string) => {
  const left = pulse.force * Math.exp(-6.5 * pulse.ago);
  if (left < 0.06) return;
  const far = Math.hypot(W, H) * 0.62;
  // New lines every second frame, so they flicker.
  const seed = pulse.number * 31 + Math.floor(pulse.ago * 12) * 7;
  const out = 1 - Math.exp(-14 * pulse.ago);
  ctx.save();
  ctx.translate(W / 2, cy);
  for (const dark of [false, true]) {
    ctx.fillStyle = dark ? "#000" : light;
    ctx.globalAlpha = clamp((dark ? 0.9 : 0.85) * left * 1.7 * amount);
    ctx.beginPath();
    const many = dark ? 34 : 60;
    for (let i = 0; i < many; i++) {
      const n = seed + i * 1.37 + (dark ? 500 : 0);
      const angle = ((i + rand(n)) / many) * Math.PI * 2;
      const wide = (dark ? 0.012 : 0.007) + 0.02 * rand(n + 0.2) ** 2;
      // The dark ones stay at the edge, clear of the title.
      const from = far * ((dark ? 0.66 : 0.3) + 0.3 * rand(n + 0.4) + 0.22 * out);
      ctx.moveTo(Math.cos(angle) * from, Math.sin(angle) * from);
      ctx.lineTo(Math.cos(angle - wide) * far * 1.2, Math.sin(angle - wide) * far * 1.2);
      ctx.lineTo(Math.cos(angle + wide) * far * 1.2, Math.sin(angle + wide) * far * 1.2);
      ctx.closePath();
    }
    ctx.fill();
  }
  ctx.restore();
};

/** A ring of light that runs out from the figure on a hit. */
const shockWave = (ctx: Ctx, W: number, H: number, cy: number, pulse: Pulse, amount: number) => {
  const alpha = clamp(pulse.force * amount * Math.exp(-5 * pulse.ago) * 0.95);
  if (alpha < 0.03) return;
  const r = Math.hypot(W, H) * (0.1 + 0.55 * (1 - Math.exp(-6 * pulse.ago)));
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  for (const [size, wide, part] of [
    [1, 26, 0.3],
    [1, 7, 1],
    [0.84, 3, 0.55],
  ]) {
    ctx.beginPath();
    ctx.arc(W / 2, cy, r * size, 0, Math.PI * 2);
    ctx.lineWidth = wide * (1 + pulse.ago * 4);
    ctx.strokeStyle = rgba("#ffffff", alpha * part);
    ctx.stroke();
  }
  ctx.restore();
};

/** The glow behind everything: light in the middle, the colour, then black corners. */
export const drawBeastBackground = (ctx: Ctx, scene: Scene, index: number, local: number, clip: Clip = NO_CLIP) => {
  const tall = isTall(scene);
  const { W, H } = sizeOf(tall);
  const { look } = scene.settings;
  const colour = themeOf(look).from;
  const moves = beastOf(look);
  const pulse = pulseAt(scene.still ? undefined : scene.songs[index]?.levels, local);
  ctx.save();
  ctx.scale(S, S);
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, W, H);
  clip(ctx, "photo", { x: 0, y: 0, w: W, h: H }, () => {
    const middle = H * (tall ? 0.42 : 0.5);
    const flash = pulse.flash && strengthOf(moves, "flash") > 0;
    const breath = scene.still ? 0 : 0.02 * moves.sway * Math.sin((local / FPS) * 0.8);
    const wide = 1 + breath + 0.2 * pulse.punch * moves.glow + 0.03 * pulse.note * moves.sway;
    ctx.save();
    shaken(ctx, W, H, pulse, strengthOf(moves, "shake"));
    ctx.save();
    ctx.translate(W / 2, middle);
    // An ellipse as wide as the video, so the corners are black in both shapes.
    ctx.scale((W / 2) * wide, (H / 2) * wide);
    const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, 1.42);
    glow.addColorStop(0, mix(colour, 255, 0.5));
    glow.addColorStop(0.2, mix(colour, 255, 0.24));
    glow.addColorStop(0.42, colour);
    glow.addColorStop(0.62, mix(colour, 0, 0.28));
    glow.addColorStop(0.8, mix(colour, 0, 0.62));
    glow.addColorStop(0.93, mix(colour, 0, 0.93));
    glow.addColorStop(1, "#000");
    ctx.fillStyle = glow;
    if (flash) ctx.fillStyle = "#000";
    ctx.fillRect(-2, -2, 4, 4);
    const light = clamp((0.72 * pulse.hit + 0.12 * pulse.note) * moves.glow, 0, 0.9);
    if (light > 0.01 && !flash) {
      const flash = ctx.createRadialGradient(0, 0, 0, 0, 0, 0.95);
      flash.addColorStop(0, rgba("#ffffff", light));
      flash.addColorStop(0.4, rgba(colour, light * 0.6));
      flash.addColorStop(1, rgba(colour, 0));
      ctx.globalCompositeOperation = "lighter";
      ctx.fillStyle = flash;
      ctx.fillRect(-2, -2, 4, 4);
    }
    ctx.restore();
    speedLines(ctx, W, H, middle, pulse, strengthOf(moves, "lines"), flash ? colour : "#ffffff");
    shockWave(ctx, W, H, middle, pulse, strengthOf(moves, "wave"));
    ctx.restore();
    const dim = scene.songs[index]?.dim ?? look.dim;
    if (dim > 0) {
      ctx.fillStyle = `rgba(0,0,0,${clamp(dim * 0.8)})`;
      ctx.fillRect(0, 0, W, H);
    }
  });
  ctx.restore();
};

/**
 * Takes a plain background away: from the top and the sides it spreads over every pixel close to
 * the colour it came from, also when that colour slowly changes. Returns how much was taken, 0–1.
 */
const removeBack = (image: ImageData, cut: number) => {
  const { data, width: w, height: h } = image;
  const limit = (18 + 150 * cut) ** 2;
  const gone = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  // The colour each taken pixel carries on: mostly the one it came from.
  const seed = new Uint8ClampedArray(w * h * 3);
  let end = 0;
  const take = (at: number, r: number, g: number, b: number) => {
    if (gone[at]) return;
    const [pr, pg, pb] = [data[at * 4], data[at * 4 + 1], data[at * 4 + 2]];
    if ((pr - r) ** 2 + (pg - g) ** 2 + (pb - b) ** 2 > limit) return;
    gone[at] = 1;
    seed[at * 3] = r * 0.9 + pr * 0.1;
    seed[at * 3 + 1] = g * 0.9 + pg * 0.1;
    seed[at * 3 + 2] = b * 0.9 + pb * 0.1;
    queue[end++] = at;
  };
  // The background is the usual colour of the top corners: a figure that touches an edge stays.
  const corners = [0, 1].map((side) => {
    const span = Math.max(1, Math.round(Math.min(w, h) * 0.06));
    const sum = [0, 0, 0];
    for (let y = 0; y < span; y++)
      for (let x = 0; x < span; x++) {
        const at = (y * w + (side ? w - 1 - x : x)) * 4;
        for (let c = 0; c < 3; c++) sum[c] += data[at + c] / (span * span);
      }
    return sum as [number, number, number];
  });
  for (let x = 0; x < w; x++) take(x, ...corners[x < w / 2 ? 0 : 1]);
  for (let y = 0; y < h; y++) {
    take(y * w, ...corners[0]);
    take(y * w + w - 1, ...corners[1]);
  }
  for (let i = 0; i < end; i++) {
    const at = queue[i];
    const x = at % w;
    const c = [seed[at * 3], seed[at * 3 + 1], seed[at * 3 + 2]] as const;
    if (x > 0) take(at - 1, ...c);
    if (x < w - 1) take(at + 1, ...c);
    if (at >= w) take(at - w, ...c);
    if (at < w * (h - 1)) take(at + w, ...c);
  }
  const part = end / (w * h);
  if (part < 0.06 || part > 0.94) return part;
  // A soft edge: each pixel is as clear as the pixels round it are gone.
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const at = y * w + x;
      if (gone[at]) {
        data[at * 4 + 3] = 0;
        continue;
      }
      let near = 0;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const [nx, ny] = [x + dx, y + dy];
          if (nx >= 0 && nx < w && ny >= 0 && ny < h) near += gone[ny * w + nx];
        }
      if (near) data[at * 4 + 3] *= clamp(1 - near / 6);
    }
  return part;
};

/** `calm`: 1 for a dark figure with bright eyes, less when much of it is bright, so it does not turn white. */
type Figure = { image: HTMLCanvasElement; light: HTMLCanvasElement; calm: number };
/**
 * A picture as the figure: a see-through one as it is, a plain background taken away, and a photo
 * with a busy background faded out at its edges. Without the empty room round it. `light` is its
 * brightest parts, blurred: the eyes. The last few are kept.
 */
const cachedFigures: { key: unknown[]; figure: Figure }[] = [];
const figureOf = (photo: Pic, cut: number, mono: boolean): Figure => {
  const key = [photo, cut, mono];
  const kept = cachedFigures.find((c) => key.every((v, i) => v === c.key[i]));
  if (kept) return kept.figure;
  const k = Math.min(1, 1500 / Math.max(photo.width, photo.height));
  const whole = canvas(photo.width * k, photo.height * k);
  const { width: w, height: h } = whole;
  const g = whole.getContext("2d", { willReadFrequently: true })!;
  g.imageSmoothingQuality = "high";
  g.drawImage(photo, 0, 0, w, h);
  const pixels = g.getImageData(0, 0, w, h);
  const { data } = pixels;
  let clear = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] < 20) clear++;
  if (clear < w * h * 0.02 && cut > 0) {
    const part = removeBack(pixels, cut);
    if (part >= 0.06 && part <= 0.94) g.putImageData(pixels, 0, 0);
    else {
      g.globalCompositeOperation = "destination-in";
      const fade = (gradient: CanvasGradient, from: number, to: number) => {
        gradient.addColorStop(0, "rgba(0,0,0,0)");
        gradient.addColorStop(from, "#000");
        gradient.addColorStop(to, "#000");
        gradient.addColorStop(1, to < 1 ? "rgba(0,0,0,0)" : "#000");
        g.fillStyle = gradient;
        g.fillRect(0, 0, w, h);
      };
      fade(g.createLinearGradient(0, 0, w, 0), 0.22, 0.78);
      fade(g.createLinearGradient(0, 0, 0, h), 0.25, 1);
      g.globalCompositeOperation = "source-over";
    }
  }
  // Only the part with something in it.
  const seen = g.getImageData(0, 0, w, h).data;
  let [left, top, right, bottom] = [w, h, 0, 0];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (seen[(y * w + x) * 4 + 3] > 4) {
        if (x < left) left = x;
        if (x > right) right = x;
        if (y < top) top = y;
        bottom = y;
      }
  if (right <= left || bottom <= top) [left, top, right, bottom] = [0, 0, w - 1, h - 1];
  const image = canvas(right - left + 1, bottom - top + 1);
  const f = image.getContext("2d")!;
  if (mono) f.filter = "grayscale(1) contrast(1.35) brightness(0.92)";
  f.drawImage(whole, -left, -top);
  // Made small first: thin white lines turn grey and drop out, so only real light is left.
  const small = canvas(image.width / 10, image.height / 10);
  const s = small.getContext("2d")!;
  s.imageSmoothingQuality = "high";
  s.drawImage(image, 0, 0, small.width, small.height);
  const light = canvas(small.width, small.height);
  const l = light.getContext("2d", { willReadFrequently: true })!;
  l.filter = "brightness(0.62) contrast(7) blur(2.5px)";
  l.drawImage(small, 0, 0);
  const lit = l.getImageData(0, 0, light.width, light.height).data;
  let [bright, all] = [0, 1];
  for (let i = 0; i < lit.length; i += 4) {
    all += lit[i + 3];
    if (lit[i + 1] > 90) bright += lit[i + 3];
  }
  const figure = { image, light, calm: clamp((0.08 * all) / Math.max(1, bright), 0.15, 1) };
  cachedFigures.unshift({ key, figure });
  cachedFigures.length = Math.min(cachedFigures.length, 5);
  return figure;
};

/** Where the figure stands: its feet at the bottom of the video, moved and sized by X, Y and Zoom. */
const standing = (figure: Figure, frame: PhotoFrame, tall: boolean) => {
  const { W, H } = sizeOf(tall);
  const { width, height } = figure.image;
  const k = Math.min((H * (tall ? 0.62 : 0.8)) / height, (W * (tall ? 1.5 : 0.82)) / width) * frame.zoom;
  const w = width * k;
  const h = height * k;
  return {
    x: W / 2 - w / 2 + (0.5 - frame.x) * W,
    // A little below the edge, so it still stands on it while it moves.
    y: H + 26 - h + Math.max(0, 0.5 - frame.y) * H,
    w,
    h,
  };
};

type TextPart = "title" | "list" | "credit";
type Piece = { text: string; x: number; y: number };
/**
 * One of the texts, ready to draw: its letters, size and place. The title fills the width of the
 * video; in 16:9 with a gap in its middle for the head, in 9:16 on two lines above it.
 */
const lineOf = (ctx: Ctx, part: TextPart, raw: string, look: Look, type: Typography, tall: boolean) => {
  const { W, H } = sizeOf(tall);
  const style = type[part];
  const text = cased(raw, style.case).trim();
  const khmer = isKhmer(text);
  const own = style.fit === false;
  const space = khmer && style.letterSpacing === BEAST_TYPE[part].letterSpacing ? 0 : style.letterSpacing;
  const use = (px: number) => {
    ctx.font = fontOf(ctx, style, px, `"Montserrat UI", ${family(look.khmerFont)}`, part === "title" ? 900 : 600).css;
    ctx.letterSpacing = `${(px * space) / 100}px`;
  };
  // Letter spacing also follows the last letter, which nobody sees.
  const measure = (t: string, px: number) => ctx.measureText(t).width - (px * space) / 100;
  let lines = [text];
  let gap = 0;
  use(100);
  if (part === "title") {
    // The space nearest to the middle splits it.
    const spaces = [...text.matchAll(/\s+/g)].map((m) => m.index);
    const half = measure(text, 100) / 2;
    const off = (i: number) => Math.abs(measure(text.slice(0, i), 100) - half);
    const at = spaces.sort((a, b) => off(a) - off(b))[0];
    if (at !== undefined && (tall || beastOf(look).gap > 0)) lines = [text.slice(0, at), text.slice(at).trim()];
    if (!tall && lines.length > 1) gap = beastOf(look).gap;
  }
  const beside = !tall && lines.length > 1;
  const total = (px: number) => {
    const widths = lines.map((l) => measure(l, px));
    return beside ? widths[0] + widths[1] + gap : Math.max(...widths);
  };
  const base = style.size * (tall && part !== "title" ? 1.15 : 1);
  const room = part === "title" ? W - (tall ? 56 : 112) : part === "credit" ? W - 100 : tall ? W - 120 : 380;
  let px = base;
  use(px);
  if (!own) {
    // The title grows and shrinks to the width; the small lines only shrink.
    const most = part === "title" ? (khmer ? 150 : tall ? 210 : 200) : base;
    const free = room - gap;
    px = clamp((px * free) / Math.max(1, total(px) - gap), 8, most);
    use(px);
  }
  const limit = own ? W - 20 : room + 1;
  if (!beside) lines = lines.map((l) => ellipsis(ctx, l, limit + (px * space) / 100));
  const width = total(px);
  const align = part === "list" && !tall ? "left" : "center";
  const step = px * (khmer ? 1.3 : 0.88);
  const high = part === "title" && !beside ? (lines.length - 1) * step : 0;
  const by = tall ? (type.tall ?? {}) : type;
  const mid =
    part === "title" ? (tall ? 295 + (lines.length > 1 ? 0 : 70) : 248) : part === "credit" ? (tall ? 172 : 136) : 0;
  const x = clamp((align === "left" ? 34 : W / 2 - width / 2) + (by[`${part}X`] ?? 0), 8, Math.max(8, W - width - 8));
  const y = clamp(
    (part === "list" ? (tall ? H - 250 : H - 38) : mid) + (by[`${part}Y`] ?? 0),
    px * 0.45,
    H - px * 0.45 - high,
  );
  const pieces: Piece[] = beside
    ? [
        { text: lines[0], x, y },
        { text: lines[1], x: x + measure(lines[0], px) + gap, y },
      ]
    : lines.map((l, i) => ({
        text: l,
        x: align === "left" ? x : x + (width - measure(l, px)) / 2,
        y: y + i * step,
      }));
  return { style, size: px, pieces, x, y, width, high };
};
type Line = ReturnType<typeof lineOf>;
const boxOf = (l: Line) => ({ x: l.x - 6, y: l.y - l.size * 0.5, w: l.width + 12, h: l.high + l.size });
/** Fills a text and, when the style has one, its outline; `force` puts `colour` in place of its own. */
const writeLine = (ctx: Ctx, l: Line, colour: string, force = false) => {
  const style: TextStyle = l.style;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  for (const { text, x, y } of l.pieces) {
    const base = y + l.size * 0.35;
    ctx.fillStyle = rgba(force ? colour : (style.color ?? colour), style.opacity ?? 1);
    if (style.stroke > 0 && (style.strokeWidth ?? 1) > 0) {
      ctx.strokeStyle = rgba(style.strokeColor ?? "#000000", style.stroke);
      ctx.lineWidth = (style.strokeWidth ?? 1) * (style.strokeAlign === "outside" ? 2 : 1);
      ctx.lineJoin = "round";
      ctx.strokeText(text, x, base);
    }
    ctx.fillText(text, x, base);
  }
};

let measurer: Ctx | null = null;
/** Where the texts are, in the design's pixels: to pick them in the preview and drag them. */
export const beastRects = ({ look, words, layout }: Settings, song: string | undefined) => {
  const g = (measurer ??= canvas(8, 8).getContext("2d")!);
  const type = typeOf(look);
  const at = (part: TextPart, text: string | undefined) =>
    text?.trim() ? boxOf(lineOf(g, part, text, look, type, layout === "portrait")) : null;
  return { title: at("title", words.title), list: at("list", song), credit: at("credit", words.subtitle) };
};

/** One speck out of focus, made once. */
let speck: HTMLCanvasElement | null = null;
const speckOf = () => {
  if (speck) return speck;
  speck = canvas(64, 64);
  const g = speck.getContext("2d")!;
  const soft = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  soft.addColorStop(0, "rgba(0,0,0,0.9)");
  soft.addColorStop(0.35, "rgba(0,0,0,0.75)");
  soft.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = soft;
  g.fillRect(0, 0, 64, 64);
  return speck;
};

/** Black dust drifting up: most of it fine and sharp, some near and out of focus. The bass throws it outwards. */
const drawDust = (ctx: Ctx, W: number, H: number, t: number, amount: number, burst: number) => {
  const many = Math.round(150 * Math.min(1.5, amount));
  const image = speckOf();
  ctx.fillStyle = "#000";
  for (let i = 0; i < many; i++) {
    const near = i % 5 === 0;
    const speed = near ? 16 + rand(i + 0.5) * 22 : 6 + rand(i + 0.5) * 14;
    const span = H + 60;
    const homeX = rand(i + 0.1) * W + Math.sin(t * (0.3 + 0.4 * rand(i + 0.7)) + i) * 14;
    const homeY = H + 30 - ((t * speed + rand(i + 0.2) * span) % span);
    const dx = homeX - W / 2;
    const dy = homeY - H * 0.5;
    const far = (burst * (near ? 170 : 100) * (0.5 + rand(i + 0.8))) / (Math.hypot(dx, dy) || 1);
    const r = near ? 5 + rand(i + 0.3) * 6 : 0.9 + rand(i + 0.3) * 1.5;
    ctx.globalAlpha = near ? 0.45 + 0.4 * rand(i + 0.4) : 0.6 + 0.4 * rand(i + 0.4);
    if (near) ctx.drawImage(image, homeX + dx * far - r, homeY + dy * far - r, r * 2, r * 2);
    else {
      ctx.beginPath();
      ctx.arc(homeX + dx * far, homeY + dy * far, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
};

export type BeastLive = {
  scene: Scene;
  index: number;
  /** Seconds of the whole video. */
  t: number;
  /** 0–1 while this song's figure and name fade in over the ones before. */
  change: number;
  /** Frames into the song, with the parts of a frame when the video has more than FPS a second. */
  local: number;
  clip?: Clip;
};

/** Every frame, over the glow: the title, the small line, the dust, the figure and the song's name. */
export const drawBeastLive = (ctx: Ctx, { scene, index, t, change, local, clip = NO_CLIP }: BeastLive) => {
  const { settings, songs } = scene;
  const { look, words } = settings;
  const tall = isTall(scene);
  const { W, H } = sizeOf(tall);
  const moves = beastOf(look);
  const type = typeOf(look);
  const colour = themeOf(look).from;
  const pulse = pulseAt(scene.still ? undefined : songs[index]?.levels, local);
  const hit = pulse.hit * moves.hits;
  const punch = pulse.punch * moves.hits;
  const slam = pulse.punch * strengthOf(moves, "slam");
  const beams = pulse.hit * strengthOf(moves, "beams");
  const flash = pulse.flash && strengthOf(moves, "flash") > 0;
  const soft = scene.still ? 0 : moves.sway;
  ctx.save();
  ctx.scale(S, S);
  ctx.imageSmoothingQuality = "high";
  shaken(ctx, W, H, pulse, strengthOf(moves, "shake"));

  const text = (part: TextPart, raw: string | undefined, alpha: number) => {
    if (!raw?.trim() || alpha <= 0) return;
    const line = lineOf(ctx, part, raw, look, type, tall);
    clip(ctx, part, boxOf(line), () => {
      ctx.globalAlpha *= alpha;
      if (part === "title") {
        // The title slams at the viewer with the bass, behind the figure, and leaves an echo.
        const around = (zoom: number) => {
          ctx.translate(W / 2, line.y + line.high / 2);
          ctx.scale(zoom, zoom);
          ctx.translate(-W / 2, -line.y - line.high / 2);
        };
        around(1 + 0.085 * slam);
        const echo = clamp(pulse.force * strengthOf(moves, "slam") * Math.exp(-7 * pulse.ago) * 0.45);
        if (echo > 0.03) {
          ctx.save();
          ctx.globalAlpha *= echo;
          around(1.03 + 0.2 * (1 - Math.exp(-7 * pulse.ago)));
          writeLine(ctx, line, flash ? colour : "#000000", flash);
          ctx.restore();
        }
      }
      if (part === "list") {
        ctx.shadowColor = "rgba(0,0,0,0.8)";
        ctx.shadowBlur = 10 * ctx.getTransform().a;
      }
      writeLine(ctx, line, part === "list" ? "#ffffff" : flash ? colour : "#000000", flash && part !== "list");
    });
    ctx.letterSpacing = "0px";
  };

  const drawFigure = () =>
    clip(ctx, "panel", { x: 0, y: 0, w: W, h: H }, () => {
      const one = (i: number, alpha: number) => {
        const photo = photoFor(scene, i) as Pic | null;
        if (!photo || alpha <= 0) return;
        const figure = figureOf(photo, moves.cut, moves.mono);
        const at = standing(figure, songs[i]?.frame ?? settings.photo, tall);
        const foot = at.y + at.h;
        const mid = at.x + at.w / 2;
        const around = (zoom: number, draw: () => void) => {
          ctx.save();
          ctx.translate(
            mid + soft * 4 * Math.sin(t * 0.7) + 5 * pulse.x * moves.hits,
            foot + soft * (2 * Math.sin(t * 1.1) - 3 * pulse.note),
          );
          ctx.rotate(soft * 0.004 * Math.sin(t * 0.55) + 0.012 * pulse.turn * moves.hits);
          // It breathes, and comes at the viewer on the bass, from its feet so no edge shows.
          const big = zoom * (1 + soft * (0.008 + 0.008 * Math.sin(t * 1.3) + 0.012 * pulse.note) + 0.2 * punch);
          ctx.scale(big, big);
          ctx.translate(-mid, -foot);
          draw();
          ctx.restore();
        };
        const base = ctx.globalAlpha;
        // Its white lines fly on towards the viewer, twice; behind it, so its face stays whole and clear.
        for (const [far, part] of [
          [0.22, 0.6],
          [0.5, 0.4],
        ]) {
          const ghost = pulse.force * Math.min(1, moves.hits) * Math.exp(-7 * pulse.ago) * part * figure.calm;
          if (ghost > 0.03)
            around(1 + far * (1 - Math.exp(-8 * pulse.ago)) * moves.hits, () => {
              ctx.globalCompositeOperation = "lighter";
              ctx.globalAlpha = base * alpha * ghost;
              ctx.drawImage(figure.image, at.x, at.y, at.w, at.h);
            });
        }
        around(1, () => {
          ctx.globalAlpha = base * alpha;
          ctx.drawImage(figure.image, at.x, at.y, at.w, at.h);
          // The light of the eyes: softly always, bright on the bass.
          const shine = scene.still ? 0.25 : clamp(0.22 + 0.25 * pulse.note * soft + hit * figure.calm) * moves.glow;
          ctx.globalCompositeOperation = "lighter";
          ctx.globalAlpha = base * alpha * clamp(shine);
          ctx.drawImage(figure.light, at.x, at.y, at.w, at.h);
          // Its eyes throw their light out to both sides.
          const beam = beams * figure.calm * moves.glow;
          if (beam > 0.05)
            for (let i = 1; i <= 16; i++)
              for (const side of [-1, 1]) {
                ctx.globalAlpha = base * alpha * clamp(0.62 * beam * (1 - i / 17) ** 1.6);
                ctx.drawImage(figure.light, at.x + side * i * W * 0.017 * (0.6 + 0.5 * beam), at.y, at.w, at.h);
              }
        });
      };
      // Songs with the same picture and place keep one figure; another one fades in over it.
      const same =
        index === 0 ||
        (photoFor(scene, index) === photoFor(scene, index - 1) && songs[index]?.frame === songs[index - 1]?.frame);
      if (!same && change < 1) one(index - 1, 1 - change);
      one(index, same ? 1 : change);
    });

  const draw: Record<BeastPart, () => void> = {
    title: () => text("title", words.title, 1),
    credit: () => text("credit", words.subtitle, 1),
    eyebrow: () =>
      clip(ctx, "eyebrow", { x: 0, y: 0, w: W, h: H }, () =>
        drawDust(ctx, W, H, t, moves.dust, pulse.burst * moves.hits),
      ),
    panel: drawFigure,
    list: () => text("list", songs[index]?.title, index === 0 || scene.still ? 1 : change),
  };
  for (const id of beastOrder(look).reverse()) draw[id]();
  ctx.restore();
};
