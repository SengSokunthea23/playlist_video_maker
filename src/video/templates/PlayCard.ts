import type { Scene } from "../renderer";
import {
  BAND_FILL,
  BEAST_TYPE,
  HUSTLE_TYPE,
  FOCUS_TYPE,
  GLASS_TYPE,
  PHONK_TYPE,
  PLAY_EFFECTS,
  PLAY_TYPE,
  type Theme,
} from "../themes";
import { FPS, clock } from "../audio";
import type {
  LayerClip,
  AutoLayout,
  ClipMotion,
  Effect,
  EffectLayer,
  Gradient,
  GradientStop,
  Look,
  PanelImage,
  TextStyle,
  TrackLayer,
  Typography,
} from "../../types";
import { lightVector } from "../../components/EffectsPanel";
import { PLAY_GRID, type Rect, area } from "../grid";
import { type Ctx, box, canvas, cased, clamp, ellipsis, family, isKhmer, spaced, white } from "../../utils/draw";
import { photoFor } from "./PlayerCard";

/**
 * "Play Card" template.
 *
 * 16:9: the photo in a tall rounded card on the left with the music spectrum along its bottom,
 * and a glass panel on the right with a big slanted title, a credit line and the song list.
 * Everything sits on the 22 × 13 layout guide (see grid.ts):
 *
 *   columns 1–9   photo card          rows 1–13, music spectrum along its bottom
 *   columns 10–22 panel               rows 1–13
 *     inside it:  title               rows 1–3, the credit line on its lower right
 *                 song list           rows 4–13, top-aligned, one line per song
 *
 * 9:16: one song card in the middle of a plain background in the photo's colour: the song's
 * photo, its name, the artist and the music spectrum.
 */

const G = PLAY_GRID;
/** Corner radius of both cards: 28 in the 1280 × 720 design, × 1.5. */
const RADIUS = 42;
const PHOTO = area(G, 1, 1, 9, 13);
const PANEL = area(G, 10, 1, 13, 13);
/** Text inside the panel keeps one column of room on each side. */
const TEXT = area(G, 11, 1, 11, 13);
const TITLE = area(G, 11, 1, 11, 3);
/** Song list: rows 4–13, from column 11 to near the right edge of the panel, so long names fit. */
const LIST_GRID = area(G, 11, 4, 11, 10);
const LIST = { ...LIST_GRID, x: LIST_GRID.x - 24, w: PANEL.x + PANEL.w - 30 - (LIST_GRID.x - 24) };
/** The design is 1280 × 720; the video is 1920 × 1080. */
const SCALE = G.w / 1280;

/** Where each layer is, in video pixels, so the preview can select it with a click, as in a design tool. */
const layersNow = (): Record<EffectLayer, Rect> => ({
  photo: { ...PHOTO },
  panel: { ...PANEL },
  title: { x: TITLE.x - 20, y: TITLE.y, w: TITLE.w + 40, h: TITLE.h + 10 },
  list: { x: LIST.x, y: LIST_GRID.y, w: LIST.w, h: LIST_GRID.h },
});

/** The music spectrum, along the bottom of the photo card, as in the Player card template. */
export const PLAY_SPECTRUM = { x: PHOTO.x + 60, width: PHOTO.w - 120, mid: PHOTO.y + PHOTO.h - 96, scale: 0.55 };

/** How a layer is drawn at a moment of its clip on the timeline: faded, moved and scaled. */
export type LayerMotion = { alpha: number; dx: number; dy: number; scale: number };
const STILL: LayerMotion = { alpha: 1, dx: 0, dy: 0, scale: 1 };
/** The layers with a track on the timeline, front to back. */
export const PLAY_TRACKS: TrackLayer[] = ["title", "credit", "list", "panel", "photo", "spectrum"];

/** One side of a clip's animation, `k` from 0 (gone) to 1 (in place). Leaving reverses the way. */
const step = (kind: ClipMotion, k: number, leaving: boolean): LayerMotion => {
  const away = (1 - k) * (leaving ? -1 : 1);
  switch (kind) {
    case "none":
      return STILL;
    case "fade":
      return { alpha: k, dx: 0, dy: 0, scale: 1 };
    case "up":
      return { alpha: k, dx: 0, dy: away * 90, scale: 1 };
    case "down":
      return { alpha: k, dx: 0, dy: -away * 90, scale: 1 };
    case "left":
      return { alpha: k, dx: away * 140, dy: 0, scale: 1 };
    case "right":
      return { alpha: k, dx: -away * 140, dy: 0, scale: 1 };
    case "zoom":
      return { alpha: k, dx: 0, dy: 0, scale: 0.8 + 0.2 * k };
  }
};

/**
 * A layer at time `t` (seconds of the whole video, `total` long): gone outside its clip, coming
 * in over the clip's first `dur` seconds and going out over its last, with an easing that slows
 * down as it settles. A layer without a clip is there all along.
 */
export const motionAt = (look: Look, layer: TrackLayer, t?: number, total?: number): LayerMotion =>
  clipMotion(look.timeline?.[layer], t, total);

/** The same for any clip: an element's, or a template layer's. */
export const clipMotion = (clip: LayerClip | undefined, t?: number, total?: number): LayerMotion => {
  if (!clip || t === undefined || total === undefined) return STILL;
  const end = Math.min(clip.end ?? total, total);
  if (t < clip.start || t > end) return { ...STILL, alpha: 0 };
  const dur = Math.max(0.05, Math.min(clip.dur, (end - clip.start) / 2));
  const ease = (p: number) => 1 - (1 - clamp(p)) ** 3;
  // A clip that starts the video, or runs to its end, is there already, or stays.
  const a = clip.start > 0 ? step(clip.in, ease((t - clip.start) / dur), false) : STILL;
  const b = end < total || clip.out !== "none" ? step(clip.out, ease((end - t) / dur), true) : STILL;
  return { alpha: a.alpha * b.alpha, dx: a.dx + b.dx, dy: a.dy + b.dy, scale: a.scale * b.scale };
};

/** Draws what follows as `m` says: faded, moved, and scaled round the middle of `rect`. */
export const applyMotion = (ctx: Ctx, m: LayerMotion, rect: Rect) => {
  if (m === STILL) return;
  ctx.globalAlpha *= m.alpha;
  ctx.translate(m.dx, m.dy);
  if (m.scale !== 1) {
    const cx = rect.x + rect.w / 2;
    const cy = rect.y + rect.h / 2;
    ctx.translate(cx, cy);
    ctx.scale(m.scale, m.scale);
    ctx.translate(-cx, -cy);
  }
};

/** What the layers look like at time `t`, as text: the picture is drawn again only when it changes. */
export const motionKey = (look: Look, t: number, total: number) =>
  look.timeline
    ? (Object.keys(look.timeline) as TrackLayer[])
        .map((l) => {
          const m = motionAt(look, l, t, total);
          return `${m.alpha.toFixed(3)} ${m.dx.toFixed(1)} ${m.dy.toFixed(1)} ${m.scale.toFixed(3)}`;
        })
        .join("|")
    : "";

/** The photo card's place, for the music spectrum on it. */
export const playPhoto = (): Rect => ({ ...PHOTO });

/** Where everything sits on the layout guide, before an auto layout moves it. */
const BASE = {
  panel: { ...PANEL },
  text: { ...TEXT },
  title: { ...TITLE },
  listGrid: { ...LIST_GRID },
  list: { ...LIST },
};

/** The auto layout that matches the layout guide: its margin as padding, its gutter as the gap. */
export const PLAY_AUTO: AutoLayout = {
  direction: "row",
  gap: G.gutter / SCALE,
  padX: G.margin / SCALE,
  padY: G.margin / SCALE,
  photo: PHOTO.w / SCALE,
};

/** The look's auto layout, with anything not set taken from the layout guide. */
export const autoOf = (look: Look): AutoLayout => ({ ...PLAY_AUTO, ...look.auto });

/** A box inside a card, moved and stretched with it: the same room on every side (or the same height). */
const follow = (r: Rect, from: Rect, to: Rect, keepHeight = false): Rect => {
  const left = r.x - from.x;
  const right = from.x + from.w - (r.x + r.w);
  const top = r.y - from.y;
  const bottom = from.y + from.h - (r.y + r.h);
  return { x: to.x + left, y: to.y + top, w: to.w - left - right, h: keepHeight ? r.h : to.h - top - bottom };
};

/**
 * Lays the two cards out by the look's auto layout: the frame fills the video less its padding,
 * the photo card is as wide as set, and the panel fills the rest after the gap. The title and
 * the song list move with the panel and the music spectrum with the photo card. Every drawing
 * function of the 16:9 layout calls this first, so they all see the same places.
 */
