import { BANDS, FPS, clock } from "./audio";
import { type Theme, isCardRow, themeOf } from "./themes";
import type { Settings, Song } from "../types";
import { drawPosterEqualiser, drawPosterStatic, posterSpectrum } from "./templates/PosterList";
import {
  CARD_SPECTRUM,
  drawCardBackground,
  drawCardEqualiser,
  drawCardLive,
  drawCardStatic,
} from "./templates/PlayerCard";
import { CoverFlow } from "./templates/CoverFlow";
import { type Ctx, blur, box, canvas, clamp, ellipsis, family, isKhmer, spaced, white } from "../utils/draw";

/**
 * Draws one frame of the video on a canvas. The preview and the export use this
 * same class, so what you see is what you get. Sizes are in 1080p pixels.
 */

const PANEL_W = 930;
const INSET = 32;

/** Repeatable random number for particle `i`. */
const rnd = (i: number, salt: number) => {
  const x = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453;
  return x - Math.floor(x);
};

type Picture = CanvasImageSource & { width: number; height: number };
/** `photo` is the background; `photos` holds a different one for songs that have their own, by song id. */
export type Scene = {
  settings: Settings;
  songs: Song[];
  photo: Picture;
  photos?: Record<string, Picture>;
  /** First frame of a short: it opens on its own song, without the move from the song before. */
  opening?: number;
};

export const sizeOf = (settings: Settings) =>
  settings.layout === "portrait" ? { w: 1080, h: 1920 } : { w: 1920, h: 1080 };

export const totalFrames = (songs: Song[]) => songs.reduce((sum, song) => sum + song.frames, 0);

export const songAt = (songs: Song[], frame: number) => {
  let from = 0;
  for (let i = 0; i < songs.length; i++) {
    if (frame < from + songs[i].frames || i === songs.length - 1) return { index: i, from };
    from += songs[i].frames;
  }
  return { index: 0, from: 0 };
};

export class Renderer {
  private base?: { key: unknown[]; image: HTMLCanvasElement; soft: HTMLCanvasElement };
  private overlay?: { key: unknown[]; image: HTMLCanvasElement };
  private sprite?: HTMLCanvasElement;
  private coverFlow = new CoverFlow();

  constructor(
    readonly canvas: HTMLCanvasElement,
    /** Output pixels per 1080p pixel: 1 = 1080p, 2/3 = 720p. */
    readonly scale: number,
  ) {}

  private resolved?: { from: Settings; song?: Song; out: Settings };

  /** The settings for all songs, with the song's own text and style on top. The same object while nothing changes. */
  private resolve(settings: Settings, song?: Song): Settings {
    if (!song?.look && !song?.words) return settings;
    const last = this.resolved;
    if (last && last.from === settings && last.song?.look === song.look && last.song?.words === song.words) {
      return last.out;
    }
    const out = { ...settings, look: { ...settings.look, ...song.look }, words: { ...settings.words, ...song.words } };
    this.resolved = { from: settings, song, out };
    return out;
  }

