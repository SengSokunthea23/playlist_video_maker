import type { Scene } from "../renderer";
import type { Effect, EffectLayer, Gradient, GlassColors, Look, PhotoFrame, Settings, TextStyle } from "../../types";
import { type Clip, NO_CLIP } from "../clips";
import { type Ctx, canvas, cased, clamp, ellipsis, family } from "../../utils/draw";
import { fontOf, paintGradient, rgba, typeOf } from "./PlayCard";
import { FPS, clock } from "../audio";
import { photoFor } from "./PlayerCard";
import { themeOf } from "../themes";

/**
 * "Glass List" template: the photo over the whole video, a big title with a thick outline at the
 * top right, and the songs in a frosted glass panel under it, numbered in Khmer digits when the
 * names are Khmer. The logo, the glows and the shade are layers of their own (GLASS_ELEMENTS). Each
 * song is a dark rounded bar with its number, name and length; the song playing is a lighter bar
 * with moving bars in place of its number, a small label, and light that fills it as it plays.
 * Drawn in a 1280 × 720 design, × 1.5 for 1080p. 16:9 only.
 */

const S = 1.5;
const W = 1280;
const H = 720;
/** The glass panel the songs are in: its top and width. Its height follows the cards in it. */
const PANEL = { x: 605, y: 232, w: 600, r: 26 };
/** The lowest the panel goes. */
const PANEL_BOTTOM = H - 40;
/** Where the title sits: its middle, over the panel. */
const TITLE = { x: PANEL.x + PANEL.w / 2, y: 122, w: 640 };
/** Most cards shown at once; more songs scroll. */
const SHOWN = 6;
export const GLASS_STACK = { pad: 22, gap: 10 };
/** The glass colours of the design: a teal tint on the cards and a light playing card; the panel without a tint. */
export const GLASS_COLORS: Required<GlassColors> = {
  panel: "#0a3c32",
  panelOpacity: 0,
  edge: "#ffffff",
  edgeOpacity: 1,
  edgeWidth: 2,
  card: "#083a30",
  cardOpacity: 0.32,
  playing: "#ffffff",
  playingOpacity: 0.3,
  progress: "#8ff5dc",
  progressOpacity: 0.55,
  progressSolid: false,
  progressStyle: "none",
  bars: "#ffa51f",
  barsOpacity: 1,
  barsSolid: false,
};
type Colours = Required<GlassColors> & { gradients: NonNullable<Look["glassGradients"]> };
const coloursOf = (look: Look): Colours => ({
  ...GLASS_COLORS,
  ...look.glassColors,
  gradients: look.glassGradients ?? {},
});
/** The listening progress of the design: from clear, through the colour of Colour, to its light. */
export const progressGradient = (theme: { from: string; glow: string; bar: string }): Gradient => ({
  type: "linear",
  angle: 0,
  stops: [
    { at: 0, color: theme.from, opacity: 0 },
    { at: 0.7, color: theme.glow, opacity: 0.5 },
    { at: 1, color: theme.bar, opacity: 0.7 },
  ],
});
/** The moving bars of the design: light amber at the top into orange at the bottom. */
export const BARS_GRADIENT: Gradient = {
  type: "linear",
  angle: 90,
  stops: [
    { at: 0, color: "#ffd36b", opacity: 1 },
    { at: 1, color: "#ff8a1a", opacity: 1 },
  ],
};
/** The progress line of the design: the colour of Colour into its light. */
export const lineGradient = (theme: { glow: string; bar: string }): Gradient => ({
  type: "linear",
  angle: 0,
  stops: [
    { at: 0, color: theme.glow, opacity: 0.7 },
    { at: 1, color: theme.bar, opacity: 1 },
  ],
});

/**
 * How far the song playing has played, on its card:
 * - line: a thin track along the bottom of the card, filled with the gradient, a small light at its head;
 * - fill: the part played filled with the gradient, with a bright edge;
 * - soft: the part played washed with the colour, fading in and out, without an edge;
 * - glow: a soft round light that travels along the card.
 * Opacity 55 % is the design's strength; the line is fully seen at it.
 */
