import type { Scene } from "../renderer";
import type { CtaWhen, Look, OverlayVideo, PhotoFrame, Settings, TextStyle, WavePlace } from "../../types";
import { BANDS, FPS } from "../audio";
import { type Clip, NO_CLIP } from "../clips";
import { type Ctx, canvas, cased, clamp, family } from "../../utils/draw";
import { fontOf, motionAt, rgba, typeOf } from "./PlayCard";
import { photoFor } from "./PlayerCard";

/**
 * "Hustle" template: a sharp cut-out of the artist stands still while the background behind it goes
 * through three moods in a loop: as it is, a bright pink and yellow flash, near black, and back.
 * A small white waveform is at the top right, a button that turns through four faces at the bottom
 * right, and after half a minute a soft video-tape texture comes over the picture.
 * Everything is drawn from the video's time and fixed seeds, so a moment always looks the same.
 * Drawn in 1920 × 1080 pixels, or 1080 × 1920 for 9:16.
 */

type Pic = CanvasImageSource & { width: number; height: number };
type Rect = { x: number; y: number; w: number; h: number };
const isTall = (settings: Settings) => settings.layout === "portrait";
const sizeOf = (tall: boolean) => (tall ? { W: 1080, H: 1920 } : { W: 1920, H: 1080 });

/** How Hustle looks and moves until you change it. */
export const HUSTLE = {
  /** The pink flash and the dark: off, so a photo keeps its own colours until you switch it on. */
  mood: false,
  strength: 1,
  /** Seconds of one loop, and when in the video the first one starts. */
  loop: 3.05,
  start: 7.3,
  /** The flash: its midtones and its highlights. */
  pink: "#ff2f92",
  yellow: "#ffd84a",
  dark: 1,
  /** The cut-out gets darker and lighter with the background. */
  cutLight: true,
  /** Effects the app draws itself: off, as overlay videos of your own take their place. */
  ghosts: false,
  lightning: false,
  vhs: false,
  vhsStart: 33.5,
  cta: "songs" as CtaWhen,
  faces: ["SUBSCRIBE", "LIKE", "FOLLOW", "SHARE"],
  overlays: [] as OverlayVideo[],
};
export const hustleOf = (look: Look) => ({ ...HUSTLE, ...look.hustle });
/** Where the cut-out stands: its own place for each shape of video. 0.5 and 0.5: in the middle, on the bottom edge. */
export const CUTOUT: PhotoFrame = { x: 0.5, y: 0.5, zoom: 1 };
export const cutoutOf = (look: Look, tall: boolean): PhotoFrame =>
  (tall ? look.hustle?.cutTall : look.hustle?.cut) ?? CUTOUT;
/** The middle of the waveform, 0–1 across and down, and its size. In 9:16 it is below TikTok's own buttons. */
const WAVE: WavePlace = { x: 1795.5 / 1920, y: 63 / 1080, size: 1 };
const WAVE_TALL: WavePlace = { x: 0.5, y: 0.13, size: 1.7 };
export const waveOf = (look: Look, tall: boolean): WavePlace =>
  tall ? { ...WAVE_TALL, ...look.hustle?.waveTall } : { ...WAVE, ...look.hustle?.wave };

/** A number from 0 to 1 that is always the same for the same `n` and `salt`. */
const rand = (n: number, salt = 0) => {
  let h = Math.imul(n | 0, 0x9e3779b1) ^ Math.imul((salt + 1) | 0, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
};
const ease = (p: number) => p * p * (3 - 2 * p);
/** The value of a curve at `t`, eased between its points. */
const along = (points: [number, number][], t: number) => {
  if (t <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    const [at, value] = points[i];
    if (t > at) continue;
    const [from, before] = points[i - 1];
    return before + (value - before) * ease((t - from) / (at - from));
  }
  return points[points.length - 1][1];
};

/** Keeps the last few things made for a key, as the preview, an export and the small pictures take turns. */
const keeper = <T>(most: number) => {
  const kept: { key: unknown[]; value: T }[] = [];
  return (key: unknown[], make: () => T): T => {
    const at = kept.findIndex((k) => k.key.length === key.length && key.every((v, i) => v === k.key[i]));
    if (at === 0) return kept[0].value;
    const entry = at > 0 ? kept.splice(at, 1)[0] : { key, value: make() };
    kept.unshift(entry);
    kept.length = Math.min(kept.length, most);
    return entry.value;
  };
};

// ---------------------------------------------------------------- the loop of moods

/** The loop's moments, in seconds: how much of the dark version shows, and the light on the cut-out. */
const DARK: [number, number][] = [
  [0.95, 0],
  [1.15, 0.5],
  [1.4, 1],
  [1.65, 0.84],
  [1.9, 0.53],
  [2.15, 0.16],
  [2.4, 0],
];
const CUT_LIGHT: [number, number][] = [
  [0, 1],
  [0.1, 1.03],
  [0.95, 1.03],
  [1.15, 0.75],
  [1.4, 0.57],
  [1.65, 0.67],
  [1.9, 0.82],
  [2.15, 0.96],
  [2.4, 1],
];
const SETTLE: [number, number][] = [
  [0.1, 1],
  [0.95, 0.82],
  [1.4, 0.7],
];
/** The mood at `t` seconds of the video. */
const moodAt = (look: Look, t: number) => {
  const moves = hustleOf(look);
  const loop = clamp(moves.loop, 2, 8);
  const since = t - moves.start;
  if (since < 0) return null;
  const number = Math.floor(since / loop + 1e-9);
  // A short loop plays the same moments a little faster, and never more than one flash in 2 seconds.
  const at = Math.max(0, since - number * loop) / Math.min(1, loop / 2.5);
  return {
    number,
    at,
    /** Seconds since this loop began, and how long it is. */
    since: Math.max(0, since - number * loop),
    loop,
    /** How much of the bright version is uncovered, and how strong it is. */
    flash: at < 0.1 ? at / 0.1 : at < 1.4 ? 1 : 0,
    bright: along(SETTLE, at),
    dark: along(DARK, at),
    cut: along(CUT_LIGHT, at),
  };
};
/** The light on the cut-out, 1 as in its picture. */
const cutLightAt = (look: Look, t: number, total: number) => {
  const moves = hustleOf(look);
  if (!moves.mood || !moves.cutLight || look.hidden?.includes("mood")) return 1;
  const light = moodAt(look, t)?.cut ?? 1;
  return 1 + (light - 1) * moves.strength * motionAt(look, "mood", t, total).alpha;
};

// ---------------------------------------------------------------- clouds

const CLOUD = { w: 192, h: 108 };
let cloud: Float32Array | null = null;
/**
 * Clouds from seeded noise, made once: each point's rank, 0–1, so that uncovering up to 0.3 shows
 * three tenths of the picture.
 */
const cloudOf = () => {
  if (cloud) return cloud;
  const { w, h } = CLOUD;
  const sum = new Float32Array(w * h);
  [4, 8, 16, 32].forEach((cells, octave) => {
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const gx = (x / w) * cells;
        const gy = (y / h) * cells * 0.5625;
        const [cx, cy] = [Math.floor(gx), Math.floor(gy)];
        const [fx, fy] = [ease(gx - cx), ease(gy - cy)];
        const at = (i: number, j: number) => rand((cy + j) * 97 + cx + i, 40 + octave);
        const top = at(0, 0) + (at(1, 0) - at(0, 0)) * fx;
        const low = at(0, 1) + (at(1, 1) - at(0, 1)) * fx;
        sum[y * w + x] += (top + (low - top) * fy) * 0.5 ** octave;
      }
  });
  const order = Uint32Array.from(sum, (_, i) => i).sort((a, b) => sum[a] - sum[b]);
  const rank = new Float32Array(w * h);
  order.forEach((i, n) => (rank[i] = n / (order.length - 1)));
  return (cloud = rank);
};

