import { FPS, clock } from "../audio";
import type { Scene } from "../renderer";
import type { Theme } from "../themes";
import type { Song } from "../../types";
import { type Clip, NO_CLIP } from "../clips";
import { type Ctx, box, clamp, ellipsis, family, isKhmer, spaced, white } from "../../utils/draw";

/**
 * "Player card" template: a music-player card on the left (photo, song name, progress,
 * buttons, waveform) and a frosted panel on the right with the title and numbered track list.
 * Sizes are in 1080p pixels, 16:9 only. The static parts are drawn once per song change;
 * the moving parts (progress, times, waveform) are drawn on top of every frame.
 */

export const CARD = { x: 100, y: 54, w: 608, h: 972, r: 60 };
const ART = { x: 138, y: 90, w: 532, h: 546, r: 28 };
export const PANEL = { x: 740, y: 54, w: 1076, h: 972, r: 60 };
const BAR = { x: 142, w: 524, y: 762 };
/** Where the music spectrum goes; `scale` shrinks the usual spectrum to fit the card. */
export const CARD_SPECTRUM = { x: 182, width: 452, mid: 950, scale: 0.45 };
const LIST = { top: 330, bottom: 990 };

const KHMER_DIGITS = "០១២៣៤៥៦៧៨៩";
const numeral = (n: number, khmer: boolean) =>
  String(n)
    .padStart(2, "0")
    .replace(/\d/g, (d) => (khmer ? KHMER_DIGITS[Number(d)] : d));

/** The photo of one song: its own, or the main one. */
export const photoFor = (scene: Scene, index: number) =>
  (scene.songs[index] && scene.photos?.[scene.songs[index].id]) || scene.photo;

/** Darkened, blurred photo behind everything. `soft` is the small blurred copy of the photo. */
export const drawCardBackground = (ctx: Ctx, soft: HTMLCanvasElement, w: number, h: number) => {
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(soft, 0, 0, w, h);
  ctx.fillStyle = "rgba(0,0,0,0.5)";
  ctx.fillRect(0, 0, w, h);
};

const glass = (ctx: Ctx, rect: typeof CARD, soft: HTMLCanvasElement, w: number, h: number, tint: number) => {
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.4)";
  ctx.shadowBlur = 60;
  ctx.shadowOffsetY = 20;
  ctx.fillStyle = "#0a0806";
  box(ctx, rect.x, rect.y, rect.w, rect.h, rect.r);
  ctx.fill();
  ctx.restore();
  ctx.save();
  box(ctx, rect.x, rect.y, rect.w, rect.h, rect.r);
  ctx.clip();
  ctx.drawImage(soft, 0, 0, w, h);
  ctx.fillStyle = `rgba(0,0,0,${tint})`;
  ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
  const sheen = ctx.createLinearGradient(rect.x, rect.y, rect.x + rect.w, rect.y + rect.h);
  sheen.addColorStop(0, white(0.1));
  sheen.addColorStop(1, white(0.02));
  ctx.fillStyle = sheen;
  ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
  ctx.restore();
  ctx.strokeStyle = white(0.22);
  ctx.lineWidth = 1.5;
  box(ctx, rect.x + 0.75, rect.y + 0.75, rect.w - 1.5, rect.h - 1.5, rect.r - 0.75);
  ctx.stroke();
};

export type CardStatic = {
  scene: Scene;
  index: number;
  /** 0 → 1 while the list moves to a new song. */
  change: number;
  soft: HTMLCanvasElement;
  theme: Theme;
  w: number;
  h: number;
  /** Each layer as its clip on the timeline says. */
  clip?: Clip;
};

