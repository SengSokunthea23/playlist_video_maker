import { DESIGN_SCALE, drawElements, elementsMotion, fillShape } from "./elements";
import { drawGlow } from "./glow";
import { type Clip, clipFor } from "./clips";
import { OWN_TINT, type Shape, applyCamera, beatAt, shapePicture } from "./motion";
import { BANDS, FPS, clock } from "./audio";
import { MOTION, type Theme, isCardRow, themeOf, elementsOf } from "./themes";
import type { Look, Settings, Song } from "../types";
import { drawPosterEqualiser, drawPosterStatic, posterSpectrum } from "./templates/PosterList";
import {
  CARD,
  CARD_SPECTRUM,
  drawCardBackground,
  drawCardEqualiser,
  drawCardLive,
  drawCardStatic,
} from "./templates/PlayerCard";
import { CoverFlow } from "./templates/CoverFlow";
import { drawFocusBackground, drawFocusLive, drawFocusStatic } from "./templates/FocusList";
import { drawBeastBackground, drawBeastLive } from "./templates/Beast";
import type { OverlayClip } from "./overlay";
import { drawHustleBackground, drawHustleLive } from "./templates/Hustle";
import { drawPhonkBackground, drawPhonkLive, drawPhonkStatic } from "./templates/PhonkCover";
import { drawGlassBackground, drawGlassLive, drawGlassStatic } from "./templates/GlassList";
import {
  PLAY_SPECTRUM,
  PLAY_TALL_SPECTRUM,
  drawAlbumBackground,
  drawAlbumLive,
  drawAlbumStatic,
  drawPeaks,
  drawPlayBackground,
  drawPlayEqualiser,
  layoutPlay,
  applyMotion,
  motionAt,
  motionKey,
  playPhoto,
  drawPlayStatic,
  drawPlayTallBackground,
  drawPlayTallStatic,
} from "./templates/PlayCard";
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
  /** Play Card: a picture behind the playing song in the list. */
  band?: Picture;
  /** Play Card: songs' own pictures behind their playing row, by song id, in place of `band`. */
  bands?: Record<string, Picture>;
  /** Play Card: the background's own picture; without it the photo, blurred, is the background. */
  backdrop?: Picture;
  /** Play Card: songs' own background pictures, by song id, in place of the template's. */
  backdrops?: Record<string, Picture>;
  /** Play Card: the picture of the panel's image fill. */
  panelPicture?: Picture;
  /** First frame of a short: it opens on its own song, without the move from the song before. */
  opening?: number;
  /** Pictures of the image elements you put on the video, by element id. */
  pictures?: Record<string, Picture>;
  /** Hustle: the opened overlay videos, by their id. */
  overlays?: Record<string, OverlayClip>;
  /** A still picture of the design (the thumbnail): every song in the list, none of them playing. */
  still?: boolean;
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
  private back?: { key: unknown[]; image: HTMLCanvasElement };
  private overlay?: { key: unknown[]; image: HTMLCanvasElement };
  private sprites = new Map<string, HTMLCanvasElement>();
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

  private behind: { key: unknown[]; image: HTMLCanvasElement } | null = null;
  /** The elements set behind the words, drawn once into a picture of the canvas's size. */
  private behindLayer(scene: Scene, settings: Settings, width: number, height: number, t: number, total: number) {
    const elements = elementsOf(settings.look).filter(
      (e) => e.behind && e.layout === settings.layout && e.id !== settings.look.motionMask?.id,
    );
    if (!elements.length) return null;
    // A blend mode mixes with the background itself, so these are drawn straight onto it.
    if (elements.some((e) => e.blend)) {
      drawElements(
        this.canvas.getContext("2d", { alpha: false })!,
        elements,
        settings.layout,
        scene.pictures,
        this.scale,
        family(settings.look.khmerFont),
        true,
        t,
        total,
      );
      return null;
    }
    // Drawn again only while a clip moves one of them.
    const moving = elementsMotion(elements, t, total);
    const key = [elements, scene.pictures, width, height, settings.look.khmerFont, this.scale, moving];
    if (this.behind && key.every((v, i) => v === this.behind!.key[i]) && this.behind.key.length === key.length)
      return this.behind.image;
    const image = document.createElement("canvas");
    image.width = width;
    image.height = height;
    drawElements(
      image.getContext("2d")!,
      elements,
      settings.layout,
      scene.pictures,
      this.scale,
      family(settings.look.khmerFont),
      true,
      t,
      total,
    );
    this.behind = { key, image };
    return image;
  }

  /** One frame of the video: the template, then the elements you drew, on top of everything. */
  draw(whole: Scene, frame: number) {
    this.drawScene(whole, frame);
    const { index } = songAt(whole.songs, frame);
    const settings = this.resolve(whole.settings, whole.songs[index]);
    // A shape used as the lights' mask is not drawn, as a mask in a design tool.
    const elements = elementsOf(settings.look).filter((e) => e.id !== settings.look.motionMask?.id);
    if (!elements.some((e) => !e.behind)) return;
    const ctx = this.canvas.getContext("2d", { alpha: false })!;
    const total = whole.songs.reduce((sum, s) => sum + s.frames, 0) / FPS;
    drawElements(
      ctx,
      elements,
      settings.layout,
      whole.pictures,
      this.scale,
      family(settings.look.khmerFont),
      false,
      frame / FPS,
      total,
    );
  }

  private drawScene(whole: Scene, frame: number) {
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
    // A still picture shows no song playing: on the first song, before the list moves to it.
    const change =
      whole.still && !cover
        ? 0
        : index === 0 || (whole.opening ?? -1) >= from
          ? 1
          : 1 - (1 - clamp((frame - from) / FPS / (cover ? 0.9 : 0.5))) ** 3;

    // The player card template is 16:9 only; a 9:16 video keeps the classic layout.
    const card = settings.look.design === "card" && settings.layout === "landscape";
    const poster = settings.look.design === "poster" && settings.layout === "landscape";
    const focus = settings.look.design === "focus" && settings.layout === "landscape";
    const glassy = settings.look.design === "glass" && settings.layout === "landscape";
    // Phonk: one card in the middle, in 16:9 and in 9:16.
    const phonk = settings.look.design === "phonk";
    const beast = settings.look.design === "beast";
    const hustle = settings.look.design === "hustle";
    // Play Card has its own 9:16 layout: one song card.
    const play = settings.look.design === "play" && settings.layout === "landscape";
    const playTall = settings.look.design === "play" && settings.layout === "portrait";
    // Its other 9:16 style: an album poster.
    const album = playTall && (settings.look.tall ?? "album") === "album";
    const inSong = songs.length ? Math.min(Math.floor(frame - from), songs[index].frames - 1) : 0;
    // Layers with clips on the timeline come, go and move as their clips say.
    const total = songs.reduce((sum, s) => sum + s.frames, 0) / FPS;
    const clip = clipFor(settings.look, t, total);
    const whole_ = { x: 0, y: 0, w, h };
    const { look } = settings;
    const beat = look.camera?.move === "beat" || look.motion?.beat ? beatAt(songs[index], frame - from) : 0;
    // The camera moves the background alone; a still picture has it as it is.
    const camera = (rect: typeof whole_) => !whole.still && applyCamera(ctx, look.camera, rect, t, beat);
    const moved: Clip = (c, layer, rect, draw) =>
      clip(c, layer, rect, () => {
        if (layer === "photo") camera(rect);
        draw();
      });
    const flow = {
      scene,
      shared: whole.settings,
      index,
      change,
      theme,
      w,
      h,
      scale: this.scale,
      local: inSong,
      t,
      clip,
    };
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (cover) {
      ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
      this.coverFlow.drawBackground(ctx, flow);
    } else if (play || playTall) {
      ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
      const soft = play ? this.playBack(scene, w, h, index) : this.photoLayer(scene, w, h, index).soft;
      camera(whole_);
      if (play) drawPlayBackground(ctx, soft);
      else if (album) drawAlbumBackground(ctx, soft);
      else drawPlayTallBackground(ctx, soft);
    } else if (phonk) {
      ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
      drawPhonkBackground(ctx, scene, index, frame - from, clip);
    } else if (beast) {
      ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
      drawBeastBackground(ctx, scene, index, frame - from, clip);
    } else if (hustle) {
      ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
      drawHustleBackground(ctx, { scene, index, t, change, local: frame - from, clip });
    } else if (focus) {
      ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
      drawFocusBackground(ctx, scene, index, moved);
    } else if (glassy) {
      ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
      drawGlassBackground(ctx, scene, index, moved);
    } else if (card) {
      ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
      camera(whole_);
      drawCardBackground(ctx, this.photoLayer(scene, w, h, index).soft, w, h);
    } else {
      camera({ x: 0, y: 0, w: width, h: height });
      ctx.drawImage(this.photoLayer(scene, w, h, index).image, 0, 0);
    }
    ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    // Elements set behind the words: over the background, kept as one picture while they stay the same.
    const behind = this.behindLayer(scene, settings, width, height, t, total);
    if (behind) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(behind, 0, 0);
      ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    }
    if (settings.look.dust) this.maskedDust(ctx, settings, w, h, t, theme, beat);

    // Beast moves all of it with the music, so nothing of it is kept in the overlay.
    if (beast) {
      drawBeastLive(ctx, { scene, index, t, change, local: frame - from, clip });
      return;
    }
    // Hustle keeps its own pictures: only the background changes, and the cut-out stays as it is.
    if (hustle) {
      drawHustleLive(ctx, { scene, index, t, change, local: frame - from, clip });
      return;
    }

    // The overlay is drawn again while a layer with a clip on the timeline moves.
    const key = [
      settings,
      songs,
      scene.photo,
      scene.photos,
      scene.band,
      scene.bands,
      scene.backdrop,
      scene.backdrops,
      scene.panelPicture,
      index,
      change,
      motionKey(settings.look, t, total),
    ];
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
        drawCardStatic(paint, { scene, index, change, soft, theme, w, h, clip });
      } else if (play) {
        const soft = this.playBack(scene, w, h, index);
        drawPlayStatic(paint, { scene, index, change, soft, theme, time: t, total });
      } else if (album) {
        const { soft } = this.photoLayer(scene, w, h, index);
        clip(paint, "panel", whole_, () => drawAlbumStatic(paint, { scene, index, change, soft, theme }));
      } else if (playTall) {
        const { soft } = this.photoLayer(scene, w, h, index);
        clip(paint, "panel", whole_, () => drawPlayTallStatic(paint, { scene, index, change, soft, theme }));
      } else if (poster) drawPosterStatic(paint, { scene, index, change, theme, w, h, clip });
      else if (phonk) drawPhonkStatic(paint, { scene, index, change, clip });
      else if (focus) drawFocusStatic(paint, { scene, index, change, clip });
      else if (glassy) drawGlassStatic(paint, { scene, index, change, clip });
      else this.panel(paint, scene, place, theme, index, change, w, h, clip);
      this.overlay = { key, image };
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    // Phonk draws its card itself: it jumps with the music.
    if (!phonk) ctx.drawImage(this.overlay.image, 0, 0);
    ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);

    if (cover) {
      if (songs.length) clip(ctx, "panel", whole_, () => this.coverFlow.drawLive(ctx, flow));
      return;
    }
    if (card) {
      if (songs.length) {
        const local = Math.min(Math.floor(frame - from), songs[index].frames - 1);
        clip(ctx, "list", whole_, () => drawCardEqualiser(ctx, songs.length, index, change, t));
        // On the photo card: it moves with the card's clip, and with its own.
        clip(ctx, "photo", CARD, () => {
          drawCardLive(ctx, { song: songs[index], local, theme, font: family(settings.look.khmerFont) });
          // The same music spectrum as the classic layout (bars, wave or dots), made smaller.
          const { x, width, mid, scale } = CARD_SPECTRUM;
          clip(ctx, "spectrum", { x, y: mid - 60, w: width, h: 120 }, () => {
            ctx.translate(x, mid);
            ctx.scale(scale, scale);
            const levels = songs[index].levels.subarray(local * BANDS, (local + 1) * BANDS);
            this.spectrum(ctx, levels, { x: 0, width: width / scale, mid: 0 }, theme, settings);
          });
        });
      }
      return;
    }
    if (play || playTall) {
      if (songs.length) {
        const local = Math.min(Math.floor(frame - from), songs[index].frames - 1);
        const levels = songs[index].levels.subarray(local * BANDS, (local + 1) * BANDS);
        if (album) {
          // On the poster: it moves with the poster's clip, and with its own.
          clip(ctx, "panel", whole_, () =>
            clip(ctx, "spectrum", whole_, () =>
              drawAlbumLive(ctx, {
                levels,
                local,
                frames: songs[index].frames,
                font: family(settings.look.khmerFont),
                theme,
              }),
            ),
          );
          return;
        }
        if (play)
          drawPlayEqualiser(
            ctx,
            settings.look,
            songs.length,
            index,
            change,
            levels,
            local,
            songs[index].frames,
            family(settings.look.khmerFont),
            theme,
            t,
            total,
          );
        // The layers panel can hide the spectrum, or the photo card it is on.
        if (play && settings.look.hidden?.some((l) => l === "spectrum" || l === "photo")) return;
        if (play) layoutPlay(settings.look);
        const { x, width, mid, scale } = play ? PLAY_SPECTRUM : PLAY_TALL_SPECTRUM;
        if (!play) {
          // On the song card: it moves with the card's clip, and with its own.
          clip(ctx, "panel", whole_, () =>
            clip(ctx, "spectrum", { x, y: mid - 60, w: width, h: 120 }, () => {
              ctx.translate(x, mid);
              ctx.scale(scale, scale);
              this.spectrum(ctx, levels, { x: 0, width: width / scale, mid: 0 }, theme, settings);
            }),
          );
          return;
        }
        ctx.save();
        // On the photo card: it moves with the card's clip, and with its own.
        if (play) {
          const photoM = motionAt(settings.look, "photo", t, total);
          const ownM = motionAt(settings.look, "spectrum", t, total);
          if (photoM.alpha <= 0 || ownM.alpha <= 0) {
            ctx.restore();
            return;
          }
          applyMotion(ctx, photoM, playPhoto());
          applyMotion(ctx, ownM, { x, y: mid - 60, w: width, h: 120 });
        }
        ctx.translate(x, mid);
        ctx.scale(scale, scale);
        this.spectrum(ctx, levels, { x: 0, width: width / scale, mid: 0 }, theme, settings);
        ctx.restore();
      }
      return;
    }
    if (phonk) {
      // The squares of light move even before there are songs; the bars need a song's sound.
      const levels = songs.length ? songs[index].levels.subarray(inSong * BANDS, (inSong + 1) * BANDS) : undefined;
      drawPhonkLive(ctx, { scene, index, t, change, local: frame - from, levels, card: this.overlay.image, clip });
      return;
    }
    if (focus || glassy) {
      if (songs.length) {
        const progress = (frame - from) / songs[index].frames;
        const live = focus ? drawFocusLive : drawGlassLive;
        clip(ctx, "list", whole_, () => live(ctx, { scene, index, change, t, progress }));
      }
      return;
    }
    if (poster) {
      if (songs.length) {
        const local = Math.min(Math.floor(frame - from), songs[index].frames - 1);
        clip(ctx, "list", whole_, () =>
          drawPosterEqualiser(ctx, { w, side: settings.look.side, count: songs.length, index, change, t, theme }),
        );
        const { x, width, mid, scale } = posterSpectrum(settings.look.side);
        clip(ctx, "spectrum", { x, y: mid - 60, w: width, h: 120 }, () => {
          ctx.translate(x, mid);
          ctx.scale(scale, scale);
          const levels = songs[index].levels.subarray(local * BANDS, (local + 1) * BANDS);
          this.spectrum(ctx, levels, { x: 0, width: width / scale, mid: 0 }, theme, settings);
        });
      }
      return;
    }

    if (settings.look.dust && settings.look.panel === "glass") {
      // Lights drifting behind the glass
      clip(ctx, "list", { x: place.x, y: place.panelY, w: PANEL_W, h: place.panelH }, () => {
        box(ctx, place.x, place.panelY, PANEL_W, place.panelH, 30);
        ctx.clip();
        this.dust(ctx, w, h, t, 0.4, settings.look, theme, beat, true);
      });
    }
    if (songs.length) {
      clip(ctx, "list", { x: place.x, y: place.panelY, w: PANEL_W, h: place.panelH }, () =>
        this.equaliser(ctx, place, index, change, t),
      );
      const local = Math.min(Math.floor(frame - from), songs[index].frames - 1);
      clip(ctx, "spectrum", { x: place.x, y: place.barsY - 60, w: PANEL_W, h: 120 }, () =>
        this.spectrum(
          ctx,
          songs[index].levels.subarray(local * BANDS, (local + 1) * BANDS),
          { x: place.x, width: PANEL_W, mid: place.barsY },
          theme,
          settings,
        ),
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

  /**
   * Play Card's background: the photo blurred, as it always was, or, once it is a layer of its
   * own, its own picture or the photo, scaled, moved, turned and blurred as its settings say.
   * Glass in front frosts this same picture.
   */
  private playBack(scene: Scene, w: number, h: number, index: number): HTMLCanvasElement {
    const base = this.photoLayer(scene, w, h, index);
    const fit = scene.settings.look.back;
    const song = scene.songs[index];
    const own = (song && scene.backdrops?.[song.id]) || scene.backdrop;
    if (!fit && !own) return base.soft;
    const key = [base, own, fit, this.scale];
    if (this.back && key.every((value, i) => value === this.back!.key[i])) return this.back.image;
    const f = { scale: 100, scaleY: 100, uniform: true, x: 0, y: 0, rotate: 0, blur: -1, ...fit };
    const image = this.back?.image.width === w * this.scale ? this.back.image : canvas(w * this.scale, h * this.scale);
    const ctx = image.getContext("2d")!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "#04080e";
    ctx.fillRect(0, 0, image.width, image.height);
    ctx.imageSmoothingQuality = "high";
    ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    ctx.translate(w / 2 + f.x, h / 2 + f.y);
    ctx.rotate((f.rotate * Math.PI) / 180);
    ctx.scale(f.scale / 100, (f.uniform ? f.scale : f.scaleY) / 100);
    // Left to choose, the photo stays blurred as before and an own picture stays sharp.
    const blurPx = f.blur < 0 ? (own ? 0 : -1) : f.blur;
    if (blurPx > 0) ctx.filter = `blur(${blurPx * this.scale}px)`;
    if (own) {
      const z = Math.max(w / own.width, h / own.height);
      ctx.drawImage(own, (-own.width * z) / 2, (-own.height * z) / 2, own.width * z, own.height * z);
    } else ctx.drawImage(blurPx < 0 ? base.soft : base.image, -w / 2, -h / 2, w, h);
    ctx.filter = "none";
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.back = { key, image };
    return image;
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
    clip: Clip,
  ) {
    const { settings, songs } = scene;
    const { words, look } = settings;
    const font = family(look.khmerFont);
    const { x, panelY, panelH } = place;
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";

    // Heading
    clip(ctx, "title", { x, y: place.y, w: PANEL_W, h: panelY - place.y }, () => {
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
    });

    // Panel
    clip(ctx, "list", { x, y: panelY, w: PANEL_W, h: panelH }, () => {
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
    });

    // Labels above the spectrum
    clip(ctx, "spectrum", { x, y: place.labelY - 20, w: PANEL_W, h: 170 }, () => {
      ctx.fillStyle = white(0.68);
      ctx.font = `700 ${isKhmer(words.spectrumLabel) ? 19 : 13}px ${font}`;
      spaced(ctx, words.spectrumLabel, x + 6, place.labelY, 2.7);
      ctx.font = `700 ${isKhmer(words.qualityLabel) ? 19 : 13}px ${font}`;
      spaced(ctx, words.qualityLabel, x + PANEL_W - 6, place.labelY, 2.7, true);
    });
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
    if (settings.look.spectrum === "glow") {
      drawGlow(ctx, levels, area, theme);
      return;
    }
    if (settings.look.spectrum === "peaks") {
      drawPeaks(ctx, levels, { x: area.x + 8, width: area.width - 16, base: area.mid + 80, tall: 200 }, theme, 60);
      return;
    }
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

  private shapes = new Map<string, HTMLCanvasElement>();
  private shapeOf(shape: Shape, colour: string) {
    const key = `${shape} ${colour}`;
    let image = this.shapes.get(key);
    if (!image) {
      // A colour being picked passes through many others.
      if (this.shapes.size > 24) this.shapes.clear();
      image = shapePicture(shape, colour);
      this.shapes.set(key, image);
    }
    return image;
  }

  /** A soft round light in one colour, drawn once and reused. */
  private spriteOf(colour: string) {
    let sprite = this.sprites.get(colour);
    if (sprite) return sprite;
    if (this.sprites.size > 24) this.sprites.clear();
    sprite = canvas(96, 96);
    const s = sprite.getContext("2d")!;
    const n = parseInt(colour.slice(1, 7), 16);
    const rgb = `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
    const g = s.createRadialGradient(48, 48, 0, 48, 48, 48);
    g.addColorStop(0, `rgba(${rgb},1)`);
    g.addColorStop(0.55, `rgba(${rgb},0.62)`);
    g.addColorStop(1, `rgba(${rgb},0)`);
    s.fillStyle = g;
    s.fillRect(0, 0, 96, 96);
    this.sprites.set(colour, sprite);
    return sprite;
  }

  /**
   * Floating lights, in the style, amount, size, speed, colour and direction of the look.
   * `lightsOnly`: the few behind the glass panel of the classic layout.
   */
  private dustCanvas: HTMLCanvasElement | null = null;
  /**
   * The floating lights, kept inside or outside the shape chosen as their mask, if there is one:
   * drawn on a canvas of their own, then cut by the shape with an edge as soft as the mask says.
   */
  private maskedDust(ctx: Ctx, settings: Settings, w: number, h: number, t: number, theme: Theme, beat: number) {
    const mask = settings.look.motionMask;
    const shape = mask && elementsOf(settings.look).find((e) => e.id === mask.id && e.layout === settings.layout);
    if (!mask || !shape) {
      this.dust(ctx, w, h, t, 1, settings.look, theme, beat);
      return;
    }
    const off = (this.dustCanvas ??= document.createElement("canvas"));
    if (off.width !== this.canvas.width || off.height !== this.canvas.height) {
      off.width = this.canvas.width;
      off.height = this.canvas.height;
    }
    const g = off.getContext("2d")!;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, off.width, off.height);
    g.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    this.dust(g, w, h, t, 1, settings.look, theme, beat);
    g.globalAlpha = 1;
    g.globalCompositeOperation = mask.mode === "inside" ? "destination-in" : "destination-out";
    g.filter = mask.soft > 0 ? `blur(${mask.soft * DESIGN_SCALE * this.scale}px)` : "none";
    fillShape(g, shape, this.scale);
    g.filter = "none";
    g.globalCompositeOperation = "source-over";
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.drawImage(off, 0, 0);
    ctx.restore();
  }

  private dust(
    ctx: Ctx,
    w: number,
    h: number,
    t: number,
    strength: number,
    look: Look,
    theme: Theme,
    beat: number,
    lightsOnly = false,
  ) {
    const m = { ...MOTION, ...look.motion };
    const tint =
      m.colour === "theme" || (m.colour === "own" && m.style === "notes")
        ? theme.glow
        : m.colour === "warm"
          ? "#ffd08a"
          : m.colour === "custom"
            ? (m.tint ?? "#ffffff")
            : m.colour === "own" && m.style !== "notes"
              ? OWN_TINT[m.style]
              : "#cddeee";
    // On the bass they grow and shine.
    const kick = (m.beat ?? 0) * beat;
    const grow = 1 + kick * 0.7;
    const shineUp = 1 + kick * 1.1;
    const sprite = this.spriteOf(tint);
    const many = (base: number) => Math.max(1, Math.round(base * m.amount * (lightsOnly ? 0.3 : 1)));
    const up = m.direction === "up";
    /** Where particle `i` is on its way across the frame, moving `speed` px a second. */
    const along = (i: number, speed: number, room = 120) => {
      const span = h + room * 2;
      const gone = (rnd(i, 3) * span + t * speed * m.speed) % span;
      return up ? h + room - gone : gone - room;
    };
    /** Across the frame, blown by the wind: out on one side, in again on the other. */
    const wind = m.wind ?? 0;
    const across = (i: number, x: number, room = 60) => {
      if (!wind) return x;
      const span = w + room * 2;
      const at = (x + room + t * wind * m.speed * (70 + rnd(i, 8) * 90)) % span;
      return (at < 0 ? at + span : at) - room;
    };
    const light = (x: number, y: number, r: number, alpha: number) => {
      ctx.globalAlpha = clamp(alpha * strength * shineUp);
      const size = r * grow;
      ctx.drawImage(sprite, x - size, y - size, size * 2, size * 2);
    };
    /** A petal, a heart, a note…, turned by `turn`; `flat` under 1 shows it from its side. */
    const piece = (shape: Shape, x: number, y: number, r: number, alpha: number, turn: number, flat = 1) => {
      ctx.save();
      ctx.globalAlpha = clamp(alpha * strength * shineUp);
      ctx.translate(x, y);
      ctx.rotate(turn);
      ctx.scale(grow * flat, grow);
      ctx.drawImage(this.shapeOf(shape, tint), -r, -r, r * 2, r * 2);
      ctx.restore();
    };

    switch (m.style) {
      case "dust":
        for (let i = 0; i < many(16) + (lightsOnly ? 0 : many(46)); i++) {
          const big = i < many(16);
          const r = (big ? 16 + rnd(i, 1) * 16 : 2 + rnd(i, 1) * 2.2) * m.size;
          const y = along(i, big ? 26 + rnd(i, 2) * 22 : 45 + rnd(i, 2) * 45, 60);
          const x = across(i, rnd(i, 4) * w + Math.sin(t * 0.5 + i) * (big ? 16 : 8));
          const twinkle = 0.75 + 0.25 * Math.sin(t * (0.8 + rnd(i, 5)) + i * 2);
          light(x, y, r, (big ? 0.09 + rnd(i, 6) * 0.12 : 0.25 + rnd(i, 6) * 0.35) * twinkle);
        }
        break;
      case "bokeh":
        // Big soft circles, slow, some in focus and some not.
        for (let i = 0; i < many(20); i++) {
          const r = (34 + rnd(i, 1) * 70) * m.size;
          const y = along(i, 8 + rnd(i, 2) * 14, r);
          const x = across(i, rnd(i, 4) * w + Math.sin(t * 0.25 + i) * 30, r);
          const breathe = 0.7 + 0.3 * Math.sin(t * (0.4 + rnd(i, 5) * 0.6) * m.speed + i);
          light(x, y, r, (0.07 + rnd(i, 6) * 0.13) * breathe);
          if (rnd(i, 7) > 0.6) light(x, y, r * 0.55, 0.06 * breathe);
        }
        break;
      case "snow":
        for (let i = 0; i < many(90); i++) {
          const r = (1.6 + rnd(i, 1) ** 2 * 4.5) * m.size;
          const y = along(i, 35 + rnd(i, 2) * 55 + r * 6, 20);
          const sway = Math.sin(t * (0.6 + rnd(i, 5)) + i) * 24 + Math.sin(t * 0.21 + i * 2) * 12;
          const x = across(i, rnd(i, 4) * w + sway);
          light(x, y, r * 1.6, 0.45 + rnd(i, 6) * 0.45);
        }
        break;
      case "stars":
        // Still points that twinkle, a few with a cross of light when brightest.
        ctx.strokeStyle = tint;
        ctx.lineCap = "round";
        for (let i = 0; i < many(70); i++) {
          const r = (1.2 + rnd(i, 1) ** 3 * 3) * m.size;
          const x = across(i, rnd(i, 4) * w);
          const y = along(i, 3, 10);
          const shine = ((Math.sin(t * (0.6 + rnd(i, 5) * 1.6) * m.speed + i * 3) + 1) / 2) ** 2;
          light(x, y, r * 2.4, 0.25 + shine * 0.75);
          if (rnd(i, 7) > 0.78 && shine > 0.5) {
            const long = r * 7 * shine;
            ctx.globalAlpha = clamp((shine - 0.5) * 1.4 * strength);
            ctx.lineWidth = Math.max(1, r * 0.35);
            ctx.beginPath();
            ctx.moveTo(x - long, y);
            ctx.lineTo(x + long, y);
            ctx.moveTo(x, y - long);
            ctx.lineTo(x, y + long);
            ctx.stroke();
          }
        }
        break;
      case "fireflies":
        // Glowing points wandering slowly, each pulsing on its own.
        for (let i = 0; i < many(26); i++) {
          const r = (4 + rnd(i, 1) * 4) * m.size;
          const wander = t * 0.35 * m.speed * (0.6 + rnd(i, 2));
          const x = across(i, rnd(i, 4) * w + Math.sin(wander + i) * 70 + Math.sin(wander * 2.3 + i * 5) * 20);
          const y = along(i, 10 + rnd(i, 6) * 8, 80) + Math.cos(wander * 1.3 + i) * 50;
          const pulse = 0.25 + 0.75 * ((Math.sin(t * (1.4 + rnd(i, 5)) * m.speed + i * 1.7) + 1) / 2) ** 2;
          light(x, y, r * 4, 0.3 * pulse);
          light(x, y, r, 0.95 * pulse);
        }
        break;
      case "rain":
        // Thin slanted streaks.
        ctx.strokeStyle = tint;
        ctx.lineCap = "round";
        for (let i = 0; i < many(80); i++) {
          const long = (40 + rnd(i, 1) * 70) * m.size;
          const y = along(i, 900 + rnd(i, 2) * 600, long);
          const x = across(i, rnd(i, 4) * (w + 200) - 100 + (y / h) * 120, 100);
          ctx.globalAlpha = clamp((0.12 + rnd(i, 6) * 0.25) * strength * shineUp);
          ctx.lineWidth = (1 + rnd(i, 5)) * m.size;
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x - long * 0.22, y + (up ? long : -long));
          ctx.stroke();
        }
        break;
      case "petals":
        for (let i = 0; i < many(36); i++) {
          const r = (9 + rnd(i, 1) ** 2 * 17) * m.size;
          const y = along(i, 38 + rnd(i, 2) * 40 + r, 40);
          const x = across(i, rnd(i, 4) * w + Math.sin(t * (0.5 + rnd(i, 5) * 0.6) + i) * 55);
          const turn = i + t * (rnd(i, 7) - 0.5) * 1.6 + Math.sin(t * 0.8 + i) * 0.6;
          const flat = 0.35 + 0.65 * Math.abs(Math.cos(t * (0.5 + rnd(i, 9)) * m.speed + i));
          piece("petal", x, y, r, 0.5 + rnd(i, 6) * 0.45, turn, flat);
        }
        break;
      case "hearts":
        for (let i = 0; i < many(24); i++) {
          const r = (9 + rnd(i, 1) ** 2 * 24) * m.size;
          const y = along(i, 30 + rnd(i, 2) * 45, 60);
          const x = across(i, rnd(i, 4) * w + Math.sin(t * (0.5 + rnd(i, 5) * 0.5) + i) * 26);
          const pulse = 1 + 0.08 * Math.sin(t * (2 + rnd(i, 7)) * m.speed + i);
          piece("heart", x, y, r * pulse, 0.3 + rnd(i, 6) * 0.5, Math.sin(t * 0.7 + i * 2) * 0.3);
        }
        break;
      case "leaves":
        for (let i = 0; i < many(24); i++) {
          const r = (13 + rnd(i, 1) * 17) * m.size;
          const y = along(i, 45 + rnd(i, 2) * 45, 60);
          const x = across(i, rnd(i, 4) * w + Math.sin(t * (0.6 + rnd(i, 5) * 0.5) + i) * 80);
          const turn = i * 2 + Math.sin(t * (0.6 + rnd(i, 5) * 0.5) + i + 1.2) * 1.1;
          const flat = 0.3 + 0.7 * Math.abs(Math.cos(t * (0.4 + rnd(i, 9) * 0.8) * m.speed + i));
          piece("leaf", x, y, r, 0.6 + rnd(i, 6) * 0.35, turn, flat);
        }
        break;
      case "embers":
        // Sparks rising from a fire: bright when they start, gone before the end of their way.
        for (let i = 0; i < many(64); i++) {
          const r = (1.4 + rnd(i, 1) ** 2 * 3.4) * m.size;
          const y = along(i, 70 + rnd(i, 2) * 110, 20);
          const x = across(i, rnd(i, 4) * w + Math.sin(t * (1 + rnd(i, 5) * 1.5) + i) * 30);
          const way = clamp(up ? 1 - y / h : y / h);
          const flicker = 0.65 + 0.35 * Math.sin(t * (6 + rnd(i, 7) * 7) + i * 3);
          const glow = (1 - way) ** 0.8 * flicker;
          light(x, y, r * 4.5, 0.32 * glow);
          light(x, y, r * 1.4, glow);
        }
        break;
      case "bubbles":
        for (let i = 0; i < many(26); i++) {
          const r = (9 + rnd(i, 1) ** 2 * 40) * m.size;
          const y = along(i, 28 + rnd(i, 2) * 40, 70);
          const x = across(i, rnd(i, 4) * w + Math.sin(t * (0.7 + rnd(i, 5) * 0.8) + i) * 18);
          piece("bubble", x, y, r, 0.3 + rnd(i, 6) * 0.4, 0);
        }
        break;
      case "notes":
        for (let i = 0; i < many(20); i++) {
          const r = (14 + rnd(i, 1) * 20) * m.size;
          const y = along(i, 34 + rnd(i, 2) * 40, 60);
          const x = across(i, rnd(i, 4) * w + Math.sin(t * (0.6 + rnd(i, 5) * 0.5) + i) * 34);
          const turn = Math.sin(t * (0.9 + rnd(i, 7) * 0.6) + i) * 0.28;
          piece(rnd(i, 9) > 0.5 ? "notes" : "note", x, y, r, 0.35 + rnd(i, 6) * 0.45, turn);
        }
        break;
    }
    ctx.globalAlpha = 1;
  }
}
