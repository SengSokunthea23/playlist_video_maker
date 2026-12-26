import { BANDS } from "../audio";
import type { Scene } from "../renderer";
import { type Theme, themeOf } from "../themes";
import type { Look, Settings } from "../../types";
import { BROWSER_BAR, drawBrowserBar } from "./BrowserBar";
import { type Clip, NO_CLIP } from "../clips";
import { type Ctx, blur, box, canvas, clamp, ellipsis, family, white } from "../../utils/draw";
import { bassHit, blend, drawMusicLights, photoColours, themeColours } from "./MusicLights";

/**
 * "Cover flow" template: the songs are cards on a curved row, with the current one in front,
 * above a glass player bar. The background is the current song's photo, strongly blurred.
 * The "STHEA AI Song" template is the same row with other cards and a browser bar on top.
 * Works in 16:9 and 9:16. When the song changes, the row moves one card along.
 */

const BAR = { w: 1294, h: 140 };
const PILL = { x: 406, y: 20, w: 480, h: 100, r: 22 };

type Step = { x: number; w: number; outer: number; inner: number };
type Place = {
  x: number;
  cards: number;
  size: number;
  spread: number;
  bar: number;
  barSize: number;
  /** The cards are this much taller than in the design; the photo gets all of it. */
  longer?: number;
  /** Middle and size of the browser bar, for the design that has one. */
  top?: number;
  topSize?: number;
};
type Design = {
  card: { w: number; h: number; r: number };
  places: Record<Settings["layout"], Place>;
  /** Card shape at 0, 1, 2 and 3 places from the middle. The edge away from the middle is the taller one. */
  steps: Step[];
};

const PAD = 13;
const PHOTO = 420;

const COVER: Design = {
  card: { w: 440, h: 560, r: 34 },
  places: {
    landscape: { x: 960, cards: 440, size: 1, spread: 1, bar: 866, barSize: 1 },
    portrait: { x: 540, cards: 892, size: 1.95, spread: 0.66, bar: 1644, barSize: 0.79, longer: 115 },
  },
  steps: [
    { x: 0, w: 440, outer: 560, inner: 560 },
    { x: 345, w: 320, outer: 490, inner: 445 },
    { x: 605, w: 270, outer: 430, inner: 385 },
    { x: 790, w: 220, outer: 370, inner: 330 },
  ],
};

/** "STHEA AI Song": the photo fills the card, the text is in the photo's colour, and a browser bar sits on top. */
const STHEA: Design = {
  card: { w: 440, h: 598, r: 24 },
  places: {
    landscape: { x: 960, cards: 519, size: 1.1, spread: 1, bar: 969, barSize: 0.9, top: 87, topSize: 1 },
    portrait: {
      x: 540,
      cards: 930,
      size: 1.86,
      spread: 0.72,
      bar: 1670,
      barSize: 0.79,
      longer: 102,
      top: 205,
      topSize: 0.92,
    },
  },
  steps: [
    { x: 0, w: 440, outer: 598, inner: 598 },
    { x: 298, w: 330, outer: 548, inner: 516 },
    { x: 574, w: 300, outer: 525, inner: 488 },
    { x: 780, w: 240, outer: 470, inner: 436 },
  ],
};

const designOf = (settings: Settings) => (settings.look.design === "sthea" ? STHEA : COVER);
const placeOf = (settings: Settings) => designOf(settings).places[settings.layout];

const shapeAt = (steps: Step[], away: number) => {
  const i = Math.min(steps.length - 2, Math.floor(away));
  const [a, b, k] = [steps[i], steps[i + 1], clamp(away - i)];
  const between = (key: keyof Step) => a[key] + (b[key] - a[key]) * k;
  return { x: between("x"), w: between("w"), outer: between("outer"), inner: between("inner") };
};

type Cached = { key: unknown[]; image: HTMLCanvasElement };
const same = (a: unknown[], b: unknown[]) => a.length === b.length && a.every((value, i) => value === b[i]);