export const layoutPlay = (look: Look) => {
  const a = autoOf(look);
  const padX = clamp(a.padX * SCALE, 0, 300);
  const padY = clamp(a.padY * SCALE, 0, 200);
  const gap = clamp(a.gap * SCALE, 0, 300);
  const inner = G.w - padX * 2;
  const h = G.h - padY * 2;
  const photoW = clamp(a.photo * SCALE, 200, inner - gap - 600);
  const panelW = inner - gap - photoW;
  const first = a.direction !== "reverse";
  Object.assign(PHOTO, { x: first ? padX : padX + panelW + gap, y: padY, w: photoW, h });
  Object.assign(PANEL, { x: first ? padX + photoW + gap : padX, y: padY, w: panelW, h });
  Object.assign(TEXT, follow(BASE.text, BASE.panel, PANEL));
  Object.assign(TITLE, follow(BASE.title, BASE.panel, PANEL, true));
  Object.assign(LIST_GRID, follow(BASE.listGrid, BASE.panel, PANEL));
  Object.assign(LIST, follow(BASE.list, BASE.panel, PANEL));
  Object.assign(PLAY_SPECTRUM, { x: PHOTO.x + 60, width: PHOTO.w - 120, mid: PHOTO.y + PHOTO.h - 96 });
};

/** The template's text settings, with anything not set taken from the design. */
export const typeOf = (look: Look): Typography => {
  const own = look.type as Partial<Typography> | undefined;
  // Each template has its own design to fall back on.
  const base =
    look.design === "focus"
      ? FOCUS_TYPE
      : look.design === "glass"
        ? GLASS_TYPE
        : look.design === "phonk"
          ? PHONK_TYPE
          : look.design === "beast"
            ? BEAST_TYPE
            : look.design === "hustle"
              ? HUSTLE_TYPE
              : PLAY_TYPE;
  const style = (key: "title" | "credit" | "list"): TextStyle =>
    typeof own?.[key] === "object" ? { ...base[key], ...own[key] } : base[key];
  return {
    title: style("title"),
    credit: style("credit"),
    list: style("list"),
    creditX: own?.creditX ?? 0,
    creditY: own?.creditY ?? 0,
    titleX: own?.titleX ?? 0,
    titleY: own?.titleY ?? 0,
    listX: own?.listX ?? 0,
    listY: own?.listY ?? 0,
    ...(own?.tall ? { tall: own.tall } : {}),
  };
};

/**
 * Finds an installed font by the name a design tool shows, such as "Kh Baphnom 022 Champey Italic".
 * Windows often files such a font as the family "Kh Baphnom 022 Champey" in italic, so the style
 * word is also tried as a style. A font is there when text in it measures differently from the
 * same text in a fallback. Fonts the browser hides are read from their files (utils/fonts.ts).
 * Fonts are not copied into the site: on a computer without the font, the Khmer font is used instead.
 */
type Found = { style: string; family: string } | null;
const found = new Map<string, Found>();
/** Your fonts that were read from their files, by name in small letters: these go first. */
export const ownFonts = new Map<string, NonNullable<Found>>();
/**
 * What a font is measured against. They have Khmer letters of their own: without these, Brave takes
 * the Khmer letters of a hidden font for measuring, and the font seems there when it is not drawn.
 */
const FALLBACKS = ['"Inter UI", "Kantumruy UI", serif', '"Vast Shadow UI", "Noto Khmer UI", serif'];
const findFont = (ctx: Ctx, name: string): Found => {
  const own = ownFonts.get(name.trim().toLowerCase());
  if (own) return own;
  if (found.has(name)) return found.get(name)!;
  const sample = "ជម្រើសបទល្បីៗ Ag 01";
  const differs = (style: string, family: string) =>
    FALLBACKS.some((fallback) => {
      ctx.font = `${style} 50px "${family}", ${fallback}`;
      const own = ctx.measureText(sample).width;
      ctx.font = `${style} 50px ${fallback}`;
      return own !== ctx.measureText(sample).width;
    });
  ctx.save();
  const words = name.trim().split(/\s+/);
  const last = words.at(-1)?.toLowerCase() ?? "";
  const base = words.slice(0, -1).join(" ");
  const tries: [string, string][] = [["", name.trim()]];
  if (last === "italic" || last === "oblique") tries.push(["italic", base]);
  if (last === "bold") tries.push(["bold", base]);
  const hit = name.trim() ? tries.find(([style, family]) => family && differs(style, family)) : undefined;
  ctx.restore();
  const result = hit ? { style: hit[0], family: hit[1] } : null;
  found.set(name, result);
  return result;
};

/** The fonts that come with the app, by the names shown in the font list. */
export const APP_FONTS: Record<string, string> = {
  "kantumruy pro": "Kantumruy UI",
  "noto sans khmer": "Noto Khmer UI",
  "tilt warp": "Tilt Warp UI",
  "vast shadow": "Vast Shadow UI",
  "vujahday script": "Vujahday Script UI",
  inter: "Inter UI",
  montserrat: "Montserrat UI",
};

let probe: Ctx | null = null;
/** Whether text in this font can be drawn now; an empty name is the template's own font. */
export const hasFont = (name: string) => {
  if (!name.trim() || APP_FONTS[name.trim().toLowerCase()]) return true;
  probe ??= document.createElement("canvas").getContext("2d")!;
  return findFont(probe, name.trim()) !== null;
};

/** The CSS font of one text style at `px`, and whether it leans by itself. */
export const fontOf = (ctx: Ctx, style: TextStyle, px: number, appFont: string, appWeight: number) => {
  const find = (font = ""): Found => {
    const name = font.trim();
    // The app's own fonts are always there; looked for before they have loaded, they would seem missing.
    const app = APP_FONTS[name.toLowerCase()];
    return app ? { style: "", family: app } : name ? findFont(ctx, name) : null;
  };
  const own = find(style.font);
  // An English font goes first: it has no Khmer letters, so the browser takes those from the next font.
  const latin = find(style.latinFont);
  const families = [latin && `"${latin.family}"`, own && `"${own.family}"`, appFont].filter(Boolean).join(", ");
  const look = own?.style ?? latin?.style ?? "normal";
  return {
    css: `${look === "bold" ? "normal 700" : `${look} ${own || latin ? 400 : appWeight}`} ${px}px ${families}`,
    italic: look === "italic",
  };
};

/** Letter spacing and outline of a text style; the caller saves and restores the context. */
const applyStyle = (ctx: Ctx, style: TextStyle, px: number) => {
  if ("letterSpacing" in ctx) ctx.letterSpacing = `${(px * style.letterSpacing) / 100}px`;
  ctx.strokeStyle = rgba(style.strokeColor ?? "#000000", style.stroke);
  // Outside: twice as thick, and the letters are filled again over the inner half.
  ctx.lineWidth = (style.strokeWidth ?? 1) * SCALE * (style.strokeAlign === "outside" ? 2 : 1);
  ctx.lineJoin = "round";
};
const outline = (ctx: Ctx, style: TextStyle, text: string, x: number, y: number) => {
  if (style.stroke <= 0 || (style.strokeWidth ?? 1) <= 0) return;
  ctx.save();
  ctx.shadowColor = "transparent";
  ctx.strokeText(text, x, y);
  if (style.strokeAlign === "outside") ctx.fillText(text, x, y);
  ctx.restore();
};

const KHMER_DIGITS = "០១២៣៤៥៦៧៨៩";
const numeral = (n: number, khmer: boolean) =>
  String(n)
    .padStart(2, "0")
    .replace(/\d/g, (d) => (khmer ? KHMER_DIGITS[Number(d)] : d));

/**
 * Rows of the list. Each song is one line, as tall as the line height: font size × line height %,
 * so 38 px at 176 % gives lines 66.9 px apart in the design (100 px in the video). Text sits in
 * the middle of its line and the first line starts at the top of the list. When more songs than
 * fit, the list scrolls to keep the playing song in view.
 */
const rows = (type: Typography, count: number, index: number, change: number) => {
  const size = type.list.size * SCALE;
  const rowH = Math.max(size, (size * type.list.lineHeight) / 100);
  const visible = Math.max(1, Math.min(count, Math.floor((LIST.h - 16) / rowH + 0.001)));
  const at = (i: number) => clamp(i - 2, 0, count - visible);
  const offset = (at(Math.max(0, index - 1)) * (1 - change) + at(index) * change) * rowH;
  // A little room under the title, so the playing song's band never covers the line below the name.
  return { size, rowH, visible, offset, top: LIST.y + 16 };
};

