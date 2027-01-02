export type Layout = "landscape" | "portrait";

/** Everything a template remembers: the look, not the songs or the words. */
/**
 * The background as its own layer: scaled (%), moved (design px), turned (degrees) and blurred
 * (px; −1 lets it choose: the photo blurred as before, an own picture sharp).
 */
export type BackFit = {
  scale: number;
  scaleY?: number;
  uniform?: boolean;
  x: number;
  y: number;
  rotate: number;
  blur?: number;
};

/**
 * A picture as a fill of the Play Card panel, as a design tool's image fill: covering it (fill),
 * shown whole (fit) or repeated as a pattern (tile).
 */
export type PanelImage = {
  mode: "fill" | "fit" | "tile";
  /** Tiles: in rows and columns (grid), or every other row or column moved by half (brick). */
  tile?: "grid" | "brick";
  /** Brick tiles: rows moved along (h) or columns moved down (v). */
  direction?: "h" | "v";
  /** Width of one tile, in % of the panel's width. */
  scale?: number;
  /** Space between tiles, in % of a tile. */
  spacingX?: number;
  spacingY?: number;
  /** Where the picture, or the first tile, sits: 0 left / top, 0.5 middle, 1 right / bottom. */
  alignX?: number;
  alignY?: number;
  opacity?: number;
  blend?: "source-over" | "overlay" | "soft-light" | "screen" | "multiply" | "color-dodge" | "luminosity";
};

/** Phonk: an effect on its background. */
export type PhonkEffect = "halftone" | "quake" | "warp" | "tear" | "zigzag";
/** Phonk: an effect on its cover. */
export type PhonkCoverEffect = "bounce" | "flash" | "negative" | "chaos" | "tension" | "vhs";

