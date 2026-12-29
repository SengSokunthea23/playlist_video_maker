import type { Scene } from "../renderer";
import type { Look, PhonkPart, PhotoFrame, Settings, TextStyle, Typography } from "../../types";
import { BANDS } from "../audio";
import { PHONK_TYPE, themeOf } from "../themes";
import { type Clip, NO_CLIP } from "../clips";
import { type Ctx, canvas, cased, clamp, ellipsis, family, isKhmer } from "../../utils/draw";
import { beatOf, cardMove, drawBackEffects, burstAt, hitAt, swayAt, tensionAt } from "./PhonkBeat";
import { coverTurn, drawCoverEffects } from "./PhonkCoverEffects";
import { fontOf, rgba, typeOf } from "./PlayCard";
import { photoFor } from "./PlayerCard";

/**
 * "Phonk" template, for hard, slowed songs: a dark red haze made from the photo, the song's photo
 * on a square card in the middle in one colour, neon corners and bars on both sides that jump with
 * the music, and blurred squares of light drifting up. The song's name and your name sit at the
 * bottom of the card; a small line in the corner. Everything takes the colour of Colour.
 * Drawn in a 1280 × 720 design (720 × 1280 for 9:16), × 1.5 for 1080p.
 */

const S = 1.5;
type Pic = CanvasImageSource & { width: number; height: number };

/** Where things are, in the design's pixels. */
const geometry = (portrait: boolean) => {
  const W = portrait ? 720 : 1280;
  const H = portrait ? 1280 : 720;
  const size = portrait ? 500 : 430;
  const cx = W / 2;
  const cy = portrait ? 560 : 330;
  return { W, H, size, x: cx - size / 2, y: cy - size / 2, cx, cy, reach: portrait ? 80 : 150, radius: 26 };
};
/** The card's width and height as parts of the video's, for dragging its photo in the preview. */
export const phonkCard = (portrait: boolean) => {
  const { W, H, size } = geometry(portrait);
  return { w: size / W, h: size / H };
};
const isTall = (scene: Scene) => scene.settings.layout === "portrait";

/** The colour of the template: Colour's main colour. */
const colourOf = (scene: Scene) => themeOf(scene.settings.look).from;

/** A picture drawn to cover a box, as CSS object-fit: cover does. */
const cover = (ctx: Ctx, pic: Pic, x: number, y: number, w: number, h: number) => {
  const k = Math.max(w / pic.width, h / pic.height);
  ctx.drawImage(pic, x + (w - pic.width * k) / 2, y + (h - pic.height * k) / 2, pic.width * k, pic.height * k);
};

/**
 * The background: the photo, blurred and dark red, with a red haze at the top. "clear" is a sharper
 * one, for the effects on a hit; in "hot" the brightest parts of the photo are white, too. The last few are kept.
 */