type Mask = { key: string; image: HTMLCanvasElement };
const masks: Record<"cover" | "edge", Mask[]> = { cover: [], edge: [] };
/**
 * The clouds uncovered up to `shown` (0–1), as a small picture in `colour`: whole ("cover"), or only
 * the soft edge that moves ("edge"). Each loop has the clouds another way round.
 */
const cloudMask = (kind: "cover" | "edge", shown: number, turn: number, colour: [number, number, number]) => {
  const key = `${shown.toFixed(4)} ${turn} ${colour}`;
  const list = masks[kind];
  const kept = list.find((m) => m.key === key);
  if (kept) return kept.image;
  const { w, h } = CLOUD;
  const mask = list.length < 2 ? { key, image: canvas(w, h) } : list.pop()!;
  mask.key = key;
  list.unshift(mask);
  const g = mask.image.getContext("2d")!;
  const pixels = g.createImageData(w, h);
  const clouds = cloudOf();
  const soft = 0.2;
  const line = shown * (1 + 2 * soft) - soft;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const rank = clouds[(turn & 2 ? h - 1 - y : y) * w + (turn & 1 ? w - 1 - x : x)];
      const a = ease(clamp((line - rank) / (2 * soft) + 0.5));
      const i = (y * w + x) * 4;
      [pixels.data[i], pixels.data[i + 1], pixels.data[i + 2]] = colour;
      pixels.data[i + 3] = 255 * (kind === "cover" ? a : 4 * a * (1 - a));
    }
  g.putImageData(pixels, 0, 0);
  return mask.image;
};

/** Lays clouds over the whole picture; a tall one shows the middle of them, so they are not stretched. */
const layClouds = (ctx: Ctx, image: HTMLCanvasElement, W: number, H: number) => {
  const wide = Math.min(image.width, (image.height * W) / H);
  ctx.drawImage(image, (image.width - wide) / 2, 0, wide, image.height, 0, 0, W, H);
};

// ---------------------------------------------------------------- the background

const bytes = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) || 0);

const grades = keeper<HTMLCanvasElement>(4);
/** The photo overexposed: pink in its midtones, yellow and cream in its light. Made once for a photo and its colours. */
const brightOf = (photo: Pic, pink: string, yellow: string) =>
  grades([photo, pink, yellow], () => {
    const k = Math.min(1, 1600 / Math.max(photo.width, photo.height));
    const image = canvas(photo.width * k, photo.height * k);
    const g = image.getContext("2d", { willReadFrequently: true })!;
    g.imageSmoothingQuality = "high";
    g.drawImage(photo, 0, 0, image.width, image.height);
    const pixels = g.getImageData(0, 0, image.width, image.height);
    const { data } = pixels;
    const stops: [number, number[]][] = [
      [0, bytes(pink).map((v) => v * 0.5)],
      [0.42, bytes(pink)],
      [0.74, bytes(yellow)],
      [1, [255, 250, 226]],
    ];
    const map = Array.from({ length: 256 }, (_, n) => {
      const light = clamp(0.16 + 1.6 * (n / 255) ** 0.72);
      const i = Math.max(
        1,
        stops.findIndex(([at]) => light <= at),
      );
      const [[a, from], [b, to]] = [stops[i - 1], stops[i]];
      return from.map((v, c) => v + ((to[c] - v) * (light - a)) / (b - a));
    });
    for (let i = 0; i < data.length; i += 4) {
      const light = Math.round(0.3 * data[i] + 0.59 * data[i + 1] + 0.11 * data[i + 2]);
      const tone = map[light];
      for (let c = 0; c < 3; c++) {
        // The photo's own colours stay in it, stronger and lighter.
        const own = light + (data[i + c] - light) * 1.8;
        data[i + c] = tone[c] * 0.7 + own * 1.7 * 0.3;
      }
    }
    g.putImageData(pixels, 0, 0);
    return image;
  });

