/** The cover (YouTube thumbnail) of a video: what is on it, drawn at any size. */

import type { Scene } from "./renderer";
import { Renderer, sizeOf, totalFrames } from "./renderer";
import { TALL, THUMB, type Thumb, type ThumbText } from "./thumbnail";
import { family } from "../utils/draw";
import { openPhoto } from "../utils/photo";
import * as storage from "../utils/storage";

/** The most YouTube takes for a video's thumbnail, from a computer or a phone. */
export const THUMB_LIMIT = 50 * 1048576;

/** The thumbnail's own pictures: its photo, its background, and the one used as the whole cover. */
export type CoverPictures = { own?: ImageBitmap | null; back?: ImageBitmap | null; local?: ImageBitmap | null };

/** The pictures of one template's cover, by the template's key. */
export const loadCoverPictures = async (slot: string): Promise<CoverPictures> => {
  const [own, back, local] = await Promise.all(
    (["thumb-photo", "thumb-back", "thumb-local"] as const).map(async (key) => {
      const blob = await storage.loadPicture(`${key}:${slot}`);
      return blob ? openPhoto(blob).catch(() => null) : null;
    }),
  );
  return { own, back, local };
};

export type TextBox = { id: string; x: number; y: number; w: number; h: number; rotate: number };

/** Draws your own lines of text on the picture; returns where each one is, in canvas pixels. */
const drawTexts = (canvas: HTMLCanvasElement, texts: ThumbText[], font: string): TextBox[] => {
  const ctx = canvas.getContext("2d")!;
  const k = canvas.width / 1280;
  return texts.map((t) => {
    const size = t.size * k;
    const lines = t.text.split("\n");
    const lineH = size * 1.2;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.translate(t.x * canvas.width, t.y * canvas.height);
    ctx.rotate((t.rotate * Math.PI) / 180);
    ctx.font = `${t.bold ? 800 : 500} ${size}px ${font}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    const w = Math.max(...lines.map((line) => ctx.measureText(line).width), size * 0.5);
    const h = lineH * lines.length;
    lines.forEach((line, i) => {
      const y = (i - (lines.length - 1) / 2) * lineH;
      if (t.shadow) {
        ctx.shadowColor = "rgba(0,0,0,0.55)";
        ctx.shadowBlur = size * 0.18;
        ctx.shadowOffsetY = size * 0.05;
      }
      if (t.stroke > 0) {
        ctx.strokeStyle = t.strokeColour;
        ctx.lineWidth = t.stroke * 2 * k;
        ctx.strokeText(line, 0, y);
        ctx.shadowColor = "transparent";
      }
      ctx.fillStyle = t.colour;
      ctx.fillText(line, 0, y);
      ctx.shadowColor = "transparent";
    });
    ctx.restore();
    const pad = t.stroke * k + size * 0.08;
    return { id: t.id, x: t.x * canvas.width, y: t.y * canvas.height, w: w + pad * 2, h: h + pad, rotate: t.rotate };
  });
};

/**
 * The design of the video itself, every song in its list and none playing, with every layer in
 * place (the timeline's comings and goings left out), and the thumbnail's own changes.
 */
const designScene = (video: Scene, thumb: Thumb, pictures: CoverPictures, tall: boolean): Scene => {
  const tv = thumb.video ?? {};
  const look = video.settings.look;
  const photo = tv.ownPhoto ? pictures.own : null;
  const back = tv.ownBack ? pictures.back : null;
  return {
    ...video,
    still: true,
    // The thumbnail's own photo and background, in place of the video's and its songs'.
    photo: photo || video.photo,
    photos: photo ? {} : video.photos,
    backdrop: back || video.backdrop,
    backdrops: back ? {} : video.backdrops,
    settings: {
      ...video.settings,
      layout: tall ? "portrait" : "landscape",
      words: {
        ...video.settings.words,
        // A title of the cover's own is whole: Focus List makes its last word amber.
        ...(tv.title === undefined ? {} : { title: tv.title, accent: undefined }),
        subtitle: tv.subtitle ?? video.settings.words.subtitle,
      },
      look: {
        ...look,
        timeline: undefined,
        theme: tv.theme ?? look.theme,
        hidden: tv.hideList ? [...(look.hidden ?? []), "list"] : look.hidden,
      },
    },
  };
};

/** Draws the cover on the canvas at `k` times its usual size; returns where your texts are. */
export const drawCover = (
  canvas: HTMLCanvasElement,
  video: Scene,
  thumb: Thumb,
  pictures: CoverPictures,
  tall: boolean,
  k = 1,
): TextBox[] => {
  const base = tall ? TALL : THUMB;
  const width = Math.round(base.w * k);
  const height = Math.round(base.h * k);
  const from = thumb.cover?.from ?? "design";
  const local = from === "local" ? pictures.local : null;
  if (local) {
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d")!;
    ctx.imageSmoothingQuality = "high";
    // Fills the cover; what does not fit is cut equally from both sides.
    const fit = Math.max(width / local.width, height / local.height);
    const w = local.width * fit;
    const h = local.height * fit;
    ctx.drawImage(local, (width - w) / 2, (height - h) / 2, w, h);
  } else {
    const moment = from === "video";
    const scene: Scene = moment
      ? { ...video, settings: { ...video.settings, layout: tall ? "portrait" : "landscape" } }
      : designScene(video, thumb, pictures, tall);
    const total = totalFrames(scene.songs);
    const first = scene.songs[0];
    // The design: partway into the first song, so the music spectrum has a shape.
    const frame = moment
      ? Math.min(Math.max(0, total - 1), Math.floor((thumb.cover?.at ?? 0) * total))
      : first
        ? Math.floor(first.frames * 0.4)
        : 0;
    new Renderer(canvas, width / sizeOf(scene.settings).w).draw(scene, frame);
  }
  return drawTexts(canvas, thumb.video?.texts ?? [], family(video.settings.look.khmerFont));
};
