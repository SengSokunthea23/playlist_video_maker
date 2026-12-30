import type { DesignElement } from "../types";
import { applyMotion, clipMotion, paintGradient } from "./templates/PlayCard";
import type { Ctx } from "../utils/draw";

type Picture = CanvasImageSource & { width: number; height: number };

/** The design is 1280 × 720 (or 720 × 1280); the video is 1.5 times that. */
export const DESIGN_SCALE = 1.5;

const rgba = (hex: string, alpha: number) =>
  `rgba(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) || 0).join(",")},${alpha})`;

/** The line height of text elements, as a share of their size. */
export const TEXT_LEADING = 1.25;

/** How tall a text element is for its words and size. */
export const textHeight = (e: Pick<DesignElement, "text" | "size">) =>
  Math.max(1, (e.text ?? "").split("\n").length) * (e.size ?? 48) * TEXT_LEADING;

/** The outline of a shape, in its own box from (0, 0) to (w, h). */
export const outline = (ctx: Ctx, e: DesignElement) => {
  const { w, h } = e;
  ctx.beginPath();
  switch (e.kind) {
    case "rect":
    case "image":
    case "text":
      ctx.roundRect(0, 0, w, h, Math.max(0, Math.min(e.radius, w / 2, h / 2)));
      break;
    case "ellipse":
      ctx.ellipse(w / 2, h / 2, Math.max(0.5, w / 2), Math.max(0.5, h / 2), 0, 0, Math.PI * 2);
      break;
    case "line":
      ctx.moveTo(0, h / 2);
      ctx.lineTo(w, h / 2);
      break;
    case "polygon":
      ctx.moveTo(w / 2, 0);
      ctx.lineTo(w, h);
      ctx.lineTo(0, h);
      ctx.closePath();
      break;
    case "star":
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const r = i % 2 ? 0.38 : 1;
        const x = w / 2 + Math.cos(a) * r * (w / 2);
        const y = h / 2 + Math.sin(a) * r * (h / 2) * 1.05 + h * 0.03;
        if (i) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
      }
      ctx.closePath();
      break;
  }
};

/** One element, in its own box; shadows are drawn by the caller round this. */
const paint = (ctx: Ctx, e: DesignElement, picture: Picture | undefined, font: string) => {
  if (e.kind === "text") {
    const size = e.size ?? 48;
    ctx.font = `${e.bold ? 700 : 400} ${size}px ${font}`;
    ctx.textBaseline = "middle";
    ctx.textAlign = e.align ?? "left";
    const x = e.align === "center" ? e.w / 2 : e.align === "right" ? e.w : 0;
    const lines = (e.text ?? "").split("\n");
    lines.forEach((line, i) => {
      const y = (i + 0.5) * size * TEXT_LEADING;
      if (e.strokeWidth > 0 && e.strokeOpacity > 0) {
        ctx.strokeStyle = rgba(e.stroke, e.strokeOpacity);
        ctx.lineWidth = e.strokeWidth;
        ctx.lineJoin = "round";
        ctx.strokeText(line, x, y);
      }
      ctx.fillStyle = rgba(e.fill, e.fillOpacity);
      ctx.fillText(line, x, y);
    });
    return;
  }
  outline(ctx, e);
  if (e.kind === "image") {
    ctx.save();
    ctx.clip();
    if (picture) {
      // Fills the box, cut to its shape, as a design tool's "Fill" picture.
      const k = Math.max(e.w / picture.width, e.h / picture.height);
      const pw = picture.width * k;
      const ph = picture.height * k;
      ctx.drawImage(picture, (e.w - pw) / 2, (e.h - ph) / 2, pw, ph);
    } else {
      ctx.fillStyle = "rgba(255,255,255,0.12)";
      ctx.fill();
    }
    ctx.restore();
  } else if (e.kind !== "line" && e.gradient) {
    // A gradient fill, cut to the shape; the fill opacity fades it as a whole.
    ctx.save();
    ctx.clip();
    ctx.globalAlpha *= e.fillOpacity;
    paintGradient(ctx, { x: 0, y: 0, w: e.w, h: e.h }, e.gradient);
    ctx.restore();
  } else if (e.kind !== "line" && e.fillOpacity > 0) {
    ctx.fillStyle = rgba(e.fill, e.fillOpacity);
    ctx.fill();
  }
  const width = e.kind === "line" ? Math.max(1, e.strokeWidth) : e.strokeWidth;
  if (width > 0 && e.strokeOpacity > 0) {
    ctx.strokeStyle = rgba(e.stroke, e.strokeOpacity);
    ctx.lineWidth = width;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.stroke();
  }
};

/**
 * The elements you drew, in the order of the layers (the last on top): those set "behind" over the
 * background and under the words, the rest over everything else.
 * `scale` is the renderer's: video pixels to canvas pixels.
 */