/** A picture split as on an old tape: its red a little to the left, its green and blue to the right. */
const splitOf = (image: HTMLCanvasElement, by: number) => {
  const { width, height } = image;
  const out = canvas(width, height);
  const g = out.getContext("2d")!;
  g.fillStyle = "#000";
  g.fillRect(0, 0, width, height);
  const part = canvas(width, height);
  const p = part.getContext("2d")!;
  for (const [colour, dx] of [
    ["#ff0000", -by],
    ["#00ffff", by],
  ] as const) {
    p.globalCompositeOperation = "source-over";
    p.drawImage(image, 0, 0);
    p.globalCompositeOperation = "multiply";
    p.fillStyle = colour;
    p.fillRect(0, 0, width, height);
    g.globalCompositeOperation = "lighter";
    g.drawImage(part, dx, 0);
  }
  // The edges, where one of the two has moved away, are filled with the picture as it is.
  const edge = Math.ceil(by);
  g.globalCompositeOperation = "source-over";
  for (const x of [0, width - edge]) g.drawImage(image, x, 0, edge, height, x, 0, edge, height);
  return out;
};

type Plates = { plain: HTMLCanvasElement; bright: HTMLCanvasElement; tape?: Omit<Plates, "tape"> };
const plates = keeper<Plates>(4);
/** The background over the whole video, as it is and bright, made once while the photo, its place and the size stay the same. */
const platesOf = (photo: Pic, frame: PhotoFrame, dim: number, look: Look, k: number, tall: boolean) => {
  const { pink, yellow } = hustleOf(look);
  return plates([photo, frame.x, frame.y, frame.zoom, dim, pink, yellow, k, tall], () => {
    const { W, H } = sizeOf(tall);
    const paint = (source: Pic) => {
      const image = canvas(W * k, H * k);
      const g = image.getContext("2d")!;
      g.imageSmoothingQuality = "high";
      g.scale(image.width / W, image.height / H);
      const zoom = Math.max(W / source.width, H / source.height) * frame.zoom;
      const [w, h] = [source.width * zoom, source.height * zoom];
      g.fillStyle = "#000";
      g.fillRect(0, 0, W, H);
      g.drawImage(source, (W - w) * frame.x, (H - h) * frame.y, w, h);
      return { image, g };
    };
    const plain = paint(photo);
    plain.g.fillStyle = `rgba(0,0,0,${clamp(dim * 0.7)})`;
    plain.g.fillRect(0, 0, W, H);
    const bright = paint(brightOf(photo, pink, yellow));
    // Three flat bands of colour with hard edges; teal and yellow need a little more to be seen on the pink.
    for (const [colour, from, to, alpha] of [
      ["#18c7c0", 0, 0.16, 0.5],
      [pink, 0.16, 0.83, 0.35],
      [yellow, 0.83, 1, 0.42],
    ] as const) {
      bright.g.fillStyle = rgba(colour, alpha);
      bright.g.fillRect(0, Math.round(H * from), W, Math.round(H * to) - Math.round(H * from));
    }
    return { plain: plain.image, bright: bright.image };
  });
};

const works: HTMLCanvasElement[] = [];
/** A spare canvas of a size, to mask a picture in; one for each of the last sizes. */
const workOf = (width: number, height: number) => {
  let work = works.find((c) => c.width === width && c.height === height);
  if (!work) {
    work = canvas(width, height);
    works.unshift(work);
    works.length = Math.min(works.length, 3);
  }
  return work;
};

// ---------------------------------------------------------------- ghost shapes and lightning

type Draw = (g: Ctx, w: number, h: number) => void;
/** Simple signs as on a tape deck or a digital display, in a box of `w` × `h`. */
const digit =
  (on: string): Draw =>
  (g, w, h) => {
    const m = h / 2;
    const lines: Record<string, [number, number, number, number]> = {
      a: [0, 0, w, 0],
      b: [w, 0, w, m],
      c: [w, m, w, h],
      d: [0, h, w, h],
      e: [0, m, 0, h],
      f: [0, 0, 0, m],
      g: [0, m, w, m],
    };
    for (const s of on) {
      const [x1, y1, x2, y2] = lines[s];
      const [gx, gy] = [Math.sign(x2 - x1) * 7, Math.sign(y2 - y1) * 7];
      g.moveTo(x1 + gx, y1 + gy);
      g.lineTo(x2 - gx, y2 - gy);
    }
  };
const SIGNS: [number, Draw][] = [
  [0.55, digit("abged")],
  [0.55, digit("abgcd")],
  [0.55, digit("fgbc")],
  [0.55, digit("abcdefg")],
  [
    0.8,
    (g, w, h) => {
      g.moveTo(0, 0);
      g.lineTo(w, h / 2);
      g.lineTo(0, h);
      g.closePath();
    },
  ],
  [1, (g, w, h) => g.rect(0, 0, w, h)],
  [
    1.5,
    (g, w, h) => {
      g.moveTo(w * 0.22, 0);
      g.lineTo(0, 0);
      g.lineTo(0, h);
      g.lineTo(w * 0.22, h);
      g.moveTo(w * 0.78, 0);
      g.lineTo(w, 0);
      g.lineTo(w, h);
      g.lineTo(w * 0.78, h);
    },
  ],
  [
    0.7,
    (g, w, h) => {
      g.rect(0, 0, w * 0.34, h);
      g.rect(w * 0.66, 0, w * 0.34, h);
    },
  ],
  [
    1.9,
    (g, w, h) => {
      g.rect(0, 0, w, h);
      for (const x of [0.28, 0.72]) {
        g.moveTo(w * x + h * 0.18, h * 0.5);
        g.arc(w * x, h * 0.5, h * 0.18, 0, Math.PI * 2);
      }
    },
  ],
];
const ghosts = new Map<string, HTMLCanvasElement>();
/** One sign as a blurred white outline, made once in a small and a big size so its blur stays soft in both. */
const ghostOf = (sign: number, big: boolean) => {
  const key = `${sign} ${big}`;
  const kept = ghosts.get(key);
  if (kept) return kept;
  const [ratio, draw] = SIGNS[sign];
  const h = big ? 340 : 150;
  const pad = 24;
  const image = canvas(h * ratio + pad * 2, h + pad * 2);
  const g = image.getContext("2d")!;
  // Only the shadow falls on the canvas: a blur that works in every browser.
  g.shadowColor = "#fff";
  g.shadowBlur = 11;
  g.shadowOffsetX = 4000;
  g.strokeStyle = "#fff";
  g.lineWidth = big ? 15 : 9;
  g.translate(pad - 4000, pad);
  g.beginPath();
  draw(g, h * ratio, h);
  g.stroke();
  ghosts.set(key, image);
  return image;
};
const GHOST_FROM = 2.5;
const drawGhosts = (ctx: Ctx, W: number, H: number, t: number) => {
  // Two rows of turns: one or two signs at a time, with rests.
  for (const [row, turn] of [0.62, 0.83].entries()) {
    const since = t - GHOST_FROM - row * 0.4;
    if (since < 0) continue;
    const n = Math.floor(since / turn) * 2 + row;
    if (rand(n, 1) > 0.72) continue;
    const life = 0.1 + 0.2 * rand(n, 2);
    const at = (since % turn) - rand(n, 3) * (turn - life);
    if (at < 0 || at >= life) continue;
    const high = H * (0.1 + 0.35 * rand(n, 4) ** 1.4);
    const image = ghostOf(Math.floor(rand(n, 5) * SIGNS.length), high > 220);
    const wide = (high * image.width) / image.height;
    const side = rand(n, 6);
    // Mostly near the left and the right side.
    const middle = side < 0.42 ? 0.02 + 0.2 * rand(n, 7) : side < 0.84 ? 0.78 + 0.2 * rand(n, 7) : rand(n, 7);
    ctx.save();
    ctx.globalAlpha *= 0.08 + 0.07 * rand(n, 8);
    ctx.drawImage(image, W * middle - wide / 2, (H - high) * (0.05 + 0.85 * rand(n, 9)), wide, high);
    ctx.restore();
  }
};

