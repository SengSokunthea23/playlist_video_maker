import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BARS_GRADIENT,
  GLASS_COLORS,
  GLASS_EFFECTS,
  GLASS_STACK,
  glassRects,
  lineGradient,
  progressGradient,
} from "./video/templates/GlassList";
import { BANDS, FPS, analyse, clock } from "./video/audio";
import { CAMERA, OWN_TINT } from "./video/motion";
import { PanelNav, showPart } from "./components/PanelNav";
import { ExportDialog, type ExportPhase } from "./components/ExportDialog";
import { ShortPanel } from "./components/ShortPanel";
import { GradientEditor } from "./components/GradientEditor";
import { LayerTree, type LayerNode, type Place } from "./components/LayerTree";
import { TimeField, Timeline, UndoRedo, type Track } from "./components/Timeline";
import { ThumbnailDialog } from "./components/ThumbnailDialog";
import { Field, Group, HexInput, NumberField, Options, Slider, TextRow } from "./components/controls";
import { EffectsPanel } from "./components/EffectsPanel";
import { ElementPanel } from "./components/ElementPanel";
import { AudioPanel } from "./components/AudioPanel";
import { BackgroundPanel } from "./components/BackgroundPanel";
import { PanelImagePanel } from "./components/PanelImagePanel";
import { UploadDialog } from "./components/UploadDialog";
import { SHAPES, Toolbar, type Tool } from "./components/Toolbar";
import { type Handle, elementAt, resized, textHeight, turned } from "./video/elements";
import { clamp, family, fullTitle } from "./utils/draw";
import { openPhoto } from "./utils/photo";
import { objectOnly } from "./utils/cutout";
import { Renderer, type Scene, songAt, totalFrames } from "./video/renderer";
import { clipOf } from "./utils/short";
import * as storage from "./utils/storage";
import {
  BAND_FILL,
  DEFAULTS,
  MOTION,
  MOTION_DIRECTION,
  PLAY_EFFECTS,
  PLAY_TYPE,
  FOCUS_TYPE,
  GLASS_TYPE,
  PHONK_TYPE,
  BEAST_TYPE,
  HUSTLE_TYPE,
  elementsOf,
  TEMPLATES,
  THEMES,
  type Template,
  isCardRow,
  themeOf,
  designOf,
  keyOf,
} from "./video/themes";
import type {
  BeastPart,
  PhonkPart,
  EffectLayer,
  EffectType,
  Gradient,
  Look,
  Motion,
  Camera,
  MotionStyle,
  PhotoFrame,
  Settings,
  Song,
  TemplateCopy,
  TextStyle,
  ThemeId,
  TrackLayer,
  TrackId,
  Typography,
  Words,
  ClipMotion,
  LayerClip,
  OverlayVideo,
  DesignElement,
  ElementKind,
} from "./types";
import { usePlayer } from "./hooks/usePlayer";
import { FontRow } from "./components/FontRow";
import { bringFont, bringSavedFonts, canListFonts, readInstalled } from "./utils/fonts";
import { ContextMenu, type MenuItem } from "./components/ContextMenu";
import { DetailsDialog } from "./components/DetailsDialog";
import { Home, type Project } from "./components/Home";
import { PLAY_GRID, area } from "./video/grid";
import { autoOf, GLASS_STRENGTH, hasFont, playLayers, typeOf } from "./video/templates/PlayCard";
import { titleParts } from "./video/templates/FocusList";
import { phonkCard, phonkOrder, phonkRects } from "./video/templates/PhonkCover";
import { BEAST_EFFECTS, beastOf, beastOrder, beastRects } from "./video/templates/Beast";
import { cutoutOf, cutoutRect, hustleOf, hustleRects, seeThrough } from "./video/templates/Hustle";
import { OverlayClip, beginOverlays, makeOverlay, overlaysArrived } from "./video/overlay";
import {
  HustleColour,
  HustleCutout,
  HustleLayout,
  HustleMotion,
  HustleOverlays,
  MOST_OVERLAYS,
} from "./components/HustlePanel";
import { PHONK_EFFECTS, beatOf } from "./video/templates/PhonkBeat";
import { PHONK_COVER_EFFECTS } from "./video/templates/PhonkCoverEffects";
import { isVideo, soundOf } from "./utils/videoSound";
import { tracksOf } from "./video/clips";

/** Each layer's track on the timeline: its name in Play Card and the colour of its clip. */
const TRACK_INFO: Record<TrackLayer, [string, string]> = {
  title: ["Title", "#e5484d"],
  credit: ["Line below the name", "#f76b15"],
  list: ["Song list", "#e2a336"],
  panel: ["Panel", "#3e63dd"],
  photo: ["Photo card", "#30a46c"],
  spectrum: ["Music spectrum", "#8e4ec6"],
  eyebrow: ["Handwritten line", "#d6409f"],
  mood: ["Background mood", "#e93d82"],
  ghosts: ["Ghost shapes", "#8b8d98"],
  lightning: ["Lightning", "#6e56cf"],
  overlay: ["Overlay videos", "#f76b15"],
  vhs: ["VHS texture", "#0090a8"],
  cta: ["CTA button", "#e5484d"],
};
/** A clip as it starts when a layer is first given one: there all along, fading in and out. */
const NEW_CLIP: LayerClip = { start: 0, end: null, in: "fade", out: "fade", dur: 0.8 };
const CLIP_MOTIONS: [ClipMotion, string][] = [
  ["none", "None (cut)"],
  ["fade", "Fade"],
  ["up", "Slide up"],
  ["down", "Slide down"],
  ["left", "Slide left"],
  ["right", "Slide right"],
  ["zoom", "Zoom"],
];
/** The track a node of the layers panel belongs to. */
const trackOf = (id: string): TrackLayer | null =>
  id === "photo" || id === "photo-image"
    ? "photo"
    : id === "list" || id === "band" || id.startsWith("song-")
      ? "list"
      : id === "title" || id === "credit" || id === "panel" || id === "spectrum"
        ? id
        : null;
/** The names of the elements you can draw, for their layers. */
const ELEMENT_NAMES: Record<ElementKind, string> = {
  ...(Object.fromEntries(SHAPES.map(([id, name]) => [id, name])) as Record<(typeof SHAPES)[number][0], string>),
  text: "Text",
  image: "Image",
};
let measurer: CanvasRenderingContext2D | null = null;
/** The box of a text element: as wide as its longest line, as tall as its lines. */
const textBox = (e: Pick<DesignElement, "text" | "size" | "bold">, font: string) => {
  measurer ??= document.createElement("canvas").getContext("2d");
  const size = e.size ?? 48;
  measurer!.font = `${e.bold ? 700 : 400} ${size}px ${font}`;
  const widths = (e.text ?? "").split("\n").map((line) => measurer!.measureText(line).width);
  return { w: Math.max(size * 0.5, ...widths) + 2, h: textHeight(e) };
};
const newId = () => `el-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** Height of the timeline at the bottom: dragged by its top edge. */
const TIMELINE_MIN = 120;
const TIMELINE_MAX = 520;

/** Letter case, as Figma shows it: as typed, UPPER, lower, Each Word. */
const CASES = [
  ["none", "—", "As typed"],
  ["upper", "AG", "UPPER CASE"],
  ["lower", "ag", "lower case"],
  ["title", "Ag", "Each Word Starts With A Capital"],
] as const;

/** The text layers of Play Card and Focus List that have their own typography. */
const TEXT_LAYERS = [
  ["title", "Title"],
  ["credit", "Line below"],
  ["list", "Song list"],
] as const;
type TextLayer = (typeof TEXT_LAYERS)[number][0];

/** The styles of floating lights, each with a small picture of itself. */
const MOTION_STYLES: [MotionStyle, string, React.ReactNode][] = [
  [
    "dust",
    "Dust",
    <>
      <circle cx="7" cy="16" r="1.6" />
      <circle cx="13" cy="9" r="3.2" opacity=".55" />
      <circle cx="18" cy="16" r="1.2" />
      <circle cx="17" cy="5" r="1" />
      <circle cx="5" cy="7" r="1.1" />
    </>,
  ],
  [
    "bokeh",
    "Bokeh",
    <>
      <circle cx="9" cy="10" r="6" opacity=".45" />
      <circle cx="16" cy="15" r="5" opacity=".7" />
      <circle cx="17" cy="6" r="2.5" opacity=".35" />
    </>,
  ],
  [
    "snow",
    "Snow",
    <path
      d="M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9M9.5 4.5 12 7l2.5-2.5M9.5 19.5 12 17l2.5 2.5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
    />,
  ],
  [
    "stars",
    "Stars",
    <>
      <path d="M10 3c.6 4.2 2.3 5.9 6.5 6.5-4.2.6-5.9 2.3-6.5 6.5-.6-4.2-2.3-5.9-6.5-6.5C7.7 8.9 9.4 7.2 10 3z" />
      <path d="M18 14c.3 2 1.1 2.7 3 3-1.9.3-2.7 1.1-3 3-.3-1.9-1.1-2.7-3-3 1.9-.3 2.7-1 3-3z" opacity=".7" />
    </>,
  ],
  [
    "fireflies",
    "Fireflies",
    <>
      <circle cx="8" cy="9" r="5" opacity=".25" />
      <circle cx="8" cy="9" r="2" />
      <circle cx="17" cy="16" r="4" opacity=".25" />
      <circle cx="17" cy="16" r="1.6" />
    </>,
  ],
  [
    "rain",
    "Rain",
    <path
      d="M8 3 6 9M15 4l-2 6M11 12l-2 6M18 12l-2 6M5 15l-1.5 4.5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
    />,
  ],
  [
    "petals",
    "Petals",
    <>
      <path d="M9 17C3 13 4 6 7 3.5l2 2 2-2C14 6 15 13 9 17z" />
      <path d="M18 21c-4-2.5-3.5-7-1.5-8.500l1.5 1.2 1.5-1.200c2 1.5 2.5 6-1.5 8.500z" opacity=".6" />
    </>,
  ],
  [
    "hearts",
    "Hearts",
    <>
      <path d="M10 17C1 11 3 4 7 4c2 0 3 1.5 3 2.500C10 5.5 11 4 13 4c4 0 6 7-3 13z" />
      <path
        d="M18.5 21c-4.5-3-3.5-6.5-1.5-6.5 1 0 1.5.7 1.5 1.2 0-.5.5-1.2 1.5-1.2 2 0 3 3.5-1.5 6.500z"
        opacity=".6"
      />
    </>,
  ],
  [
    "leaves",
    "Leaves",
    <>
      <path d="M4 20C3 10 9 4 20 4c0 10-5 16-13 14z" opacity=".85" />
      <path d="M4 21C7 15 11 11 16 8" fill="none" stroke="#0008" strokeWidth="1.4" strokeLinecap="round" />
    </>,
  ],
  [
    "embers",
    "Embers",
    <>
      <circle cx="7" cy="19" r="2.4" />
      <circle cx="14" cy="16" r="1.9" />
      <circle cx="10" cy="11" r="1.4" opacity=".8" />
      <circle cx="18" cy="9" r="1.2" opacity=".7" />
      <circle cx="13" cy="5" r="1" opacity=".5" />
    </>,
  ],
  [
    "bubbles",
    "Bubbles",
    <>
      <circle cx="9" cy="14" r="6" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="18" cy="7" r="3.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path d="M5.8 13a3.5 3.5 0 0 1 2-2.6" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </>,
  ],
  [
    "notes",
    "Notes",
    <>
      <circle cx="7" cy="18" r="2.8" />
      <circle cx="17" cy="16" r="2.8" />
      <path d="M9 18V6l10-2v12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
    </>,
  ],
];

/** The styles drawn as a thing, not as a light. */
const SHAPED = new Set<MotionStyle>(["petals", "hearts", "leaves", "embers", "bubbles", "notes"]);
/** Motion set up with one click: the floating lights and how the background moves. */
const MOODS: { name: string; dust: boolean; motion?: Partial<Motion>; camera?: Partial<Camera> }[] = [
  { name: "None", dust: false },
  { name: "Calm", dust: true, motion: { style: "bokeh", colour: "own", direction: "up" }, camera: { move: "float" } },
  {
    name: "Love",
    dust: true,
    motion: { style: "hearts", colour: "own", direction: "up", beat: 0.4 },
    camera: { move: "zoom" },
  },
  {
    name: "Sakura",
    dust: true,
    motion: { style: "petals", colour: "own", direction: "down", wind: 0.4 },
    camera: { move: "side" },
  },
  {
    name: "Rainy",
    dust: true,
    motion: { style: "rain", colour: "own", direction: "down", amount: 1.4 },
    camera: { move: "zoom", speed: 0.7 },
  },
  {
    name: "Winter",
    dust: true,
    motion: { style: "snow", colour: "own", direction: "down", wind: 0.2 },
    camera: { move: "float" },
  },
  {
    name: "Autumn",
    dust: true,
    motion: { style: "leaves", colour: "own", direction: "down", wind: -0.4 },
    camera: { move: "side" },
  },
  {
    name: "Night",
    dust: true,
    motion: { style: "fireflies", colour: "own", direction: "up" },
    camera: { move: "zoom", speed: 0.7 },
  },
  {
    name: "Fire",
    dust: true,
    motion: { style: "embers", colour: "own", direction: "up", beat: 0.8 },
    camera: { move: "beat" },
  },
  {
    name: "Party",
    dust: true,
    motion: { style: "notes", colour: "theme", direction: "up", beat: 1 },
    camera: { move: "beat", power: 1.4 },
  },
];
const CAMERA_MOVES: [Camera["move"], string][] = [
  ["none", "Still"],
  ["zoom", "Slow zoom in and out"],
  ["side", "Side to side"],
  ["rise", "Up and down"],
  ["float", "Floating"],
  ["beat", "Jump on the bass"],
];

/** The effects each Play Card layer can have. */
const FX_TYPES: Record<EffectLayer, EffectType[]> = {
  photo: ["drop", "inner", "blur", "noise", "glass"],
  panel: ["drop", "inner", "blur", "noise", "glass"],
  title: ["drop", "blur", "glass"],
  list: ["drop", "blur", "glass"],
};

/** The effects each Glass List layer can have. */
const GLASS_FX_TYPES: Record<EffectLayer, EffectType[]> = {
  title: ["drop", "inner", "blur"],
  list: ["drop", "inner", "blur"],
  panel: ["drop", "inner", "blur"],
  photo: ["blur"],
};

/** The layout guide drawn over the preview, in percent of the frame, so it scales with it. */
const GUIDE = {
  columns: Array.from({ length: PLAY_GRID.columns }, (_, i) => area(PLAY_GRID, i + 1, 1, 1, PLAY_GRID.rows)),
  rows: Array.from({ length: PLAY_GRID.rows }, (_, i) => area(PLAY_GRID, 1, i + 1, PLAY_GRID.columns, 1)),
};
/** A first gradient for a Glass List colour: the colour, into a lighter one of it, left to right. */
const glassGradientFrom = (colour: string): Gradient => {
  const n = parseInt(colour.slice(1, 7), 16) || 0;
  const light = [16, 8, 0]
    .map((shift) =>
      Math.round(((n >> shift) & 255) * 0.6 + 255 * 0.4)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("");
  return {
    type: "linear",
    angle: 0,
    stops: [
      { at: 0, color: colour, opacity: 1 },
      { at: 1, color: `#${light}`, opacity: 1 },
    ],
  };
};
/** A box in the 1280 × 720 design, as a share of the preview. */
const designPercent = (r: { x: number; y: number; w: number; h: number }, W: number, H: number) => ({
  left: `${(r.x / W) * 100}%`,
  top: `${(r.y / H) * 100}%`,
  width: `${(r.w / W) * 100}%`,
  height: `${(r.h / H) * 100}%`,
});
const percent = (r: { x: number; y: number; w: number; h: number }) => ({
  left: `${(r.x / PLAY_GRID.w) * 100}%`,
  top: `${(r.y / PLAY_GRID.h) * 100}%`,
  width: `${(r.w / PLAY_GRID.w) * 100}%`,
  height: `${(r.h / PLAY_GRID.h) * 100}%`,
});

/** The layers of Play Card 16:9, as a design tool lists them; null is the page itself. */
const LAYER_LIST: [EffectLayer | null, string, string][] = [
  [null, "Page", "▭"],
  ["photo", "Photo card", "▣"],
  ["panel", "Panel", "▢"],
  ["title", "Title", "T"],
  ["list", "Song list", "≡"],
];

/** The corners an element is turned by, just outside its handles, and which way each one's arrow bends. */
const TURN_CORNERS: Partial<Record<Handle, number>> = { nw: 0, ne: 90, se: 180, sw: 270 };
const TURN_ENDS: Partial<Record<Handle, number>> = { w: -45, e: 135 };
/** The bent arrow of a design tool's rotate cursor, turned with the element. */
const turnCursor = (deg: number) => {
  const path = "M6 18A12 12 0 0 1 18 6M3 15l3 4 3-4M15 3l4 3-4 3";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke-linecap="round" stroke-linejoin="round"><g transform="rotate(${Math.round(deg)} 12 12)"><path d="${path}" stroke="#fff" stroke-width="4.5"/><path d="${path}" stroke="#000" stroke-width="2"/></g></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") 12 12, grab`;
};

/** Keeps the pointer for a drag; a pointer the browser no longer knows is simply not kept. */
const capture = (event: React.PointerEvent<Element>) => {
  try {
    event.currentTarget.setPointerCapture(event.pointerId);
  } catch {
    // Nothing to keep.
  }
};

const PANELS = "playlist-video-panels";
const FOLDED = "playlist-video-folded";
type Side = "left" | "right" | "bottom";
const ALL_OPEN: Record<Side, boolean> = { left: false, right: false, bottom: false };
const SIDE_NAMES: Record<Side, string> = { left: "left panel", right: "right panel", bottom: "timeline" };

/** The tab at an edge of the preview that hides the panel beside it, and brings it back. */
const Fold = ({ side, folded, onToggle }: { side: Side; folded: boolean; onToggle: () => void }) => (
  <button
    type="button"
    className={`fold ${side}${folded ? " folded" : ""}`}
    aria-expanded={!folded}
    aria-label={`${folded ? "Show" : "Hide"} the ${SIDE_NAMES[side]}`}
    title={`${folded ? "Show" : "Hide"} the ${SIDE_NAMES[side]}`}
    onClick={onToggle}
  >
    <svg viewBox="0 0 10 10" width="10" height="10" fill="none" stroke="currentColor" aria-hidden="true">
      <path d="M6.5 1.5 3 5l3.5 3.5" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  </button>
);
const PANEL_MIN = 220;
const PANEL_MAX = 520;

/**
 * The edge of a side panel: drag it to make the panel wider or narrower, double-click for the
 * usual width. Arrow keys work too.
 */
const Resizer = ({
  side,
  width,
  onChange,
}: {
  side: "left" | "right";
  width: number | null;
  onChange: (w: number | null) => void;
}) => {
  const start = useRef<{ x: number; w: number } | null>(null);
  const clampW = (w: number) => Math.round(Math.min(PANEL_MAX, Math.max(PANEL_MIN, w)));
  const current = (el: HTMLElement) => width ?? el.parentElement!.getBoundingClientRect().width;
  return (
    <div
      className={`resizer ${side}`}
      role="separator"
      aria-orientation="vertical"
      aria-label={`Width of the ${side} panel`}
      aria-valuemin={PANEL_MIN}
      aria-valuemax={PANEL_MAX}
      aria-valuenow={width ?? undefined}
      tabIndex={0}
      title="Drag to resize. Double-click for the usual width."
      onPointerDown={(event) => {
        capture(event);
        start.current = { x: event.clientX, w: current(event.currentTarget) };
        document.body.classList.add("resizing");
      }}
      onPointerMove={(event) => {
        if (!start.current) return;
        const moved = event.clientX - start.current.x;
        onChange(clampW(start.current.w + (side === "left" ? moved : -moved)));
      }}
      onPointerUp={() => {
        start.current = null;
        document.body.classList.remove("resizing");
      }}
      onPointerCancel={() => {
        start.current = null;
        document.body.classList.remove("resizing");
      }}
      onDoubleClick={() => onChange(null)}
      onKeyDown={(event) => {
        const grow = side === "left" ? 1 : -1;
        const step = event.shiftKey ? 40 : 10;
        if (event.key === "ArrowRight") onChange(clampW(current(event.currentTarget) + step * grow));
        if (event.key === "ArrowLeft") onChange(clampW(current(event.currentTarget) - step * grow));
      }}
    />
  );
};

const DEMO_TITLES = ["យប់ស្ងាត់", "ផ្លូវឆ្ងាយ", "ភ្លៀងធ្លាក់", "ពន្លឺផ្កាយ", "ខ្យល់ទន្លេ", "រាត្រីសួស្តី"];
// Like a design tool: what is in the video on the left, how it looks on the right.
const LEFT_TABS = ["Songs", "Templates", "Layers"] as const;
const TABS = ["Design", "Text", "Audio", "Short"] as const;
type LeftTab = (typeof LEFT_TABS)[number];
type Tab = (typeof TABS)[number];

const FONTS = [
  ...[500, 700, 900].map((weight) => ["Inter UI", `inter-latin-${weight}-normal`, weight] as const),
  ...[500, 700].map((weight) => ["Kantumruy UI", `kantumruy-pro-khmer-${weight}-normal`, weight] as const),
  ...[500, 700].map((weight) => ["Noto Khmer UI", `noto-sans-khmer-khmer-${weight}-normal`, weight] as const),
  // Focus List: its English words are in Tilt Warp.
  ["Tilt Warp UI", "tilt-warp-latin-400-normal", 400] as const,
  ["Vujahday Script UI", "vujahday-script-latin-400-normal", 400] as const,
  ["Vast Shadow UI", "vast-shadow-latin-400-normal", 400] as const,
  // Beast: its title and small lines.
  ...[600, 900].map((weight) => ["Montserrat UI", `montserrat-latin-${weight}-normal`, weight] as const),
];
/** Ready texts for the Headline of Focus List, in the order of its rows. */
const FOCUS_PICKS = {
  white: ["JK-INSPIRED", "TAE-INSPIRED"],
  amber: ["EMOTIONAL", "HEARTBREAK", "HEALING", "MEMORIES", "ROMANTIC", "FOCUS", "FOR FAMILY", "SNOWLIGHT"],
  eyebrow: [
    "ROMANTIC ORIGINAL SONGS",
    "SAD ORIGINAL SONGS",
    "GENTLE HEALING SONGS",
    "RAINY DAY ORIGINAL SONGS",
    "SWEET LOVE SONGS",
    "DEEP STUDY SONGS",
    "POWER ORIGINAL SONGS",
    "WINTER ORIGINAL SONGS",
  ],
  subtitle: [
    "ORIGINAL AI K-POP • ROMANTIC MELODIES ♡ COLLECTION • 2026",
    "ORIGINAL AI K-POP • SONGS FOR LONELY HEARTS ♡ COLLECTION • 2026",
    "ORIGINAL AI MUSIC • PEACEFUL ♡ COLLECTION • 2026",
    "ORIGINAL AI K-POP • SOFT & COZY MELODIES ♡ COLLECTION • 2026",
    "ORIGINAL AI K-POP • SWEET ROMANTIC MELODIES ♡ COLLECTION • 2026",
    "ORIGINAL AI MUSIC • SOFT & PEACEFUL MELODIES ♡ • 2026",
    "ORIGINAL AI K-POP • HIGH ENERGY & MOTIVATION ♡ COLLECTION • 2026",
    "ORIGINAL AI K-POP • COZY WINTER & LOVE SONGS ♡ COLLECTION • 2026",
  ],
} as const;
/** Names of the demo songs in Focus List, which is in English. */
const FOCUS_DEMO = [
  "The Home That Raised Me",
  "Grandma's Garden",
  "Mom's Humming In The Kitchen",
  "Dad's Old Radio",
  "Photographs On The Wall",
  "The Chair By The Window",
];
/** Names of the demo songs in Glass List, which is in Khmer. */
const GLASS_DEMO = [
  "ស្នាផ្លែកបណ្តោះអាសន្ន",
  "ទឹកភ្នែកលាក់បាំង",
  "រស់ព្រោះចាំមើលបងថៃគេ",
  "ភារកិច្ចការពារ",
  "សន្យាចាំនឹងរស់",
  "ទឹកភ្នែកសាក្សី",
];
/** Names of the demo songs in Phonk. */
const PHONK_DEMO = ["Midnight Drift", "Red Line Rush", "Ghost Engine", "Neon Revenge", "Dark Avenue", "Burnout City"];
/** Names of the demo songs in Beast. */
const BEAST_DEMO = ["Iron Hour", "No Mercy Set", "Night Shift", "Last Rep", "Cold Steel", "Unchained"];
const loadFonts = () =>
  Promise.all(
    FONTS.map(async ([family, file, weight]) => {
      const face = new FontFace(family, `url(./fonts/${file}.woff2)`, { weight: String(weight) });
      // A missing font only changes the look; the page still opens.
      document.fonts.add(await face.load().catch((error) => (console.warn(`Font ${file}:`, error), face)));
    }),
  );

/** Fetches a file of the site, failing with a clear reason. */
const fetchBlob = async (path: string) => {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`${path} (${response.status})`);
  return response.blob();
};

/** Songs are MP3 or M4A files, or MP4 videos whose sound is kept. */
const isAudio = (file: File) =>
  isVideo(file) ||
  /\.(mp3|m4a)$/i.test(file.name) ||
  ["audio/mpeg", "audio/mp3", "audio/mp4", "audio/x-m4a", "audio/m4a"].includes(file.type);
const titleFrom = (name: string) => name.replace(/\.[^.]+$/, "").replace(/^\d+[\s._-]+/, "") || name;
const ICONS = {
  play: "M7 4.5v15l12-7.5z",
  add: "M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6z",
  check: "M9.5 16.2 5.3 12l-1.4 1.4 5.6 5.6L20.1 8.4 18.7 7z",
  image: "M5 5h14v14H5zm2 2v8.6l3-3 2.5 2.5 3.5-4.1 1 1.2V7zm2.5 1.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3z",
  pause: "M7 5h3.5v14H7zM13.5 5H17v14h-3.5z",
  up: "M12 7l6 7-1.6 1.4L12 10.2l-4.4 5.2L6 14z",
  down: "M12 17l-6-7 1.6-1.4 4.4 5.2 4.4-5.2L18 10z",
  copy: "M16 1H4a2 2 0 0 0-2 2v14h2V3h12zm3 4H8a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2zm0 16H8V7h11z",
  edit: "M3 17.25V21h3.75L17.81 9.94l-3.75-3.75zM20.71 7.04a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75z",
  remove: "M6.4 5L12 10.6 17.6 5 19 6.4 13.4 12l5.6 5.6-1.4 1.4-5.6-5.6L6.4 19 5 17.6 10.6 12 5 6.4z",
};
const Icon = ({ name }: { name: keyof typeof ICONS }) => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
    <path d={ICONS[name]} />
  </svg>
);

/** A small square of the photo, cropped to fill, like the image chip in a design tool's fill row. */
const PhotoChip = ({ photo }: { photo: ImageBitmap | null }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (!ctx || !photo) return;
    const side = Math.min(photo.width, photo.height);
    ctx.clearRect(0, 0, 64, 64);
    ctx.drawImage(photo, (photo.width - side) / 2, (photo.height - side) / 2, side, side, 0, 0, 64, 64);
  }, [photo]);
  return <canvas ref={ref} className="chip" width={64} height={64} aria-hidden="true" />;
};

/** A real frame of the video, small. */
/** The template designs; each can have its own photo. */
const DESIGNS = [
  "classic",
  "card",
  "poster",
  "cover",
  "sthea",
  "play",
  "focus",
  "glass",
  "phonk",
  "beast",
  "hustle",
] as const;
/** The words a template opens with the first time: its own, never those of the template used before it. */
const firstWords = (look: Look): Words => ({
  ...DEFAULTS.words,
  ...TEMPLATES.find((t) => designOf(t.look) === designOf(look))?.words,
});
/** The built-in template that uses a design, by name. */
const designName = (design: string) => TEMPLATES.find((t) => designOf(t.look) === design)?.name ?? "this template";

/**
 * Songs for drawing the card of a template that has none yet, so it still shows its design: the
 * demo names, with a gentle made-up sound for the bars. Never played or saved.
 */
const samples: Record<string, Song[]> = {};
const sampleSongs = (kind: string): Song[] =>
  (samples[kind] ??= (
    kind === "focus"
      ? FOCUS_DEMO
      : kind === "glass"
        ? GLASS_DEMO
        : kind === "phonk"
          ? PHONK_DEMO
          : kind === "beast"
            ? BEAST_DEMO
            : DEMO_TITLES
  ).map((title, i) => {
    const frames = 200 * FPS;
    const levels = new Uint8Array(frames * BANDS);
    for (let k = 0; k < levels.length; k++) {
      const b = k % BANDS;
      levels[k] = Math.round(150 * (1 - b / BANDS) * (0.6 + 0.4 * Math.sin(k / BANDS / 7 + b)));
    }
    return { id: `sample-${kind}-${i}`, title, blob: new Blob(), frames, levels };
  }));

type ThumbOwn = { photo: ImageBitmap; frame: PhotoFrame; cutout?: ImageBitmap };
const Thumb = ({ scene, look, own }: { scene: Scene; look: Look; own?: ThumbOwn }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  const { songs, photos, band } = scene;
  const hustle = designOf(look) === "hustle";
  const backdrop = hustle ? own?.cutout : undefined;
  const backdrops = hustle ? scene.backdrops : undefined;
  const photo = own?.photo ?? scene.photo;
  const settings = own ? { ...scene.settings, photo: own.frame } : scene.settings;
  useEffect(() => {
    const timer = setTimeout(() => {
      if (!ref.current) return;
      const landscape: Settings = { ...settings, layout: "landscape", look };
      // Hustle shows its flash, which is what it is about.
      const at = hustle ? Math.round((hustleOf(look).start + 0.5) * FPS) : songs.length > 1 ? songs[0].frames + 90 : 90;
      new Renderer(ref.current, 0.25).draw(
        { settings: landscape, songs, photo, photos, band, backdrop, backdrops },
        Math.min(at, totalFrames(songs) - 1),
      );
    }, 250);
    return () => clearTimeout(timer);
  }, [settings, songs, photo, photos, band, backdrop, backdrops, hustle, look, own]);
  return <canvas ref={ref} width={480} height={270} />;
};

/** No songs yet. */
const NO_SONGS: Song[] = [];

/** The inputs that are typed in. */
const TYPED = "input:not([type=radio], [type=checkbox], [type=range], [type=color], [type=file], [type=button])";

