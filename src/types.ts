export type Layout = "landscape" | "portrait";

/** Everything a template remembers: the look, not the songs or the words. */
export type Look = {
  theme: ThemeId;
  accent: string; // used when theme is "custom"
  panel: "glass" | "solid" | "clear";
  spectrum: "bars" | "wave" | "dots";
  side: "left" | "right";
  khmerFont: "kantumruy" | "noto";
  dust: boolean;
  dim: number;
  /** Which layout draws the video. Without it: the classic one. */
  design?: "classic" | "card" | "poster" | "cover" | "sthea";
  /** Cover flow and STHEA AI Song only: background lights that jump with the music. Without it: "strong". */
  lights?: "off" | "soft" | "strong";
};
export type ThemeId = "midnight" | "violet" | "rose" | "amber" | "emerald" | "mono" | "custom";

export type Words = {
  title: string;
  subtitle: string;
  eyebrow: string;
  listLabel: string;
  nowPlaying: string;
  spectrumLabel: string;
  qualityLabel: string;
};

export type PhotoFrame = { x: number; y: number; zoom: number };

export type Settings = { layout: Layout; look: Look; words: Words; photo: PhotoFrame };

export type Song = {
  id: string;
  title: string;
  blob: Blob;
  /** Own background photo, shown while this song plays. Without one, the main photo is used. */
  photo?: Blob;
  /** Own crop and darkness for this song. Without them, the settings for all songs apply. */
  frame?: PhotoFrame;
  /** Own text and style for this song; whatever is not here follows the settings for all songs. */
  look?: Partial<Look>;
  words?: Partial<Words>;
  dim?: number;
  /** Whole video frames, so songs always start exactly on a frame. */
  frames: number;
  /** frames × BANDS bytes: height of every spectrum bar. */
  levels: Uint8Array;
};