/** A bolt from the left edge, at most once in a loop, while the background is dark. */
const drawLightning = (ctx: Ctx, W: number, H: number, look: Look, t: number) => {
  const mood = moodAt(look, t);
  if (!mood || rand(mood.number, 20) > 0.75) return;
  const life = 0.2 + 0.2 * rand(mood.number, 21);
  const at = (mood.at - 1.3 - 0.15 * rand(mood.number, 22)) / life;
  if (at < 0 || at >= 1) return;
  // It lights up, drops, and lights up once more before it goes.
  const alpha = 0.6 * (at < 0.3 ? 1 : at < 0.5 ? 0.35 : at < 0.75 ? 0.9 : 0.9 * (1 - (at - 0.75) * 4));
  const far = W * (0.15 + 0.05 * rand(mood.number, 23)) * (W < H ? 1.5 : 1);
  const top = H * (0.25 + 0.2 * rand(mood.number, 24));
  const fall = H * 0.1 * rand(mood.number, 25);
  const path = new Path2D();
  const points: [number, number][] = [];
  const many = 15;
  for (let i = 0; i <= many; i++) {
    const p = i / many;
    const jump = (rand(mood.number * 50 + i, 26) - 0.5) * H * 0.045;
    points.push([far * p, top + fall * p + (i ? jump : 0)]);
  }
  points.forEach(([x, y], i) => (i ? path.lineTo(x, y) : path.moveTo(x - 4, y)));
  for (const [n, start] of [4, 9].entries()) {
    let [x, y] = points[start];
    path.moveTo(x, y);
    const way = rand(mood.number, 27 + n) < 0.5 ? -1 : 1;
    for (let i = 0; i < 4; i++) {
      x += far * (0.03 + 0.05 * rand(mood.number * 9 + i, 29 + n));
      y += way * H * (0.008 + 0.022 * rand(mood.number * 9 + i, 31 + n));
      path.lineTo(x, y);
    }
  }
  ctx.save();
  ctx.globalAlpha *= clamp(alpha);
  ctx.globalCompositeOperation = "lighter";
  ctx.lineJoin = "round";
  for (const [width, colour] of [
    [22, "rgba(96,70,255,0.12)"],
    [9, "rgba(112,84,255,0.3)"],
    [2.6, "#c9bcff"],
  ] as const) {
    ctx.lineWidth = width;
    ctx.strokeStyle = colour;
    ctx.stroke(path);
  }
  ctx.restore();
};

// ---------------------------------------------------------------- the tape texture

const tapeAt = (look: Look, t: number) => {
  const { vhs, vhsStart } = hustleOf(look);
  return vhs ? clamp((t - vhsStart) / 0.3) : 0;
};
const lines = new Map<number, HTMLCanvasElement>();
/** One dark line in every 4 px of a 1080p video, in whole pixels of this size so the lines stay even. */
const drawLines = (ctx: Ctx, k: number, W: number, H: number, alpha: number) => {
  const gap = Math.max(2, Math.round(4 * k));
  let tile = lines.get(gap);
  if (!tile) {
    tile = canvas(8, gap);
    const g = tile.getContext("2d")!;
    g.fillStyle = "#000";
    g.fillRect(0, 0, 8, Math.max(1, Math.round(gap / 4)));
    lines.set(gap, tile);
  }
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = ctx.createPattern(tile, "repeat")!;
  ctx.fillRect(0, 0, Math.ceil(W * k), Math.ceil(H * k));
  ctx.restore();
};

const totalOf = (scene: Scene) => scene.songs.reduce((sum, s) => sum + s.frames, 0) / FPS;

export type HustleFrame = {
  scene: Scene;
  index: number;
  /** Seconds of the whole video. */
  t: number;
  /** 0–1 while this song's pictures fade in over those of the song before. */
  change: number;
  /** Frames into the song. */
  local: number;
  clip?: Clip;
};

