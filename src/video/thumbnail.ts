import { type Ctx, blur, box, canvas, clamp, family, white } from "../utils/draw";
import type { PhotoFrame } from "../types";

/**
 * Draws a YouTube thumbnail: a large photo on one side, a few big words on the other, one colour
 * mood per series and the channel's logo always in the same corner. Sizes are in 1280 × 720 pixels.
 * The 9:16 cover for TikTok and Shorts has the same letters and colours, over a photo that fills it.
 */

export const THUMB = { w: 1280, h: 720 };
export const TALL = { w: 1080, h: 1920 };
/** The profile page on TikTok shows only this middle part (3:4). */
export const TALL_GRID = { y: 240, h: 1440 };
const PHOTO_W = 830;
const TEXT_W = 610;
const EDGE = 52;

export type Series = "sweet" | "sad" | "speed";
export type ThumbWords = { big: string; small: string };
/** A line of text of your own on the thumbnail made from the video: its place is the middle of it. */
export type ThumbText = {
  id: string;
  text: string;
  /** Middle of the text, 0–1 across and down the picture. */
  x: number;
  y: number;
  /** Letter height in pixels of a 1280-wide picture. */
  size: number;
  colour: string;
  bold: boolean;
  /** Outline width in pixels, 0 for none, and its colour. */
  stroke: number;
  strokeColour: string;
  shadow: boolean;
  rotate: number;
};

/**
 * "From the video" with changes of its own, for the thumbnail only: the video is not changed.
 * Anything left out is as in the video.
 */
export type ThumbVideo = {
  title?: string;
  subtitle?: string;
  theme?: "midnight" | "violet" | "rose" | "amber" | "emerald" | "mono";
  /** The photo card shows the thumbnail's own photo instead of the video's. */
  ownPhoto?: boolean;
  /** The background is the thumbnail's own picture. */
  ownBack?: boolean;
  hideList?: boolean;
  texts?: ThumbText[];
};

/** One file "Save thumbnail" makes, as an export row of a design tool: its size, format and name ending. */
export type ThumbExport = {
  /** "2x" times the picture, or "512w" / "512h" pixels wide or high. */
  scale: string;
  format: "jpg" | "png" | "webp";
  /** Added to the end of the file name, as "@2x". */
  suffix: string;
};
export const EXPORT_SCALES = ["0.5x", "0.75x", "1x", "1.5x", "2x", "3x", "4x", "512w", "512h"] as const;
/** Pixels per pixel of the picture for an export size. */
export const exportScale = (scale: string, w: number, h: number) => {
  const n = parseFloat(scale) || 1;
  if (scale.endsWith("w")) return n / w;
  if (scale.endsWith("h")) return n / h;
  return n;
};

export type Thumb = {
  /** The files Save thumbnail makes; one 1x JPG when not set. */
  exports?: ThumbExport[];
  /** "From the video": its own words, colour, pictures and text layers. */
  video?: ThumbVideo;
  series: Series;
  words: Record<Series, ThumbWords>;
  side: "left" | "right";
  brand: string;
  frame: PhotoFrame;
  /** The 9:16 cover has its own crop. */
  tallFrame: PhotoFrame;
  /** The picture is the design of the video itself (every song in its list, none playing). */
  fromVideo?: boolean;
};

type Mood = { name: string; light: string; dark: string; accent: string; ink: string };
/** Colours of each series: the background from light to dark, and the accent of the last line. */
export const MOODS: Record<Series, Mood> = {
  sweet: { name: "Sweet", light: "#ff5f9e", dark: "#8a1450", accent: "#ffe27a", ink: "#5a0a33" },
  sad: { name: "Sad", light: "#1f5fa8", dark: "#050d1f", accent: "#8fd3ff", ink: "#030a18" },
  speed: { name: "Speed Up", light: "#ff8a1f", dark: "#a01c05", accent: "#ffee3d", ink: "#4a0d02" },
};

export const THUMB_DEFAULTS: Thumb = {
  series: "sad",
  words: {
    sweet: { big: "ស្រលាញ់\nតែអូន", small: "Khmer Sweet Mix" },
    sad: { big: "ភ្លេច\nមិនបាន", small: "Khmer Sad Mix" },
    speed: { big: "SPEED UP\nMIX", small: "Khmer Speed Up" },
  },
  side: "left",
  brand: "S-Thea",
  frame: { x: 0.5, y: 0.3, zoom: 1 },
  tallFrame: { x: 0.5, y: 0.3, zoom: 1 },
  fromVideo: true,
};

