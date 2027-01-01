import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Song, TrackId } from "../types";
import { BANDS, FPS, clock } from "../video/audio";

/** One layer's track: its clip, in seconds of the whole video, and how long it takes to come in and go out. */
export type Track = {
  id: TrackId;
  name: string;
  colour: string;
  start: number;
  end: number;
  fadeIn: number;
  fadeOut: number;
  hidden: boolean;
};

type Props = {
  songs: Song[];
  current: number;
  colour: string;
  position: number;
  total: number;
  playing: boolean;
  onSeek: (frame: number) => void;
  /** Shown at the left of the bar above the tracks: the play button and the time. */
  lead?: React.ReactNode;
  tracks?: Track[];
  picked?: string | null;
  onPick?: (id: TrackId) => void;
  /** A clip moved or trimmed, in seconds. */
  onClip?: (id: TrackId, start: number, end: number) => void;
  onToggle?: (id: TrackId) => void;
  /** Cuts the song under the playhead in two there. */
  onCut?: () => void;
  /** Undo and redo of the songs and the style, and whether there is anything to undo or redo. */
  onUndo?: () => void;
  onRedo?: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
  /** A song named on its block (double-click). */
  onRename?: (id: string, title: string) => void;
  /** Takes away the part of the song under the playhead before it (left) or after it (right). */
  onTrim?: (side: "left" | "right") => void;
  /** The song picked on the audio track, and picking one; Delete takes it away. */
  selected?: string | null;
  onSelect?: (id: string | null) => void;
  onDelete?: () => void;
};

/** The two arrows that take a change back and make it again. */
export const UndoRedo = ({
  canUndo,
  canRedo,
  onUndo,
  onRedo,
}: {
  canUndo: boolean;
  canRedo: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
}) => (
  <div className="tl-history" role="group" aria-label="Undo and redo">
    <button type="button" title="Undo (Ctrl + Z)" aria-label="Undo" disabled={!canUndo} onClick={onUndo}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M9 14 4 9l5-5" />
        <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
      </svg>
    </button>
    <button type="button" title="Redo (Ctrl + Shift + Z)" aria-label="Redo" disabled={!canRedo} onClick={onRedo}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="m15 14 5-5-5-5" />
        <path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13" />
      </svg>
    </button>
  </div>
);

const MAX_ZOOM = 24;
/** Seconds moved by one notch of the mouse wheel. */
const WHEEL_STEP = 5;
/** Width of the track names on the left, in px; the same as --label in the styles. */
const LABEL = 160;
/** Pointer distance, in px, that grabs the end of a clip, and that snaps to a song or the playhead. */
const EDGE = 8;
const SNAP = 6;
/** Seconds between the ruler's marks: the first that leaves room for about 8 marks across. */
const STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1200];

const pct = (v: number) => `${v * 100}%`;

/** The narrowest a song is drawn on the timeline, in px, so a short one stays easy to see and click. */
const MIN_SONG = 64;

/**
 * Where each moment of the video sits along the tracks (0–1) and back. Every song gets at least
 * `MIN_SONG` px; the others share the rest in proportion to their length. The ruler, the clips and
 * the playhead all use it, so they stay in line with the songs. Null without songs: then time is
 * spread evenly.
 */
