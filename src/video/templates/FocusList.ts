import type { Scene } from "../renderer";
import type { PhotoFrame, TextStyle, Words } from "../../types";
import { type Clip, NO_CLIP } from "../clips";
import { type Ctx, canvas, cased, clamp, ellipsis, family } from "../../utils/draw";
import { fontOf, rgba, typeOf } from "./PlayCard";
import { photoFor } from "./PlayerCard";

/**
 * "Focus List" template: dark on the left, the photo on the right fading into it, with a black
 * gradient and blurred glows as layers you can edit. On the left a handwritten line, a big title
 * whose last word is amber, a small line in capitals, and the numbered songs below. The song
 * playing is brighter, with moving bars and a thin line that fills as it plays.
 * Drawn in a 1280 × 720 design, × 1.5 for 1080p. 16:9 only.
 */

const S = 1.5;
const W = 1280;
const H = 720;
const ACCENT = "#ffa51f";
const BASE = "#07040b";
const TEXT_X = 50;
const LIST_X = 90;
const COLUMN = 560;
const LIST = { top: 212, bottom: 702 };
const PHOTO = { x: 400, w: W - 400 };
/** The handwritten line: Vujahday Script, as in the design (free OFL font that comes with the app). */
const SCRIPT = `"Vujahday Script UI", "Segoe Script", "Brush Script MT", cursive`;
/** The small line: Vast Shadow, as in the design (free OFL font that comes with the app). */
const SERIF = `"Vast Shadow UI", Georgia, serif`;
/** The title and the song names: Tilt Warp, as in the design; Khmer letters fall back to a Khmer font. */
const TILT = (khmer: string) => `"Tilt Warp UI", ${family(khmer)}`;

type Pic = CanvasImageSource & { width: number; height: number };

/**
 * A black gradient from `from` to `to` opacity that eases in and out, so it never shows a line
 * where it starts or ends.
 */
const smooth = (
  g: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  from: number,
  to: number,
) => {
  const grad = g.createLinearGradient(x0, y0, x1, y1);
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    const eased = t * t * (3 - 2 * t);
    grad.addColorStop(t, `rgba(0,0,0,${from + (to - from) * eased})`);
  }
  return grad;
};

/**
 * The photo for the right side, its left side melting into the black, kept while the photo, its
 * frame and the size stay the same.
 */
let cachedPhoto: { key: unknown[]; image: HTMLCanvasElement } | null = null;
const photoPart = (photo: Pic, frame: PhotoFrame, dim: number, k: number) => {
  const key = [photo, frame, dim, k];
  if (cachedPhoto && key.every((v, i) => v === cachedPhoto!.key[i])) return cachedPhoto.image;
  const image = canvas(Math.round(PHOTO.w * k), Math.round(H * k));
  const p = image.getContext("2d")!;
  p.imageSmoothingQuality = "high";
  p.scale(k, k);
  const zoom = Math.max(PHOTO.w / photo.width, H / photo.height) * frame.zoom;
  const pw = photo.width * zoom;
  const ph = photo.height * zoom;
  p.drawImage(photo, (PHOTO.w - pw) * frame.x, (H - ph) * frame.y, pw, ph);
  p.fillStyle = `rgba(0,0,0,${clamp(dim * 0.7)})`;
  p.fillRect(0, 0, PHOTO.w, H);
  // Its left side melts into the black along a smooth curve, with no edge or band of colour.
  p.globalCompositeOperation = "destination-in";
  p.fillStyle = smooth(p, 0, 0, PHOTO.w * 0.72, 0, 0, 1);
  p.fillRect(0, 0, PHOTO.w, H);
  cachedPhoto = { key, image };
  return image;
};

/** The black along the bottom and behind the words, over the photo; kept for each size. */
let cachedShade: { k: number; image: HTMLCanvasElement } | null = null;
const shades = (k: number) => {
  if (cachedShade?.k === k) return cachedShade.image;
  const image = canvas(Math.round(W * k), Math.round(H * k));
  const g = image.getContext("2d")!;
  g.scale(k, k);
  g.fillStyle = smooth(g, 0, H * 0.55, 0, H, 0, 0.9);
  g.fillRect(0, 0, W, H);
  g.fillStyle = smooth(g, 620, 0, 0, 0, 0, 0.75);
  g.fillRect(0, 0, W, H);
  cachedShade = { k, image };
  return image;
};

/**
 * The background, drawn under everything else: black ground, the photo on the right (with its clip
 * on the timeline, if it has one) and black along the bottom and behind the words. The black
 * gradient and the glows are layers of their own (FOCUS_ELEMENTS), drawn over this.
 */