/** Room to move the photo, as a share of the preview's width and height. */
export const photoRoom = (photo: ImageBitmap, zoom: number, tall: boolean) => {
  if (tall) {
    const scale = Math.max(TALL.w / photo.width, TALL.h / photo.height) * zoom;
    return { x: (photo.width * scale) / TALL.w - 1, y: (photo.height * scale) / TALL.h - 1 };
  }
  const scale = Math.max(PHOTO_W / photo.width, THUMB.h / photo.height) * zoom;
  return { x: (photo.width * scale - PHOTO_W) / THUMB.w, y: (photo.height * scale - THUMB.h) / THUMB.h };
};

const rnd = (i: number, salt: number) => {
  const x = Math.sin(i * 57.3 + salt * 191.9) * 43758.5453;
  return x - Math.floor(x);
};

const heart = (ctx: Ctx, x: number, y: number, s: number) => {
  ctx.beginPath();
  ctx.moveTo(x, y + s);
  ctx.bezierCurveTo(x - s * 1.7, y - s * 0.1, x - s * 0.8, y - s * 1.3, x, y - s * 0.4);
  ctx.bezierCurveTo(x + s * 0.8, y - s * 1.3, x + s * 1.7, y - s * 0.1, x, y + s);
  ctx.fill();
};

const decorate = (ctx: Ctx, series: Series, left: number, h = THUMB.h) => {
  const more = h / THUMB.h;
  ctx.save();
  if (series === "sweet") {
    for (let i = 0; i < 16 * more; i++) {
      ctx.fillStyle = white(0.12 + rnd(i, 1) * 0.2);
      heart(ctx, left + rnd(i, 2) * 700 - 40, rnd(i, 3) * h, 8 + rnd(i, 4) * 24);
    }
  } else if (series === "sad") {
    ctx.lineCap = "round";
    for (let i = 0; i < 90 * more; i++) {
      const [x, y, long] = [rnd(i, 1) * 1400, rnd(i, 2) * (h + 80) - 60, 24 + rnd(i, 3) * 60];
      ctx.strokeStyle = `rgba(190,225,255,${0.08 + rnd(i, 4) * 0.2})`;
      ctx.lineWidth = 1 + rnd(i, 5) * 1.6;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - long * 0.22, y + long);
      ctx.stroke();
    }
  } else {
    ctx.globalCompositeOperation = "screen";
    for (let i = 0; i < 26 * more; i++) {
      const [x, y, long] = [left - 200 + rnd(i, 1) * 700, rnd(i, 2) * h, 160 + rnd(i, 3) * 380];
      const fill = ctx.createLinearGradient(x, 0, x + long, 0);
      fill.addColorStop(0, "rgba(255,220,80,0)");
      fill.addColorStop(1, `rgba(255,${190 + Math.round(rnd(i, 4) * 60)},90,${0.2 + rnd(i, 5) * 0.4})`);
      ctx.fillStyle = fill;
      box(ctx, x, y, long, 2 + rnd(i, 6) * 7, 4);
      ctx.fill();
    }
  }
  ctx.restore();
};

/** Logo or channel name, always at the top left. */
const drawLogo = (ctx: Ctx, thumb: Thumb, logo: ImageBitmap | null, x: number, y: number) => {
  const mood = MOODS[thumb.series];
  const font = family("kantumruy");
  ctx.textAlign = "left";
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.5)";
  // Shadows are in pixels of the canvas, not of the drawing: as big as the picture is drawn.
  const k = ctx.getTransform().a;
  ctx.shadowBlur = 14 * k;
  ctx.shadowOffsetY = 3 * k;
  if (logo) {
    const scale = Math.min(230 / logo.width, 78 / logo.height);
    ctx.drawImage(logo, x, y, logo.width * scale, logo.height * scale);
  } else if (thumb.brand.trim()) {
    ctx.font = `700 40px ${font}`;
    ctx.textBaseline = "middle";
    ctx.fillStyle = mood.accent;
    box(ctx, x, y + 14, 8, 44, 4);
    ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.fillText(thumb.brand.trim(), x + 22, y + 38);
  }
  ctx.restore();
};

export type ThumbPicture = { thumb: Thumb; photo: ImageBitmap; logo: ImageBitmap | null };

/** Lines as typed. One line wider than `limit` is cut in two between words, also in Khmer, which has no spaces. */
const breakLines = (ctx: Ctx, text: string, limit: number) => {
  const lines = text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length !== 1 || ctx.measureText(lines[0]).width < limit) return lines;
  const parts =
    "Segmenter" in Intl
      ? [...new Intl.Segmenter("km", { granularity: "word" }).segment(lines[0])].map((s) => s.segment)
      : lines[0].split(/(?<= )/);
  let best = lines;
  let least = Infinity;
  for (let i = 1; i < parts.length; i++) {
    const pair = [parts.slice(0, i).join("").trim(), parts.slice(i).join("").trim()];
    if (!pair[0] || !pair[1]) continue;
    const width = Math.max(...pair.map((line) => ctx.measureText(line).width));
    if (width < least) [best, least] = [pair, width];
  }
  return best;
};