/** PLAY_LAYERS for this look and song count: the song list only as tall as its rows. */
export const playLayers = (look: Look, count: number, credit = ""): Record<EffectLayer | "credit", Rect> => {
  layoutPlay(look);
  const PLAY_LAYERS = layersNow();
  const type = typeOf(look);
  const { rowH, visible, top } = rows(type, Math.max(1, count), 0, 1);
  // The line below the name, about as wide as its text, where it was moved to; big enough to grab.
  const size = type.credit.size * SCALE;
  const wide = Math.min(TEXT.w, Math.max(80, [...credit].length * size * 0.72 * (1 + type.credit.letterSpacing / 100)));
  const right = TITLE.x + TITLE.w - 8 + type.creditX * SCALE;
  const mid = TITLE.y + TITLE.h - 14 + type.creditY * SCALE;
  const tall = Math.max(40, size * 1.8);
  return {
    ...PLAY_LAYERS,
    list: {
      x: LIST.x + (type.listX ?? 0) * SCALE,
      y: top - 6 + (type.listY ?? 0) * SCALE,
      w: LIST.w,
      h: visible * rowH + 12,
    },
    credit: { x: right - wide - 12, y: mid - tall / 2, w: wide + 24, h: tall },
    title: {
      ...PLAY_LAYERS.title,
      x: PLAY_LAYERS.title.x + (type.titleX ?? 0) * SCALE,
      y: PLAY_LAYERS.title.y + (type.titleY ?? 0) * SCALE,
    },
  };
};

/** The effects of one layer: the look's own, or the design's. Hidden effects are left out. */
export const effectsOf = (look: Look, layer: EffectLayer): Effect[] =>
  (look.effects?.[layer] ?? PLAY_EFFECTS[layer]).filter((e) => e.visible);

export const rgba = (hex: string, alpha: number) => {
  const n = parseInt(hex.slice(1, 7), 16) || 0;
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
};

/**
 * A shadow in video pixels. Effects are in design pixels (× 1.5), and a canvas shadow's blur is
 * about twice as soft as a design tool's blur of the same number, so it is halved.
 */
const shadow = (ctx: Ctx, e: Effect) => {
  ctx.shadowColor = rgba(e.color, e.opacity);
  ctx.shadowBlur = (e.blur * SCALE) / 2;
  ctx.shadowOffsetX = e.x * SCALE;
  ctx.shadowOffsetY = e.y * SCALE;
};

/** The layer's own blur, in video pixels, or 0. */
const blurOf = (effects: Effect[]) =>
  effects.filter((e) => e.type === "blur").reduce((sum, e) => sum + (e.blur * SCALE) / 2, 0);

/** Drop shadows: drawn under the card, before its fill. */
const dropShadows = (ctx: Ctx, rect: Rect, effects: Effect[]) => {
  for (const e of effects.filter((e) => e.type === "drop")) {
    ctx.save();
    shadow(ctx, e);
    ctx.fillStyle = "#000";
    box(ctx, rect.x, rect.y, rect.w, rect.h, RADIUS);
    ctx.fill();
    ctx.restore();
  }
};

/** Inner shadows: a frame around the card casts its shadow inwards, clipped to the card. */
const innerShadows = (ctx: Ctx, rect: Rect, effects: Effect[]) => {
  for (const e of effects.filter((e) => e.type === "inner")) {
    const room = (e.blur * 2 + Math.abs(e.x) + Math.abs(e.y)) * SCALE + 10;
    ctx.save();
    box(ctx, rect.x, rect.y, rect.w, rect.h, RADIUS);
    ctx.clip();
    shadow(ctx, e);
    ctx.fillStyle = "#000";
    ctx.beginPath();
    ctx.rect(rect.x - room, rect.y - room, rect.w + room * 2, rect.h + room * 2);
    ctx.roundRect(rect.x, rect.y, rect.w, rect.h, RADIUS);
    ctx.fill("evenodd");
    ctx.restore();
  }
};

/** Fine grain, made once and laid over a layer as a repeating pattern. */
let grain: HTMLCanvasElement | undefined;
type Pic = CanvasImageSource & { width: number; height: number };
/** One repeat of a pattern, in canvas pixels, kept while its settings stay the same. */
let tileCache: { key: unknown[]; cell: HTMLCanvasElement } | null = null;
/**
 * A picture as a fill of a card, inside its rounded corners: covering it, shown whole, or
 * repeated as tiles in a grid or as bricks, with space between, as a design tool's image fill.
 */
export const imageFill = (ctx: Ctx, rect: Rect, picture: Pic, fill: PanelImage) => {
  const ax = fill.alignX ?? 0.5;
  const ay = fill.alignY ?? 0.5;
  ctx.save();
  box(ctx, rect.x, rect.y, rect.w, rect.h, RADIUS);
  ctx.clip();
  ctx.globalAlpha = clamp(fill.opacity ?? 1);
  ctx.globalCompositeOperation = fill.blend ?? "source-over";
  ctx.imageSmoothingQuality = "high";
  if (fill.mode !== "tile") {
    const z = (fill.mode === "fit" ? Math.min : Math.max)(rect.w / picture.width, rect.h / picture.height);
    const w = picture.width * z;
    const h = picture.height * z;
    ctx.drawImage(picture, rect.x + (rect.w - w) * ax, rect.y + (rect.h - h) * ay, w, h);
  } else {
    const a = ctx.getTransform().a || 1;
    const tw = Math.max(2, (rect.w * (fill.scale ?? 10)) / 100);
    const th = (tw * picture.height) / picture.width;
    const stepX = tw * (1 + (fill.spacingX ?? 0) / 100);
    const stepY = th * (1 + (fill.spacingY ?? 0) / 100);
    const brick = fill.tile === "brick";
    const down = fill.direction === "v";
    const key = [picture, tw, stepX, stepY, brick, down, a];
    if (!tileCache || key.some((v, i) => v !== tileCache!.key[i])) {
      const cw = (brick && down ? stepX * 2 : stepX) * a;
      const ch = (brick && !down ? stepY * 2 : stepY) * a;
      const cell = canvas(Math.max(1, Math.round(cw)), Math.max(1, Math.round(ch)));
      const g = cell.getContext("2d")!;
      g.imageSmoothingQuality = "high";
      g.scale(cell.width / (cw / a), cell.height / (ch / a));
      const put = (x: number, y: number) => g.drawImage(picture, x, y, tw, th);
      put(0, 0);
      if (brick && !down) {
        put(stepX / 2, stepY);
        put(stepX / 2 - stepX, stepY);
      } else if (brick) {
        put(stepX, stepY / 2);
        put(stepX, stepY / 2 - stepY);
      }
      tileCache = { key, cell };
    }
    const pattern = ctx.createPattern(tileCache.cell, "repeat");
    if (pattern) {
      const ox = rect.x + (rect.w - tw) * ax;
      const oy = rect.y + (rect.h - th) * ay;
      pattern.setTransform(new DOMMatrix().translate(ox, oy).scale(1 / a));
      ctx.fillStyle = pattern;
      ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
    }
  }
  ctx.restore();
};

const noise = (ctx: Ctx, rect: Rect, effects: Effect[]) => {
  for (const e of effects.filter((e) => e.type === "noise")) {
    if (!grain) {
      grain = canvas(160, 160);
      const g = grain.getContext("2d")!;
      const image = g.createImageData(160, 160);
      for (let i = 0; i < image.data.length; i += 4) {
        const v = Math.random() * 255;
        image.data.set([v, v, v, 255], i);
      }
      g.putImageData(image, 0, 0);
    }
    ctx.save();
    box(ctx, rect.x, rect.y, rect.w, rect.h, RADIUS);
    ctx.clip();
    ctx.globalAlpha = clamp(e.opacity);
    ctx.globalCompositeOperation = "overlay";
    ctx.fillStyle = ctx.createPattern(grain, "repeat")!;
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
    ctx.restore();
  }
};

/** A glass effect, and what is seen through it: the picture behind, frosted, in canvas pixels. */
type Glass = { e: Effect; behind: HTMLCanvasElement };

/** The light of a glass effect: the unit vector towards where it comes from, on the screen. */
const lightOf = (e: Effect) => lightVector(e.angle ?? -45);

/**
 * What a glass effect shows through it: the background and everything drawn so far, frosted by
 * its blur, and for text lifted a little so the glass reads against what is behind it.
 */
const glassOf = (ctx: Ctx, soft: HTMLCanvasElement, effects: Effect[], lift = 0): Glass[] =>
  effects
    .filter((e) => e.type === "glass")
    .map((e) => {
      const { width, height } = ctx.canvas;
      const frost = ((e.blur * SCALE) / 2) * ctx.getTransform().a;
      const behind = canvas(width, height);
      const g = behind.getContext("2d")!;
      const pad = frost * 3;
      if (frost > 0) g.filter = `blur(${frost}px)`;
      g.drawImage(soft, -pad, -pad, width + pad * 2, height + pad * 2);
      g.fillStyle = "rgba(0,0,0,0.28)";
      g.fillRect(0, 0, width, height);
      g.drawImage(ctx.canvas as HTMLCanvasElement, 0, 0);
      g.filter = "none";
      if (lift > 0) {
        g.fillStyle = white(lift);
        g.fillRect(0, 0, width, height);
      }
      return { e, behind };
    });

