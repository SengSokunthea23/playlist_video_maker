import type { Effect, EffectLayer, Gradient, Look, Motion, MotionStyle, Settings, ThemeId, Typography } from "../types";

export type Theme = { from: string; to: string; glow: string; bar: string };

export const THEMES: Record<Exclude<ThemeId, "custom">, Theme> = {
  midnight: { from: "#3a94cf", to: "#1c4f8c", glow: "#4aa3ea", bar: "#e3f1ff" },
  violet: { from: "#8b6be0", to: "#46308f", glow: "#9d7bff", bar: "#f0eaff" },
  rose: { from: "#dc5f8c", to: "#87294f", glow: "#ff6f9f", bar: "#ffe9f1" },
  amber: { from: "#d48a35", to: "#824414", glow: "#ffab4d", bar: "#fff2df" },
  emerald: { from: "#2a9c80", to: "#145c50", glow: "#3fd6ae", bar: "#e2fff6" },
  mono: { from: "#7d8894", to: "#414a55", glow: "#aeb9c6", bar: "#ffffff" },
};

const mix = (hex: string, target: number, amount: number) =>
  `#${[1, 3, 5]
    .map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - amount) + target * amount))
    .map((n) => n.toString(16).padStart(2, "0"))
    .join("")}`;

/** Over the picture behind the playing song: darker on the left, behind the name. */
export const BAND_FILL: Gradient = {
  type: "linear",
  angle: 0,
  stops: [
    { at: 0, color: "#000000", opacity: 0.6 },
    { at: 1, color: "#000000", opacity: 0.2 },
  ],
};

/** Floating lights as they were: dust and soft lights drifting up, white. */
export const MOTION: Motion = { style: "dust", amount: 1, size: 1, speed: 1, colour: "white", direction: "up" };
/** The way each style moves on its own; picking a style sets it. */
export const MOTION_DIRECTION: Record<MotionStyle, Motion["direction"]> = {
  dust: "up",
  bokeh: "up",
  snow: "down",
  stars: "up",
  fireflies: "up",
  rain: "down",
};

export const themeOf = (look: Look): Theme =>
  look.theme === "custom"
    ? {
        from: look.accent,
        to: mix(look.accent, 0, 0.45),
        glow: mix(look.accent, 255, 0.15),
        bar: mix(look.accent, 255, 0.88),
      }
    : THEMES[look.theme];

const base: Look = {
  theme: "midnight",
  accent: "#e0552f",
  panel: "glass",
  spectrum: "bars",
  side: "right",
  khmerFont: "kantumruy",
  dust: true,
  dim: 0,
};

/** The templates with a row of cards; they share their own set of options. */
export const isCardRow = (look: Look) => look.design === "cover" || look.design === "sthea";

export type Template = { name: string; look: Look };

const fx = (type: Effect["type"], x: number, y: number, blur: number, color: string, opacity: number): Effect => ({
  type,
  visible: true,
  x,
  y,
  blur,
  color,
  opacity,
});

/** The Play Card effects, in the 1280 × 720 design's pixels. */
export const PLAY_EFFECTS: Record<EffectLayer, Effect[]> = {
  // A raised tile: lifted off the background, light on the top left edge, dark on the bottom right.
  photo: [
    fx("drop", 0, 8, 24, "#000000", 0.45),
    fx("inner", 2, 2, 4, "#ffffff", 0.45),
    fx("inner", -2, -2, 6, "#000000", 0.4),
    fx("inner", 0, 0, 20, "#000000", 0.3),
  ],
  // A glass card: a soft light edge on the top and right, a dark one on the bottom and left.
  panel: [
    fx("drop", 0, 11, 33, "#000000", 0.45),
    fx("inner", -1, 1, 3, "#ffffff", 0.45),
    fx("inner", 2, -2, 6, "#000000", 0.4),
  ],
  // A hard dark copy below the title, then a soft shadow round it.
  title: [fx("drop", 2, 5, 0, "#19191e", 0.7), fx("drop", 0, 0, 22, "#000000", 0.4)],
  list: [fx("drop", 0, 1.5, 4, "#000000", 0.45)],
};

/** The Play Card text, as set in the design file. */
export const PLAY_TYPE: Typography = {
  title: { font: "Kh Baphnom 022 Champey Italic", size: 110, lineHeight: 100, letterSpacing: 0, stroke: 0 },
  credit: { font: "", size: 13, lineHeight: 100, letterSpacing: 10, stroke: 0 },
  list: { font: "Kh ABC TEXT 23", size: 38, lineHeight: 176, letterSpacing: 0, stroke: 0.1 },
  creditX: 0,
  creditY: 0,
  titleX: 0,
  titleY: 0,
  listX: 0,
  listY: 0,
};

export const TEMPLATES: Template[] = [
  { name: "Night drive", look: base },
  { name: "Poster", look: { ...base, design: "poster", theme: "amber", side: "left", spectrum: "dots", dust: false } },
  { name: "Player card", look: { ...base, design: "card", theme: "mono", dust: false } },
  { name: "Cover flow", look: { ...base, design: "cover", theme: "mono", dust: false } },
  { name: "STHEA AI Song", look: { ...base, design: "sthea", theme: "mono", dust: false } },
  {
    name: "Play Card",
    look: { ...base, design: "play", theme: "rose", spectrum: "peaks", dust: false, type: PLAY_TYPE },
  },
];

export const DEFAULTS: Settings = {
  layout: "landscape",
  look: base,
  words: {
    title: "Your Artist Name",
    subtitle: "Sad Playlist — Midnight Acoustic & Chill",
    eyebrow: "LATE NIGHT SESSION • FULL MIX",
    listLabel: "TRACKLIST",
    nowPlaying: "NOW PLAYING",
    spectrumLabel: "LIVE AUDIO SPECTRUM",
    qualityLabel: "320 KBPS MASTER",
  },
  photo: { x: 0.5, y: 0.5, zoom: 1 },
};