export type CoverFrame = {
  scene: Scene;
  /** The settings for all songs, without the current song's own changes. */
  shared: Settings;
  index: number;
  /** 0 → 1 while the row moves to a new song. */
  change: number;
  theme: Theme;
  w: number;
  h: number;
  scale: number;
  /** Frame within the current song. */
  local: number;
  /** Seconds since the start of the video. */
  t: number;
  /** Each layer as its clip on the timeline says. */
  clip?: Clip;
};

export class CoverFlow {
  private faces = new Map<number, Cached>();
  private backdrops = new Map<number, Cached>();

  /** Blurred photo of the current song, with the music lights; fades over from the previous song's photo. */
  drawBackground(ctx: Ctx, frame: CoverFrame) {
    const { scene, theme, local, t, index, change, w, h } = frame;
    const { look } = scene.settings;
    const song = scene.songs[index];
    const lights = look.lights ?? "strong";
    ctx.save();
    ctx.imageSmoothingQuality = "high";
    if (song && lights !== "off") {
      // The photo is never still: it floats and turns slowly, and comes a little closer on every beat.
      const zoom = 1.14 + 0.03 * Math.sin(t * 0.27) + (lights === "soft" ? 0.02 : 0.045) * bassHit(song, local);
      ctx.translate(w / 2 + Math.sin(t * 0.37) * w * 0.03, h / 2 + Math.cos(t * 0.29) * h * 0.02);
      ctx.rotate(Math.sin(t * 0.21) * 0.02);
      ctx.scale(zoom, zoom);
      ctx.translate(-w / 2, -h / 2);
    }
    if (change < 1 && index > 0) {
      ctx.drawImage(this.backdrop(frame, index - 1), 0, 0, w, h);
      ctx.globalAlpha = change;
    }
    ctx.drawImage(this.backdrop(frame, index), 0, 0, w, h);
    ctx.restore();

    if (!song || lights === "off") return;
    // The grey theme takes the colours of the photo; any other colour is used as chosen.
    let colours = look.theme === "mono" ? photoColours(this.backdrop(frame, index)) : themeColours(theme);
    if (look.theme === "mono" && change < 1 && index > 0) {
      colours = blend(photoColours(this.backdrop(frame, index - 1)), colours, change);
    }
    drawMusicLights(ctx, { song, local, t, colours, strength: lights === "soft" ? 0.5 : 1, w, h });
  }

  /** The cards and the player bar; they only change when the song changes. */
  drawStatic(ctx: Ctx, frame: CoverFrame) {
    const { scene, index, change } = frame;
    const count = scene.songs.length;
    // With enough songs the row goes round, so there are always cards on both sides.
    const round = count >= 3;
    const reach = count >= 5 ? 2 : 1;
    const middle = index - 1 + change;
    const cards: { song: number; away: number }[] = [];
    if (count) {
      for (let i = index - reach - 1; i <= index + reach; i++) {
        if (!round && (i < 0 || i >= count)) continue;
        if (Math.abs(i - middle) < reach + 1) cards.push({ song: ((i % count) + count) % count, away: i - middle });
      }
    }
    cards.sort((a, b) => Math.abs(b.away) - Math.abs(a.away));
    const clip = frame.clip ?? NO_CLIP;
    const whole = { x: 0, y: 0, w: frame.w, h: frame.h };
    clip(ctx, "list", whole, () => {
      for (const { song, away } of cards) {
        this.card(ctx, frame, this.face(frame, song), away, clamp(reach + 1 - Math.abs(away)));
      }
    });
    const shown = new Set([...cards.map(({ song }) => song), index, index - 1]);
    for (const cache of [this.faces, this.backdrops]) {
      for (const key of cache.keys()) if (!shown.has(key)) cache.delete(key);
    }
    clip(ctx, "panel", whole, () => {
      this.bar(ctx, frame);
      const { x, top, topSize } = placeOf(scene.settings);
      if (top !== undefined && topSize !== undefined) {
        const { look, words } = scene.settings;
        ctx.save();
        ctx.translate(x - (BROWSER_BAR.w * topSize) / 2, top - (BROWSER_BAR.h * topSize) / 2);
        ctx.scale(topSize, topSize);
        drawBrowserBar(ctx, { text: words.subtitle, font: family(look.khmerFont), panel: look.panel });
        ctx.restore();
      }
    });
  }