export type Look = {
  /** Play Card: a picture filling, or repeated over, the panel behind the song list. */
  panelImage?: PanelImage;
  /** Play Card: how its background sits, when it is moved, scaled, turned or blurred. */
  back?: BackFit;
  theme: ThemeId;
  accent: string; // used when theme is "custom"
  panel: "glass" | "solid" | "clear";
  /** Play Card 16:9: how strong the glass of the panel and of the playing row is, 0–1. Without it: 0.5. */
  panelGlass?: number;
  rowGlass?: number;
  /**
   * "peaks": thin bars rising from a dotted line, bass on the left.
   * "glow": needles of light pointed at both ends, drawing a soft wave, with a haze behind.
   */
  spectrum: "bars" | "wave" | "dots" | "peaks" | "glow";
  side: "left" | "right";
  khmerFont: "kantumruy" | "noto";
  /** Floating lights on or off; how they look is in `motion`. */
  dust: boolean;
  /** How the floating lights look and move. Without it: MOTION. */
  motion?: Partial<Motion>;
  /** How the background moves. Without it: it stays still. */
  camera?: Partial<Camera>;
  dim: number;
  /** Which layout draws the video. Without it: the classic one. */
  design?:
    "classic" | "card" | "poster" | "cover" | "sthea" | "play" | "focus" | "glass" | "phonk" | "beast" | "hustle";
  /**
   * A duplicated template: the key its songs, photo, look and words are kept under, so it changes
   * independently of the template it was copied from. Without it, the key is the design.
   */
  slot?: string;
  /** Play Card only: fonts and spacing of the text, as in a design tool. Without it: PLAY_TYPE. */
  type?: Typography;
  /** Play Card only: the effects of each layer, as in a design tool. A layer not here uses PLAY_EFFECTS. */
  effects?: Partial<Record<EffectLayer, Effect[]>>;
  /** Play Card and Focus List 16:9: layers hidden with the eye in the layers panel. */
  hidden?: PlayLayer[];
  /** Floating lights only inside, or only outside, one of your shapes. */
  motionMask?: MotionMask;
  /** Layers and groups of the template locked in the layers panel, by their ids: not picked or dragged in the preview. */
  locked?: string[];
  /** Play Card 16:9: how the photo card and the panel are laid out. */
  auto?: Partial<AutoLayout>;
  /** Glass List: the glass panel hugs its song cards, with this padding around them and gap between them. */
  stack?: { pad?: number; gap?: number };
  /** Glass List: colours (#rrggbb) and opacities (0–1) of the glass panel, the song cards and the song playing's card. */
  glassColors?: GlassColors;
  /** Glass List: a gradient in place of the solid colour of the panel, the cards or the playing card. */
  glassGradients?: Partial<Record<"panel" | "edge" | "card" | "playing" | "progress" | "bars", Gradient>>;
  /** Play Card 16:9: each layer's clip on the timeline; a layer without one is there all along. */
  timeline?: Partial<Record<TrackLayer, LayerClip>>;
  /** Rectangles, text, pictures and other shapes you put on the video yourself, back to front. */
  elements?: DesignElement[];
  /** Play Card 16:9 only: the gradient laid over the picture behind the playing song. Without it: BAND_FILL. */
  bandFill?: Gradient;
  /**
   * Phonk, on the hits of the music: how far the card jumps, how strong the effects are (0–1.5) and
   * which are on, for the background (`power`, `effects`) and for the cover (`coverPower`, `cover`).
   */
  phonk?: {
    jump?: number;
    power?: number;
    effects?: PhonkEffect[];
    /** How much the background moves softly with the notes (guitar, piano, voice) between the hits, 0–1.5. */
    sway?: number;
    coverPower?: number;
    cover?: PhonkCoverEffect[];
    /** How far the squares of light burst out on a hit, 0–1.5. */
    lights?: number;
    /** Its layers, front first, when moved in Layers. Without it: PHONK_ORDER. */
    order?: PhonkPart[];
  };
  /** Beast: how much it moves and shines (0–1.5), its cut-out figure and its layers. Without them: BEAST. */
  beast?: {
    /** Small moves all the time and on guitar, piano and voice. */
    sway?: number;
    /** The figure coming at the viewer on the bass. */
    hits?: number;
    /** Which effects come with the bass. Without it: all of them. */
    effects?: BeastEffect[];
    /** Light of the glow and the eyes on the bass. */
    glow?: number;
    /** How much dust. */
    dust?: number;
    /** How much of a picture's plain background is taken away, 0–1. */
    cut?: number;
    /** The figure in black and white. */
    mono?: boolean;
    /** 16:9: room in the middle of the title for the head, in design pixels. */
    gap?: number;
    /** Its layers, front first, when moved in Layers. Without it: BEAST_ORDER. */
    order?: BeastPart[];
  };
  /** Hustle: its background moods, effects, button, cut-out and waveform. Without them: HUSTLE. */
  hustle?: {
    mood?: boolean;
    /** How far the background goes from as it is, 0–1. */
    strength?: number;
    /** Seconds of one loop (2–8), and when in the video the first one starts. */
    loop?: number;
    start?: number;
    /** #rrggbb: the flash's midtones and its highlights. */
    pink?: string;
    yellow?: string;
    /** How dark the dark mood is, 0–1. */
    dark?: number;
    /** The cut-out gets darker and lighter with the background. */
    cutLight?: boolean;
    ghosts?: boolean;
    lightning?: boolean;
    vhs?: boolean;
    /** When in the video the tape texture comes in, in seconds. */
    vhsStart?: number;
    cta?: CtaWhen;
    /** The texts of the button's four faces. */
    faces?: string[];
    /** Videos with a black or green background laid over the picture, in the order they are drawn. */
    overlays?: OverlayVideo[];
    /** The cut-out's place and size in 16:9 and in 9:16. */
    cut?: PhotoFrame;
    cutTall?: PhotoFrame;
    /** The waveform's place and size in 16:9 and in 9:16. */
    wave?: Partial<WavePlace>;
    waveTall?: Partial<WavePlace>;
  };
  /** Play Card 9:16 only: an album poster, or one song card. Without it: "album". */
  tall?: "card" | "album";
  /** Cover flow and STHEA AI Song only: background lights that jump with the music. Without it: "strong". */
  lights?: "off" | "soft" | "strong";
};
/** Hustle: a video laid over the picture. Its file is kept under its id. */
export type OverlayVideo = {
  id: string;
  name: string;
  /** All the time in a loop, once with every flash of the background, or once at the start of every song. */
  when: "always" | "flash" | "songs";
  /** Over the cut-out too, not only behind it. */
  front?: boolean;
  /** 0–2: 1 is as in the video. */
  strength: number;
};
/** Hustle: when the button shows: at the start of every song and before the end, only at the start, at both, or never. */
export type CtaWhen = "songs" | "start" | "ends" | "off";
/** Hustle: the middle of the waveform, 0–1 across and down the video, and its size. */
export type WavePlace = { x: number; y: number; size: number };
/** Beast: an effect that comes with the bass. */
export type BeastEffect = "shake" | "lines" | "wave" | "slam" | "beams" | "flash";
/** Beast's layers that can go in front of or behind each other: song name, figure, dust, small line, title. */
export type BeastPart = "list" | "panel" | "eyebrow" | "credit" | "title";
/** Phonk's layers that can go in front of or behind each other. */
export type PhonkPart = "spectrum" | "credit" | "eyebrow" | "cover";
/**
 * How one piece of text looks, named and measured as in a design tool. Sizes are in the
 * 1280 × 720 design's pixels, so the numbers match the design file; the video draws them 1.5 × larger.
 */
