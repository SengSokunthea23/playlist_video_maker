import type {
  Effect,
  EffectLayer,
  Gradient,
  Look,
  Motion,
  MotionStyle,
  Settings,
  ThemeId,
  Typography,
  Words,
  DesignElement,
} from "../types";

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
  petals: "down",
  hearts: "up",
  leaves: "down",
  embers: "up",
  bubbles: "up",
  notes: "up",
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

/** A built-in template: its look, and the words it opens with the first time. */
export type Template = { name: string; look: Look; words?: Partial<Words> };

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

/** Focus List's text, as in its design: Tilt Warp 64 / 31 px, the small line in spaced serif capitals. */
export const FOCUS_TYPE: Typography = {
  title: { font: "Tilt Warp", size: 64, lineHeight: 100, letterSpacing: 0, stroke: 0, case: "none" },
  credit: { font: "Vast Shadow", size: 15, lineHeight: 100, letterSpacing: 0, stroke: 0, case: "upper" },
  list: { font: "Tilt Warp", size: 31, lineHeight: 125, letterSpacing: -1, stroke: 0, case: "none" },
  creditX: 0,
  creditY: 0,
  titleX: 0,
  titleY: 0,
  listX: 0,
  listY: 0,
};

/** A soft blurred glow, as an ellipse with a layer blur in a design tool. */
const glow = (id: string, name: string, x: number, y: number, w: number, h: number, fill: string, opacity: number) => ({
  id,
  kind: "ellipse" as const,
  name,
  layout: "landscape" as const,
  x,
  y,
  w,
  h,
  rotation: 0,
  fill,
  fillOpacity: 1,
  stroke: "#ffffff",
  strokeOpacity: 0,
  strokeWidth: 0,
  radius: 0,
  opacity,
  behind: true,
  effects: [{ type: "blur" as const, visible: true, x: 0, y: 0, blur: 180, color: "#000000", opacity: 1 }],
});

/**
 * Focus List's light, as layers you can move, size and colour: blurred glows of colour in the
 * photo. Back to front. No black: add a rectangle for that.
 */
export const FOCUS_ELEMENTS: DesignElement[] = [
  glow("focus-glow-1", "Glow, bottom", 725, 570, 550, 340, "#9438b8", 0.55),
  glow("focus-glow-2", "Glow, right", 1220, 100, 160, 520, "#ea00ff", 0.3),
  glow("focus-glow-3", "Glow, top", 730, -80, 340, 240, "#ea00ff", 0.18),
];

/** Glass List's text: a big title with a thick dark-green outline, the songs in white. */
export const GLASS_TYPE: Typography = {
  title: {
    font: "",
    size: 96,
    lineHeight: 100,
    letterSpacing: 0,
    stroke: 1,
    strokeColor: "#0b4a3c",
    strokeWidth: 5,
    strokeAlign: "outside",
    case: "none",
  },
  credit: { font: "", size: 15, lineHeight: 100, letterSpacing: 4, stroke: 0, case: "upper", opacity: 0.3 },
  list: { font: "", size: 28, lineHeight: 226, letterSpacing: 0, stroke: 0, case: "none" },
  creditX: 0,
  creditY: 0,
  titleX: 0,
  titleY: 0,
  listX: 0,
  listY: 0,
};

/** Phonk's text: your name and the song's name on the cover, and the line in the corner, in spaced capitals. */
export const PHONK_TYPE: Typography = {
  title: { font: "", size: 28, lineHeight: 100, letterSpacing: 32, stroke: 0, case: "upper", color: "#ffffff" },
  credit: {
    font: "",
    size: 11,
    lineHeight: 100,
    letterSpacing: 30,
    stroke: 0,
    case: "upper",
    color: "#ffffff",
    opacity: 0.72,
  },
  list: {
    font: "",
    size: 15,
    lineHeight: 100,
    letterSpacing: 28,
    stroke: 0,
    case: "upper",
    color: "#ffd9d9",
    opacity: 0.82,
  },
  creditX: 0,
  creditY: 0,
  titleX: 0,
  titleY: 0,
  listX: 0,
  listY: 0,
};

/** Beast's text: a huge black title, a small spaced line over it, and the song's name in the corner. */
export const BEAST_TYPE: Typography = {
  title: { font: "", size: 136, lineHeight: 88, letterSpacing: 0, stroke: 0, case: "upper", color: "#000000" },
  credit: { font: "", size: 27, lineHeight: 100, letterSpacing: 28, stroke: 0, case: "upper", color: "#000000" },
  list: { font: "", size: 17, lineHeight: 100, letterSpacing: 14, stroke: 0, case: "upper", color: "#ffffff" },
  creditX: 0,
  creditY: 0,
  titleX: 0,
  titleY: 0,
  listX: 0,
  listY: 0,
};