/** Everything that only changes when the song changes. */
export const drawCardStatic = (ctx: Ctx, { scene, index, change, soft, theme, w, h, clip = NO_CLIP }: CardStatic) => {
  const { settings, songs } = scene;
  const { words, look } = settings;
  const font = family(look.khmerFont);
  const song = songs[index];
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";

  // Left card with the photo
  clip(ctx, "photo", CARD, () => {
    glass(ctx, CARD, soft, w, h, 0.55);
    const photo = photoFor(scene, index);
    const frame = song?.frame ?? settings.photo;
    const zoom = Math.max(ART.w / photo.width, ART.h / photo.height) * frame.zoom;
    const pw = photo.width * zoom;
    const ph = photo.height * zoom;
    ctx.save();
    box(ctx, ART.x, ART.y, ART.w, ART.h, ART.r);
    ctx.clip();
    ctx.imageSmoothingQuality = "high";
    ctx.fillStyle = "#000";
    ctx.fillRect(ART.x, ART.y, ART.w, ART.h);
    ctx.drawImage(photo, ART.x + (ART.w - pw) * frame.x, ART.y + (ART.h - ph) * frame.y, pw, ph);
    ctx.restore();

    if (song) {
      ctx.fillStyle = "#fff";
      ctx.font = `500 34px ${font}`;
      ctx.fillText(ellipsis(ctx, song.title, 420), 142, 690);
      heart(ctx, 636, 690, 15);
    }
    controls(ctx);
  });

  // Right panel
  clip(ctx, "list", PANEL, () => {
    // "Song list background": glass, solid or none, as in the classic layout.
    if (look.panel === "glass") {
      glass(ctx, PANEL, soft, w, h, 0.4);
    } else if (look.panel === "solid") {
      ctx.save();
      ctx.shadowColor = "rgba(0,0,0,0.38)";
      ctx.shadowBlur = 60;
      ctx.shadowOffsetY = 20;
      ctx.fillStyle = "#0a1219";
      box(ctx, PANEL.x, PANEL.y, PANEL.w, PANEL.h, PANEL.r);
      ctx.fill();
      ctx.restore();
      ctx.fillStyle = white(0.05);
      ctx.fill();
      ctx.strokeStyle = white(0.14);
      ctx.lineWidth = 1.5;
      box(ctx, PANEL.x + 0.75, PANEL.y + 0.75, PANEL.w - 1.5, PANEL.h - 1.5, PANEL.r - 0.75);
      ctx.stroke();
    }
    const left = PANEL.x + 52;
    const wide = PANEL.w - 104;
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.45)";
    ctx.shadowBlur = 18;
    ctx.fillStyle = "#fff";
    if (words.eyebrow) {
      ctx.font = isKhmer(words.eyebrow)
        ? `500 34px ${font}`
        : `italic 400 44px "Segoe Script", "Brush Script MT", "Snell Roundhand", cursive`;
      ctx.fillText(ellipsis(ctx, words.eyebrow, wide), left + 4, 118);
    }
    if (words.title) {
      ctx.font = `700 88px ${font}`;
      const size = Math.min(88, (88 * wide) / ctx.measureText(words.title).width);
      ctx.font = `700 ${size}px ${font}`;
      ctx.fillText(words.title, left, 198);
    }
    if (words.subtitle) {
      ctx.fillStyle = white(0.78);
      ctx.font = `500 28px ${font}`;
      ctx.fillText(ellipsis(ctx, words.subtitle, wide), left + 4, 262);
    }
    ctx.restore();

    // Song list: the same rows as the classic layout. It scrolls when there are more songs than fit.
    const khmer = songs.some((s) => isKhmer(s.title));
    const height = LIST.bottom - LIST.top;
    const { rowH, boxH, visible, offset } = rows(songs.length, index, change);
    const listLeft = PANEL.x + 44;
    const right = PANEL.x + PANEL.w - 44;
    const fontSize = Math.min(38, rowH * 0.42);
    ctx.save();
    ctx.beginPath();
    ctx.rect(listLeft - 2, LIST.top - 1, right - listLeft + 4, rowH * visible + 1);
    ctx.clip();
    songs.forEach((s, i) => {
      const top = LIST.top + i * rowH - offset;
      if (top > LIST.top + rowH * visible || top + rowH < LIST.top) return;
      const on = i === index ? change : i === index - 1 ? 1 - change : 0;
      const mid = top + boxH / 2;
      ctx.fillStyle = white(0.035);
      box(ctx, listLeft, top, right - listLeft, boxH, 22);
      ctx.fill();
      if (on > 0) {
        ctx.globalAlpha = on;
        const fill = ctx.createLinearGradient(listLeft, 0, right, 0);
        fill.addColorStop(0, theme.from);
        fill.addColorStop(1, theme.to);
        ctx.fillStyle = fill;
        box(ctx, listLeft, top, right - listLeft, boxH, 22);
        ctx.fill();
        ctx.strokeStyle = white(0.42);
        ctx.lineWidth = 1.5;
        box(ctx, listLeft + 0.75, top + 0.75, right - listLeft - 1.5, boxH - 1.5, 21.25);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      ctx.fillStyle = white(0.62 * (1 - on));
      ctx.font = `500 ${fontSize * 0.62}px ${font}`;
      spaced(ctx, numeral(i + 1, khmer), listLeft + 36, mid + 1, 1);

      ctx.fillStyle = white(0.72 + 0.28 * on);
      ctx.font = `${on > 0.5 ? 700 : 500} ${fontSize * 0.62}px ${font}`;
      ctx.textAlign = "right";
      const time = clock(s.frames / FPS);
      ctx.fillText(time, right - 32, mid + 1);
      let end = right - 32 - ctx.measureText(time).width - 22;
      ctx.textAlign = "left";

      if (on > 0 && words.nowPlaying) {
        ctx.globalAlpha = on;
        const small = isKhmer(words.nowPlaying);
        ctx.font = `${small ? 700 : 900} ${small ? 18 : 14}px ${font}`;
        const gap = small ? 0 : 2;
        const text = small
          ? ctx.measureText(words.nowPlaying).width
          : [...words.nowPlaying].reduce((sum, ch) => sum + ctx.measureText(ch).width + gap, -gap);
        ctx.fillStyle = white(0.24);
        box(ctx, end - text - 36, mid - 17, text + 36, 34, 17);
        ctx.fill();
        ctx.strokeStyle = white(0.3);
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = "#fff";
        spaced(ctx, words.nowPlaying, end - text - 18, mid + 1, gap);
        ctx.globalAlpha = 1;
        end -= text + 56;
      }
      ctx.fillStyle = "#fff";
      ctx.font = `${on > 0.5 ? 700 : 500} ${fontSize}px ${font}`;
      ctx.fillText(ellipsis(ctx, s.title, end - listLeft - 96), listLeft + 96, mid + 1);
    });
    ctx.restore();
  });
};