export type TextStyle = {
  /** Font family name, as the design tool shows it. Empty, or not installed: the app's own font. */
  font: string;
  size: number;
  /** Line height in % of the size; used where lines follow each other (the song list). */
  lineHeight: number;
  /** Space between letters in % of the size. */
  letterSpacing: number;
  /** Opacity of the outline, 0–1; 0 is no outline. */
  stroke: number;
  /** Outline colour, #rrggbb. Without it: black. */
  strokeColor?: string;
  /** Outline thickness in design pixels. Without it: 1. */
  strokeWidth?: number;
  /** Outline around the letters ("outside") or on their edge ("center"). Without it: "center". */
  strokeAlign?: "outside" | "center";
  /** Font for English letters and numbers; Khmer stays in `font`. Empty: `font` for everything. */
  latinFont?: string;
  /**
   * Glass List title: as wide as the glass panel (true, the default) or the size you set (false).
   * Phonk's texts: made smaller to fit their place (the default), or the size you set (false).
   */
  fit?: boolean;
  /** Glass List and Phonk: the letters' colour, #rrggbb, and opacity 0–1. Without them: white, fully seen. */
  color?: string;
  opacity?: number;
  /** Letter case, as a design tool sets it: as typed, UPPER, lower or Each Word Capitalized. Without it: as the template draws it. */
  case?: TextCase;
};
export type ProgressStyle = "none" | "line" | "fill" | "soft" | "glow";
export type GlassColors = {
  panel?: string;
  panelOpacity?: number;
  /** The glass panel's stroke, inside its edge: light from two corners that fades out. */
  edge?: string;
  edgeOpacity?: number;
  /** How thick the stroke is, in the 1280 × 720 design's pixels. */
  edgeWidth?: number;
  card?: string;
  cardOpacity?: number;
  playing?: string;
  playingOpacity?: number;
  /** The light that fills the song playing as it plays: a gradient (the default) or this solid colour. */
  progress?: string;
  progressOpacity?: number;
  progressSolid?: boolean;
  /** How the progress shows: not at all (the default), a thin line along the bottom of the card, the part played filled, a soft wash, or a travelling glow. */
  progressStyle?: ProgressStyle;
  /** The moving bars on the song playing: a gradient (amber into orange, the default) or this solid colour. */
  bars?: string;
  barsOpacity?: number;
  barsSolid?: boolean;
};
export type TextCase = "none" | "upper" | "lower" | "title";

/** Play Card text: each piece has its own style, like separate text layers. */
export type Typography = {
  title: TextStyle;
  /** "Line below the name". */
  credit: TextStyle;
  list: TextStyle;
  /** Moves the line below the name from its place, in design pixels: + is right and down. */
  creditX: number;
  creditY: number;
  /** Moves the title from its place, in design pixels: + is right and down. */
  titleX?: number;
  titleY?: number;
  /** Moves the whole song list from its place, in design pixels: + is right and down. */
  listX?: number;
  listY?: number;
  /** Phonk and Beast: how far the texts are moved in 9:16, apart from 16:9. */
  tall?: Partial<Record<`${"title" | "credit" | "list"}${"X" | "Y"}`, number>>;
};

/**
 * One effect, as a design tool lists them. Sizes are in the 1280 × 720 design's pixels.
 * - drop:  a shadow outside the layer
 * - inner: a shadow inside the layer, along its edge
 * - blur:  blurs the layer itself (on the panel: blurs what is seen through the glass)
 * - noise: fine grain over the layer; `opacity` is its strength
 * - glass: the layer as a piece of glass: `blur` is its frost, `opacity` its light's intensity,
 *          with the angle, refraction, depth and dispersion below
 */
