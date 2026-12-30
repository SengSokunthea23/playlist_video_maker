import type { Camera, MotionStyle, Song } from "../types";
import { type Ctx, canvas, clamp } from "../utils/draw";
import { BANDS } from "./audio";

/** How the background moves without a choice of its own: not at all. */
export const CAMERA: Camera = { move: "none", power: 1, speed: 1 };

/** Loudness of the bass in one frame of a song, 0–1. */
const bass = ({ levels }: Song, f: number) => {
  if (f < 0) return 0;
  let sum = 0;
  for (let b = 0; b < 6; b++) sum += levels[f * BANDS + b] ?? 0;
  return sum / (6 * 255);
};
/** How far the bass of a frame stands out from the second before it, 0–1. */
const hit = (song: Song, f: number) => {
  let before = 0;
  for (let d = 1; d <= 24; d++) before += bass(song, f - d);
  return clamp((bass(song, f) - before / 24) * 3.5);
};
const after = (song: Song, f: number) => {
  let most = 0;
  for (let d = 0; d < 9; d++) most = Math.max(most, hit(song, f - d) * (1 - d / 9) ** 1.5);
  return most;
};
/** The beat at a moment of a song, 0–1: up at once on a bass hit, then falling softly. Any part of a frame will do. */
export const beatAt = (song: Song | undefined, frame: number) => {
  if (!song) return 0;
  const f = Math.floor(frame);
  const part = frame - f;
  const now = after(song, f);
  return part ? now * (1 - part) + after(song, Math.min(song.frames - 1, f + 1)) * part : now;
};

/** Moves what is drawn next as the camera does at `t` seconds; it is always larger than the place it fills. */
export const applyCamera = (
  ctx: Ctx,
  camera: Partial<Camera> | undefined,
  rect: { x: number; y: number; w: number; h: number },
  t: number,
  beat: number,
) => {
  const { move, power, speed } = { ...CAMERA, ...camera };
  if (move === "none" || power <= 0) return;
  const turn = t * speed;
  let zoom = 1;
  let x = 0;
  let y = 0;
  switch (move) {
    case "zoom":
      zoom = 1 + 0.07 * power * (1 - Math.cos((turn * Math.PI) / 12));
      break;
    case "side":
      zoom = 1 + 0.1 * power;
      x = 0.045 * power * Math.sin((turn * Math.PI) / 10);
      break;
    case "rise":
      zoom = 1 + 0.1 * power;
      y = 0.045 * power * Math.sin((turn * Math.PI) / 10);
      break;
    case "float":
      zoom = 1 + 0.08 * power + 0.015 * power * Math.sin(turn * 0.31);
      x = 0.028 * power * Math.sin(turn * 0.43);
      y = 0.028 * power * Math.sin(turn * 0.29 + 1);
      break;
    case "beat":
      zoom = 1 + 0.06 * power * beat;
      break;
  }
  const cx = rect.x + rect.w / 2;
  const cy = rect.y + rect.h / 2;
  ctx.translate(cx + x * rect.w, cy + y * rect.h);
  ctx.scale(zoom, zoom);
  ctx.translate(-cx, -cy);
  ctx.imageSmoothingQuality = "high";
};

/** The colour each style has by itself; music notes take the theme's. */
export const OWN_TINT: Record<Exclude<MotionStyle, "notes">, string> = {
  dust: "#cddeee",
  bokeh: "#ffd9a0",
  snow: "#ffffff",
  stars: "#fff3c8",
  fireflies: "#d8ff7a",
  rain: "#bcd6ee",
  petals: "#ffb3cf",
  hearts: "#ff5c8a",
  leaves: "#e8963c",
  embers: "#ff8a3c",
  bubbles: "#cfeaff",
};