/** Returns the size of the big words, so the page can warn when they get too small to read. */
/** Draws the 16:9 cover; `out` draws it that many times bigger, sharp, for an export. */
export const drawThumbnail = (target: HTMLCanvasElement, { thumb, photo, logo }: ThumbPicture, out = 1) => {
  const { w, h } = THUMB;
  target.width = Math.round(w * out);
  target.height = Math.round(h * out);
  const ctx = target.getContext("2d", { alpha: false })!;
  ctx.setTransform(out, 0, 0, out, 0, 0);
  ctx.imageSmoothingQuality = "high";
  const mood = MOODS[thumb.series];
  const words = thumb.words[thumb.series];
  const font = family("kantumruy");
  const textLeft = thumb.side === "left";
  const left = textLeft ? EDGE : w - EDGE - TEXT_W;

  // Background: the mood's colours over the blurred photo
  const cover = (c: Ctx, x: number, width: number, height: number, { x: fx, y: fy, zoom }: PhotoFrame) => {
    const scale = Math.max(width / photo.width, height / photo.height) * zoom;
    const [pw, ph] = [photo.width * scale, photo.height * scale];
    c.drawImage(photo, x + (width - pw) * fx, (height - ph) * fy, pw, ph);
  };
  const soft = canvas(128, 72);
  const softCtx = soft.getContext("2d", { willReadFrequently: true })!;
  softCtx.fillStyle = mood.dark;
  softCtx.fillRect(0, 0, 128, 72);
  cover(softCtx, 0, 128, 72, { x: 0.5, y: 0.5, zoom: 1 });
  blur(soft, 5);
  const back = ctx.createLinearGradient(textLeft ? 0 : w, 0, textLeft ? w * 0.8 : w * 0.2, h);
  back.addColorStop(0, mood.light);
  back.addColorStop(1, mood.dark);
  ctx.fillStyle = back;
  ctx.fillRect(0, 0, w, h);
  ctx.save();
  ctx.globalCompositeOperation = "soft-light";
  ctx.globalAlpha = 0.7;
  ctx.drawImage(soft, 0, 0, w, h);
  ctx.restore();

  // The photo melts into the background on the side of the text
  const layer = canvas(PHOTO_W, h);
  const paint = layer.getContext("2d")!;
  paint.imageSmoothingQuality = "high";
  cover(paint, 0, PHOTO_W, h, thumb.frame);
  const fade = paint.createLinearGradient(textLeft ? 0 : PHOTO_W, 0, textLeft ? 330 : PHOTO_W - 330, 0);
  fade.addColorStop(0, "rgba(0,0,0,0)");
  fade.addColorStop(0.45, "rgba(0,0,0,0.4)");
  fade.addColorStop(1, "#000");
  paint.globalCompositeOperation = "destination-in";
  paint.fillStyle = fade;
  paint.fillRect(0, 0, PHOTO_W, h);
  ctx.drawImage(layer, textLeft ? w - PHOTO_W : 0, 0);
  decorate(ctx, thumb.series, left);

  // Big words
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  ctx.lineJoin = "round";
  const probe = 100;
  ctx.font = `700 ${probe}px ${font}`;
  const lines = breakLines(ctx, words.big, TEXT_W / 1.25);
  const widest = Math.max(1, ...lines.map((line) => ctx.measureText(line).width));
  const small = words.small.trim();
  const room = 490 - (small ? 80 : 0);
  const size = lines.length ? Math.min(190, (probe * (TEXT_W - 20)) / widest, room / (lines.length * 1.32)) : 0;
  const step = size * 1.32;
  const total = step * lines.length + (small ? 80 : 0);
  const top = 126 + (490 - total) / 2;
  const slant = thumb.series === "speed" ? -0.14 : 0;
  lines.forEach((line, i) => {
    ctx.save();
    ctx.translate(left, top + step * i + size * 0.98);
    ctx.transform(1, 0, slant, 1, 0, 0);
    ctx.font = `700 ${size}px ${font}`;
    ctx.shadowColor = "rgba(0,0,0,0.55)";
    ctx.shadowBlur = 26 * out;
    ctx.shadowOffsetY = 8 * out;
    ctx.strokeStyle = mood.ink;
    ctx.lineWidth = size * 0.15;
    ctx.strokeText(line, 0, 0);
    ctx.shadowColor = "transparent";
    ctx.fillStyle = lines.length > 1 && i === lines.length - 1 ? mood.accent : "#fff";
    ctx.strokeStyle = ctx.fillStyle;
    ctx.lineWidth = size * 0.034; // a little bolder than the font's own bold
    ctx.strokeText(line, 0, 0);
    ctx.fillText(line, 0, 0);
    ctx.restore();
  });
  if (small) {
    ctx.font = `700 34px ${font}`;
    const fit = clamp((TEXT_W - 48) / ctx.measureText(small).width, 0.3, 1);
    ctx.font = `700 ${34 * fit}px ${font}`;
    const y = top + step * lines.length + 14;
    ctx.fillStyle = mood.accent;
    box(ctx, left, y, ctx.measureText(small).width + 48, 60, 30);
    ctx.fill();
    ctx.fillStyle = mood.ink;
    ctx.textBaseline = "middle";
    ctx.fillText(small, left + 24, y + 32);
  }

  drawLogo(ctx, thumb, logo, EDGE, 34);
  return size;
};