/** Moving parts: progress bar, times and the waveform of the song. */
export const drawCardLive = (
  ctx: Ctx,
  { song, local, theme, font }: { song: Song; local: number; theme: Theme; font: string },
) => {
  const done = clamp(local / Math.max(1, song.frames - 1));
  ctx.textBaseline = "middle";

  // Progress
  ctx.fillStyle = white(0.3);
  box(ctx, BAR.x, BAR.y - 2.5, BAR.w, 5, 2.5);
  ctx.fill();
  ctx.fillStyle = theme.bar;
  box(ctx, BAR.x, BAR.y - 2.5, Math.max(5, BAR.w * done), 5, 2.5);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(BAR.x + BAR.w * done, BAR.y, 9, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = white(0.7);
  ctx.font = `500 16px ${font}`;
  ctx.textAlign = "left";
  ctx.fillText(clock(local / FPS), BAR.x, BAR.y + 24);
  ctx.textAlign = "right";
  ctx.fillText(`-${clock((song.frames - local) / FPS)}`, BAR.x + BAR.w, BAR.y + 24);
  ctx.textAlign = "left";
};

const heart = (ctx: Ctx, cx: number, cy: number, s: number) => {
  ctx.save();
  ctx.strokeStyle = white(0.9);
  ctx.lineWidth = 2.2;
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(cx, cy + s * 0.9);
  ctx.bezierCurveTo(cx - s * 1.6, cy - s * 0.1, cx - s * 0.7, cy - s * 1.2, cx, cy - s * 0.35);
  ctx.bezierCurveTo(cx + s * 0.7, cy - s * 1.2, cx + s * 1.6, cy - s * 0.1, cx, cy + s * 0.9);
  ctx.stroke();
  ctx.restore();
};

/** Shuffle, previous, play, next and repeat: only for show, as in a real player. */
const controls = (ctx: Ctx) => {
  const y = 858;
  ctx.save();
  ctx.fillStyle = white(0.92);
  ctx.strokeStyle = white(0.8);
  ctx.lineWidth = 2.2;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  const triangle = (x: number, dir: 1 | -1) => {
    ctx.beginPath();
    ctx.moveTo(x + 14 * dir, y);
    ctx.lineTo(x - 10 * dir, y - 17);
    ctx.lineTo(x - 10 * dir, y + 17);
    ctx.closePath();
    ctx.fill();
  };
  // previous
  triangle(282, -1);
  ctx.fillRect(263, y - 17, 5, 34);
  // next
  triangle(528, 1);
  ctx.fillRect(540, y - 17, 5, 34);

  // play button, shown as "pause" because the video is playing
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.arc(405, y, 52, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#101010";
  box(ctx, 387, y - 19, 10, 38, 2);
  ctx.fill();
  box(ctx, 413, y - 19, 10, 38, 2);
  ctx.fill();

  // shuffle
  ctx.strokeStyle = white(0.7);
  ctx.beginPath();
  ctx.moveTo(150, y - 8);
  ctx.lineTo(160, y - 8);
  ctx.bezierCurveTo(170, y - 8, 170, y + 8, 180, y + 8);
  ctx.moveTo(150, y + 8);
  ctx.lineTo(160, y + 8);
  ctx.bezierCurveTo(165, y + 8, 166, y + 4, 168, y + 2);
  ctx.moveTo(172, y - 3);
  ctx.bezierCurveTo(174, y - 6, 176, y - 8, 180, y - 8);
  ctx.moveTo(176, y - 13);
  ctx.lineTo(182, y - 8);
  ctx.lineTo(176, y - 3);
  ctx.moveTo(176, y + 3);
  ctx.lineTo(182, y + 8);
  ctx.lineTo(176, y + 13);
  ctx.stroke();

  // repeat
  box(ctx, 626, y - 9, 30, 18, 9);
  ctx.stroke();
  ctx.fillStyle = white(0.7);
  ctx.beginPath();
  ctx.moveTo(646, y - 16);
  ctx.lineTo(654, y - 9);
  ctx.lineTo(646, y - 2);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
};

/** Row sizes of the song list, and how far it has scrolled. */
const rows = (count: number, index: number, change: number) => {
  const rowH = clamp((LIST.bottom - LIST.top) / Math.max(1, count), 64, 104);
  const visible = Math.max(1, Math.min(count, Math.floor((LIST.bottom - LIST.top) / rowH + 0.001)));
  const at = (i: number) => clamp(i - 2, 0, count - visible);
  const offset = (at(Math.max(0, index - 1)) * (1 - change) + at(index) * change) * rowH;
  return { rowH, boxH: rowH * 0.88, visible, offset };
};

/** Moving bars that take the place of the number of the song that is playing. */
export const drawCardEqualiser = (ctx: Ctx, count: number, index: number, change: number, t: number) => {
  const { rowH, boxH, offset } = rows(count, index, change);
  const mid = LIST.top + index * rowH - offset + boxH / 2;
  ctx.save();
  ctx.fillStyle = white(change);
  for (let i = 0; i < 3; i++) {
    const height = 8 + 20 * Math.abs(Math.sin(t * (3.1 + i * 0.7) + i * 1.3));
    box(ctx, PANEL.x + 44 + 36 + i * 9, mid + 12 - height, 5.5, height, 2);
    ctx.fill();
  }
  ctx.restore();
};