/** What Undo brings back of a template's style, besides what each song has of its own. */
type Style = { look: Look; words: Words; frame?: PhotoFrame; photo: ImageBitmap | null };
/** One step of Undo: the songs before it, and the style when that is what changed. */
type Step = { songs: Song[]; style?: Style };
/** What a song can have of its own, without its photo. */
const OWN_STYLE = ["look", "words", "frame", "dim", "volume", "fadeIn", "fadeOut"] as const;
/** The names of the settings that differ between two styles. */
const styleChanges = (a: Style & { songs: Song[] }, b: Style & { songs: Song[] }) => {
  const found: string[] = [];
  const compare = (x: object = {}, y: object = {}, name: string) => {
    if (x === y) return;
    for (const key of new Set([...Object.keys(x), ...Object.keys(y)])) {
      const [v, w] = [x, y].map((part) => (part as Record<string, unknown>)[key]);
      if (v !== w && JSON.stringify(v) !== JSON.stringify(w)) found.push(`${name}.${key}`);
    }
  };
  compare(a.look, b.look, "look");
  compare(a.words, b.words, "words");
  // A new photo starts with a crop of its own: that is not a change of the crop.
  if (a.photo === b.photo) compare(a.frame, b.frame, "frame");
  if (a.songs === b.songs) return found;
  const before = new Map(a.songs.map((s) => [s.id, s]));
  for (const song of b.songs) {
    const old = before.get(song.id);
    if (!old || old === song) continue;
    compare(old.look, song.look, `${song.id}.look`);
    compare(old.words, song.words, `${song.id}.words`);
    if (old.photo === song.photo) compare(old.frame, song.frame, `${song.id}.frame`);
    for (const key of ["dim", "volume", "fadeIn", "fadeOut"] as const)
      if (old[key] !== song[key]) found.push(`${song.id}.${key}`);
  }
  return found;
};
/** The song with the style it had in `before`; its photo stays, with its crop when it is another one. */
const withStyle = (song: Song, before: Song[]): Song => {
  const old = before.find((s) => s.id === song.id);
  if (!old || OWN_STYLE.every((key) => old[key] === song[key])) return song;
  const next = { ...song, ...Object.fromEntries(OWN_STYLE.map((key) => [key, old[key]])) };
  return old.photo === song.photo ? next : { ...next, frame: song.frame };
};
/** A song of an earlier list, with the photo it has now. */
const withPhoto = (song: Song, now: Song[]): Song => {
  const same = now.find((s) => s.id === song.id);
  return !same || same.photo === song.photo ? song : { ...song, photo: same.photo, frame: same.frame };
};

/** Whose figure is cut out in Beast: a template's, by its key, or one song's. */
type FigureTarget = { key: string; song: string | null };