/** Every frame: all that is behind the cut-out. */
/** Frames an overlay video fades in and out over, so its loop has no jump. */
const OVERLAY_FADE = 6;
/** The overlay videos behind the cut-out, or those over it. They are on black, so only their light is added. */
const drawOverlays = (ctx: Ctx, scene: Scene, t: number, local: number, front: boolean, W: number, H: number) => {
  const { look } = scene.settings;
  for (const over of hustleOf(look).overlays) {
    const video = scene.overlays?.[over.id];
    if (!video || Boolean(over.front) !== front || over.strength <= 0) continue;
    const { frames } = video;
    let n = Math.floor(t * FPS + 1e-6);
    let end = frames;
    if (over.when === "always") n %= frames;
    else if (over.when === "songs") n = Math.floor(local + 1e-6);
    else {
      const mood = moodAt(look, t);
      if (!mood) continue;
      n = Math.floor(mood.since * FPS + 1e-6);
      end = Math.min(frames, Math.floor(mood.loop * FPS));
    }
    if (n < 0 || n >= end) continue;
    const fade = Math.min(OVERLAY_FADE, end / 4);
    // What starts with a flash or a song starts at once.
    const starts = over.when === "always" ? (n + 1) / fade : 1;
    const picture = video.at(n);
    if (!picture) continue;
    const zoom = Math.max(W / picture.width, H / picture.height);
    const [w, h] = [picture.width * zoom, picture.height * zoom];
    ctx.save();
    const base = ctx.globalAlpha * clamp(Math.min(starts, (end - n) / fade));
    ctx.globalCompositeOperation = "screen";
    ctx.imageSmoothingQuality = "high";
    // Over 100% its light is added a second time.
    for (const alpha of [Math.min(1, over.strength), over.strength - 1]) {
      if (alpha <= 0) continue;
      ctx.globalAlpha = base * alpha;
      ctx.drawImage(picture, (W - w) / 2, (H - h) / 2, w, h);
    }
    ctx.restore();
  }
};

export const drawHustleBackground = (ctx: Ctx, { scene, index, t, change, local, clip = NO_CLIP }: HustleFrame) => {
  const { settings, songs, still } = scene;
  const { look } = settings;
  const tall = isTall(settings);
  const { W, H } = sizeOf(tall);
  const all = { x: 0, y: 0, w: W, h: H };
  const k = ctx.getTransform().a;
  const moves = hustleOf(look);
  const tape =
    still || look.hidden?.includes("vhs") ? 0 : tapeAt(look, t) * motionAt(look, "vhs", t, totalOf(scene)).alpha;
  const parts = (i: number) => {
    const photo = photoFor(scene, i) as Pic | null;
    if (!photo) return null;
    const song = songs[i];
    const made = platesOf(photo, song?.frame ?? settings.photo, song?.dim ?? look.dim, look, k, tall);
    return made;
  };
  const now = parts(index);
  ctx.save();
  ctx.fillStyle = "#050507";
  ctx.fillRect(0, 0, W, H);
  /** A plate, and its split copy over it as the tape texture comes in. */
  const show = (made: Plates, which: "plain" | "bright") => {
    if (tape < 1) ctx.drawImage(made[which], 0, 0, W, H);
    if (tape <= 0) return;
    made.tape ??= { plain: splitOf(made.plain, 2.5 * k), bright: splitOf(made.bright, 2.5 * k) };
    ctx.save();
    ctx.globalAlpha *= tape;
    ctx.drawImage(made.tape[which], 0, 0, W, H);
    ctx.restore();
  };
  if (now)
    clip(ctx, "photo", all, () => {
      const before = change < 1 && index > 0 ? parts(index - 1) : null;
      if (before && before !== now) {
        show(before, "plain");
        ctx.globalAlpha *= change;
      }
      show(now, "plain");
    });
  const mood = moves.mood && !still ? moodAt(look, t) : null;
  if (mood && now && !look.hidden?.includes("photo"))
    clip(ctx, "mood", all, () => {
      const base = ctx.globalAlpha * clamp(moves.strength);
      const turn = Math.floor(rand(mood.number, 60) * 4);
      const edge = (shown: number, amount: number) => {
        if (shown <= 0 || shown >= 1) return;
        ctx.globalCompositeOperation = "screen";
        ctx.globalAlpha = base * amount;
        layClouds(ctx, cloudMask("edge", shown, turn, [236, 240, 255]), W, H);
        ctx.globalCompositeOperation = "source-over";
      };
      ctx.imageSmoothingQuality = "high";
      if (mood.flash >= 1) {
        ctx.globalAlpha = base * mood.bright;
        show(now, "bright");
      } else if (mood.flash > 0) {
        const work = workOf(now.bright.width, now.bright.height);
        const g = work.getContext("2d")!;
        g.globalCompositeOperation = "copy";
        g.drawImage(now.bright, 0, 0);
        g.globalCompositeOperation = "destination-in";
        g.imageSmoothingQuality = "high";
        layClouds(g, cloudMask("cover", mood.flash, turn, [0, 0, 0]), work.width, work.height);
        ctx.globalAlpha = base;
        ctx.drawImage(work, 0, 0, W, H);
        edge(mood.flash, 0.45);
      }
      if (mood.dark <= 0) return;
      const dark = clamp(moves.dark);
      // At its darkest a twentieth of the light is left.
      ctx.globalAlpha = base * 0.95 * dark;
      layClouds(ctx, cloudMask("cover", mood.dark, turn, [0, 0, 0]), W, H);
      edge(mood.dark, 0.13 * (1 - 0.5 * mood.dark));
      // A little teal on the left edge, and grey fog right of the middle.
      ctx.globalAlpha = base * mood.dark * dark;
      const teal = ctx.createLinearGradient(0, 0, W * 0.3, 0);
      teal.addColorStop(0, "rgba(16,120,124,0.2)");
      teal.addColorStop(1, "rgba(16,120,124,0)");
      ctx.fillStyle = teal;
      ctx.fillRect(0, 0, W * 0.3, H);
      ctx.translate(W * 0.66, H * 0.46);
      ctx.scale(W * 0.24, H * 0.34);
      const fog = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      fog.addColorStop(0, "rgba(150,156,166,0.15)");
      fog.addColorStop(0.5, "rgba(150,156,166,0.07)");
      fog.addColorStop(1, "rgba(150,156,166,0)");
      ctx.fillStyle = fog;
      ctx.fillRect(-1, -1, 2, 2);
    });
  if (!still) {
    if (moves.ghosts) clip(ctx, "ghosts", all, () => drawGhosts(ctx, W, H, t));
    if (moves.lightning) clip(ctx, "lightning", all, () => drawLightning(ctx, W, H, look, t));
    clip(ctx, "overlay", all, () => drawOverlays(ctx, scene, t, local, false, W, H));
  }
  if (tape > 0) {
    // The tint and most of the lines are behind the cut-out, so the face stays clear.
    ctx.globalAlpha = tape;
    const tint = ctx.createLinearGradient(0, 0, W * 0.16, 0);
    tint.addColorStop(0, "rgba(120,60,200,0.3)");
    tint.addColorStop(0.45, "rgba(30,150,170,0.14)");
    tint.addColorStop(1, "rgba(30,150,170,0)");
    ctx.fillStyle = tint;
    ctx.fillRect(0, 0, W * 0.16, H);
    drawLines(ctx, k, W, H, 0.1);
  }
  ctx.restore();
};

