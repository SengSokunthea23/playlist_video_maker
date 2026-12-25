import { useEffect, useMemo, useRef } from "react";
import type { Song } from "../types";
import { type Clip, SHORT_MAX, SHORT_MIN, type Short, liveliestStart, loudness } from "../utils/short";
import { FPS, clock } from "../video/audio";
import { Slider } from "./controls";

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
    const bars = 120;
    for (let i = 0; i < bars; i++) {
      const a = Math.floor((i / bars) * loud.length);
      const b = Math.max(a + 1, Math.floor(((i + 1) / bars) * loud.length));
      let sum = 0;
      for (let f = a; f < b; f++) sum += loud[f] ?? 0;
      const tall = Math.max(4, Math.min(1, (sum / (b - a)) * 1.7) * (height - 16));
      const middle = (a + b) / 2;
      ctx.fillStyle = middle >= start && middle <= start + length ? colour : "#4d7583";
      ctx.fillRect((i / bars) * width + 1, (height - tall) / 2, width / bars - 2, tall);
    }
    ctx.strokeStyle = "#eef6f7";
    ctx.lineWidth = 3;
    ctx.strokeRect(
      (start / loud.length) * width + 1.5,
      1.5,
      Math.max(6, (length / loud.length) * width - 3),
      height - 3,
    );
    if (here >= 0 && here < loud.length) {
      ctx.fillStyle = "#fff";
      ctx.fillRect((here / loud.length) * width - 1, 0, 2, height);
    }
  }, [loud, start, length, colour, here]);

  const change = (part: Partial<Short>) => onChange({ ...short, ...part });
  const longest = Math.min(SHORT_MAX, song.frames / FPS);
  const time = (frames: number) => clock(Math.floor(frames / FPS));

  return (
    <>
      <p className="hint short">
        A TikTok or Shorts video from one part of one song, always under 2 minutes. Without a choice it is the first
        song.
      </p>
      <label className="field" htmlFor="short-song">
        <span>Song</span>
        <select
          id="short-song"
          value={clip.index === 0 ? "" : song.id}
          onChange={(event) => change({ songId: event.target.value || null, start: 0 })}
        >
          {songs.map((s, i) => (
            <option key={s.id} value={i === 0 ? "" : s.id}>
              {i + 1}. {s.title}
            </option>
          ))}
        </select>
      </label>
      <div className="field">
        <span>
          Part: {time(start)} – {time(start + length)} ({Math.round(length / FPS)} seconds)
        </span>
        <canvas
          ref={wave}
          className="wave"
          width={720}
          height={128}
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
      </div>
      <Slider
        id="short-start"
        label="Start (or drag the frame above)"
        min={0}
        max={Math.max(0.01, (song.frames - length) / FPS)}
        value={start / FPS}
        onChange={(value) => change({ start: value })}
      />
      <Slider
        id="short-length"
        label="Length"
        min={Math.min(SHORT_MIN, longest)}
        max={longest}
        value={length / FPS}
        onChange={(seconds) => change({ seconds })}
      />
      <div className="chips">
        {LENGTHS.filter((seconds) => seconds <= longest).map((seconds) => (
          <button key={seconds} type="button" onClick={() => change({ seconds })}>
            {seconds < 60 ? `${seconds}s` : clock(seconds)}
          </button>
        ))}
      </div>
      <div className="chips">
        <button type="button" className="main" onClick={onPlay}>
          Play this part
        </button>
        <button type="button" onClick={() => change({ start: liveliestStart(song, length) })}>
          Find liveliest part
        </button>
        <button
          type="button"
          disabled={here < 0 || here >= song.frames}
          onClick={() => change({ start: Math.max(0, here) / FPS })}
        >
          Start at playhead
        </button>
      </div>
    </>
  );
};