export const App = () => {
  const [settings, setSettings] = useState(storage.loadSettings);
  /** Each template design's own songs: adding, moving or removing a song changes only that list. */
  const [lists, setLists] = useState<Record<string, Song[]>>({});
  /** The shared photo: used by every template that has no photo of its own. */
  const [photo, setPhoto] = useState<ImageBitmap | null>(null);
  /** Photos of single templates, by design: Replace changes only the template in use. */
  const [designPhotos, setDesignPhotos] = useState<Record<string, ImageBitmap>>({});
  const design = designOf(settings.look);
  /** The key of the template in use: its design, or the id of a duplicated template. */
  const slot = keyOf(settings.look);
  /** Every template's key: the designs, then the duplicated templates. */
  const allKeys: string[] = [...DESIGNS, ...(settings.copies ?? []).map((c) => c.id)];
  /** The design a template key draws with. */
  const designAt = (key: string) => settings.copies?.find((c) => c.id === key)?.design ?? key;
  /** A template's name: the one you gave it, else its own. */
  const nameOf = (key: string) =>
    settings.names?.[key] ?? settings.copies?.find((c) => c.id === key)?.name ?? designName(key);
  const designRef = useRef(slot);
  designRef.current = slot;
  const songs = lists[slot] ?? NO_SONGS;
  const setSongsIn = useCallback(
    (d: string, next: Song[] | ((list: Song[]) => Song[])) =>
      setLists((all) => ({ ...all, [d]: typeof next === "function" ? next(all[d] ?? []) : next })),
    [],
  );
  const listsNow = useRef(lists);
  listsNow.current = lists;
  /** Changes the songs of the template in use. */
  const setSongs = useCallback(
    (next: Song[] | ((list: Song[]) => Song[])) => setSongsIn(designRef.current, next),
    [setSongsIn],
  );
  /**
   * Undo and redo, as in a video editor: for the song list (cuts, names, removals, order) and for
   * the style and words, of all songs or of one. Each template keeps its own steps, so undoing in
   * one never changes another.
   */
  const history = useRef<Record<string, { undo: Step[]; redo: Step[] }>>({});
  const [, setSteps] = useState(0);
  const stepsOf = (d: string) => (history.current[d] ??= { undo: [], redo: [] });
  const addStep = (d: string, step: Step) => {
    const steps = stepsOf(d);
    steps.undo.push(step);
    if (steps.undo.length > 100) steps.undo.shift();
    steps.redo = [];
    setSteps((n) => n + 1);
  };
  /** Keeps the list as it is now, before a change, so the change can be undone. */
  const remember = (d = designRef.current) => {
    const songs = listsNow.current[d] ?? [];
    // The same list twice is one step: nothing changed between them.
    const last = stepsOf(d).undo.at(-1);
    if (last && !last.style && last.songs === songs) return;
    addStep(d, { songs });
  };
  const ownPhoto = designPhotos[slot] ?? null;
  /** The style and words as they are now. A change to them is a step by itself: see the effect below. */
  const styleNow = useRef<Style & { slot: string; songs: Song[] }>(null!);
  const shown = {
    slot,
    songs,
    look: settings.look,
    words: settings.words,
    frame: settings.frames?.[slot],
    photo: ownPhoto,
  };
  styleNow.current ??= shown;
  /** The next change comes from Undo, Redo or a change that kept its own step. */
  const kept = useRef(false);
  const lastEdit = useRef<{ what: string[]; at: number; step: Step | null }>({ what: [], at: 0, step: null });
  useEffect(() => {
    const was = styleNow.current;
    if ((Object.keys(shown) as (keyof typeof shown)[]).every((k) => was[k] === shown[k])) return;
    styleNow.current = shown;
    const skip = kept.current || !ready || was.slot !== slot;
    kept.current = false;
    if (skip) return;
    const what = styleChanges(was, shown);
    if (!what.length) return;
    const edit = lastEdit.current;
    const at = Date.now();
    // One drag of a slider, or one typed word, is one step.
    const goesOn =
      at - edit.at < 800 && edit.step === stepsOf(slot).undo.at(-1) && what.every((name) => edit.what.includes(name));
    const step = goesOn ? edit.step : { songs: was.songs, style: was };
    if (!goesOn) addStep(slot, step!);
    lastEdit.current = { what: goesOn ? edit.what : what, at, step };
  });
  /** Pictures of deleted image elements, for when Undo brings the element back. */
  const deletedPics = useRef(new Map<string, Blob>());
  const stepBack = (redo: boolean) => {
    const d = designRef.current;
    const steps = stepsOf(d);
    const [from, to] = redo ? [steps.redo, steps.undo] : [steps.undo, steps.redo];
    const step = from.pop();
    if (!step) return;
    const now = listsNow.current[d] ?? [];
    // As last drawn: a notice’s Undo runs from an earlier drawing.
    const drawn = styleNow.current;
    to.push({ songs: now, style: step.style && drawn });
    const list = step.style ? now.map((song) => withStyle(song, step.songs)) : step.songs.map((s) => withPhoto(s, now));
    for (const song of list) if (!song.id.startsWith("demo-") && !now.includes(song)) void storage.saveSong(song);
    kept.current = true;
    setSongsIn(d, list);
    const { style } = step;
    if (style)
      setSettings((s) => ({
        ...s,
        look: style.look,
        words: style.words,
        // The crop belongs to the photo it was made for.
        frames: style.photo === drawn.photo ? { ...s.frames, [d]: style.frame } : s.frames,
      }));
    for (const el of [style?.look, ...list.map((s) => s.look)].flatMap((l) => l?.elements ?? [])) {
      const blob = deletedPics.current.get(el.id);
      if (blob) void storage.savePicture(`el:${el.id}`, blob);
    }
    setNotice(null);
    setSteps((n) => n + 1);
  };
  /** Undo for the notice of the change just made: one step back, or `other` when more was changed since. */
  const undoOf = (other: () => void) => {
    const d = designRef.current;
    const step = stepsOf(d).undo.at(-1);
    return () => {
      if (designRef.current === d && stepsOf(d).undo.at(-1) === step) stepBack(false);
      else other();
    };
  };
  /**
   * The figure that comes with Beast: it needs a cut-out picture, so it does not use the shared
   * photo. Null while it loads; undefined when it could not be loaded.
   */
  const [beastPic, setBeastPic] = useState<ImageBitmap | null | undefined>(null);
  useEffect(() => {
    let live = true;
    fetchBlob("./templates/beast.webp")
      .then(openPhoto)
      .catch((error) => void console.warn("Figure:", error))
      .then((picture) => live && setBeastPic(picture ?? undefined));
    return () => {
      live = false;
    };
  }, []);
  /** The photo of a template: its own, else the one it comes with, else the shared one. */
  const photoOf = (d: string) =>
    designPhotos[d] ?? (designAt(d) === "beast" && beastPic !== undefined ? beastPic : photo);
  const shownPhoto = photoOf(slot);
  /** The crop of a design's photo: each design has its own, so moving one photo moves no other. */
  const frameOf = (d: string) =>
    settings.frames?.[d] ?? (designPhotos[d] || designAt(d) === "beast" ? DEFAULTS.photo : settings.photo);
  const [scope, setScope] = useState<"all" | "song">("all");
  const [photos, setPhotos] = useState<Record<string, ImageBitmap>>({});
  /** Play Card: your own picture behind the playing song in the list. */
  const [band, setBand] = useState<ImageBitmap | null>(null);
  /** Play Card: each template's own background picture, by design. */
  const [backdrops, setBackdrops] = useState<Record<string, ImageBitmap>>({});
  /** Play Card: songs' own background pictures, by song id. */
  const [songBacks, setSongBacks] = useState<Record<string, ImageBitmap>>({});
  const checkedBacks = useRef(new Set<string>());
  /** Play Card: songs' own pictures behind their playing row, by song id. */
  const [songBands, setSongBands] = useState<Record<string, ImageBitmap>>({});
  /** Play Card: each template's own picture for the panel's image fill, by design. */
  const [panelPics, setPanelPics] = useState<Record<string, ImageBitmap>>({});
  const [mine, setMine] = useState<Template[]>(storage.loadTemplates);
  const [leftTab, setLeftTab] = useState<LeftTab>("Templates");
  const [chosenTab, setTab] = useState<Tab>("Design");
  const [short, setShort] = useState(storage.loadShort);
  const shortEnd = useRef<number | null>(null);
  const [ready, setReady] = useState(false);
  const [adding, setAdding] = useState("");
  const [notice, setNotice] = useState<{
    text: string;
    undo?: () => void;
    action?: { label: string; run: () => void };
  } | null>(null);
  // A message goes away by itself after 10 seconds; a new one starts its own 10 seconds.
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 10_000);
    return () => clearTimeout(timer);
  }, [notice]);
  /** Files dragged over the page: songs and photos, or overlay videos over Hustle's settings. */
  const [dropping, setDropping] = useState<"files" | "overlays" | null>(null);
  const dropTimer = useRef(0);
  const [exporting, setExporting] = useState(false);
  /** The export goes on in a corner of the page while you do something else. */
  const [exportBack, setExportBack] = useState(false);
  const [exportPhase, setExportPhase] = useState<ExportPhase>("choose");
  const [exportFar, setExportFar] = useState("");
  const onExportPhase = useCallback((phase: ExportPhase, far: string) => {
    setExportPhase(phase);
    setExportFar(far);
  }, []);
  /** A new number is a new export window. */
  const [exportTurn, setExportTurn] = useState(0);
  const previewOff = exporting && !exportBack;
  const [uploading, setUploading] = useState(false);
  const [thumbnail, setThumbnail] = useState(false);
  // The page opens on the projects, as a video editor does.
  const [home, setHome] = useState(true);
  const [details, setDetails] = useState(false);
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  const screen = useRef<HTMLDivElement>(null);
  const [templateName, setTemplateName] = useState("");
  /** The template whose name is being changed, by key (mine:<name> for one of yours). */
  const [renaming, setRenaming] = useState<string | null>(null);
  const renameCancel = useRef(false);
  const [guide, setGuide] = useState(false);
  const [pickedLayer, setLayer] = useState<TextLayer>("title");
  const [fxLayer, setFxLayer] = useState<EffectLayer>("photo");
  const timelineDrag = useRef<{ y: number; h: number } | null>(null);
  /** Widths of the side panels you dragged, in px; null is the usual width. */
  const [widths, setWidths] = useState<{ left: number | null; right: number | null; bottom?: number | null }>(() => {
    try {
      return { left: null, right: null, bottom: null, ...JSON.parse(localStorage.getItem(PANELS) ?? "{}") };
    } catch {
      return { left: null, right: null, bottom: null };
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(PANELS, JSON.stringify(widths));
    } catch {
      // Not remembered in private browsing; still works.
    }
  }, [widths]);
  /** The panels hidden to give the preview more room. */
  const [folded, setFolded] = useState<Record<Side, boolean>>(() => {
    try {
      return { ...ALL_OPEN, ...JSON.parse(localStorage.getItem(FOLDED) ?? "{}") };
    } catch {
      return ALL_OPEN;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(FOLDED, JSON.stringify(folded));
    } catch {
      // Not remembered in private browsing; still works.
    }
  }, [folded]);
  const fold = (side: Side) => setFolded((f) => ({ ...f, [side]: !f[side] }));
  const allFolded = folded.left && folded.right && folded.bottom;
  const foldAll = () => setFolded(allFolded ? ALL_OPEN : { left: true, right: true, bottom: true });
  /** Play Card 16:9: the layer selected in the preview or the layer list, as in a design tool; null is the page. */
  const [sel, setSel] = useState<EffectLayer | null>(null);
  /** The part of the preview under the pointer: a settings layer, or "credit" for the line below the name. */
  const [hoverLayer, setHoverLayer] = useState<EffectLayer | "credit" | null>(null);
  /** The layer chosen in the layers panel, by id; it names a part inside a selectable layer too. */
  const [activeNode, setActiveNode] = useState("page");
  /** Templates without a layers panel: the track picked on the timeline, for its animation settings. */
  const [pickedTrack, setPickedTrack] = useState<TrackId | null>(null);
  /** The song picked on the timeline's audio track. */
  const [selSong, setSelSong] = useState<string | null>(null);
  // Elements you draw with the toolbar: the tool in hand, the element picked, and their pictures.
  const [tool, setTool] = useState<Tool>("move");
  const [selEl, setSelEl] = useState<string | null>(null);
  const [hoverEl, setHoverEl] = useState<string | null>(null);
  /** While an element is turned by a corner, its angle shows in place of its size. */
  const [turning, setTurning] = useState(false);
  // A layer just picked shows its settings from the top, wherever the panel was scrolled to.
  useEffect(() => {
    if (selEl) document.getElementById("tab-panel")?.scrollTo({ top: 0 });
  }, [selEl]);
  const [overClips, setOverClips] = useState<Record<string, OverlayClip>>({});
  const [elPics, setElPics] = useState<Record<string, ImageBitmap>>({});
  const elDrag = useRef<{
    mode: "create" | "move" | "resize" | "turn";
    id: string;
    handle?: Handle;
    x: number;
    y: number;
    orig: DesignElement;
    moved: boolean;
    /** Alt was held: the first move leaves the element where it was and drags a copy of it. */
    copy?: boolean;
  } | null>(null);
  const elementsNow = useRef<DesignElement[]>([]);
  const imageInput = useRef<HTMLInputElement>(null);
  const replaceFor = useRef<string | null>(null);
  const keys = useRef<(event: KeyboardEvent) => void>(() => undefined);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => keys.current(event);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const selectLayer = (next: EffectLayer | null) => {
    setActiveNode(next ?? "page");
    setSel(next);
    if (next) setFxLayer(next);
    if (next === "title" || next === "list") setLayer(next);
  };
  /** Font names offered in the font boxes; the fonts on this computer are added on request. */
  const [fontNames, setFontNames] = useState<string[]>([
    PLAY_TYPE.title.font,
    PLAY_TYPE.list.font,
    "Kantumruy Pro",
    "Noto Sans Khmer",
    "Montserrat",
    "Inter",
    "Tilt Warp",
    "Vast Shadow",
    "Vujahday Script",
  ]);
  const [allFonts, setAllFonts] = useState(false);
  /** Adds the fonts on this computer when the visitor has already allowed it; never asks. */
  const knownFonts = async () => {
    if (allFonts) return;
    try {
      const { state } = await navigator.permissions.query({ name: "local-fonts" as PermissionName });
      if (state === "granted") await listFonts(true);
    } catch {
      // This browser cannot list fonts; the fonts of the app are still there.
    }
  };
  const listFonts = async (quiet = false) => {
    // The browser asks the visitor once.
    if (!canListFonts()) {
      if (!quiet)
        setNotice({ text: "This browser cannot list your fonts. Type the font name as it appears in Figma." });
      return;
    }
    try {
      const names = await readInstalled();
      if (!names.length) throw new Error("no fonts shared");
      setFontNames((own) => [...new Set([...own, ...names])].sort((a, b) => a.localeCompare(b)));
      setAllFonts(true);
    } catch {
      if (!quiet)
        setNotice({ text: "Fonts were not shared. Click the icon left of the address, allow Fonts, and try again." });
    }
  };
  const [position, setPosition] = useState(0);
  const canvas = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  /** Hustle: the drag moves the cut-out, not the background. */
  const cutoutDrag = useRef(false);
  /** Dragging the title or the line below the name in the preview: where it started, and its X and Y then. */
  const textDrag = useRef<{ which: "title" | "credit" | "list"; x: number; y: number; cx: number; cy: number } | null>(
    null,
  );
  const saveTimer = useRef<ReturnType<typeof setTimeout>>();
  /** The songs changed since the last save: several can change at once. */
  const toSave = useRef(new Set<string>());
  const songsNow = useRef<Song[]>([]);
  const player = usePlayer(songs);

  const { look, words, layout } = settings;
  const setLook = (change: Partial<Look>) => setSettings((s) => ({ ...s, look: { ...s.look, ...change } }));
  const setWords = (change: Partial<Words>) => setSettings((s) => ({ ...s, words: { ...s.words, ...change } }));
  const total = totalFrames(songs);
  // Shorts are 9:16 only.
  const portrait = layout === "portrait";
  const clip = useMemo(() => (portrait ? clipOf(songs, short) : null), [portrait, songs, short]);
  const tab: Tab = chosenTab === "Short" && !clip ? "Design" : chosenTab;

  // First visit: open with the demo. Later visits: open the last work.
  useEffect(() => {
    let live = true;
    let nothingSaved = false;
    (async () => {
      // The one song list of earlier versions stays with the template that was in use.
      await storage.migrateOrder(designOf(settings.look));
      const [savedPhoto] = await Promise.all([storage.loadPhoto(), loadFonts(), bringSavedFonts()]);
      const saved = await Promise.all(allKeys.map(async (d) => [d, await storage.loadSongs(d)] as const));
      nothingSaved = saved.every(([, list]) => !list);
      // Deleted copies of templates first, so their songs are forgotten too.
      void storage
        .pruneCopies(allKeys.filter((k) => k.startsWith("copy-")))
        .then(() => storage.pruneSongs())
        .then(() => storage.pruneOverlays());
      const picture = await (savedPhoto ? openPhoto(savedPhoto).catch(() => null) : Promise.resolve(null)).then(
        async (own) => own ?? openPhoto(await fetchBlob("./demo/background.jpg")),
      );
      if (!live) return;
      setPhoto(picture);
      const own: Record<string, ImageBitmap> = {};
      for (const [, list] of saved)
        for (const song of list ?? []) {
          const bitmap = song.photo ? await openPhoto(song.photo).catch(() => null) : null;
          if (bitmap) own[song.id] = bitmap;
        }
      // A template without songs of its own opens with the demo music, its own copy of it.
      const demo = saved.some(([, list]) => !list)
        ? await Promise.all(
            DEMO_TITLES.map(async (title, i) => {
              const path = `./demo/song-${i + 1}.mp3`;
              const blob = await fetchBlob(path);
              const measured = await analyse(blob).catch((error) => {
                throw new Error(`this browser cannot play ${path} (${error})`);
              });
              return { title, blob, ...measured };
            }),
          )
        : [];
      if (!live) return;
      setPhotos(own);
      setLists(
        Object.fromEntries(
          saved.map(([d, list]) => [
            d,
            list ??
              demo.map((song, i): Song => ({
                ...song,
                id: `demo-${d}-${i}`,
                // Focus List is an English template: its demo songs have English names.
                ...(designAt(d) === "focus" && FOCUS_DEMO[i] ? { title: FOCUS_DEMO[i] } : {}),
                ...(designAt(d) === "glass" && GLASS_DEMO[i] ? { title: GLASS_DEMO[i] } : {}),
                ...(designAt(d) === "phonk" && PHONK_DEMO[i] ? { title: PHONK_DEMO[i] } : {}),
                ...(designAt(d) === "beast" && BEAST_DEMO[i] ? { title: BEAST_DEMO[i] } : {}),
              })),
          ]),
        ),
      );
      player.seek(0);
      setReady(true);
    })().catch((error) => {
      console.error("Demo:", error);
      if (!live) return;
      // Without the demo the page still works: the visitor can add their own songs.
      // Not when saved work could not be read, so it is never overwritten.
      if (nothingSaved) setReady(true);
      setNotice({ text: `The demo could not be loaded: ${error instanceof Error ? error.message : error}` });
    });
    return () => {
      live = false;
    };
    // Runs once, on opening the page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => storage.saveSettings(settings), [settings]);
  useEffect(() => storage.saveShort(short), [short]);
  // Each template's list is saved when it changes; a list with demo songs is not saved.
  const savedLists = useRef<Record<string, Song[]>>({});
  useEffect(() => {
    if (!ready) return;
    for (const [d, list] of Object.entries(lists)) {
      if (savedLists.current[d] === list) continue;
      savedLists.current[d] = list;
      if (!list.some((song) => song.id.startsWith("demo-"))) void storage.saveOrder(d, list);
    }
  }, [lists, ready]);
  // Another template, other songs: start from its beginning.
  const shownDesign = useRef(slot);
  useEffect(() => {
    if (shownDesign.current === slot) return;
    shownDesign.current = slot;
    player.seek(0);
    setPickedTrack(null);
    setSelSong(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slot]);

  /** Hustle's overlay videos: opened while the template or one of its songs uses them. */
  const overIds = [
    ...new Set(
      [settings.look, ...songs.map((s) => s.look)].flatMap((l) => l?.hustle?.overlays?.map((o) => o.id) ?? []),
    ),
  ].join(" ");
  const overNow = useRef(overIds);
  overNow.current = overIds;
  useEffect(() => {
    const uses = (id: string) => overNow.current.split(" ").includes(id);
    setOverClips((all) => {
      const gone = Object.keys(all).filter((id) => !uses(id));
      if (!gone.length) return all;
      // Closed after the picture is drawn without them.
      setTimeout(() => gone.forEach((id) => !uses(id) && all[id].close()), 500);
      return Object.fromEntries(Object.entries(all).filter(([id]) => uses(id)));
    });
    for (const id of overIds.split(" ").filter(Boolean)) {
      if (overClips[id]) continue;
      void storage.loadPicture(`over:${id}`).then(async (blob) => {
        const clip = blob && (await OverlayClip.open(blob));
        if (!clip) return;
        setOverClips((all) => {
          if (all[id] || !uses(id)) {
            clip.close();
            return all;
          }
          return { ...all, [id]: clip };
        });
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [overIds]);

  songsNow.current = songs;
  const designFrame = frameOf(slot);
  const sceneSettings = useMemo(() => ({ ...settings, photo: designFrame }), [settings, designFrame]);
  const scene = useMemo(
    () =>
      shownPhoto
        ? {
            settings: sceneSettings,
            songs,
            photo: shownPhoto,
            photos,
            band: band ?? undefined,
            backdrop: backdrops[slot],
            backdrops: songBacks,
            bands: songBands,
            panelPicture: panelPics[slot],
            pictures: elPics,
            overlays: overClips,
          }
        : null,
    [
      sceneSettings,
      songs,
      shownPhoto,
      photos,
      band,
      backdrops,
      songBacks,
      songBands,
      panelPics,
      slot,
      elPics,
      overClips,
    ],
  );

  useEffect(() => {
    let live = true;
    void Promise.all(
      allKeys.map(async (d) => {
        const blob = await storage.loadPicture(`photo:${d}`);
        return [d, blob ? await openPhoto(blob).catch(() => null) : null] as const;
      }),
    ).then((list) => {
      const own: Record<string, ImageBitmap> = {};
      for (const [d, bitmap] of list) if (bitmap) own[d] = bitmap;
      if (live) setDesignPhotos(own);
    });
    return () => {
      live = false;
    };
  }, []);

  /** Set further down: a new picture in Beast is cut out by itself, and the photo of an older one forgotten. */
  const newFigure = useRef<(target: FigureTarget, file: File) => void>(() => undefined);
  const forgetWhole = useRef<(key: string) => void>(() => undefined);
  /** Gives the template in use its own photo, or null: back to the shared photo. */
  const setTemplatePhoto = useCallback(async (file: File | null) => {
    const d = designRef.current;
    if (!file) {
      setDesignPhotos(({ [d]: _gone, ...rest }) => rest);
      void storage.savePicture(`photo:${d}`, null);
      forgetWhole.current(d);
      return true;
    }
    try {
      const bitmap = await openPhoto(file);
      setDesignPhotos((all) => ({ ...all, [d]: bitmap }));
      setSettings((s) => ({ ...s, frames: { ...s.frames, [d]: DEFAULTS.photo } }));
      void storage.savePicture(`photo:${d}`, file);
      forgetWhole.current(d);
      newFigure.current({ key: d, song: null }, file);
      return true;
    } catch {
      return false;
    }
  }, []);

  useEffect(() => {
    let live = true;
    void storage.loadPicture("band-photo").then(async (blob) => {
      const bitmap = blob ? await openPhoto(blob).catch(() => null) : null;
      if (live && bitmap) setBand(bitmap);
    });
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    let live = true;
    void Promise.all(
      allKeys.map(async (d) => {
        const blob = await storage.loadPicture(`back:${d}`);
        return [d, blob ? await openPhoto(blob).catch(() => null) : null] as const;
      }),
    ).then((list) => {
      const own: Record<string, ImageBitmap> = {};
      for (const [d, bitmap] of list) if (bitmap) own[d] = bitmap;
      if (live) setBackdrops(own);
    });
    return () => {
      live = false;
    };
  }, []);
  useEffect(() => {
    let live = true;
    void Promise.all(
      allKeys.map(async (d) => {
        const blob = await storage.loadPicture(`panel:${d}`);
        return [d, blob ? await openPhoto(blob).catch(() => null) : null] as const;
      }),
    ).then((list) => {
      const own: Record<string, ImageBitmap> = {};
      for (const [d, bitmap] of list) if (bitmap) own[d] = bitmap;
      if (live) setPanelPics(own);
    });
    return () => {
      live = false;
    };
  }, []);
  /** Gives this template's panel a picture for its image fill, or null to take it away. */
  const setPanelPic = async (file: File | null) => {
    const d = designRef.current;
    if (!file) {
      setPanelPics(({ [d]: _gone, ...rest }) => rest);
      void storage.savePicture(`panel:${d}`, null);
      return;
    }
    try {
      const bitmap = await openPhoto(file);
      setPanelPics((all) => ({ ...all, [d]: bitmap }));
      void storage.savePicture(`panel:${d}`, file);
    } catch {
      setNotice({ text: `${file.name} could not be opened as a picture.` });
    }
  };
  // Songs' own background pictures, read once for each song as it shows up in a list.
  useEffect(() => {
    if (!ready) return;
    const ids = Object.values(lists)
      .flat()
      .map((s) => s.id)
      .filter((id) => !checkedBacks.current.has(id));
    if (!ids.length) return;
    for (const id of ids) checkedBacks.current.add(id);
    void Promise.all(
      ids.map(async (id) => {
        const blob = await storage.loadPicture(`back:song:${id}`);
        return [id, blob ? await openPhoto(blob).catch(() => null) : null] as const;
      }),
    ).then((list) => {
      const found = list.filter((entry): entry is readonly [string, ImageBitmap] => entry[1] !== null);
      if (found.length) setSongBacks((all) => ({ ...all, ...Object.fromEntries(found) }));
    });
    void Promise.all(
      ids.map(async (id) => {
        const blob = await storage.loadPicture(`band:${id}`);
        return [id, blob ? await openPhoto(blob).catch(() => null) : null] as const;
      }),
    ).then((list) => {
      const found = list.filter((entry): entry is readonly [string, ImageBitmap] => entry[1] !== null);
      if (found.length) setSongBands((all) => ({ ...all, ...Object.fromEntries(found) }));
    });
  }, [lists, ready]);
  /** Gives one song its own picture behind its playing row, or null: the one for all songs again. */
  const setSongBand = async (id: string, file: File | null) => {
    if (!file) {
      setSongBands(({ [id]: _gone, ...rest }) => rest);
      void storage.savePicture(`band:${id}`, null);
      return;
    }
    try {
      const bitmap = await openPhoto(file);
      setSongBands((all) => ({ ...all, [id]: bitmap }));
      void storage.savePicture(`band:${id}`, file);
    } catch {
      setNotice({ text: `${file.name} could not be opened as a picture.` });
    }
  };
  /** Gives one song its own background picture, or null: the template's again. */
  const setSongBack = async (id: string, file: File | null) => {
    if (!file) {
      setSongBacks(({ [id]: _gone, ...rest }) => rest);
      void storage.savePicture(`back:song:${id}`, null);
      return;
    }
    try {
      const bitmap = await openPhoto(file);
      setSongBacks((all) => ({ ...all, [id]: bitmap }));
      void storage.savePicture(`back:song:${id}`, file);
    } catch {
      setNotice({ text: `${file.name} could not be opened as a picture.` });
    }
  };
  /** Gives this template's background its own picture, or null: the photo, blurred, again. */
  const setBackdrop = async (file: File | null, d = designRef.current) => {
    if (!file) {
      setBackdrops(({ [d]: _gone, ...rest }) => rest);
      void storage.savePicture(`back:${d}`, null);
      return;
    }
    try {
      const bitmap = await openPhoto(file);
      setBackdrops((all) => ({ ...all, [d]: bitmap }));
      void storage.savePicture(`back:${d}`, file);
    } catch {
      setNotice({ text: `${file.name} could not be opened as a picture.` });
    }
  };
  /** Gives Hustle, or one song in it, a cut-out; a picture without see-through parts would cover the background. */
  const setCutout = async (song: Song | undefined, file: File | null) => {
    if (file) {
      const picture = await openPhoto(file).catch(() => null);
      if (picture && !seeThrough(picture)) {
        setNotice({
          text: `${file.name} still has its background.`,
          action: { label: "Cut out", run: () => void cutArtist(song, file) },
        });
        return;
      }
      setNotice(null);
    }
    await (song ? setSongBack(song.id, file) : setBackdrop(file));
  };
  /** The templates and songs whose artist is being cut out now, by "back:" key. */
  const [cuttingArtist, setCuttingArtist] = useState<string[]>([]);
  /** Cuts the artist out of an ordinary photo, in this browser, for Hustle or for one song in it. */
  const cutArtist = async (song: Song | undefined, photo: File) => {
    // The template the photo was chosen for, even if another one is opened meanwhile.
    const d = designRef.current;
    const key = song ? (`back:song:${song.id}` as const) : (`back:${d}` as const);
    const put = (file: File | null) => (song ? setSongBack(song.id, file) : setBackdrop(file, d));
    setCuttingArtist((list) => [...list, key]);
    setNotice(null);
    try {
      const cut = await objectOnly(photo);
      const before = await storage.loadPicture(key);
      const name = photo.name.replace(/\.[^.]+$/, "");
      await put(cut ? new File([cut], `${name}.png`, { type: "image/png" }) : photo);
      if (before)
        setNotice({
          text: "The new cutout is in place.",
          undo: () => {
            setNotice(null);
            void put(new File([before], "cutout.png", { type: before.type }));
          },
        });
    } catch (error) {
      console.warn("Cut out:", error);
      setNotice({
        text:
          error instanceof Error && error.message === "nothing"
            ? `No person or object stands out in ${photo.name}. Try another photo.`
            : `${photo.name} could not be cut out.`,
      });
    } finally {
      setCuttingArtist((list) => list.filter((k) => k !== key));
    }
  };
  const setBandPhoto = async (file: File | null) => {
    if (!file) {
      setBand(null);
      void storage.savePicture("band-photo", null);
      return;
    }
    try {
      setBand(await openPhoto(file));
      void storage.savePicture("band-photo", file);
    } catch {
      setNotice({ text: `${file.name} could not be opened as a picture.` });
    }
  };
  // Fonts the browser does not find by name are read from their files, in every template that uses them.
  const usedFonts = [settings.look, ...Object.values(settings.looks ?? {}), ...songs.map((song) => song.look)]
    .flatMap((l) => (l?.type ? [l.type.title, l.type.credit, l.type.list] : []))
    .flatMap((style) => [style?.font ?? "", style?.latinFont ?? ""])
    .filter((name, i, all) => name.trim() && all.indexOf(name) === i)
    .join("\n");
  useEffect(() => {
    if (!ready || !usedFonts) return;
    const missing = usedFonts.split("\n").filter((name) => !hasFont(name));
    if (!missing.length) return;
    if (!allFonts) return void knownFonts();
    void Promise.all(missing.map(bringFont)).then((came) => {
      // The same settings in a new object: every picture with text is drawn again.
      if (came.some(Boolean)) setSettings((now) => ({ ...now }));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [usedFonts, allFonts, ready]);
  const latest = useRef(scene);
  latest.current = scene;
  // While another project opens there is no scene for a moment; an export in the background stays.
  const lastScene = useRef(scene);
  if (scene) lastScene.current = scene;
  const exportScene = scene ?? lastScene.current;

  // One drawing loop for the life of the page; it stops while the export needs the computer.
  const { frame, pause, playing } = player;
  useEffect(() => {
    if (previewOff || !canvas.current) return;
    const renderer = new Renderer(canvas.current, Math.min(1, window.innerWidth < 700 ? 0.5 : 1));
    let id = 0;
    let shown = -1;
    let drawn: unknown;
    const loop = () => {
      id = requestAnimationFrame(loop);
      const now = frame();
      if (!latest.current || (now === shown && drawn === latest.current && !overlaysArrived(latest.current))) return;
      beginOverlays(latest.current);
      renderer.draw(latest.current, now);
      if (now !== shown) setPosition(now);
      shown = now;
      drawn = latest.current;
    };
    loop();
    return () => cancelAnimationFrame(id);
  }, [previewOff, frame]);

  // "Play this part" stops where the short ends. A timer also works while the tab is hidden.
  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => {
      if (shortEnd.current === null || frame() < shortEnd.current) return;
      shortEnd.current = null;
      pause();
    }, 40);
    return () => clearInterval(id);
  }, [playing, frame, pause]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (event.code !== "Space" || target.closest("input, button, dialog, summary")) return;
      event.preventDefault();
      player.toggle();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [player]);

  const addFiles = useCallback(async (list: FileList | File[]) => {
    // Songs go to the template in use when they were dropped, even if another is chosen meanwhile.
    const d = designRef.current;
    const files = [...list];
    const image = files.find((file) => file.type.startsWith("image/"));
    const audio = files.filter(isAudio).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    const failed: string[] = files.filter((file) => file !== image && !isAudio(file)).map((file) => file.name);
    if (image) {
      // A picture always goes to the template in use; the other templates keep theirs.
      if (!(await setTemplatePhoto(image))) failed.push(image.name);
    }
    let added = false;
    for (const [i, file] of audio.entries()) {
      setAdding(`Reading song ${i + 1} of ${audio.length}: ${titleFrom(file.name)}`);
      try {
        // A video: only its sound is kept, as M4A.
        const blob = isVideo(file) ? await soundOf(file) : file;
        const song: Song = {
          id: `${Date.now()}-${i}`,
          title: titleFrom(file.name),
          blob,
          ...(await analyse(blob)),
        };
        void storage.saveSong(song);
        if (!added) remember(d);
        added = true;
        // Your first own song replaces the demo songs.
        setSongsIn(d, (current) => [...current.filter((s) => !s.id.startsWith("demo-")), song]);
      } catch {
        failed.push(file.name);
      }
    }
    setAdding("");
    setNotice(failed.length ? { text: `Could not read: ${failed.join(", ")}` } : null);
  }, []);

  /** Puts the song at `from` at `to` in the list. */
  const moveTo = (from: number, to: number) => {
    if (from === to) return;
    remember();
    setSongs((list) => {
      const next = [...list];
      next.splice(to, 0, ...next.splice(from, 1));
      return next;
    });
  };
  /**
   * Dragging a song up or down the list by its row: the row follows the pointer and the others
   * make room, as in a design tool's layers; it is put there when let go.
   */
  const songList = useRef<HTMLOListElement>(null);
  const [songDrag, setSongDrag] = useState<{
    from: number;
    to: number;
    startY: number;
    dy: number;
    mids: number[];
    step: number;
    moved: boolean;
  } | null>(null);
  const startSongDrag = (event: React.PointerEvent<HTMLLIElement>, index: number) => {
    const target = event.target as Element;
    if (event.button !== 0 || target.closest("input, button, label") || ticked) return;
    const items = [...(songList.current?.children ?? [])] as HTMLElement[];
    const rects = items.map((li) => li.getBoundingClientRect());
    const step = rects.length > 1 ? rects[1].top - rects[0].top : (rects[0]?.height ?? 48);
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // A pointer the browser no longer tracks cannot be captured.
    }
    setSongDrag({
      from: index,
      to: index,
      startY: event.clientY,
      dy: 0,
      mids: rects.map((r) => r.top + r.height / 2),
      step,
      moved: false,
    });
  };
  const dragSong = (event: React.PointerEvent) => {
    setSongDrag((d) => {
      if (!d) return d;
      const dy = event.clientY - d.startY;
      if (!d.moved && Math.abs(dy) < 4) return d;
      // Where the dragged row's middle is now: after every other row whose middle it has passed.
      const y = d.mids[d.from] + dy;
      const to = d.mids.filter((mid, i) => i !== d.from && mid < y).length;
      return { ...d, dy, to, moved: true };
    });
  };
  const endSongDrag = () => {
    if (songDrag?.moved) moveTo(songDrag.from, songDrag.to);
    setSongDrag(null);
  };
  /** How far a row moves aside while another is dragged past it. */
  const shiftOf = (i: number) => {
    const d = songDrag;
    if (!d?.moved) return 0;
    if (i === d.from) return d.dy;
    if (d.from < d.to && i > d.from && i <= d.to) return -d.step;
    if (d.to < d.from && i >= d.to && i < d.from) return d.step;
    return 0;
  };
  const move = (index: number, by: number) => {
    remember();
    setSongs((list) => {
      const next = [...list];
      next.splice(index + by, 0, ...next.splice(index, 1));
      return next;
    });
  };
  /** Gives one song its own background photo, or takes it away again when `file` is null. */
  const setSongPhoto = async (song: Song, file: File | null) => {
    try {
      const bitmap = file ? await openPhoto(file) : null;
      setPhotos((current) => {
        const next = { ...current };
        if (bitmap) next[song.id] = bitmap;
        else delete next[song.id];
        return next;
      });
      const updated: Song = { ...song, photo: file ?? undefined };
      setSongs((list) => list.map((s) => (s.id === song.id ? { ...s, photo: updated.photo } : s)));
      if (!song.id.startsWith("demo-")) void storage.saveSong(updated);
      forgetWhole.current(`song:${song.id}`);
      if (file) newFigure.current({ key: `song:${song.id}`, song: song.id }, file);
    } catch {
      setNotice({ text: `Could not read the photo for ${song.title}` });
    }
  };

  /** The whole photos that figures were cut out of, by template key or "song:" and its id. */
  const [wholes, setWholes] = useState<Record<string, Blob>>({});
  /** The figures being cut out now; a newer picture for the same one wins. */
  const [cutting, setCutting] = useState<string[]>([]);
  const cutTurn = useRef<Record<string, number>>({});
  forgetWhole.current = (key) => {
    cutTurn.current[key] = (cutTurn.current[key] ?? 0) + 1;
    setCutting((list) => list.filter((k) => k !== key));
    setWholes(({ [key]: _gone, ...rest }) => rest);
    void storage.savePicture(`whole:${key}`, null);
  };
  /** Shows another version of the same picture: its place and size stay as they are. */
  const showFigure = async ({ key, song }: FigureTarget, blob: Blob) => {
    const bitmap = await openPhoto(blob);
    if (!song) {
      setDesignPhotos((all) => ({ ...all, [key]: bitmap }));
      void storage.savePicture(`photo:${key}`, blob);
      return;
    }
    const own = Object.values(listsNow.current)
      .flat()
      .find((s) => s.id === song);
    if (!own) return;
    const file = new File([blob], "figure.png", { type: blob.type });
    setPhotos((all) => ({ ...all, [song]: bitmap }));
    setLists((all) =>
      Object.fromEntries(
        Object.entries(all).map(([d, list]) => [d, list.map((s) => (s.id === song ? { ...s, photo: file } : s))]),
      ),
    );
    if (!song.startsWith("demo-")) void storage.saveSong({ ...own, photo: file });
  };
  /** Keeps only the main object of a picture; the whole photo is kept, to go back to. */
  const cutFigure = async (target: FigureTarget, photo: Blob, asked: boolean) => {
    const { key } = target;
    const turn = (cutTurn.current[key] = (cutTurn.current[key] ?? 0) + 1);
    setCutting((list) => [...list.filter((k) => k !== key), key]);
    try {
      const cut = await objectOnly(photo);
      if (cutTurn.current[key] !== turn) return;
      if (cut) {
        await showFigure(target, cut);
        setWholes((all) => ({ ...all, [key]: photo }));
        void storage.savePicture(`whole:${key}`, photo);
      } else if (asked) setNotice({ text: "This picture has a see-through background already." });
    } catch (error) {
      console.warn("Cut out:", error);
      if (cutTurn.current[key] !== turn) return;
      setNotice({
        text:
          error instanceof Error && error.message === "nothing"
            ? "No object stands out in this picture, so it is shown whole."
            : "The object could not be cut out, so the picture is shown whole.",
      });
    } finally {
      if (cutTurn.current[key] === turn) setCutting((list) => list.filter((k) => k !== key));
    }
  };
  newFigure.current = (target, file) => {
    if (designOf(settings.look) === "beast") void cutFigure(target, file, false);
  };
  /** Changes one song's own settings; the file is saved once the changes stop. */
  const patchSong = (
    id: string,
    change: Partial<Pick<Song, "frame" | "dim" | "look" | "words" | "volume" | "fadeIn" | "fadeOut">>,
  ) => {
    setSongs((list) => list.map((s) => (s.id === id ? { ...s, ...change } : s)));
    toSave.current.add(id);
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      const changed = toSave.current;
      toSave.current = new Set();
      for (const song of Object.values(listsNow.current).flat())
        if (changed.has(song.id) && !song.id.startsWith("demo-")) void storage.saveSong(song);
    }, 500);
  };
  /** Templates with songs of their own that can be copied here; the copies are independent. */
  const copyFrom = allKeys.filter((d) => d !== slot && (lists[d] ?? []).some((song) => !song.id.startsWith("demo-")));
  const copySongs = (from: string) => {
    const source = (lists[from] ?? []).filter((song) => !song.id.startsWith("demo-"));
    const stamp = Date.now();
    const copies = source.map((song, i): Song => ({ ...song, id: `${stamp}-${i}` }));
    for (const copy of copies) void storage.saveSong(copy);
    setPhotos((all) => {
      const next = { ...all };
      source.forEach((song, i) => {
        if (all[song.id]) next[copies[i].id] = all[song.id];
      });
      return next;
    });
    remember();
    setSongs((current) => [...current.filter((song) => !song.id.startsWith("demo-")), ...copies]);
    setNotice({
      text: `Copied ${copies.length} songs from ${nameOf(from)}. Changing them here changes only this template.`,
    });
  };
  /**
   * Cuts the song under the playhead in two there, as a razor does in a video editor: two songs
   * of the list, each with its own name, sharing the one file. A long mix becomes its songs.
   */
  const cutSong = () => {
    if (!songs.length) return;
    const { index, from } = songAt(songs, position);
    const song = songs[index];
    const at = position - from;
    if (at < FPS || song.frames - at < FPS) {
      setNotice({ text: "Move the playhead at least 1 second inside a song, then cut it there." });
      return;
    }
    const demo = song.id.startsWith("demo-");
    const stamp = Date.now().toString(36);
    const source = song.source ?? `src-${song.id}`;
    const start = song.start ?? 0;
    const piece = (n: string, first: number, frames: number, title: string): Song => ({
      ...song,
      id: demo ? `${song.id}-${stamp}${n}` : `${stamp}-${n}`,
      title,
      source,
      start: start + first / FPS,
      frames,
      levels: song.levels.slice(first * BANDS, (first + frames) * BANDS),
    });
    const a = piece("a", 0, at, song.title);
    const b = piece("b", at, song.frames - at, `${song.title} (${index + 2})`);
    if (!demo) {
      void storage.saveSong(a).then(() => storage.saveSong(b));
    }
    setPhotos((all) => (all[song.id] ? { ...all, [a.id]: all[song.id], [b.id]: all[song.id] } : all));
    // Both pieces keep the song's own row picture.
    if (songBands[song.id]) {
      setSongBands((all) => ({ ...all, [a.id]: all[song.id], [b.id]: all[song.id] }));
      void storage.loadPicture(`band:${song.id}`).then((blob) => {
        if (!blob) return;
        void storage.savePicture(`band:${a.id}`, blob);
        void storage.savePicture(`band:${b.id}`, blob);
      });
    }
    // Both pieces keep the song's own background picture.
    if (songBacks[song.id]) {
      setSongBacks((all) => ({ ...all, [a.id]: all[song.id], [b.id]: all[song.id] }));
      checkedBacks.current.add(a.id).add(b.id);
      void storage.loadPicture(`back:song:${song.id}`).then((blob) => {
        if (!blob) return;
        void storage.savePicture(`back:song:${a.id}`, blob);
        void storage.savePicture(`back:song:${b.id}`, blob);
      });
    }
    remember();
    setSongs((list) => list.flatMap((s) => (s.id === song.id ? [a, b] : [s])));
    // No message over the timeline: Undo is beside Cut, and Ctrl + Z.
    setNotice(null);
  };
  /**
   * Takes away the part of the song under the playhead before it (left) or after it (right),
   * as Delete left / Delete right do in a video editor. The file stays; the song plays less of it.
   */
  const trimSong = (side: "left" | "right") => {
    if (!songs.length) return;
    const { index, from } = songAt(songs, position);
    const song = songs[index];
    const at = position - from;
    const keep = side === "left" ? song.frames - at : at;
    if (keep < FPS || at < 1) {
      setNotice({ text: "Move the playhead inside the song, at least 1 second from its ends." });
      return;
    }
    const first = side === "left" ? at : 0;
    const trimmed: Song = {
      ...song,
      source: song.source ?? `src-${song.id}`,
      start: (song.start ?? 0) + first / FPS,
      frames: keep,
      levels: song.levels.slice(first * BANDS, (first + keep) * BANDS),
    };
    if (!song.id.startsWith("demo-")) void storage.saveSong(trimmed);
    remember();
    setSongs((list) => list.map((s) => (s.id === song.id ? trimmed : s)));
    setNotice(null);
    // The playhead stays on the same moment of the music, now the song's start.
    if (side === "left") player.seek(from);
  };
  /** Takes the song picked on the timeline out of the list; Undo brings it back. */
  const deleteSelSong = () => {
    if (!selSong || !songs.some((s) => s.id === selSong)) return;
    remember();
    setSongs((list) => list.filter((s) => s.id !== selSong));
    setSelSong(null);
    setNotice(null);
  };
  const renameSong = (id: string, title: string) => {
    remember();
    setSongs((list) => list.map((s) => (s.id === id ? { ...s, title } : s)));
  };
  /** Songs ticked to delete together; null while the list is not in select mode. */
  const [ticked, setTicked] = useState<Set<string> | null>(null);
  const lastTick = useRef<number | null>(null);
  // Another template's list is another list: select mode ends.
  useEffect(() => setTicked(null), [slot]);
  /** Ticks or unticks a song; with Shift, every song between it and the last one ticked as well. */
  const tick = (index: number, range: boolean) => {
    const id = songs[index]?.id;
    if (!id) return;
    // The range is taken now, before the last ticked song changes to this one.
    const last = lastTick.current;
    const from = range && last !== null ? Math.min(last, index) : index;
    const to = range && last !== null ? Math.max(last, index) : index;
    setTicked((now) => {
      const next = new Set(now ?? []);
      const on = !next.has(id);
      for (let i = from; i <= to; i++) {
        if (on) next.add(songs[i].id);
        else next.delete(songs[i].id);
      }
      return next;
    });
    lastTick.current = index;
  };
  /** Deletes every ticked song at once; Undo brings them all back where they were. */
  const removeTicked = () => {
    if (!ticked?.size) return;
    const before = songs;
    const gone = songs.filter((s) => ticked.has(s.id));
    remember();
    setSongs((list) => list.filter((s) => !ticked.has(s.id)));
    setTicked(null);
    setNotice({
      text: gone.length === 1 ? `Removed ${gone[0].title}` : `Removed ${gone.length} songs`,
      undo: undoOf(() => {
        setSongs(before);
        setNotice(null);
      }),
    });
  };

  const remove = (song: Song, index: number) => {
    remember();
    setSongs((list) => list.filter((s) => s.id !== song.id));
    setNotice({
      text: `Removed ${song.title}`,
      undo: undoOf(() => {
        setSongs((list) => [...list.slice(0, index), song, ...list.slice(index)]);
        setNotice(null);
      }),
    });
  };

  const saveTemplate = () => {
    const name = templateName.trim() || `My template ${mine.length + 1}`;
    // A style, not a copy of a template: it is used on the template it is chosen in.
    const next = [...mine.filter((t) => t.name !== name), { name, look: { ...look, slot: undefined } }];
    setMine(next);
    storage.saveTemplates(next);
    setTemplateName("");
  };
  const deleteTemplate = (template: Template) => {
    const next = mine.filter((t) => t !== template);
    setMine(next);
    storage.saveTemplates(next);
    setNotice({
      text: `Deleted ${template.name}`,
      undo: () => {
        setMine(mine);
        storage.saveTemplates(mine);
        setNotice(null);
      },
    });
  };

  /** Renames a template; an empty name brings back its own name. */
  const renameTemplate = (template: Template, own: boolean, value: string) => {
    const name = value.trim();
    if (own) {
      if (!name || name === template.name) return;
      const next = mine.map((t) => (t === template ? { ...t, name } : t));
      setMine(next);
      storage.saveTemplates(next);
      return;
    }
    const key = keyOf(template.look);
    setSettings((s) => {
      const names = { ...s.names };
      const first = s.copies?.find((c) => c.id === key)?.name ?? designName(key);
      if (!name || name === first) delete names[key];
      else names[key] = name;
      return { ...s, names };
    });
  };
  /**
   * Duplicates a template with everything of its own (look, words, songs, photo, backgrounds), as
   * a new template that changes on its own: changing the copy never changes the one it came from.
   */
  const duplicateTemplate = async (key: string, fresh?: string) => {
    const id = `copy-${Date.now().toString(36)}`;
    const kind = designAt(key) as TemplateCopy["design"];
    const name = fresh ?? `${nameOf(key)} copy`;
    const base = TEMPLATES.find((t) => designOf(t.look) === kind);
    const fromLook = key === slot ? settings.look : (settings.looks?.[key] ?? base?.look ?? DEFAULTS.look);
    const fromWords = key === slot ? settings.words : settings.texts?.[key];
    // The songs are copied with ids of their own, so a change to a song in one never reaches the other.
    // A new project starts without the songs.
    const source = fresh ? [] : (lists[key] ?? []);
    const stamp = Date.now();
    const songsCopy = source.map((song, i): Song => ({
      ...song,
      id: song.id.startsWith("demo-") ? `demo-${id}-${i}` : `${stamp}-${i}`,
    }));
    songsCopy.forEach((song, i) => {
      if (song.id.startsWith("demo-")) return;
      const old = source[i].id;
      void storage.saveSong(song);
      void storage.loadPicture(`band:${old}`).then((blob) => blob && storage.savePicture(`band:${song.id}`, blob));
      void storage
        .loadPicture(`back:song:${old}`)
        .then((blob) => blob && storage.savePicture(`back:song:${song.id}`, blob));
    });
    setPhotos((all) => {
      const next = { ...all };
      source.forEach((song, i) => {
        if (all[song.id]) next[songsCopy[i].id] = all[song.id];
      });
      return next;
    });
    // With a cut-out figure goes the whole photo it was made from.
    for (const [from, to] of [[key, id], ...source.map((s, i) => [`song:${s.id}`, `song:${songsCopy[i].id}`])])
      void storage.loadPicture(`whole:${from}`).then((blob) => blob && storage.savePicture(`whole:${to}`, blob));
    setLists((all) => ({ ...all, [id]: songsCopy }));
    // A new project starts without a cover of its own.
    if (!fresh) void storage.copyThumb(key, id);
    const pictures = [
      [designPhotos, setDesignPhotos, "photo"],
      [backdrops, setBackdrops, "back"],
      [panelPics, setPanelPics, "panel"],
    ] as const;
    for (const [all, set, prefix] of pictures) {
      const picture = all[key];
      if (!picture) continue;
      set((now) => ({ ...now, [id]: picture }));
      void storage.loadPicture(`${prefix}:${key}`).then((blob) => blob && storage.savePicture(`${prefix}:${id}`, blob));
    }
    setSettings((s) => ({
      ...s,
      copies: [...(s.copies ?? []), { id, name, design: kind }],
      looks: { ...s.looks, [id]: { ...fromLook, slot: id } },
      texts: fromWords ? { ...s.texts, [id]: fromWords } : s.texts,
      frames: s.frames?.[key] ? { ...s.frames, [id]: s.frames[key] } : s.frames,
    }));
    if (!fresh) setRenaming(id);
    return id;
  };
  /** Deletes a duplicated template, with Undo. The one in use goes back to the template it was copied from. */
  const deleteCopy = (id: string) => {
    const copy = settings.copies?.find((c) => c.id === id);
    if (!copy) return;
    const lookNow = slot === id ? settings.look : settings.looks?.[id];
    const wordsNow = slot === id ? settings.words : settings.texts?.[id];
    const frameNow = settings.frames?.[id];
    const nameNow = settings.names?.[id];
    const list = lists[id];
    const pictures = { photo: designPhotos[id], back: backdrops[id], panel: panelPics[id] };
    const base = TEMPLATES.find((t) => designOf(t.look) === copy.design);
    if (slot === id && base) chooseTemplate(base, false);
    const drop = <T,>(all: Partial<Record<string, T>> | undefined) => {
      if (!all) return all;
      const { [id]: _gone, ...rest } = all;
      return rest;
    };
    setSettings((s) => ({
      ...s,
      copies: s.copies?.filter((c) => c.id !== id),
      looks: drop(s.looks),
      texts: drop(s.texts),
      frames: drop(s.frames),
      names: drop(s.names),
    }));
    setLists(({ [id]: _gone, ...rest }) => rest);
    delete savedLists.current[id];
    setNotice({
      text: `Deleted ${nameNow ?? copy.name}`,
      undo: () => {
        setSettings((s) => ({
          ...s,
          copies: [...(s.copies ?? []), copy],
          looks: lookNow ? { ...s.looks, [id]: lookNow } : s.looks,
          texts: wordsNow ? { ...s.texts, [id]: wordsNow } : s.texts,
          frames: frameNow ? { ...s.frames, [id]: frameNow } : s.frames,
          names: nameNow ? { ...s.names, [id]: nameNow } : s.names,
        }));
        if (list) setLists((all) => ({ ...all, [id]: list }));
        if (pictures.photo) setDesignPhotos((all) => ({ ...all, [id]: pictures.photo! }));
        if (pictures.back) setBackdrops((all) => ({ ...all, [id]: pictures.back! }));
        if (pictures.panel) setPanelPics((all) => ({ ...all, [id]: pictures.panel! }));
        setNotice(null);
      },
    });
  };

  const current = songs.length ? songAt(songs, position).index : -1;
  /** The song picked on the timeline, whose sound the right panel then shows. */
  const pickedSong = selSong ? (songs.find((s) => s.id === selSong) ?? null) : null;
  /**
   * Songs that keep their own value for some settings, set with "This song": changing those for
   * all songs does not reach them. Shown where the settings are, with a way to let them follow.
   */
  const ownedBy = (keys: (keyof Look)[]) => songs.filter((s) => s.look && keys.some((k) => k in (s.look as object)));
  const followAll = (keys: (keyof Look)[]) => {
    for (const s of ownedBy(keys)) {
      const rest = { ...s.look };
      for (const k of keys) delete rest[k];
      patchSong(s.id, { look: rest });
    }
  };
  /** Songs with a style of their own, which the style for all songs does not reach. */
  const styled = songs.filter((s) => Object.keys(s.look ?? {}).length > 0 || s.dim !== undefined);
  /**
   * Changes the style of several songs at once, and with `newLook` the style for all songs too.
   * Undo puts back the style, words and crop each song had, in the template this was done in.
   */
  const restyle = (text: string, change: (song: Song) => Song, newLook?: Look) => {
    const at = slot;
    const lookBefore = look;
    const before = songs;
    const apply = (to: (song: Song) => Song, next?: Look) => {
      const list = (listsNow.current[at] ?? []).map(to);
      for (const song of list)
        if (!song.id.startsWith("demo-") && !listsNow.current[at].includes(song)) void storage.saveSong(song);
      setSongsIn(at, list);
      if (next)
        setSettings((s) => (keyOf(s.look) === at ? { ...s, look: next } : { ...s, looks: { ...s.looks, [at]: next } }));
    };
    addStep(at, { songs, style: shown });
    kept.current = true;
    apply(change, newLook);
    setNotice({
      text,
      undo: undoOf(() => {
        apply((song) => withStyle(song, before), newLook && lookBefore);
        setNotice(null);
      }),
    });
  };
  /** The style in use, of this song or of all songs, becomes the style of every song. Photos and words stay. */
  const useForAll = () => {
    const plain = (song: Song): Song =>
      song.look || song.dim !== undefined ? { ...song, look: undefined, dim: undefined } : song;
    if (!ownSong) return restyle("Every song now has the style of All songs", plain);
    const { design: _design, slot: _slot, ...own } = ownSong.look ?? {};
    const dim = ownSong.dim === undefined ? {} : { dim: ownSong.dim };
    restyle(`Every song now has the style of “${ownSong.title}”`, plain, { ...look, ...own, ...dim });
  };
  /** This song goes back to the style, words and crop of all songs; a photo of its own stays, with its crop. */
  const followAllSongs = (own: Song) =>
    restyle(`“${own.title}” follows All songs again`, (song) =>
      song.id === own.id
        ? { ...song, look: undefined, dim: undefined, words: undefined, frame: photos[own.id] ? song.frame : undefined }
        : song,
    );
  const LIGHT_KEYS: (keyof Look)[] = ["dust", "motion", "camera"];
  const lightOwners = scope === "song" ? [] : ownedBy(LIGHT_KEYS);
  /** The Audio tab changes the song picked on the timeline, or else the one playing now. */
  const audioSong = pickedSong ?? songs[current] ?? null;
  const demo = songs.some((song) => song.id.startsWith("demo-"));
  const theme = themeOf(look);

  // The Text and Style tabs edit either all songs or only the song that is playing now.
  const ownSong = scope === "song" ? songs[current] : undefined;
  const perSong = Boolean(ownSong);
  const vlook: Look = { ...look, ...ownSong?.look };
  /** The picture behind the playing row: this song's own, or the one for all songs. */
  const ownRow = Boolean(ownSong && songBands[ownSong.id]);
  const rowPic = (ownSong && songBands[ownSong.id]) || band;
  const vmotion: Motion = { ...MOTION, ...vlook.motion };
  const editMotion = (change: Partial<Motion>) => editLook({ motion: { ...vlook.motion, ...change } });
  const vcamera: Camera = { ...CAMERA, ...vlook.camera };
  const editCamera = (change: Partial<Camera>) => editLook({ camera: { ...vlook.camera, ...change } });
  // These move their background themselves.
  const cameraFits =
    !isCardRow(vlook) &&
    !["phonk", "beast", "hustle"].includes(vlook.design ?? "") &&
    !(vlook.design === "play" && portrait && vlook.tall === "card");
  const sameParts = (a: object = {}, b: object = {}) => {
    const [x, y] = [a, b].map((part) => JSON.stringify(Object.entries(part).sort()));
    return x === y;
  };
  const inMood = (mood: (typeof MOODS)[number]) =>
    vlook.dust === mood.dust &&
    (!mood.dust || sameParts(vlook.motion, mood.motion)) &&
    (!cameraFits || (vcamera.move === "none" ? !mood.camera : sameParts(vlook.camera, mood.camera)));
  const vwords: Words = { ...words, ...ownSong?.words };
  const vframe: PhotoFrame = ownSong?.frame ?? designFrame;
  /** The picture whose cut-out the Figure settings are about: this song's own, or the template's own. */
  const figureTarget: FigureTarget | null =
    ownSong && photos[ownSong.id]
      ? { key: `song:${ownSong.id}`, song: ownSong.id }
      : ownPhoto
        ? { key: slot, song: null }
        : null;
  const figureKey = vlook.design === "beast" ? figureTarget?.key : undefined;
  useEffect(() => {
    if (!figureKey) return;
    let live = true;
    void storage.loadPicture(`whole:${figureKey}`).then((blob) => {
      if (live && blob) setWholes((all) => (all[figureKey] ? all : { ...all, [figureKey]: blob }));
    });
    return () => {
      live = false;
    };
  }, [figureKey]);
  const editFrame = (change: Partial<PhotoFrame>) =>
    ownSong
      ? patchSong(ownSong.id, { frame: { ...vframe, ...change } })
      : setSettings((s) => ({ ...s, frames: { ...s.frames, [slot]: { ...frameOf(slot), ...change } } }));
  const editLook = (change: Partial<Look>) =>
    ownSong ? patchSong(ownSong.id, { look: { ...ownSong.look, ...change } }) : setLook(change);
  /** Phonk: how the cover and the background move with the music. */
  const editBeat = (change: NonNullable<Look["phonk"]>) => editLook({ phonk: { ...vlook.phonk, ...change } });
  /** Hustle: its moods, effects, button, cut-out and waveform. */
  const editHustle = (change: NonNullable<Look["hustle"]>) => editLook({ hustle: { ...vlook.hustle, ...change } });
  /** Beast: how it moves and shines, its figure and its layers. */
  const editBeast = (change: NonNullable<Look["beast"]>) => editLook({ beast: { ...vlook.beast, ...change } });
  const vtype: Typography = typeOf(vlook);
  const play = vlook.design === "play";
  const phonk = vlook.design === "phonk";
  const beast = vlook.design === "beast";
  const hustle = vlook.design === "hustle";
  /** Templates that show one song, not a list, and have their own 16:9 and 9:16. */
  const solo = phonk || beast || hustle;
  /** The text whose style is shown; Hustle has no small line. */
  const layer: TextLayer = hustle && pickedLayer === "credit" ? "title" : pickedLayer;
  /** Adds videos from the computer to Hustle's overlays; each file is kept once, under its own id. */
  const addOverlays = async (files: File[]) => {
    const now = vlook.hustle?.overlays ?? [];
    const room = Math.max(0, MOST_OVERLAYS - now.length);
    const added: OverlayVideo[] = [];
    const wrong: string[] = [];
    for (const file of files.slice(0, room)) {
      const tell = (part: number) => setNotice({ text: `Preparing ${file.name}… ${Math.round(part * 100)}%` });
      tell(0);
      let told = 0;
      const made = await makeOverlay(file, (part) => {
        if (part - told < 0.05) return;
        told = part;
        tell(part);
      });
      if (!made) {
        wrong.push(file.name);
        continue;
      }
      const id = crypto.randomUUID();
      await storage.savePicture(`over:${id}`, made);
      added.push({ id, name: file.name.replace(/\.[^.]+$/, ""), when: "always", strength: 0.8 });
    }
    if (added.length) editHustle({ overlays: [...now, ...added] });
    if (wrong.length) setNotice({ text: `${wrong.join(", ")} could not be opened as a video in this browser.` });
    else if (files.length > room)
      setNotice({ text: `Hustle can have ${MOST_OVERLAYS} overlay videos. Take one away to add another.` });
    else setNotice(null);
  };
  /** Hustle's cut-out: this song's own, or the template's. */
  const cutout = (ownSong && songBacks[ownSong.id]) || backdrops[slot] || null;
  /** The settings layer a node of the layers panel belongs to. */
  const selOf = (id: string): EffectLayer | null =>
    id === "photo" || id === "photo-image"
      ? "photo"
      : id === "panel"
        ? "panel"
        : id === "title" || id === "credit"
          ? "title"
          : id === "list" || id === "band" || id.startsWith("song-")
            ? "list"
            : null;
  /** Selects a node of the layers panel: its settings on the right, and its text in the Text tab. */
  const pick = (id: string) => {
    setSelEl(null);
    setSelSong(null);
    selectLayer(selOf(id));
    setActiveNode(id);
    if (id === "credit") setLayer("credit");
  };
  /** Play Card 16:9 is edited layer by layer. */
  const layered = play && layout === "landscape";
  const layerRects = playLayers(vlook, songs.length, vwords.subtitle);
  // The layers' clips on the timeline, front first.
  const seconds = total / FPS;
  /** A track's clip: an element's own, or a template layer's in the look. */
  const layerClip = (id: TrackId) =>
    id.startsWith("el:")
      ? elementsOf(vlook).find((e) => `el:${e.id}` === id)?.clip
      : vlook.timeline?.[id as TrackLayer];
  // Every template has its own tracks: the parts it is made of.
  const trackList = tracksOf(vlook, layout);
  const trackName = (id: TrackId) =>
    id.startsWith("el:")
      ? (elementsOf(vlook).find((e) => `el:${e.id}` === id)?.name ?? "Element")
      : (trackList.find(([t]) => t === id)?.[1] ?? TRACK_INFO[id as TrackLayer][0]);
  /** The colour of an element's clip on the timeline, by its kind. */
  const elColour = (e: DesignElement) => (e.kind === "image" ? "#12a594" : e.kind === "text" ? "#d6409f" : "#5b5bd6");
  // Your elements first, front first, then the template's own layers.
  const trackRows: [TrackId, string, string, boolean][] = [
    ...[...elementsOf(vlook)]
      .filter((e) => e.layout === layout)
      .reverse()
      .map((e): [TrackId, string, string, boolean] => [`el:${e.id}`, e.name, elColour(e), !!e.hidden]),
    ...trackList.map(([id, label]): [TrackId, string, string, boolean] => [
      id,
      (id === "title" && fullTitle(vwords, vlook.design)) || label,
      TRACK_INFO[id][1],
      (vlook.hidden ?? []).includes(id as never),
    ]),
  ];
  const tracks: Track[] = trackRows.map(([id, label, colour, hidden]) => {
    const clip = layerClip(id);
    const start = Math.min(clip?.start ?? 0, Math.max(0, seconds - 0.5));
    const end = Math.max(start + 0.5, Math.min(clip?.end ?? seconds, seconds));
    return {
      id,
      name: label,
      colour,
      start,
      end,
      fadeIn: clip && clip.in !== "none" && start > 0 ? clip.dur : 0,
      fadeOut: clip && clip.out !== "none" ? clip.dur : 0,
      hidden,
    };
  });
  const editClip = (id: TrackId, change: Partial<LayerClip>) => {
    const next = { ...(layerClip(id) ?? NEW_CLIP), ...change };
    if (next.end !== null && next.end >= seconds - 0.05) next.end = null;
    if (id.startsWith("el:")) patchEl(id.slice(3), { clip: next });
    else editLook({ timeline: { ...vlook.timeline, [id]: next } });
  };
  /** Back to being on screen all along. */
  const clearClip = (id: TrackId) => {
    if (id.startsWith("el:")) {
      patchEl(id.slice(3), { clip: undefined });
      return;
    }
    const { [id as TrackLayer]: _gone, ...rest } = vlook.timeline ?? {};
    editLook({ timeline: Object.keys(rest).length ? rest : undefined });
  };
  const toggleHidden = (id: string) => {
    if (id.startsWith("el:")) {
      toggleNode(id);
      return;
    }
    const now = vlook.hidden ?? [];
    editLook({ hidden: (now.includes(id as never) ? now.filter((l) => l !== id) : [...now, id]) as Look["hidden"] });
  };
  const activeTrack: TrackId | null = selEl
    ? `el:${selEl}`
    : layered
      ? trackOf(activeNode)
      : trackList.some(([id]) => id === pickedTrack)
        ? pickedTrack
        : null;

  // Elements: in design pixels of this shape of video, back to front.
  const DW = portrait ? 720 : 1280;
  const DH = portrait ? 1280 : 720;
  const elFont = family(vlook.khmerFont);
  // Focus List starts with its light and shade as elements; once changed, the look keeps its own list.
  const allElements = elementsOf(vlook);
  elementsNow.current = allElements;
  const shownElements = allElements.filter((e) => e.layout === layout);
  const selElement = shownElements.find((e) => e.id === selEl) ?? null;
  // An empty list is kept for Focus List, so deleting its light and shade does not bring them back.
  const setElements = (list: DesignElement[]) =>
    editLook({ elements: list.length || vlook.design === "focus" || vlook.design === "glass" ? list : undefined });
  /** Puts an element in, or replaces the one with its id, with the latest list. */
  const upsert = (el: DesignElement) => {
    const list = elementsNow.current;
    const next = list.some((e) => e.id === el.id) ? list.map((e) => (e.id === el.id ? el : e)) : [...list, el];
    elementsNow.current = next;
    setElements(next);
  };
  const patchEl = (id: string, change: Partial<DesignElement>) => {
    const el = elementsNow.current.find((e) => e.id === id);
    if (el) upsert({ ...el, ...change });
  };
  const designPoint = (clientX: number, clientY: number) => {
    const r = canvas.current!.getBoundingClientRect();
    return { x: ((clientX - r.left) / r.width) * DW, y: ((clientY - r.top) / r.height) * DH, per: DW / r.width };
  };
  const newElement = (kind: ElementKind, x: number, y: number, w: number, h: number): DesignElement => ({
    id: newId(),
    kind,
    name: `${ELEMENT_NAMES[kind]} ${allElements.filter((e) => e.kind === kind).length + 1}`,
    layout,
    x,
    y,
    w,
    h,
    rotation: 0,
    fill: kind === "text" ? "#ffffff" : "#d9d9d9",
    fillOpacity: 1,
    stroke: kind === "line" ? "#ffffff" : "#000000",
    strokeOpacity: 1,
    strokeWidth: kind === "line" ? 3 : 0,
    radius: 0,
    opacity: 1,
    ...(kind === "text" ? { text: "Text", size: 48, bold: false, align: "left" as const } : {}),
  });
  const removeEl = (id: string) => {
    const el = allElements.find((e) => e.id === id);
    setElements(allElements.filter((e) => e.id !== id));
    if (el?.kind === "image")
      void storage.loadPicture(`el:${id}`).then((blob) => {
        if (blob) deletedPics.current.set(id, blob);
        void storage.savePicture(`el:${id}`, null);
      });
    setSelEl(null);
  };
  /**
   * Puts a copy of an element just above it in the layers, as Figma does, `by` design pixels
   * across and down, with its picture if it has one. The copy is unlocked and selected.
   */
  const copyEl = (el: DesignElement, by: number) => {
    const id = el.id;
    const copy: DesignElement = {
      ...el,
      id: newId(),
      name: `${el.name} copy`,
      x: el.x + by,
      y: el.y + by,
      locked: false,
    };
    if (el.kind === "image") {
      if (elPics[id]) setElPics((p) => ({ ...p, [copy.id]: p[id] }));
      void storage.loadPicture(`el:${id}`).then((blob) => blob && storage.savePicture(`el:${copy.id}`, blob));
    }
    const list = elementsNow.current;
    const at = list.findIndex((e) => e.id === id);
    const next = at < 0 ? [...list, copy] : [...list.slice(0, at + 1), copy, ...list.slice(at + 1)];
    elementsNow.current = next;
    setElements(next);
    setSelEl(copy.id);
    return copy;
  };
  /** Ctrl+D, Alt+click in Layers, or Duplicate: a copy a little down and to the right. */
  const duplicateEl = (id: string) => {
    const el = elementsNow.current.find((e) => e.id === id);
    if (el) copyEl(el, 10);
  };
  /** The elements of this shape of video as they are drawn, back first: those behind the words, then the others. */
  const stackOf = (list: DesignElement[]) => {
    const here = list.filter((e) => e.layout === layout);
    return [...here.filter((e) => e.behind), ...here.filter((e) => !e.behind)];
  };
  const elStack = stackOf(allElements);
  /** Whether an element can go forward or back one place. */
  const elSteps = (id: string) => {
    const at = elStack.findIndex((e) => e.id === id);
    const el = elStack[at];
    return { up: !!el && (at < elStack.length - 1 || !!el.behind), down: !!el && (at > 0 || !el.behind) };
  };
  /**
   * Moves an element one place forward (1) or back (−1). The first of those behind the words goes
   * in front of the words next, and the last of those in front goes behind them.
   */
  const orderEl = (id: string, by: number) => {
    const list = elementsNow.current;
    const stack = stackOf(list);
    const at = stack.findIndex((e) => e.id === id);
    const el = stack[at];
    if (!el) return;
    const other = stack[at + by];
    if (other && !!other.behind === !!el.behind) [stack[at], stack[at + by]] = [other, el];
    else if (by > 0 === !!el.behind) stack[at] = { ...el, behind: by < 0 || undefined };
    else return;
    const next = [...list.filter((e) => e.layout !== layout), ...stack];
    elementsNow.current = next;
    setElements(next);
  };
  /**
   * A layer dragged in Layers: above or below another of yours, taking its side of the words
   * (in front, or in Light & shade); into Light & shade, at its top; or above the template's first
   * layer: in front of the words, under the others that are.
   */
  const moveEl = (id: string, targetId: string, place: Place) => {
    const list = elementsNow.current;
    const el = list.find((e) => e.id === id);
    if (!el) return;
    const rest = list.filter((e) => e.id !== id);
    let at: number;
    let behind: boolean;
    if (place === "in") {
      behind = true;
      // The top of Light & shade: after the last layer behind the words in this shape of video.
      const last = rest.map((e) => e.behind && e.layout === el.layout).lastIndexOf(true);
      at = last < 0 ? 0 : last + 1;
    } else {
      const target = rest.find((e) => e.id === targetId);
      behind = Boolean(target?.behind);
      // Layers lists the front first: above in the list is after it in the drawing order.
      if (target) at = rest.indexOf(target) + (place === "above" ? 1 : 0);
      else {
        const first = rest.findIndex((e) => !e.behind && e.layout === el.layout);
        at = first < 0 ? rest.length : first;
      }
    }
    const next = [...rest.slice(0, at), { ...el, behind }, ...rest.slice(at)];
    elementsNow.current = next;
    setElements(next);
    setSelEl(id);
  };
  const editText = (id: string, change: Pick<DesignElement, "text" | "size" | "bold">) => {
    const el = elementsNow.current.find((e) => e.id === id);
    if (el) upsert({ ...el, ...change, ...textBox({ ...el, ...change }, elFont) });
  };
  const placeImage = async (file: File) => {
    try {
      const bitmap = await openPhoto(file);
      const id = replaceFor.current;
      replaceFor.current = null;
      if (id) {
        setElPics((p) => ({ ...p, [id]: bitmap }));
        void storage.savePicture(`el:${id}`, file);
        return;
      }
      const w = Math.min(DW * 0.4, bitmap.width);
      const h = (w * bitmap.height) / bitmap.width;
      const el = { ...newElement("image", (DW - w) / 2, (DH - h) / 2, w, h), name: file.name.replace(/\.[^.]+$/, "") };
      setElPics((p) => ({ ...p, [el.id]: bitmap }));
      void storage.savePicture(`el:${el.id}`, file);
      upsert(el);
      setSelEl(el.id);
      setTool("move");
      setTab("Design");
    } catch {
      setNotice({ text: `${file.name} could not be opened as a picture.` });
    }
  };
  const elStyle = (e: DesignElement): React.CSSProperties => ({
    left: `${(e.x / DW) * 100}%`,
    top: `${(e.y / DH) * 100}%`,
    width: `${(e.w / DW) * 100}%`,
    height: `${(Math.max(0, e.h) / DH) * 100}%`,
    transform: e.rotation ? `rotate(${e.rotation}deg)` : undefined,
  });
  const handlesOf = (e: DesignElement): Handle[] =>
    e.kind === "line"
      ? ["w", "e"]
      : e.kind === "text"
        ? ["nw", "ne", "se", "sw"]
        : ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
  /** Drags of elements: drawing a new one, moving one, or resizing one by a handle. */
  const dragElement = (clientX: number, clientY: number, shift: boolean) => {
    const d = elDrag.current;
    if (!d) return;
    const p = designPoint(clientX, clientY);
    let dx = p.x - d.x;
    let dy = p.y - d.y;
    if (!d.moved && Math.hypot(dx, dy) < 2 * p.per) return;
    d.moved = true;
    // Alt+drag, as in Figma: the element stays and a copy of it is dragged.
    if (d.copy && d.mode === "move") {
      d.copy = false;
      d.orig = copyEl(d.orig, 0);
      d.id = d.orig.id;
    }
    const o = d.orig;
    if (d.mode === "move") {
      // Shift keeps it on one line, across or up and down.
      if (shift) Math.abs(dx) > Math.abs(dy) ? (dy = 0) : (dx = 0);
      upsert({ ...o, x: o.x + dx, y: o.y + dy });
    } else if (d.mode === "resize" && d.handle) {
      const r = resized(o, d.handle, dx, dy, shift || o.kind === "text" || o.kind === "image");
      if (o.kind === "text") {
        const size = Math.max(6, Math.round((o.size ?? 48) * (r.h / Math.max(1, o.h))));
        upsert({ ...o, size, x: r.x, y: r.y, ...textBox({ ...o, size }, elFont) });
      } else upsert({ ...o, ...r });
    } else if (d.mode === "turn") {
      setTurning(true);
      upsert({ ...o, rotation: turned(o, d, p, shift) });
    } else if (d.mode === "create" && o.kind !== "text") {
      if (o.kind === "line") {
        let angle = Math.atan2(dy, dx);
        if (shift) angle = Math.round(angle / (Math.PI / 4)) * (Math.PI / 4);
        const len = Math.hypot(dx, dy);
        const mx = d.x + (Math.cos(angle) * len) / 2;
        const my = d.y + (Math.sin(angle) * len) / 2;
        upsert({ ...o, x: mx - len / 2, y: my, w: len, h: 0, rotation: (angle * 180) / Math.PI });
      } else {
        let w = Math.abs(dx);
        let h = Math.abs(dy);
        // Shift draws a square or a circle.
        if (shift) w = h = Math.max(w, h);
        upsert({ ...o, x: dx < 0 ? d.x - w : d.x, y: dy < 0 ? d.y - h : d.y, w, h });
      }
    }
  };
  const endElementDrag = () => {
    const d = elDrag.current;
    elDrag.current = null;
    setTurning(false);
    if (!d || d.mode !== "create") return;
    // A click, not a drag: a shape of the usual size, centred where you clicked.
    if (!d.moved && d.orig.kind !== "text") {
      const o = d.orig;
      upsert(
        o.kind === "line"
          ? { ...o, x: d.x - 80, y: d.y, w: 160, h: 0 }
          : { ...o, x: d.x - 50, y: d.y - 50, w: 100, h: 100 },
      );
    }
    setTool("move");
    if (d.orig.kind === "text")
      setTimeout(() => {
        const box = document.getElementById("el-text") as HTMLTextAreaElement | null;
        box?.focus();
        box?.select();
      }, 50);
  };
  // Pictures of image elements, from this browser's storage.
  const imageIds = allElements
    .filter((e) => e.kind === "image")
    .map((e) => e.id)
    .join(" ");
  useEffect(() => {
    const need = imageIds.split(" ").filter((id) => id && !elPics[id]);
    if (!need.length) return;
    let live = true;
    void Promise.all(
      need.map(async (id) => {
        const src = elementsNow.current.find((e) => e.id === id)?.src;
        const blob = (await storage.loadPicture(`el:${id}`)) ?? (src ? await fetchBlob(src).catch(() => null) : null);
        return [id, blob ? await openPhoto(blob).catch(() => null) : null] as const;
      }),
    ).then((list) => {
      const found = list.filter((pair): pair is readonly [string, ImageBitmap] => Boolean(pair[1]));
      if (live && found.length) setElPics((p) => ({ ...p, ...Object.fromEntries(found) }));
    });
    return () => {
      live = false;
    };
  }, [imageIds]);

  keys.current = (event: KeyboardEvent) => {
    // On the home screen there is nothing to edit.
    if (home) return;
    // Ctrl+\ hides or shows all the panels, as in Figma, wherever the focus is.
    if ((event.ctrlKey || event.metaKey) && event.code === "Backslash") {
      event.preventDefault();
      if (!event.repeat && !document.querySelector("dialog[open]")) foldAll();
      return;
    }
    const target = event.target;
    const key = event.key.toLowerCase();
    const mod = event.ctrlKey || event.metaKey;
    // In a text box Ctrl+Z undoes the typing there; after a slider, a switch or a list it undoes here.
    if (
      mod &&
      !event.altKey &&
      (key === "z" || key === "y") &&
      !document.querySelector("dialog[open]") &&
      !(target instanceof Element && target.closest(`${TYPED}, textarea, [contenteditable]`))
    ) {
      event.preventDefault();
      stepBack(key === "y" || event.shiftKey);
      return;
    }
    if ((target instanceof Element && target.closest("input, textarea, select, [contenteditable]")) || event.altKey)
      return;
    if (mod && event.shiftKey && key === "k") {
      event.preventDefault();
      imageInput.current?.click();
      return;
    }
    if (selElement) {
      if (event.key === "Delete" || event.key === "Backspace") {
        event.preventDefault();
        removeEl(selElement.id);
        return;
      }
      if (mod && key === "d") {
        event.preventDefault();
        duplicateEl(selElement.id);
        return;
      }
      // Ctrl+] brings it forward one place, Ctrl+[ sends it back, as in Figma.
      if (mod && (event.key === "]" || event.key === "[")) {
        event.preventDefault();
        orderEl(selElement.id, event.key === "]" ? 1 : -1);
        return;
      }
      const step = event.shiftKey ? 10 : 1;
      const nudge = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[
        event.key as "ArrowLeft"
      ];
      if (nudge && !selElement.locked) {
        event.preventDefault();
        patchEl(selElement.id, { x: selElement.x + nudge[0], y: selElement.y + nudge[1] });
        return;
      }
    }
    if (event.key === "Escape") {
      setTool("move");
      setSelEl(null);
      setSelSong(null);
      return;
    }
    if (mod) return;
    if (key === "s") {
      cutSong();
      return;
    }
    if (key === "q" || key === "w") {
      trimSong(key === "q" ? "left" : "right");
      return;
    }
    if ((event.key === "Delete" || event.key === "Backspace") && selSong) {
      event.preventDefault();
      deleteSelSong();
      return;
    }
    const next = ({ v: "move", r: "rect", o: "ellipse", l: "line", t: "text" } as Record<string, Tool>)[key];
    if (next) setTool(next);
  };
  /** Alt+click on a layer you added makes a copy of it; the template's own layers have none. */
  const duplicateNode = (node: LayerNode) => {
    if (node.id.startsWith("el:")) duplicateEl(node.id.slice(3));
  };
  const songIndex = (node: LayerNode) =>
    node.id.startsWith("song-") ? songs.findIndex((s) => s.id === node.id.slice(5)) : -1;
  /** Phonk's or Beast's own layers, front first, and a new order for them. */
  const partOrder: string[] = phonk ? phonkOrder(vlook) : beast ? beastOrder(vlook) : [];
  const setPartOrder = (order: string[]) =>
    phonk ? editBeat({ order: order as PhonkPart[] }) : editBeast({ order: order as BeastPart[] });
  /** The one of them that a node is, when it is one that can be moved. In Beast the song's name is one, too. */
  const ownPart = (node: LayerNode) => {
    const own = beast && node.id.startsWith("song-") ? "list" : node.id;
    return partOrder.find((id) => id === own);
  };
  const moveNode = (node: LayerNode, target: LayerNode, place: Place) => {
    if (node.id.startsWith("el:")) {
      moveEl(node.id.slice(3), target.id.replace(/^el:/, ""), place);
      return;
    }
    const part = ownPart(node);
    if (part) {
      const rest = partOrder.filter((id) => id !== part);
      const at = rest.findIndex((id) => id === ownPart(target));
      if (at >= 0) {
        rest.splice(at + (place === "above" ? 0 : 1), 0, part);
        setPartOrder(rest);
      }
      return;
    }
    const from = songIndex(node);
    const to = songIndex(target);
    if (from < 0 || to < 0) return;
    // Taking the song out moves those after it up one place.
    moveTo(from, (place === "above" ? to : to + 1) - (from < to ? 1 : 0));
  };
  /** The layers that go up and down: your elements, Phonk's and Beast's own layers, and the songs where the list is shown. */
  const movableNode = (node: LayerNode) =>
    node.id.startsWith("el:") || Boolean(ownPart(node)) || (node.id.startsWith("song-") && !solo && !isLocked("list"));
  /**
   * Where a dragged layer goes when let go over a row: a song among the songs; an element beside
   * another, or over the template's own layers to the nearest place it can be: in front of the
   * words, at the top of Light & shade, or at its bottom.
   */
  const dropSpot = (nodes: LayerNode[], node: LayerNode, over: LayerNode, upper: boolean) => {
    const beside = { target: over, place: upper ? ("above" as const) : ("below" as const) };
    if (node.id.startsWith("song-") && !beast) return over.id.startsWith("song-") ? beside : null;
    const list = nodes[0].children ?? [];
    const at = list.findIndex((n) => n.id === over.id || n.children?.some((c) => c.id === over.id));
    if (ownPart(node)) {
      // One of the template's own layers stays among them: above the first or below the last at most.
      if (ownPart(over)) return beside;
      const parts = list.filter(ownPart);
      if (at < 0) return null;
      return at < list.indexOf(parts[0])
        ? { target: parts[0], place: "above" as const }
        : { target: ownPart(list[at]) ? list[at] : parts.at(-1)!, place: "below" as const };
    }
    if (over.id.startsWith("el:")) return beside;
    const own = list.findIndex((n) => !n.id.startsWith("el:"));
    const lights = list.findIndex((n) => n.id === "lights");
    if (at < 0 || lights < 0) return null;
    if (at === own && at < lights) return { target: list[own], place: "above" as const };
    const last = list[lights].children?.at(-1);
    if (at > lights && last) return { target: last, place: "below" as const };
    return { target: list[lights], place: "in" as const };
  };
  /** One place up (1) or down (−1), by the arrows of a row. */
  const stepNode = (node: LayerNode, by: number) => {
    const part = ownPart(node);
    if (part) {
      const order = [...partOrder];
      const at = order.indexOf(part);
      [order[at], order[at - by]] = [order[at - by], part];
      setPartOrder(order);
    } else if (node.id.startsWith("el:")) orderEl(node.id.slice(3), by);
    else moveTo(songIndex(node), songIndex(node) - by);
  };
  const nodeSteps = (node: LayerNode) => {
    if (node.id.startsWith("el:")) return elSteps(node.id.slice(3));
    const part = ownPart(node);
    if (part) {
      return { up: partOrder[0] !== part, down: partOrder.at(-1) !== part };
    }
    const at = songIndex(node);
    return { up: at > 0, down: at >= 0 && at < songs.length - 1 };
  };
  const moving = { movable: movableNode, dropSpot, onMove: moveNode, stepsOf: nodeSteps, onStep: stepNode };
  /** An element as a layer. */
  const elementNode = (e: DesignElement): LayerNode => ({
    id: `el:${e.id}`,
    name: e.id === vlook.motionMask?.id ? `${e.name} · Lights mask` : e.name,
    edit: e.name,
    kind: e.kind === "text" ? "text" : e.kind === "image" ? "image" : "shape",
    hide: `el:${e.id}`,
  });
  /** Shapes that can be the floating lights' mask, and the one that is. */
  const maskShapes = shownElements.filter((e) => e.kind !== "line" && e.kind !== "text");
  const maskShape = maskShapes.find((e) => e.id === vlook.motionMask?.id) ?? null;
  /** Your elements, front first, as layers. */
  const elementNodes: LayerNode[] = [...elStack].reverse().map(elementNode);
  /** A layer renamed in place in the layers panel: a song, the title, the line below it or an element. */
  const renameNode = (node: LayerNode, text: string) => {
    if (node.id.startsWith("song-")) {
      renameSong(node.id.slice(5), text);
    } else if (node.id === "title")
      editWords(focusWide ? { title: text, accent: titleParts(vwords).amber } : { title: text });
    else if (node.id === "accent") editWords({ title: titleParts(vwords).white, accent: text });
    else if (node.id === "credit") editWords({ subtitle: text });
    else if (node.id === "eyebrow") editWords({ eyebrow: text });
    else if (node.id.startsWith("el:") && text.trim()) patchEl(node.id.slice(3), { name: text.trim() });
  };
  const hiddenElements = shownElements.filter((e) => e.hidden).map((e) => `el:${e.id}`);
  const lockedElements = shownElements.filter((e) => e.locked).map((e) => `el:${e.id}`);
  /**
   * Locks or unlocks a layer: an element itself; a group of only elements (Light & shade) all its
   * elements at once; any other layer or group of the template by its id in the look.
   */
  const lockNode = (node: LayerNode) => {
    const ids = node.id.startsWith("el:") ? [node.id] : (node.children ?? []).map((c) => c.id);
    if (ids.length && ids.every((id) => id.startsWith("el:"))) {
      const els = shownElements.filter((e) => ids.includes(`el:${e.id}`));
      const lock = !els.every((e) => e.locked);
      setElements(elementsNow.current.map((e) => (els.includes(e) ? { ...e, locked: lock || undefined } : e)));
      return;
    }
    const now = vlook.locked ?? [];
    const next = now.includes(node.id) ? now.filter((id) => id !== node.id) : [...now, node.id];
    editLook({ locked: next.length ? next : undefined });
  };
  const selectNode = (node: LayerNode) => {
    if (node.id.startsWith("el:")) {
      setSelEl(node.id.slice(3));
      setTab("Design");
    } else pick(node.id);
  };
  const toggleNode = (id: string) => {
    if (id.startsWith("el:")) {
      const el = shownElements.find((e) => e.id === id.slice(3));
      if (el) patchEl(el.id, { hidden: !el.hidden });
      return;
    }
    const now = vlook.hidden ?? [];
    const layer = id as NonNullable<Look["hidden"]>[number];
    editLook({ hidden: now.includes(layer) ? now.filter((l) => l !== layer) : [...now, layer] });
  };
  /** Focus List 16:9: its layers, front first. */
  const focusWide = vlook.design === "focus" && layout === "landscape";
  /** Focus List's title in its two parts, white and amber. */
  const focusTitle = titleParts(vwords);
  const focusNodes: LayerNode[] = [
    {
      id: "page",
      name: "Focus List · 1920 × 1080",
      kind: "frame",
      children: [
        ...[...shownElements]
          .reverse()
          .filter((e) => !e.behind)
          .map(elementNode),
        {
          id: "words",
          name: "Words",
          kind: "group",
          children: [
            {
              id: "eyebrow",
              name: vwords.eyebrow || "Handwritten line",
              kind: "text",
              hide: "eyebrow",
              edit: vwords.eyebrow,
            },
            {
              id: "title",
              name: focusTitle.white || "Title, white",
              kind: "text",
              hide: "title",
              edit: focusTitle.white,
            },
            {
              id: "accent",
              name: focusTitle.amber || "Title, amber",
              kind: "text",
              hide: "accent",
              edit: focusTitle.amber,
            },
            {
              id: "credit",
              name: vwords.subtitle || "Small line",
              kind: "text",
              hide: "credit",
              edit: vwords.subtitle,
            },
          ],
        },
        {
          id: "list",
          name: "Song list",
          kind: "group",
          hide: "list",
          children: songs.map((song, i): LayerNode => ({
            id: `song-${song.id}`,
            name: `${String(i + 1).padStart(2, "0")}. ${song.title}`,
            kind: "text",
            edit: song.title,
          })),
        },
        {
          id: "lights",
          name: "Light & shade",
          kind: "group",
          children: [...shownElements]
            .reverse()
            .filter((e) => e.behind)
            .map(elementNode),
        },
        { id: "photo", name: ownPhoto ? "Own photo" : "Photo", kind: "image", hide: "photo" },
        { id: "background", name: "Background", kind: "image" },
      ],
    },
  ];
  /** Phonk, 16:9 and 9:16: its layers, front first, as you moved them. */
  const soloSong = songs[current];
  const phonkParts: LayerNode[] = [
    {
      id: "credit",
      name: vwords.subtitle || "Small line",
      kind: "text",
      hide: "credit",
      edit: vwords.subtitle,
    },
    { id: "spectrum", name: "Neon & side bars", kind: "shape", hide: "spectrum" },
    { id: "eyebrow", name: "Squares of light", kind: "shape", hide: "eyebrow" },
    {
      id: "cover",
      name: "Cover",
      kind: "group",
      children: [
        { id: "title", name: vwords.title || "Name", kind: "text", hide: "title", edit: vwords.title },
        ...(soloSong
          ? [
              {
                id: `song-${soloSong.id}`,
                name: soloSong.title,
                kind: "text" as const,
                hide: "list",
                edit: soloSong.title,
              },
            ]
          : []),
        { id: "panel", name: "Cover photo", kind: "image", hide: "panel" },
      ],
    },
  ];
  /** Beast, 16:9 and 9:16: its layers, front first, as you moved them. */
  const beastParts: Record<BeastPart, LayerNode | null> = {
    list: soloSong
      ? { id: `song-${soloSong.id}`, name: soloSong.title, kind: "text", hide: "list", edit: soloSong.title }
      : null,
    panel: { id: "panel", name: "Figure", kind: "image", hide: "panel" },
    eyebrow: { id: "eyebrow", name: "Dust", kind: "shape", hide: "eyebrow" },
    credit: {
      id: "credit",
      name: vwords.subtitle || "Small line",
      kind: "text",
      hide: "credit",
      edit: vwords.subtitle,
    },
    title: { id: "title", name: vwords.title || "Title", kind: "text", hide: "title", edit: vwords.title },
  };
  const beastNodes: LayerNode[] = [
    {
      id: "page",
      name: `Beast · ${layout === "portrait" ? "1080 × 1920" : "1920 × 1080"}`,
      kind: "frame",
      children: [
        ...[...shownElements]
          .reverse()
          .filter((e) => !e.behind)
          .map(elementNode),
        ...beastOrder(vlook).flatMap((id) => beastParts[id] ?? []),
        {
          id: "lights",
          name: "Behind the title",
          kind: "group",
          children: [...shownElements]
            .reverse()
            .filter((e) => e.behind)
            .map(elementNode),
        },
        { id: "photo", name: "Glow", kind: "shape", hide: "photo" },
      ],
    },
  ];
  const phonkNodes: LayerNode[] = [
    {
      id: "page",
      name: `Phonk · ${layout === "portrait" ? "1080 × 1920" : "1920 × 1080"}`,
      kind: "frame",
      children: [
        ...[...shownElements]
          .reverse()
          .filter((e) => !e.behind)
          .map(elementNode),
        ...phonkOrder(vlook).flatMap((id) => phonkParts.filter((n) => n.id === id)),
        {
          id: "lights",
          name: "Behind the cover",
          kind: "group",
          children: [...shownElements]
            .reverse()
            .filter((e) => e.behind)
            .map(elementNode),
        },
        { id: "photo", name: "Background", kind: "image", hide: "photo" },
      ],
    },
  ];
  /** Hustle, 16:9 and 9:16: its layers, front first. The moods, shapes and lightning are always behind the cut-out. */
  const hustleNodes: LayerNode[] = [
    {
      id: "page",
      name: `Hustle · ${layout === "portrait" ? "1080 × 1920" : "1920 × 1080"}`,
      kind: "frame",
      children: [
        ...[...shownElements]
          .reverse()
          .filter((e) => !e.behind)
          .map(elementNode),
        { id: "title", name: vwords.title || "Title", kind: "text", hide: "title", edit: vwords.title },
        ...(soloSong
          ? [
              {
                id: `song-${soloSong.id}`,
                name: `Now playing: ${soloSong.title}`,
                kind: "text" as const,
                hide: "list",
                edit: soloSong.title,
              },
            ]
          : []),
        { id: "cta", name: "CTA button", kind: "shape", hide: "cta" },
        { id: "spectrum", name: "Waveform", kind: "shape", hide: "spectrum" },
        { id: "overlay", name: "Overlay videos", kind: "image", hide: "overlay" },
        ...(vlook.hustle?.vhs ? [{ id: "vhs", name: "VHS texture", kind: "shape" as const, hide: "vhs" }] : []),
        { id: "panel", name: cutout ? "Cutout" : "Cutout (none yet)", kind: "image", hide: "panel" },
        {
          id: "lights",
          name: "Behind the cutout",
          kind: "group",
          children: [...shownElements]
            .reverse()
            .filter((e) => e.behind)
            .map(elementNode),
        },
        ...(vlook.hustle?.lightning
          ? [{ id: "lightning", name: "Lightning", kind: "shape" as const, hide: "lightning" }]
          : []),
        ...(vlook.hustle?.ghosts
          ? [{ id: "ghosts", name: "Ghost shapes", kind: "shape" as const, hide: "ghosts" }]
          : []),
        ...(vlook.hustle?.mood ? [{ id: "mood", name: "Background mood", kind: "shape" as const, hide: "mood" }] : []),
        { id: "photo", name: "Background", kind: "image", hide: "photo" },
      ],
    },
  ];
  /** Glass List 16:9: its layers, front first. */
  const glassWide = vlook.design === "glass" && layout === "landscape";
  const glassNodes: LayerNode[] = [
    {
      id: "page",
      name: "Glass List · 1920 × 1080",
      kind: "frame",
      children: [
        ...[...shownElements]
          .reverse()
          .filter((e) => !e.behind)
          .map(elementNode),
        {
          id: "words",
          name: "Words",
          kind: "group",
          children: [
            { id: "title", name: vwords.title || "Title", kind: "text", hide: "title", edit: vwords.title },
            {
              id: "credit",
              name: vwords.subtitle || "Line at the bottom",
              kind: "text",
              hide: "credit",
              edit: vwords.subtitle,
            },
          ],
        },
        {
          id: "list",
          name: "Song list",
          kind: "group",
          hide: "list",
          children: songs.map((song, i): LayerNode => ({
            id: `song-${song.id}`,
            name: `${String(i + 1).padStart(2, "0")}. ${song.title}`,
            kind: "text",
            edit: song.title,
          })),
        },
        { id: "panel", name: "Glass panel", kind: "shape", hide: "panel" },
        {
          id: "lights",
          name: "Light & shade",
          kind: "group",
          children: [...shownElements]
            .reverse()
            .filter((e) => e.behind)
            .map(elementNode),
        },
        { id: "photo", name: ownPhoto ? "Own photo" : "Photo", kind: "image", hide: "photo" },
        { id: "background", name: "Background", kind: "image" },
      ],
    },
  ];
  /** Glass List, Phonk and Beast: where the title, the line and the song list (or name) are, to pick and drag them in the preview. */
  type GlassPart = "title" | "credit" | "list";
  const boxed = glassWide || solo;
  const boxSettings = { ...settings, look: vlook, words: vwords };
  const glassBoxes = glassWide
    ? glassRects(boxSettings, songs.length)
    : phonk
      ? phonkRects(boxSettings, soloSong?.title)
      : beast
        ? beastRects(boxSettings, soloSong?.title)
        : hustle
          ? hustleRects(boxSettings, soloSong?.title)
          : null;
  /** The part's layer in Layers: Phonk and Beast show the name of the song playing. */
  const partNode = (id: GlassPart) => (solo && id === "list" && soloSong ? `song-${soloSong.id}` : id);
  const glassAt = (x: number, y: number): GlassPart | null =>
    (["title", "credit", "list"] as const).find((id) => {
      const r = glassBoxes?.[id];
      return (
        r &&
        !vlook.hidden?.includes(id) &&
        !isLocked(partNode(id)) &&
        x >= r.x &&
        x <= r.x + r.w &&
        y >= r.y &&
        y <= r.y + r.h
      );
    }) ?? null;
  /** The part of Glass List or Phonk picked in Layers or the preview; the glass panel moves with its songs. */
  const glassPicked: GlassPart | null = !boxed
    ? null
    : (glassWide && activeNode === "panel") || (solo && activeNode.startsWith("song-"))
      ? "list"
      : activeNode === "title" || activeNode === "credit" || activeNode === "list"
        ? activeNode
        : null;
  const GLASS_NAMES: Record<GlassPart, string> = phonk
    ? { title: "Name", credit: "Corner line", list: "Song name" }
    : beast
      ? { title: "Title", credit: "Small line", list: "Song name" }
      : hustle
        ? { title: "Title", credit: "Small line", list: "Now playing" }
        : { title: "Title", credit: "Line at the bottom", list: "Song list and glass" };
  /** Phonk and Beast keep the places of their texts in 9:16 apart from those in 16:9. */
  const tallText = solo && layout === "portrait";
  const glassXY = (part: GlassPart) => {
    const at = tallText ? (vtype.tall ?? {}) : vtype;
    return [at[`${part}X`] ?? 0, at[`${part}Y`] ?? 0] as const;
  };
  const moveText = (part: GlassPart, x: number, y: number) => {
    const to = { [`${part}X`]: x, [`${part}Y`]: y };
    editType(tallText ? { tall: { ...vtype.tall, ...to } } : to);
  };
  /** The Glass List layer whose effects are shown: the one picked in Layers or the preview. */
  const glassFxLayer: EffectLayer | null =
    glassWide && (activeNode === "title" || activeNode === "list" || activeNode === "panel" || activeNode === "photo")
      ? activeNode
      : null;
  /** Effects of a Glass List layer, as in Figma: drop shadow, inner shadow, blur. */
  const glassEffectsGroup = (fxOf: EffectLayer) => (
    <Group title="Effects">
      <EffectsPanel
        key={`glass-${fxOf}`}
        id={`gfx-${fxOf}`}
        effects={vlook.effects?.[fxOf] ?? GLASS_EFFECTS[fxOf]}
        types={GLASS_FX_TYPES[fxOf]}
        blurName={fxOf === "panel" ? "Background blur" : undefined}
        onChange={(list) => editLook({ effects: { ...vlook.effects, [fxOf]: list } })}
      />
      <p className="hint small">
        {fxOf === "list"
          ? "On the song names. "
          : fxOf === "panel"
            ? "Background blur: how frosted the glass is. "
            : ""}
        Sizes are in the 1280 × 720 design, as in Figma.
      </p>
      <button type="button" onClick={() => editLook({ effects: { ...vlook.effects, [fxOf]: GLASS_EFFECTS[fxOf] } })}>
        Reset this layer to design
      </button>
    </Group>
  );
  /** Transform, as in a design tool: where a part of Glass List or Phonk is, moved from its place in the design. */
  const glassTransform = (part: GlassPart) => {
    const [x, y] = glassXY(part);
    return (
      <Group title="Transform">
        <p className="hint small">
          {GLASS_NAMES[part]}: moved from its place in the design, in the {DW} × {DH} design. You can also drag it in
          the preview.
        </p>
        <div className="pair">
          <NumberField
            id={`move-${part}-x`}
            icon="X"
            label="Move right (+) or left (−)"
            unit="px"
            value={x}
            onChange={(value) => moveText(part, value, y)}
          />
          <NumberField
            id={`move-${part}-y`}
            icon="Y"
            label="Move down (+) or up (−)"
            unit="px"
            value={y}
            onChange={(value) => moveText(part, x, value)}
          />
        </div>
        {(x !== 0 || y !== 0) && (
          <button type="button" className="link" onClick={() => moveText(part, 0, 0)}>
            Back to its place in the design
          </button>
        )}
      </Group>
    );
  };
  /** The layers of Play Card, front first, as a design tool lists them. */
  const layerNodes: LayerNode[] = [
    {
      id: "page",
      name: "Play Card · 1920 × 1080",
      kind: "frame",
      children: [
        ...elementNodes,
        {
          id: "list",
          name: "Song list",
          kind: "group",
          hide: "list",
          children: [
            { id: "band", name: "Now playing row", kind: "shape", hide: "band" },
            ...songs.map((song, i): LayerNode => ({
              id: `song-${song.id}`,
              name: `${i + 1}. ${song.title}`,
              kind: "text",
              edit: song.title,
            })),
          ],
        },
        {
          id: "credit",
          name: vwords.subtitle || "Line below the name",
          kind: "text",
          hide: "credit",
          edit: vwords.subtitle,
        },
        { id: "title", name: vwords.title || "Title", kind: "text", hide: "title", edit: vwords.title },
        { id: "panel", name: "Panel", kind: "shape", hide: "panel" },
        {
          id: "photo",
          name: "Photo card",
          kind: "frame",
          hide: "photo",
          children: [
            { id: "spectrum", name: "Music spectrum", kind: "spectrum", hide: "spectrum" },
            { id: "photo-image", name: ownPhoto ? "Own photo" : "Photo", kind: "image" },
          ],
        },
        { id: "background", name: "Background", kind: "image" },
      ],
    },
  ];
  const findNode = (list: LayerNode[]): LayerNode | undefined => {
    for (const node of list) {
      if (node.id === activeNode) return node;
      const inside = node.children && findNode(node.children);
      if (inside) return inside;
    }
  };
  const activeName = findNode(layerNodes)?.name ?? "Page";
  /** A settings section of the Design tab: always, or only for its layer when editing layer by layer. */
  const show = (part: EffectLayer | null) => !layered || (activeNode !== "background" && sel === part);
  /** The Play Card layer under a point of the preview, front layers first. */
  const layerAt = (target: HTMLElement, clientX: number, clientY: number): EffectLayer | "credit" | null => {
    const rect = target.getBoundingClientRect();
    const x = ((clientX - rect.left) / rect.width) * PLAY_GRID.w;
    const y = ((clientY - rect.top) / rect.height) * PLAY_GRID.h;
    const order = vwords.subtitle && !vlook.hidden?.includes("credit") ? (["credit"] as const) : [];
    for (const id of [...order, "title", "list", "panel", "photo"] as const) {
      const l = layerRects[id];
      if (x >= l.x && x <= l.x + l.w && y >= l.y && y <= l.y + l.h) return id;
    }
    return null;
  };
  const editType = (change: Partial<Typography>) => editLook({ type: { ...vtype, ...change } });
  const vstyle: TextStyle = vtype[layer];
  const editStyle = (change: Partial<TextStyle>) => editType({ [layer]: { ...vstyle, ...change } });
  const editWords = (change: Partial<Words>) =>
    ownSong ? patchSong(ownSong.id, { words: { ...ownSong.words, ...change } }) : setWords(change);
  const scopeBar = songs.length > 0 && (
    <fieldset className="options scope">
      <legend>Change</legend>
      <UndoRedo
        canUndo={stepsOf(slot).undo.length > 0}
        canRedo={stepsOf(slot).redo.length > 0}
        onUndo={() => stepBack(false)}
        onRedo={() => stepBack(true)}
      />
      <div>
        <label>
          <input type="radio" name="scope" checked={!perSong} onChange={() => setScope("all")} />
          <span>All songs</span>
        </label>
        <label>
          <input type="radio" name="scope" checked={perSong} onChange={() => setScope("song")} />
          <span>This song</span>
        </label>
      </div>
      <p className="hint">
        {ownSong
          ? `Editing only “${ownSong.title}”, the song playing now.`
          : styled.length === 0
            ? "Every song has this style."
            : `${styled.length === 1 ? `“${styled[0].title}” has` : `${styled.length} songs have`} a style of ${styled.length === 1 ? "its" : "their"} own, set with This song.`}
      </p>
      <div className="scope-actions">
        <button
          type="button"
          disabled={styled.length === 0}
          title={
            styled.length === 0
              ? "Every song has the same style already"
              : ownSong
                ? "Give every song the style of this song. Their photos and words stay."
                : "Give every song the style of All songs. Their photos and words stay."
          }
          onClick={useForAll}
        >
          Use for all
        </button>
        {ownSong &&
          (styled.includes(ownSong) ||
            Object.keys(ownSong.words ?? {}).length > 0 ||
            (ownSong.frame && !photos[ownSong.id])) && (
            <button
              type="button"
              title="This song goes back to the style and words of All songs. A photo of its own stays."
              onClick={() => followAllSongs(ownSong)}
            >
              Follow All songs
            </button>
          )}
      </div>
    </fieldset>
  );

  /**
   * Opens a template. A built-in one comes back as you left it, with its own look, words, photo
   * and songs; one of your saved templates brings its look to its design. The template you leave
   * keeps everything you changed in it.
   */
  const chooseTemplate = (template: Template, own: boolean) =>
    setSettings((s) => {
      const from = keyOf(s.look);
      const to = keyOf(template.look);
      const looks = { ...s.looks, [from]: s.look };
      const texts = { ...s.texts, [from]: s.words };
      return {
        ...s,
        looks,
        texts,
        look: own ? template.look : (looks[to] ?? template.look),
        words: texts[to] ?? firstWords(template.look),
      };
    });
  /** Duplicated templates, as cards: each opens with its own look, words, songs and photo. */
  const copyTemplates = (settings.copies ?? []).map((c): Template => {
    const base = TEMPLATES.find((t) => designOf(t.look) === c.design);
    return { name: c.name, look: { ...(base?.look ?? DEFAULTS.look), slot: c.id }, words: base?.words };
  });
  /** What a template card shows: its name, songs and small picture. */
  const cardOf = (template: Template, own: boolean) => {
    const d = keyOf(template.look);
    const here = d === slot;
    const cardLook = own ? template.look : here ? settings.look : (settings.looks?.[d] ?? template.look);
    const cardWords = here ? settings.words : (settings.texts?.[d] ?? firstWords(template.look));
    // A template without songs still shows its design, with sample names.
    const cardSongs = lists[d]?.length ? lists[d]! : sampleSongs(designAt(d));
    const cardPhoto = photoOf(d);
    const label = own ? template.name : nameOf(d);
    const id = own ? `mine:${template.name}` : d;
    const picture = scene && cardSongs.length > 0 && cardPhoto && (
      <Thumb
        scene={{ ...scene, settings: { ...settings, words: cardWords }, songs: cardSongs, photo: cardPhoto }}
        look={cardLook}
        own={{ photo: cardPhoto, frame: frameOf(d), cutout: backdrops[d] }}
      />
    );
    return { d, here, label, id, picture };
  };
  const templateCard = (template: Template, own: boolean) => {
    const { d, here, label, id, picture } = cardOf(template, own);
    return (
      <li
        key={id}
        onContextMenu={(event) => {
          event.preventDefault();
          setMenu({ id, x: event.clientX, y: event.clientY });
        }}
      >
        <button
          type="button"
          className="template"
          aria-pressed={own ? JSON.stringify(template.look) === JSON.stringify(look) : here}
          onClick={() => chooseTemplate(template, own)}
          onDoubleClick={() => setRenaming(id)}
        >
          <span className="frame">
            {picture}
            <span className="tick" aria-hidden="true">
              <Icon name="check" />
            </span>
          </span>
          {renaming !== id && <span className="label">{label}</span>}
        </button>
        {renaming === id && !home && (
          <input
            className="rename"
            aria-label={`New name for ${label}`}
            defaultValue={label}
            autoFocus
            onFocus={(event) => event.currentTarget.select()}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.currentTarget.blur();
              if (event.key === "Escape") {
                renameCancel.current = true;
                event.currentTarget.blur();
              }
            }}
            onBlur={(event) => {
              if (!renameCancel.current) renameTemplate(template, own, event.currentTarget.value);
              renameCancel.current = false;
              setRenaming(null);
            }}
          />
        )}
        <span className="cardtools">
          {!own && (
            <button
              type="button"
              className="icon"
              aria-label={`Duplicate ${label}`}
              title="Duplicate"
              onClick={() => void duplicateTemplate(d)}
            >
              <Icon name="copy" />
            </button>
          )}
          <button
            type="button"
            className="icon"
            aria-label={`Rename ${label}`}
            title="Rename"
            onClick={() => setRenaming(id)}
          >
            <Icon name="edit" />
          </button>
          {(own || template.look.slot) && (
            <button
              type="button"
              className="icon danger"
              aria-label={`Delete ${label}`}
              title="Delete"
              onClick={() => (own ? deleteTemplate(template) : deleteCopy(d))}
            >
              <Icon name="remove" />
            </button>
          )}
        </span>
      </li>
    );
  };

  /** Every template with whether it is one of your saved styles. */
  const everyTemplate = (): [Template, boolean][] => [
    ...[...TEMPLATES, ...copyTemplates].map((t): [Template, boolean] => [t, false]),
    ...mine.map((t): [Template, boolean] => [t, true]),
  ];
  const findTemplate = (id: string) =>
    everyTemplate().find(([t, own]) => (own ? `mine:${t.name}` : keyOf(t.look)) === id);
  /** Songs' file size and length, as "133.5M | 41:59". */
  const sizeAndLength = (list: Song[]) => {
    const files = new Set(list.map((song) => song.blob));
    const bytes = [...files].reduce((sum, blob) => sum + blob.size, 0);
    return `${(bytes / 1048576).toFixed(1)}M | ${clock(totalFrames(list) / FPS)}`;
  };
  const openTemplate = (id: string, upload = false) => {
    const found = findTemplate(id);
    if (!found) return;
    player.pause();
    chooseTemplate(found[0], found[1]);
    setHome(false);
    if (upload) setUploading(true);
  };
  const createProject = async () => {
    const id = await duplicateTemplate(slot, `Project ${(settings.copies?.length ?? 0) + 1}`);
    // It opens at once, empty, ready for its songs.
    setSettings((s) => {
      const look = s.looks?.[id];
      if (!look) return s;
      const from = keyOf(s.look);
      return {
        ...s,
        looks: { ...s.looks, [from]: s.look },
        texts: { ...s.texts, [from]: s.words },
        look,
        words: s.texts?.[id] ?? s.words,
      };
    });
    setHome(false);
    setUploading(true);
  };
  const renameById = (id: string, value: string | null) => {
    const found = findTemplate(id);
    if (found && value !== null) renameTemplate(found[0], found[1], value);
    setRenaming(null);
  };
  /** Only copies and your own styles can be deleted; the built-in templates stay. */
  const deleteById = (id: string) => {
    const found = findTemplate(id);
    if (!found) return;
    const [template, own] = found;
    if (own) deleteTemplate(template);
    else if (template.look.slot) deleteCopy(template.look.slot);
  };
  const duplicateById = (id: string) => {
    const found = findTemplate(id);
    if (!found) return;
    const [template, own] = found;
    if (!own) return void duplicateTemplate(id);
    let name = `${template.name} copy`;
    while (mine.some((t) => t.name === name)) name += " copy";
    const next = [...mine, { ...template, name }];
    setMine(next);
    storage.saveTemplates(next);
    setRenaming(`mine:${name}`);
  };
  const menuItems = (id: string): MenuItem[] => {
    const found = findTemplate(id);
    const removable = Boolean(found && (found[1] || found[0].look.slot));
    return [
      { label: "Open", run: () => openTemplate(id) },
      { label: "Upload songs", run: () => openTemplate(id, true) },
      { label: "Rename", keyName: "F2", run: () => setRenaming(id) },
      { label: "Duplicate", apart: true, run: () => duplicateById(id) },
      { label: "Delete", keyName: "Delete", danger: true, disabled: !removable, run: () => deleteById(id) },
    ];
  };
  const projects: Project[] = !home
    ? []
    : everyTemplate().map(([template, own]) => {
        const card = cardOf(template, own);
        return {
          id: card.id,
          name: card.label,
          note: own ? "Saved style" : lists[card.d] ? sizeAndLength(lists[card.d]!) : "Loading…",
          here: !own && card.here,
          hasSongs: !own && Boolean(lists[card.d]?.some((song) => !song.id.startsWith("demo-"))),
          own,
          picture: card.picture,
        };
      });
  const exportFacts = (): (readonly [string, string] | null)[] => [
    ["Name", nameOf(slot)],
    ["Saved in", "This browser, on this computer"],
    ["Color space", "Rec. 709 SDR"],
    ["Imported media", "Copied into the browser"],
    ["Songs", `${songs.length} · ${sizeAndLength(songs)}`],
    ["Layers you added", `${elementsOf(look).filter((e) => e.layout === layout).length}`],
    null,
    ["Aspect ratio", portrait ? "9:16 (TikTok)" : "16:9 (YouTube)"],
    ["Preview resolution", portrait ? "1080 × 1920" : "1920 × 1080"],
    ["Export resolution", "Up to 4K, chosen in Export"],
    ["Frame rate", `${FPS}.00 fps, up to 60 in Export`],
    ["Duration", clock(total / FPS)],
  ];

  /** Groups of only elements are locked when all of theirs are; template layers by the look. */
  const groupsLocked = (nodes: LayerNode[]): string[] =>
    nodes.flatMap((n) => {
      const kids = n.children ?? [];
      const mine = kids.length && n.kind !== "frame" && kids.every((c) => lockedElements.includes(c.id)) ? [n.id] : [];
      return [...mine, ...groupsLocked(kids)];
    });
  const lockedKeys = [
    ...lockedElements,
    ...(vlook.locked ?? []),
    ...groupsLocked(
      layered
        ? layerNodes
        : focusWide
          ? focusNodes
          : glassWide
            ? glassNodes
            : phonk
              ? phonkNodes
              : beast
                ? beastNodes
                : hustle
                  ? hustleNodes
                  : [],
    ),
  ];
  /** A template layer locked by itself or with a group it is in. */
  const isLocked = (id: string) => {
    const list = vlook.locked ?? [];
    const walk = (nodes: LayerNode[], up: boolean): boolean | null => {
      for (const n of nodes) {
        const shut = up || list.includes(n.id);
        if (n.id === id) return shut;
        const deeper = walk(n.children ?? [], shut);
        if (deeper !== null) return deeper;
      }
      return null;
    };
    return (
      walk(
        layered
          ? layerNodes
          : focusWide
            ? focusNodes
            : glassWide
              ? glassNodes
              : phonk
                ? phonkNodes
                : beast
                  ? beastNodes
                  : hustle
                    ? hustleNodes
                    : [],
        false,
      ) ?? false
    );
  };
  /** When the picked track's layer is on screen and how it comes and goes, under its settings. */
  const animationGroup = activeTrack && (
    <Group title="Animation">
      <div className="anim">
        <p className="hint small">
          When {trackName(activeTrack).toLowerCase()} is on screen, and how it comes and goes. Drag its clip on the
          timeline below, too.
        </p>
        <div className="pair">
          <label className="field" htmlFor="anim-in">
            <span>Comes in</span>
            <select
              id="anim-in"
              value={layerClip(activeTrack)?.in ?? "none"}
              onChange={(event) => editClip(activeTrack, { in: event.target.value as ClipMotion })}
            >
              {CLIP_MOTIONS.map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label className="field" htmlFor="anim-out">
            <span>Goes out</span>
            <select
              id="anim-out"
              value={layerClip(activeTrack)?.out ?? "none"}
              onChange={(event) => editClip(activeTrack, { out: event.target.value as ClipMotion })}
            >
              {CLIP_MOTIONS.map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="pair three">
          <NumberField
            id="anim-start"
            label="Starts at"
            unit="s"
            min={0}
            max={Math.max(0, Math.floor(seconds - 0.5))}
            step={0.1}
            value={tracks.find((t) => t.id === activeTrack)?.start ?? 0}
            onChange={(start) => {
              const end = tracks.find((t) => t.id === activeTrack)?.end ?? seconds;
              editClip(activeTrack, { start: Math.min(start, end - 0.5) });
            }}
          />
          <NumberField
            id="anim-end"
            label="Ends at"
            unit="s"
            min={0.5}
            max={Math.ceil(seconds * 10) / 10}
            step={0.1}
            value={Math.round((tracks.find((t) => t.id === activeTrack)?.end ?? seconds) * 10) / 10}
            onChange={(end) => {
              const start = tracks.find((t) => t.id === activeTrack)?.start ?? 0;
              editClip(activeTrack, { end: Math.max(end, start + 0.5) });
            }}
          />
          <NumberField
            id="anim-dur"
            label="Animation"
            unit="s"
            min={0.1}
            max={5}
            step={0.1}
            value={layerClip(activeTrack)?.dur ?? NEW_CLIP.dur}
            onChange={(dur) => editClip(activeTrack, { dur })}
          />
        </div>
        <div className="anim-actions">
          {!layered && !selElement && (
            <button type="button" onClick={() => setPickedTrack(null)}>
              Done
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              player.seek(Math.round((tracks.find((t) => t.id === activeTrack)?.start ?? 0) * FPS));
              if (!playing) player.toggle();
            }}
          >
            Play from its start
          </button>
          {layerClip(activeTrack) && (
            <button type="button" onClick={() => clearClip(activeTrack)}>
              Always on
            </button>
          )}
        </div>
      </div>
    </Group>
  );

  /** Whether a drag is over Hustle's settings, where videos become overlays and not songs. */
  const overSettings = (event: React.DragEvent) =>
    hustle && !home && Boolean((event.target as Element).closest?.("aside.right"));

  return (
    <div
      className="app"
      onDragOver={(event) => {
        event.preventDefault();
        // Only files from the computer, not a text or a picture of the page itself.
        if (!event.dataTransfer.types.includes("Files")) return;
        setDropping(overSettings(event) ? "overlays" : "files");
        // This comes again and again while files are held over the page; when it stops, they are gone.
        clearTimeout(dropTimer.current);
        dropTimer.current = window.setTimeout(() => setDropping(null), 1200);
      }}
      onDragLeave={(event) => {
        // Out of the window, or stopped with Esc; not from one part of the page to another.
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropping(null);
      }}
      onDrop={(event) => {
        event.preventDefault();
        clearTimeout(dropTimer.current);
        setDropping(null);
        const files = [...event.dataTransfer.files];
        const videos = overSettings(event) ? files.filter((f) => isVideo(f) || f.type.startsWith("video/")) : [];
        if (videos.length) void addOverlays(videos);
        else if (files.length) void addFiles(files);
      }}
    >
      <header>
        <h1 className="brand">
          <img className="brand-mark" src="./logo-mark.png" alt="" width="26" height="26" />
          <span>
            S-Thea <b>Group</b>
          </span>
        </h1>
        <button
          type="button"
          onClick={() => {
            player.pause();
            setHome(true);
          }}
        >
          Home
        </button>
        <button type="button" onClick={() => setDetails(true)}>
          Details
        </button>
        <button
          type="button"
          className="foldall"
          aria-pressed={allFolded}
          title="Hide or show the side panels and the timeline (Ctrl+\)"
          onClick={foldAll}
        >
          {allFolded ? "Show panels" : "Big preview"}
        </button>
        <button
          type="button"
          className="main"
          disabled={!(exporting && exportBack) && (!songs.length || !scene || Boolean(adding))}
          onClick={() => {
            player.pause();
            // One export at a time: the one in the background is shown, unless it is made and saved.
            if (exporting && (exportPhase === "done" || exportPhase === "choose")) setExportTurn((n) => n + 1);
            setExportBack(false);
            setExporting(true);
          }}
        >
          {exporting && exportBack && exportPhase === "working" ? exportFar : "Export"}
        </button>
      </header>

      <main
        className={(["left", "right", "bottom"] as const)
          .filter((side) => folded[side])
          .map((side) => `no-${side}`)
          .join(" ")}
        style={
          {
            "--left": widths.left ? `${widths.left}px` : undefined,
            "--right": widths.right ? `${widths.right}px` : undefined,
          } as React.CSSProperties
        }
      >
        <aside className="left" aria-label="Songs and templates">
          <Resizer side="left" width={widths.left} onChange={(left) => setWidths((w) => ({ ...w, left }))} />
          <div className="tabs" role="tablist">
            {LEFT_TABS.map((name) => (
              <button
                key={name}
                type="button"
                role="tab"
                id={`tab-${name}`}
                aria-selected={leftTab === name}
                aria-controls="left-panel"
                onClick={() => setLeftTab(name)}
              >
                {name}
                {name === "Songs" && songs.length > 0 && <small>{songs.length}</small>}
              </button>
            ))}
          </div>
          <div className="panel" id="left-panel" role="tabpanel" aria-labelledby={`tab-${leftTab}`}>
            {leftTab === "Templates" && (
              <>
                <section className="shelf" aria-labelledby="built-in">
                  <h2 id="built-in">
                    Templates <small>{TEMPLATES.length + copyTemplates.length}</small>
                  </h2>
                  <ul className="templates">{[...TEMPLATES, ...copyTemplates].map((t) => templateCard(t, false))}</ul>
                  <p className="hint small">
                    Each template keeps its own photo, words, songs and changes; changing one never changes another.
                    Point at one to duplicate or rename it.{" "}
                    <button
                      type="button"
                      className="link"
                      onClick={() => {
                        const base = TEMPLATES.find((t) => designOf(t.look) === design);
                        if (base) setSettings((s) => ({ ...s, look: { ...base.look, slot: s.look.slot } }));
                      }}
                    >
                      Reset {nameOf(slot)} to its first design
                    </button>
                  </p>
                </section>
                <section className="shelf" aria-labelledby="my-templates">
                  <h2 id="my-templates">
                    My templates <small>{mine.length}</small>
                  </h2>
                  {mine.length > 0 ? (
                    <ul className="templates">{mine.map((t) => templateCard(t, true))}</ul>
                  ) : (
                    <p className="empty">
                      Save the style you made, with its colour, text and effects, to use it again.
                    </p>
                  )}
                  <form
                    className="fillrow saverow"
                    onSubmit={(event) => {
                      event.preventDefault();
                      saveTemplate();
                    }}
                  >
                    <span className="chip plus" aria-hidden="true">
                      <Icon name="add" />
                    </span>
                    <input
                      id="template-name"
                      type="text"
                      aria-label="Name of the new template"
                      placeholder={`My template ${mine.length + 1}`}
                      value={templateName}
                      onChange={(event) => setTemplateName(event.target.value)}
                    />
                    <button type="submit" className="main">
                      Save
                    </button>
                  </form>
                </section>
              </>
            )}

            {leftTab === "Layers" &&
              (layered ? (
                <LayerTree
                  nodes={layerNodes}
                  active={selEl ? `el:${selEl}` : activeNode}
                  hidden={[...(vlook.hidden ?? []), ...hiddenElements]}
                  onSelect={selectNode}
                  onToggle={toggleNode}
                  locked={lockedKeys}
                  onLock={lockNode}
                  onRename={renameNode}
                  onDuplicate={duplicateNode}
                  {...moving}
                  onHover={(node) => setHoverLayer(node ? (node.id === "credit" ? "credit" : selOf(node.id)) : null)}
                />
              ) : focusWide ? (
                <LayerTree
                  nodes={focusNodes}
                  active={selEl ? `el:${selEl}` : activeNode}
                  hidden={[...(vlook.hidden ?? []), ...hiddenElements]}
                  onSelect={(node) => {
                    selectNode(node);
                    // Words and song names are changed in the Text tab.
                    if (["eyebrow", "title", "accent", "credit"].includes(node.id) || node.id.startsWith("song-"))
                      setTab("Text");
                    else if (!node.id.startsWith("el:")) setTab("Design");
                  }}
                  onToggle={toggleNode}
                  locked={lockedKeys}
                  onLock={lockNode}
                  onRename={renameNode}
                  onDuplicate={duplicateNode}
                  {...moving}
                  onHover={(node) => setHoverEl(node?.id.startsWith("el:") ? node.id.slice(3) : null)}
                />
              ) : glassWide ? (
                <LayerTree
                  nodes={glassNodes}
                  active={selEl ? `el:${selEl}` : activeNode}
                  hidden={[...(vlook.hidden ?? []), ...hiddenElements]}
                  onSelect={(node) => {
                    selectNode(node);
                    if (["title", "credit"].includes(node.id) || node.id.startsWith("song-")) setTab("Text");
                    else if (!node.id.startsWith("el:")) setTab("Design");
                  }}
                  onToggle={toggleNode}
                  locked={lockedKeys}
                  onLock={lockNode}
                  onRename={renameNode}
                  onDuplicate={duplicateNode}
                  {...moving}
                  onHover={(node) => setHoverEl(node?.id.startsWith("el:") ? node.id.slice(3) : null)}
                />
              ) : solo ? (
                <LayerTree
                  nodes={phonk ? phonkNodes : beast ? beastNodes : hustleNodes}
                  active={selEl ? `el:${selEl}` : activeNode}
                  hidden={[...(vlook.hidden ?? []), ...hiddenElements]}
                  onSelect={(node) => {
                    selectNode(node);
                    if (["title", "credit"].includes(node.id) || node.id.startsWith("song-")) setTab("Text");
                    else if (!node.id.startsWith("el:")) {
                      setTab("Design");
                      // The settings of the layer come into view.
                      if (hustle) {
                        const part = (
                          {
                            panel: "hustle-cutout",
                            photo: "add-photo",
                            spectrum: "hustle-wave",
                            cta: "hustle-cta",
                            overlay: "hustle-overlays",
                            vhs: "hustle-vhs",
                            ghosts: "hustle-ghosts",
                            lightning: "hustle-lightning",
                            mood: "hustle-mood",
                          } as Record<string, string>
                        )[node.id];
                        if (part) setTimeout(() => showPart(part), 60);
                        return;
                      }
                      const group = beast
                        ? node.id === "panel"
                          ? "add-photo"
                          : "beast-moves"
                        : node.id === "photo"
                          ? "phonk-back"
                          : node.id === "eyebrow"
                            ? "phonk-lights"
                            : "phonk-cover";
                      if (["photo", "eyebrow", "panel", "cover"].includes(node.id))
                        setTimeout(() => showPart(group), 60);
                    }
                  }}
                  onToggle={toggleNode}
                  locked={lockedKeys}
                  onLock={lockNode}
                  onRename={renameNode}
                  onDuplicate={duplicateNode}
                  {...moving}
                  onHover={(node) => setHoverEl(node?.id.startsWith("el:") ? node.id.slice(3) : null)}
                />
              ) : shownElements.length ? (
                <LayerTree
                  nodes={[{ id: "page", name: "Your elements", kind: "frame", children: elementNodes }]}
                  active={selEl ? `el:${selEl}` : ""}
                  hidden={hiddenElements}
                  onSelect={selectNode}
                  onToggle={toggleNode}
                  locked={lockedKeys}
                  onLock={lockNode}
                  onRename={renameNode}
                  onDuplicate={duplicateNode}
                  {...moving}
                  onHover={(node) => setHoverEl(node?.id.startsWith("el:") ? node.id.slice(3) : null)}
                />
              ) : (
                <p className="empty">
                  Layers are for Play Card, Focus List and Glass List in YouTube 16:9, and for Phonk, Beast and Hustle.
                  Choose one in Templates to edit it layer by layer, as in Figma.
                </p>
              ))}

            {leftTab === "Songs" && (
              <section className="shelf" aria-labelledby="song-list">
                <h2 id="song-list">
                  Playlist <small>{songs.length}</small>
                  <span className="total">{clock(total / FPS)}</span>
                </h2>
                <button
                  type="button"
                  className={`fillrow addrow${adding ? " busy" : ""}`}
                  disabled={Boolean(adding)}
                  onClick={() => setUploading(true)}
                >
                  <span className="chip plus" aria-hidden="true">
                    <Icon name="add" />
                  </span>
                  <span className="stack">
                    <strong>{adding || "Upload songs"}</strong>
                    <small>
                      {adding
                        ? "Long songs take a few seconds"
                        : demo
                          ? "MP3, M4A, MP4 · replaces the demo music"
                          : "MP3, M4A, MP4 files"}
                    </small>
                  </span>
                </button>
                {copyFrom.length > 0 && (
                  <label className="field copyfrom" htmlFor="copy-songs">
                    <span>Copy songs from another template</span>
                    <select
                      id="copy-songs"
                      value=""
                      onChange={(event) => {
                        if (event.target.value) copySongs(event.target.value);
                      }}
                    >
                      <option value="">Choose a template…</option>
                      {copyFrom.map((d) => (
                        <option key={d} value={d}>
                          {nameOf(d)} · {(lists[d] ?? []).length} songs
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {songs.length === 0 && <p className="empty">No songs yet. Add a few to start your playlist video.</p>}
                {songs.length > 0 &&
                  (ticked ? (
                    <div className="songpick" role="toolbar" aria-label="Selected songs">
                      <label className="pickall">
                        <input
                          type="checkbox"
                          aria-label="Select all songs"
                          checked={ticked.size === songs.length}
                          ref={(box) => {
                            if (box) box.indeterminate = ticked.size > 0 && ticked.size < songs.length;
                          }}
                          onChange={() =>
                            setTicked(ticked.size === songs.length ? new Set() : new Set(songs.map((s) => s.id)))
                          }
                        />
                        <span>{ticked.size ? `${ticked.size} selected` : "Select all"}</span>
                      </label>
                      <button type="button" className="danger" disabled={!ticked.size} onClick={removeTicked}>
                        Delete{ticked.size ? ` ${ticked.size}` : ""}
                      </button>
                      <button type="button" onClick={() => setTicked(null)}>
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <div className="songpick">
                      <button
                        type="button"
                        className="link"
                        title="Tick songs to delete several at once. Shift-click ticks every song between."
                        onClick={() => {
                          lastTick.current = null;
                          setTicked(new Set());
                        }}
                      >
                        Select songs
                      </button>
                    </div>
                  ))}
                <ol className={`songs${songDrag?.moved ? " sorting" : ""}${ticked ? " picking" : ""}`} ref={songList}>
                  {songs.map((song, i) => (
                    <li
                      key={song.id}
                      className={`${i === current ? "on" : ""}${songDrag?.moved && songDrag.from === i ? " dragging" : ""}${ticked?.has(song.id) ? " ticked" : ""}`}
                      onClick={(event) => {
                        // In select mode a click on the row ticks it; its name and buttons work as usual.
                        if (!ticked || (event.target as Element).closest("input, button, label")) return;
                        tick(i, event.shiftKey);
                      }}
                      style={shiftOf(i) ? { transform: `translateY(${shiftOf(i)}px)` } : undefined}
                      onPointerDown={(event) => startSongDrag(event, i)}
                      onPointerMove={dragSong}
                      onPointerUp={endSongDrag}
                      onPointerCancel={() => setSongDrag(null)}
                    >
                      {ticked && (
                        <input
                          type="checkbox"
                          className="pick"
                          aria-label={`Select ${song.title}`}
                          checked={ticked.has(song.id)}
                          onChange={() => undefined}
                          onClick={(event) => {
                            event.stopPropagation();
                            tick(i, event.shiftKey);
                          }}
                        />
                      )}
                      <span className="grip" title="Drag up or down to move this song" aria-hidden="true">
                        <svg viewBox="0 0 10 16">
                          <circle cx="3" cy="3" r="1.3" />
                          <circle cx="7" cy="3" r="1.3" />
                          <circle cx="3" cy="8" r="1.3" />
                          <circle cx="7" cy="8" r="1.3" />
                          <circle cx="3" cy="13" r="1.3" />
                          <circle cx="7" cy="13" r="1.3" />
                        </svg>
                      </span>
                      <button
                        type="button"
                        className="cover"
                        title="Go to this song"
                        aria-label={`Go to ${song.title}`}
                        onClick={() => player.seek(songs.slice(0, i).reduce((sum, s) => sum + s.frames, 0))}
                      >
                        <PhotoChip photo={photos[song.id] || photo} />
                        <span className="num">
                          {i === current ? (
                            <i className="eq" aria-hidden="true">
                              <b />
                              <b />
                              <b />
                            </i>
                          ) : (
                            i + 1
                          )}
                        </span>
                      </button>
                      <span className="stack">
                        <input
                          id={`song-${song.id}`}
                          type="text"
                          value={song.title}
                          aria-label={`Title of song ${i + 1}`}
                          onChange={(event) =>
                            setSongs((list) =>
                              list.map((s) => (s.id === song.id ? { ...s, title: event.target.value } : s)),
                            )
                          }
                        />
                        <small>
                          <time>{clock(song.frames / FPS)}</time>
                          {photos[song.id] && <span className="own"> · own photo</span>}
                        </small>
                      </span>
                      <span className="act">
                        <label
                          className={`songphoto${photos[song.id] ? " has" : ""}`}
                          title={photos[song.id] ? "Change this song's background" : "Own background for this song"}
                        >
                          <input
                            type="file"
                            accept="image/*"
                            aria-label={`Background photo for ${song.title}`}
                            onChange={(event) => {
                              const file = event.target.files?.[0];
                              if (file) void setSongPhoto(song, file);
                              event.target.value = "";
                            }}
                          />
                          <Icon name="image" />
                        </label>
                        {photos[song.id] && (
                          <button
                            type="button"
                            className="icon"
                            aria-label={`Use the main photo for ${song.title}`}
                            title="Use the main photo"
                            onClick={() => void setSongPhoto(song, null)}
                          >
                            <Icon name="remove" />
                          </button>
                        )}
                        <button
                          type="button"
                          className="icon"
                          aria-label={`Move ${song.title} up`}
                          disabled={i === 0}
                          onClick={() => move(i, -1)}
                        >
                          <Icon name="up" />
                        </button>
                        <button
                          type="button"
                          className="icon"
                          aria-label={`Move ${song.title} down`}
                          disabled={i === songs.length - 1}
                          onClick={() => move(i, 1)}
                        >
                          <Icon name="down" />
                        </button>
                        <button
                          type="button"
                          className="icon"
                          aria-label={`Remove ${song.title}`}
                          onClick={() => remove(song, i)}
                        >
                          <Icon name="remove" />
                        </button>
                      </span>
                    </li>
                  ))}
                </ol>
              </section>
            )}
          </div>
          <footer>
            Your songs and photos stay in this browser. Nothing is uploaded.
            {demo && " The demo picture, titles and music are samples."}
          </footer>
        </aside>

        <section
          className={`stage ${layout}`}
          aria-label="Preview"
          onPointerDown={(event) => {
            // As in Figma: a click on the empty space round the video lets go of the selected layer.
            const target = event.target as HTMLElement;
            if (target.closest(".sheet, button, input, select, label, .toolbar, .el-overlay")) return;
            if (!selEl && activeNode === "page") return;
            setSelEl(null);
            pick("page");
          }}
        >
          <div className="screen" ref={screen}>
            <div className="frame">
              <div className="framename">
                <span className="playerbar">
                  <select
                    aria-label="Ratio"
                    title="Ratio of the video"
                    value={layout}
                    onChange={(event) =>
                      setSettings((s) => ({ ...s, layout: event.target.value as Settings["layout"] }))
                    }
                  >
                    <option value="landscape">YouTube 16:9</option>
                    <option value="portrait">TikTok 9:16</option>
                  </select>
                  <button type="button" disabled={!songs.length} onClick={player.toggle}>
                    {playing ? "Pause" : "Play"}
                  </button>
                  <button
                    type="button"
                    title="Watch on the whole screen; Esc comes back"
                    onClick={() =>
                      void (document.fullscreenElement
                        ? document.exitFullscreen()
                        : screen.current?.requestFullscreen())
                    }
                  >
                    ⛶ Full screen
                  </button>
                </span>
                {!portrait && (
                  <button
                    type="button"
                    aria-pressed={guide}
                    title="22 columns × 13 rows, 60 px margin, 18 px gutter. Not part of the video."
                    onClick={() => setGuide((on) => !on)}
                  >
                    Layout guide
                  </button>
                )}
                <span>{portrait ? "1080 × 1920" : "1920 × 1080"}</span>
              </div>
              <div className="sheet">
                <canvas
                  ref={canvas}
                  width={1920}
                  height={1080}
                  role="img"
                  aria-label="Preview of the video. Drag to move the photo."
                  style={{
                    cursor:
                      tool !== "move"
                        ? "crosshair"
                        : hoverEl
                          ? "move"
                          : (!layered && !(boxed && hoverLayer)) || hoverLayer === "photo"
                            ? "grab"
                            : hoverLayer === "credit" || hoverLayer === "title" || hoverLayer === "list"
                              ? "move"
                              : hoverLayer
                                ? "pointer"
                                : "default",
                    touchAction: "none",
                  }}
                  onPointerDown={(event) => {
                    // Drawing tools: a drag draws a new element there; a click puts one of the usual size.
                    const p = designPoint(event.clientX, event.clientY);
                    if (tool !== "move") {
                      capture(event);
                      const el =
                        tool === "text"
                          ? (() => {
                              const box = textBox({ text: "Text", size: 48 }, elFont);
                              return { ...newElement("text", p.x, p.y - box.h / 2, box.w, box.h) };
                            })()
                          : newElement(tool, p.x, p.y, 0, 0);
                      upsert(el);
                      setSelEl(el.id);
                      setTab("Design");
                      elDrag.current = { mode: "create", id: el.id, x: p.x, y: p.y, orig: el, moved: false };
                      return;
                    }
                    // Your elements on top of everything are picked first; those behind the words
                    // only where no layer of the template is.
                    const hitEl =
                      elementAt(
                        shownElements.filter((e) => !e.behind && !e.locked),
                        p.x,
                        p.y,
                        4 * p.per,
                      ) ??
                      ((layered && layerAt(event.currentTarget, event.clientX, event.clientY)) ||
                      (boxed && glassAt(p.x, p.y))
                        ? null
                        : elementAt(
                            shownElements.filter((e) => e.behind && !e.locked),
                            p.x,
                            p.y,
                            4 * p.per,
                          ));
                    if (hitEl) {
                      capture(event);
                      setSelEl(hitEl.id);
                      setTab("Design");
                      elDrag.current = {
                        mode: "move",
                        id: hitEl.id,
                        x: p.x,
                        y: p.y,
                        orig: hitEl,
                        moved: false,
                        copy: event.altKey,
                      };
                      return;
                    }
                    setSelEl(null);
                    // Glass List and Phonk: the title, the line and the song list (or name) are picked and dragged.
                    if (boxed) {
                      const hit = glassAt(p.x, p.y);
                      pick(hit ? partNode(hit) : "page");
                      if (hit) {
                        capture(event);
                        const [cx, cy] = glassXY(hit);
                        textDrag.current = { which: hit, x: event.clientX, y: event.clientY, cx, cy };
                        return;
                      }
                    }
                    // Play Card 16:9: a click selects the layer; only the photo card drags its photo.
                    if (layered) {
                      const at = layerAt(event.currentTarget, event.clientX, event.clientY);
                      // A locked layer is not picked in the preview.
                      const hit = at && isLocked(at) ? null : at;
                      pick(hit ?? "page");
                      // The title and the line below the name are dragged to where you want them.
                      if (hit === "credit" || hit === "title" || hit === "list") {
                        capture(event);
                        const [cx, cy] =
                          hit === "title"
                            ? [vtype.titleX ?? 0, vtype.titleY ?? 0]
                            : hit === "list"
                              ? [vtype.listX ?? 0, vtype.listY ?? 0]
                              : [vtype.creditX, vtype.creditY];
                        textDrag.current = { which: hit, x: event.clientX, y: event.clientY, cx, cy };
                        return;
                      }
                      if (hit !== "photo") return;
                    }
                    // A locked photo stays where it is.
                    // Hustle: the cut-out where it stands, and the background beside it.
                    const at = hustle && cutout ? cutoutRect(cutout, vlook, portrait) : null;
                    const onCutout =
                      at !== null &&
                      !vlook.hidden?.includes("panel") &&
                      p.x * 1.5 >= at.x &&
                      p.x * 1.5 <= at.x + at.w &&
                      p.y * 1.5 >= at.y;
                    if (isLocked(hustle ? (onCutout ? "panel" : "photo") : solo ? "panel" : "photo")) return;
                    cutoutDrag.current = onCutout;
                    if (hustle) pick(onCutout ? "panel" : "photo");
                    capture(event);
                    drag.current = { x: event.clientX, y: event.clientY };
                  }}
                  onPointerLeave={() => {
                    // Leaving the video lets go of the outline of what was under the mouse.
                    if (!elDrag.current) setHoverEl(null);
                    if (!drag.current) setHoverLayer(null);
                  }}
                  onPointerMove={(event) => {
                    if (elDrag.current) {
                      dragElement(event.clientX, event.clientY, event.shiftKey);
                      return;
                    }
                    if (tool === "move" && shownElements.length) {
                      const p = designPoint(event.clientX, event.clientY);
                      // The same layers a click would pick: locked ones never.
                      const over =
                        elementAt(
                          shownElements.filter((e) => !e.locked && !e.behind),
                          p.x,
                          p.y,
                          4 * p.per,
                        )?.id ??
                        ((layered && layerAt(event.currentTarget, event.clientX, event.clientY)) ||
                        (boxed && glassAt(p.x, p.y))
                          ? null
                          : elementAt(
                              shownElements.filter((e) => !e.locked && e.behind),
                              p.x,
                              p.y,
                              4 * p.per,
                            )?.id) ??
                        null;
                      if (over !== hoverEl) setHoverEl(over);
                      if (over) return;
                    }
                    const moving = textDrag.current;
                    if (moving) {
                      // Preview pixels to the design pixels the X and Y boxes use.
                      const per = DW / event.currentTarget.getBoundingClientRect().width;
                      const nx = Math.round(moving.cx + (event.clientX - moving.x) * per);
                      const ny = Math.round(moving.cy + (event.clientY - moving.y) * per);
                      moveText(moving.which, nx, ny);
                      return;
                    }
                    if (layered && !drag.current)
                      setHoverLayer(layerAt(event.currentTarget, event.clientX, event.clientY));
                    if (boxed && !drag.current) {
                      const p = designPoint(event.clientX, event.clientY);
                      setHoverLayer(glassAt(p.x, p.y));
                    }
                    const last = drag.current;
                    if (!last || !shownPhoto) return;
                    const rect = event.currentTarget.getBoundingClientRect();
                    // Phonk's photo is on its square card, not over the whole video.
                    const card = phonk ? phonkCard(layout === "portrait") : null;
                    const dx = (event.clientX - last.x) / rect.width / (card?.w ?? 1);
                    const dy = (event.clientY - last.y) / rect.height / (card?.h ?? 1);
                    drag.current = { x: event.clientX, y: event.clientY };
                    if (hustle && cutoutDrag.current) {
                      const at = cutoutOf(vlook, portrait);
                      const to = { ...at, x: clamp(at.x + dx), y: clamp(at.y + dy) };
                      editHustle(portrait ? { cutTall: to } : { cut: to });
                      return;
                    }
                    const aspect = card ? 1 : layout === "portrait" ? 9 / 16 : 16 / 9;
                    const own = songs[current];
                    const shown = (own && photos[own.id]) || shownPhoto;
                    const ratio = shown.width / shown.height;
                    const move = (frame: PhotoFrame): PhotoFrame => {
                      // Beast's figure stands on the bottom edge: it goes aside and down as far as the mouse, never up off it.
                      if (beast) return { ...frame, x: clamp(frame.x - dx), y: clamp(frame.y - dy, 0, 0.5) };
                      const wide = Math.max(1, ratio / aspect) * frame.zoom - 1;
                      const tall = Math.max(1, aspect / ratio) * frame.zoom - 1;
                      const step = (value: number, delta: number, room: number) =>
                        room > 0.001 ? Math.min(1, Math.max(0, value - delta / room)) : value;
                      return { ...frame, x: step(frame.x, dx, wide), y: step(frame.y, dy, tall) };
                    };
                    // A song with its own settings is moved alone; otherwise all songs move together.
                    if (own && (own.frame || scope === "song"))
                      patchSong(own.id, { frame: move(own.frame ?? settings.photo) });
                    else editFrame(move(vframe));
                  }}
                  onPointerUp={() => {
                    endElementDrag();
                    drag.current = null;
                    textDrag.current = null;
                  }}
                  onPointerCancel={() => {
                    endElementDrag();
                    drag.current = null;
                    textDrag.current = null;
                  }}
                />
                {(selElement || hoverEl) && (
                  <div className="el-overlay" aria-hidden="true">
                    {hoverEl &&
                      hoverEl !== selEl &&
                      shownElements
                        .filter((e) => e.id === hoverEl)
                        .map((e) => <i key={e.id} className="el-hover" style={elStyle(e)} />)}
                    {selElement && (
                      <div className={`el-box${selElement.kind === "line" ? " line" : ""}`} style={elStyle(selElement)}>
                        {(selElement.locked ? [] : handlesOf(selElement)).map((h) => {
                          // Just outside a corner, or an end of a line, a drag turns it.
                          const bend = (selElement.kind === "line" ? TURN_ENDS : TURN_CORNERS)[h];
                          return bend === undefined ? null : (
                            <span
                              key={`turn-${h}`}
                              className={`el-turn ${h}`}
                              style={{ cursor: turnCursor(bend + selElement.rotation) }}
                              onPointerDown={(event) => {
                                event.stopPropagation();
                                capture(event);
                                const p = designPoint(event.clientX, event.clientY);
                                elDrag.current = {
                                  mode: "turn",
                                  id: selElement.id,
                                  x: p.x,
                                  y: p.y,
                                  orig: selElement,
                                  moved: false,
                                };
                              }}
                              onPointerMove={(event) => dragElement(event.clientX, event.clientY, event.shiftKey)}
                              onPointerUp={endElementDrag}
                              onPointerCancel={endElementDrag}
                            />
                          );
                        })}
                        {(selElement.locked ? [] : handlesOf(selElement)).map((h) => (
                          <span
                            key={h}
                            className={`el-handle ${h}`}
                            onPointerDown={(event) => {
                              event.stopPropagation();
                              capture(event);
                              const p = designPoint(event.clientX, event.clientY);
                              elDrag.current = {
                                mode: "resize",
                                handle: h,
                                id: selElement.id,
                                x: p.x,
                                y: p.y,
                                orig: selElement,
                                moved: false,
                              };
                            }}
                            onPointerMove={(event) => dragElement(event.clientX, event.clientY, event.shiftKey)}
                            onPointerUp={endElementDrag}
                            onPointerCancel={endElementDrag}
                          />
                        ))}
                        <em className="el-size">
                          {turning
                            ? `${Math.round(selElement.rotation)}°`
                            : selElement.kind === "line"
                              ? `${Math.round(selElement.w)}`
                              : `${Math.round(selElement.w)} × ${Math.round(selElement.h)}`}
                        </em>
                      </div>
                    )}
                  </div>
                )}
                {layered && (
                  <div className="selection" aria-hidden="true">
                    {hoverLayer && hoverLayer !== (activeNode === "credit" ? "credit" : sel) && (
                      <i className="hover" style={percent(layerRects[hoverLayer])} />
                    )}
                    {activeNode === "credit" ? (
                      <i className="picked" style={percent(layerRects.credit)}>
                        <span>
                          Line below the name · X {vtype.creditX} Y {vtype.creditY}
                        </span>
                      </i>
                    ) : (
                      sel && (
                        <i className="picked" style={percent(layerRects[sel])}>
                          <span>
                            {LAYER_LIST.find(([id]) => id === sel)?.[1]}
                            {sel === "title" && ` · X ${vtype.titleX ?? 0} Y ${vtype.titleY ?? 0}`}
                            {sel === "list" && ` · X ${vtype.listX ?? 0} Y ${vtype.listY ?? 0}`}
                          </span>
                        </i>
                      )
                    )}
                  </div>
                )}
                {glassBoxes && (
                  <div className="selection" aria-hidden="true">
                    {(hoverLayer === "title" || hoverLayer === "credit" || hoverLayer === "list") &&
                      hoverLayer !== glassPicked &&
                      glassBoxes[hoverLayer] && (
                        <i className="hover" style={designPercent(glassBoxes[hoverLayer]!, DW, DH)} />
                      )}
                    {glassPicked && glassBoxes[glassPicked] && (
                      <i className="picked" style={designPercent(glassBoxes[glassPicked]!, DW, DH)}>
                        <span>
                          {GLASS_NAMES[glassPicked]} · X {glassXY(glassPicked)[0]} Y {glassXY(glassPicked)[1]}
                        </span>
                      </i>
                    )}
                  </div>
                )}
                {guide && !portrait && (
                  <div className="guide" aria-hidden="true">
                    {GUIDE.columns.map((r, i) => (
                      <i key={`c${i}`} className="column" style={percent(r)} />
                    ))}
                    {GUIDE.rows.map((r, i) => (
                      <i key={`r${i}`} className="row" style={percent(r)} />
                    ))}
                  </div>
                )}
              </div>
            </div>
            <Toolbar tool={tool} onTool={setTool} onImage={() => imageInput.current?.click()} />
            <input
              ref={imageInput}
              type="file"
              accept="image/*"
              hidden
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) void placeImage(file);
                else replaceFor.current = null;
              }}
            />
            {!ready && <p className="loading">Loading the demo…</p>}
            <Fold side="left" folded={folded.left} onToggle={() => fold("left")} />
            <Fold side="right" folded={folded.right} onToggle={() => fold("right")} />
            <Fold side="bottom" folded={folded.bottom} onToggle={() => fold("bottom")} />
          </div>
          <div className="transport" style={widths.bottom ? { height: widths.bottom } : undefined}>
            <div
              className="resizer bottom"
              role="separator"
              aria-orientation="horizontal"
              aria-label="Height of the timeline"
              aria-valuemin={TIMELINE_MIN}
              aria-valuemax={TIMELINE_MAX}
              aria-valuenow={widths.bottom ?? undefined}
              tabIndex={0}
              title="Drag up or down to resize. Double-click for the usual height."
              onPointerDown={(event) => {
                capture(event);
                const box = event.currentTarget.parentElement!.getBoundingClientRect();
                timelineDrag.current = { y: event.clientY, h: box.height };
                document.body.classList.add("resizing-rows");
              }}
              onPointerMove={(event) => {
                const d = timelineDrag.current;
                if (!d) return;
                const h = Math.round(Math.min(TIMELINE_MAX, Math.max(TIMELINE_MIN, d.h - (event.clientY - d.y))));
                setWidths((w) => ({ ...w, bottom: h }));
              }}
              onPointerUp={() => {
                timelineDrag.current = null;
                document.body.classList.remove("resizing-rows");
              }}
              onPointerCancel={() => {
                timelineDrag.current = null;
                document.body.classList.remove("resizing-rows");
              }}
              onDoubleClick={() => setWidths((w) => ({ ...w, bottom: null }))}
              onKeyDown={(event) => {
                if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
                event.preventDefault();
                const now = widths.bottom ?? event.currentTarget.parentElement!.getBoundingClientRect().height;
                const h = now + (event.key === "ArrowUp" ? 16 : -16);
                setWidths((w) => ({ ...w, bottom: Math.min(TIMELINE_MAX, Math.max(TIMELINE_MIN, h)) }));
              }}
            />
            <Timeline
              songs={songs}
              current={current}
              colour={theme.from}
              position={position}
              total={total}
              playing={playing}
              onSeek={(frame) => {
                shortEnd.current = null;
                player.seek(frame);
              }}
              lead={
                <>
                  <button
                    type="button"
                    className="play"
                    disabled={!songs.length}
                    aria-label={playing ? "Pause" : "Play"}
                    onClick={player.toggle}
                  >
                    <Icon name={playing ? "pause" : "play"} />
                  </button>
                  <TimeField
                    seconds={position / FPS}
                    total={total / FPS}
                    onSeek={(sec) => {
                      shortEnd.current = null;
                      player.seek(Math.round(sec * FPS));
                    }}
                  />
                </>
              }
              onCut={cutSong}
              onTrim={trimSong}
              selected={selSong}
              onSelect={(id) => {
                setSelSong(id);
                if (id) {
                  setSelEl(null);
                  setTab("Audio");
                }
              }}
              onDelete={deleteSelSong}
              canUndo={stepsOf(slot).undo.length > 0}
              canRedo={stepsOf(slot).redo.length > 0}
              onUndo={() => stepBack(false)}
              onRedo={() => stepBack(true)}
              onRename={renameSong}
              tracks={tracks}
              picked={activeTrack}
              onPick={(id) => {
                if (id.startsWith("el:")) {
                  setSelEl(id.slice(3));
                  setTab("Design");
                  setTimeout(() => showPart("anim-in", "center"), 60);
                } else if (layered) pick(id as TrackLayer);
                else {
                  setPickedTrack(id);
                  setTab("Design");
                  // Its animation settings are at the end of the Design tab.
                  setTimeout(() => showPart("anim-in", "center"), 60);
                }
              }}
              onClip={(id, start, end) => editClip(id, { start, end })}
              onToggle={toggleHidden}
            />
          </div>
        </section>

        <aside className="right" aria-label="Design settings">
          <Resizer side="right" width={widths.right} onChange={(right) => setWidths((w) => ({ ...w, right }))} />
          <div className="righthead">
            <div className="tabs" role="tablist">
              {TABS.filter((name) => name !== "Short" || clip).map((name) => (
                <button
                  key={name}
                  type="button"
                  role="tab"
                  id={`tab-${name}`}
                  aria-selected={tab === name}
                  aria-controls="tab-panel"
                  onClick={() => setTab(name)}
                >
                  {name}
                </button>
              ))}
            </div>
            <PanelNav panelId="tab-panel" />
          </div>
          <div className="panel" id="tab-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
            {tab === "Short" && clip && (
              <ShortPanel
                songs={songs}
                short={short}
                clip={clip}
                colour={theme.glow}
                position={position}
                onChange={setShort}
                onPlay={() => {
                  player.seek(clip.from);
                  shortEnd.current = clip.to - 1;
                  if (!player.playing) player.toggle();
                }}
              />
            )}

            {tab === "Text" && (
              <div className="texttab">
                {scopeBar}
                {/* Play Card shows only the texts it draws; other templates show all of them. */}
                <Group title="Headline">
                  <div className={play && !portrait ? "textxy" : "textone"}>
                    {focusWide ? (
                      <>
                        <TextRow
                          id="title"
                          icon="T"
                          label="Title, white part"
                          picks={FOCUS_PICKS.white}
                          value={focusTitle.white}
                          onChange={(title) => editWords({ title, accent: focusTitle.amber })}
                        />
                        <TextRow
                          id="title-accent"
                          icon="T"
                          color="#ffa51f"
                          label="Title, amber part"
                          picks={FOCUS_PICKS.amber}
                          value={focusTitle.amber}
                          onChange={(accent) => editWords({ title: focusTitle.white, accent })}
                        />
                      </>
                    ) : (
                      <TextRow
                        id="title"
                        icon="T"
                        label={phonk ? "Name on the card" : hustle ? "Title" : "Artist or playlist name"}
                        value={vwords.title}
                        onChange={(title) => editWords({ title })}
                      />
                    )}
                    {play && !portrait && (
                      <>
                        <NumberField
                          id="title-x"
                          icon="X"
                          label="Move the title right (+) or left (−)"
                          unit="px"
                          value={vtype.titleX ?? 0}
                          onChange={(titleX) => editType({ titleX })}
                        />
                        <NumberField
                          id="title-y"
                          icon="Y"
                          label="Move the title down (+) or up (−)"
                          unit="px"
                          value={vtype.titleY ?? 0}
                          onChange={(titleY) => editType({ titleY })}
                        />
                      </>
                    )}
                  </div>
                  {!(play && portrait) && !hustle && (
                    <div className={play && !portrait ? "textxy" : "textone"}>
                      <TextRow
                        id="subtitle"
                        icon="t"
                        label={
                          glassWide
                            ? "Line at the bottom"
                            : phonk
                              ? "Corner line"
                              : beast
                                ? "Small line above the title"
                                : "Line below the name"
                        }
                        picks={vlook.design === "focus" ? FOCUS_PICKS.subtitle : undefined}
                        value={vwords.subtitle}
                        onChange={(subtitle) => editWords({ subtitle })}
                      />
                      {play && !portrait && (
                        <>
                          <NumberField
                            id="credit-x"
                            icon="X"
                            label="Move the line below the name right (+) or left (−)"
                            unit="px"
                            value={vtype.creditX}
                            onChange={(creditX) => editType({ creditX })}
                          />
                          <NumberField
                            id="credit-y"
                            icon="Y"
                            label="Move the line below the name down (+) or up (−)"
                            unit="px"
                            value={vtype.creditY}
                            onChange={(creditY) => editType({ creditY })}
                          />
                        </>
                      )}
                    </div>
                  )}
                  {!play && !glassWide && !solo && (
                    <TextRow
                      id="eyebrow"
                      icon="t"
                      label="Small line above the name"
                      picks={vlook.design === "focus" ? FOCUS_PICKS.eyebrow : undefined}
                      value={vwords.eyebrow}
                      onChange={(eyebrow) => editWords({ eyebrow })}
                    />
                  )}
                </Group>
                {!(play && portrait) && !solo && (
                  <Group title="Song list">
                    <div className={play && !portrait ? "textxy" : "textone"}>
                      <TextRow
                        id="now"
                        icon="▶"
                        label={
                          glassWide ? "Label on the playing song (leave empty for none)" : "Label on the playing song"
                        }
                        value={vwords.nowPlaying}
                        onChange={(nowPlaying) => editWords({ nowPlaying })}
                      />
                      {play && !portrait && (
                        <>
                          <NumberField
                            id="list-x"
                            icon="X"
                            label="Move the song list right (+) or left (−)"
                            unit="px"
                            value={vtype.listX ?? 0}
                            onChange={(listX) => editType({ listX })}
                          />
                          <NumberField
                            id="list-y"
                            icon="Y"
                            label="Move the song list down (+) or up (−)"
                            unit="px"
                            value={vtype.listY ?? 0}
                            onChange={(listY) => editType({ listY })}
                          />
                        </>
                      )}
                    </div>
                    {!play && !glassWide && (
                      <TextRow
                        id="list"
                        icon="≡"
                        label="Heading of the song list"
                        value={vwords.listLabel}
                        onChange={(listLabel) => editWords({ listLabel })}
                      />
                    )}
                  </Group>
                )}
                {!play && !glassWide && !solo && (
                  <Group title="Above the bars">
                    <TextRow
                      id="left"
                      icon="◧"
                      label="Left text"
                      value={vwords.spectrumLabel}
                      onChange={(spectrumLabel) => editWords({ spectrumLabel })}
                    />
                    <TextRow
                      id="right"
                      icon="◨"
                      label="Right text"
                      value={vwords.qualityLabel}
                      onChange={(qualityLabel) => editWords({ qualityLabel })}
                    />
                  </Group>
                )}
                {(play || focusWide || boxed) && (
                  <Group title="Typography">
                    <Options
                      name="text-layer"
                      label="Text"
                      value={layer}
                      options={
                        solo
                          ? TEXT_LAYERS.filter(([id]) => !hustle || id !== "credit").map(
                              ([id]) => [id, GLASS_NAMES[id]] as const,
                            )
                          : focusWide || glassWide
                            ? TEXT_LAYERS.map(
                                ([id, name]) =>
                                  [
                                    id,
                                    id === "credit" ? (glassWide ? "Line at the bottom" : "Small line") : name,
                                  ] as const,
                              )
                            : TEXT_LAYERS
                      }
                      onChange={setLayer}
                    />
                    <FontRow
                      id="layer-font"
                      icon="Aa"
                      label="Font"
                      fonts={fontNames}
                      onOpen={() => void knownFonts()}
                      onMore={allFonts ? undefined : () => void listFonts()}
                      placeholder={
                        focusWide
                          ? layer === "credit"
                            ? "Vast Shadow"
                            : "Tilt Warp"
                          : beast || hustle
                            ? "Montserrat"
                            : phonk || (glassWide && layer === "credit")
                              ? "Inter"
                              : vlook.khmerFont === "noto"
                                ? "Noto Sans Khmer"
                                : "Kantumruy Pro"
                      }
                      value={vstyle.font}
                      onChange={(font) => editStyle({ font })}
                    />
                    <FontRow
                      id="layer-latin"
                      icon="Ab"
                      label="English letters and numbers"
                      fonts={fontNames}
                      onOpen={() => void knownFonts()}
                      onMore={allFonts ? undefined : () => void listFonts()}
                      placeholder="Same font as above"
                      value={vstyle.latinFont ?? ""}
                      onChange={(latinFont) => editStyle({ latinFont })}
                    />
                    <div className={`pair${layer === "list" && !solo ? " three" : ""}`}>
                      <NumberField
                        id="layer-size"
                        icon="T"
                        label={
                          solo
                            ? vstyle.fit === false
                              ? "Size"
                              : "Size (shrinks to fit; type a size to use it)"
                            : layer === "title" && !focusWide
                              ? glassWide
                                ? vstyle.fit === false
                                  ? "Size"
                                  : "Size (the title fits the glass width; type a size to use it)"
                                : "Size (largest; shrinks to fit)"
                              : "Size"
                        }
                        unit="px"
                        min={6}
                        max={200}
                        value={vstyle.size}
                        // Typing a size means the text uses it, not the width of the glass or the cover.
                        onChange={(size) =>
                          editStyle(solo || (glassWide && layer === "title") ? { size, fit: false } : { size })
                        }
                      />
                      <NumberField
                        id="layer-spacing"
                        icon="↔"
                        label="Letter spacing"
                        unit="%"
                        min={-10}
                        max={60}
                        value={vstyle.letterSpacing}
                        onChange={(letterSpacing) => editStyle({ letterSpacing })}
                      />
                      {layer === "list" && !solo && (
                        <NumberField
                          id="layer-line"
                          icon="↕"
                          label="Line height"
                          unit="%"
                          min={100}
                          max={300}
                          value={vstyle.lineHeight}
                          onChange={(lineHeight) => editStyle({ lineHeight })}
                        />
                      )}
                    </div>
                    {(solo || (glassWide && layer === "title")) && (
                      <Options
                        name="title-fit"
                        label={solo ? "Width" : "Title width"}
                        value={vstyle.fit === false ? "size" : "fit"}
                        options={[
                          [
                            "fit",
                            beast && layer === "title"
                              ? "Fill the width"
                              : solo
                                ? "Shrink to fit"
                                : "Fit the glass width",
                          ],
                          ["size", "Use the size"],
                        ]}
                        onChange={(value) => editStyle({ fit: value === "fit" })}
                      />
                    )}
                    {beast && layer === "title" && !portrait && (
                      <Slider
                        id="beast-gap"
                        label="Gap for the head"
                        max={400}
                        value={beastOf(vlook).gap}
                        text={`${Math.round(beastOf(vlook).gap)} px`}
                        onChange={(gap) => editBeast({ gap })}
                      />
                    )}
                    <fieldset className="options casebar">
                      <legend>Case</legend>
                      <div>
                        {CASES.map(([value, text, hint]) => (
                          <label key={value} title={hint}>
                            <input
                              type="radio"
                              name="text-case"
                              aria-label={hint}
                              checked={(vstyle.case ?? (play && layer === "credit" ? "upper" : "none")) === value}
                              onChange={() => editStyle({ case: value })}
                            />
                            <span>{text}</span>
                          </label>
                        ))}
                      </div>
                    </fieldset>
                    {boxed && (
                      <>
                        <div className="subhead">
                          <span>Colour</span>
                        </div>
                        <div className="fillrow strokerow">
                          <label
                            className="chip picker"
                            title="Pick the colour of the letters"
                            style={{
                              background: vstyle.color ?? "#ffffff",
                              opacity: 0.35 + (vstyle.opacity ?? 1) * 0.65,
                            }}
                          >
                            <input
                              type="color"
                              aria-label="Colour of the letters"
                              value={vstyle.color ?? "#ffffff"}
                              onChange={(event) => editStyle({ color: event.target.value })}
                            />
                          </label>
                          <HexInput
                            id="layer-colour"
                            label="Colour code of the letters"
                            value={vstyle.color ?? "#ffffff"}
                            onChange={(color) => editStyle({ color })}
                          />
                          <NumberField
                            id="layer-opacity"
                            label="Opacity of the letters"
                            icon="◐"
                            unit="%"
                            min={0}
                            max={100}
                            value={Math.round((vstyle.opacity ?? 1) * 100)}
                            onChange={(opacity) => editStyle({ opacity: Math.max(0, Math.min(100, opacity)) / 100 })}
                          />
                        </div>
                      </>
                    )}
                    <div className="subhead">
                      <span>Stroke</span>
                      <button
                        type="button"
                        className="icon"
                        aria-label={vstyle.stroke > 0 ? "Hide the stroke" : "Show the stroke"}
                        title={vstyle.stroke > 0 ? "Hide the stroke" : "Show the stroke"}
                        onClick={() => editStyle({ stroke: vstyle.stroke > 0 ? 0 : 0.5 })}
                      >
                        {vstyle.stroke > 0 ? "−" : "+"}
                      </button>
                    </div>
                    {vstyle.stroke > 0 && (
                      <>
                        <div className="fillrow strokerow">
                          <label
                            className="chip picker"
                            title="Pick the stroke colour"
                            style={{
                              background: vstyle.strokeColor ?? "#000000",
                              opacity: 0.35 + vstyle.stroke * 0.65,
                            }}
                          >
                            <input
                              type="color"
                              aria-label="Stroke colour"
                              value={vstyle.strokeColor ?? "#000000"}
                              onChange={(event) => editStyle({ strokeColor: event.target.value })}
                            />
                          </label>
                          <HexInput
                            id="layer-stroke-colour"
                            label="Stroke colour code"
                            value={vstyle.strokeColor ?? "#000000"}
                            onChange={(strokeColor) => editStyle({ strokeColor })}
                          />
                          <NumberField
                            id="layer-stroke"
                            label="Stroke opacity"
                            icon="◐"
                            unit="%"
                            min={1}
                            max={100}
                            value={Math.round(vstyle.stroke * 100)}
                            onChange={(stroke) => editStyle({ stroke: Math.max(1, Math.min(100, stroke)) / 100 })}
                          />
                        </div>
                        <div className="pair">
                          <NumberField
                            id="layer-stroke-width"
                            icon="≡"
                            label="Stroke weight"
                            unit="px"
                            min={0}
                            max={20}
                            step={0.5}
                            value={vstyle.strokeWidth ?? 1}
                            onChange={(strokeWidth) => editStyle({ strokeWidth: Math.max(0, strokeWidth) })}
                          />
                          <Options
                            name="stroke-align"
                            label="Position"
                            value={vstyle.strokeAlign ?? "center"}
                            options={[
                              ["outside", "Outside"],
                              ["center", "Center"],
                            ]}
                            onChange={(strokeAlign) => editStyle({ strokeAlign })}
                          />
                        </div>
                      </>
                    )}
                    <Options
                      name="khmer"
                      label="If a font is not installed, use"
                      value={vlook.khmerFont}
                      options={[
                        ["kantumruy", "Kantumruy Pro"],
                        ["noto", "Noto Sans Khmer"],
                      ]}
                      onChange={(khmerFont) => editLook({ khmerFont })}
                    />
                    <div className="textlinks">
                      <button
                        type="button"
                        className="link"
                        title="Each text has its own font, like a layer in Figma. Leave a font empty to use the one below it."
                        onClick={() => void listFonts()}
                      >
                        My fonts
                      </button>
                      <button
                        type="button"
                        className="link"
                        title={`Sizes are in the ${DW} × ${DH} design.`}
                        onClick={() =>
                          editLook({
                            type: focusWide
                              ? FOCUS_TYPE
                              : glassWide
                                ? GLASS_TYPE
                                : phonk
                                  ? PHONK_TYPE
                                  : beast
                                    ? BEAST_TYPE
                                    : hustle
                                      ? HUSTLE_TYPE
                                      : PLAY_TYPE,
                          })
                        }
                      >
                        Reset to design
                      </button>
                    </div>
                  </Group>
                )}
                {boxed && glassTransform(layer)}
                {glassWide && layer !== "credit" && glassEffectsGroup(layer)}
                {/* Play Card sets its fonts in Typography, so the font is chosen in one place only. */}
                {!play && !focusWide && !boxed && (
                  <Group title="Font">
                    <Options
                      name="khmer"
                      label="Khmer font"
                      value={vlook.khmerFont}
                      options={[
                        ["kantumruy", "Kantumruy Pro"],
                        ["noto", "Noto Sans Khmer"],
                      ]}
                      onChange={(khmerFont) => editLook({ khmerFont })}
                    />
                  </Group>
                )}
              </div>
            )}

            {tab === "Design" && selElement && (
              <ElementPanel
                element={selElement}
                steps={elSteps(selElement.id)}
                onChange={(change) => patchEl(selElement.id, change)}
                onText={(change) => editText(selElement.id, change)}
                onOrder={(by) => orderEl(selElement.id, by)}
                onDuplicate={() => duplicateEl(selElement.id)}
                onDelete={() => removeEl(selElement.id)}
                onReplace={() => {
                  replaceFor.current = selElement.id;
                  imageInput.current?.click();
                }}
                onClose={() => setSelEl(null)}
              />
            )}
            {tab === "Design" && selElement && animationGroup}
            {tab === "Audio" && audioSong && (
              <AudioPanel
                song={audioSong}
                songs={songs}
                onPick={setSelSong}
                onStart={remember}
                onChange={(change) => patchSong(audioSong.id, change)}
              />
            )}
            {tab === "Audio" && !audioSong && <p className="hint ap-empty">Add songs to change their sound.</p>}
            {tab === "Design" && !selElement && (
              <>
                {scopeBar}
                {glassPicked && glassTransform(glassPicked)}
                {glassFxLayer && glassEffectsGroup(glassFxLayer)}
                {layered && (
                  <div className="selhead">
                    <div className="selrow">
                      <span className="selicon" aria-hidden="true">
                        {LAYER_LIST.find(([id]) => id === sel)?.[2]}
                      </span>
                      <span className="selname">{activeNode === "page" ? "Page" : activeName}</span>
                      {activeNode === "page" ? (
                        <span className="selsize">{portrait ? "1080 × 1920" : "1920 × 1080"}</span>
                      ) : (
                        <button type="button" className="link" onClick={() => pick("page")}>
                          Back to page
                        </button>
                      )}
                    </div>
                    {activeNode === "page" && (
                      <p className="hint small">Click a card in the preview, or a layer in Layers, to edit it.</p>
                    )}
                  </div>
                )}
                {layered && activeNode === "background" && (
                  <BackgroundPanel
                    fit={vlook.back}
                    picture={(ownSong && songBacks[ownSong.id]) || backdrops[design] || null}
                    photo={(ownSong && photos[ownSong.id]) || shownPhoto}
                    song={ownSong && { title: ownSong.title, ownPicture: Boolean(songBacks[ownSong.id]) }}
                    onStart={() => {}}
                    onChange={(back) => {
                      // One song set back: it follows all songs again, so the key is taken away.
                      if (ownSong && !back) {
                        const { back: _gone, ...rest } = ownSong.look ?? {};
                        patchSong(ownSong.id, { look: rest });
                      } else editLook({ back });
                    }}
                    onPicture={(file) => void (ownSong ? setSongBack(ownSong.id, file) : setBackdrop(file))}
                  />
                )}
                {show("photo") && (
                  <Group title={beast ? "Figure" : "Photo"}>
                    {hustle && (
                      <div className="subhead">
                        <span>Background</span>
                      </div>
                    )}
                    <div className="fillrow">
                      <PhotoChip photo={(ownSong && photos[ownSong.id]) || shownPhoto} />
                      <span>
                        {ownSong && photos[ownSong.id]
                          ? "Song photo"
                          : ownPhoto
                            ? "Own photo"
                            : beast
                              ? "Beast figure"
                              : "Shared photo"}
                        <small>
                          {ownSong && photos[ownSong.id]
                            ? ownSong.title
                            : ownPhoto
                              ? `${nameOf(slot)} only`
                              : "Default"}
                        </small>
                      </span>
                      <label className="button">
                        <input
                          id="add-photo"
                          type="file"
                          accept="image/*"
                          onChange={(event) => {
                            const files = event.target.files;
                            if (files?.length) {
                              if (ownSong && files[0].type.startsWith("image/")) void setSongPhoto(ownSong, files[0]);
                              else if (files[0].type.startsWith("image/")) {
                                void setTemplatePhoto(files[0]).then((ok) => {
                                  if (!ok) setNotice({ text: `${files[0].name} could not be opened as a picture.` });
                                });
                              } else void addFiles(files);
                            }
                            event.target.value = "";
                          }}
                        />
                        Replace
                      </label>
                      {ownPhoto && !(ownSong && photos[ownSong.id]) && (
                        <button
                          type="button"
                          className="icon"
                          aria-label={beast ? "Use the figure of the template again" : "Use the shared photo again"}
                          title={beast ? "Use the figure of the template again" : "Use the shared photo again"}
                          onClick={() => void setTemplatePhoto(null)}
                        >
                          <Icon name="remove" />
                        </button>
                      )}
                    </div>
                    <Slider
                      id="photo-zoom"
                      label={beast ? "Size" : "Zoom"}
                      min={beast ? 0.4 : 1}
                      max={beast ? 2.5 : 3}
                      value={vframe.zoom}
                      onChange={(zoom) => editFrame({ zoom })}
                    />
                    <Slider id="photo-x" label="X" value={vframe.x} onChange={(x) => editFrame({ x })} />
                    <Slider
                      id="photo-y"
                      label="Y"
                      max={beast ? 0.5 : 1}
                      value={beast ? Math.min(0.5, vframe.y) : vframe.y}
                      onChange={(y) => editFrame({ y })}
                    />
                    {beast && (
                      <>
                        {figureTarget &&
                          (cutting.includes(figureTarget.key) ? (
                            <button type="button" id="cut-figure" disabled>
                              Cutting out the object…
                            </button>
                          ) : wholes[figureTarget.key] ? (
                            <button
                              type="button"
                              id="whole-figure"
                              onClick={() => {
                                const whole = wholes[figureTarget.key];
                                void showFigure(figureTarget, whole).then(() => forgetWhole.current(figureTarget.key));
                              }}
                            >
                              Use the whole photo
                            </button>
                          ) : (
                            <button
                              type="button"
                              id="cut-figure"
                              onClick={() => {
                                const { key, song } = figureTarget;
                                void (
                                  song ? Promise.resolve(ownSong?.photo) : storage.loadPicture(`photo:${key}`)
                                ).then((blob) => blob && cutFigure(figureTarget, blob, true));
                              }}
                            >
                              Keep only the object
                            </button>
                          ))}
                        {figureTarget && !wholes[figureTarget.key] && !cutting.includes(figureTarget.key) && (
                          <Slider
                            id="beast-cut"
                            label="Plain back"
                            max={1}
                            value={beastOf(vlook).cut}
                            text={`${Math.round(beastOf(vlook).cut * 100)}%`}
                            onChange={(cut) => editBeast({ cut })}
                          />
                        )}
                        <Options
                          name="beast-mono"
                          label="Colours of the figure"
                          value={beastOf(vlook).mono ? "mono" : "own"}
                          options={[
                            ["mono", "Black and white"],
                            ["own", "As in the picture"],
                          ]}
                          onChange={(value) => editBeast({ mono: value === "mono" })}
                        />
                        <p className="hint small">
                          Any photo works, JPG or PNG: only its main object (person, animal, thing) is kept. This runs
                          in your browser; the photo is not uploaded.
                        </p>
                      </>
                    )}
                    <Slider
                      id="dim"
                      label="Darken"
                      max={1}
                      value={ownSong?.dim ?? vlook.dim}
                      onChange={(dim) => (ownSong ? patchSong(ownSong.id, { dim }) : editLook({ dim }))}
                    />
                    <p className="hint small">
                      {ownSong
                        ? "Replace gives only this song its own photo."
                        : `Replace changes the photo of ${nameOf(slot)} only. ${beast ? "Drag the figure to move it; Size brings its head higher." : "Drag the preview to move it."}`}
                    </p>
                    {hustle && (
                      <HustleCutout
                        look={vlook}
                        tall={portrait}
                        onChange={editHustle}
                        chip={<PhotoChip photo={cutout} />}
                        has={Boolean(cutout)}
                        removable={!ownSong || Boolean(songBacks[ownSong.id])}
                        own={
                          ownSong && songBacks[ownSong.id]
                            ? ownSong.title
                            : cutout
                              ? `${nameOf(slot)} only`
                              : "The background is shown alone"
                        }
                        onPicture={(file) => void setCutout(ownSong, file)}
                        cutting={cuttingArtist.includes(ownSong ? `back:song:${ownSong.id}` : `back:${slot}`)}
                        onCut={(file) => void cutArtist(ownSong, file)}
                      />
                    )}
                  </Group>
                )}
                {hustle && hustleOf(vlook).mood && <HustleColour look={vlook} tall={portrait} onChange={editHustle} />}
                {hustle && <HustleLayout look={vlook} tall={portrait} onChange={editHustle} />}
                {show(null) && !hustle && (
                  <Group title="Colour">
                    {glassWide && (
                      <p className="hint small">
                        Glass List: the listening progress (until you give it a colour of its own) and the floating
                        lights. The glass and the moving bars are coloured in Glass colours below.
                      </p>
                    )}
                    <fieldset className="swatches">
                      <legend>Colour</legend>
                      <div>
                        {(Object.keys(THEMES) as Exclude<ThemeId, "custom">[]).map((id) => (
                          <label
                            key={id}
                            style={{ background: `linear-gradient(90deg, ${THEMES[id].from}, ${THEMES[id].to})` }}
                          >
                            <input
                              type="radio"
                              name="theme"
                              checked={vlook.theme === id}
                              aria-label={id}
                              onChange={() => editLook({ theme: id })}
                            />
                          </label>
                        ))}
                        <label
                          className="custom"
                          title="Your own colour"
                          style={{
                            background:
                              vlook.theme === "custom"
                                ? vlook.accent
                                : "conic-gradient(#ff5f6d, #ffc371, #f9f871, #4ade80, #38bdf8, #a78bfa, #ff5f6d)",
                          }}
                        >
                          <input
                            id="accent"
                            type="color"
                            value={vlook.accent}
                            aria-label="Your own colour"
                            data-on={vlook.theme === "custom"}
                            onClick={() => editLook({ theme: "custom" })}
                            onChange={(event) => editLook({ theme: "custom", accent: event.target.value })}
                          />
                        </label>
                      </div>
                    </fieldset>
                    <div className="fillrow colourrow">
                      <label
                        className="chip picker"
                        title="Pick a colour"
                        style={{
                          background: `linear-gradient(135deg, ${themeOf(vlook).from}, ${themeOf(vlook).to})`,
                        }}
                      >
                        <input
                          type="color"
                          aria-label="Pick a colour"
                          value={themeOf(vlook).from}
                          onChange={(event) => editLook({ theme: "custom", accent: event.target.value })}
                        />
                      </label>
                      <span>
                        {vlook.theme === "custom" ? "Own colour" : vlook.theme[0].toUpperCase() + vlook.theme.slice(1)}
                        <small>Colour code</small>
                      </span>
                      <HexInput
                        id="colour-code"
                        label="Colour code"
                        value={themeOf(vlook).from}
                        onChange={(accent) => editLook({ theme: "custom", accent })}
                      />
                    </div>
                  </Group>
                )}
                {show(null) && play && layout === "landscape" && (
                  <Group title="Auto layout">
                    <div className="autolayout">
                      <Options
                        name="auto-direction"
                        label="Order"
                        value={autoOf(vlook).direction}
                        options={[
                          ["row", "Photo · Panel"],
                          ["reverse", "Panel · Photo"],
                        ]}
                        onChange={(direction) => editLook({ auto: { ...vlook.auto, direction } })}
                      />
                      <div className="pair">
                        <NumberField
                          id="auto-photo"
                          label="Photo card width"
                          icon="W"
                          unit="px"
                          min={134}
                          max={800}
                          value={Math.round(autoOf(vlook).photo)}
                          onChange={(photo) => editLook({ auto: { ...vlook.auto, photo } })}
                        />
                        <NumberField
                          id="auto-gap"
                          label="Gap between the cards"
                          icon="⇹"
                          unit="px"
                          min={0}
                          max={200}
                          value={Math.round(autoOf(vlook).gap)}
                          onChange={(gap) => editLook({ auto: { ...vlook.auto, gap } })}
                        />
                      </div>
                      <div className="pair">
                        <NumberField
                          id="auto-pad-x"
                          label="Padding left and right"
                          icon="↔"
                          unit="px"
                          min={0}
                          max={200}
                          value={Math.round(autoOf(vlook).padX)}
                          onChange={(padX) => editLook({ auto: { ...vlook.auto, padX } })}
                        />
                        <NumberField
                          id="auto-pad-y"
                          label="Padding top and bottom"
                          icon="↕"
                          unit="px"
                          min={0}
                          max={133}
                          value={Math.round(autoOf(vlook).padY)}
                          onChange={(padY) => editLook({ auto: { ...vlook.auto, padY } })}
                        />
                      </div>
                      <p className="hint small">
                        The panel fills what the photo card leaves. Frame {Math.round(1280 - autoOf(vlook).padX * 2)} ×{" "}
                        {Math.round(720 - autoOf(vlook).padY * 2)}, in the 1280 × 720 design.
                      </p>
                      {vlook.auto && (
                        <button type="button" onClick={() => editLook({ auto: undefined })}>
                          Back to the layout guide
                        </button>
                      )}
                    </div>
                  </Group>
                )}
                {glassWide && (
                  <Group title="Glass colours">
                    {(
                      [
                        [
                          "panel",
                          "panelOpacity",
                          "Glass panel",
                          "A tint over the whole panel; 0 % keeps the glass clear.",
                        ],
                        [
                          "edge",
                          "edgeOpacity",
                          "Panel stroke",
                          "The line inside the panel's edge: light from two corners that fades out. Gradient runs your own over all of it.",
                        ],
                        ["card", "cardOpacity", "Song cards", "The cards of the songs, over the blurred photo."],
                        [
                          "playing",
                          "playingOpacity",
                          "Song playing",
                          "The card of the song playing, lighter than the others.",
                        ],
                        [
                          "bars",
                          "barsOpacity",
                          "Moving bars",
                          "The bars that move on the song playing, in place of its number.",
                        ],
                        [
                          "progress",
                          "progressOpacity",
                          "Listening progress",
                          "The light that fills the song playing as it plays; its gradient follows Colour until you change it.",
                        ],
                      ] as const
                    ).map(([key, alpha, name, hint]) => {
                      const colours = { ...GLASS_COLORS, ...vlook.glassColors };
                      // A colour picked while it is not seen at all (0 %) is shown at 20 %.
                      const edit = (change: Partial<typeof GLASS_COLORS>) =>
                        editLook({
                          glassColors: {
                            ...vlook.glassColors,
                            ...(key in change && colours[alpha] === 0 ? { [alpha]: 0.2 } : {}),
                            ...change,
                          },
                        });
                      // The listening progress is a gradient unless you make it solid, in the colour of Colour
                      // until you change its gradient.
                      const progress = key === "progress";
                      // Soft and Glow are one colour; Line and Fill can be a gradient.
                      const oneColour =
                        progress && (colours.progressStyle === "soft" || colours.progressStyle === "glow");
                      // None: the progress is not shown, so it has nothing more to set.
                      const off = progress && colours.progressStyle === "none";
                      const glassTheme = themeOf(vlook);
                      // Made solid: a gradient of your own is kept for when you pick Gradient again.
                      const solid = (progress && colours.progressSolid) || (key === "bars" && colours.barsSolid);
                      const gradient =
                        oneColour || solid
                          ? undefined
                          : (vlook.glassGradients?.[key] ??
                            (progress
                              ? colours.progressStyle === "line"
                                ? lineGradient(glassTheme)
                                : progressGradient(glassTheme)
                              : key === "bars"
                                ? BARS_GRADIENT
                                : undefined));
                      // The progress follows Colour until you pick a colour of its own.
                      const solidColour = progress && !colours.progressSolid ? glassTheme.glow : colours[key];
                      const setSolid = (hex: string) =>
                        edit(progress ? { progress: hex, progressSolid: true } : { [key]: hex });
                      // A gradient picked while the colour is not seen at all (0 %) is shown at 20 %.
                      const editGradient = (next: Gradient | undefined) =>
                        editLook({
                          glassGradients: { ...vlook.glassGradients, [key]: next },
                          ...(next && colours[alpha] === 0
                            ? { glassColors: { ...vlook.glassColors, [alpha]: 0.2 } }
                            : {}),
                        });
                      return (
                        <div key={key} className="glasscolour">
                          <span className="small" title={hint}>
                            {name}
                          </span>
                          {key === "edge" && (
                            <NumberField
                              id="glass-edge-width"
                              label="Weight"
                              unit="px"
                              step={0.5}
                              min={0}
                              max={20}
                              value={colours.edgeWidth}
                              onChange={(value) => edit({ edgeWidth: Math.max(0, Math.min(20, value)) })}
                            />
                          )}
                          {progress && (
                            <Options
                              name="glass-progress-style"
                              label="Style"
                              value={colours.progressStyle}
                              options={[
                                ["none", "None"],
                                ["line", "Line"],
                                ["fill", "Fill"],
                                ["soft", "Soft"],
                                ["glow", "Glow"],
                              ]}
                              onChange={(progressStyle) => edit({ progressStyle })}
                            />
                          )}
                          {!oneColour && !off && (
                            <Options
                              name={`glass-${key}-kind`}
                              label="Fill"
                              value={gradient ? "gradient" : "solid"}
                              options={[
                                ["solid", "Solid"],
                                ["gradient", "Gradient"],
                              ]}
                              onChange={(kind) =>
                                progress
                                  ? edit({ progressSolid: kind === "solid" })
                                  : key === "bars"
                                    ? edit({ barsSolid: kind === "solid" })
                                    : editGradient(
                                        kind === "gradient" ? (gradient ?? glassGradientFrom(colours[key])) : undefined,
                                      )
                              }
                            />
                          )}
                          {!off &&
                            (gradient ? (
                              <>
                                <GradientEditor id={`glass-${key}-gradient`} value={gradient} onChange={editGradient} />
                                <NumberField
                                  id={`glass-${key}-opacity`}
                                  label={`Opacity: ${name}`}
                                  icon="◐"
                                  unit="%"
                                  min={0}
                                  max={100}
                                  value={Math.round(colours[alpha] * 100)}
                                  onChange={(value) => edit({ [alpha]: Math.max(0, Math.min(100, value)) / 100 })}
                                />
                              </>
                            ) : (
                              <div className="fillrow strokerow">
                                <label
                                  className="chip picker"
                                  title={`Pick the colour: ${name.toLowerCase()}`}
                                  style={{ background: solidColour, opacity: 0.35 + colours[alpha] * 0.65 }}
                                >
                                  <input
                                    type="color"
                                    aria-label={`Colour: ${name}`}
                                    value={solidColour}
                                    onChange={(event) => setSolid(event.target.value)}
                                  />
                                </label>
                                <HexInput
                                  id={`glass-${key}`}
                                  label={`Colour code: ${name}`}
                                  value={solidColour}
                                  onChange={setSolid}
                                />
                                <NumberField
                                  id={`glass-${key}-opacity`}
                                  label={`Opacity: ${name}`}
                                  icon="◐"
                                  unit="%"
                                  min={0}
                                  max={100}
                                  value={Math.round(colours[alpha] * 100)}
                                  onChange={(value) => edit({ [alpha]: Math.max(0, Math.min(100, value)) / 100 })}
                                />
                              </div>
                            ))}
                        </div>
                      );
                    })}
                    {(vlook.glassColors || vlook.glassGradients) && (
                      <button
                        type="button"
                        className="link"
                        onClick={() => editLook({ glassColors: undefined, glassGradients: undefined })}
                      >
                        Back to the colours of the design
                      </button>
                    )}
                  </Group>
                )}
                {glassWide && (
                  <Group title="Auto layout">
                    <div className="pair">
                      <NumberField
                        id="stack-pad"
                        icon="▢"
                        label="Padding around the songs"
                        unit="px"
                        min={0}
                        max={80}
                        value={vlook.stack?.pad ?? GLASS_STACK.pad}
                        onChange={(pad) => editLook({ stack: { ...vlook.stack, pad } })}
                      />
                      <NumberField
                        id="stack-gap"
                        icon="↕"
                        label="Gap between songs"
                        unit="px"
                        min={0}
                        max={60}
                        value={vlook.stack?.gap ?? GLASS_STACK.gap}
                        onChange={(gap) => editLook({ stack: { ...vlook.stack, gap } })}
                      />
                    </div>
                    <p className="hint small">
                      The glass panel hugs its songs, as auto layout does in Figma: it grows and shrinks with the number
                      of songs (up to 6 at once), the padding and the gap. Each song is as tall as the Song list size
                      and line height in Text › Typography make it.
                    </p>
                  </Group>
                )}
                {layered && (show(null) || sel === "panel" || sel === "list") && (
                  <Group title="Glass">
                    {sel !== "panel" && (
                      <Slider
                        id="row-glass"
                        label="Playing"
                        value={vlook.rowGlass ?? GLASS_STRENGTH}
                        onChange={(rowGlass) => editLook({ rowGlass })}
                      />
                    )}
                    {sel !== "list" && vlook.panel === "glass" && (
                      <Slider
                        id="panel-glass"
                        label="Panel"
                        value={vlook.panelGlass ?? GLASS_STRENGTH}
                        onChange={(panelGlass) => editLook({ panelGlass })}
                      />
                    )}
                    <p className="hint small">0% is clear, 50% is the design, 100% is the strongest.</p>
                    {(vlook.rowGlass !== undefined || vlook.panelGlass !== undefined) && (
                      <button type="button" onClick={() => editLook({ rowGlass: undefined, panelGlass: undefined })}>
                        Reset glass
                      </button>
                    )}
                  </Group>
                )}
                {show(null) && !focusWide && !glassWide && !solo && (
                  <Group title="Layout">
                    {!play && (
                      <Options
                        name="panel"
                        label="Song list background"
                        value={vlook.panel}
                        options={[
                          ["glass", "Glass"],
                          ["solid", "Solid"],
                          ["clear", "None"],
                        ]}
                        onChange={(panel) => editLook({ panel })}
                      />
                    )}
                    {/* Templates with a row of cards have their own small sound bars and are always centred. */}
                    {vlook.design === "play" && layout === "portrait" && (
                      <Options
                        name="tall"
                        label="Short style"
                        value={vlook.tall ?? "album"}
                        options={[
                          ["card", "Song card"],
                          ["album", "Album poster"],
                        ]}
                        onChange={(tall) => editLook({ tall })}
                      />
                    )}
                    {/* The album poster always uses Peaks. */}
                    {!isCardRow(vlook) &&
                      !(vlook.design === "play" && layout === "portrait" && (vlook.tall ?? "album") === "album") && (
                        <Options
                          name="spectrum"
                          label="Music spectrum"
                          value={vlook.spectrum}
                          options={[
                            ["bars", "Bars"],
                            ["wave", "Wave"],
                            ["dots", "Dots"],
                            ["peaks", "Peaks"],
                            ["glow", "Glow"],
                          ]}
                          onChange={(spectrum) => editLook({ spectrum })}
                        />
                      )}
                    {layout === "landscape" && !isCardRow(vlook) && vlook.design !== "play" && (
                      <Options
                        name="side"
                        label="Song list position"
                        value={vlook.side}
                        options={[
                          ["left", "Left"],
                          ["right", "Right"],
                        ]}
                        onChange={(side) => editLook({ side })}
                      />
                    )}
                  </Group>
                )}
                {layered && sel === "list" && (
                  <Group title="Now playing row">
                    <div className="fillrow">
                      {rowPic ? <PhotoChip photo={rowPic} /> : <span className="chip empty-chip" aria-hidden="true" />}
                      <span>
                        {ownRow ? "Song picture" : rowPic ? "Row picture" : "No picture"}
                        <small>
                          {ownRow
                            ? ownSong!.title
                            : ownSong
                              ? band
                                ? "Same as all songs"
                                : "None for all songs"
                              : "Wide image, for all songs"}
                        </small>
                      </span>
                      <label className="button">
                        <input
                          id="band-photo"
                          type="file"
                          accept="image/*"
                          onChange={(event) => {
                            const file = event.target.files?.[0];
                            if (file) void (ownSong ? setSongBand(ownSong.id, file) : setBandPhoto(file));
                            event.target.value = "";
                          }}
                        />
                        {ownSong ? (ownRow ? "Replace" : "Own picture") : band ? "Replace" : "Upload"}
                      </label>
                      {(ownSong ? ownRow : band) && (
                        <button
                          type="button"
                          className="icon"
                          aria-label={ownSong ? "Use the picture of all songs again" : "Remove the row picture"}
                          title={ownSong ? "Use the picture of all songs again" : "Remove"}
                          onClick={() => void (ownSong ? setSongBand(ownSong.id, null) : setBandPhoto(null))}
                        >
                          <Icon name="remove" />
                        </button>
                      )}
                    </div>
                    {rowPic && (
                      <>
                        <div className="subhead">
                          <span>Overlay</span>
                          <button
                            type="button"
                            className="link"
                            disabled={!vlook.bandFill}
                            onClick={() => editLook({ bandFill: undefined })}
                          >
                            Reset
                          </button>
                        </div>
                        <GradientEditor
                          id="band-fill"
                          value={vlook.bandFill ?? BAND_FILL}
                          onChange={(bandFill) => editLook({ bandFill })}
                        />
                      </>
                    )}
                    <p className="hint small">
                      A wide picture works best: the row is about 10 times wider than tall.
                      {!ownSong && " For one song only, switch Change to This song."}
                    </p>
                  </Group>
                )}
                {layered && sel === "panel" && (
                  <Group title="Panel">
                    <Options
                      name="panel"
                      label="Background"
                      value={vlook.panel}
                      options={[
                        ["glass", "Glass"],
                        ["solid", "Solid"],
                        ["clear", "None"],
                      ]}
                      onChange={(panel) => editLook({ panel })}
                    />
                  </Group>
                )}
                {layered && sel === "panel" && play && layout === "landscape" && (
                  <Group title="Image">
                    <PanelImagePanel
                      fill={vlook.panelImage}
                      picture={panelPics[design] ?? null}
                      onChange={(panelImage) => editLook({ panelImage })}
                      onPicture={(file) => void setPanelPic(file)}
                    />
                  </Group>
                )}
                {layered && (sel === "title" || sel === "list") && (
                  <Group title="Text">
                    <p className="hint small">
                      {sel === "title" ? "The name of the playlist and the line below it." : "The song names."} Words,
                      font, size and stroke are in the Text tab.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setLayer(sel);
                        setTab("Text");
                      }}
                    >
                      Edit text and font
                    </button>
                  </Group>
                )}
                {animationGroup}
                {layered && sel !== null && (
                  <Group title="Effects">
                    <EffectsPanel
                      key={fxLayer}
                      id={`fx-${fxLayer}`}
                      effects={vlook.effects?.[fxLayer] ?? PLAY_EFFECTS[fxLayer]}
                      types={FX_TYPES[fxLayer]}
                      blurName={fxLayer === "panel" ? "Background blur" : undefined}
                      onChange={(list) => editLook({ effects: { ...vlook.effects, [fxLayer]: list } })}
                    />
                    <p className="hint small">Sizes are in the 1280 × 720 design, as in Figma.</p>
                    <button
                      type="button"
                      onClick={() => editLook({ effects: { ...vlook.effects, [fxLayer]: PLAY_EFFECTS[fxLayer] } })}
                    >
                      Reset this layer to design
                    </button>
                  </Group>
                )}
                {hustle && (
                  <HustleOverlays look={vlook} onChange={editHustle} onAdd={(files) => void addOverlays(files)} />
                )}
                {hustle && <HustleMotion look={vlook} tall={portrait} onChange={editHustle} />}
                {show(null) && beast && (
                  <Group title="Movement and dust">
                    <div id="beast-moves" className="beat">
                      <Slider
                        id="beast-sway"
                        label="Soft move"
                        max={1.5}
                        value={beastOf(vlook).sway}
                        text={`${Math.round(beastOf(vlook).sway * 100)}%`}
                        onChange={(sway) => editBeast({ sway })}
                      />
                      <Slider
                        id="beast-hits"
                        label="Bass hits"
                        max={1.5}
                        value={beastOf(vlook).hits}
                        text={`${Math.round(beastOf(vlook).hits * 100)}%`}
                        onChange={(hits) => editBeast({ hits })}
                      />
                      <Slider
                        id="beast-glow"
                        label="Light"
                        max={1.5}
                        value={beastOf(vlook).glow}
                        text={`${Math.round(beastOf(vlook).glow * 100)}%`}
                        onChange={(glow) => editBeast({ glow })}
                      />
                      <Slider
                        id="beast-dust"
                        label="Dust"
                        max={1.5}
                        value={beastOf(vlook).dust}
                        text={`${Math.round(beastOf(vlook).dust * 100)}%`}
                        onChange={(dust) => editBeast({ dust })}
                      />
                      <fieldset className="motion-styles beat-effects">
                        <legend>Effects on the bass</legend>
                        <div>
                          {BEAST_EFFECTS.map(([id, name]) => (
                            <label key={id}>
                              <input
                                type="checkbox"
                                checked={beastOf(vlook).effects.includes(id)}
                                onChange={(event) => {
                                  const rest = beastOf(vlook).effects.filter((e) => e !== id);
                                  editBeast({ effects: event.target.checked ? [...rest, id] : rest });
                                }}
                              />
                              {name}
                            </label>
                          ))}
                        </div>
                      </fieldset>
                      <p className="hint small">
                        Bass hits: how hard everything below hits. Soft move: small moves always, and on guitar, piano
                        and voice. Black flash comes only on the hardest hits, at most twice a second.
                      </p>
                    </div>
                  </Group>
                )}
                {show(null) && phonk && (
                  <>
                    <Group title="Cover on the beat">
                      <div id="phonk-cover" className="beat">
                        <Slider
                          id="phonk-jump"
                          label="Jump"
                          max={1.5}
                          value={beatOf(vlook).jump}
                          text={`${Math.round(beatOf(vlook).jump * 100)}%`}
                          onChange={(jump) => editBeat({ jump })}
                        />
                        <Slider
                          id="phonk-cover-power"
                          label="Effects"
                          max={1.5}
                          value={beatOf(vlook).coverPower}
                          text={`${Math.round(beatOf(vlook).coverPower * 100)}%`}
                          onChange={(coverPower) => editBeat({ coverPower })}
                        />
                        <fieldset className="motion-styles beat-effects">
                          <legend>Cover effects</legend>
                          <div>
                            {PHONK_COVER_EFFECTS.map(([id, name]) => (
                              <label key={id}>
                                <input
                                  type="checkbox"
                                  checked={beatOf(vlook).cover.includes(id)}
                                  onChange={(event) => {
                                    const rest = beatOf(vlook).cover.filter((e) => e !== id);
                                    editBeat({ cover: event.target.checked ? [...rest, id] : rest });
                                  }}
                                />
                                {name}
                              </label>
                            ))}
                          </div>
                        </fieldset>
                        <p className="hint small">
                          They play on the strong hits of the song. Flash, negative and chaos take turns.
                        </p>
                      </div>
                    </Group>
                    <Group title="Squares of light on the beat">
                      <div id="phonk-lights" className="beat">
                        <Slider
                          id="phonk-lights-move"
                          label="Burst"
                          max={1.5}
                          value={beatOf(vlook).lights}
                          text={`${Math.round(beatOf(vlook).lights * 100)}%`}
                          onChange={(lights) => editBeat({ lights })}
                        />
                        <p className="hint small">
                          On strong hits they fly out from the cover, grow and glow, then float back.
                        </p>
                      </div>
                    </Group>
                    <Group title="Background on the beat">
                      <div id="phonk-back" className="beat">
                        <Slider
                          id="phonk-sway"
                          label="Soft move"
                          max={1.5}
                          value={beatOf(vlook).sway}
                          text={`${Math.round(beatOf(vlook).sway * 100)}%`}
                          onChange={(sway) => editBeat({ sway })}
                        />
                        <Slider
                          id="phonk-power"
                          label="Bass hits"
                          max={1.5}
                          value={beatOf(vlook).power}
                          text={`${Math.round(beatOf(vlook).power * 100)}%`}
                          onChange={(power) => editBeat({ power })}
                        />
                        <fieldset className="motion-styles beat-effects">
                          <legend>Background effects</legend>
                          <div>
                            {PHONK_EFFECTS.map(([id, name]) => (
                              <label key={id}>
                                <input
                                  type="checkbox"
                                  checked={beatOf(vlook).effects.includes(id)}
                                  onChange={(event) => {
                                    const rest = beatOf(vlook).effects.filter((e) => e !== id);
                                    editBeat({ effects: event.target.checked ? [...rest, id] : rest });
                                  }}
                                />
                                {name}
                              </label>
                            ))}
                          </div>
                        </fieldset>
                        <p className="hint small">
                          Soft move: small moves on guitar, piano and voice. Bass hits: the big effects below, on strong
                          bass. Zigzag comes on the hardest hits; quake, warp and tear take turns on the others.
                        </p>
                      </div>
                    </Group>
                  </>
                )}
                {show(null) && (
                  <Group title="Motion">
                    <div className="moods" role="group" aria-label="Moods: motion with one click">
                      {MOODS.map((mood) => (
                        <button
                          key={mood.name}
                          type="button"
                          aria-pressed={inMood(mood)}
                          onClick={() =>
                            editLook({
                              dust: mood.dust,
                              ...(mood.motion ? { motion: mood.motion } : {}),
                              ...(cameraFits ? { camera: mood.camera ?? { move: "none" } } : {}),
                            })
                          }
                        >
                          {mood.name}
                        </button>
                      ))}
                    </div>
                    {cameraFits && (
                      <>
                        <label className="field" htmlFor="camera-move">
                          <span>Background moves</span>
                          <select
                            id="camera-move"
                            value={vcamera.move}
                            onChange={(event) => editCamera({ move: event.target.value as Camera["move"] })}
                          >
                            {CAMERA_MOVES.map(([id, name]) => (
                              <option key={id} value={id}>
                                {name}
                              </option>
                            ))}
                          </select>
                        </label>
                        {vcamera.move !== "none" && (
                          <Slider
                            id="camera-power"
                            label="Strength"
                            min={0.2}
                            max={2}
                            value={vcamera.power}
                            text={`${vcamera.power.toFixed(1)}×`}
                            onChange={(power) => editCamera({ power })}
                          />
                        )}
                        {vcamera.move !== "none" && vcamera.move !== "beat" && (
                          <Slider
                            id="camera-speed"
                            label="Speed"
                            min={0.2}
                            max={3}
                            value={vcamera.speed}
                            text={`${vcamera.speed.toFixed(1)}×`}
                            onChange={(speed) => editCamera({ speed })}
                          />
                        )}
                      </>
                    )}
                    {isCardRow(vlook) && (
                      <Options
                        name="lights"
                        label="Background moves with the music"
                        value={vlook.lights ?? "strong"}
                        options={[
                          ["off", "Off"],
                          ["soft", "Soft"],
                          ["strong", "Strong"],
                        ]}
                        onChange={(lights) => editLook({ lights })}
                      />
                    )}
                    <Options
                      name="dust"
                      label="Floating lights"
                      value={vlook.dust ? "on" : "off"}
                      options={[
                        ["on", "On"],
                        ["off", "Off"],
                      ]}
                      onChange={(value) => editLook({ dust: value === "on" })}
                    />
                    {lightOwners.length > 0 && (
                      <div className="ownnote" role="note">
                        <p>
                          {lightOwners.length === 1
                            ? `“${lightOwners[0].title}” keeps its own motion`
                            : `${lightOwners.length} songs keep their own motion`}
                          , set with This song, so this does not change {lightOwners.length === 1 ? "it" : "them"}.
                        </p>
                        <button type="button" onClick={() => followAll(LIGHT_KEYS)}>
                          Use these for all songs
                        </button>
                      </div>
                    )}
                    {vlook.dust && (
                      <>
                        <fieldset className="motion-styles four">
                          <legend>Style</legend>
                          <div>
                            {MOTION_STYLES.map(([id, name, icon]) => (
                              <label key={id}>
                                <input
                                  type="radio"
                                  name="motion-style"
                                  checked={vmotion.style === id}
                                  onChange={() =>
                                    editMotion({
                                      style: id,
                                      direction: MOTION_DIRECTION[id],
                                      // White hearts or leaves are seldom meant: a style with a shape starts in its own colour.
                                      ...(vmotion.colour === "white" && SHAPED.has(id) ? { colour: "own" } : {}),
                                    })
                                  }
                                />
                                <svg viewBox="0 0 24 24" aria-hidden="true">
                                  {icon}
                                </svg>
                                <span>{name}</span>
                              </label>
                            ))}
                          </div>
                        </fieldset>
                        <Options
                          name="motion-colour"
                          label="Colour"
                          value={vmotion.colour}
                          options={[
                            ["white", "White"],
                            ["theme", "Theme"],
                            ["warm", "Warm"],
                            ["own", "Auto"],
                            ["custom", "Pick"],
                          ]}
                          onChange={(colour) =>
                            editMotion({
                              colour,
                              // A colour of your own starts from the style's.
                              ...(colour === "custom" && !vmotion.tint
                                ? { tint: vmotion.style === "notes" ? themeOf(vlook).glow : OWN_TINT[vmotion.style] }
                                : {}),
                            })
                          }
                        />
                        {vmotion.colour === "custom" && (
                          <div className="colourcode">
                            <input
                              type="color"
                              aria-label="Colour of the floating lights"
                              value={vmotion.tint ?? "#ffffff"}
                              onChange={(event) => editMotion({ tint: event.target.value })}
                            />
                            <HexInput
                              id="motion-tint"
                              label="Colour code of the floating lights"
                              value={vmotion.tint ?? "#ffffff"}
                              onChange={(tint) => editMotion({ tint })}
                            />
                          </div>
                        )}
                        <Options
                          name="motion-direction"
                          label="Direction"
                          value={vmotion.direction}
                          options={[
                            ["up", "↑ Up"],
                            ["down", "↓ Down"],
                          ]}
                          onChange={(direction) => editMotion({ direction })}
                        />
                        <Slider
                          id="motion-amount"
                          label="Amount"
                          min={0.2}
                          max={2}
                          value={vmotion.amount}
                          text={`${vmotion.amount.toFixed(1)}×`}
                          onChange={(amount) => editMotion({ amount })}
                        />
                        <Slider
                          id="motion-size"
                          label="Size"
                          min={0.5}
                          max={2}
                          value={vmotion.size}
                          text={`${vmotion.size.toFixed(1)}×`}
                          onChange={(size) => editMotion({ size })}
                        />
                        <Slider
                          id="motion-speed"
                          label="Speed"
                          min={0.2}
                          max={3}
                          value={vmotion.speed}
                          text={`${vmotion.speed.toFixed(1)}×`}
                          onChange={(speed) => editMotion({ speed })}
                        />
                        <Slider
                          id="motion-wind"
                          label="Wind"
                          min={-1}
                          max={1}
                          value={vmotion.wind ?? 0}
                          text={
                            Math.abs(vmotion.wind ?? 0) < 0.05
                              ? "None"
                              : `${vmotion.wind! < 0 ? "←" : "→"} ${Math.round(Math.abs(vmotion.wind!) * 100)}%`
                          }
                          onChange={(wind) => editMotion({ wind: Math.abs(wind) < 0.05 ? 0 : wind })}
                        />
                        <Slider
                          id="motion-beat"
                          label="On bass"
                          value={vmotion.beat ?? 0}
                          onChange={(beat) => editMotion({ beat })}
                        />
                        <button
                          type="button"
                          onClick={() =>
                            editLook({
                              motion: {
                                style: vmotion.style,
                                colour: vmotion.colour,
                                direction: vmotion.direction,
                                ...(vmotion.tint ? { tint: vmotion.tint } : {}),
                              },
                            })
                          }
                        >
                          Reset the sliders
                        </button>
                        <div className="subhead">
                          <span>Mask</span>
                        </div>
                        <label className="field" htmlFor="motion-mask">
                          <span>Keep the lights to a shape</span>
                          <select
                            id="motion-mask"
                            value={maskShape?.id ?? ""}
                            onChange={(event) =>
                              editLook({
                                motionMask: event.target.value
                                  ? {
                                      mode: vlook.motionMask?.mode ?? "outside",
                                      soft: vlook.motionMask?.soft ?? 40,
                                      id: event.target.value,
                                    }
                                  : undefined,
                              })
                            }
                          >
                            <option value="">No mask: everywhere</option>
                            {maskShapes.map((e) => (
                              <option key={e.id} value={e.id}>
                                {e.name}
                              </option>
                            ))}
                          </select>
                        </label>
                        {maskShape && vlook.motionMask ? (
                          <>
                            <Options
                              name="motion-mask-mode"
                              label="Lights show"
                              value={vlook.motionMask.mode}
                              options={[
                                ["outside", "Outside the shape"],
                                ["inside", "Inside the shape"],
                              ]}
                              onChange={(mode) => editLook({ motionMask: { ...vlook.motionMask!, mode } })}
                            />
                            <Slider
                              id="motion-mask-soft"
                              label="Soft edge"
                              min={0}
                              max={120}
                              value={vlook.motionMask.soft}
                              text={`${Math.round(vlook.motionMask.soft)} px`}
                              onChange={(soft) =>
                                editLook({ motionMask: { ...vlook.motionMask!, soft: Math.round(soft) } })
                              }
                            />
                            <button
                              type="button"
                              onClick={() => {
                                setSelEl(maskShape.id);
                                setTab("Design");
                              }}
                            >
                              Move or size the mask
                            </button>
                          </>
                        ) : (
                          <p className="hint small">
                            {maskShapes.length
                              ? "Pick a shape: the lights stay out of it (over a face, say), or only in it. The shape itself is not drawn."
                              : "Draw a rectangle or an ellipse with the toolbar over the preview, over the part the lights should keep out of, then pick it here."}
                          </p>
                        )}
                      </>
                    )}
                  </Group>
                )}
              </>
            )}
          </div>
          <footer className="rightfoot">
            <Options
              name="layout"
              label="Video shape"
              value={layout}
              options={[
                ["landscape", "YouTube 16:9"],
                ["portrait", "TikTok 9:16"],
              ]}
              onChange={(value) => setSettings((s) => ({ ...s, layout: value }))}
            />
            <button
              type="button"
              disabled={!photo}
              onClick={() => {
                player.pause();
                setThumbnail(true);
              }}
            >
              Thumbnail
            </button>
          </footer>
        </aside>
      </main>

      {notice && (
        <div className="notice" role="status">
          <span>{notice.text}</span>
          {notice.undo && (
            <button type="button" onClick={notice.undo}>
              Undo
            </button>
          )}
          {notice.action && (
            <button type="button" onClick={notice.action.run}>
              {notice.action.label}
            </button>
          )}
          <button type="button" className="icon" aria-label="Close message" onClick={() => setNotice(null)}>
            <Icon name="remove" />
          </button>
        </div>
      )}
      {dropping && (
        <div
          className={`drop ${dropping}`}
          style={dropping === "overlays" && widths.right ? { width: widths.right } : undefined}
        >
          <p>
            {dropping === "overlays" ? "Drop overlay videos" : "Drop songs or a photo"}
            {hustle && !home && dropping === "files" && <small>For overlay videos, drop them on the right side</small>}
          </p>
        </div>
      )}
      {home && (
        <Home
          projects={projects}
          renaming={renaming}
          onCreate={() => void createProject()}
          onOpen={(id) => openTemplate(id)}
          onMenu={(id, x, y) => setMenu({ id, x, y })}
          onRename={renameById}
          onDelete={deleteById}
          onClose={() => setHome(false)}
        />
      )}
      {menu && <ContextMenu x={menu.x} y={menu.y} items={menuItems(menu.id)} onClose={closeMenu} />}
      {details && <DetailsDialog rows={exportFacts()} onClose={() => setDetails(false)} />}
      {uploading && (
        <UploadDialog
          template={nameOf(slot)}
          onAdd={(added) => {
            for (const song of added) void storage.saveSong(song);
            // Your first own songs replace the demo songs.
            setSongs((current) => [...current.filter((s) => !s.id.startsWith("demo-")), ...added]);
          }}
          onClose={() => setUploading(false)}
        />
      )}
      {exporting && exportScene && (
        <ExportDialog
          key={exportTurn}
          scene={exportScene}
          clip={clip}
          covering={thumbnail}
          onCover={() => setThumbnail(true)}
          background={exportBack}
          onBackground={() => {
            setExportBack(true);
            setHome(true);
          }}
          onShow={() => {
            player.pause();
            setExportBack(false);
          }}
          quiet={!home}
          onPhase={onExportPhase}
          onClose={() => {
            setExporting(false);
            setExportBack(false);
          }}
        />
      )}
      {thumbnail && scene && <ThumbnailDialog video={scene} onClose={() => setThumbnail(false)} />}
    </div>
  );
};