// ---------------------------------------------------------------- the cut-out

/** Whether a picture has see-through parts, as a cut-out must: at least one in a hundred of its pixels. */
export const seeThrough = (picture: Pic) => {
  const k = Math.min(1, 240 / Math.max(picture.width, picture.height));
  const small = canvas(picture.width * k, picture.height * k);
  const g = small.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(picture, 0, 0, small.width, small.height);
  const { data } = g.getImageData(0, 0, small.width, small.height);
  let clear = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] < 20) clear++;
  return clear >= (data.length / 4) * 0.01;
};

const bounds = keeper<Rect>(8);
/** The part of a cut-out with something in it, without the empty room round it. */
const boundsOf = (picture: Pic) =>
  bounds([picture], () => {
    const k = Math.min(1, 800 / Math.max(picture.width, picture.height));
    const small = canvas(picture.width * k, picture.height * k);
    const g = small.getContext("2d", { willReadFrequently: true })!;
    g.drawImage(picture, 0, 0, small.width, small.height);
    const { width: w, height: h } = small;
    const { data } = g.getImageData(0, 0, w, h);
    let [left, top, right, bottom] = [w, h, -1, -1];
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        if (data[(y * w + x) * 4 + 3] > 12) {
          left = Math.min(left, x);
          right = Math.max(right, x);
          top = Math.min(top, y);
          bottom = y;
        }
    if (right < left) return { x: 0, y: 0, w: picture.width, h: picture.height };
    const [sx, sy] = [picture.width / w, picture.height / h];
    return { x: left * sx, y: top * sy, w: (right - left + 1) * sx, h: (bottom - top + 1) * sy };
  });

/** Where a cut-out is in the video: on the bottom edge, nine tenths of the height (three quarters in 9:16). */
export const cutoutRect = (picture: Pic, look: Look, tall: boolean): Rect => {
  const { W, H } = sizeOf(tall);
  const part = boundsOf(picture);
  const frame = cutoutOf(look, tall);
  const zoom = Math.min((H * (tall ? 0.75 : 0.9)) / part.h, (W * (tall ? 1.35 : 1)) / part.w) * frame.zoom;
  const [w, h] = [part.w * zoom, part.h * zoom];
  return { x: W * frame.x - w / 2, y: H - h + H * (frame.y - 0.5), w, h };
};

type Cutout = { image: HTMLCanvasElement; shade: HTMLCanvasElement; x: number; y: number };
const cutouts = keeper<Cutout>(4);
/** The cut-out at its size in the video, on whole pixels, and the same shape in black to darken it. Made once. */
const cutoutAt = (picture: Pic, look: Look, tall: boolean, k: number) => {
  const { x, y, zoom } = cutoutOf(look, tall);
  return cutouts([picture, x, y, zoom, tall, k], () => {
    const { W, H } = sizeOf(tall);
    const part = boundsOf(picture);
    const at = cutoutRect(picture, look, tall);
    // Only what is inside the video, so a big zoom does not make a huge picture.
    const left = Math.max(0, Math.floor(at.x * k));
    const top = Math.max(0, Math.floor(at.y * k));
    const right = Math.min(Math.round(W * k), Math.ceil((at.x + at.w) * k));
    const bottom = Math.min(Math.round(H * k), Math.ceil((at.y + at.h) * k));
    const image = canvas(right - left, bottom - top);
    const g = image.getContext("2d")!;
    g.imageSmoothingQuality = "high";
    g.drawImage(picture, part.x, part.y, part.w, part.h, at.x * k - left, at.y * k - top, at.w * k, at.h * k);
    const shade = canvas(image.width, image.height);
    const s = shade.getContext("2d")!;
    s.drawImage(image, 0, 0);
    s.globalCompositeOperation = "source-in";
    s.fillStyle = "#000";
    s.fillRect(0, 0, shade.width, shade.height);
    return { image, shade, x: left, y: top };
  });
};
/** The cut-out a song shows: its own, or the template's. */
const cutoutFor = (scene: Scene, index: number) =>
  ((scene.songs[index] && scene.backdrops?.[scene.songs[index].id]) || scene.backdrop) as Pic | undefined;

// ---------------------------------------------------------------- the waveform

const WAVE_BARS = 46;
const WAVE_STEP = 3.6;
/** Small dashes at each end, so the shape gets thin there. */
const WAVE_ENDS = 6;
const drawWave = (ctx: Ctx, levels: Uint8Array | undefined, place: WavePlace, W: number, H: number) => {
  ctx.translate(W * place.x, H * place.y);
  ctx.scale(place.size, place.size);
  ctx.fillStyle = "rgba(255,255,255,0.9)";
  const middle = (WAVE_BARS - 1) / 2;
  for (let i = 0; i < WAVE_BARS; i++) {
    const out = Math.abs(i - middle) / middle;
    let high = 4 + 2 * rand(i, 70);
    if (i >= WAVE_ENDS && i < WAVE_BARS - WAVE_ENDS && levels?.length) {
      // The bass is in the middle; the two sides have every other band, so they are not the same.
      const side = Math.min(i, WAVE_BARS - 1 - i) - WAVE_ENDS;
      const step = WAVE_BARS / 2 - WAVE_ENDS - 1 - side;
      const at = step * 1.35 + (i < middle ? 0 : 0.7);
      const band = Math.min(BANDS - 2, Math.floor(at));
      const level = (levels[band] * (1 - (at - band)) + levels[band + 1] * (at - band)) / 255;
      high += (52 - high) * clamp(level * 1.1) * (1 - 0.55 * out ** 2);
    }
    ctx.fillRect((i - middle) * WAVE_STEP - 1.25, -high / 2, 2.5, high);
  }
};