const cachedBacks: { key: unknown[]; image: HTMLCanvasElement }[] = [];
const backOf = (
  photo: Pic | null,
  colour: string,
  dim: number,
  portrait: boolean,
  k: number,
  kind: "soft" | "clear" | "hot",
) => {
  const key = [photo, colour, dim, portrait, k, kind];
  const clear = kind !== "soft";
  const kept = cachedBacks.find((c) => key.every((v, i) => v === c.key[i]));
  if (kept) return kept.image;
  const { W, H, cx } = geometry(portrait);
  const image = canvas(W * k, H * k);
  const g = image.getContext("2d")!;
  g.scale(k, k);
  g.fillStyle = "#060203";
  g.fillRect(0, 0, W, H);
  if (photo) {
    // Small first, then large: a soft blur that costs little.
    const small = canvas(W / (clear ? 2 : 8), H / (clear ? 2 : 8));
    const s = small.getContext("2d")!;
    s.filter = "grayscale(1) brightness(0.62) contrast(1.15)";
    cover(s, photo, 0, 0, small.width, small.height);
    g.save();
    g.imageSmoothingQuality = "high";
    g.filter = `blur(${clear ? 2 * k : 18}px)`;
    g.drawImage(small, -40, -40, W + 80, H + 80);
    g.restore();
    // In one colour: the grey photo times the colour, then a little of the colour on top.
    g.globalCompositeOperation = "multiply";
    g.fillStyle = colour;
    g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = "screen";
    g.fillStyle = rgba(colour, 0.08);
    g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = "source-over";
  }
  // A red haze from the top, darker towards the bottom and the sides.
  const haze = g.createRadialGradient(cx, -H * 0.1, 0, cx, -H * 0.1, Math.max(W, H) * 0.75);
  haze.addColorStop(0, rgba(colour, 0.55));
  haze.addColorStop(0.55, rgba(colour, 0.16));
  haze.addColorStop(1, rgba(colour, 0));
  g.fillStyle = haze;
  g.fillRect(0, 0, W, H);
  const floor = g.createLinearGradient(0, H * 0.45, 0, H);
  floor.addColorStop(0, "rgba(0,0,0,0)");
  floor.addColorStop(1, "rgba(0,0,0,0.6)");
  g.fillStyle = floor;
  g.fillRect(0, 0, W, H);
  const edges = g.createRadialGradient(cx, H / 2, Math.min(W, H) * 0.35, cx, H / 2, Math.max(W, H) * 0.8);
  edges.addColorStop(0, "rgba(0,0,0,0)");
  edges.addColorStop(1, "rgba(0,0,0,0.55)");
  g.fillStyle = edges;
  g.fillRect(0, 0, W, H);
  if (kind === "hot" && photo) {
    // Only the brightest parts of the photo, in clean white over everything else.
    const bright = canvas(W / 2, H / 2);
    const b = bright.getContext("2d")!;
    b.filter = "grayscale(1) brightness(0.72) contrast(5)";
    cover(b, photo, 0, 0, bright.width, bright.height);
    g.globalCompositeOperation = "screen";
    g.drawImage(bright, 0, 0, W, H);
    g.globalCompositeOperation = "source-over";
  }
  if (dim > 0) {
    g.fillStyle = `rgba(0,0,0,${clamp(dim * 0.7)})`;
    g.fillRect(0, 0, W, H);
  }
  cachedBacks.unshift({ key, image });
  cachedBacks.length = Math.min(cachedBacks.length, 6);
  return image;
};

/** The hit the song is on, `local` frames into it; none in a still picture. */
const hitNow = (scene: Scene, index: number, local: number) =>
  scene.still ? null : hitAt(scene.songs[index]?.levels, local);

/** Under everything: the background, with its effects on the hits of the music. */
export const drawPhonkBackground = (ctx: Ctx, scene: Scene, index: number, local: number, clip: Clip = NO_CLIP) => {
  const portrait = isTall(scene);
  const place = geometry(portrait);
  const { W, H } = place;
  ctx.save();
  ctx.scale(S, S);
  const k = ctx.getTransform().a;
  ctx.fillStyle = "#060203";
  ctx.fillRect(0, 0, W, H);
  const photo = photoFor(scene, index) as Pic | null;
  const dim = scene.songs[index]?.dim ?? scene.settings.look.dim;
  const moves = beatOf(scene.settings.look);
  clip(ctx, "photo", { x: 0, y: 0, w: W, h: H }, () =>
    drawBackEffects(
      ctx,
      backOf(photo, colourOf(scene), dim, portrait, k, "soft"),
      () => backOf(photo, colourOf(scene), dim, portrait, k, "clear"),
      () => backOf(photo, colourOf(scene), dim, portrait, k, "hot"),
      place,
      colourOf(scene),
      hitNow(scene, index, local),
      moves,
      scene.still ? null : swayAt(scene.songs[index]?.levels, local, moves.sway),
    ),
  );
  ctx.restore();
};

/**
 * A song's photo for the card, in one colour, cropped as its Zoom, X and Y say. The last few are
 * kept, so the fade from one song to the next only lays two pictures over each other.
 */