export const drawFocusBackground = (ctx: Ctx, scene: Scene, index: number, clip: Clip = NO_CLIP) => {
  const song = scene.songs[index];
  const frame = song?.frame ?? scene.settings.photo;
  const dim = song?.dim ?? scene.settings.look.dim;
  const photo = photoFor(scene, index);
  ctx.save();
  ctx.scale(S, S);
  const k = ctx.getTransform().a;
  ctx.fillStyle = BASE;
  ctx.fillRect(0, 0, W, H);
  if (photo && !scene.settings.look.hidden?.includes("photo"))
    clip(ctx, "photo", { x: PHOTO.x, y: 0, w: PHOTO.w, h: H }, () =>
      ctx.drawImage(photoPart(photo, frame, dim, k), PHOTO.x, 0, PHOTO.w, H),
    );
  ctx.drawImage(shades(k), 0, 0, W, H);
  ctx.restore();
};

/**
 * The title's two parts: white, then amber. Saved words from before the title was split have no
 * `accent`: their last word is the amber part.
 */
export const titleParts = (words: Words) => {
  if (words.accent !== undefined) return { white: words.title, amber: words.accent };
  const cut = words.title.trimEnd().lastIndexOf(" ");
  return cut > 0
    ? { white: words.title.slice(0, cut), amber: words.title.slice(cut + 1).trim() }
    : { white: "", amber: words.title };
};

/** Row sizes of the list, and how far it has scrolled to keep the song playing in view. */
const rows = (style: TextStyle, count: number, index: number, change: number) => {
  const height = LIST.bottom - LIST.top;
  // As in the design: 31 px letters on 125 % lines, 9 px apart; smaller for a long list.
  const line = Math.max(1, style.lineHeight / 100);
  const rowH = clamp(height / Math.max(1, count), Math.min(40, style.size * line + 9), style.size * line + 9);
  const visible = Math.max(1, Math.min(count, Math.floor(height / rowH + 0.001)));
  const at = (i: number) => clamp(i - 3, 0, count - visible);
  const offset = (at(Math.max(0, index - 1)) * (1 - change) + at(index) * change) * rowH;
  const size = Math.min(style.size, (rowH - 9) / line);
  return { rowH, visible, offset, size };
};
const number = (i: number) => `${String(i + 1).padStart(2, "0")}.`;
/** A text style's font and letter spacing at `px`; Tilt Warp when it names no installed font. */
const useStyle = (ctx: Ctx, style: TextStyle, px: number, appFont: string, weight = 400) => {
  ctx.font = fontOf(ctx, style, px, appFont, weight).css;
  ctx.letterSpacing = `${(px * style.letterSpacing) / 100}px`;
};
/** Fills a text and, when the style has one, its outline. */
const write = (ctx: Ctx, style: TextStyle, text: string, x: number, y: number) => {
  ctx.fillText(text, x, y);
  if (style.stroke <= 0 || (style.strokeWidth ?? 1) <= 0) return;
  ctx.save();
  ctx.shadowColor = "transparent";
  ctx.strokeStyle = rgba(style.strokeColor ?? "#000000", style.stroke);
  ctx.lineWidth = (style.strokeWidth ?? 1) * (style.strokeAlign === "outside" ? 2 : 1);
  ctx.lineJoin = "round";
  ctx.strokeText(text, x, y);
  if (style.strokeAlign === "outside") ctx.fillText(text, x, y);
  ctx.restore();
};

export type FocusStatic = { scene: Scene; index: number; change: number; clip?: Clip };