  /** Moving parts of the player bar: progress and the small sound bars. */
  drawLive(ctx: Ctx, { scene, index, theme, local }: CoverFrame) {
    const song = scene.songs[index];
    const levels = song.levels.subarray(local * BANDS, (local + 1) * BANDS);
    ctx.save();
    toBar(ctx, scene.settings);
    box(ctx, PILL.x, PILL.y, PILL.w, PILL.h, PILL.r);
    ctx.clip();
    ctx.fillStyle = white(0.18);
    ctx.fillRect(PILL.x, PILL.y + PILL.h - 6, PILL.w, 6);
    ctx.fillStyle = theme.bar;
    ctx.fillRect(PILL.x, PILL.y + PILL.h - 6, PILL.w * clamp(local / Math.max(1, song.frames - 1)), 6);
    for (let i = 0; i < 7; i++) {
      const band = Math.min(BANDS - 1, Math.floor((Math.abs(i - 3) * BANDS) / 5));
      const height = 6 + 30 * ((levels[band] ?? 0) / 255);
      box(ctx, 776 + i * 6.5, BAR.h / 2 - height / 2, 4, height, 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private source({ scene, shared }: CoverFrame, index: number) {
    const song = scene.songs[index];
    const look: Look = { ...shared.look, ...song?.look };
    return {
      song,
      look,
      photo: (song && scene.photos?.[song.id]) || scene.photo,
      crop: song?.frame ?? shared.photo,
      dim: song?.dim ?? look.dim,
      artist: song?.words?.title ?? shared.words.title,
    };
  }

  private backdrop(frame: CoverFrame, index: number) {
    const { photo, crop, dim } = this.source(frame, index);
    const { w, h } = frame;
    const key = [photo, crop, dim, w, h];
    const old = this.backdrops.get(index);
    if (old && same(old.key, key)) return old.image;
    // 9:16 shows more of the background, so the photo stays a little clearer there.
    const tall = h > w;
    const image = canvas(w / (tall ? 6 : 12), h / (tall ? 6 : 12));
    const ctx = image.getContext("2d", { willReadFrequently: true })!;
    ctx.imageSmoothingQuality = "high";
    cover(ctx, photo, crop, 0, 0, image.width, image.height);
    blur(image, tall ? 6 : 7);
    ctx.fillStyle = `rgba(0,0,0,${0.12 + 0.88 * dim})`;
    ctx.fillRect(0, 0, image.width, image.height);
    this.backdrops.set(index, { key, image });
    return image;
  }

  /** One card seen from the front: photo, song name and artist. */
  private face(frame: CoverFrame, index: number) {
    const { song, look, photo, crop, artist } = this.source(frame, index);
    const back = this.backdrop(frame, index);
    const { settings } = frame.scene;
    const design = designOf(settings);
    const size = placeOf(settings).size * frame.scale;
    const full = design === STHEA;
    const tint = full ? textColour(look, back) : "#fff";
    const tall = settings.layout === "portrait";
    const key = [design, tall, tint, photo, crop, song.title, artist, look.panel, look.khmerFont, back, size];
    const old = this.faces.get(index);
    if (old && same(old.key, key)) return old.image;

    const { w, r } = design.card;
    const { longer = 0 } = placeOf(settings);
    const h = design.card.h + longer;
    const pad = PAD;
    const image = canvas(w * size, h * size);
    const ctx = image.getContext("2d")!;
    ctx.scale(image.width / w, image.height / h);
    ctx.imageSmoothingQuality = "high";
    ctx.save();
    box(ctx, 0, 0, w, h, r);
    ctx.clip();
    if (full || look.panel === "clear") {
      // The photo fills the whole card.
      cover(ctx, photo, crop, 0, 0, w, h);
      const shade = ctx.createLinearGradient(0, h * 0.5, 0, h);
      shade.addColorStop(0, "rgba(0,0,0,0)");
      shade.addColorStop(0.65, "rgba(0,0,0,0.72)");
      shade.addColorStop(1, "rgba(0,0,0,0.85)");
      ctx.fillStyle = shade;
      ctx.fillRect(0, 0, w, h);
    } else {
      if (look.panel === "glass") {
        ctx.drawImage(back, 0, 0, w, h);
        const veil = ctx.createLinearGradient(0, 0, 0, h);
        veil.addColorStop(0, "rgba(30,28,28,0.6)");
        veil.addColorStop(0.75, "rgba(48,46,46,0.72)");
        veil.addColorStop(1, "rgba(104,102,102,0.72)");
        ctx.fillStyle = veil;
      } else {
        ctx.fillStyle = "#171b20";
      }
      ctx.fillRect(0, 0, w, h);
      ctx.save();
      box(ctx, pad, pad, w - pad * 2, PHOTO + longer, r - pad + 2);
      ctx.clip();
      cover(ctx, photo, crop, pad, pad, w - pad * 2, PHOTO + longer);
      ctx.restore();
    }
    ctx.restore();

    const font = family(look.khmerFont);
    ctx.textBaseline = "middle";
    if (full) {
      ctx.strokeStyle = "rgba(14,15,18,0.92)";
      ctx.lineWidth = 9;
      box(ctx, 4.5, 4.5, w - 9, h - 9, r - 4.5);
      ctx.stroke();
      ctx.strokeStyle = white(0.2);
      ctx.lineWidth = 1.5;
      box(ctx, 0.75, 0.75, w - 1.5, h - 1.5, r - 0.75);
      ctx.stroke();
      ctx.textAlign = "left";
      ctx.fillStyle = tint;
      ctx.font = `700 43px ${font}`;
      if (tall) shrink(ctx, song.title, w - 58);
      ctx.fillText(ellipsis(ctx, song.title, w - 58), 29, longer + (artist ? 502 : 548));
      ctx.globalAlpha = 0.86;
      ctx.font = `700 31px ${font}`;
      ctx.fillText(ellipsis(ctx, artist, w - 58), 29, longer + 554);
      ctx.globalAlpha = 1;
      this.faces.set(index, { key, image });
      return image;
    }

    const edge = ctx.createLinearGradient(0, 0, w, h);
    edge.addColorStop(0, white(0.6));
    edge.addColorStop(0.5, white(0.22));
    edge.addColorStop(1, white(0.45));
    ctx.strokeStyle = edge;
    ctx.lineWidth = 2;
    box(ctx, 1, 1, w - 2, h - 2, r - 1);
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.fillStyle = "#fff";
    ctx.font = `500 37px ${font}`;
    if (tall) shrink(ctx, song.title, w - 50);
    ctx.fillText(ellipsis(ctx, song.title, w - 50), w / 2, longer + (artist ? 471 : 494));
    ctx.fillStyle = white(0.68);
    ctx.font = `500 29px ${font}`;
    ctx.fillText(ellipsis(ctx, artist, w - 50), w / 2, longer + 521);
    this.faces.set(index, { key, image });
    return image;
  }

  /** Puts a card in the row. Canvas has no 3D, so a turned card is drawn one pixel column at a time. */
  private card(ctx: Ctx, { scene, scale }: CoverFrame, face: HTMLCanvasElement, away: number, alpha: number) {
    const place = placeOf(scene.settings);
    const { card, steps } = designOf(scene.settings);
    const shape = shapeAt(steps, Math.abs(away));
    const size = place.size * scale;
    const tall = size * (1 + (place.longer ?? 0) / card.h);
    const side = Math.sign(away);
    const width = Math.round(shape.w * size);
    const left = Math.round(place.x * scale + side * shape.x * place.spread * size - width / 2);
    const mid = place.cards * scale;
    const from = (side < 0 ? shape.outer : shape.inner) * tall;
    const to = (side < 0 ? shape.inner : shape.outer) * tall;

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = alpha;
    ctx.imageSmoothingQuality = "high";
    // Only the shadow: its shape is drawn far outside the picture, so it never shows through a fading card.
    const inset = 14 * size;
    const off = 10000;
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.5)";
    ctx.shadowBlur = 46 * size;
    ctx.shadowOffsetX = off;
    ctx.shadowOffsetY = 16 * size;
    ctx.fillStyle = "#000";
    ctx.beginPath();
    ctx.moveTo(left - off + inset, mid - from / 2 + inset);
    ctx.lineTo(left - off + width - inset, mid - to / 2 + inset);
    ctx.lineTo(left - off + width - inset, mid + to / 2 - inset);
    ctx.lineTo(left - off + inset, mid + from / 2 - inset);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    if (Math.abs(from - to) < 0.5) {
      ctx.drawImage(face, left, mid - from / 2, width, from);
    } else {
      // The nearer (taller) edge takes more room, as in real perspective.
      const at = (t: number) => (t * to) / ((1 - t) * from + t * to);
      for (let x = 0; x < width; x++) {
        const start = at(x / width) * face.width;
        const wide = Math.max(1, at((x + 1) / width) * face.width - start);
        const height = from + ((to - from) * (x + 0.5)) / width;
        ctx.drawImage(
          face,
          Math.min(start, face.width - wide),
          0,
          wide,
          face.height,
          left + x,
          mid - height / 2,
          1,
          height,
        );
      }
    }
    ctx.restore();
  }

  private bar(ctx: Ctx, frame: CoverFrame) {
    const { scene, index } = frame;
    const { look } = scene.settings;
    ctx.save();
    toBar(ctx, scene.settings);
    if (look.panel !== "clear") {
      const fill = ctx.createLinearGradient(0, 0, 0, BAR.h);
      fill.addColorStop(0, look.panel === "glass" ? white(0.1) : "#1d2228");
      fill.addColorStop(1, look.panel === "glass" ? white(0.2) : "#14181d");
      ctx.fillStyle = fill;
      box(ctx, 0, 0, BAR.w, BAR.h, BAR.h / 2);
      ctx.fill();
      const edge = ctx.createLinearGradient(0, 0, BAR.w, BAR.h);
      edge.addColorStop(0, white(0.75));
      edge.addColorStop(0.5, white(0.3));
      edge.addColorStop(1, white(0.65));
      ctx.strokeStyle = edge;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    ctx.fillStyle = "rgba(16,11,9,0.74)";
    box(ctx, PILL.x, PILL.y, PILL.w, PILL.h, PILL.r);
    ctx.fill();
    icons(ctx);

    const { song, photo, crop, artist } = this.source(frame, index);
    if (song) {
      ctx.save();
      box(ctx, PILL.x + 10, PILL.y + 9, 76, 76, 13);
      ctx.clip();
      ctx.imageSmoothingQuality = "high";
      cover(ctx, photo, crop, PILL.x + 10, PILL.y + 9, 76, 76);
      ctx.restore();
      const font = family(look.khmerFont);
      ctx.textBaseline = "middle";
      ctx.textAlign = "left";
      ctx.fillStyle = "#fff";
      ctx.font = `500 25px ${font}`;
      ctx.fillText(ellipsis(ctx, song.title, 250), 510, artist ? 51 : 67);
      ctx.fillStyle = white(0.72);
      ctx.font = `500 20px ${font}`;
      ctx.fillText(ellipsis(ctx, artist, 250), 510, 84);
    }
    ctx.restore();
  }
}

/** Card text in the strongest colour of the photo, light enough to read; or in the chosen colour. */
const textColour = (look: Look, backdrop: HTMLCanvasElement) => {
  const range = (colour: number[]) => Math.max(...colour) - Math.min(...colour);
  const colours = look.theme === "mono" ? photoColours(backdrop) : themeColours(themeOf(look)).slice(0, 1);
  const strongest = colours.reduce((best, colour) => (range(colour) > range(best) ? colour : best));
  return `rgb(${strongest.map((v) => Math.round(v + (255 - v) * 0.5)).join(",")})`;
};

/** Makes the font of a long title smaller, down to about half its size, so the whole name can be read. */
const shrink = (ctx: Ctx, text: string, max: number) => {
  const ratio = clamp(max / ctx.measureText(text).width, 0.55, 1);
  ctx.font = ctx.font.replace(/([\d.]+)px/, (_, size: string) => `${Number(size) * ratio}px`);
};

const toBar = (ctx: Ctx, settings: Settings) => {
  const { x, bar, barSize } = placeOf(settings);
  ctx.translate(x - (BAR.w * barSize) / 2, bar - (BAR.h * barSize) / 2);
  ctx.scale(barSize, barSize);
};

/** Fills a rectangle with the photo; the caller clips. */
const cover = (
  ctx: Ctx,
  photo: Scene["photo"],
  crop: Settings["photo"],
  x: number,
  y: number,
  w: number,
  h: number,
) => {
  const zoom = Math.max(w / photo.width, h / photo.height) * crop.zoom;
  const pw = photo.width * zoom;
  const ph = photo.height * zoom;
  ctx.fillStyle = "#000";
  ctx.fillRect(x, y, w, h);
  ctx.drawImage(photo, x + (w - pw) * crop.x, y + (h - ph) * crop.y, pw, ph);
};

/** Player buttons: only for show, as in a real player. */
const icons = (ctx: Ctx) => {
  const y = BAR.h / 2;
  ctx.save();
  ctx.fillStyle = "#fff";
  ctx.strokeStyle = "#fff";
  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  // previous and next
  ctx.lineWidth = 4;
  for (const [x, dir] of [
    [94, -1],
    [334, 1],
  ]) {
    for (const start of [-23, 1]) {
      const back = x + dir * start;
      ctx.beginPath();
      ctx.moveTo(back, y - 14);
      ctx.lineTo(back + dir * 21, y);
      ctx.lineTo(back, y + 14);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }
  // "pause", because the video is playing
  for (const x of [200, 218]) {
    box(ctx, x, y - 20, 11, 40, 3);
    ctx.fill();
  }
  // more
  for (const x of [840, 851, 862]) {
    ctx.beginPath();
    ctx.arc(x, y, 3.2, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.lineWidth = 3.4;
  // lyrics
  ctx.beginPath();
  ctx.moveTo(962, y + 13);
  ctx.lineTo(960, y + 13);
  ctx.quadraticCurveTo(953, y + 13, 953, y + 6);
  ctx.lineTo(953, y - 12);
  ctx.quadraticCurveTo(953, y - 19, 960, y - 19);
  ctx.lineTo(988, y - 19);
  ctx.quadraticCurveTo(995, y - 19, 995, y - 12);
  ctx.lineTo(995, y + 6);
  ctx.quadraticCurveTo(995, y + 13, 988, y + 13);
  ctx.lineTo(974, y + 13);
  ctx.lineTo(962, y + 22);
  ctx.closePath();
  ctx.stroke();
  for (const x of [967, 981]) {
    ctx.beginPath();
    ctx.arc(x, y - 5, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x + 2.5, y - 4);
    ctx.quadraticCurveTo(x + 2.5, y + 2, x - 2, y + 4);
    ctx.stroke();
  }
  // song list
  for (const row of [-14, 0, 14]) {
    ctx.beginPath();
    ctx.arc(1066, y + row, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(1078, y + row);
    ctx.lineTo(1106, y + row);
    ctx.stroke();
  }
  // sound
  ctx.beginPath();
  ctx.moveTo(1176, y - 7);
  ctx.lineTo(1184, y - 7);
  ctx.lineTo(1195, y - 16);
  ctx.lineTo(1195, y + 16);
  ctx.lineTo(1184, y + 7);
  ctx.lineTo(1176, y + 7);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  for (const r of [9, 17, 25]) {
    ctx.beginPath();
    ctx.arc(1195, y, r, -0.75, 0.75);
    ctx.stroke();
  }
  ctx.restore();
};