/** Hustle's text, hidden until you show it: a strong title and the name of the song playing. */
export const HUSTLE_TYPE: Typography = {
  title: { font: "", size: 54, lineHeight: 100, letterSpacing: 0, stroke: 0, case: "upper", color: "#ffffff" },
  credit: { font: "", size: 20, lineHeight: 100, letterSpacing: 0, stroke: 0, color: "#ffffff" },
  list: { font: "", size: 20, lineHeight: 100, letterSpacing: 4, stroke: 0, color: "#ffffff", opacity: 0.9 },
  creditX: 0,
  creditY: 0,
  titleX: 0,
  titleY: 0,
  listX: 0,
  listY: 0,
};

/**
 * Glass List's layers, back to front: a teal shade on the right for the title, glows of teal light,
 * and the S-Thea logo at the top left (a picture that comes with the app; replace it with yours).
 */
export const GLASS_ELEMENTS: DesignElement[] = [
  {
    id: "glass-shade",
    kind: "rect",
    name: "Teal shade",
    layout: "landscape",
    x: 0,
    y: 0,
    w: 1280,
    h: 720,
    rotation: 0,
    fill: "#063b33",
    fillOpacity: 1,
    stroke: "#ffffff",
    strokeOpacity: 0,
    strokeWidth: 0,
    radius: 0,
    opacity: 1,
    behind: true,
    locked: true,
    gradient: {
      type: "linear",
      angle: 0,
      stops: [
        { at: 0.3, color: "#063b33", opacity: 0 },
        { at: 0.55, color: "#063b33", opacity: 0.45 },
        { at: 1, color: "#063b33", opacity: 0.8 },
      ],
    },
  },
  glow("glass-glow-1", "Glow, top right", 760, -260, 620, 420, "#3fe0bd", 0.32),
  glow("glass-glow-2", "Glow, bottom", 520, 560, 560, 340, "#2bd3b0", 0.28),
  {
    id: "glass-logo",
    kind: "image",
    name: "Logo",
    layout: "landscape",
    x: 22,
    y: 22,
    w: 56,
    h: 56,
    rotation: 0,
    fill: "#ffffff",
    fillOpacity: 1,
    stroke: "#ffffff",
    strokeOpacity: 0,
    strokeWidth: 0,
    radius: 28,
    opacity: 1,
    src: "./templates/sthea-logo.png",
    effects: [{ type: "drop", visible: true, x: 0, y: 3, blur: 10, color: "#000000", opacity: 0.3 }],
  },
];

/** Hustle's logo, for 16:9 and for 9:16: hidden until you show it with its eye in Layers. */
export const HUSTLE_ELEMENTS: DesignElement[] = (
  [
    ["hustle-logo", "landscape", 36, 30],
    ["hustle-logo-tall", "portrait", 332, 84],
  ] as const
).map(([id, layout, x, y]) => ({
  ...GLASS_ELEMENTS.find((e) => e.id === "glass-logo")!,
  id,
  layout,
  x,
  y,
  hidden: true,
}));

/** A look's elements; Focus List, Glass List and Hustle start with their own until you change them. */
export const elementsOf = (look: Look): DesignElement[] =>
  look.elements ??
  (look.design === "focus"
    ? FOCUS_ELEMENTS
    : look.design === "glass"
      ? GLASS_ELEMENTS
      : look.design === "hustle"
        ? HUSTLE_ELEMENTS
        : []);

export const designOf = (look: Look) => look.design ?? "classic";
/** Where a template keeps its songs, photo, look, words and cover: a copy under its own id, others under the design. */
export const keyOf = (look: Look) => look.slot ?? designOf(look);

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
  {
    name: "Focus List",
    look: { ...base, design: "focus", theme: "violet", dust: false, type: FOCUS_TYPE },
    words: {
      title: "KAIROVEN",
      accent: "FOCUS",
      eyebrow: "DEEP STUDY SONGS",
      subtitle: "Original AI music • Soft & peaceful melodies ♡ • 2026",
    },
  },
  {
    name: "Glass List",
    look: { ...base, design: "glass", theme: "emerald", dust: false, type: GLASS_TYPE },
    words: { title: "ចាំមើលពីចម្ងាយ", subtitle: "S-Thea AI Original Song", nowPlaying: "កំពុងស្តាប់" },
  },
  {
    name: "Phonk",
    look: { ...base, design: "phonk", theme: "custom", accent: "#ff2a2a", dust: false },
    words: { title: "S-THEA", subtitle: "Phonk • Super slowed" },
  },
  {
    name: "Beast",
    look: { ...base, design: "beast", theme: "custom", accent: "#b4e01c", dust: false },
    words: { title: "BEAST MODE", subtitle: "Train in the dark" },
  },
  {
    name: "Hustle",
    look: {
      ...base,
      design: "hustle",
      theme: "custom",
      accent: "#ff2f92",
      dust: false,
      dim: 0,
      hidden: ["title", "list"],
    },
    words: { title: "HUSTLE" },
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