export type EffectType = "drop" | "inner" | "blur" | "noise" | "glass";
export type Effect = {
  type: EffectType;
  visible: boolean;
  x: number;
  y: number;
  blur: number;
  /** #rrggbb */
  color: string;
  /** 0–1 */
  opacity: number;
  /** Glass: where the light comes from, in degrees: 0 from the right, 90 from above. */
  angle?: number;
  /** Glass: how much its edge bends what is behind it, 0–100. */
  refraction?: number;
  /** Glass: how thick its edge is, in design px. */
  depth?: number;
  /** Glass: rainbow fringes along its edge, 0–100. */
  dispersion?: number;
  /** Glass: how far the light spreads along its edge, 0–100. */
  splay?: number;
};
/**
 * The Play Card's two cards laid out as a design tool's auto layout: side by side in a frame that
 * fills the video, with room round it (padding) and between them (gap). Sizes in design pixels.
 */
export type AutoLayout = {
  /** "row": the photo card on the left; "reverse": the panel on the left. */
  direction: "row" | "reverse";
  gap: number;
  padX: number;
  padY: number;
  /** The photo card's width; the panel fills the rest. */
  photo: number;
};
/** Something you draw on the video yourself, with the toolbar over the preview. */
export type ElementKind = "rect" | "ellipse" | "line" | "polygon" | "star" | "text" | "image";
export type BlendMode =
  "lighten" | "screen" | "darken" | "overlay" | "hard-light" | "soft-light" | "color-burn" | "color-dodge" | "multiply";
export type DesignElement = {
  id: string;
  kind: ElementKind;
  name: string;
  /** Drawn only in this shape of video. */
  layout: Layout;
  /** Place and size in design pixels: 1280 × 720 for 16:9, 720 × 1280 for 9:16. A line is `w` long. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Degrees, clockwise, round the middle. */
  rotation: number;
  /** #rrggbb and 0–1. */
  fill: string;
  fillOpacity: number;
  stroke: string;
  strokeOpacity: number;
  strokeWidth: number;
  /** Corner radius of a rectangle or picture. */
  radius: number;
  opacity: number;
  /** How it mixes with what is under it, as a video editor's blend mode. Without it: over it. */
  blend?: BlendMode;
  hidden?: boolean;
  /** Locked, as in a design tool: it cannot be picked, moved or resized in the preview. */
  locked?: boolean;
  /** Text: its words, size in design pixels, weight and alignment. */
  text?: string;
  size?: number;
  bold?: boolean;
  align?: "left" | "center" | "right";
  effects?: Effect[];
  /** A shape filled with a gradient in place of its one colour, as a design tool's gradient fill. */
  gradient?: Gradient;
  /** Drawn over the background but under the template's words and list, not on top of everything. */
  behind?: boolean;
  /** A picture that comes with the app (a path under public/), shown until you replace it. */
  src?: string;
  /** Its clip on the timeline: when it is on screen and how it comes and goes. Without it: all along. */
  clip?: LayerClip;
};

/** How a layer comes in or goes out on the timeline. */
export type ClipMotion = "none" | "fade" | "up" | "down" | "left" | "right" | "zoom";
/** Hustle's own layers, besides those it shares with the other templates. */
export type HustleLayer = "overlay" | "mood" | "ghosts" | "lightning" | "vhs" | "cta";
/** The layers of a template that have a track on the timeline. */
export type TrackLayer = "title" | "credit" | "list" | "panel" | "photo" | "spectrum" | "eyebrow" | HustleLayer;
/** A track on the timeline: a template's layer, or an element you drew ("el:" and its id). */
export type TrackId = TrackLayer | `el:${string}`;
/**
 * A layer's clip on the timeline: when it is on screen, in seconds of the whole video, and how it
 * comes in and goes out. `end` null keeps it to the end of the video.
 */
export type LayerClip = { start: number; end: number | null; in: ClipMotion; out: ClipMotion; dur: number };
/** The Play Card layers that can be hidden. */
/** Layers hidden with the eye: Play Card's, and Focus List's handwritten line ("eyebrow"). */
export type PlayLayer =
  "photo" | "spectrum" | "panel" | "title" | "credit" | "list" | "band" | "eyebrow" | "accent" | HustleLayer;