const cachedCards: { key: unknown[]; image: HTMLCanvasElement }[] = [];
const cardPhoto = (
  photo: Pic,
  frame: PhotoFrame,
  dim: number,
  colour: string,
  size: number,
  k: number,
  negative = false,
) => {
  const key = [photo, frame.x, frame.y, frame.zoom, dim, colour, size, k, negative];
  const kept = cachedCards.find((c) => key.every((v, i) => v === c.key[i]));
  if (kept) return kept.image;
  const image = canvas(size * k, size * k);
  const g = image.getContext("2d")!;
  g.imageSmoothingQuality = "high";
  g.scale(k, k);
  const zoom = Math.max(size / photo.width, size / photo.height) * frame.zoom;
  const w = photo.width * zoom;
  const h = photo.height * zoom;
  g.filter = `grayscale(1) contrast(1.15) brightness(1.35)${negative ? " invert(1)" : ""}`;
  g.drawImage(photo, (size - w) * frame.x, (size - h) * frame.y, w, h);
  g.filter = "none";
  g.globalCompositeOperation = "multiply";
  g.fillStyle = colour;
  g.fillRect(0, 0, size, size);
  g.globalCompositeOperation = "screen";
  g.fillStyle = rgba(colour, 0.14);
  g.fillRect(0, 0, size, size);
  g.globalCompositeOperation = "source-over";
  if (dim > 0) {
    g.fillStyle = `rgba(0,0,0,${clamp(dim * 0.7)})`;
    g.fillRect(0, 0, size, size);
  }
  cachedCards.unshift({ key, image });
  cachedCards.length = Math.min(cachedCards.length, 6);
  return image;
};

/** Phonk's layers, front first, as the design has them. */
export const PHONK_ORDER: PhonkPart[] = ["spectrum", "credit", "eyebrow", "cover"];
/** The layers as they are drawn, front first: as you moved them, each one once. */
export const phonkOrder = (look: Look): PhonkPart[] => {
  const own = (look.phonk?.order ?? []).filter((id, i, list) => PHONK_ORDER.includes(id) && list.indexOf(id) === i);
  return [...own, ...PHONK_ORDER.filter((id) => !own.includes(id))];
};

type TextPart = "title" | "list" | "credit";
/**
 * One of the three texts, ready to draw: its letters, size and place. It is made smaller to fit its
 * place, so a long name stays whole; with a size of your own only the video's width limits it.
 */
const lineOf = (
  ctx: Ctx,
  part: TextPart,
  raw: string,
  type: Typography,
  khmerFont: Look["khmerFont"],
  tall: boolean,
) => {
  const { W, H, size, y, cx } = geometry(tall);
  const style = type[part];
  const text = cased(raw, style.case);
  // The corner line is under the card in 9:16, a little larger.
  const px = style.size * (part === "credit" && tall ? 15 / 11 : 1);
  const own = style.fit === false;
  const room = own ? W - 40 : part === "title" ? size - 40 : part === "list" ? size - 50 : tall ? size - 10 : 300;
  // Khmer is not spaced apart by the design, only by you.
  const gap = isKhmer(text) && style.letterSpacing === PHONK_TYPE[part].letterSpacing ? 0 : style.letterSpacing;
  const use = (at: number) => {
    ctx.font = fontOf(ctx, style, at, family(khmerFont), part === "title" ? 700 : part === "list" ? 500 : 600).css;
    ctx.letterSpacing = `${(at * gap) / 100}px`;
  };
  use(px);
  const at = px * clamp(room / Math.max(1, ctx.measureText(text).width), 0.4, 1);
  use(at);
  const shown = ellipsis(ctx, text, room + 0.5);
  const right = part === "credit" && !tall;
  const width = ctx.measureText(shown).width;
  // Moved apart in 16:9 and 9:16, and never out of the video.
  const by = tall ? (type.tall ?? {}) : type;
  const x = (right ? W - 26 : cx) + (by[`${part}X`] ?? 0);
  const mid = part === "title" ? y + size - 32 : part === "list" ? y + size - 64 : tall ? y + size + 49 : H - 33;
  const [left, end] = right ? [width, 0] : [width / 2, width / 2];
  return {
    style,
    text: shown,
    size: at,
    width,
    align: right ? ("right" as const) : ("center" as const),
    x: clamp(x, left + 10, W - end - 10),
    y: clamp(mid + (by[`${part}Y`] ?? 0), at * 0.8, H - at * 0.8),
  };
};
type Line = ReturnType<typeof lineOf>;
const boxOf = (l: Line) => ({
  x: (l.align === "right" ? l.x - l.width : l.x - l.width / 2) - 6,
  y: l.y - l.size * 0.8,
  w: l.width + 12,
  h: l.size * 1.6,
});
/** Fills a text and, when the style has one, its outline; the font is the one lineOf left set. */
const writeLine = (ctx: Ctx, l: Line) => {
  const style: TextStyle = l.style;
  ctx.textAlign = l.align;
  if (style.stroke > 0 && (style.strokeWidth ?? 1) > 0) {
    ctx.strokeStyle = rgba(style.strokeColor ?? "#000000", style.stroke);
    ctx.lineWidth = (style.strokeWidth ?? 1) * (style.strokeAlign === "outside" ? 2 : 1);
    ctx.lineJoin = "round";
    ctx.strokeText(l.text, l.x, l.y);
    ctx.shadowColor = "transparent";
  }
  ctx.fillStyle = rgba(style.color ?? "#ffffff", style.opacity ?? 1);
  ctx.fillText(l.text, l.x, l.y);
  ctx.shadowColor = "transparent";
};
let measurer: Ctx | null = null;
/** Where the three texts are, in the design's pixels: to pick them in the preview and drag them. */
export const phonkRects = ({ look, words, layout }: Settings, song: string | undefined) => {
  const g = (measurer ??= canvas(8, 8).getContext("2d")!);
  const type = typeOf(look);
  const at = (part: TextPart, text: string | undefined) =>
    text?.trim() ? boxOf(lineOf(g, part, text, type, look.khmerFont, layout === "portrait")) : null;
  return { title: at("title", words.title), list: at("list", song), credit: at("credit", words.subtitle) };
};