const songWarp = (songs: Song[], lanePx: number) => {
  const n = songs.length;
  const span = songs.map((s) => s.frames / FPS);
  const total = span.reduce((a, b) => a + b, 0);
  if (!n || lanePx <= 0 || total <= 0) return null;
  const share = span.map((s) => s / total);
  const min = Math.min(MIN_SONG / lanePx, 1 / n);
  const width = [...share];
  const fixed = new Set<number>();
  for (let k = 0; k <= n; k++) {
    const rest = share.reduce((sum, v, i) => (fixed.has(i) ? sum : sum + v), 0);
    const room = 1 - fixed.size * min;
    let more = false;
    share.forEach((v, i) => {
      if (fixed.has(i)) return;
      width[i] = rest > 0 ? (v / rest) * room : 0;
      if (width[i] < min) {
        fixed.add(i);
        more = true;
      }
    });
    if (!more) break;
  }
  fixed.forEach((i) => (width[i] = min));
  const t: number[] = [];
  const x: number[] = [];
  let ts = 0;
  let xs = 0;
  songs.forEach((_, i) => {
    t.push(ts);
    x.push(xs);
    ts += span[i];
    xs += width[i];
  });
  const unit = (v: number) => Math.min(1, Math.max(0, v));
  return {
    width,
    x: (sec: number) => {
      let i = n - 1;
      while (i > 0 && sec < t[i]) i--;
      return x[i] + unit((sec - t[i]) / Math.max(1e-6, span[i])) * width[i];
    },
    sec: (f: number) => {
      let i = n - 1;
      while (i > 0 && f < x[i]) i--;
      return t[i] + unit((f - x[i]) / Math.max(1e-6, width[i])) * span[i];
    },
  };
};

/** How loud a song is over frames `f0` to `f1`, 0–1: the loudest frame. */
const peakOf = (song: Song, f0: number, f1: number) => {
  let peak = 0;
  for (let f = f0; f < f1 && f < song.frames; f++) {
    let sum = 0;
    for (let b = 0; b < BANDS; b++) sum += song.levels[f * BANDS + b] ?? 0;
    peak = Math.max(peak, sum / BANDS / 255);
  }
  return Math.min(1, peak * 1.6);
};

/**
 * A song on the audio track: its name and its waveform, drawn at the block's real size so a short
 * song gets a fine waveform of its own instead of a squeezed one. Too narrow for its name, it shows
 * its number; the whole name is in its tooltip.
 */
const SongBlock = ({
  song,
  n,
  now,
  colour,
  grow,
  renaming,
  onDone,
  selected,
}: {
  song: Song;
  n: number;
  now: boolean;
  colour: string;
  grow: number;
  /** Its name is being typed in place. */
  renaming?: boolean;
  /** The name typed, or null when it was left as it was. */
  onDone?: (title: string | null) => void;
  /** Picked on the track, as a clip in a video editor. */
  selected?: boolean;
}) => {
  const [draft, setDraft] = useState(song.title);
  /** Keeps the name typed (or not), once: Enter and then leaving the box count as one. */
  const done = useRef(false);
  const finish = (keep: boolean) => {
    if (done.current) return;
    done.current = true;
    onDone?.(keep && draft.trim() && draft !== song.title ? draft.trim() : null);
  };
  useEffect(() => {
    if (renaming) {
      setDraft(song.title);
      done.current = false;
    }
  }, [renaming, song.title]);
  const box = useRef<HTMLElement>(null);
  const ref = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const watch = new ResizeObserver(() => setWidth(el.clientWidth));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !width) return;
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.round(width * dpr));
    const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
    canvas.width = w;
    canvas.height = h;
    const g = canvas.getContext("2d")!;
    g.clearRect(0, 0, w, h);
    g.fillStyle = now ? "rgba(255,255,255,0.85)" : "rgba(255,255,255,0.6)";
    // Thin bars with a gap, as in a video editor; finer when the block is narrow.
    const bar = Math.max(1, Math.round(dpr * (width < 60 ? 1 : 2)));
    const step = bar + Math.max(1, Math.round(dpr));
    const frames = Math.max(1, song.frames);
    for (let x = 0; x < w; x += step) {
      const f0 = Math.floor((x / w) * frames);
      const f1 = Math.max(f0 + 1, Math.floor(((x + step) / w) * frames));
      const tall = Math.max(dpr, peakOf(song, f0, f1) * h * 0.92);
      g.fillRect(x, (h - tall) / 2, bar, tall);
    }
  }, [song, width, now]);
  const narrow = width > 0 && width < 46;
  return (
    <i
      ref={box}
      title={`${n}. ${song.title} · ${clock(song.frames / FPS)}`}
      className={`${now ? "now" : ""}${narrow ? " narrow" : ""}${selected ? " sel" : ""}`.trim() || undefined}
      style={{ flexGrow: grow, ...(now ? { background: colour } : {}) }}
    >
      <canvas ref={ref} className="tl-wave" aria-hidden="true" />
      {renaming ? (
        <input
          className="tl-rename"
          type="text"
          aria-label={`Name of song ${n}`}
          value={draft}
          autoFocus
          onFocus={(event) => event.currentTarget.select()}
          onPointerDown={(event) => event.stopPropagation()}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={() => finish(true)}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key === "Enter") finish(true);
            else if (event.key === "Escape") finish(false);
          }}
        />
      ) : (
        <span>{narrow ? n : song.title}</span>
      )}
    </i>
  );
};