  draw(whole: Scene, frame: number) {
    const { songs } = whole;
    const { index, from } = songAt(songs, frame);
    const settings = this.resolve(whole.settings, songs[index]);
    const scene = settings === whole.settings ? whole : { ...whole, settings };
    const { w, h } = sizeOf(settings);
    const width = Math.round(w * this.scale);
    const height = Math.round(h * this.scale);
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    const ctx = this.canvas.getContext("2d", { alpha: false })!;
    const theme = themeOf(settings.look);
    const t = frame / FPS;
    const place = this.place(settings, songs.length);
    const cover = isCardRow(settings.look);
    const change =
      index === 0 || (whole.opening ?? -1) >= from
        ? 1
        : 1 - (1 - clamp((frame - from) / FPS / (cover ? 0.9 : 0.5))) ** 3;

    // The player card template is 16:9 only; a 9:16 video keeps the classic layout.
    const card = settings.look.design === "card" && settings.layout === "landscape";
    const poster = settings.look.design === "poster" && settings.layout === "landscape";
    const inSong = songs.length ? Math.min(frame - from, songs[index].frames - 1) : 0;
    const flow = { scene, shared: whole.settings, index, change, theme, w, h, scale: this.scale, local: inSong, t };
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (cover) {
      ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
      this.coverFlow.drawBackground(ctx, flow);
    } else if (card) {
      ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
      drawCardBackground(ctx, this.photoLayer(scene, w, h, index).soft, w, h);
    } else {
      ctx.drawImage(this.photoLayer(scene, w, h, index).image, 0, 0);
    }
    ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    if (settings.look.dust) this.dust(ctx, w, h, t, 1);

    const key = [settings, songs, scene.photo, scene.photos, index, change];
    if (!this.overlay || key.some((value, i) => value !== this.overlay!.key[i])) {
      const image =
        this.overlay?.image.width === width && this.overlay.image.height === height
          ? this.overlay.image
          : canvas(width, height);
      const paint = image.getContext("2d")!;
      paint.setTransform(1, 0, 0, 1, 0, 0);
      paint.clearRect(0, 0, width, height);
      paint.setTransform(this.scale, 0, 0, this.scale, 0, 0);
      if (cover) this.coverFlow.drawStatic(paint, flow);
      else if (card) {
        const { soft } = this.photoLayer(scene, w, h, index);
        drawCardStatic(paint, { scene, index, change, soft, theme, w, h });
      } else if (poster) drawPosterStatic(paint, { scene, index, change, theme, w, h });
      else this.panel(paint, scene, place, theme, index, change, w, h);
      this.overlay = { key, image };
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.overlay.image, 0, 0);
    ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);

    if (cover) {
      if (songs.length) this.coverFlow.drawLive(ctx, flow);
      return;
    }
    if (card) {
      if (songs.length) {
        const local = Math.min(frame - from, songs[index].frames - 1);
        drawCardLive(ctx, { song: songs[index], local, theme, font: family(settings.look.khmerFont) });
        drawCardEqualiser(ctx, songs.length, index, change, t);
        // The same music spectrum as the classic layout (bars, wave or dots), made smaller.
        const { x, width, mid, scale } = CARD_SPECTRUM;
        ctx.save();
        ctx.translate(x, mid);
        ctx.scale(scale, scale);
        const levels = songs[index].levels.subarray(local * BANDS, (local + 1) * BANDS);
        this.spectrum(ctx, levels, { x: 0, width: width / scale, mid: 0 }, theme, settings);
        ctx.restore();
      }
      return;
    }
    if (poster) {
      if (songs.length) {
        const local = Math.min(frame - from, songs[index].frames - 1);
        drawPosterEqualiser(ctx, { w, side: settings.look.side, count: songs.length, index, change, t, theme });
        const { x, width, mid, scale } = posterSpectrum(settings.look.side);
        ctx.save();
        ctx.translate(x, mid);
        ctx.scale(scale, scale);
        const levels = songs[index].levels.subarray(local * BANDS, (local + 1) * BANDS);
        this.spectrum(ctx, levels, { x: 0, width: width / scale, mid: 0 }, theme, settings);
        ctx.restore();
      }
      return;
    }