/** A gradient along the light across a box: bright on the lit side, a weaker glint opposite. */
const glint = (ctx: Ctx, rect: Rect, e: Effect, strength = 1) => {
  const { dx, dy } = lightOf(e);
  const cx = rect.x + rect.w / 2;
  const cy = rect.y + rect.h / 2;
  const len = (Math.abs(dx) * rect.w + Math.abs(dy) * rect.h) / 2 || 1;
  const light = ctx.createLinearGradient(cx + dx * len, cy + dy * len, cx - dx * len, cy - dy * len);
  const i = clamp(e.opacity) * strength;
  // Splay spreads the light from the lit corner along the edges, towards the middle.
  const spread = clamp((e.splay ?? 0) / 100);
  light.addColorStop(0, white(i));
  light.addColorStop(0.4 + spread * 0.25, white(i * spread * 0.5));
  light.addColorStop(0.5 + spread * 0.15, white(0));
  light.addColorStop(0.7 - spread * 0.05, white(0));
  light.addColorStop(1, white(i * 0.55));
  return light;
};

/**
 * A card as glass: what is behind it, frosted; along its edge, as thick as its depth, the picture
 * is bent outwards, more towards the very edge; rainbow fringes where the edge splits the light;
 * and the light catching the edge on the side it comes from.
 */
const glassRect = (ctx: Ctx, rect: Rect, { e, behind }: Glass) => {
  const depth = Math.max(1, Math.min((e.depth ?? 20) * SCALE, rect.w / 2, rect.h / 2));
  const bend = ((e.refraction ?? 60) / 100) * 0.08;
  const m = ctx.getTransform();
  const centre = m.transformPoint({ x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 });
  ctx.save();
  box(ctx, rect.x, rect.y, rect.w, rect.h, RADIUS);
  ctx.clip();
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(behind, 0, 0);
  ctx.restore();
  // The edge, in four rings from the inside out, each bending a little more.
  if (bend > 0)
    for (let k = 4; k >= 1; k--) {
      const inset = (depth * k) / 4;
      const s = 1 + bend * (1 - (k - 1) / 4);
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(rect.x, rect.y, rect.w, rect.h, RADIUS);
      ctx.roundRect(
        rect.x + inset,
        rect.y + inset,
        rect.w - inset * 2,
        rect.h - inset * 2,
        Math.max(0, RADIUS - inset),
      );
      ctx.clip("evenodd");
      ctx.setTransform(s, 0, 0, s, centre.x * (1 - s), centre.y * (1 - s));
      ctx.drawImage(behind, 0, 0);
      ctx.restore();
    }
  const { dx, dy } = lightOf(e);
  // Rainbow fringes: blue towards the light, red away from it, just inside the edge.
  const split = (e.dispersion ?? 30) / 100;
  if (split > 0) {
    const width = Math.max(2, depth * 0.35);
    const at = depth * 0.45;
    const shift = Math.max(1.5, depth * 0.12);
    ctx.save();
    ctx.globalCompositeOperation = "screen";
    ctx.filter = `blur(${Math.max(1, width * 0.4 * m.a)}px)`;
    ctx.lineWidth = width;
    for (const [colour, sign] of [
      ["rgba(80,170,255,", 1],
      ["rgba(255,90,140,", -1],
    ] as const) {
      ctx.strokeStyle = `${colour}${0.55 * split})`;
      box(
        ctx,
        rect.x + at + dx * shift * sign,
        rect.y + at + dy * shift * sign,
        rect.w - at * 2,
        rect.h - at * 2,
        Math.max(0, RADIUS - at),
      );
      ctx.stroke();
    }
    ctx.restore();
  }
  // Light: a soft glow inside the lit edge, then a fine bright line on the edge itself.
  ctx.save();
  ctx.filter = `blur(${Math.max(1, depth * 0.3 * m.a)}px)`;
  ctx.strokeStyle = glint(ctx, rect, e, 0.5);
  ctx.lineWidth = depth * 0.8;
  box(ctx, rect.x, rect.y, rect.w, rect.h, RADIUS);
  ctx.stroke();
  ctx.restore();
  ctx.strokeStyle = glint(ctx, rect, e);
  ctx.lineWidth = 2 * SCALE;
  box(ctx, rect.x + SCALE, rect.y + SCALE, rect.w - SCALE * 2, rect.h - SCALE * 2, RADIUS - SCALE);
  ctx.stroke();
  ctx.restore();
};

/**
 * Text with its effects: each drop shadow is drawn as the text with that shadow, then the text
 * itself on top; a blur effect blurs the text. With glass, the letters are filled with what is
 * behind them, frosted and shifted by its refraction, and their edges catch the light.
 */
const textFx = (
  ctx: Ctx,
  effects: Effect[],
  style: TextStyle,
  text: string,
  x: number,
  y: number,
  glass: Glass[] = [],
) => {
  const draw = () => {
    ctx.fillText(text, x, y);
    outline(ctx, style, text, x, y);
  };
  ctx.save();
  const blur = blurOf(effects);
  if (blur > 0) ctx.filter = `blur(${blur}px)`;
  const pane = glass[0];
  if (pane) {
    const fill = ctx.createPattern(pane.behind, "no-repeat")!;
    const { dx, dy } = lightOf(pane.e);
    const m = ctx.getTransform();
    const shift = ((pane.e.refraction ?? 60) / 100) * (pane.e.depth ?? 20) * 0.25 * SCALE * m.a;
    fill.setTransform(m.inverse().multiply(new DOMMatrix([1, 0, 0, 1, -dx * shift, -dy * shift])));
    ctx.fillStyle = fill;
  }
  for (const e of effects.filter((e) => e.type === "drop")) {
    ctx.save();
    shadow(ctx, e);
    draw();
    ctx.restore();
  }
  ctx.shadowColor = "transparent";
  draw();
  if (pane) {
    const { e } = pane;
    const size = ctx.measureText(text);
    const left = x - size.actualBoundingBoxLeft;
    const top = y - size.actualBoundingBoxAscent;
    const rect = {
      x: left,
      y: top,
      w: size.actualBoundingBoxLeft + size.actualBoundingBoxRight,
      h: size.actualBoundingBoxAscent + size.actualBoundingBoxDescent,
    };
    const edge = Math.max(1, Math.min(4, (e.depth ?? 20) / 10)) * SCALE * 0.6;
    const split = (e.dispersion ?? 30) / 100;
    if (split > 0) {
      const { dx, dy } = lightOf(e);
      ctx.save();
      ctx.globalCompositeOperation = "screen";
      ctx.lineWidth = edge;
      for (const [colour, sign] of [
        ["rgba(80,170,255,", 1],
        ["rgba(255,90,140,", -1],
      ] as const) {
        ctx.strokeStyle = `${colour}${0.6 * split})`;
        ctx.strokeText(text, x + dx * edge * sign, y + dy * edge * sign);
      }
      ctx.restore();
    }
    ctx.lineWidth = edge;
    ctx.strokeStyle = glint(ctx, rect, e);
    ctx.strokeText(text, x, y);
  }
  ctx.restore();
};

/** Text leaning forward, like an italic, for fonts that have no italic of their own. */
const slanted = (ctx: Ctx, x: number, y: number, lean: boolean, draw: () => void) => {
  if (!lean) return draw();
  ctx.save();
  ctx.translate(x, y);
  ctx.transform(1, 0, -0.2, 1, 0, 0);
  ctx.translate(-x, -y);
  draw();
  ctx.restore();
};

/** Draws a photo to fill `rect`, cropped by the song's frame. */
const fill = (ctx: Ctx, scene: Scene, index: number, rect: Rect, radius: number, blur = 0) => {
  const photo = photoFor(scene, index);
  const frame = scene.songs[index]?.frame ?? scene.settings.photo;
  const zoom = Math.max(rect.w / photo.width, rect.h / photo.height) * frame.zoom;
  const pw = photo.width * zoom;
  const ph = photo.height * zoom;
  ctx.save();
  box(ctx, rect.x, rect.y, rect.w, rect.h, radius);
  ctx.clip();
  ctx.imageSmoothingQuality = "high";
  ctx.fillStyle = "#000";
  ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
  // A blurred photo is drawn a little larger, so its edges stay sharp against the card.
  if (blur > 0) ctx.filter = `blur(${blur}px)`;
  const grow = blur * 2;
  ctx.drawImage(
    photo,
    rect.x + (rect.w - pw) * frame.x - grow,
    rect.y + (rect.h - ph) * frame.y - grow,
    pw + grow * 2,
    ph + grow * 2,
  );
  ctx.restore();
};

/** The blurred photo behind both cards, darkened a little so the cards stand out. */
export const drawPlayBackground = (ctx: Ctx, soft: HTMLCanvasElement) => {
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(soft, 0, 0, G.w, G.h);
  ctx.fillStyle = "rgba(0,0,0,0.28)";
  ctx.fillRect(0, 0, G.w, G.h);
};

export type PlayStatic = {
  scene: Scene;
  index: number;
  change: number;
  soft: HTMLCanvasElement;
  theme: Theme;
  /** Seconds into the whole video, and its length, for the layers' clips on the timeline. */
  time?: number;
  total?: number;
};

