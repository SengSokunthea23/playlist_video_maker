/** The sizes, texts and files of the thumbnail maker, which draws the thumbnail from the video's design. */

export const THUMB = { w: 1280, h: 720 };
export const TALL = { w: 1080, h: 1920 };
/** The profile page on TikTok shows only this middle part (3:4). */
export const TALL_GRID = { y: 240, h: 1440 };
/** A line of text of your own on the thumbnail made from the video: its place is the middle of it. */
export type ThumbText = {
  id: string;
  text: string;
  /** Middle of the text, 0–1 across and down the picture. */
  x: number;
  y: number;
  /** Letter height in pixels of a 1280-wide picture. */
  size: number;
  colour: string;
  bold: boolean;
  /** Outline width in pixels, 0 for none, and its colour. */
  stroke: number;
  strokeColour: string;
  shadow: boolean;
  rotate: number;
};

/**
 * The changes of the thumbnail's own: the video is not changed.
 * Anything left out is as in the video.
 */
export type ThumbVideo = {
  title?: string;
  subtitle?: string;
  theme?: "midnight" | "violet" | "rose" | "amber" | "emerald" | "mono";
  /** The photo card shows the thumbnail's own photo instead of the video's. */
  ownPhoto?: boolean;
  /** The background is the thumbnail's own picture. */
  ownBack?: boolean;
  hideList?: boolean;
  texts?: ThumbText[];
};

/** One file "Save thumbnail" makes, as an export row of a design tool: its size, format and name ending. */
export type ThumbExport = {
  /** "2x" times the picture, or "512w" / "512h" pixels wide or high. */
  scale: string;
  format: "jpg" | "png" | "webp";
  /** Added to the end of the file name, as "@2x". */
  suffix: string;
};
export const EXPORT_SCALES = ["0.5x", "0.75x", "1x", "1.5x", "2x", "3x", "4x", "512w", "512h"] as const;
/** Pixels per pixel of the picture for an export size. */
export const exportScale = (scale: string, w: number, h: number) => {
  const n = parseFloat(scale) || 1;
  if (scale.endsWith("w")) return n / w;
  if (scale.endsWith("h")) return n / h;
  return n;
};

/**
 * What the cover is made of: the video's design with every layer in place, one moment of the video
 * as it plays, or a picture from this computer.
 */
export type CoverSource = {
  from: "design" | "video" | "local";
  /** "video": the moment, 0–1 along the video. */
  at?: number;
};

export type Thumb = {
  cover?: CoverSource;
  /** The files Save thumbnail makes; one 1x JPG when not set. */
  exports?: ThumbExport[];
  /** Its own words, colour, pictures and text layers. */
  video?: ThumbVideo;
};