// ---------------------------------------------------------------- the button

const FACE = 0.75;
const TURN = 0.2;
const CTA_TIME = FACE * 4;
export const CTA_BOX = { x: 1540, y: 936, w: 298, h: 63 };
const CTA_TALL = { x: 540 - 223.5, y: 1385, w: 447, h: 94.5 };
/** Seconds into the button's turn, or null while it is not there. */
const ctaAt = (look: Look, t: number, local: number, total: number) => {
  const { cta } = hustleOf(look);
  if (cta === "off") return null;
  const end = t - (total - 5);
  if (cta !== "start" && total > 10 && end >= 0) return end < CTA_TIME ? end : null;
  const since = cta === "songs" ? local / FPS : t;
  return since < CTA_TIME ? since : null;
};

/** A thumb up, in a box of 1 × 1. */
const THUMB_UP =
  "M0 .45H.2V1H0ZM.27 .95V.46L.47 .02C.6 0 .66 .1 .63 .2L.58 .4H.9C.98 .4 1.02 .47 1 .54L.89 .9C.87 .96 .83 1 .76 1H.4Z";
/** An arrow that turns to the right, for sharing. */
const ARROW = "M.58 .08L1 .44 .58 .8V.58C.3 .57 .13 .68 0 .92 .03 .58 .22 .32 .58 .29Z";
const faceSets = keeper<HTMLCanvasElement[]>(4);
const facesOf = (look: Look, width: number, height: number) => {
  const words = hustleOf(look).faces;
  return faceSets([...words, width, height, look.khmerFont], () =>
    words.map((word, i) => {
      const image = canvas(width, height);
      const g = image.getContext("2d")!;
      g.fillStyle = i % 2 ? "#0084ff" : "#e60000";
      g.fillRect(0, 0, width, height);
      const icon = i === 1 ? THUMB_UP : i === 3 ? ARROW : null;
      const side = icon ? height * 0.46 : 0;
      const gap = icon ? height * 0.2 : 0;
      let size = height * 0.52;
      const font = (px: number) => `900 ${px}px "Montserrat UI", ${family(look.khmerFont)}`;
      g.font = font(size);
      const room = width * 0.88 - side - gap;
      size *= Math.min(1, room / Math.max(1, g.measureText(word).width));
      g.font = font(size);
      g.fillStyle = "#fff";
      const wide = g.measureText(word).width;
      const left = (width - wide - side - gap) / 2;
      g.textBaseline = "alphabetic";
      // Centred on its capital letters.
      const capital = g.measureText("H").actualBoundingBoxAscent;
      g.fillText(word, left, (height + capital) / 2);
      if (icon) {
        g.translate(left + wide + gap, (height - side) / 2);
        g.scale(side, side);
        g.fill(new Path2D(icon));
      }
      return image;
    }),
  );
};
/**
 * The button as a box that turns upward: the old face tilts away at the top while the next one comes
 * up from below, drawn in thin strips, each as wide as its distance makes it.
 */
const drawCta = (ctx: Ctx, look: Look, at: number, box: Rect) => {
  const k = ctx.getTransform().a;
  const { w, h } = box;
  const faces = facesOf(look, Math.round(w * k), Math.round(h * k));
  const face = Math.min(3, Math.floor(at / FACE));
  const turned = ease(clamp((at - face * FACE - (FACE - TURN)) / TURN)) * (Math.PI / 2);
  ctx.translate(box.x + w / 2, box.y + h / 2);
  if (turned <= 0) {
    ctx.drawImage(faces[face], -w / 2, -h / 2, w, h);
    return;
  }
  const [cos, sin] = [Math.cos(turned), Math.sin(turned)];
  const eye = w * 1.5;
  const side = (image: HTMLCanvasElement, place: (v: number) => [number, number], shade: number) => {
    const strips = Math.max(16, Math.round(h * k));
    const see = (v: number) => {
      const [y, z] = place(v);
      const near = eye / (eye - (z - h / 2));
      return { y: y * near, near };
    };
    for (let i = 0; i < strips; i++) {
      const [a, b] = [see(i / strips - 0.5), see((i + 1) / strips - 0.5)];
      if (b.y <= a.y) continue;
      const wide = w * ((a.near + b.near) / 2);
      // A little over the next strip, so no line shows between them.
      const high = b.y - a.y + 0.6 / k;
      ctx.drawImage(
        image,
        0,
        (i * image.height) / strips,
        image.width,
        image.height / strips,
        -wide / 2,
        a.y,
        wide,
        high,
      );
    }
    // The side turned away from the light is darker.
    const [a, b] = [see(-0.5), see(0.5)];
    if (b.y <= a.y) return;
    ctx.fillStyle = `rgba(0,0,0,${shade})`;
    ctx.beginPath();
    ctx.moveTo((-w * a.near) / 2, a.y);
    ctx.lineTo((w * a.near) / 2, a.y);
    ctx.lineTo((w * b.near) / 2, b.y);
    ctx.lineTo((-w * b.near) / 2, b.y);
    ctx.fill();
  };
  side(faces[face], (v) => [v * h * cos - (h / 2) * sin, (h / 2) * cos + v * h * sin], 0.5 * sin);
  // After the last face there is nothing: the button turns away.
  if (face < 3) side(faces[face + 1], (v) => [(h / 2) * cos + v * h * sin, (h / 2) * sin - v * h * cos], 0.4 * cos);
};

// ---------------------------------------------------------------- the words, hidden until you show them

