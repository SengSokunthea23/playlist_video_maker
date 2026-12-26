import { BANDS } from "./audio";
import type { Theme } from "./themes";
import type { Ctx } from "../utils/draw";

/** A colour with its hue turned by `degrees`, as #rrggbb. */
const turn = (hex: string, degrees: number) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  let h = d === 0 ? 0 : max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (((h * 60 + degrees) % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const [rr, gg, bb] =
    h < 60
      ? [c, x, 0]
      : h < 120
        ? [x, c, 0]
        : h < 180
          ? [0, c, x]
          : h < 240
            ? [0, x, c]
            : h < 300
              ? [x, 0, c]
              : [c, 0, x];
  return `#${[rr, gg, bb]
    .map((v) =>
      Math.round((v + m) * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
};

const rgba = (hex: string, alpha: number) =>
  `rgba(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(",")},${alpha})`;

/**
 * "Glow" music spectrum: thin needles of light, pointed at both ends, in the theme's colour at
 * the top fading to a cooler shade below, with a soft haze of the same colours behind them.
 * Louder needles are longer and sit higher, so the music draws a wave across them; bass is on
 * the left, smoothed over the bands beside it so the wave stays soft.
 */
export const drawGlow = (
  ctx: Ctx,
  levels: Uint8Array,
  area: { x: number; width: number; mid: number },
  theme: Theme,
) => {
  const n = Math.max(12, Math.round(area.width / 24));
  const step = area.width / n;
  const level = (i: number) => {
    const at = (i / (n - 1)) * (BANDS - 1);
    let sum = 0;
    let weight = 0;
    for (let b = Math.floor(at) - 2; b <= Math.ceil(at) + 2; b++) {
      if (b < 0 || b >= BANDS) continue;
      const w = 1 / (1 + Math.abs(b - at));
      sum += ((levels[b] ?? 0) / 255) * w;
      weight += w;
    }
    return weight ? sum / weight : 0;
  };
  const lines = Array.from({ length: n }, (_, i) => {
    const len = 50 + 230 * Math.min(1, level(i) * 1.3);
    const c = area.mid - 0.3 * (len - 50);
    return { x: area.x + step * (i + 0.5), c, top: c - len / 2, bottom: c + len / 2, len };
  });
  const top = Math.min(...lines.map((l) => l.top));
  const bottom = Math.max(...lines.map((l) => l.bottom));
  const high = theme.glow;
  const low = turn(theme.glow, -70);
  const fill = ctx.createLinearGradient(0, top, 0, bottom);
  fill.addColorStop(0, high);
  fill.addColorStop(0.42, high);
  fill.addColorStop(0.62, low);
  fill.addColorStop(1, low);

  // The haze behind: the shape the needles make, blurred.
  ctx.save();
  ctx.filter = "blur(20px)";
  ctx.globalAlpha = 0.6;
  ctx.beginPath();
  ctx.moveTo(lines[0].x, lines[0].c);
  for (const l of lines) ctx.lineTo(l.x, l.top + l.len * 0.18);
  for (let i = lines.length - 1; i >= 0; i--) ctx.lineTo(lines[i].x, lines[i].bottom - lines[i].len * 0.18);
  ctx.closePath();
  const haze = ctx.createLinearGradient(0, top, 0, bottom);
  haze.addColorStop(0, rgba(high, 0.9));
  haze.addColorStop(1, rgba(low, 0.9));
  ctx.fillStyle = haze;
  ctx.fill();
  ctx.restore();

  // The needles, pointed at both ends, each with a bright thin core.
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  const half = Math.min(5, step * 0.2);
  ctx.fillStyle = fill;
  ctx.shadowColor = high;
  ctx.shadowBlur = 14;
  for (const l of lines) {
    ctx.beginPath();
    ctx.moveTo(l.x, l.top);
    ctx.quadraticCurveTo(l.x + half, l.c, l.x, l.bottom);
    ctx.quadraticCurveTo(l.x - half, l.c, l.x, l.top);
    ctx.fill();
  }
  ctx.shadowBlur = 0;
  ctx.strokeStyle = "rgba(255,255,255,0.55)";
  ctx.lineWidth = 1.2;
  for (const l of lines) {
    ctx.beginPath();
    ctx.moveTo(l.x, l.c - l.len * 0.28);
    ctx.lineTo(l.x, l.c + l.len * 0.28);
    ctx.stroke();
  }
  ctx.restore();
};