/** How strong a glass is when it was never changed, 0–1. */
export const GLASS_STRENGTH = 0.5;
/** A glass strength as a factor: 0 is no glass, 1 the design's own, 2 the strongest. */
const glassStrength = (value = GLASS_STRENGTH) => value / GLASS_STRENGTH;

/** Everything except the spectrum and the moving bars; it only changes when the song changes. */
export const drawPlayStatic = (ctx: Ctx, { scene, index, change, soft, theme, time, total }: PlayStatic) => {
  const { settings, songs } = scene;
  const { words, look } = settings;
  layoutPlay(look);
  const font = family(look.khmerFont);
  const type = typeOf(look);
  ctx.textBaseline = "middle";
  const hidden = new Set(look.hidden ?? []);
  const motion = (layer: TrackLayer) => motionAt(look, layer, time, total);

  // Photo card, columns 1–9, darker along the bottom where the music spectrum runs.
  const photoFx = effectsOf(look, "photo");
  const photoM = motion("photo");
  if (!hidden.has("photo") && photoM.alpha > 0) {
    ctx.save();
    applyMotion(ctx, photoM, PHOTO);
    dropShadows(ctx, PHOTO, photoFx);
    fill(ctx, scene, index, PHOTO, RADIUS, blurOf(photoFx));
    ctx.save();
    box(ctx, PHOTO.x, PHOTO.y, PHOTO.w, PHOTO.h, RADIUS);
    ctx.clip();
    const foot = ctx.createLinearGradient(0, PHOTO.y + PHOTO.h - 300, 0, PHOTO.y + PHOTO.h);
    foot.addColorStop(0, "rgba(0,0,0,0)");
    foot.addColorStop(1, "rgba(0,0,0,0.62)");
    ctx.fillStyle = foot;
    ctx.fillRect(PHOTO.x, PHOTO.y + PHOTO.h - 300, PHOTO.w, 300);
    ctx.restore();
    for (const pane of glassOf(ctx, soft, photoFx)) glassRect(ctx, PHOTO, pane);
    innerShadows(ctx, PHOTO, photoFx);
    noise(ctx, PHOTO, photoFx);
    ctx.restore();
  }

  // Panel, columns 10–22. "Song list background": glass, solid or none.
  const panelM = motion("panel");
  const panelPic = look.panelImage && scene.panelPicture;
  const clear = look.panel === "clear";
  if ((!clear || panelPic) && !hidden.has("panel") && panelM.alpha > 0) {
    ctx.save();
    applyMotion(ctx, panelM, PANEL);
    const panelFx = effectsOf(look, "panel");
    const glass = glassStrength(look.panelGlass);
    // A glass effect takes the place of the panel's own fill: its tint goes over it. What it
    // shows is taken before the shadow, which is drawn as a black card under the panel.
    const panes = glassOf(ctx, soft, panelFx);
    dropShadows(ctx, PANEL, panelFx);
    for (const pane of panes) glassRect(ctx, PANEL, pane);
    if (clear) {
      // No fill of its own: only the picture.
    } else if (panes.length) {
      ctx.fillStyle = look.panel === "solid" ? "rgba(18,12,16,0.55)" : `rgba(10,6,10,${0.22 * glass})`;
      box(ctx, PANEL.x, PANEL.y, PANEL.w, PANEL.h, RADIUS);
      ctx.fill();
    } else {
      ctx.fillStyle = look.panel === "solid" ? "#120c10" : "#000";
      box(ctx, PANEL.x, PANEL.y, PANEL.w, PANEL.h, RADIUS);
      ctx.fill();
    }
    if (look.panel === "glass" && !panes.length) {
      ctx.save();
      box(ctx, PANEL.x, PANEL.y, PANEL.w, PANEL.h, RADIUS);
      ctx.clip();
      // Background blur: what is seen through the glass is blurred more.
      const behind = blurOf(panelFx) + Math.max(0, glass - 1) * 24;
      if (behind > 0) ctx.filter = `blur(${behind}px)`;
      ctx.drawImage(soft, -behind * 2, -behind * 2, G.w + behind * 4, G.h + behind * 4);
      ctx.filter = "none";
      ctx.fillStyle = `rgba(10,6,10,${0.42 * glass})`;
      ctx.fillRect(PANEL.x, PANEL.y, PANEL.w, PANEL.h);
      const sheen = ctx.createLinearGradient(PANEL.x, PANEL.y, PANEL.x + PANEL.w, PANEL.y + PANEL.h);
      sheen.addColorStop(0, white(0.1 * glass));
      sheen.addColorStop(1, white(0.02 * glass));
      ctx.fillStyle = sheen;
      ctx.fillRect(PANEL.x, PANEL.y, PANEL.w, PANEL.h);
      ctx.restore();
    }
    if (panelPic && look.panelImage) imageFill(ctx, PANEL, panelPic, look.panelImage);
    innerShadows(ctx, PANEL, panelFx);
    noise(ctx, PANEL, panelFx);
    ctx.restore();
  }

  // Title, rows 1–3: its size, made smaller when it would not fit the text columns.
  const titleM = motion("title");
  if (words.title && !hidden.has("title") && titleM.alpha > 0) {
    const style = type.title;
    const titleText = cased(words.title, style.case);
    const want = style.size * SCALE;
    ctx.save();
    applyMotion(ctx, titleM, TITLE);
    applyStyle(ctx, style, want);
    ctx.font = fontOf(ctx, style, want, font, 700).css;
    const size = Math.min(want, (want * TEXT.w * 0.96) / ctx.measureText(titleText).width);
    const title = fontOf(ctx, style, size, font, 700);
    ctx.font = title.css;
    applyStyle(ctx, style, size);
    ctx.textAlign = "center";
    const x = TITLE.x + TITLE.w / 2 + (type.titleX ?? 0) * SCALE;
    const y = TITLE.y + TITLE.h * 0.62 + (type.titleY ?? 0) * SCALE;
    // An italic font leans by itself; any other font is slanted here.
    ctx.fillStyle = "#fff";
    const titleFx = effectsOf(look, "title");
    const panes = glassOf(ctx, soft, titleFx, 0.16);
    slanted(ctx, x, y, !title.italic, () => textFx(ctx, titleFx, style, titleText, x, y, panes));
    ctx.restore();
  }

  // Line below the name: on the lower right of the title, moved by its X and Y.
  const creditM = motion("credit");
  if (words.subtitle && !hidden.has("credit") && creditM.alpha > 0) {
    const style = type.credit;
    const size = style.size * SCALE;
    ctx.save();
    applyMotion(ctx, creditM, TITLE);
    const credit = fontOf(ctx, style, size, font, 700);
    ctx.font = credit.css;
    applyStyle(ctx, style, size);
    ctx.fillStyle = white(0.6);
    ctx.textAlign = "right";
    ctx.shadowColor = "rgba(0,0,0,0.35)";
    ctx.shadowBlur = 4;
    const x = TITLE.x + TITLE.w - 8 + type.creditX * SCALE;
    const y = TITLE.y + TITLE.h - 14 + type.creditY * SCALE;
    const said = style.case
      ? cased(words.subtitle, style.case)
      : isKhmer(words.subtitle)
        ? words.subtitle
        : words.subtitle.toUpperCase();
    const text = ellipsis(ctx, said, TEXT.w);
    slanted(ctx, x, y, !credit.italic, () => {
      ctx.fillText(text, x, y);
      outline(ctx, style, text, x, y);
    });
    ctx.restore();
  }

  // Song list, rows 4–13.
  const listM = motion("list");
  if (!songs.length || hidden.has("list") || listM.alpha <= 0) return;
  const hideBand = hidden.has("band");
  const style = type.list;
  const { size, rowH, visible, offset, top } = rows(type, songs.length, index, change);
  const khmerNumbers = songs.some((s) => isKhmer(s.title));
  const listFx = effectsOf(look, "list");
  // Seen through glass letters: everything up to the list, taken once before any row is drawn.
  const panes = glassOf(ctx, soft, listFx, 0.16);
  ctx.save();
  applyMotion(ctx, listM, LIST);
  // Moved as one, with its window, the playing song’s row and all.
  ctx.translate((type.listX ?? 0) * SCALE, (type.listY ?? 0) * SCALE);
  ctx.beginPath();
  ctx.rect(LIST.x - 20, top - 4, LIST.w + 40, rowH * visible + 8);
  ctx.clip();
  ctx.textAlign = "left";
  const listFont = fontOf(ctx, style, size, font, 400).css;
  ctx.font = listFont;
  applyStyle(ctx, style, size);
  // Khmer digits differ in width, so the titles start after the widest number.
  const numberW = Math.max(...songs.map((_, i) => ctx.measureText(`${numeral(i + 1, khmerNumbers)}.`).width));
  const x0 = LIST.x + 40;
  // Every name has the same size: if a name would not fit beside the playing song's time, the whole
  // list is made a little smaller (down to 70 %), so no row looks different from the others.
  const free = LIST.w - 40 - numberW - size * 0.3 - 30;
  const fit = Math.min(
    1,
    ...songs.map((s) => {
      const keep = timeWidth(ctx, font, s.frames) + rowH * 0.84 * 0.45 + 24;
      return clamp((free - keep) / ctx.measureText(cased(s.title, style.case)).width, 0.7, 1);
    }),
  );
  const nameFont = fit < 1 ? fontOf(ctx, style, size * fit, font, 400).css : listFont;
  songs.forEach((s, i) => {
    const mid = top + i * rowH - offset + rowH / 2;
    if (mid < top - rowH || mid > top + rowH * (visible + 1)) return;
    const on = i === index ? change : i === index - 1 ? 1 - change : 0;
    let room = LIST.w - 40 - numberW - size * 0.3 - 30;
    if (on > 0 && !hideBand) {
      ctx.font = nameFont;
      const nameW = ctx.measureText(cased(s.title, style.case)).width;
      room -= nowPlaying(ctx, { scene, i, s, mid, on, rowH, nameW, room, words: words.nowPlaying, font, theme });
    }
    ctx.font = listFont;
    ctx.fillStyle = "#fff";
    const number = `${numeral(i + 1, khmerNumbers)}.`;
    const nameX = x0 + numberW + size * 0.3;
    // The number of the playing song gives way to the moving bars.
    ctx.globalAlpha = hideBand ? 0.9 : 0.9 * (1 - on);
    if (on < 1 || hideBand) textFx(ctx, listFx, style, number, x0, mid, panes);
    ctx.font = nameFont;
    const name = ellipsis(ctx, cased(s.title, style.case), room);
    ctx.globalAlpha = 0.88 + 0.12 * on;
    textFx(ctx, listFx, style, name, nameX, mid, panes);
    ctx.globalAlpha = 1;
  });
  ctx.restore();
};