type Part = "title" | "list";
const PLACE: Record<"wide" | "tall", Record<Part, { x: number; y: number }>> = {
  wide: { title: { x: 84, y: 950 }, list: { x: 86, y: 1004 } },
  tall: { title: { x: 540, y: 392 }, list: { x: 540, y: 448 } },
};
const lineOf = (ctx: Ctx, part: Part, raw: string, settings: Settings) => {
  const { look } = settings;
  const tall = isTall(settings);
  const type = typeOf(look);
  const style: TextStyle = type[part];
  const text = cased(raw.trim(), style.case);
  const moved = tall ? (type.tall ?? {}) : type;
  const at = PLACE[tall ? "tall" : "wide"][part];
  // Text sizes and places are in the 1280 × 720 design's pixels.
  const x = at.x + 1.5 * (moved[`${part}X`] ?? 0);
  const y = at.y + 1.5 * (moved[`${part}Y`] ?? 0);
  const use = (px: number) => {
    ctx.font = fontOf(ctx, style, px, `"Montserrat UI", ${family(look.khmerFont)}`, part === "title" ? 900 : 600).css;
    ctx.letterSpacing = `${(px * style.letterSpacing) / 100}px`;
  };
  let size = style.size * 1.5;
  use(size);
  const room = tall ? 960 : 1300;
  const wide = ctx.measureText(text).width;
  if (style.fit !== false && wide > room) {
    size *= room / wide;
    use(size);
  }
  return { text, style, size, x, y, w: ctx.measureText(text).width, tall };
};
const boxOf = ({ x, y, w, size, tall }: ReturnType<typeof lineOf>): Rect => ({
  x: tall ? x - w / 2 : x,
  y: y - size * 0.85,
  w,
  h: size * 1.15,
});
const drawLine = (ctx: Ctx, line: ReturnType<typeof lineOf>) => {
  const { text, style, size, y } = line;
  const { x } = boxOf(line);
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.shadowColor = "rgba(0,0,0,0.55)";
  ctx.shadowBlur = 14 * ctx.getTransform().a;
  ctx.fillStyle = rgba(style.color ?? "#ffffff", style.opacity ?? 1);
  ctx.fillText(text, x, y);
  if (style.stroke > 0 && (style.strokeWidth ?? 1) > 0) {
    ctx.shadowColor = "transparent";
    ctx.strokeStyle = rgba(style.strokeColor ?? "#000000", style.stroke);
    ctx.lineWidth = (style.strokeWidth ?? 1) * 1.5 * (style.strokeAlign === "outside" ? 2 : 1);
    ctx.lineJoin = "round";
    ctx.strokeText(text, x, y);
    if (style.strokeAlign === "outside") ctx.fillText(text, x, y);
  }
  ctx.letterSpacing = "0px";
  return size;
};
let measurer: Ctx | null = null;
/** Where the texts are, in the design's pixels: to pick them in the preview and drag them. */
export const hustleRects = (settings: Settings, song: string | undefined) => {
  const g = (measurer ??= canvas(8, 8).getContext("2d")!);
  const at = (part: Part, text: string | undefined) => {
    if (!text?.trim()) return null;
    const { x, y, w, h } = boxOf(lineOf(g, part, text, settings));
    return { x: x / 1.5, y: y / 1.5, w: w / 1.5, h: h / 1.5 };
  };
  return { title: at("title", settings.words.title), list: at("list", song), credit: null };
};

/** Every frame, over the background: the cut-out, the tape lines, the waveform, the button and the words. */
export const drawHustleLive = (ctx: Ctx, { scene, index, t, change, local, clip = NO_CLIP }: HustleFrame) => {
  const { settings, songs, still } = scene;
  const { look, words } = settings;
  const tall = isTall(settings);
  const { W, H } = sizeOf(tall);
  const all = { x: 0, y: 0, w: W, h: H };
  const k = ctx.getTransform().a;
  const total = totalOf(scene);
  const light = still ? 1 : cutLightAt(look, t, total);

  const figure = (i: number, alpha: number) => {
    const picture = cutoutFor(scene, i);
    if (!picture || alpha <= 0) return;
    const own = { ...look, hustle: { ...look.hustle, ...songs[i]?.look?.hustle } };
    const { image, shade, x, y } = cutoutAt(picture, i === index ? look : own, tall, k);
    const base = ctx.globalAlpha * alpha;
    ctx.save();
    // On whole pixels of the video: nothing of it is drawn between two pixels.
    ctx.scale(1 / k, 1 / k);
    ctx.globalAlpha = base;
    ctx.drawImage(image, x, y);
    if (light > 1) {
      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha = base * (light - 1);
      ctx.drawImage(image, x, y);
    } else if (light < 1) {
      ctx.globalAlpha = base * (1 - light);
      ctx.drawImage(shade, x, y);
    }
    ctx.restore();
  };
  clip(ctx, "panel", all, () => {
    const other = index > 0 && cutoutFor(scene, index - 1) !== cutoutFor(scene, index);
    if (other && change < 1) figure(index - 1, 1 - change);
    figure(index, other ? change : 1);
  });

  const tape = still ? 0 : tapeAt(look, t);
  if (tape > 0) clip(ctx, "vhs", all, () => drawLines(ctx, k, W, H, 0.03 * tape));

  if (!still) clip(ctx, "overlay", all, () => drawOverlays(ctx, scene, t, local, true, W, H));

  const place = waveOf(look, tall);
  const wide = WAVE_BARS * WAVE_STEP * place.size;
  clip(
    ctx,
    "spectrum",
    { x: W * place.x - wide / 2, y: H * place.y - 26 * place.size, w: wide, h: 52 * place.size },
    () => {
      const song = songs[index];
      const at = song ? clamp(Math.floor(local), 0, song.frames - 1) * BANDS : 0;
      drawWave(ctx, still ? undefined : song?.levels.subarray(at, at + BANDS), place, W, H);
    },
  );

  const cta = still ? null : ctaAt(look, t, local, total);
  const box = tall ? CTA_TALL : CTA_BOX;
  if (cta !== null) clip(ctx, "cta", box, () => drawCta(ctx, look, cta, box));

  const text = (part: Part, raw: string | undefined, alpha: number) => {
    if (!raw?.trim() || look.hidden?.includes(part)) return;
    ctx.save();
    const line = lineOf(ctx, part, raw, settings);
    clip(ctx, part, boxOf(line), () => {
      ctx.globalAlpha *= alpha;
      drawLine(ctx, line);
    });
    ctx.restore();
  };
  text("title", words.title, 1);
  text("list", songs[index]?.title, index === 0 || still ? 1 : change);
};
