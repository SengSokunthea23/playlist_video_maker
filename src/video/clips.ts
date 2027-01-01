import type { Look, Settings, TrackLayer } from "../types";
import type { Ctx } from "../utils/draw";
import { PLAY_TRACKS, applyMotion, motionAt } from "./templates/PlayCard";

type Rect = { x: number; y: number; w: number; h: number };

/**
 * Draws one layer of a template as its clip on the timeline says: not at all while it is hidden
 * or outside its clip, faded, moved or zoomed (round the middle of `rect`) while it comes and goes.
 */
export type Clip = (ctx: Ctx, layer: TrackLayer, rect: Rect, draw: () => void) => void;

/** For pictures without a timeline (thumbnails): every layer as it is. */
export const NO_CLIP: Clip = (_ctx, _layer, _rect, draw) => draw();

/** A `Clip` for the look at `time` seconds of a video `total` seconds long. */
export const clipFor =
  (look: Look, time: number, total: number): Clip =>
  (ctx, layer, rect, draw) => {
    if ((look.hidden as string[] | undefined)?.includes(layer)) return;
    const m = motionAt(look, layer, time, total);
    if (m.alpha <= 0) return;
    ctx.save();
    applyMotion(ctx, m, rect);
    draw();
    ctx.restore();
  };

/** The layers of each template that have a track on the timeline, front to back, with their names. */
export const tracksOf = (look: Look, layout: Settings["layout"]): [TrackLayer, string][] => {
  const wide = layout === "landscape";
  const { design } = look;
  if (design === "play" && wide) {
    const names: Partial<Record<TrackLayer, string>> = {
      title: "Title",
      credit: "Line below the name",
      list: "Song list",
      panel: "Panel",
      photo: "Photo card",
      spectrum: "Music spectrum",
      eyebrow: "Handwritten line",
    };
    return PLAY_TRACKS.map((id) => [id, names[id] ?? id]);
  }
  if (design === "play")
    return (look.tall ?? "album") === "album"
      ? [
          ["panel", "Album poster"],
          ["spectrum", "Progress & spectrum"],
        ]
      : [
          ["panel", "Song card"],
          ["spectrum", "Music spectrum"],
        ];
  if (design === "focus" && wide)
    return [
      ["eyebrow", "Handwritten line"],
      ["title", "Title"],
      ["credit", "Small line"],
      ["list", "Song list"],
      ["photo", "Photo"],
    ];
  if (design === "phonk")
    return [
      ["title", "Name"],
      ["list", "Song name"],
      ["credit", "Corner line"],
      ["spectrum", "Neon & side bars"],
      ["panel", "Cover card"],
      ["eyebrow", "Squares of light"],
      ["photo", "Background"],
    ];
  if (design === "beast")
    return [
      ["title", "Title"],
      ["credit", "Small line"],
      ["list", "Song name"],
      ["panel", "Figure"],
      ["eyebrow", "Dust"],
      ["photo", "Glow"],
    ];
  if (design === "hustle") {
    // The effects it draws itself have a track only while they are on.
    const all: [TrackLayer, string][] = [
      ["title", "Title"],
      ["list", "Now playing"],
      ["cta", "CTA button"],
      ["spectrum", "Waveform"],
      ["overlay", "Overlay videos"],
      ["vhs", "VHS texture"],
      ["panel", "Cutout"],
      ["lightning", "Lightning"],
      ["ghosts", "Ghost shapes"],
      ["mood", "Background mood"],
      ["photo", "Background"],
    ];
    return all.filter(
      ([id]) => (id !== "mood" && id !== "vhs" && id !== "lightning" && id !== "ghosts") || look.hustle?.[id],
    );
  }
  if (design === "glass" && wide)
    return [
      ["title", "Title"],
      ["list", "Song list"],
      ["panel", "Glass panel"],
      ["credit", "Line at the bottom"],
      ["photo", "Photo"],
    ];
  if (design === "cover" || design === "sthea")
    return [
      ["panel", "Player bar"],
      ["list", "Song cards"],
    ];
  if (design === "card" && wide)
    return [
      ["list", "Song list"],
      ["photo", "Photo card"],
      ["spectrum", "Music spectrum"],
    ];
  return [
    ["title", "Title"],
    ["list", "Song list"],
    ["spectrum", "Music spectrum"],
  ];
};