export const drawElements = (
  ctx: Ctx,
  elements: DesignElement[] | undefined,
  layout: DesignElement["layout"],
  pictures: Record<string, Picture> | undefined,
  scale: number,
  font: string,
  behind = false,
  /** Seconds into the video and its length, for elements with a clip on the timeline. */
  t?: number,
  total?: number,
) => {
  const list = (elements ?? []).filter(
    (e) => e.layout === layout && !e.hidden && e.opacity > 0 && !!e.behind === behind,
  );
  if (!list.length) return;
  const k = scale * DESIGN_SCALE;
  ctx.save();
  for (const e of list) {
    ctx.save();
    ctx.setTransform(k, 0, 0, k, 0, 0);
    const m = clipMotion(e.clip, t, total);
    if (m.alpha <= 0) {
      ctx.restore();
      continue;
    }
    ctx.globalAlpha = Math.min(1, Math.max(0, e.opacity));
    ctx.globalCompositeOperation = e.blend ?? "source-over";
    applyMotion(ctx, m, e);
    ctx.translate(e.x + e.w / 2, e.y + e.h / 2);
    ctx.rotate((e.rotation * Math.PI) / 180);
    ctx.translate(-e.w / 2, -e.h / 2);
    const fx = (e.effects ?? []).filter((f) => f.visible);
    const blur = fx.filter((f) => f.type === "blur").reduce((sum, f) => sum + f.blur / 2, 0);
    if (blur > 0) ctx.filter = `blur(${blur * k}px)`;
    // Canvas shadows are in canvas pixels and soft about twice a design tool's blur.
    for (const f of fx.filter((f) => f.type === "drop")) {
      ctx.save();
      ctx.shadowColor = rgba(f.color, f.opacity);
      ctx.shadowBlur = (f.blur / 2) * k;
      ctx.shadowOffsetX = f.x * k;
      ctx.shadowOffsetY = f.y * k;
      paint(ctx, e, pictures?.[e.id], font);
      ctx.restore();
    }
    paint(ctx, e, pictures?.[e.id], font);
    ctx.restore();
  }
  ctx.restore();
};

/** A point in design pixels, in an element's own unrotated box, from its middle. */
const local = (e: DesignElement, x: number, y: number) => {
  const a = (-e.rotation * Math.PI) / 180;
  const dx = x - (e.x + e.w / 2);
  const dy = y - (e.y + e.h / 2);
  return { x: dx * Math.cos(a) - dy * Math.sin(a), y: dx * Math.sin(a) + dy * Math.cos(a) };
};

/** The topmost element under a point, in design pixels; a thin line is easier to hit. */
export const elementAt = (elements: DesignElement[], x: number, y: number, pad = 4) => {
  for (let i = elements.length - 1; i >= 0; i--) {
    const e = elements[i];
    if (e.hidden) continue;
    const p = local(e, x, y);
    const room = e.kind === "line" ? Math.max(pad, 8) : pad;
    if (Math.abs(p.x) <= e.w / 2 + room && Math.abs(p.y) <= e.h / 2 + room) return e;
  }
  return null;
};

export type Handle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";

/**
 * A resize by dragging handle `handle` by (dx, dy) design pixels: the opposite side or corner
 * stays where it is, also when the element is turned. Shift keeps a corner drag in proportion.
 */
export const resized = (o: DesignElement, handle: Handle, dx: number, dy: number, keep: boolean) => {
  const a = (o.rotation * Math.PI) / 180;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  const lx = dx * cos + dy * sin;
  const ly = -dx * sin + dy * cos;
  const sx = handle.includes("e") ? 1 : handle.includes("w") ? -1 : 0;
  const sy = handle.includes("s") ? 1 : handle.includes("n") ? -1 : 0;
  const min = 4;
  let w = Math.max(min, o.w + sx * lx);
  let h = o.kind === "line" ? o.h : Math.max(min, o.h + sy * ly);
  if (keep && sx && sy && o.w > 0 && o.h > 0) {
    const k = Math.max(w / o.w, h / o.h);
    w = o.w * k;
    h = o.h * k;
  }
  const cx = o.x + o.w / 2;
  const cy = o.y + o.h / 2;
  const fx = (-sx * o.w) / 2;
  const fy = (-sy * o.h) / 2;
  const fixed = { x: cx + fx * cos - fy * sin, y: cy + fx * sin + fy * cos };
  const ox = (sx * w) / 2;
  const oy = (sy * h) / 2;
  const ncx = fixed.x + ox * cos - oy * sin;
  const ncy = fixed.y + ox * sin + oy * cos;
  return { x: ncx - w / 2, y: ncy - h / 2, w, h };
};

/**
 * The angle of an element turned about its centre by a drag from `from` to `to`: whole degrees,
 * from −180 to 180; Shift stops at every 15.
 */
export const turned = (
  o: DesignElement,
  from: { x: number; y: number },
  to: { x: number; y: number },
  snap: boolean,
) => {
  const cx = o.x + o.w / 2;
  const cy = o.y + o.h / 2;
  const by = Math.atan2(to.y - cy, to.x - cx) - Math.atan2(from.y - cy, from.x - cx);
  const step = snap ? 15 : 1;
  const deg = Math.round((o.rotation + (by * 180) / Math.PI) / step) * step;
  return deg - 360 * Math.ceil((deg - 180) / 360);
};

/** Where the clips of these elements have them at `t`, as text: the same text, the same picture. */
export const elementsMotion = (elements: DesignElement[], t: number, total: number) =>
  elements.some((e) => e.clip)
    ? elements
        .map((e) => {
          const m = clipMotion(e.clip, t, total);
          return `${m.alpha.toFixed(3)} ${m.dx.toFixed(1)} ${m.dy.toFixed(1)} ${m.scale.toFixed(3)}`;
        })
        .join("|")
    : "";

/**
 * Fills a shape where it is on the video: its place, size and turn, in design pixels. `scale` is
 * the renderer's: video pixels to canvas pixels.
 */
export const fillShape = (ctx: Ctx, e: DesignElement, scale: number) => {
  const k = scale * DESIGN_SCALE;
  ctx.save();
  ctx.setTransform(k, 0, 0, k, 0, 0);
  ctx.translate(e.x + e.w / 2, e.y + e.h / 2);
  ctx.rotate((e.rotation * Math.PI) / 180);
  ctx.translate(-e.w / 2, -e.h / 2);
  outline(ctx, e);
  ctx.fillStyle = "#000";
  ctx.fill();
  ctx.restore();
};