export type Shape = "petal" | "heart" | "leaf" | "bubble" | "note" | "notes";
/** A particle with a shape of its own, in one colour, 128 px wide. */
export const shapePicture = (shape: Shape, colour: string) => {
  const image = canvas(128, 128);
  const g = image.getContext("2d")!;
  g.translate(64, 64);
  g.fillStyle = colour;
  g.strokeStyle = colour;
  g.lineCap = "round";
  g.lineJoin = "round";
  const shade = (top: string, bottom: string) => {
    // Lighter at the top and darker below, only where the shape is.
    const light = g.createLinearGradient(0, -56, 0, 56);
    light.addColorStop(0, top);
    light.addColorStop(1, bottom);
    g.globalCompositeOperation = "source-atop";
    g.fillStyle = light;
    g.fillRect(-64, -64, 128, 128);
    g.globalCompositeOperation = "source-over";
  };
  switch (shape) {
    case "petal":
      g.beginPath();
      g.moveTo(0, 54);
      g.bezierCurveTo(-46, 22, -42, -34, -14, -52);
      g.quadraticCurveTo(-4, -50, 0, -38);
      g.quadraticCurveTo(4, -50, 14, -52);
      g.bezierCurveTo(42, -34, 46, 22, 0, 54);
      g.fill();
      shade("rgba(255,255,255,0.45)", "rgba(200,40,100,0.18)");
      break;
    case "heart":
      g.beginPath();
      g.moveTo(0, 50);
      g.bezierCurveTo(-74, 2, -54, -50, -26, -50);
      g.bezierCurveTo(-10, -50, 0, -38, 0, -28);
      g.bezierCurveTo(0, -38, 10, -50, 26, -50);
      g.bezierCurveTo(54, -50, 74, 2, 0, 50);
      g.fill();
      shade("rgba(255,255,255,0.35)", "rgba(0,0,0,0.12)");
      break;
    case "leaf":
      g.beginPath();
      g.moveTo(0, 46);
      g.bezierCurveTo(-44, 20, -34, -28, 0, -58);
      g.bezierCurveTo(34, -28, 44, 20, 0, 46);
      g.fill();
      shade("rgba(255,230,140,0.4)", "rgba(110,30,0,0.35)");
      g.strokeStyle = "rgba(90,35,0,0.45)";
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(0, 58);
      g.lineTo(0, -40);
      for (const y of [22, 2, -18]) {
        g.moveTo(0, y);
        g.lineTo(-16, y - 14);
        g.moveTo(0, y);
        g.lineTo(16, y - 14);
      }
      g.stroke();
      break;
    case "bubble": {
      g.globalAlpha = 0.14;
      g.beginPath();
      g.arc(0, 0, 56, 0, Math.PI * 2);
      g.fill();
      g.globalAlpha = 0.85;
      g.lineWidth = 3;
      g.stroke();
      g.strokeStyle = "#ffffff";
      g.lineWidth = 7;
      g.beginPath();
      g.arc(0, 0, 42, Math.PI * 1.08, Math.PI * 1.4);
      g.stroke();
      break;
    }
    case "note":
    case "notes": {
      const head = (x: number, y: number) => {
        g.beginPath();
        g.ellipse(x, y, 17, 13, -0.4, 0, Math.PI * 2);
        g.fill();
      };
      g.lineWidth = 7;
      if (shape === "note") {
        head(-10, 38);
        g.beginPath();
        g.moveTo(4, 34);
        g.lineTo(4, -48);
        g.bezierCurveTo(10, -26, 36, -22, 26, 8);
        g.stroke();
      } else {
        head(-32, 40);
        head(24, 30);
        g.beginPath();
        g.moveTo(-18, 36);
        g.lineTo(-18, -34);
        g.lineTo(38, -46);
        g.lineTo(38, 26);
        g.stroke();
        g.lineWidth = 13;
        g.beginPath();
        g.moveTo(-15, -30);
        g.lineTo(35, -41);
        g.stroke();
      }
      break;
    }
  }
  return image;
};