/** The dark at the bottom of the card, behind the words. */
const shadeCard = (ctx: Ctx, x: number, y: number, size: number) => {
  const shade = ctx.createLinearGradient(0, y + size * 0.55, 0, y + size);
  shade.addColorStop(0, "rgba(0,0,0,0)");
  shade.addColorStop(1, "rgba(0,0,0,0.78)");
  ctx.fillStyle = shade;
  ctx.fillRect(x, y, size, size);
};

export type PhonkStatic = { scene: Scene; index: number; change: number; clip?: Clip };

/** The card with the song's photo; drawn again when the song changes. */
export const drawPhonkStatic = (ctx: Ctx, { scene, index, change, clip = NO_CLIP }: PhonkStatic) => {
  const { settings, songs } = scene;
  const { look } = settings;
  const portrait = isTall(scene);
  const { size, x, y, radius } = geometry(portrait);
  const colour = colourOf(scene);
  ctx.save();
  ctx.scale(S, S);

  clip(ctx, "panel", { x, y, w: size, h: size }, () => {
    // A red light behind the card.
    ctx.save();
    ctx.shadowColor = rgba(colour, 0.55);
    ctx.shadowBlur = 70 * ctx.getTransform().a;
    ctx.fillStyle = "#120406";
    ctx.beginPath();
    ctx.roundRect(x, y, size, size, radius);
    ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x, y, size, size, radius);
    ctx.clip();
    ctx.fillStyle = "#140506";
    ctx.fillRect(x, y, size, size);
    // The song before fades into this one.
    const k = ctx.getTransform().a;
    const show = (i: number, alpha: number) => {
      const photo = photoFor(scene, i) as Pic | null;
      if (!photo) return;
      const frame = songs[i]?.frame ?? settings.photo;
      ctx.globalAlpha = alpha;
      ctx.drawImage(cardPhoto(photo, frame, songs[i]?.dim ?? look.dim, colour, size, k), x, y, size, size);
      ctx.globalAlpha = 1;
    };
    const fades = index > 0 && change < 1;
    if (fades) show(index - 1, 1);
    show(index, fades ? change : 1);
    // Darker at the bottom, for the words.
    shadeCard(ctx, x, y, size);
    ctx.restore();
  });

  ctx.restore();
};

/** A number from 0 to 1 that is always the same for the same `n`. */
const rand = (n: number) => {
  const v = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
};

/** One square of light out of focus, in a colour: a soft square with a haze round it. Made once. */
const LIGHT = 128;
const lights = new Map<string, HTMLCanvasElement>();
const lightOf = (colour: string) => {
  const kept = lights.get(colour);
  if (kept) return kept;
  const image = canvas(LIGHT, LIGHT);
  const g = image.getContext("2d")!;
  g.fillStyle = colour;
  const square = (side: number, blur: number, alpha: number) => {
    g.filter = `blur(${blur}px)`;
    g.globalAlpha = alpha;
    g.fillRect((LIGHT - side) / 2, (LIGHT - side) / 2, side, side);
  };
  square(66, 13, 0.42);
  square(40, 5, 0.3);
  square(24, 1.2, 0.9);
  if (lights.size > 12) lights.clear();
  lights.set(colour, image);
  return image;
};

