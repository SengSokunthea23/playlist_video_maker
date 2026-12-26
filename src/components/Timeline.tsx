import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Song, TrackLayer } from "../types";
import { BANDS, FPS, clock } from "../video/audio";

/** One layer's track: its clip, in seconds of the whole video, and how long it takes to come in and go out. */
export type Track = {
  id: TrackLayer;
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
  onPick?: (id: TrackLayer) => void;
  /** A clip moved or trimmed, in seconds. */
  onClip?: (id: TrackLayer, start: number, end: number) => void;
  onToggle?: (id: TrackLayer) => void;
};

const MAX_ZOOM = 24;
/** Seconds moved by one notch of the mouse wheel. */
const WHEEL_STEP = 5;
/** Width of the track names on the left, in px; the same as --label in the styles. */
const LABEL = 132;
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
}: {
  song: Song;
  n: number;
  now: boolean;
  colour: string;
  grow: number;
}) => {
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
      className={`${now ? "now" : ""}${narrow ? " narrow" : ""}`.trim() || undefined}
      style={{ flexGrow: grow, ...(now ? { background: colour } : {}) }}
    >
      <canvas ref={ref} className="tl-wave" aria-hidden="true" />
      <span>{narrow ? n : song.title}</span>
    </i>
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
}: Props) => {
  const view = useRef<HTMLDivElement>(null);
  const lane = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const clipDrag = useRef<{
    id: TrackLayer;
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
        {tracks.length > 0 && <span className="tl-hint">Drag a clip to move it, or its ends to trim it</span>}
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

          {tracks.map((t, i) => {
            const span = Math.max(0.001, t.end - t.start);
            return (
              <div key={t.id} className={`tl-row${t.hidden ? " off" : ""}${picked === t.id ? " picked" : ""}`}>
                <div className="tl-label">
                  <button type="button" className="tl-name" onClick={() => onPick?.(t.id)}>
                    <i style={{ background: t.colour }} />
                    <b>V{tracks.length - i}</b>
                    <span>{t.name}</span>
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
                      clipDrag.current = { id: t.id, mode, x: event.clientX, start: t.start, end: t.end, moved: false };
                    }}
                    onPointerMove={(event) => {
                      const d = clipDrag.current;
                      if (!d || d.id !== t.id) return;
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
                      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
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

          <div className="tl-row tl-audio">
            <div className="tl-label">
              <span className="tl-name">
                <i className="audio" />
                <b>A1</b>
                <span>Songs</span>
              </span>
            </div>
            <div className="tl-lane" {...scrub}>
              <div className="tl-songs">
                {songs.map((song, i) => (
                  <SongBlock
                    key={song.id}
                    song={song}
                    n={i + 1}
                    now={i === current}
                    colour={colour}
                    grow={warp ? warp.width[i] : song.frames}
                  />
                ))}
              </div>
            </div>
          </div>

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