/** Seconds as h:mm:ss.t or mm:ss.t: tenths, to place the playhead closely. */
const exact = (sec: number) => {
  const t = Math.max(0, Math.floor(sec * 10) / 10);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = (t % 60).toFixed(1).padStart(4, "0");
  return `${h ? `${h}:${String(m).padStart(2, "0")}` : String(m).padStart(2, "0")}:${s}`;
};
/** "1:02:03.5", "12:30", "90" or "4.5" as seconds; null when it is not a time. */
const parseTime = (text: string) => {
  const parts = text.trim().replace(",", ".").split(":");
  if (!parts.length || parts.length > 3 || parts.some((p) => !/^\d*(\.\d*)?$/.test(p) || p === "" || p === "."))
    return null;
  return parts.reduce((sum, p) => sum * 60 + Number(p), 0);
};

/**
 * Where the playhead is, as a time you can type, like the timecode of a video editor: type
 * 12:30 (or 1:05:00, or 95) and press Enter to go there. ↑ / ↓ move it one second, Shift ten.
 */
export const TimeField = ({
  seconds,
  total,
  onSeek,
}: {
  seconds: number;
  total: number;
  onSeek: (seconds: number) => void;
}) => {
  const [text, setText] = useState<string | null>(null);
  const [wrong, setWrong] = useState(false);
  const go = (sec: number) => onSeek(Math.max(0, Math.min(total, sec)));
  const commit = () => {
    if (text === null) return;
    const sec = parseTime(text);
    if (sec === null) {
      setWrong(true);
      return;
    }
    go(sec);
    setText(null);
    setWrong(false);
  };
  return (
    <span className="timefield">
      <input
        type="text"
        inputMode="decimal"
        className={wrong ? "wrong" : undefined}
        aria-label="Playhead time: type a time and press Enter"
        title="Type a time (12:30, 1:05:00 or 95) and press Enter. ↑ ↓ move one second, Shift ten."
        value={text ?? exact(seconds)}
        size={exact(total).length}
        onFocus={(event) => {
          setText(exact(seconds));
          requestAnimationFrame(() => event.target.select());
        }}
        onChange={(event) => {
          setText(event.target.value);
          setWrong(false);
        }}
        onBlur={() => {
          setText(null);
          setWrong(false);
        }}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === "Enter") {
            commit();
            if (parseTime(text ?? "") !== null) event.currentTarget.blur();
          } else if (event.key === "Escape") {
            setText(null);
            event.currentTarget.blur();
          } else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
            event.preventDefault();
            const sec = seconds + (event.key === "ArrowUp" ? 1 : -1) * (event.shiftKey ? 10 : 1);
            go(sec);
            setText(exact(Math.max(0, Math.min(total, sec))));
          }
        }}
      />
      <span className="of">/ {clock(total)}</span>
    </span>
  );
};

/**
 * The video as tracks, as in a video editor: a ruler, one track for each layer of the design with
 * its clip, and the songs as an audio track with their waveforms.
 * - click or drag on the ruler or an empty part of a track to move the playhead;
 * - drag a clip to move it, or its ends to trim it; it snaps to the songs and the playhead;
 * - zoomed in, the mouse wheel scrolls along; with the whole video in view it moves the playhead,
 *   5 seconds a notch; Ctrl + wheel (or pinch) zooms in round the pointer, − / + and Fit too.
 * A range input keeps it usable with the keyboard.
 */