/**
 * Squares of light drifting up, soft and out of focus with a trail of small ones, and fine dust.
 * On a strong hit they burst away from the card, grow and glow, and float back.
 */
const pixels = (
  ctx: Ctx,
  { W, H, cx, cy }: { W: number; H: number; cx: number; cy: number },
  colour: string,
  t: number,
  beat: number,
  { push, spin }: { push: number; spin: number },
) => {
  /** Where a light at (x, y) is thrown: out from the card's middle and a little round it. */
  const thrown = (x: number, y: number, far: number) => {
    const dx = x - cx;
    const dy = y - cy;
    const away = Math.hypot(dx, dy) || 1;
    return [
      (far * (dx * push - dy * spin * 0.45)) / away,
      (far * (dy * push + dx * spin * 0.45)) / away - far * push * 0.25,
    ];
  };
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  ctx.fillStyle = "#fff";
  for (let i = 0; i < 90; i++) {
    const speed = 8 + rand(i + 0.5) * 22;
    const span = H + 40;
    const px = rand(i + 0.1) * W + Math.sin(t * 0.3 + i) * 6;
    const py = H + 20 - ((t * speed + rand(i + 0.2) * span) % span);
    const s = 1.4 + rand(i + 0.3) * 1.8;
    ctx.globalAlpha = clamp((0.25 + 0.45 * rand(i + 0.4)) * (1 + 0.8 * push));
    const [mx, my] = thrown(px, py, 50 + 70 * rand(i + 0.6));
    ctx.fillRect(px + mx, py + my, s, s);
    // While it flies it leaves a short line of light behind.
    if (push > 0.08)
      for (let j = 1; j <= 3; j++) {
        ctx.globalAlpha *= 0.6;
        ctx.fillRect(px + mx * (1 - j * 0.07), py + my * (1 - j * 0.07), s, s);
      }
  }
  for (let i = 0; i < 18; i++) {
    const speed = 12 + rand(i + 7.5) * 26;
    const span = H + 240;
    const homeX = 30 + rand(i + 7.1) * (W - 60);
    const homeY = H + 100 - ((t * speed + rand(i + 7.2) * span) % span);
    const [mx, my] = thrown(homeX, homeY, 70 + 110 * rand(i + 7.8));
    const px = homeX + mx;
    const py = homeY + my;
    // Some near and large, most small.
    const s = (9 + rand(i + 7.3) ** 2 * 20) * (1 + (0.35 + 0.5 * rand(i + 7.9)) * push);
    const fill = rand(i + 7.4) > 0.45 ? "#d9d4ff" : colour;
    const flicker = 0.5 + 0.5 * Math.sin(t * (1.3 + rand(i + 7.6) * 2) + i * 2.1);
    const a = clamp((0.4 + 0.4 * flicker) * (0.85 + 0.4 * beat) * (1 + 0.9 * push));
    ctx.globalAlpha = a;
    // The bright square is 24 of the picture's 128 px.
    const box = (s * LIGHT) / 24;
    ctx.drawImage(lightOf(fill), px - box / 2, py - box / 2, box, box);
    ctx.fillStyle = fill;
    for (let j = 1; j <= 12; j++) {
      if (rand(i * 13 + j) < 0.25) continue;
      ctx.globalAlpha = a * (1 - j / 13);
      const d = 1.6 + rand(i * 7 + j) * 2.4;
      // The trail lags behind, bending back to where the light came from.
      const lag = j / 13;
      ctx.fillRect(
        px - mx * lag * 0.8 + (rand(i * 3 + j) - 0.5) * s * 1.3,
        py - my * lag * 0.8 + s * 0.6 + j * 7,
        d,
        d,
      );
    }
  }
  ctx.restore();
};

/** The song's name and yours at the bottom of the card, over its effects so they stay easy to read. */
const drawWords = (ctx: Ctx, scene: Scene, index: number, clip: Clip) => {
  const { words, look } = scene.settings;
  const colour = colourOf(scene);
  const type = typeOf(look);
  const draw = (part: "title" | "list", raw: string | undefined, glow: number, blur: number) => {
    if (!raw) return;
    const line = lineOf(ctx, part, raw, type, look.khmerFont, isTall(scene));
    clip(ctx, part, boxOf(line), () => {
      ctx.shadowColor = rgba(colour, glow);
      ctx.shadowBlur = blur * ctx.getTransform().a;
      writeLine(ctx, line);
    });
  };
  ctx.save();
  ctx.textBaseline = "middle";
  draw("list", scene.songs[index]?.title, 0.8, 8);
  draw("title", words.title, 0.9, 14);
  ctx.restore();
};

