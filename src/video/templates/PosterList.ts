import type { Scene } from "../renderer";
import type { Theme } from "../themes";
import { type Clip, NO_CLIP } from "../clips";
import { type Ctx, clamp, ellipsis, family, white } from "../../utils/draw";

/**
 * "Poster" template: the photo fills the frame, a big two-colour title and subtitle sit at the
 * top left, and the numbered song list runs down the left side without any panel.
 * The music spectrum is small, at the bottom right. Sizes are in 1080p pixels, 16:9 only.
 */

const LEFT = 36;
const LIST = { top: 322, bottom: 1010, numberX: 142 };

/** Where the music spectrum goes; `scale` shrinks the usual spectrum to fit. */
export const posterSpectrum = (side: "left" | "right") => ({
  x: side === "left" ? 1470 : 40,
  width: 410,
  mid: 990,
  scale: 0.55,
});

export type PosterStatic = {
  scene: Scene;
  index: number;
  change: number;
  theme: Theme;
  w: number;
  h: number;
  /** Each layer as its clip on the timeline says. */
  clip?: Clip;
};

/** The title in two colours: the part before the first "-" in white, the rest in the accent colour. */
const splitTitle = (title: string): [string, string] => {
  const dash = title.indexOf("-");
  if (dash > 0) return [title.slice(0, dash).trimEnd(), ` ${title.slice(dash).trim()}`];
  const space = title.indexOf(" ");
  return space > 0 ? [title.slice(0, space), title.slice(space)] : [title, ""];
};

/** Everything except the spectrum; it only changes when the song changes. */
export const drawPosterStatic = (ctx: Ctx, { scene, index, change, theme, w, h, clip = NO_CLIP }: PosterStatic) => {
  const { settings, songs } = scene;
  const { words, look } = settings;
  const font = family(look.khmerFont);
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";

  // A soft shade on the left keeps white text readable on bright photos.
  const shade =
    look.side === "right" ? ctx.createLinearGradient(w, 0, w * 0.38, 0) : ctx.createLinearGradient(0, 0, w * 0.62, 0);
  shade.addColorStop(0, "rgba(0,0,0,0.5)");
  shade.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, w, h);

  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.55)";
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 3;

  const maxTitle = 1060;
  // "Song list position": the text block sits on the left or on the right of the photo.
  const x0 = textLeft(w, look.side);
  clip(ctx, "title", { x: x0, y: 40, w: maxTitle, h: 200 }, () => {
    if (words.title) {
      const [first, rest] = splitTitle(words.title);
      ctx.font = `800 108px ${font}`;
      const size = Math.min(108, (108 * maxTitle) / ctx.measureText(words.title).width);
      ctx.font = `800 ${size}px ${font}`;
      ctx.fillStyle = "#fff";
      ctx.fillText(first, x0, 122);
      ctx.fillStyle = theme.glow;
      ctx.fillText(rest, x0 + ctx.measureText(first).width, 122);
    }
    if (words.subtitle) {
      ctx.fillStyle = white(0.92);
      ctx.font = `italic 500 40px ${font}`;
      ctx.fillText(ellipsis(ctx, words.subtitle, maxTitle), x0 + 4, 204);
    }
  });

  // Numbered list. The song that is playing is bright; the others are a little softer.
  clip(ctx, "list", { x: x0, y: LIST.top, w: maxTitle, h: LIST.bottom - LIST.top }, () => {
    const { rowH, visible, offset } = rows(songs.length, index, change);
    const fontSize = Math.min(40, rowH * 0.5);
    ctx.beginPath();
    ctx.rect(x0 - 10, LIST.top, maxTitle + 20, rowH * visible);
    ctx.clip();
    songs.forEach((song, i) => {
      const mid = LIST.top + i * rowH - offset + rowH / 2;
      if (mid < LIST.top - rowH || mid > LIST.bottom + rowH) return;
      const on = i === index ? change : i === index - 1 ? 1 - change : 0;
      ctx.font = `italic 700 ${fontSize}px ${font}`;
      ctx.fillStyle = theme.glow;
      ctx.globalAlpha = 0.9 * (1 - on);
      const number = `${String(i + 1).padStart(2, "0")}.`;
      ctx.fillText(number, x0 + 62, mid);
      ctx.fillStyle = "#fff";
      ctx.globalAlpha = 0.78 + 0.22 * on;
      ctx.fillText(ellipsis(ctx, song.title, 1000), x0 + 62 + ctx.measureText(number).width + 12, mid);
      ctx.globalAlpha = 1;
    });
  });
  ctx.restore();
};

const MAX_TITLE = 1060;
const textLeft = (w: number, side: "left" | "right") => (side === "right" ? w - LEFT - MAX_TITLE : LEFT);

/** Row sizes of the list, and how far it has scrolled. */
const rows = (count: number, index: number, change: number) => {
  const height = LIST.bottom - LIST.top;
  const rowH = clamp(height / Math.max(1, count), 58, 80);
  const visible = Math.max(1, Math.min(count, Math.floor(height / rowH + 0.001)));
  const at = (i: number) => clamp(i - 2, 0, count - visible);
  const offset = (at(Math.max(0, index - 1)) * (1 - change) + at(index) * change) * rowH;
  return { rowH, visible, offset };
};

/** Moving bars that take the place of the number of the song that is playing. */
export const drawPosterEqualiser = (
  ctx: Ctx,
  {
    w,
    side,
    count,
    index,
    change,
    t,
    theme,
  }: { w: number; side: "left" | "right"; count: number; index: number; change: number; t: number; theme: Theme },
) => {
  const { rowH, offset } = rows(count, index, change);
  const mid = LIST.top + index * rowH - offset + rowH / 2;
  const x = textLeft(w, side) + 62;
  const top = LIST.top;
  if (mid < top || mid > LIST.bottom) return;
  ctx.save();
  ctx.fillStyle = theme.glow;
  ctx.globalAlpha = change;
  for (let i = 0; i < 3; i++) {
    const height = 8 + 22 * Math.abs(Math.sin(t * (3.1 + i * 0.7) + i * 1.3));
    ctx.beginPath();
    ctx.roundRect(x + 4 + i * 10, mid + 12 - height, 6, height, 2);
    ctx.fill();
  }
  ctx.restore();
};
