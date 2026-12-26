import { useRef, useState } from "react";
import type { Gradient, GradientStop, GradientType } from "../types";
import { HexInput } from "./controls";

const TYPES: [GradientType, string][] = [
  ["linear", "Linear"],
  ["radial", "Radial"],
  ["angular", "Angular"],
  ["diamond", "Diamond"],
];

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const rgba = (hex: string, alpha: number) => {
  const n = parseInt(hex.slice(1, 7), 16) || 0;
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
};
const hex = (n: number) => Math.round(n).toString(16).padStart(2, "0");

/** The gradient's colour and opacity at `at`, for a new stop put there. */
const stopAt = (stops: GradientStop[], at: number): GradientStop => {
  const list = [...stops].sort((a, b) => a.at - b.at);
  const after = list.findIndex((s) => s.at >= at);
  const a = list[Math.max(0, after < 0 ? list.length - 1 : after - 1)];
  const b = list[after < 0 ? list.length - 1 : after];
  const k = b.at > a.at ? clamp01((at - a.at) / (b.at - a.at)) : 0;
  const mix = (i: number) =>
    parseInt(a.color.slice(i, i + 2), 16) * (1 - k) + parseInt(b.color.slice(i, i + 2), 16) * k;
  return { at, color: `#${hex(mix(1))}${hex(mix(3))}${hex(mix(5))}`, opacity: a.opacity + (b.opacity - a.opacity) * k };
};

/** A small number box with a unit, as in the stop rows of a design tool. */
const Percent = (props: { label: string; value: number; onChange: (v: number) => void }) => (
  <label className="percent">
    <input
      type="number"
      aria-label={props.label}
      min={0}
      max={100}
      value={Math.round(props.value * 100)}
      onChange={(event) => {
        const v = Number(event.target.value);
        if (event.target.value !== "" && Number.isFinite(v)) props.onChange(clamp01(v / 100));
      }}
    />
    <i>%</i>
  </label>
);

/**
 * A gradient fill editor, as in a design tool: the type, flip and rotate; a bar with a handle for
 * each stop (drag to move, click the bar to add one); and a row per stop with its place, colour
 * and opacity.
 */