/** The band behind the playing song, and the song's small photo in front of it (where the number was). */
const band = (mid: number, rowH: number) => {
  const h = rowH * 0.84;
  const art = h * 0.72;
  return {
    x: LIST.x,
    y: mid - h / 2,
    w: LIST.w,
    h,
    art: { x: LIST.x + 40 + h * 0.04, y: mid - art / 2, size: art, r: art * 0.24 },
  };
};

/** Room kept on the right of the band for the live time, "00:00 / 00:00". */
const TIME_FONT = (font: string) => `600 25px ${font}`;
const timeWidth = (ctx: Ctx, font: string, frames: number) => {
  ctx.save();
  ctx.font = TIME_FONT(font);
  const total = clock(frames / FPS);
  const w = ctx.measureText(`${total.replace(/\d/g, "0")} / ${total}`).width;
  ctx.restore();
  return w;
};

/**
 * The playing song's row, as frosted glass lifted off the list: a soft shadow under it, a wash of
 * the theme colour from the left, a light edge, and the song's own photo in front. The time and
 * the progress are drawn on top every frame. Returns the width it keeps on the right.
 */
const nowPlaying = (
  ctx: Ctx,
  {
    scene,
    i,
    s,
    mid,
    on,
    rowH,
    nameW,
    room,
    words,
    font,
    theme,
  }: {
    scene: Scene;
    i: number;
    s: { frames: number };
    mid: number;
    on: number;
    rowH: number;
    nameW: number;
    room: number;
    words: string;
    font: string;
    theme: Theme;
  },
) => {
  const r = band(mid, rowH);
  const round = r.h / 2;
  const glass = glassStrength(scene.settings.look.rowGlass);
  ctx.save();
  ctx.globalAlpha = on;
  ctx.shadowColor = "transparent";
  if ("letterSpacing" in ctx) ctx.letterSpacing = "0px";

  // Lift: a dark shadow below and a faint glow of the theme colour around it.
  ctx.save();
  ctx.globalAlpha = on * Math.min(1, glass);
  ctx.shadowColor = "rgba(0,0,0,0.45)";
  ctx.shadowBlur = 28;
  ctx.shadowOffsetY = 10;
  ctx.fillStyle = "rgba(14,16,24,0.55)";
  box(ctx, r.x, r.y, r.w, r.h, round);
  ctx.fill();
  ctx.shadowColor = withAlpha(theme.glow, 0.45);
  ctx.shadowBlur = 36;
  ctx.shadowOffsetY = 0;
  ctx.fill();
  ctx.restore();

  ctx.save();
  box(ctx, r.x, r.y, r.w, r.h, round);
  ctx.clip();
  // Your own picture behind the row, filling it, darkened so the name stays readable.
  const picture = scene.bands?.[scene.songs[i]?.id] ?? scene.band;
  if (picture) {
    const zoom = Math.max(r.w / picture.width, r.h / picture.height);
    const pw = picture.width * zoom;
    const ph = picture.height * zoom;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(picture, r.x + (r.w - pw) / 2, r.y + (r.h - ph) / 2, pw, ph);
    // Your gradient over the picture, as in a design tool.
    paintGradient(ctx, r, scene.settings.look.bandFill ?? BAND_FILL);
  }
  // Frosted glass
  ctx.fillStyle = white(0.07 * glass);
  ctx.fillRect(r.x, r.y, r.w, r.h);
  // A wash of the theme colour from the left
  const wash = ctx.createLinearGradient(r.x, 0, r.x + r.w * 0.7, 0);
  wash.addColorStop(0, withAlpha(theme.glow, 0.34 * glass));
  wash.addColorStop(1, withAlpha(theme.glow, 0));
  ctx.fillStyle = wash;
  ctx.fillRect(r.x, r.y, r.w, r.h);
  // Light falling on the top half
  const sheen = ctx.createLinearGradient(0, r.y, 0, r.y + r.h);
  sheen.addColorStop(0, white(0.12 * glass));
  sheen.addColorStop(0.5, white(0.02 * glass));
  sheen.addColorStop(1, white(0));
  ctx.fillStyle = sheen;
  ctx.fillRect(r.x, r.y, r.w, r.h);
  ctx.restore();
  // Edge: bright at the top left, fading round the band
  const edge = ctx.createLinearGradient(r.x, r.y, r.x + r.w * 0.6, r.y + r.h);
  edge.addColorStop(0, white(Math.min(1, 0.6 * glass)));
  edge.addColorStop(0.5, white(0.14 * glass));
  edge.addColorStop(1, white(0.06 * glass));
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1.5;
  box(ctx, r.x + 0.75, r.y + 0.75, r.w - 1.5, r.h - 1.5, round - 0.75);
  ctx.stroke();

  // The song's own photo, small, with a soft shadow; the moving bars go on it every frame.
  const { art } = r;
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.5)";
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 4;
  ctx.fillStyle = "#000";
  box(ctx, art.x, art.y, art.size, art.size, art.r);
  ctx.fill();
  ctx.restore();
  fill(ctx, scene, i, { x: art.x, y: art.y, w: art.size, h: art.size }, art.r);
  ctx.save();
  box(ctx, art.x, art.y, art.size, art.size, art.r);
  ctx.fillStyle = "rgba(0,0,0,0.42)";
  ctx.fill();
  ctx.strokeStyle = white(0.3);
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.restore();

  // Right side: room for the live time; the label only when the whole name still fits.
  let used = timeWidth(ctx, font, s.frames) + round * 0.9;
  if (words) {
    const khmer = isKhmer(words);
    ctx.font = `${khmer ? 700 : 800} ${khmer ? 19 : 14}px ${font}`;
    const gap = khmer ? 0 : 2.4;
    const textW = khmer
      ? ctx.measureText(words).width
      : [...words].reduce((w, ch) => w + ctx.measureText(ch).width + gap, -gap);
    const pillW = textW + 30;
    if (nameW + 24 <= room - used - pillW - 20) {
      const pillX = r.x + r.w - used - 20 - pillW;
      ctx.fillStyle = withAlpha(theme.glow, 0.24);
      box(ctx, pillX, mid - 16, pillW, 32, 16);
      ctx.fill();
      ctx.strokeStyle = withAlpha(theme.bar, 0.5);
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.fillStyle = theme.bar;
      ctx.textAlign = "left";
      spaced(ctx, words, pillX + 15, mid + 1, gap);
      used += pillW + 20;
    }
  }
  ctx.restore();
  return used;
};