    if (settings.look.dust && settings.look.panel === "glass") {
      // Lights drifting behind the glass
      ctx.save();
      box(ctx, place.x, place.panelY, PANEL_W, place.panelH, 30);
      ctx.clip();
      this.dust(ctx, w, h, t, 0.4, true);
      ctx.restore();
    }
    if (songs.length) {
      this.equaliser(ctx, place, index, change, t);
      const local = Math.min(frame - from, songs[index].frames - 1);
      this.spectrum(
        ctx,
        songs[index].levels.subarray(local * BANDS, (local + 1) * BANDS),
        { x: place.x, width: PANEL_W, mid: place.barsY },
        theme,
        settings,
      );
    }
  }

  /** Positions of every block. Rows shrink for long lists; past the minimum the list scrolls. */
  private place(settings: Settings, count: number) {
    const portrait = settings.layout === "portrait";
    const { w, h } = sizeOf(settings);
    const { words, look } = settings;
    const listH = portrait ? 720 : 560;
    const rowH = clamp(listH / Math.max(1, count), portrait ? 66 : 54, portrait ? 80 : 70);
    const visible = Math.max(1, Math.min(count, Math.floor(listH / rowH + 0.001)));
    const eyebrowH = words.eyebrow ? (isKhmer(words.eyebrow) ? 30 : 17) : 0;
    const titleH = words.title ? (isKhmer(words.title) ? 116 : 95) : 0;
    const subtitleH = words.subtitle ? 32 : 0;
    const panelH = 78 + rowH * visible + 38;
    const total = eyebrowH + titleH + subtitleH + 30 + panelH + 56 + 132;
    const y = portrait ? h - 330 - total : (h - total) / 2;
    const panelY = y + eyebrowH + titleH + subtitleH + 30;
    return {
      x: portrait ? (w - PANEL_W) / 2 : look.side === "left" ? 110 : w - PANEL_W - 110,
      y,
      eyebrowH,
      titleH,
      panelY,
      panelH,
      rowsY: panelY + 78,
      rowH,
      visible,
      count,
      labelY: panelY + panelH + 40,
      barsY: panelY + panelH + 56 + 66,
    };
  }

  private scroll(place: ReturnType<Renderer["place"]>, index: number, change: number) {
    const at = (i: number) => clamp(i - 2, 0, place.count - place.visible);
    return (at(Math.max(0, index - 1)) * (1 - change) + at(index) * change) * place.rowH;
  }

  private photoLayer(scene: Scene, w: number, h: number, index: number) {
    const { settings } = scene;
    const photo = (scene.songs[index] && scene.photos?.[scene.songs[index].id]) || scene.photo;
    const { look, layout } = settings;
    const song = scene.songs[index];
    const frame = song?.frame ?? settings.photo;
    const dim = song?.dim ?? look.dim;
    const key = [photo, frame, dim, look.side, layout, this.scale];
    if (this.base && key.every((value, i) => value === this.base!.key[i])) return this.base;

    const image = canvas(w * this.scale, h * this.scale);
    const ctx = image.getContext("2d", { alpha: false })!;
    ctx.imageSmoothingQuality = "high";
    ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    const zoom = Math.max(w / photo.width, h / photo.height) * frame.zoom;
    const pw = photo.width * zoom;
    const ph = photo.height * zoom;
    ctx.fillStyle = "#04080e";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(photo, (w - pw) * frame.x, (h - ph) * frame.y, pw, ph);
    ctx.fillStyle = `rgba(0,0,0,${dim})`;
    ctx.fillRect(0, 0, w, h);
    // Darker behind the text, so bright photos stay readable.
    const shade =
      layout === "portrait"
        ? ctx.createLinearGradient(0, 0, 0, h)
        : look.side === "left"
          ? ctx.createLinearGradient(w, 0, 0, 0)
          : ctx.createLinearGradient(0, 0, w, 0);
    shade.addColorStop(0.25, "rgba(2,8,16,0)");
    shade.addColorStop(0.62, "rgba(2,8,16,0.3)");
    shade.addColorStop(1, "rgba(2,8,16,0.36)");
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, w, h);

    const half = canvas(w / 4, h / 4);
    half.getContext("2d")!.drawImage(image, 0, 0, half.width, half.height);
    const soft = canvas(w / 12, h / 12);
    soft.getContext("2d", { willReadFrequently: true })!.drawImage(half, 0, 0, soft.width, soft.height);
    blur(soft, 1);
    this.base = { key, image, soft };
    return this.base;
  }

  private panel(
    ctx: Ctx,
    scene: Scene,
    place: ReturnType<Renderer["place"]>,
    theme: Theme,
    index: number,
    change: number,
    w: number,
    h: number,
  ) {
    const { settings, songs } = scene;
    const { words, look } = settings;
    const font = family(look.khmerFont);
    const { x, panelY, panelH } = place;
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";

    // Heading
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.45)";
    ctx.shadowBlur = 18 * this.scale;
    ctx.shadowOffsetY = 2 * this.scale;
    let y = place.y;
    if (words.eyebrow) {
      ctx.fillStyle = white(0.8);
      ctx.font = `500 ${isKhmer(words.eyebrow) ? 19 : 14}px ${font}`;
      spaced(ctx, words.eyebrow, x + 8, y + place.eyebrowH / 2, 3.9);
      y += place.eyebrowH;
    }
    if (words.title) {
      ctx.fillStyle = "#fff";
      ctx.font = `700 72px ${font}`;
      const size = Math.min(72, (72 * (PANEL_W - 24)) / ctx.measureText(words.title).width);
      ctx.font = `700 ${size}px ${font}`;
      ctx.fillText(words.title, x + 8, y + place.titleH / 2 + 2);
      y += place.titleH;
    }
    if (words.subtitle) {
      ctx.fillStyle = white(0.8);
      ctx.font = `500 23px ${font}`;
      ctx.fillText(ellipsis(ctx, words.subtitle, PANEL_W - 16), x + 8, y + 16);
    }
    ctx.restore();

    // Panel
    if (look.panel !== "clear") {
      ctx.save();
      ctx.shadowColor = "rgba(0,0,0,0.38)";
      ctx.shadowBlur = 70 * this.scale;
      ctx.shadowOffsetY = 26 * this.scale;
      ctx.fillStyle = "#0a1219";
      box(ctx, x, panelY, PANEL_W, panelH, 30);
      ctx.fill();
      ctx.restore();
      ctx.save();
      box(ctx, x, panelY, PANEL_W, panelH, 30);
      ctx.clip();
      if (look.panel === "glass") {
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(this.photoLayer(scene, w, h, index).soft, 0, 0, w, h);
        const sheen = ctx.createLinearGradient(x, panelY, x + PANEL_W, panelY + panelH);
        sheen.addColorStop(0, white(0.13));
        sheen.addColorStop(0.45, white(0.06));
        sheen.addColorStop(1, "rgba(8,20,34,0.22)");
        ctx.fillStyle = sheen;
      } else {
        ctx.fillStyle = "rgba(255,255,255,0.05)";
      }
      ctx.fillRect(x, panelY, PANEL_W, panelH);
      ctx.restore();
      ctx.strokeStyle = white(look.panel === "glass" ? 0.24 : 0.14);
      ctx.lineWidth = 1.5;
      box(ctx, x + 0.75, panelY + 0.75, PANEL_W - 1.5, panelH - 1.5, 29.5);
      ctx.stroke();
    }

    // List header
    const left = x + INSET;
    const right = x + PANEL_W - INSET;
    ctx.fillStyle = white(0.82);
    ctx.font = `700 ${isKhmer(words.listLabel) ? 18 : 13}px ${font}`;
    spaced(ctx, words.listLabel, left + 14, panelY + 34, 3.6);
    ctx.font = `500 14.5px ${font}`;
    ctx.textAlign = "right";
    ctx.fillText(
      `${songs.length} ${songs.length === 1 ? "Track" : "Tracks"} • ${clock(totalFrames(songs) / FPS)}`,
      right - 14,
      panelY + 34,
    );
    ctx.textAlign = "left";
    ctx.fillStyle = white(0.12);
    ctx.fillRect(left, panelY + 55, right - left, 1.5);

    // Rows
    const { rowsY, rowH, visible } = place;
    const boxH = rowH * 0.88;
    ctx.save();
    ctx.beginPath();
    ctx.rect(left - 2, rowsY - 1, right - left + 4, rowH * visible + 1);
    ctx.clip();
    const offset = this.scroll(place, index, change);
    songs.forEach((song, i) => {
      const top = rowsY + i * rowH - offset;
      if (top > rowsY + rowH * visible || top + rowH < rowsY) return;
      const on = i === index ? change : i === index - 1 ? 1 - change : 0;
      const mid = top + boxH / 2;
      ctx.fillStyle = white(0.035);
      box(ctx, left, top, right - left, boxH, 17);
      ctx.fill();
      if (on > 0) {
        ctx.globalAlpha = on;
        const fill = ctx.createLinearGradient(left, 0, right, 0);
        fill.addColorStop(0, theme.from);
        fill.addColorStop(1, theme.to);
        ctx.fillStyle = fill;
        box(ctx, left, top, right - left, boxH, 17);
        ctx.fill();
        ctx.strokeStyle = white(0.42);
        ctx.lineWidth = 1.5;
        box(ctx, left + 0.75, top + 0.75, right - left - 1.5, boxH - 1.5, 16.5);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      ctx.fillStyle = white(0.62 * (1 - on));
      ctx.font = `500 16.5px ${font}`;
      spaced(ctx, String(i + 1).padStart(2, "0"), left + 28, mid + 1, 1);

      ctx.fillStyle = white(0.72 + 0.28 * on);
      ctx.font = `${on > 0.5 ? 700 : 500} 16.5px ${font}`;
      ctx.textAlign = "right";
      const time = clock(song.frames / FPS);
      ctx.fillText(time, right - 23, mid + 1);
      let end = right - 23 - ctx.measureText(time).width - 18;
      ctx.textAlign = "left";

      if (on > 0 && words.nowPlaying) {
        ctx.globalAlpha = on;
        const khmer = isKhmer(words.nowPlaying);
        ctx.font = `${khmer ? 700 : 900} ${khmer ? 14 : 11}px ${font}`;
        const gap = khmer ? 0 : 1.7;
        const text = khmer
          ? ctx.measureText(words.nowPlaying).width
          : [...words.nowPlaying].reduce((sum, ch) => sum + ctx.measureText(ch).width + gap, -gap);
        ctx.fillStyle = white(0.24);
        box(ctx, end - text - 28, mid - 13, text + 28, 26, 13);
        ctx.fill();
        ctx.strokeStyle = white(0.3);
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = "#fff";
        spaced(ctx, words.nowPlaying, end - text - 14, mid + 1, gap);
        ctx.globalAlpha = 1;
        end -= text + 44;
      }
      ctx.fillStyle = "#fff";
      ctx.font = `${on > 0.5 ? 700 : 500} ${Math.min(31, rowH * 0.39)}px ${font}`;
      ctx.fillText(ellipsis(ctx, song.title, end - left - 78), left + 78, mid + 1);
    });
    ctx.restore();

    // Labels above the spectrum
    ctx.fillStyle = white(0.68);
    ctx.font = `700 ${isKhmer(words.spectrumLabel) ? 19 : 13}px ${font}`;
    spaced(ctx, words.spectrumLabel, x + 6, place.labelY, 2.7);
    ctx.font = `700 ${isKhmer(words.qualityLabel) ? 19 : 13}px ${font}`;
    spaced(ctx, words.qualityLabel, x + PANEL_W - 6, place.labelY, 2.7, true);
  }

  /** Small moving bars that replace the number of the current song. */
  private equaliser(ctx: Ctx, place: ReturnType<Renderer["place"]>, index: number, change: number, t: number) {
    const mid = place.rowsY + index * place.rowH - this.scroll(place, index, change) + place.rowH * 0.44;
    ctx.fillStyle = white(change);
    for (let i = 0; i < 3; i++) {
      const height = 6 + 13 * Math.abs(Math.sin(t * (3.1 + i * 0.7) + i * 1.3));
      box(ctx, place.x + INSET + 28 + i * 7.5, mid + 10 - height, 4.5, height, 1.5);
      ctx.fill();
    }
  }

  private spectrum(
    ctx: Ctx,
    levels: Uint8Array,
    area: { x: number; width: number; mid: number },
    theme: Theme,
    settings: Settings,
  ) {
    const bars = BANDS * 2;
    const x0 = area.x + 7;
    const step = (area.width - 14 - 7) / (bars - 1);
    const mid = area.mid;
    // Bass in the middle, treble at both ends.
    const height = (i: number) => 18 + 90 * ((levels[i < BANDS ? BANDS - 1 - i : i - BANDS] ?? 0) / 255);
    const paint = (top: number, bottom: number) => {
      const fill = ctx.createLinearGradient(0, top, 0, bottom);
      fill.addColorStop(0, theme.glow);
      fill.addColorStop(0.5, theme.bar);
      fill.addColorStop(1, theme.glow);
      return fill;
    };

    if (settings.look.spectrum === "wave") {
      ctx.beginPath();
      const point = (i: number, sign: number) => [x0 + 3.5 + i * step, mid + (sign * (height(i) - 14)) / 2] as const;
      ctx.moveTo(...point(0, -1));
      for (const sign of [-1, 1])
        for (let n = 1; n < bars; n++) {
          const i = sign < 0 ? n : bars - 1 - n;
          const [px, py] = point(sign < 0 ? i - 1 : i + 1, sign);
          const [qx, qy] = point(i, sign);
          if (n === 1 && sign > 0) ctx.lineTo(px, py);
          ctx.quadraticCurveTo(px, py, (px + qx) / 2, (py + qy) / 2);
        }
      ctx.closePath();
      ctx.globalAlpha = 0.2;
      ctx.strokeStyle = theme.glow;
      ctx.lineWidth = 9;
      ctx.lineJoin = "round";
      ctx.stroke();
      ctx.globalAlpha = 0.92;
      ctx.fillStyle = paint(mid - 50, mid + 50);
      ctx.fill();
      ctx.globalAlpha = 1;
      return;
    }

    for (let i = 0; i < bars; i++) {
      const h = height(i);
      const x = x0 + i * step;
      if (settings.look.spectrum === "dots") {
        const dots = Math.max(1, Math.round(h / 11));
        for (let d = 0; d < dots; d++) {
          const away = Math.abs(d - (dots - 1) / 2) / 5;
          ctx.globalAlpha = 1 - away * 0.65;
          ctx.fillStyle = away < 0.25 ? theme.bar : theme.glow;
          ctx.beginPath();
          ctx.arc(x + 3.5, mid + (d - (dots - 1) / 2) * 11, 3.6, 0, Math.PI * 2);
          ctx.fill();
        }
        continue;
      }
      ctx.globalAlpha = 0.16;
      ctx.fillStyle = theme.glow;
      box(ctx, x - 3, mid - h / 2 - 3, 13, h + 6, 6);
      ctx.fill();
      ctx.globalAlpha = 0.92;
      ctx.fillStyle = paint(mid - h / 2, mid + h / 2);
      box(ctx, x, mid - h / 2, 7, h, 3.5);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  /** Fine dust and large soft lights, drifting upwards. */
  private dust(ctx: Ctx, w: number, h: number, t: number, strength: number, lightsOnly = false) {
    if (!this.sprite) {
      this.sprite = canvas(96, 96);
      const s = this.sprite.getContext("2d")!;
      const g = s.createRadialGradient(48, 48, 0, 48, 48, 48);
      g.addColorStop(0, "rgba(205,222,238,1)");
      g.addColorStop(0.55, "rgba(205,222,238,0.62)");
      g.addColorStop(1, "rgba(205,222,238,0)");
      s.fillStyle = g;
      s.fillRect(0, 0, 96, 96);
    }
    for (let i = 0; i < (lightsOnly ? 16 : 62); i++) {
      const light = i < 16;
      const r = light ? 16 + rnd(i, 1) * 16 : 2 + rnd(i, 1) * 2.2;
      const speed = light ? 26 + rnd(i, 2) * 22 : 45 + rnd(i, 2) * 45;
      const span = h + 120;
      const y = h + 60 - ((rnd(i, 3) * span + t * speed) % span);
      const x = rnd(i, 4) * w + Math.sin(t * 0.5 + i) * (light ? 16 : 8);
      const twinkle = 0.75 + 0.25 * Math.sin(t * (0.8 + rnd(i, 5)) + i * 2);
      ctx.globalAlpha = (light ? 0.09 + rnd(i, 6) * 0.12 : 0.25 + rnd(i, 6) * 0.35) * twinkle * strength;
      ctx.drawImage(this.sprite, x - r, y - r, r * 2, r * 2);
    }
    ctx.globalAlpha = 1;
  }
}