/** The 9:16 cover. Everything important stays inside the 3:4 middle part. */
export const drawTallThumbnail = (target: HTMLCanvasElement, { thumb, photo, logo }: ThumbPicture, out = 1) => {
  const { w, h } = TALL;
  target.width = Math.round(w * out);
  target.height = Math.round(h * out);
  const ctx = target.getContext("2d", { alpha: false })!;
  ctx.setTransform(out, 0, 0, out, 0, 0);
  ctx.imageSmoothingQuality = "high";
  const mood = MOODS[thumb.series];
  const { big, small } = thumb.words[thumb.series];
  const font = family("kantumruy");
  const see = (hex: string, alpha: number) =>
    `rgba(${[1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)).join(",")},${alpha})`;

  const { x, y, zoom } = thumb.tallFrame;
  const scale = Math.max(w / photo.width, h / photo.height) * zoom;
  const [pw, ph] = [photo.width * scale, photo.height * scale];
  ctx.fillStyle = mood.dark;
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(photo, (w - pw) * x, (h - ph) * y, pw, ph);

  // Colour of the series: light from the lower corners, and a dark base for the words
  for (const side of [0, w]) {
    const light = ctx.createRadialGradient(side, h * 0.68, 0, side, h * 0.68, 720);
    light.addColorStop(0, see(mood.light, 0.7));
    light.addColorStop(1, see(mood.light, 0));
    ctx.fillStyle = light;
    ctx.fillRect(0, 0, w, h);
  }
  const base = ctx.createLinearGradient(0, 0, 0, h);
  for (const [at, alpha] of [
    [0, 0.65],
    [0.24, 0],
    [0.46, 0],
    [0.72, 0.82],
    [1, 0.98],
  ]) {
    base.addColorStop(at, see(mood.dark, alpha));
  }
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h);
  decorate(ctx, thumb.series, 190, h);

  // Big words, as large as the width allows
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.lineJoin = "round";
  ctx.font = `700 100px ${font}`;
  const lines = breakLines(ctx, big, 520);
  const widest = Math.max(1, ...lines.map((line) => ctx.measureText(line).width));
  const label = small.trim();
  const size = lines.length ? Math.min(290, (100 * (w - 150)) / widest, 560 / (lines.length * 1.32)) : 0;
  const step = size * 1.32;
  const bottom = label ? 1510 : 1610;
  const top = bottom - step * lines.length;
  const slant = thumb.series === "speed" ? -0.14 : 0;
  lines.forEach((line, i) => {
    ctx.save();
    ctx.translate(w / 2, top + step * i + size * 0.98);
    ctx.transform(1, 0, slant, 1, 0, 0);
    ctx.font = `700 ${size}px ${font}`;
    ctx.shadowColor = "rgba(0,0,0,0.55)";
    ctx.shadowBlur = 34 * out;
    ctx.shadowOffsetY = 10 * out;
    ctx.strokeStyle = mood.ink;
    ctx.lineWidth = size * 0.15;
    ctx.strokeText(line, 0, 0);
    ctx.shadowColor = "transparent";
    ctx.fillStyle = lines.length > 1 && i === lines.length - 1 ? mood.accent : "#fff";
    ctx.strokeStyle = ctx.fillStyle;
    ctx.lineWidth = size * 0.034;
    ctx.strokeText(line, 0, 0);
    ctx.fillText(line, 0, 0);
    ctx.restore();
  });
  if (label) {
    ctx.font = `700 46px ${font}`;
    const fit = clamp((w - 300) / ctx.measureText(label).width, 0.4, 1);
    ctx.font = `700 ${46 * fit}px ${font}`;
    const width = ctx.measureText(label).width + 72;
    ctx.fillStyle = mood.accent;
    box(ctx, (w - width) / 2, bottom + 40, width, 84, 42);
    ctx.fill();
    ctx.fillStyle = mood.ink;
    ctx.textBaseline = "middle";
    ctx.fillText(label, w / 2, bottom + 84);
  }
  drawLogo(ctx, thumb, logo, 70, 285);
  return size;
};