/** A colour given as #rrggbb, with transparency. */
const withAlpha = (hex: string, alpha: number) => {
  const n = parseInt(hex.slice(1, 7), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
};

/**
 * Drawn every frame on the playing song's row:
 * - the band fills with light from the left as the song plays, ending in a soft glowing edge.
 *   It is blended with "screen", so the white song name stays pure white;
 * - white bars on the song's photo that follow the music, bass on the left, treble on the right;
 * - the time, "elapsed / length", on the right.
 */
export const drawPlayEqualiser = (
  ctx: Ctx,
  look: Look,
  count: number,
  index: number,
  change: number,
  levels: Uint8Array,
  local: number,
  frames: number,
  font: string,
  theme: Theme,
  videoTime?: number,
  videoLength?: number,
) => {
  layoutPlay(look);
  const type = typeOf(look);
  if (look.hidden?.includes("list") || look.hidden?.includes("band")) return;
  const listM = motionAt(look, "list", videoTime, videoLength);
  if (listM.alpha <= 0) return;
  const { rowH, visible, offset, top } = rows(type, count, index, change);
  const mid = top + index * rowH - offset + rowH / 2;
  if (mid < top || mid > top + rowH * visible) return;
  const r = band(mid, rowH);
  const round = r.h / 2;
  ctx.save();
  applyMotion(ctx, listM, LIST);
  ctx.translate((type.listX ?? 0) * SCALE, (type.listY ?? 0) * SCALE);
  ctx.globalAlpha *= change;

  // Progress as light filling the band
  const head = r.x + r.w * clamp(local / Math.max(1, frames));
  ctx.save();
  ctx.globalAlpha *= Math.min(1, glassStrength(look.rowGlass));
  box(ctx, r.x, r.y, r.w, r.h, round);
  ctx.clip();
  ctx.globalCompositeOperation = "screen";
  // One gradient across the whole band: brighter towards the playing point, then a soft fade.
  const at = (head - r.x) / r.w;
  const feather = 90 / r.w;
  const light = ctx.createLinearGradient(r.x, 0, r.x + r.w, 0);
  light.addColorStop(0, withAlpha(theme.glow, 0.08));
  light.addColorStop(clamp(at - feather * 1.5), withAlpha(theme.glow, 0.2));
  light.addColorStop(clamp(at), withAlpha(theme.bar, 0.3));
  light.addColorStop(clamp(at + feather), withAlpha(theme.bar, 0));
  light.addColorStop(1, withAlpha(theme.bar, 0));
  ctx.fillStyle = light;
  ctx.fillRect(r.x, r.y, r.w, r.h);
  ctx.restore();

  // Bars on the photo
  const { art } = r;
  const bars = 4;
  const barW = art.size * 0.1;
  const gap = art.size * 0.07;
  const tall = art.size * 0.56;
  const cx = art.x + art.size / 2;
  const left = cx - (bars * barW + (bars - 1) * gap) / 2;
  const group = Math.floor(levels.length / bars);
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.5)";
  ctx.shadowBlur = 6;
  ctx.fillStyle = "#fff";
  for (let i = 0; i < bars; i++) {
    let peak = 0;
    for (let k = i * group; k < (i + 1) * group; k++) peak = Math.max(peak, levels[k] ?? 0);
    const h = tall * (0.22 + 0.78 * (peak / 255));
    ctx.beginPath();
    ctx.roundRect(left + i * (barW + gap), mid + tall / 2 - h, barW, h, barW / 2);
    ctx.fill();
  }
  ctx.restore();

  // Time: elapsed in white, the length softer.
  ctx.font = TIME_FONT(font);
  ctx.textBaseline = "middle";
  ctx.textAlign = "right";
  const right = r.x + r.w - round * 0.9;
  const total = ` / ${clock(frames / FPS)}`;
  ctx.fillStyle = white(0.55);
  ctx.fillText(total, right, mid + 1);
  ctx.fillStyle = "#fff";
  ctx.fillText(clock(local / FPS), right - ctx.measureText(total).width, mid + 1);
  ctx.restore();
};

/* ---------- 9:16: one song card ---------- */

const TALL = { w: 1080, h: 1920 };
const CARD_W = 810;
const INSET = 48;
const ART = CARD_W - INSET * 2;
const CARD_H = INSET + ART + 300;
const CARD = { x: (TALL.w - CARD_W) / 2, y: (TALL.h - CARD_H) / 2, w: CARD_W, h: CARD_H };
const ART_RECT = { x: CARD.x + INSET, y: CARD.y + INSET, w: ART, h: ART };

/** The music spectrum along the bottom of the card. */
export const PLAY_TALL_SPECTRUM = { x: ART_RECT.x - 6, width: ART + 12, mid: CARD.y + CARD.h - 78, scale: 0.7 };

/** The photo's own colour, as an average of its small blurred copy. */
const colours = new WeakMap<HTMLCanvasElement, [number, number, number]>();
const average = (soft: HTMLCanvasElement): [number, number, number] => {
  const known = colours.get(soft);
  if (known) return known;
  const data = soft.getContext("2d", { willReadFrequently: true })!.getImageData(0, 0, soft.width, soft.height).data;
  const sum = [0, 0, 0];
  for (let i = 0; i < data.length; i += 4) for (let c = 0; c < 3; c++) sum[c] += data[i + c];
  const n = data.length / 4;
  const rgb = sum.map((v) => v / n) as [number, number, number];
  colours.set(soft, rgb);
  return rgb;
};
const shade = ([r, g, b]: [number, number, number], keep: number) =>
  `rgb(${Math.round(r * keep)},${Math.round(g * keep)},${Math.round(b * keep)})`;

/** Plain background in the photo's colour, darkened. */
export const drawPlayTallBackground = (ctx: Ctx, soft: HTMLCanvasElement) => {
  const rgb = average(soft);
  const glow = ctx.createRadialGradient(TALL.w / 2, TALL.h * 0.45, 0, TALL.w / 2, TALL.h * 0.45, TALL.h * 0.7);
  glow.addColorStop(0, shade(rgb, 0.72));
  glow.addColorStop(1, shade(rgb, 0.45));
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, TALL.w, TALL.h);
};

/** The card: the song's photo, its name and the artist. The spectrum is drawn on top each frame. */
export const drawPlayTallStatic = (ctx: Ctx, { scene, index, soft }: PlayStatic) => {
  const { settings, songs } = scene;
  const { words, look } = settings;
  const font = family(look.khmerFont);
  const type = typeOf(look);
  const song = songs[index];

  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.4)";
  ctx.shadowBlur = 50;
  ctx.shadowOffsetY = 20;
  ctx.fillStyle = shade(average(soft), 0.14);
  box(ctx, CARD.x, CARD.y, CARD.w, CARD.h, 22);
  ctx.fill();
  ctx.restore();
  fill(ctx, scene, index, ART_RECT, 16);

  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  const textY = ART_RECT.y + ART + 66;
  if (song) {
    // The song name in the song list's font; the artist in the font of the line below the name.
    ctx.save();
    const name = fontOf(ctx, type.list, isKhmer(song.title) ? 62 : 58, font, 700);
    ctx.font = name.css;
    applyStyle(ctx, type.list, 58);
    ctx.fillStyle = "#fff";
    const text = ellipsis(ctx, cased(song.title, type.list.case), ART);
    ctx.fillText(text, ART_RECT.x, textY);
    outline(ctx, type.list, text, ART_RECT.x, textY);
    ctx.restore();
  }
  if (words.title) {
    ctx.save();
    const artist = fontOf(ctx, type.credit, isKhmer(words.title) ? 44 : 42, font, 700);
    ctx.font = artist.css;
    ctx.fillStyle = white(0.62);
    ctx.fillText(ellipsis(ctx, words.title, ART), ART_RECT.x, textY + 76);
    ctx.restore();
  }
};

/* ---------- Peaks: the music spectrum of the album poster ---------- */

/**
 * Thin white bars standing on one line, bass on the left: quiet bands stay as small dots on the
 * line and loud ones rise as tall rounded bars, with a faint glow of the theme colour.
 * `base` is the line they stand on; `tall` the height of the loudest bar.
 */
export const drawPeaks = (
  ctx: Ctx,
  levels: Uint8Array,
  area: { x: number; width: number; base: number; tall: number },
  theme: Theme,
  count = 72,
) => {
  const step = area.width / (count - 1);
  const barW = Math.max(3, step * 0.42);
  const bands = levels.length;
  ctx.save();
  ctx.fillStyle = "#fff";
  ctx.shadowColor = withAlpha(theme.glow, 0.55);
  ctx.shadowBlur = 10;
  for (let i = 0; i < count; i++) {
    // Spread the bands over the bars, smoothly, with the treble a little quieter.
    const at = (i / (count - 1)) * (bands - 1);
    const a = Math.floor(at);
    const level = ((levels[a] ?? 0) * (1 - (at - a)) + (levels[Math.min(bands - 1, a + 1)] ?? 0) * (at - a)) / 255;
    const h = area.tall * level ** 1.15 * (1 - (i / count) * 0.25);
    const x = area.x + i * step;
    ctx.beginPath();
    if (h < barW * 1.6) ctx.arc(x, area.base - barW / 2, barW / 2, 0, Math.PI * 2);
    else ctx.roundRect(x - barW / 2, area.base - h, barW, h, barW / 2);
    ctx.fill();
  }
  ctx.restore();
};

/* ---------- 9:16: album poster ---------- */

const ALBUM = {
  head: 250,
  art: { x: 190, y: 350, w: 700, h: 700 },
  name: 1150,
  credit: 1250,
  peaks: { x: 120, width: 840, base: 1540, tall: 190 },
  progress: { x: 150, w: 780, y: 1660 },
  next: 1800,
};