export const Timeline = ({
  songs,
  current,
  colour,
  position,
  total,
  playing,
  onSeek,
  lead,
  tracks = [],
  picked,
  onPick,
  onClip,
  onToggle,
  onCut,
  onRename,
  onUndo,
  onRedo,
  canUndo = false,
  canRedo = false,
  onTrim,
  selected = null,
  onSelect,
  onDelete,
}: Props) => {
  /** Clips snap to the songs and the playhead while the magnet is on. */
  const [magnet, setMagnet] = useState(true);
  /** Locked tracks: their clips stay where they are. */
  const [locked, setLocked] = useState<Set<TrackId>>(new Set());
  const toggleLock = (id: TrackId) =>
    setLocked((set) => {
      const next = new Set(set);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  /** The song whose name is being typed on its block. */
  const [renaming, setRenaming] = useState<string | null>(null);
  const view = useRef<HTMLDivElement>(null);
  const lane = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const clipDrag = useRef<{
    id: TrackId;
    mode: "move" | "start" | "end";
    x: number;
    start: number;
    end: number;
    moved: boolean;
  } | null>(null);
  const anchor = useRef<{ at: number; x: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [hover, setHover] = useState<number | null>(null);
  const last = Math.max(1, total - 1);
  const seconds = Math.max(1, total / FPS);
  // The width of the tracks, which sets how much room a short song needs.
  const [laneW, setLaneW] = useState(0);
  useEffect(() => {
    const el = lane.current;
    if (!el) return;
    const watch = new ResizeObserver(() => setLaneW(el.clientWidth));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  const warp = useMemo(() => songWarp(songs, laneW), [songs, laneW]);
  /** Where a moment (in seconds) sits along the tracks, 0–1. */
  const xOf = (sec: number) => (warp ? warp.x(sec) : sec / seconds);
  /** The moment (in seconds) at a point along the tracks, 0–1. */
  const secOf = (f: number) => (warp ? warp.sec(f) : f * seconds);

  const laneRect = () => lane.current!.getBoundingClientRect();
  const frameAt = (clientX: number) => {
    const rect = laneRect();
    const f = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    return Math.max(0, Math.min(last, Math.round(secOf(f) * FPS)));
  };

  /** Zooms keeping the point `at` (0–1 along the video) at `x` px from the left of the visible tracks. */
  const zoomTo = (next: number, at: number, x: number) => {
    anchor.current = { at, x };
    setZoom(Math.min(MAX_ZOOM, Math.max(1, next)));
  };

  useLayoutEffect(() => {
    const el = view.current;
    if (!el || !anchor.current) return;
    el.scrollLeft = anchor.current.at * (el.scrollWidth - LABEL) - anchor.current.x;
    anchor.current = null;
  }, [zoom]);

  // The wheel needs a listener that may cancel scrolling, which React's onWheel cannot do.
  const latest = useRef({ position, last, zoom, onSeek });
  latest.current = { position, last, zoom, onSeek };
  useEffect(() => {
    const el = view.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      const { position, last, zoom, onSeek } = latest.current;
      const rect = el.getBoundingClientRect();
      const x = event.clientX - rect.left - LABEL;
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        const at = (el.scrollLeft + x) / (el.scrollWidth - LABEL);
        zoomTo(zoom * Math.exp(-event.deltaY * 0.0025), at, x);
        return;
      }
      // Shift + wheel or a sideways wheel is left to the browser; over the track names, the wheel
      // scrolls the tracks up and down when there are more than fit.
      if (event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
      if (x < 0) return;
      event.preventDefault();
      // Zoomed in: the wheel scrolls along the timeline.
      if (zoom > 1) {
        el.scrollLeft += event.deltaY * (event.deltaMode === 1 ? 40 : 1);
        return;
      }
      // The whole video is in view: the wheel moves the playhead instead.
      const notches = Math.sign(event.deltaY) * Math.max(1, Math.round(Math.abs(event.deltaY) / 100));
      onSeek(Math.min(last, Math.max(0, position + notches * WHEEL_STEP * FPS)));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  // While playing on a zoomed timeline, keep the playhead in view.
  useEffect(() => {
    const el = view.current;
    if (!el || zoom === 1 || dragging.current || !playing) return;
    const x = xOf(position / FPS) * (el.scrollWidth - LABEL);
    if (x < el.scrollLeft || x > el.scrollLeft + el.clientWidth - LABEL - 24)
      el.scrollLeft = x - (el.clientWidth - LABEL) * 0.2;
  }, [position, last, zoom, playing]);

  const zoomButton = (factor: number) => {
    const el = view.current!;
    const at = xOf(position / FPS);
    const width = el.clientWidth - LABEL;
    const x = Math.min(width, Math.max(0, at * (el.scrollWidth - LABEL) - el.scrollLeft));
    zoomTo(zoom * factor, at, x);
  };

  /** Scrolls a zoomed timeline along while dragging near its sides. */
  const edgeScroll = (clientX: number) => {
    const el = view.current!;
    const rect = el.getBoundingClientRect();
    const left = rect.left + LABEL + 40;
    if (clientX < left) el.scrollLeft -= (left - clientX) * 0.6;
    else if (clientX > rect.right - 40) el.scrollLeft += (clientX - rect.right + 40) * 0.6;
  };

  // Times a clip's ends snap to: the start of each song, the end of the video and the playhead.
  const marks: number[] = [0, seconds, position / FPS];
  songs.reduce((at, s) => {
    marks.push(at / FPS);
    return at + s.frames;
  }, 0);
  const snap = (v: number) => {
    if (!magnet) return Math.round(v * 100) / 100;
    const per = seconds / laneRect().width;
    const near = marks.find((m) => Math.abs(m - v) <= SNAP * per);
    return near ?? Math.round(v * 10) / 10;
  };

  const tick = STEPS.find((s) => s >= seconds / zoom / 8) ?? STEPS[STEPS.length - 1];
  const ticks: number[] = [];
  for (let s = 0; s <= seconds; s += tick) ticks.push(s);

  const scrub = {
    onPointerDown: (event: React.PointerEvent) => {
      if (event.button !== 0 || (event.target as Element).closest(".tl-clip")) return;
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        // A pointer the browser no longer tracks cannot be captured.
      }
      dragging.current = true;
      onSeek(frameAt(event.clientX));
    },
    onPointerMove: (event: React.PointerEvent) => {
      setHover(frameAt(event.clientX));
      if (!dragging.current) return;
      onSeek(frameAt(event.clientX));
      edgeScroll(event.clientX);
    },
    onPointerUp: () => (dragging.current = false),
    onPointerCancel: () => (dragging.current = false),
    onPointerLeave: () => setHover(null),
  };

  return (
    <div className="tl">
      <div className="tl-bar">
        {lead}
        {tracks.length > 0 && songs.length > 0 && (
          <span className="tl-hint">Drag a clip to move it, or its ends to trim it</span>
        )}
        {onUndo && <UndoRedo canUndo={canUndo} canRedo={canRedo} onUndo={onUndo} onRedo={onRedo} />}
        {onCut && (
          <div className="tl-tools" role="group" aria-label="Song tools">
            <button
              type="button"
              className="tl-cut"
              title="Split: cut the song at the playhead into two songs (S)"
              disabled={!songs.length}
              onClick={onCut}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="6" cy="6" r="3" />
                <circle cx="6" cy="18" r="3" />
                <path d="M8.1 8.1 20 20M8.1 15.9 20 4" />
              </svg>
              Cut
            </button>
            {onTrim && (
              <>
                <button
                  type="button"
                  aria-label="Delete left"
                  title="Delete left: take away the part of the song before the playhead (Q)"
                  disabled={!songs.length}
                  onClick={() => onTrim("left")}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M14 4v16M5 7h5v10H5" />
                    <path d="M18 9l3 3-3 3" />
                  </svg>
                </button>
                <button
                  type="button"
                  aria-label="Delete right"
                  title="Delete right: take away the part of the song after the playhead (W)"
                  disabled={!songs.length}
                  onClick={() => onTrim("right")}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M10 4v16M14 7h5v10h-5" />
                    <path d="M6 9l-3 3 3 3" />
                  </svg>
                </button>
              </>
            )}
            {onDelete && (
              <button
                type="button"
                aria-label="Delete song"
                title={
                  selected
                    ? "Delete the picked song (Delete)"
                    : "Click a song on the A1 track to pick it, then delete it"
                }
                disabled={!selected}
                onClick={onDelete}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13M10 11v6M14 11v6" />
                </svg>
              </button>
            )}
          </div>
        )}
        <button
          type="button"
          className={`tl-magnet${magnet ? " on" : ""}`}
          aria-pressed={magnet}
          aria-label="Snap"
          title={magnet ? "Snap is on: clips stick to the songs and the playhead" : "Snap is off"}
          onClick={() => setMagnet((on) => !on)}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M6 4v8a6 6 0 0 0 12 0V4M6 8h4M14 8h4" />
            <path d="M10 4v8a2 2 0 0 0 4 0V4" />
          </svg>
        </button>
        <div className="zoom" role="group" aria-label="Timeline zoom">
          <button
            type="button"
            aria-label="Zoom out"
            title="Zoom out (Ctrl + wheel)"
            disabled={zoom <= 1}
            onClick={() => zoomButton(1 / 1.6)}
          >
            −
          </button>
          <button
            type="button"
            className="fit"
            title="Show the whole video"
            disabled={zoom === 1}
            onClick={() => zoomTo(1, 0, 0)}
          >
            {zoom === 1 ? "Fit" : `${zoom.toFixed(zoom < 10 ? 1 : 0)}×`}
          </button>
          <input
            type="range"
            className="zoomslider"
            aria-label="Zoom"
            min={0}
            max={1000}
            value={Math.round((Math.log(zoom) / Math.log(MAX_ZOOM)) * 1000)}
            onChange={(event) => {
              const el = view.current!;
              const width = el.clientWidth - LABEL;
              const at = xOf(position / FPS);
              const x = Math.min(width, Math.max(0, at * (el.scrollWidth - LABEL) - el.scrollLeft));
              zoomTo(MAX_ZOOM ** (Number(event.target.value) / 1000), at, x);
            }}
          />
          <button
            type="button"
            aria-label="Zoom in"
            title="Zoom in (Ctrl + wheel)"
            disabled={zoom >= MAX_ZOOM}
            onClick={() => zoomButton(1.6)}
          >
            +
          </button>
        </div>
      </div>
      <div className="tl-view" ref={view}>
        <div className="tl-grid" style={{ width: `calc(${LABEL}px + (100% - ${LABEL}px) * ${zoom})` }}>
          <div className="tl-row tl-ruler">
            <div className="tl-label" />
            <div className="tl-lane" ref={lane} {...scrub}>
              {ticks.map((s) => (
                <span key={s} className="tick" style={{ left: pct(xOf(s)) }}>
                  {clock(s)}
                </span>
              ))}
            </div>
          </div>

          {songs.length === 0 && (
            <p className="tl-empty">
              No songs yet. Add songs in the Songs tab, and the layers show here with the length of the video.
            </p>
          )}
          {songs.length > 0 &&
            tracks.map((t, i) => {
              const span = Math.max(0.001, t.end - t.start);
              return (
                <div
                  key={t.id}
                  className={`tl-row${t.hidden ? " off" : ""}${picked === t.id ? " picked" : ""}${locked.has(t.id) ? " locked" : ""}`}
                >
                  <div className="tl-label">
                    <button type="button" className="tl-name" onClick={() => onPick?.(t.id)}>
                      <i style={{ background: t.colour }} />
                      <b>V{tracks.length - i}</b>
                      <span>{t.name}</span>
                    </button>
                    <button
                      type="button"
                      className={`icon tl-lock${locked.has(t.id) ? " on" : ""}`}
                      aria-label={locked.has(t.id) ? `Unlock ${t.name}` : `Lock ${t.name}`}
                      aria-pressed={locked.has(t.id)}
                      title={locked.has(t.id) ? "Locked: its clip cannot be moved" : "Lock the clip in place"}
                      onClick={() => toggleLock(t.id)}
                    >
                      <svg
                        viewBox="0 0 24 24"
                        width="13"
                        height="13"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.7"
                        aria-hidden="true"
                      >
                        <rect x="5" y="11" width="14" height="9" rx="2" />
                        <path d={locked.has(t.id) ? "M8 11V8a4 4 0 0 1 8 0v3" : "M8 11V8a4 4 0 0 1 7.5-2"} />
                      </svg>
                    </button>
                    {onToggle && (
                      <button
                        type="button"
                        className="icon tl-eye"
                        aria-label={t.hidden ? `Show ${t.name}` : `Hide ${t.name}`}
                        aria-pressed={t.hidden}
                        onClick={() => onToggle(t.id)}
                      >
                        <svg
                          viewBox="0 0 24 24"
                          width="14"
                          height="14"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.6"
                          aria-hidden="true"
                        >
                          {t.hidden ? (
                            <path d="M3 9.5c2 2.5 5 4 9 4s7-1.5 9-4M6.5 12.5 5 15M12 13.5V16.5M17.5 12.5 19 15" />
                          ) : (
                            <>
                              <path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6z" />
                              <circle cx="12" cy="12" r="2.6" />
                            </>
                          )}
                        </svg>
                      </button>
                    )}
                  </div>
                  <div className="tl-lane" {...scrub}>
                    <div
                      className="tl-clip"
                      role="button"
                      tabIndex={0}
                      aria-label={`${t.name}: ${clock(t.start)} to ${clock(t.end)}. Arrow keys move it.`}
                      title={`${t.name} · ${clock(t.start)} – ${clock(t.end)}`}
                      style={{ left: pct(xOf(t.start)), width: pct(xOf(t.end) - xOf(t.start)), background: t.colour }}
                      onPointerDown={(event) => {
                        if (event.button !== 0) return;
                        event.stopPropagation();
                        try {
                          event.currentTarget.setPointerCapture(event.pointerId);
                        } catch {
                          // A pointer the browser no longer tracks cannot be captured.
                        }
                        const r = event.currentTarget.getBoundingClientRect();
                        const mode =
                          event.clientX - r.left < EDGE ? "start" : r.right - event.clientX < EDGE ? "end" : "move";
                        clipDrag.current = {
                          id: t.id,
                          mode,
                          x: event.clientX,
                          start: t.start,
                          end: t.end,
                          moved: false,
                        };
                      }}
                      onPointerMove={(event) => {
                        const d = clipDrag.current;
                        if (!d || d.id !== t.id || locked.has(t.id)) return;
                        const dx = event.clientX - d.x;
                        if (!d.moved && Math.abs(dx) < 3) return;
                        d.moved = true;
                        // Moved along the tracks, then back to seconds: short songs are drawn wider.
                        const dxF = dx / laneRect().width;
                        const shift = (v: number) => secOf(Math.min(1, Math.max(0, xOf(v) + dxF)));
                        const len = d.end - d.start;
                        let start = d.start;
                        let end = d.end;
                        if (d.mode === "move") {
                          start = Math.min(seconds - len, Math.max(0, shift(d.start)));
                          // Snaps by whichever end is nearer a mark.
                          const s = snap(start);
                          const e = snap(start + len);
                          start = Math.abs(s - start) <= Math.abs(e - (start + len)) ? s : e - len;
                          start = Math.min(seconds - len, Math.max(0, start));
                          end = start + len;
                        } else if (d.mode === "start") {
                          start = Math.min(d.end - 0.5, Math.max(0, snap(shift(d.start))));
                        } else {
                          end = Math.max(d.start + 0.5, Math.min(seconds, snap(shift(d.end))));
                        }
                        onClip?.(t.id, Math.round(start * 100) / 100, Math.round(end * 100) / 100);
                        edgeScroll(event.clientX);
                      }}
                      onPointerUp={() => {
                        const d = clipDrag.current;
                        clipDrag.current = null;
                        if (d && !d.moved) onPick?.(t.id);
                      }}
                      onPointerCancel={() => (clipDrag.current = null)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          onPick?.(t.id);
                          return;
                        }
                        if ((event.key !== "ArrowLeft" && event.key !== "ArrowRight") || locked.has(t.id)) return;
                        event.preventDefault();
                        const by = (event.shiftKey ? 1 : 0.1) * (event.key === "ArrowLeft" ? -1 : 1);
                        const start = Math.min(seconds - span, Math.max(0, t.start + by));
                        onClip?.(t.id, Math.round(start * 100) / 100, Math.round((start + span) * 100) / 100);
                      }}
                    >
                      {t.fadeIn > 0 && <i className="fade in" style={{ width: pct(Math.min(0.5, t.fadeIn / span)) }} />}
                      {t.fadeOut > 0 && (
                        <i className="fade out" style={{ width: pct(Math.min(0.5, t.fadeOut / span)) }} />
                      )}
                      <span>{t.name}</span>
                    </div>
                  </div>
                </div>
              );
            })}

          {songs.length > 0 && (
            <div className="tl-row tl-audio">
              <div className="tl-label">
                <span className="tl-name">
                  <i className="audio" />
                  <b>A1</b>
                  <span>Songs</span>
                </span>
              </div>
              <div
                className="tl-lane"
                {...scrub}
                onPointerDown={(event) => {
                  scrub.onPointerDown(event);
                  if (event.button !== 0 || !songs.length || !onSelect) return;
                  // Picks the song under the pointer, as clicking a clip does in a video editor.
                  const at = frameAt(event.clientX);
                  let from = 0;
                  const hit = songs.find((s) => (from += s.frames) > at) ?? songs[songs.length - 1];
                  onSelect(hit.id);
                }}
                title={onRename ? "Click a song to pick it; double-click to name it" : undefined}
                onDoubleClick={(event) => {
                  if (!onRename || !songs.length) return;
                  // The song under the pointer: the lane holds the pointer while it is pressed.
                  const at = frameAt(event.clientX);
                  let from = 0;
                  const hit = songs.find((s) => (from += s.frames) > at) ?? songs[songs.length - 1];
                  setRenaming(hit.id);
                }}
              >
                <div className="tl-songs">
                  {songs.map((song, i) => (
                    <SongBlock
                      key={song.id}
                      song={song}
                      n={i + 1}
                      now={i === current}
                      colour={colour}
                      grow={warp ? warp.width[i] : song.frames}
                      renaming={renaming === song.id}
                      selected={selected === song.id}
                      onDone={(title) => {
                        setRenaming(null);
                        if (title) onRename?.(song.id, title);
                      }}
                    />
                  ))}
                </div>
              </div>
            </div>
          )}

          {songs.length > 0 && (
            <div className="tl-over" aria-hidden="true">
              <b className="playhead" style={{ left: pct(xOf(position / FPS)) }} />
              {hover !== null && (
                <>
                  <span className="ghost" style={{ left: pct(xOf(hover / FPS)) }} />
                  <span
                    className={`hovertime${xOf(hover / FPS) > 0.85 ? " flip" : ""}`}
                    style={{ left: pct(xOf(hover / FPS)) }}
                  >
                    {clock(Math.floor(hover / FPS))}
                  </span>
                </>
              )}
            </div>
          )}
        </div>
      </div>
      <input
        id="seek"
        className="tl-seek"
        type="range"
        min={0}
        max={last}
        step={FPS}
        value={position}
        aria-label="Position in the video"
        aria-valuetext={`${clock(position / FPS)} of ${clock(total / FPS)}`}
        onChange={(event) => onSeek(Number(event.target.value))}
      />
    </div>
  );
};