/** The words and the song list; drawn again only when the song changes. */
export const drawFocusStatic = (ctx: Ctx, { scene, index, change, clip = NO_CLIP }: FocusStatic) => {
  const { settings, songs } = scene;
  const { words, look } = settings;
  const font = TILT(look.khmerFont);
  const type = typeOf(look);
  const hidden = new Set(look.hidden ?? []);
  ctx.save();
  ctx.scale(S, S);
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.shadowColor = "rgba(0,0,0,0.5)";
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 2;

  // Each part has its own clip on the timeline.
  if (words.eyebrow && !hidden.has("eyebrow"))
    clip(ctx, "eyebrow", { x: TEXT_X, y: 50, w: 640, h: 60 }, () => {
      // 51 px as in the design, smaller when a long line would not fit 640 px.
      ctx.font = `400 51px ${SCRIPT}`;
      ctx.letterSpacing = "0px";
      ctx.fillStyle = "#fff";
      const size = Math.min(51, (51 * 640) / Math.max(1, ctx.measureText(words.eyebrow).width));
      ctx.font = `400 ${size}px ${SCRIPT}`;
      ctx.fillText(words.eyebrow, TEXT_X, 80);
    });
  const parts = titleParts(words);
  const white = hidden.has("title") ? "" : cased(parts.white.trim(), type.title.case);
  const amber = hidden.has("accent") ? "" : cased(parts.amber.trim(), type.title.case);
  // With the white part hidden the amber part is still drawn, without the title's clip.
  if (white || amber)
    (white ? clip : NO_CLIP)(ctx, "title", { x: TEXT_X, y: 110, w: 640, h: 66 }, () => {
      const style = type.title;
      // White first, then the amber part, one space apart; measured whole so both always fit.
      const first = white && amber ? `${white} ` : white;
      const last = amber;
      const title = first + last;
      // The size you set, as in a design tool; made smaller only if the title would run off the video.
      const x = TEXT_X + (type.titleX ?? 0);
      useStyle(ctx, style, style.size, font);
      const room = W - 20 - x;
      const size = Math.min(style.size, (style.size * room) / Math.max(1, ctx.measureText(title).width));
      useStyle(ctx, style, size, font);
      const y = 143 + (type.titleY ?? 0);
      ctx.fillStyle = "#fff";
      write(ctx, style, first, x, y);
      ctx.fillStyle = ACCENT;
      write(ctx, style, last, x + ctx.measureText(first).width, y);
    });
  if (words.subtitle && !hidden.has("credit"))
    clip(ctx, "credit", { x: TEXT_X, y: 176, w: 640, h: 22 }, () => {
      const style = type.credit;
      useStyle(ctx, style, style.size, SERIF, 700);
      ctx.fillStyle = "rgba(255,255,255,0.88)";
      const text = ellipsis(ctx, cased(words.subtitle, style.case), 640);
      write(ctx, style, text, TEXT_X + 2 + type.creditX, 186 + type.creditY);
    });

  clip(ctx, "list", { x: LIST_X, y: LIST.top, w: COLUMN, h: LIST.bottom - LIST.top }, () => {
    if (!songs.length || hidden.has("list")) return;
    const style = type.list;
    const { rowH, visible, offset, size } = rows(style, songs.length, index, change);
    ctx.save();
    ctx.translate(type.listX ?? 0, type.listY ?? 0);
    ctx.beginPath();
    ctx.rect(LIST_X - 20, LIST.top - 4, COLUMN + 60, rowH * visible + 8);
    ctx.clip();
    useStyle(ctx, style, size, font);
    songs.forEach((song, i) => {
      const mid = LIST.top + i * rowH - offset + rowH / 2;
      if (mid < LIST.top - rowH || mid > LIST.bottom + rowH) return;
      const on = i === index ? change : i === index - 1 ? 1 - change : 0;
      const label = number(i);
      // The playing song's number gives way to the moving bars, drawn live in its place.
      ctx.globalAlpha = 0.93 * (1 - on);
      ctx.fillStyle = ACCENT;
      write(ctx, style, label, LIST_X, mid);
      ctx.globalAlpha = 0.93 + 0.07 * on;
      const x = LIST_X + ctx.measureText(label).width + 10;
      const name = ellipsis(ctx, cased(song.title, style.case), COLUMN - (x - LIST_X) - 60);
      ctx.fillStyle = "#fff";
      if (on > 0) {
        ctx.save();
        ctx.shadowColor = `rgba(255,165,31,${0.5 * on})`;
        ctx.shadowBlur = 14;
        write(ctx, style, name, x, mid);
        ctx.restore();
      } else write(ctx, style, name, x, mid);
    });
    ctx.globalAlpha = 1;
    ctx.restore();
  });
  ctx.restore();
};

/**
 * The song playing, every frame: moving bars after its name and a thin amber line under it that
 * fills as the song goes on.
 */
export const drawFocusLive = (
  ctx: Ctx,
  { scene, index, change, t, progress }: { scene: Scene; index: number; change: number; t: number; progress: number },
) => {
  const { songs, settings } = scene;
  const song = songs[index];
  if (!song || change <= 0 || settings.look.hidden?.includes("list")) return;
  const type = typeOf(settings.look);
  const style = type.list;
  const { rowH, offset, size } = rows(style, songs.length, index, change);
  const mid = LIST.top + index * rowH - offset + rowH / 2;
  if (mid < LIST.top || mid > LIST.bottom) return;
  ctx.save();
  ctx.scale(S, S);
  ctx.translate(type.listX ?? 0, type.listY ?? 0);
  useStyle(ctx, style, size, TILT(settings.look.khmerFont));
  const x = LIST_X + ctx.measureText(number(index)).width + 10;
  const nameW = ctx.measureText(ellipsis(ctx, cased(song.title, style.case), COLUMN - (x - LIST_X) - 60)).width;
  ctx.globalAlpha = change;
  // The line under the name.
  const y = mid + size * 0.66;
  ctx.fillStyle = "rgba(255,255,255,0.16)";
  ctx.beginPath();
  ctx.roundRect(x, y, nameW, 3, 1.5);
  ctx.fill();
  ctx.fillStyle = ACCENT;
  ctx.beginPath();
  ctx.roundRect(x, y, Math.max(3, nameW * clamp(progress)), 3, 1.5);
  ctx.fill();
  // Bars at the front, where the number was.
  const room = x - 10 - LIST_X;
  const bar = Math.max(3, size * 0.13);
  const gap = bar * 0.75;
  const bx = LIST_X + (room - (4 * bar + 3 * gap)) / 2;
  for (let i = 0; i < 4; i++) {
    const tall = size * (0.25 + 0.55 * Math.abs(Math.sin(t * (3.2 + i * 0.8) + i * 1.7)));
    ctx.beginPath();
    ctx.roundRect(bx + i * (bar + gap), mid + size * 0.4 - tall, bar, tall, bar / 2);
    ctx.fill();
  }
  ctx.restore();
};
