import { useRef } from "react";
import type { Song } from "../types";
import { FPS } from "../video/audio";

export type AudioChange = Partial<Pick<Song, "volume" | "fadeIn" | "fadeOut">>;

/** One setting as in a video editor: its name above, a slider and a number box with its unit. */
const Row = (props: {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  onStart: () => void;
  onChange: (v: number) => void;
}) => {
  const fit = (v: number) => Math.min(props.max, Math.max(props.min, Math.round(v / props.step) * props.step));
  const filled = `${((props.value - props.min) / Math.max(0.0001, props.max - props.min)) * 100}%`;
  const shown = props.value.toFixed(1);
  return (
    <div className="ap-row">
      <label htmlFor={props.id}>{props.label}</label>
      <div className="ap-controls">
        <input
          id={props.id}
          type="range"
          min={props.min}
          max={props.max}
          step={props.step}
          value={props.value}
          style={{ "--filled": filled } as React.CSSProperties}
          onPointerDown={props.onStart}
          onKeyDown={props.onStart}
          onChange={(event) => props.onChange(fit(Number(event.target.value)))}
          onDoubleClick={() => {
            props.onStart();
            props.onChange(props.min < 0 ? 0 : props.min);
          }}
        />
        <span className="ap-box">
          <input
            type="number"
            aria-label={`${props.label} (${props.unit})`}
            min={props.min}
            max={props.max}
            step={props.step}
            value={shown}
            onFocus={props.onStart}
            onChange={(event) => {
              const v = Number(event.target.value);
              if (event.target.value !== "" && Number.isFinite(v)) props.onChange(fit(v));
            }}
          />
          <i>{props.unit}</i>
        </span>
      </div>
    </div>
  );
};

/**
 * The sound of the song picked on the timeline, as a video editor's audio panel: its volume in
 * decibels and how long it fades in and out. It changes only this song, in this template.
 */
export const AudioPanel = ({
  song,
  onStart,
  onChange,
  onClose,
}: {
  song: Song;
  /** Before a change, so it can be undone. */
  onStart: () => void;
  onChange: (change: AudioChange) => void;
  onClose: () => void;
}) => {
  const length = song.frames / FPS;
  const longest = Math.max(0.1, Math.min(10, Math.floor((length / 2) * 10) / 10));
  const volume = song.volume ?? 0;
  const fadeIn = Math.min(song.fadeIn ?? 0, longest);
  const fadeOut = Math.min(song.fadeOut ?? 0, longest);
  const changed = volume !== 0 || fadeIn > 0 || fadeOut > 0;
  // One undo step for each drag or typed value, not one for each move of the slider.
  const started = useRef(false);
  const start = () => {
    if (started.current) return;
    started.current = true;
    onStart();
    window.addEventListener("pointerup", () => (started.current = false), { once: true });
    setTimeout(() => (started.current = false), 1200);
  };
  return (
    <>
      <div className="selhead">
        <div className="selrow">
          <span className="selicon" aria-hidden="true">
            ♪
          </span>
          <span className="selname ap-title" title={song.title}>
            {song.title}
          </span>
          <button type="button" className="link" onClick={onClose}>
            Back to page
          </button>
        </div>
        <p className="hint small">Audio of the song picked on the timeline. Only this song changes.</p>
      </div>
      <section className="audiopanel" aria-label="Basic audio">
        <header>
          <h3>Basic</h3>
          <button
            type="button"
            className="ap-reset"
            aria-label="Reset volume and fades"
            title="Reset volume and fades"
            disabled={!changed}
            onClick={() => {
              onStart();
              onChange({ volume: undefined, fadeIn: undefined, fadeOut: undefined });
            }}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4h4" />
            </svg>
          </button>
        </header>
        <Row
          id="ap-volume"
          label="Volume"
          value={volume}
          min={-60}
          max={20}
          step={0.1}
          unit="dB"
          onStart={start}
          onChange={(v) => onChange({ volume: v === 0 ? undefined : v })}
        />
        <Row
          id="ap-fadein"
          label="Fade in"
          value={fadeIn}
          min={0}
          max={longest}
          step={0.1}
          unit="s"
          onStart={start}
          onChange={(v) => onChange({ fadeIn: v || undefined })}
        />
        <Row
          id="ap-fadeout"
          label="Fade out"
          value={fadeOut}
          min={0}
          max={longest}
          step={0.1}
          unit="s"
          onStart={start}
          onChange={(v) => onChange({ fadeOut: v || undefined })}
        />
        <p className="hint small">Double-click a slider to set it back. −60 dB is silent.</p>
      </section>
    </>
  );
};
