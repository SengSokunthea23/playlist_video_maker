/** Small drawing helpers shared by the video renderer and its templates. */

export type Ctx = CanvasRenderingContext2D;

export const isKhmer = (text: string) => /[\u1780-\u17FF]/.test(text);
export const white = (alpha: number) => `rgba(255,255,255,${alpha})`;
export const clamp = (n: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, n));

export const canvas = (w: number, h: number) => {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
};

/** Blurs a small canvas in place (three box passes ≈ gaussian); works in every browser. */
export const blur = (c: HTMLCanvasElement, radius: number) => {
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  const image = ctx.getImageData(0, 0, c.width, c.height);
  let src = image.data;
  const pass = (w: number, h: number, dx: number, dy: number) => {
    const out = new Uint8ClampedArray(src.length);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        for (let ch = 0; ch < 3; ch++) {
          let sum = 0;
          for (let d = -radius; d <= radius; d++) {
            const px = clamp(x + d * dx, 0, w - 1);
            const py = clamp(y + d * dy, 0, h - 1);
            sum += src[(py * w + px) * 4 + ch];
          }
          out[(y * w + x) * 4 + ch] = sum / (radius * 2 + 1);
        }
        out[(y * w + x) * 4 + 3] = 255;
      }
    src = out;
  };
  for (let i = 0; i < 3; i++) {
    pass(c.width, c.height, 1, 0);
    pass(c.width, c.height, 0, 1);
  }
  image.data.set(src);
  ctx.putImageData(image, 0, 0);
};

/** Inter has no Khmer letters, so those fall through to the Khmer font. */
export const family = (khmer: string) =>
  `"Inter UI", "${khmer === "noto" ? "Noto Khmer UI" : "Kantumruy UI"}", sans-serif`;

/** Letter-spaced text for small Latin labels. Khmer words must never be spaced apart. */
export const spaced = (ctx: Ctx, text: string, x: number, y: number, gap: number, right = false) => {
  if (isKhmer(text)) gap = 0;
  const chars = gap ? [...text] : [text];
  const width = chars.reduce((sum, ch) => sum + ctx.measureText(ch).width + gap, -gap);
  let cursor = right ? x - width : x;
  for (const ch of chars) {
    ctx.fillText(ch, cursor, y);
    cursor += ctx.measureText(ch).width + gap;
  }
  return width;
};

export const ellipsis = (ctx: Ctx, text: string, max: number) => {
  if (ctx.measureText(text).width <= max) return text;
  const parts =
    "Segmenter" in Intl
      ? [...new Intl.Segmenter("km", { granularity: "grapheme" }).segment(text)].map((s) => s.segment)
      : [...text];
  while (parts.length && ctx.measureText(`${parts.join("")}…`).width > max) parts.pop();
  return `${parts.join("")}…`;
};

export const box = (ctx: Ctx, x: number, y: number, w: number, h: number, r: number) => {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
};

/**
 * A title whole, as the template shows it. Only Focus List has an amber part, kept apart in
 * `accent`; in another template an `accent` is left over from Focus List and is not shown.
 */
export const fullTitle = (words: { title: string; accent?: string }, design: string | undefined) =>
  [words.title, design === "focus" ? words.accent : ""].filter((part) => part?.trim()).join(" ");

/** Text in a letter case: as typed, UPPER, lower, or the first letter of each word capitalized. Khmer has no case. */
export const cased = (text: string, c?: "none" | "upper" | "lower" | "title") =>
  c === "upper"
    ? text.toUpperCase()
    : c === "lower"
      ? text.toLowerCase()
      : c === "title"
        ? text.replace(/(^|[\s\-("'“‘/])(\p{Ll})/gu, (_, a: string, b: string) => a + b.toUpperCase())
        : text;
