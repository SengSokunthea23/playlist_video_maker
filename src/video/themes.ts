import type { Look, Settings, ThemeId } from "../types";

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

export const TEMPLATES: Template[] = [
  { name: "Night drive", look: base },
  { name: "Poster", look: { ...base, design: "poster", theme: "amber", side: "left", spectrum: "dots", dust: false } },
  { name: "Player card", look: { ...base, design: "card", theme: "mono", dust: false } },
  { name: "Cover flow", look: { ...base, design: "cover", theme: "mono", dust: false } },
  { name: "STHEA AI Song", look: { ...base, design: "sthea", theme: "mono", dust: false } },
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
