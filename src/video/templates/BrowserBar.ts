import { type Ctx, box, ellipsis, white } from "../../utils/draw";

/** The glass browser bar at the top of the "STHEA AI Song" template. Only for show, as in a real browser. */

export const BROWSER_BAR = { w: 1106, h: 78 };
const FIELD = { x: 256, y: 18, w: 596, h: 42, r: 15 };

/** Draws the bar with its top left corner at 0, 0. */
export const drawBrowserBar = (ctx: Ctx, { text, font, panel }: { text: string; font: string; panel: string }) => {
  const { w, h } = BROWSER_BAR;
  const y = h / 2;
  ctx.save();
  if (panel !== "clear") {
    const fill = ctx.createLinearGradient(0, 0, 0, h);
    fill.addColorStop(0, panel === "glass" ? white(0.16) : "#1d2228");
    fill.addColorStop(1, panel === "glass" ? white(0.08) : "#14181d");
    ctx.fillStyle = fill;
    box(ctx, 0, 0, w, h, h / 2);
    ctx.fill();
    ctx.strokeStyle = white(0.42);
    ctx.lineWidth = 1.8;
    ctx.stroke();
  }
  ctx.fillStyle = "rgba(12,14,16,0.72)";
  box(ctx, FIELD.x, FIELD.y, FIELD.w, FIELD.h, FIELD.r);
  ctx.fill();

  ctx.fillStyle = white(0.92);
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  ctx.font = `500 20px ${font}`;
  ctx.fillText(ellipsis(ctx, text, FIELD.w - 130), FIELD.x + FIELD.w / 2, y + 1);
  ctx.textAlign = "left";
  ctx.font = `700 13px ${font}`;
  ctx.fillText("A", FIELD.x + 17, y + 3);
  ctx.font = `700 18px ${font}`;
  ctx.fillText("A", FIELD.x + 27, y + 1);

  // back and forward
  for (const [x, dir] of [
    [128, -1],
    [192, 1],
  ]) {
    ctx.fillStyle = white(0.24);
    ctx.beginPath();
    ctx.arc(x, y, 24, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 3;
    line(ctx, [x - dir * 4, y - 9], [x + dir * 5, y], [x - dir * 4, y + 9]);
  }

  ctx.strokeStyle = white(0.92);
  ctx.lineWidth = 2.4;
  // globe
  for (const rx of [14, 6]) {
    ctx.beginPath();
    ctx.ellipse(50, y, rx, 14, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  line(ctx, [36, y], [64, y]);
  // reload
  ctx.beginPath();
  ctx.arc(828, y, 9, -0.5, Math.PI * 1.55);
  ctx.stroke();
  line(ctx, [824, y - 14], [830, y - 9], [824, y - 4]);
  // download
  ctx.beginPath();
  ctx.arc(896, y, 14, 0, Math.PI * 2);
  ctx.stroke();
  line(ctx, [896, y - 7], [896, y + 7]);
  line(ctx, [890, y + 1], [896, y + 7], [902, y + 1]);
  // share
  line(ctx, [946, y - 4], [941, y - 4], [941, y + 14], [963, y + 14], [963, y - 4], [958, y - 4]);
  line(ctx, [952, y + 5], [952, y - 15]);
  line(ctx, [946, y - 9], [952, y - 15], [958, y - 9]);
  // new tab
  line(ctx, [994, y], [1016, y]);
  line(ctx, [1005, y - 11], [1005, y + 11]);
  // open tabs
  box(ctx, 1045, y - 13, 20, 20, 5);
  ctx.stroke();
  ctx.fillStyle = white(0.92);
  box(ctx, 1050, y - 8, 21, 21, 5);
  ctx.fill();
  ctx.restore();
};

const line = (ctx: Ctx, ...points: [number, number][]) => {
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.stroke();
};