export const GradientEditor = ({
  id,
  value,
  onChange,
}: {
  id: string;
  value: Gradient;
  onChange: (g: Gradient) => void;
}) => {
  const [selected, setSelected] = useState(0);
  const bar = useRef<HTMLDivElement>(null);
  const dragging = useRef<number | null>(null);
  const { stops } = value;
  const set = (part: Partial<Gradient>) => onChange({ ...value, ...part });
  const setStop = (i: number, part: Partial<GradientStop>) =>
    set({ stops: stops.map((s, k) => (k === i ? { ...s, ...part } : s)) });
  const atOf = (clientX: number) => {
    const rect = bar.current!.getBoundingClientRect();
    return clamp01((clientX - rect.left) / rect.width);
  };
  const add = (at: number) => {
    set({ stops: [...stops, stopAt(stops, at)] });
    setSelected(stops.length);
  };
  const remove = (i: number) => {
    if (stops.length <= 2) return;
    set({ stops: stops.filter((_, k) => k !== i) });
    setSelected((n) => (n >= i ? Math.max(0, n - 1) : n));
  };
  const preview = `linear-gradient(90deg, ${[...stops]
    .sort((a, b) => a.at - b.at)
    .map((s) => `${rgba(s.color, s.opacity)} ${s.at * 100}%`)
    .join(", ")})`;
  const angled = value.type === "linear" || value.type === "angular";

  return (
    <div className="gradient">
      <div className="gradient-head">
        <select
          id={`${id}-type`}
          aria-label="Gradient type"
          value={value.type}
          onChange={(e) => set({ type: e.target.value as GradientType })}
        >
          {TYPES.map(([type, name]) => (
            <option key={type} value={type}>
              {name}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="icon"
          title="Flip"
          aria-label="Flip the gradient"
          onClick={() => set({ stops: stops.map((s) => ({ ...s, at: 1 - s.at })) })}
        >
          ⇄
        </button>
        <button
          type="button"
          className="icon"
          title="Rotate 90°"
          aria-label="Rotate the gradient 90 degrees"
          disabled={!angled}
          onClick={() => set({ angle: (value.angle + 90) % 360 })}
        >
          ↻
        </button>
      </div>

      <div
        className="gradient-bar"
        ref={bar}
        title="Click to add a stop"
        onPointerDown={(event) => {
          if (event.target === event.currentTarget || (event.target as HTMLElement).classList.contains("fill"))
            add(atOf(event.clientX));
        }}
      >
        <div className="fill" style={{ background: preview }} />
        {stops.map((s, i) => (
          <button
            key={i}
            type="button"
            className={`stop${i === selected ? " on" : ""}`}
            style={{ left: `${s.at * 100}%` }}
            aria-label={`Stop ${i + 1}, at ${Math.round(s.at * 100)}%. Arrow keys move it.`}
            onPointerDown={(event) => {
              event.stopPropagation();
              event.currentTarget.setPointerCapture(event.pointerId);
              dragging.current = i;
              setSelected(i);
            }}
            onPointerMove={(event) => {
              if (dragging.current === i) setStop(i, { at: atOf(event.clientX) });
            }}
            onPointerUp={() => (dragging.current = null)}
            onPointerCancel={() => (dragging.current = null)}
            onKeyDown={(event) => {
              const step = event.shiftKey ? 0.1 : 0.01;
              if (event.key === "ArrowLeft") setStop(i, { at: clamp01(s.at - step) });
              if (event.key === "ArrowRight") setStop(i, { at: clamp01(s.at + step) });
              if (event.key === "Delete" || event.key === "Backspace") remove(i);
            }}
          >
            <i style={{ "--c": rgba(s.color, s.opacity) } as React.CSSProperties} />
          </button>
        ))}
      </div>

      {angled && (
        <label className="angle">
          <span>Angle</span>
          <input
            type="number"
            aria-label="Angle"
            min={0}
            max={360}
            value={Math.round(value.angle)}
            onChange={(event) => {
              const v = Number(event.target.value);
              if (event.target.value !== "" && Number.isFinite(v)) set({ angle: ((v % 360) + 360) % 360 });
            }}
          />
          <i>°</i>
        </label>
      )}

      <div className="subhead">
        <span>Stops</span>
        <button type="button" className="icon" aria-label="Add a stop" title="Add a stop" onClick={() => add(0.5)}>
          +
        </button>
      </div>
      <div className="stoprows">
        {stops.map((s, i) => (
          <div
            key={i}
            className={`stoprow${i === selected ? " on" : ""}`}
            onFocusCapture={() => setSelected(i)}
            onPointerDown={() => setSelected(i)}
          >
            <Percent label={`Place of stop ${i + 1}`} value={s.at} onChange={(at) => setStop(i, { at })} />
            <span className="swatch">
              <label className="chip picker" title="Pick a colour">
                <i style={{ "--c": rgba(s.color, s.opacity) } as React.CSSProperties} />
                <input
                  type="color"
                  aria-label={`Colour of stop ${i + 1}`}
                  value={s.color}
                  onChange={(event) => setStop(i, { color: event.target.value })}
                />
              </label>
              <HexInput
                id={`${id}-colour-${i}`}
                label={`Colour code of stop ${i + 1}`}
                value={s.color}
                onChange={(color) => setStop(i, { color })}
              />
            </span>
            <Percent
              label={`Opacity of stop ${i + 1}`}
              value={s.opacity}
              onChange={(opacity) => setStop(i, { opacity })}
            />
            <button
              type="button"
              className="icon"
              aria-label={`Remove stop ${i + 1}`}
              title={stops.length <= 2 ? "A gradient needs two stops" : "Remove"}
              disabled={stops.length <= 2}
              onClick={() => remove(i)}
            >
              −
            </button>
          </div>
        ))}
      </div>
    </div>
  );
};