/** The photo blurred over the whole frame, darkened, with a soft lighter frame near the edges. */
export const drawAlbumBackground = (ctx: Ctx, soft: HTMLCanvasElement) => {
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(soft, 0, 0, TALL.w, TALL.h);
  ctx.fillStyle = "rgba(0,0,0,0.32)";
  ctx.fillRect(0, 0, TALL.w, TALL.h);
  ctx.save();
  ctx.filter = "blur(18px)";
  ctx.strokeStyle = white(0.09);
  ctx.lineWidth = 34;
  box(ctx, 60, 60, TALL.w - 120, TALL.h - 120, 40);
  ctx.stroke();
  ctx.restore();
};

/** A line of text in the middle of the frame, shrunk to fit, with a soft shadow. */
const centred = (ctx: Ctx, text: string, y: number, css: string, size: number, max: number) => {
  ctx.font = css;
  const wide = ctx.measureText(text).width;
  if (wide > max) ctx.font = css.replace(`${size}px`, `${Math.max(size * 0.55, (size * max) / wide)}px`);
  ctx.fillText(ellipsis(ctx, text, max), TALL.w / 2, y);
};

/** Heading, the song's photo, its name, the artist and the next song. Spectrum and time are drawn each frame. */
export const drawAlbumStatic = (ctx: Ctx, { scene, index }: PlayStatic) => {
  const { settings, songs } = scene;
  const { words, look } = settings;
  const font = family(look.khmerFont);
  const type = typeOf(look);
  const song = songs[index];
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  // English text in bold capitals of a plain font, as on an album poster, unless an English font is chosen.
  const css = (style: TextStyle, text: string, size: number, weight: number) =>
    !isKhmer(text) && !style.latinFont?.trim()
      ? `${weight} ${size}px ${font}`
      : fontOf(ctx, style, size, font, weight).css;
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.45)";
  ctx.shadowBlur = 16;
  ctx.shadowOffsetY = 5;
  ctx.fillStyle = "#fff";
  if (words.title) {
    const size = isKhmer(words.title) ? 118 : 128;
    applyStyle(ctx, type.title, size);
    const text = type.title.case
      ? cased(words.title, type.title.case)
      : isKhmer(words.title)
        ? words.title
        : words.title.toUpperCase();
    centred(ctx, text, ALBUM.head, css(type.title, text, size, 800), size, 940);
  }
  if (song) {
    const size = isKhmer(song.title) ? 116 : 100;
    applyStyle(ctx, type.list, size);
    const text = type.list.case
      ? cased(song.title, type.list.case)
      : isKhmer(song.title)
        ? song.title
        : song.title.toUpperCase();
    centred(ctx, text, ALBUM.name, css(type.list, text, size, 800), size, 960);
  }
  if (words.subtitle) {
    const size = isKhmer(words.subtitle) ? 64 : 70;
    applyStyle(ctx, type.credit, size);
    const text = isKhmer(words.subtitle) ? words.subtitle : words.subtitle.toUpperCase();
    centred(ctx, text, ALBUM.credit, css(type.credit, text, size, 700), size, 900);
  }
  ctx.restore();

  // The song's photo, big, with a deep shadow.
  const { art } = ALBUM;
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.5)";
  ctx.shadowBlur = 60;
  ctx.shadowOffsetY = 24;
  ctx.fillStyle = "#000";
  box(ctx, art.x, art.y, art.w, art.h, 30);
  ctx.fill();
  ctx.restore();
  fill(ctx, scene, index, art, 30);

  // The next song, small, under the time.
  const next = songs[index + 1];
  if (next) {
    ctx.save();
    if ("letterSpacing" in ctx) ctx.letterSpacing = "0px";
    ctx.fillStyle = white(0.55);
    ctx.font = `700 26px ${font}`;
    const label = "NEXT";
    ctx.textAlign = "left";
    ctx.font = `700 34px ${font}`;
    const title = ellipsis(ctx, next.title, 700);
    const titleW = ctx.measureText(title).width;
    ctx.font = `700 26px ${font}`;
    const labelW = ctx.measureText(label).width + 24;
    let x = (TALL.w - labelW - titleW) / 2;
    spaced(ctx, label, x, ALBUM.next, 3);
    x += labelW;
    ctx.fillStyle = white(0.85);
    ctx.font = `700 34px ${font}`;
    ctx.fillText(title, x, ALBUM.next);
    ctx.restore();
  }
};

/** Each frame: the peaks and the progress line with the time. */
export const drawAlbumLive = (
  ctx: Ctx,
  {
    levels,
    local,
    frames,
    font,
    theme,
  }: { levels: Uint8Array; local: number; frames: number; font: string; theme: Theme },
) => {
  drawPeaks(ctx, levels, ALBUM.peaks, theme);
  const { x, w, y } = ALBUM.progress;
  const done = clamp(local / Math.max(1, frames));
  ctx.save();
  ctx.fillStyle = white(0.22);
  box(ctx, x, y - 4, w, 8, 4);
  ctx.fill();
  ctx.fillStyle = "#fff";
  ctx.shadowColor = withAlpha(theme.glow, 0.7);
  ctx.shadowBlur = 12;
  box(ctx, x, y - 4, Math.max(8, w * done), 8, 4);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x + w * done, y, 13, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.font = `600 30px ${font}`;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillStyle = white(0.9);
  ctx.fillText(clock(local / FPS), x, y + 50);
  ctx.textAlign = "right";
  ctx.fillStyle = white(0.6);
  ctx.fillText(clock(frames / FPS), x + w, y + 50);
  ctx.restore();
};

/* ---------- Gradient fills ---------- */

/** The colour of a gradient at `t` (0–1), as red, green, blue and alpha 0–255. */
const colourAt = (stops: GradientStop[], t: number): [number, number, number, number] => {
  const rgb = (hex: string) => {
    const n = parseInt(hex.slice(1, 7), 16) || 0;
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };
  const last = stops.length - 1;
  let i = 0;
  while (i < last && stops[i + 1].at < t) i++;
  const a = stops[i];
  const b = stops[Math.min(last, i + 1)];
  const k = b.at > a.at ? clamp((t - a.at) / (b.at - a.at)) : 0;
  const [ar, ag, ab] = rgb(a.color);
  const [br, bg, bb] = rgb(b.color);
  return [ar + (br - ar) * k, ag + (bg - ag) * k, ab + (bb - ab) * k, (a.opacity + (b.opacity - a.opacity) * k) * 255];
};

/** Diamond gradients have no canvas gradient, so they are drawn small, pixel by pixel, and kept. */
const diamonds = new Map<string, HTMLCanvasElement>();
const diamond = (stops: GradientStop[]) => {
  const key = JSON.stringify(stops);
  const known = diamonds.get(key);
  if (known) return known;
  const W = 256;
  const H = 64;
  const image = canvas(W, H);
  const paint = image.getContext("2d")!;
  const data = paint.createImageData(W, H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const t = Math.min(1, Math.abs(((x + 0.5) / W) * 2 - 1) + Math.abs(((y + 0.5) / H) * 2 - 1));
      data.data.set(colourAt(stops, t), (y * W + x) * 4);
    }
  paint.putImageData(data, 0, 0);
  if (diamonds.size > 20) diamonds.clear();
  diamonds.set(key, image);
  return image;
};

/**
 * Fills `r` with a gradient: linear along its angle, radial and diamond from the middle out to the
 * edges, angular round the middle starting at its angle.
 */
export const paintGradient = (ctx: Ctx, r: Rect, gradient: Gradient) => {
  const stops = [...gradient.stops].sort((a, b) => a.at - b.at);
  if (!stops.length) return;
  const cx = r.x + r.w / 2;
  const cy = r.y + r.h / 2;
  const turn = (gradient.angle * Math.PI) / 180;
  const add = (fill: CanvasGradient) => {
    for (const s of stops) fill.addColorStop(clamp(s.at), rgba(s.color, s.opacity));
    return fill;
  };
  ctx.save();
  if (gradient.type === "linear") {
    const dx = Math.cos(turn);
    const dy = Math.sin(turn);
    const half = Math.abs((r.w / 2) * dx) + Math.abs((r.h / 2) * dy);
    ctx.fillStyle = add(ctx.createLinearGradient(cx - dx * half, cy - dy * half, cx + dx * half, cy + dy * half));
    ctx.fillRect(r.x, r.y, r.w, r.h);
  } else if (gradient.type === "radial") {
    ctx.translate(cx, cy);
    ctx.scale(r.w / 2, r.h / 2);
    ctx.fillStyle = add(ctx.createRadialGradient(0, 0, 0, 0, 0, 1));
    ctx.fillRect(-1, -1, 2, 2);
  } else if (gradient.type === "angular") {
    ctx.fillStyle = add(ctx.createConicGradient(turn, cx, cy));
    ctx.fillRect(r.x, r.y, r.w, r.h);
  } else {
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(diamond(stops), r.x, r.y, r.w, r.h);
  }
  ctx.restore();
};