/** The Play Card layers that take effects. */
export type EffectLayer = "photo" | "panel" | "title" | "list";

/** A gradient fill, as a design tool makes them. */
export type GradientType = "linear" | "radial" | "angular" | "diamond";
export type GradientStop = {
  /** Place along the gradient, 0–1. */
  at: number;
  /** #rrggbb */
  color: string;
  /** 0–1 */
  opacity: number;
};
export type Gradient = {
  type: GradientType;
  /** Direction in degrees: 0 runs left to right, 90 top to bottom. Linear and angular only. */
  angle: number;
  stops: GradientStop[];
};

/** Floating lights, as a style and a few settings. */
export type MotionStyle =
  | "dust"
  | "bokeh"
  | "snow"
  | "stars"
  | "fireflies"
  | "rain"
  | "petals"
  | "hearts"
  | "leaves"
  | "embers"
  | "bubbles"
  | "notes";
export type Motion = {
  style: MotionStyle;
  /** How many, 0.2–2 × the usual. */
  amount: number;
  /** How big, 0.5–2 ×. */
  size: number;
  /** How fast, 0.2–3 ×. */
  speed: number;
  /** "own": the style's own colour, pink for petals; "custom": `tint`. */
  colour: "white" | "theme" | "warm" | "own" | "custom";
  /** #rrggbb, for the colour "custom". */
  tint?: string;
  direction: "up" | "down";
  /** Blown to the left (−1) or to the right (1). Without it: straight. */
  wind?: number;
  /** How much they grow and shine on the bass, 0–1. Without it: not at all. */
  beat?: number;
};
/** The background moving slowly, or jumping a little on the bass. */
export type Camera = {
  move: "none" | "zoom" | "side" | "rise" | "float" | "beat";
  /** How far, 0.2–2 × the usual. */
  power: number;
  /** How fast, 0.2–3 ×. */
  speed: number;
};
/**
 * A mask for the floating lights, as in a design tool: a shape you drew, by its id. The lights show
 * only inside it or only outside it, with an edge as soft as `soft` design px. The shape is not drawn.
 */
export type MotionMask = { id: string; mode: "inside" | "outside"; soft: number };

export type ThemeId = "midnight" | "violet" | "rose" | "amber" | "emerald" | "mono" | "custom";

export type Words = {
  title: string;
  subtitle: string;
  eyebrow: string;
  listLabel: string;
  nowPlaying: string;
  spectrumLabel: string;
  qualityLabel: string;
  /** Focus List: the title's second part, in amber after the white `title`. Without it the title's last word is amber. */
  accent?: string;
};

export type PhotoFrame = { x: number; y: number; zoom: number };

export type Settings = {
  layout: Layout;
  look: Look;
  words: Words;
  /** Crop of the shared photo. */
  photo: PhotoFrame;
  /** Crop of each template design’s photo, by design. */
  frames?: Partial<Record<string, PhotoFrame>>;
  /**
   * The look and the words of each template design, kept while another one is in use, so a
   * change to one template never changes another. `look` and `words` are the one in use.
   */
  looks?: Partial<Record<string, Look>>;
  texts?: Partial<Record<string, Words>>;
  /** Duplicated templates, in the order they were made; each draws with the design it was copied from. */
  copies?: TemplateCopy[];
  /** Names you gave templates, by key (a design, or a copy's id). */
  names?: Partial<Record<string, string>>;
};

export type TemplateCopy = { id: string; name: string; design: NonNullable<Look["design"]> };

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
  /**
   * A piece cut from a longer file: `source` names the file it shares with the other pieces (stored
   * once), `start` is where the piece begins in it, in seconds. Without them the song is its whole file.
   */
  source?: string;
  start?: number;
  /** Loudness in decibels, 0 as recorded; −60 is silent. */
  volume?: number;
  /** Seconds the song takes to fade in from silence, and to fade out to it at its end. */
  fadeIn?: number;
  fadeOut?: number;
  /** Whole video frames, so songs always start exactly on a frame. */
  frames: number;
  /** frames × BANDS bytes: height of every spectrum bar. */
  levels: Uint8Array;
};