const progressLight = (
  ctx: Ctx,
  b: ReturnType<typeof bar>,
  played: number,
  c: Colours,
  theme: { from: string; glow: string; bar: string },
  k: number,
) => {
  const fillW = b.w * played;
  const colour = c.progressSolid ? c.progress : theme.glow;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(b.x, b.y, b.w, b.h, b.r);
  ctx.clip();
  if (c.progressStyle === "none") {
    ctx.restore();
    return;
  }
  if (c.progressStyle === "line") {
    const h = Math.max(2, b.h * 0.06);
    const track = { x: b.x + b.r, y: b.y + b.h - h - Math.max(3, b.h * 0.1), w: b.w - b.r * 2, h };
    const head = track.x + track.w * played;
    const strength = Math.min(1, c.progressOpacity / 0.55);
    ctx.beginPath();
    ctx.roundRect(track.x, track.y, track.w, h, h / 2);
    ctx.fillStyle = rgba("#ffffff", 0.14 * strength);
    ctx.fill();
    ctx.clip();
    const done = { ...track, w: Math.max(1, head - track.x) };
    if (c.progressSolid) tint(ctx, done, c.progress, strength);
    else tint(ctx, done, c.progress, strength, c.gradients.progress ?? lineGradient(theme));
    ctx.restore();
    // A small light at the head, outside the track's clip so it can glow.
    if (played > 0.005) {
      ctx.save();
      ctx.fillStyle = rgba(theme.bar, strength);
      ctx.shadowColor = rgba(colour, 0.9 * strength);
      ctx.shadowBlur = 8 * k;
      ctx.beginPath();
      ctx.arc(head, track.y + h / 2, h * 1.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    return;
  }
  if (c.progressStyle === "fill") {
    const part = { x: b.x, y: b.y, w: Math.max(1, fillW), h: b.h };
    if (c.progressSolid) tint(ctx, part, c.progress, c.progressOpacity);
    else tint(ctx, part, c.progress, c.progressOpacity, c.gradients.progress ?? progressGradient(theme));
    if (fillW > 2) {
      ctx.fillStyle = rgba(theme.bar, 0.85);
      ctx.shadowColor = rgba(theme.glow, 0.9);
      ctx.shadowBlur = 10 * k;
      ctx.fillRect(b.x + fillW - 1.5, b.y + b.h * 0.18, 1.5, b.h * 0.64);
    }
  } else if (c.progressStyle === "soft") {
    const end = b.x + Math.max(1, fillW);
    const wash = ctx.createLinearGradient(b.x, 0, end + b.h, 0);
    const edge = clamp(fillW / Math.max(1, fillW + b.h));
    wash.addColorStop(0, rgba(colour, 0));
    wash.addColorStop(edge * 0.6, rgba(colour, c.progressOpacity * 0.45));
    wash.addColorStop(edge, rgba(colour, c.progressOpacity * 0.6));
    wash.addColorStop(1, rgba(colour, 0));
    ctx.fillStyle = wash;
    ctx.fillRect(b.x, b.y, b.w, b.h);
  } else {
    const x = b.x + fillW;
    const light = ctx.createRadialGradient(x, b.mid, 0, x, b.mid, b.h * 1.8);
    light.addColorStop(0, rgba(colour, Math.min(1, c.progressOpacity * 1.1)));
    light.addColorStop(0.45, rgba(colour, c.progressOpacity * 0.35));
    light.addColorStop(1, rgba(colour, 0));
    ctx.fillStyle = light;
    ctx.fillRect(b.x, b.y, b.w, b.h);
  }
  ctx.restore();
};

/** Fills a box with a colour or a gradient, at an opacity; the caller has clipped it to its shape. */
const tint = (
  ctx: Ctx,
  r: { x: number; y: number; w: number; h: number },
  colour: string,
  opacity: number,
  gradient?: Gradient,
) => {
  if (opacity <= 0) return;
  ctx.save();
  ctx.globalAlpha *= Math.min(1, opacity);
  if (gradient) paintGradient(ctx, r, gradient);
  else {
    ctx.fillStyle = colour;
    ctx.fillRect(r.x, r.y, r.w, r.h);
  }
  ctx.restore();
};
/** Inside a row: the number, the name after it, and the length at the right. */
const ROW = { pad: 20, numberW: 34, gap: 12 };
const LATIN = `"Inter UI", "Segoe UI", sans-serif`;

type Pic = CanvasImageSource & { width: number; height: number };

const KHMER_DIGITS = "០១២៣៤៥៦៧៨៩";
const isKhmer = (text: string) => /[\u1780-\u17ff]/.test(text);
/** "01" or "០១". */
const number = (i: number, khmer: boolean) =>
  String(i + 1)
    .padStart(2, "0")
    .replace(/\d/g, (d) => (khmer ? KHMER_DIGITS[Number(d)] : d));

/**
 * Effects of Glass List's layers, as in a design tool. The design's: a soft shadow under the title,
 * the song names and the glass panel, and the panel's background blur (how frosted the glass is).
 */
const fx = (type: Effect["type"], x: number, y: number, blur: number, color: string, opacity: number): Effect => ({
  type,
  visible: true,
  x,
  y,
  blur,
  color,
  opacity,
});
export const GLASS_EFFECTS: Record<EffectLayer, Effect[]> = {
  title: [fx("drop", 0, 6, 18, "#001e18", 0.55)],
  list: [fx("drop", 0, 2, 6, "#001e18", 0.4)],
  panel: [fx("drop", 0, 14, 40, "#001410", 0.35), fx("blur", 0, 0, 22, "#000000", 1)],
  photo: [],
};
/** The effects of one layer: the look's own, or the design's. Hidden effects are left out. */
export const glassEffects = (look: Look, layer: EffectLayer): Effect[] =>
  (look.effects?.[layer] ?? GLASS_EFFECTS[layer]).filter((e) => e.visible);
const blurOf = (effects: Effect[]) => effects.filter((e) => e.type === "blur").reduce((sum, e) => sum + e.blur, 0);

/** A shape's drop shadows, under it: `shape` adds its path. Sizes are in the design and scaled with it. */
const dropShadows = (ctx: Ctx, effects: Effect[], k: number, shape: () => void, fill: string) => {
  for (const e of effects.filter((e) => e.type === "drop")) {
    ctx.save();
    ctx.shadowColor = rgba(e.color, e.opacity);
    ctx.shadowBlur = e.blur * k;
    ctx.shadowOffsetX = e.x * k;
    ctx.shadowOffsetY = e.y * k;
    shape();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.restore();
  }
};
/** A shape's inner shadows: a ring around it casts its shadow inwards; the caller has clipped to it. */
const innerShadows = (
  ctx: Ctx,
  effects: Effect[],
  k: number,
  r: { x: number; y: number; w: number; h: number; r: number },
) => {
  for (const e of effects.filter((e) => e.type === "inner")) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(r.x - 200, r.y - 200, r.w + 400, r.h + 400);
    ctx.roundRect(r.x, r.y, r.w, r.h, r.r);
    ctx.shadowColor = rgba(e.color, e.opacity);
    ctx.shadowBlur = e.blur * k;
    ctx.shadowOffsetX = e.x * k;
    ctx.shadowOffsetY = e.y * k;
    ctx.fillStyle = "#000";
    ctx.fill("evenodd");
    ctx.restore();
  }
};

/**
 * The photo over the whole video, kept while the photo, its frame and the size stay the same.
 * The last two are kept: the preview and an export in the background take turns.
 */
let cachedPhotos: {
  key: unknown[];
  image: HTMLCanvasElement;
  soft: HTMLCanvasElement;
  frost: HTMLCanvasElement;
}[] = [];
const photoLayer = (photo: Pic, frame: PhotoFrame, dim: number, k: number, look: Look) => {
  // The photo's own blur, and how frosted the glass panel is (its background blur).
  const photoBlur = blurOf(glassEffects(look, "photo"));
  const panelBlur = blurOf(glassEffects(look, "panel"));
  const key = [photo, frame, dim, k, photoBlur, panelBlur];
  const kept = cachedPhotos.find((c) => key.every((v, i) => v === c.key[i]));
  if (kept) return kept;
  const image = canvas(Math.round(W * k), Math.round(H * k));
  const g = image.getContext("2d")!;
  g.imageSmoothingQuality = "high";
  g.scale(k, k);
  const zoom = Math.max(W / photo.width, H / photo.height) * frame.zoom;
  const pw = photo.width * zoom;
  const ph = photo.height * zoom;
  // A blurred photo is drawn a little larger, so its edges stay filled.
  if (photoBlur > 0) g.filter = `blur(${photoBlur * k}px)`;
  const grow = photoBlur * 2;
  g.drawImage(photo, (W - pw) * frame.x - grow, (H - ph) * frame.y - grow, pw + grow * 2, ph + grow * 2);
  g.filter = "none";
  g.fillStyle = `rgba(0,0,0,${clamp(dim * 0.7)})`;
  g.fillRect(0, 0, W, H);
  // The same photo, blurred, for what is seen through the glass.
  const soft = canvas(image.width, image.height);
  const s = soft.getContext("2d")!;
  if (panelBlur > 0) s.filter = `blur(${panelBlur * k}px)`;
  s.drawImage(image, 0, 0);
  // Blurred more, for the song cards on the glass.
  const frost = canvas(image.width, image.height);
  const fr = frost.getContext("2d")!;
  fr.filter = `blur(${40 * k}px)`;
  fr.drawImage(image, 0, 0);
  const made = { key, image, soft, frost };
  cachedPhotos = [...cachedPhotos.slice(-1), made];
  return made;
};

/**
 * The glass panel's stroke, inside its edge: two linear gradients, one from the top left corner and
 * one from the bottom right, each from the colour to clear before it reaches the other corners.
 * A gradient of your own runs over the whole stroke instead.
 */
const stroke = (ctx: Ctx, panel: Layout["panel"], c: Colours) => {
  const { x, y, w, h, r } = panel;
  const line = Math.min(c.edgeWidth, w / 4, h / 4);
  if (c.edgeOpacity <= 0 || line <= 0) return;
  ctx.save();
  // The stroke's shape: what is between the panel's edge and the same shape inside it.
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.roundRect(x + line, y + line, w - line * 2, h - line * 2, Math.max(0, r - line));
  ctx.clip("evenodd");
  if (c.gradients.edge) tint(ctx, panel, c.edge, c.edgeOpacity, c.gradients.edge);
  else {
    // The far end is the colour at 60 %, clear: white fades through #999999.
    const far = `#${[1, 3, 5].map((i) => hex2(parseInt(c.edge.slice(i, i + 2), 16) * 0.6)).join("")}`;
    for (const from of [0, 1]) {
      const way = from ? -1 : 1;
      const x0 = x + w * from - way * w * 0.02;
      const y0 = y + h * from - way * h * 0.035;
      const light = ctx.createLinearGradient(x0, y0, x0 + way * w * 0.256, y0 + way * h * 0.335);
      light.addColorStop(0, rgba(c.edge, c.edgeOpacity));
      light.addColorStop(1, rgba(far, 0));
      ctx.fillStyle = light;
      ctx.fillRect(x, y, w, h);
    }
  }
  ctx.restore();
};
const hex2 = (n: number) => Math.round(n).toString(16).padStart(2, "0");

/** The glass panel: the photo blurred through it, and a light sheen. Its stroke is over the glows: drawGlassStatic. */
const glass = (ctx: Ctx, soft: HTMLCanvasElement | null, panel: Layout["panel"], c: Colours, effects: Effect[]) => {
  const { x, y, w, h, r } = panel;
  const k = ctx.getTransform().a;
  const shape = () => {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
  };
  dropShadows(ctx, effects, k, shape, rgba(c.panel, 0.25));
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.clip();
  if (soft) ctx.drawImage(soft, 0, 0, W, H);
  // Your tint over the glass, if you set one.
  tint(ctx, panel, c.panel, c.panelOpacity, c.gradients.panel);
  const sheen = ctx.createLinearGradient(x, y, x + w, y + h);
  sheen.addColorStop(0, "rgba(255,255,255,0.16)");
  sheen.addColorStop(0.5, "rgba(255,255,255,0.07)");
  sheen.addColorStop(1, "rgba(255,255,255,0.11)");
  ctx.fillStyle = sheen;
  ctx.fillRect(x, y, w, h);
  innerShadows(ctx, effects, k, panel);
  ctx.restore();
};

/**
 * The background, under everything else: the photo (with its clip on the timeline, if it has one)
 * and the glass panel over it (with its own).
 */
export const drawGlassBackground = (ctx: Ctx, scene: Scene, index: number, clip: Clip = NO_CLIP) => {
  const song = scene.songs[index];
  const frame = song?.frame ?? scene.settings.photo;
  const dim = song?.dim ?? scene.settings.look.dim;
  const hidden = scene.settings.look.hidden ?? [];
  const photo = photoFor(scene, index);
  ctx.save();
  ctx.scale(S, S);
  const k = ctx.getTransform().a;
  ctx.fillStyle = "#04221d";
  ctx.fillRect(0, 0, W, H);
  const layer = photo ? photoLayer(photo, frame, dim, k, scene.settings.look) : null;
  if (layer && !hidden.includes("photo"))
    clip(ctx, "photo", { x: 0, y: 0, w: W, h: H }, () => ctx.drawImage(layer.image, 0, 0, W, H));
  const { panel } = glassLayout(scene.settings.look, typeOf(scene.settings.look).list, scene.songs.length);
  if (!hidden.includes("panel"))
    clip(ctx, "panel", panel, () =>
      glass(
        ctx,
        layer?.soft ?? null,
        panel,
        coloursOf(scene.settings.look),
        glassEffects(scene.settings.look, "panel"),
      ),
    );
  ctx.restore();
};

/**
 * Auto layout, as in a design tool: the panel hugs its cards. Each card is as tall as the list's
 * text size and line height make it, with the padding around them and the gap between them that
 * you set. Up to six cards show; if six would reach past the bottom of the video, the cards get
 * shorter (and their names smaller) so six still fit. Also how far the list has scrolled to keep
 * the song playing in view.
 */
export const glassLayout = (look: Look, style: TextStyle, count: number, index = 0, change = 1) => {
  const pad = Math.max(0, look.stack?.pad ?? GLASS_STACK.pad);
  const gap = Math.max(0, look.stack?.gap ?? GLASS_STACK.gap);
  const line = Math.max(1.3, style.lineHeight / 100);
  const visible = Math.max(1, Math.min(count, SHOWN));
  // Moving the song list moves its glass panel with it.
  const type = typeOf(look);
  const x = PANEL.x + (type.listX ?? 0);
  const y = PANEL.y + (type.listY ?? 0);
  // Measured from the panel's place in the design, so moving it never changes its size.
  const room = PANEL_BOTTOM - PANEL.y - pad * 2 - gap * (visible - 1);
  const cardH = Math.max(12, Math.min(style.size * line * 0.84, room / visible));
  const size = Math.min(style.size, cardH / (line * 0.84));
  const step = cardH + gap;
  const h = pad * 2 + cardH * visible + gap * (visible - 1);
  const panel = { x, y, w: PANEL.w, h, r: PANEL.r };
  const at = (i: number) => clamp(i - 2, 0, count - visible);
  const offset = (at(Math.max(0, index - 1)) * (1 - change) + at(index) * change) * step;
  const list = { x: x + pad, top: y + pad, w: PANEL.w - pad * 2, h: h - pad * 2 };
  return { panel, list, cardH, step, gap, size, visible, offset };
};
type Layout = ReturnType<typeof glassLayout>;

/** Song `i`'s card: its place, size and rounding. */
const bar = (L: Layout, i: number) => {
  const y = L.list.top + i * L.step - L.offset;
  return { x: L.list.x, y, w: L.list.w, h: L.cardH, r: Math.min(14, L.cardH * 0.26), mid: y + L.cardH / 2 };
};
/**
 * A song's card, as frosted glass: a soft drop shadow under it, the photo blurred through it,
 * an inner shadow (light along the top, dark along the bottom) and a thin bright edge. The card of
 * the song playing is lighter. Shadows are given in the 1280 × 720 design and scaled with it.
 */
const card = (
  ctx: Ctx,
  b: ReturnType<typeof bar>,
  on: number,
  frost: HTMLCanvasElement | null,
  k: number,
  c: Colours,
) => {
  const path = () => {
    ctx.beginPath();
    ctx.roundRect(b.x, b.y, b.w, b.h, b.r);
  };
  ctx.save();
  // Drop shadow.
  ctx.shadowColor = `rgba(0,14,11,${0.3 + 0.15 * on})`;
  ctx.shadowBlur = (12 + 8 * on) * k;
  ctx.shadowOffsetY = (4 + 3 * on) * k;
  path();
  ctx.fillStyle = "rgba(0,0,0,0.3)";
  ctx.fill();
  ctx.shadowColor = "transparent";
  // The glass: the photo blurred, then a dark tint, or light for the song playing.
  path();
  ctx.clip();
  if (frost) ctx.drawImage(frost, 0, 0, W, H);
  // The cards' tint (teal in the design), and a little darker for the songs not playing.
  tint(ctx, b, c.card, c.cardOpacity, c.gradients.card);
  ctx.fillStyle = `rgba(0,0,0,${0.22 * (1 - on)})`;
  ctx.fillRect(b.x, b.y, b.w, b.h);
  // A faint light from the top; the song playing has its own colour there, brighter.
  const sheen = ctx.createLinearGradient(b.x, b.y, b.x, b.y + b.h);
  sheen.addColorStop(0, `rgba(255,255,255,${0.08 * (1 - on)})`);
  sheen.addColorStop(1, `rgba(255,255,255,${0.02 * (1 - on)})`);
  ctx.fillStyle = sheen;
  ctx.fillRect(b.x, b.y, b.w, b.h);
  if (on > 0 && c.gradients.playing) tint(ctx, b, c.playing, c.playingOpacity * on, c.gradients.playing);
  else if (on > 0) {
    const lit = ctx.createLinearGradient(b.x, b.y, b.x, b.y + b.h);
    lit.addColorStop(0, rgba(c.playing, Math.min(1, c.playingOpacity * 1.13 * on)));
    lit.addColorStop(1, rgba(c.playing, c.playingOpacity * 0.67 * on));
    ctx.fillStyle = lit;
    ctx.fillRect(b.x, b.y, b.w, b.h);
  }
  // Inner shadow: a ring around the card casts its shadow inwards.
  const ring = (color: string, blur: number, y: number) => {
    ctx.beginPath();
    ctx.rect(b.x - 60, b.y - 60, b.w + 120, b.h + 120);
    ctx.roundRect(b.x, b.y, b.w, b.h, b.r);
    ctx.shadowColor = color;
    ctx.shadowBlur = blur * k;
    ctx.shadowOffsetY = y * k;
    ctx.fillStyle = "#000";
    ctx.fill("evenodd");
  };
  ring(`rgba(0,0,0,${0.38 - 0.1 * on})`, 10, -3);
  ring(`rgba(255,255,255,${0.22 + 0.2 * on})`, 3, 1.5);
  ctx.restore();
  // Edge: brighter at the top left.
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(b.x + 0.5, b.y + 0.5, b.w - 1, b.h - 1, b.r);
  const edge = ctx.createLinearGradient(b.x, b.y, b.x + b.w * 0.4, b.y + b.h);
  edge.addColorStop(0, `rgba(255,255,255,${0.28 + 0.3 * on})`);
  edge.addColorStop(1, `rgba(255,255,255,${0.06 + 0.16 * on})`);
  ctx.strokeStyle = edge;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();
};
/** The length of a song, "03:25". */
const length = (frames: number) => clock(frames / FPS);
const TIME = (px: number) => `600 ${px}px ${LATIN}`;

/** A text style's font and letter spacing at `px`; the Khmer font when it names no installed font. */
const useStyle = (ctx: Ctx, style: TextStyle, px: number, appFont: string, weight: number) => {
  ctx.font = fontOf(ctx, style, px, appFont, weight).css;
  ctx.letterSpacing = `${(px * style.letterSpacing) / 100}px`;
};
/** How wide the numbers' column is: as the widest number in the names' size, so no number touches a name. */
const numberWidth = (ctx: Ctx, style: TextStyle, px: number, appFont: string, songs: Scene["songs"]) => {
  const khmer = songs.some((s) => isKhmer(s.title));
  ctx.save();
  useStyle(ctx, style, px, appFont, 700);
  const widest = Math.max(ROW.numberW, ...songs.map((_, i) => ctx.measureText(number(i, khmer)).width));
  ctx.restore();
  return widest;
};
/** A text's own colour and opacity; white without them. */
const paint = (style: TextStyle) => rgba(style.color ?? "#ffffff", style.opacity ?? 1);
/** Fills a text and, when the style has one, its outline: outside, under the letters. */
const write = (ctx: Ctx, style: TextStyle, text: string, x: number, y: number) => {
  if (style.stroke > 0 && (style.strokeWidth ?? 1) > 0) {
    ctx.save();
    ctx.strokeStyle = rgba(style.strokeColor ?? "#000000", style.stroke);
    ctx.lineWidth = (style.strokeWidth ?? 1) * (style.strokeAlign === "outside" ? 2 : 1);
    ctx.lineJoin = "round";
    ctx.strokeText(text, x, y);
    ctx.restore();
    ctx.save();
    ctx.shadowColor = "transparent";
    ctx.fillText(text, x, y);
    ctx.restore();
    return;
  }
  ctx.fillText(text, x, y);
};

/**
 * The title's size. "Fit the glass" (the default): exactly as wide as the glass panel, larger or
 * smaller. Otherwise the size you set, smaller only if the title is wider than the video. Where the
 * title is does not count, so moving it never changes its size. The outline, outside the letters,
 * counts in the width.
 */
const titleSize = (ctx: Ctx, style: TextStyle, text: string, font: string) => {
  useStyle(ctx, style, style.size, font, 800);
  const line = style.stroke > 0 ? (style.strokeWidth ?? 1) * (style.strokeAlign === "outside" ? 2 : 1) : 0;
  const room = (style.fit === false ? W - 40 : PANEL.w) - line;
  const scale = room / Math.max(1, ctx.measureText(text).width);
  const size = style.fit === false ? style.size * Math.min(1, scale) : style.size * scale;
  return { size, line };
};

/**
 * A text with its effects: each drop shadow is the text drawn with that shadow, then the text on
 * top; inner shadows fall inside the letters; a blur blurs it all. Sizes are in the design.
 */
const textFx = (ctx: Ctx, effects: Effect[], style: TextStyle, text: string, x: number, y: number) => {
  const k = ctx.getTransform().a;
  ctx.save();
  const blur = blurOf(effects);
  if (blur > 0) ctx.filter = `blur(${blur * k}px)`;
  for (const e of effects.filter((e) => e.type === "drop")) {
    ctx.save();
    ctx.shadowColor = rgba(e.color, e.opacity);
    ctx.shadowBlur = e.blur * k;
    ctx.shadowOffsetX = e.x * k;
    ctx.shadowOffsetY = e.y * k;
    write(ctx, style, text, x, y);
    ctx.restore();
  }
  ctx.shadowColor = "transparent";
  write(ctx, style, text, x, y);
  for (const e of effects.filter((e) => e.type === "inner")) innerText(ctx, e, text, x, y, k);
  ctx.restore();
};

/**
 * An inner shadow inside the letters: the letters, cut out of a sheet of the shadow colour moved by
 * its offset, blurred, and kept only inside the letters.
 */
const innerText = (ctx: Ctx, e: Effect, text: string, x: number, y: number, k: number) => {
  const m = ctx.getTransform();
  const size = ctx.measureText(text);
  const pad = e.blur * 2 + Math.abs(e.x) + Math.abs(e.y) + 4;
  const left = x - size.actualBoundingBoxLeft - pad;
  const top = y - size.actualBoundingBoxAscent - pad;
  const w = size.actualBoundingBoxLeft + size.actualBoundingBoxRight + pad * 2;
  const h = size.actualBoundingBoxAscent + size.actualBoundingBoxDescent + pad * 2;
  const pw = Math.max(1, Math.ceil(w * k));
  const ph = Math.max(1, Math.ceil(h * k));
  const setUp = (g: Ctx) => {
    g.setTransform(k, 0, 0, k, -left * k, -top * k);
    g.font = ctx.font;
    g.letterSpacing = ctx.letterSpacing;
    g.textAlign = ctx.textAlign;
    g.textBaseline = ctx.textBaseline;
  };
  const letters = canvas(pw, ph);
  const l = letters.getContext("2d")!;
  setUp(l);
  l.fillStyle = "#000";
  l.fillText(text, x, y);
  const sheet = canvas(pw, ph);
  const sh = sheet.getContext("2d")!;
  setUp(sh);
  sh.fillStyle = e.color;
  sh.fillRect(left, top, w, h);
  sh.globalCompositeOperation = "destination-out";
  sh.fillText(text, x + e.x, y + e.y);
  l.setTransform(1, 0, 0, 1, 0, 0);
  l.globalCompositeOperation = "source-in";
  l.globalAlpha = e.opacity;
  if (e.blur > 0) l.filter = `blur(${e.blur * k}px)`;
  l.drawImage(sheet, 0, 0);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.filter = "none";
  ctx.drawImage(letters, left * m.a + m.e, top * m.d + m.f);
  ctx.restore();
};

export type GlassStatic = { scene: Scene; index: number; change: number; clip?: Clip };

/** The title, the line at the bottom and the song list; drawn again only when the song changes. */
export const drawGlassStatic = (ctx: Ctx, { scene, index, change, clip = NO_CLIP }: GlassStatic) => {
  const { settings, songs } = scene;
  const { words, look } = settings;
  const font = family(look.khmerFont);
  const type = typeOf(look);
  const hidden = new Set(look.hidden ?? []);
  ctx.save();
  ctx.scale(S, S);
  ctx.textBaseline = "middle";
  const L = glassLayout(look, type.list, songs.length, index, change);

  // The glass panel's stroke, over the glows behind the words so they do not colour it.
  if (!hidden.has("panel")) clip(ctx, "panel", L.panel, () => stroke(ctx, L.panel, coloursOf(look)));

  if (words.title && !hidden.has("title"))
    clip(
      ctx,
      "title",
      { x: TITLE.x - TITLE.w / 2 + (type.titleX ?? 0), y: TITLE.y - 60 + (type.titleY ?? 0), w: TITLE.w, h: 120 },
      () => {
        const style = type.title;
        const text = cased(words.title, style.case);
        const x = TITLE.x + (type.titleX ?? 0);
        const y = TITLE.y + (type.titleY ?? 0);
        const { size } = titleSize(ctx, style, text, font);
        useStyle(ctx, style, size, font, 800);
        ctx.textAlign = "center";
        ctx.fillStyle = paint(style);
        textFx(ctx, glassEffects(look, "title"), style, text, x, y);
      },
    );

  if (words.subtitle && !hidden.has("credit"))
    clip(ctx, "credit", { x: 40 + type.creditX, y: 680 + type.creditY, w: 560, h: 30 }, () => {
      const style = type.credit;
      useStyle(ctx, style, style.size, LATIN, 800);
      ctx.textAlign = "left";
      ctx.fillStyle = paint(style);
      ctx.shadowColor = "transparent";
      const text = ellipsis(ctx, cased(words.subtitle, style.case), 520);
      write(ctx, style, text, 60 + type.creditX, 694 + type.creditY);
    });

  clip(ctx, "list", L.panel, () => {
    if (!songs.length || hidden.has("list")) return;
    const style = type.list;
    const { size, list } = L;
    const khmer = songs.some((s) => isKhmer(s.title));
    const label = words.nowPlaying;
    const colours = coloursOf(look);
    const nameFx = glassEffects(look, "list");
    // The photo, blurred, seen through each card: the same picture the background is made from.
    const k = ctx.getTransform().a;
    const photo = hidden.has("photo") ? null : photoFor(scene, index);
    const frost = photo
      ? photoLayer(photo, songs[index]?.frame ?? settings.photo, songs[index]?.dim ?? look.dim, k, look).frost
      : null;
    // Room for the cards' shadows: the padding, and more when the list does not scroll.
    const spare = Math.min(songs.length <= L.visible ? 18 : 4, L.list.top - L.panel.y);
    const timePx = Math.max(11, size * 0.56);
    const numberW = numberWidth(ctx, style, size, font, songs);
    ctx.save();
    ctx.beginPath();
    ctx.rect(L.panel.x + 2, list.top - spare, L.panel.w - 4, list.h + spare * 2);
    ctx.clip();
    songs.forEach((song, i) => {
      const b = bar(L, i);
      const { mid } = b;
      if (b.y + b.h < list.top - L.step || b.y > list.top + list.h + L.step) return;
      const on = i === index ? change : i === index - 1 ? 1 - change : 0;
      card(ctx, b, on, frost, k, colours);
      // Length, at the right.
      ctx.font = TIME(timePx);
      ctx.letterSpacing = "0px";
      ctx.textAlign = "right";
      ctx.fillStyle = `rgba(255,255,255,${0.75 + 0.25 * on})`;
      const right = b.x + b.w - ROW.pad;
      const time = length(song.frames);
      ctx.fillText(time, right, mid + 1);
      let room = right - ctx.measureText(time).width - ROW.gap;
      // The label on the song playing, as a small pill before its length.
      if (on > 0 && label) {
        const px = Math.max(10, size * (isKhmer(label) ? 0.54 : 0.46));
        ctx.font = `700 ${px}px ${isKhmer(label) ? font : LATIN}`;
        const pw = ctx.measureText(label).width + px * 1.4;
        const ph = px * 1.7;
        ctx.save();
        ctx.globalAlpha = on;
        ctx.beginPath();
        ctx.roundRect(room - pw, mid - ph / 2, pw, ph, ph / 2);
        ctx.fillStyle = "rgba(255,255,255,0.22)";
        ctx.fill();
        ctx.strokeStyle = "rgba(255,255,255,0.35)";
        ctx.stroke();
        ctx.fillStyle = "#ffffff";
        ctx.textAlign = "center";
        ctx.fillText(label, room - pw / 2, mid + 1);
        ctx.restore();
        room -= pw + ROW.gap;
      }
      // The number, as large as the name but faint; the song playing has moving bars there instead.
      ctx.textAlign = "left";
      const nx = b.x + ROW.pad;
      useStyle(ctx, style, size, font, 700);
      ctx.fillStyle = "rgba(255,255,255,0.55)";
      ctx.globalAlpha = 1 - on;
      ctx.fillText(number(i, khmer), nx, mid);
      ctx.globalAlpha = 1;
      // The name.
      ctx.fillStyle = paint(style);
      ctx.shadowColor = "transparent";
      const x = nx + numberW + ROW.gap;
      textFx(ctx, nameFx, style, ellipsis(ctx, cased(song.title, style.case), room - x), x, mid);
    });
    ctx.restore();
  });
  ctx.restore();
};

/** The song playing, every frame: moving bars where its number was and a thin line under its name. */
export const drawGlassLive = (
  ctx: Ctx,
  { scene, index, change, t, progress }: { scene: Scene; index: number; change: number; t: number; progress: number },
) => {
  const { songs, settings } = scene;
  const song = songs[index];
  if (!song || change <= 0 || settings.look.hidden?.includes("list")) return;
  const type = typeOf(settings.look);
  const style = type.list;
  const L = glassLayout(settings.look, style, songs.length, index, change);
  const { size } = L;
  const b = bar(L, index);
  const { mid } = b;
  if (mid < L.list.top || mid > L.list.top + L.list.h) return;
  ctx.save();
  ctx.scale(S, S);
  ctx.globalAlpha = change;
  // Listening progress, in the style picked (Design tab, Glass colours), in the colour of Colour
  // unless you set your own.
  const theme = themeOf(settings.look);
  const c = coloursOf(settings.look);
  progressLight(ctx, b, clamp(progress), c, theme, ctx.getTransform().a);
  // Moving bars where the number was, standing on one line, in their gradient (or colour).
  const w = Math.max(2.5, size * 0.12);
  const gap = w * 0.6;
  const numberW = numberWidth(ctx, style, size, family(settings.look.khmerFont), songs);
  const bx = b.x + ROW.pad + (numberW - (4 * w + 3 * gap)) / 2;
  const floor = mid + size * 0.34;
  const most = size * 0.7;
  ctx.beginPath();
  for (let i = 0; i < 4; i++) {
    const tall = most * (0.3 + 0.7 * Math.abs(Math.sin(t * (3.2 + i * 0.8) + i * 1.7)));
    ctx.roundRect(bx + i * (w + gap), floor - tall, w, tall, [w * 0.3, w * 0.3, 0, 0]);
  }
  ctx.clip();
  const all = { x: bx, y: floor - most, w: 4 * w + 3 * gap, h: most };
  tint(ctx, all, c.bars, c.barsOpacity, c.barsSolid ? undefined : (c.gradients.bars ?? BARS_GRADIENT));
  ctx.restore();
};

let measurer: Ctx | null = null;
/**
 * Where the title, the line at the bottom and the song list (with its glass panel) are, in the
 * 1280 × 720 design: for picking them in the preview and dragging them to a new place.
 */
export const glassRects = (settings: Settings, count: number) => {
  const { look, words } = settings;
  const type = typeOf(look);
  const g = (measurer ??= canvas(8, 8).getContext("2d")!);
  const font = family(look.khmerFont);
  const ts = type.title;
  const text = cased(words.title, ts.case);
  const x = TITLE.x + (type.titleX ?? 0);
  const y = TITLE.y + (type.titleY ?? 0);
  const { size, line } = titleSize(g, ts, text, font);
  useStyle(g, ts, size, font, 800);
  const tw = g.measureText(text).width + line * 2;
  const cs = type.credit;
  useStyle(g, cs, cs.size, LATIN, 800);
  const cw = Math.min(520, g.measureText(cased(words.subtitle, cs.case)).width);
  const cx = 60 + type.creditX;
  const cy = 694 + type.creditY;
  return {
    title: words.title ? { x: x - tw / 2 - 8, y: y - size * 0.8, w: tw + 16, h: size * 1.6 } : null,
    credit: words.subtitle ? { x: cx - 8, y: cy - cs.size, w: cw + 16, h: cs.size * 2 } : null,
    list: count ? glassLayout(look, type.list, count).panel : null,
  };
};