/** The small line, which stays still while the card jumps. */
const drawCredit = (ctx: Ctx, scene: Scene, clip: Clip) => {
  const { words, look } = scene.settings;
  if (!words.subtitle) return;
  ctx.save();
  ctx.textBaseline = "middle";
  // In the corner; in 9:16 under the card, clear of the buttons TikTok puts at the bottom right.
  const line = lineOf(ctx, "credit", words.subtitle, typeOf(look), look.khmerFont, isTall(scene));
  clip(ctx, "credit", boxOf(line), () => writeLine(ctx, line));
  ctx.restore();
};

/** The song's sound at this moment: `levels` holds BANDS values from 0 to 255. */
export type PhonkLive = {
  scene: Scene;
  index: number;
  t: number;
  /** 0–1 while this song's photo fades in over the one before. */
  change: number;
  /** Frames into the song, with the parts of a frame when the video has more than FPS a second. */
  local: number;
  levels?: Uint8Array;
  /** The card, as drawPhonkStatic drew it, the size of the whole video. */
  card: HTMLCanvasElement;
  clip?: Clip;
};

/**
 * Every frame: the card, which jumps at the viewer and shakes on a hit together with its neon
 * corners and side bars; the squares of light; and the small line.
 */
export const drawPhonkLive = (
  ctx: Ctx,
  { scene, index, t, change, local, levels, card, clip = NO_CLIP }: PhonkLive,
) => {
  const portrait = isTall(scene);
  const { W, H, size, x, y, cx, cy, reach, radius } = geometry(portrait);
  const colour = colourOf(scene);
  const level = (b: number) => (levels ? (levels[clamp(b, 0, BANDS - 1)] ?? 0) / 255 : 0);
  let beat = 0;
  for (let b = 0; b < 5; b++) beat += level(b) / 5;
  ctx.save();
  ctx.scale(S, S);
  const k = ctx.getTransform().a;

  const moves = beatOf(scene.settings.look);
  const hit = hitNow(scene, index, local);
  // Jelly bounce squashes the card on every hit, Squash flash a little more on its own.
  const bounce =
    moves.coverPower * ((moves.cover.includes("bounce") ? 1 : 0) + (coverTurn(hit, moves.cover) === "flash" ? 0.6 : 0));
  const move = cardMove(hit, moves.jump, bounce);
  const zoomed = (wide: number, tall: number, draw: () => void) => {
    ctx.save();
    if (move) {
      ctx.translate(cx + move.x, cy + move.y);
      ctx.rotate(move.turn);
      ctx.scale(wide, tall);
      ctx.translate(-cx, -cy);
    }
    draw();
    ctx.restore();
  };
  ctx.imageSmoothingQuality = "high";
  const photo = photoFor(scene, index) as Pic | null;
  const drawCover = () => {
    zoomed(move?.wide ?? 1, move?.tall ?? 1, () => {
      ctx.drawImage(card, 0, 0, W, H);
      if (photo && !scene.still && change >= 1)
        clip(ctx, "panel", { x, y, w: size, h: size }, () => {
          ctx.beginPath();
          ctx.roundRect(x, y, size, size, radius);
          ctx.clip();
          const song = scene.songs[index];
          const picture = (negative: boolean) => () =>
            cardPhoto(
              photo,
              song?.frame ?? scene.settings.photo,
              song?.dim ?? scene.settings.look.dim,
              colour,
              size,
              k,
              negative,
            );
          const drawn = drawCoverEffects(ctx, {
            box: { x, y, size },
            plain: picture(false),
            negative: picture(true),
            hit,
            tension: tensionAt(song?.levels, local),
            t,
            power: moves.coverPower,
            effects: moves.cover,
          });
          if (drawn) shadeCard(ctx, x, y, size);
        });
      drawWords(ctx, scene, index, clip);
    });
    if (move && move.ghostAlpha > 0.01)
      zoomed(move.ghost, move.ghost, () => {
        // Only the photo: the words stay easy to read.
        ctx.beginPath();
        ctx.roundRect(x, y, size, size * 0.76, [radius, radius, 0, 0]);
        ctx.clip();
        ctx.globalCompositeOperation = "lighter";
        ctx.globalAlpha = move.ghostAlpha;
        ctx.drawImage(card, 0, 0, W, H);
      });
  };

  const drawLights = () =>
    clip(ctx, "eyebrow", { x: 0, y: 0, w: W, h: H }, () => {
      const { push, spin } = scene.still ? { push: 0, spin: 0 } : burstAt(scene.songs[index]?.levels, local);
      pixels(ctx, { W, H, cx, cy }, colour, t, beat, { push: push * moves.lights, spin: spin * moves.lights });
    });
  const drawBars = () => {
    ctx.save();
    const jumps = move ?? { x: 0, y: 0, turn: 0, wide: 1, tall: 1 };
    ctx.translate(cx + jumps.x, cy + jumps.y);
    ctx.rotate(jumps.turn);
    ctx.scale(jumps.wide, jumps.tall);
    ctx.translate(-cx, -cy);

    clip(ctx, "spectrum", { x: x - reach - 14, y, w: size + 2 * (reach + 14), h: size }, () => {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      // Bars on both sides, one for each band, bass at the top, mirrored.
      const rows = BANDS;
      const top = y + 24;
      const step = (size - 48) / rows;
      const thick = Math.max(2, step * 0.5);
      ctx.fillStyle = colour;
      ctx.beginPath();
      const dots: [number, number, number][] = [];
      for (let r = 0; r < rows; r++) {
        // A little of the bars beside it, so the outline is one smooth wave.
        const v = (level(r - 1) + 2 * level(r) + level(r + 1)) / 4;
        const long = 5 + v ** 1.4 * reach;
        const mid = top + r * step + step / 2;
        for (const side of [-1, 1]) {
          const edge = side < 0 ? x - 11 : x + size + 11;
          ctx.rect(side < 0 ? edge - long : edge, mid - thick / 2, long, thick);
          // Two dotted lines follow the ends of the bars.
          for (const [gap, alpha] of [
            [6 + v * 14, 0.9],
            [12 + v * 34, 0.55],
          ])
            dots.push([edge + side * (long + gap), mid, alpha]);
        }
      }
      ctx.shadowColor = colour;
      ctx.shadowBlur = (10 + 14 * beat) * k;
      ctx.fill();
      ctx.shadowBlur = 0;
      for (const [dx, dy, alpha] of dots) {
        ctx.globalAlpha = alpha;
        ctx.fillRect(dx - 1.2, dy - thick / 2, 2.4, thick);
      }
      ctx.restore();

      // Two neon lights, mirrored, that travel round the card between its top and its bottom.
      const g = 5;
      const r = radius + g;
      const half = (side: number) => {
        const mid = x + size / 2;
        const edge = mid + side * (size / 2 + g);
        ctx.beginPath();
        ctx.moveTo(mid, y - g);
        ctx.arcTo(edge, y - g, edge, y + size / 2, r);
        ctx.arcTo(edge, y + size + g, mid, y + size + g, r);
        ctx.lineTo(mid, y + size + g);
      };
      const around = 2 * (size + 2 * g) - 4 * r + Math.PI * r;
      const light = size * 0.46;
      // Slow at the top and the bottom, quicker down the sides; one way takes 4 seconds.
      const go = 0.5 - 0.5 * Math.cos((t * Math.PI) / 4);
      const start = size * 0.12 + go * (around - light - size * 0.24);
      ctx.save();
      ctx.setLineDash([light, around * 2]);
      ctx.lineDashOffset = -start;
      ctx.strokeStyle = colour;
      ctx.shadowColor = colour;
      for (const side of [-1, 1]) {
        half(side);
        ctx.globalAlpha = 0.8 + 0.2 * beat;
        ctx.lineWidth = 5;
        ctx.shadowBlur = (34 + 40 * beat) * k;
        ctx.stroke();
        ctx.shadowBlur = 10 * k;
        ctx.stroke();
      }
      ctx.restore();
    });
    ctx.restore();
  };

  // Back to front, as the layers are in Layers.
  const draw = {
    cover: drawCover,
    eyebrow: drawLights,
    credit: () => drawCredit(ctx, scene, clip),
    spectrum: drawBars,
  };
  for (const id of phonkOrder(scene.settings.look).reverse()) draw[id]();
  ctx.restore();
};
