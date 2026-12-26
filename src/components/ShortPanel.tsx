import { useEffect, useMemo, useRef } from "react";
import type { Song } from "../types";
import { type Clip, SHORT_MAX, SHORT_MIN, type Short, liveliestStart, loudness } from "../utils/short";
import { FPS, clock } from "../video/audio";
import { Group, Slider } from "./controls";

type Props = {
  songs: Song[];
  short: Short;
  clip: Clip;
  colour: string;
  /** Playback position within the whole video. */
  position: number;
  onChange: (short: Short) => void;
  onPlay: () => void;
};

const LENGTHS = [15, 30, 60, 90, SHORT_MAX];

/** Chooses which part of which song becomes the 9:16 short. */
export const ShortPanel = ({ songs, short, clip, colour, position, onChange, onPlay }: Props) => {
  const wave = useRef<HTMLCanvasElement>(null);
  const grip = useRef<number | null>(null);
  const { song, start, length } = clip;
  const loud = useMemo(() => loudness(song), [song]);
  const here = position - (clip.from - start);

  useEffect(() => {
    const canvas = wave.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d")!;
    const { width, height } = canvas;
    ctx.clearRect(0, 0, width, height);
    const bars = 90;
    const step = width / bars;
    for (let i = 0; i < bars; i++) {
      const a = Math.floor((i / bars) * loud.length);
      const b = Math.max(a + 1, Math.floor(((i + 1) / bars) * loud.length));
      let sum = 0;
      for (let f = a; f < b; f++) sum += loud[f] ?? 0;
      const tall = Math.max(6, Math.min(1, (sum / (b - a)) * 1.7) * (height - 28));
      const middle = (a + b) / 2;
      ctx.fillStyle = middle >= start && middle <= start + length ? colour : "#5a5a5a";
      ctx.beginPath();
      ctx.roundRect(i * step + 2, (height - tall) / 2, step - 4, tall, 3);
      ctx.fill();
    }
    // The chosen part: a light frame with handles at both ends.
    const x = (start / loud.length) * width;
    const w = Math.max(8, (length / loud.length) * width);
    ctx.fillStyle = "#ffffff14";
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(x + 1.5, 1.5, w - 3, height - 3, 10);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#fff";
    for (const edge of [x + 1.5, x + w - 1.5]) {
      ctx.beginPath();
      ctx.roundRect(edge - 4, height / 2 - 16, 8, 32, 4);
      ctx.fill();
    }
    if (here >= 0 && here < loud.length) {
      ctx.fillStyle = "#0d99ff";
      ctx.fillRect((here / loud.length) * width - 1.5, 0, 3, height);
    }
  }, [loud, start, length, colour, here]);

  const change = (part: Partial<Short>) => onChange({ ...short, ...part });
  const longest = Math.min(SHORT_MAX, song.frames / FPS);
  const time = (frames: number) => clock(Math.floor(frames / FPS));
  const seconds = Math.round(length / FPS);
  const presets = LENGTHS.filter((s) => s <= longest);
  const atPlayhead = here >= 0 && here < song.frames;

  return (
    <>
      <p className="hint short">
        A TikTok or Shorts video from one part of one song, always under 2 minutes. Without a choice it is the first
        song.
      </p>

      <Group title="Song">
        <label className="fillrow pick" htmlFor="short-song">
          <span className="chip index" aria-hidden="true">
            {clip.index + 1}
          </span>
          <select
            id="short-song"
            aria-label="Song for the short"
            value={clip.index === 0 ? "" : song.id}
            onChange={(event) => change({ songId: event.target.value || null, start: 0 })}
          >
            {songs.map((s, i) => (
              <option key={s.id} value={i === 0 ? "" : s.id}>
                {i + 1}. {s.title}
              </option>
            ))}
          </select>
          <small>{time(song.frames)}</small>
        </label>
      </Group>

      <Group title="Part">
        <div className="readout" aria-live="polite">
          <span>
            <small>Start</small>
            {time(start)}
          </span>
          <span>
            <small>End</small>
            {time(start + length)}
          </span>
          <span>
            <small>Length</small>
            {seconds}s
          </span>
        </div>
        <div className="wavebox">
          <canvas
            ref={wave}
            className="wave"
            width={720}
            height={160}
            aria-hidden="true"
            onPointerDown={(event) => {
              event.currentTarget.setPointerCapture(event.pointerId);
              const rect = event.currentTarget.getBoundingClientRect();
              const at = ((event.clientX - rect.x) / rect.width) * song.frames;
              const inside = at >= start && at <= start + length;
              grip.current = inside ? at - start : length / 2;
              if (!inside) change({ start: Math.max(0, at - length / 2) / FPS });
            }}
            onPointerMove={(event) => {
              if (grip.current === null) return;
              const rect = event.currentTarget.getBoundingClientRect();
              const at = ((event.clientX - rect.x) / rect.width) * song.frames;
              change({ start: Math.max(0, Math.min(song.frames - length, at - grip.current)) / FPS });
            }}
            onPointerUp={() => (grip.current = null)}
            onPointerCancel={() => (grip.current = null)}
          />
          <div className="ticks" aria-hidden="true">
            <span>00:00</span>
            <span>{time(song.frames / 2)}</span>
            <span>{time(song.frames)}</span>
          </div>
        </div>
        <Slider
          id="short-start"
          label="Start"
          min={0}
          max={Math.max(0.01, (song.frames - length) / FPS)}
          value={start / FPS}
          text={time(start)}
          onChange={(value) => change({ start: value })}
        />
        <Slider
          id="short-length"
          label="Length"
          min={Math.min(SHORT_MIN, longest)}
          max={longest}
          value={length / FPS}
          text={`${seconds}s`}
          onChange={(value) => change({ seconds: value })}
        />
        {presets.length > 0 && (
          <div className="presets" role="group" aria-label="Quick lengths">
            {presets.map((s) => (
              <button key={s} type="button" aria-pressed={seconds === s} onClick={() => change({ seconds: s })}>
                {s < 60 ? `${s}s` : clock(s)}
              </button>
            ))}
          </div>
        )}
        <p className="hint small">Drag the white frame on the wave to move the part.</p>
      </Group>

      <Group title="Preview">
        <button type="button" className="main wide" onClick={onPlay}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M8 5v14l11-7z" />
          </svg>
          Play this part
        </button>
        <div className="pair">
          <button type="button" onClick={() => change({ start: liveliestStart(song, length) })}>
            Liveliest part
          </button>
          <button
            type="button"
            disabled={!atPlayhead}
            title={atPlayhead ? "Start the part where the video is now" : "Play this song first"}
            onClick={() => change({ start: Math.max(0, here) / FPS })}
          >
            Start at playhead
          </button>
        </div>
      </Group>
    </>
  );
};
