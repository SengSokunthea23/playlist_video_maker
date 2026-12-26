import { useRef } from "react";
import type { BackFit } from "../types";
import { Group } from "./controls";

export const BACK_FIT: Required<BackFit> = { scale: 100, scaleY: 100, uniform: true, x: 0, y: 0, rotate: 0, blur: -1 };

/** A number box with up and down steps, as in a video editor. */
const Num = (props: {
  label: string;
  sign?: string;
  unit?: string;
  value: number;
  step?: number;
  min?: number;
  max?: number;
  onStart: () => void;
  onChange: (v: number) => void;
}) => {
  const step = props.step ?? 1;
  const fit = (v: number) =>
    Math.min(props.max ?? Infinity, Math.max(props.min ?? -Infinity, Math.round(v / step) * step));
  const by = (n: number) => {
    props.onStart();
    props.onChange(Number(fit(props.value + n * step).toFixed(2)));
  };
  return (
    <span className="bp-num" title={props.label}>
      {props.sign && <b aria-hidden="true">{props.sign}</b>}
      <input
        type="number"
        aria-label={props.label}
        value={Number(props.value.toFixed(2))}
        step={step}
        onFocus={props.onStart}
        onKeyDown={(event) => {
          if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
          event.preventDefault();
          by((event.key === "ArrowUp" ? 1 : -1) * (event.shiftKey ? 10 : 1));
        }}
        onChange={(event) => {
          const v = Number(event.target.value);
          if (event.target.value !== "" && Number.isFinite(v)) props.onChange(fit(v));
        }}
      />
      {props.unit && <i>{props.unit}</i>}
      <span className="bp-steps">
        <button type="button" tabIndex={-1} aria-label={`More ${props.label}`} onClick={() => by(1)}>
          ▴
        </button>
        <button type="button" tabIndex={-1} aria-label={`Less ${props.label}`} onClick={() => by(-1)}>
          ▾
        </button>
      </span>
    </span>
  );
};

/** A slider with its number box beside it. */
const SliderRow = (props: {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  unit: string;
  onStart: () => void;
  onChange: (v: number) => void;
}) => (
  <div className="bp-row">
    <label htmlFor={props.id}>{props.label}</label>
    <div className="bp-line">
      <input
        id={props.id}
        type="range"
        min={props.min}
        max={props.max}
        step={1}
        value={props.value}
        style={{ "--filled": `${((props.value - props.min) / (props.max - props.min)) * 100}%` } as React.CSSProperties}
        onPointerDown={props.onStart}
        onKeyDown={props.onStart}
        onChange={(event) => props.onChange(Number(event.target.value))}
      />
      <Num
        label={props.label}
        unit={props.unit}
        value={props.value}
        min={props.min}
        max={props.max}
        onStart={props.onStart}
        onChange={props.onChange}
      />
    </div>
  </div>
);

const ALIGN: [string, string, (f: Required<BackFit>) => Partial<BackFit>, string][] = [
  ["left", "Align left", (f) => ({ x: (W * (f.scale / 100) - W) / 2 }), "M4 4v16M8 8h10v3H8zM8 13h6v3H8z"],
  ["centre", "Centre across", () => ({ x: 0 }), "M12 4v16M6 8h12v3H6zM8 13h8v3H8z"],
  ["right", "Align right", (f) => ({ x: (W - W * (f.scale / 100)) / 2 }), "M20 4v16M6 8h10v3H6zM10 13h6v3h-6z"],
  ["top", "Align top", (f) => ({ y: (H * (sy(f) / 100) - H) / 2 }), "M4 4h16M8 8v10h3V8zM13 8v6h3V8z"],
  ["middle", "Centre down", () => ({ y: 0 }), "M4 12h16M8 6v12h3V6zM13 8v8h3V8z"],
  ["bottom", "Align bottom", (f) => ({ y: (H - H * (sy(f) / 100)) / 2 }), "M4 20h16M8 6v10h3V6zM13 10v6h3v-6z"],
];
/** The design is 1280 × 720; positions are in its pixels. */
const W = 1280;
const H = 720;
const sy = (f: Required<BackFit>) => (f.uniform ? f.scale : f.scaleY);

/**
 * The background as its own layer, as in a video editor: its own picture, or the photo blurred,
 * moved, scaled and turned on its own. It changes only this template.
 */
export const BackgroundPanel = ({
  fit: own,
  picture,
  photo,
  song,
  onStart,
  onChange,
  onPicture,
}: {
  fit?: BackFit;
  /** The background's own picture, or null when it is the photo, blurred. */
  picture: ImageBitmap | null;
  /** The photo the background shows when it has no picture of its own. */
  photo: ImageBitmap | null;
  /** Editing one song: its own picture and transform, over the template's. */
  song?: { title: string; ownPicture: boolean };
  onStart: () => void;
  onChange: (fit: BackFit | undefined) => void;
  onPicture: (file: File | null) => void;
}) => {
  const f: Required<BackFit> = { ...BACK_FIT, ...own };
  const set = (change: Partial<BackFit>) => onChange({ ...own, ...change } as BackFit);
  const blur = f.blur < 0 ? (picture ? 0 : 40) : f.blur;
  const moved = own !== undefined && JSON.stringify({ ...BACK_FIT, ...own }) !== JSON.stringify(BACK_FIT);
  // One undo step for each drag or typed value.
  const started = useRef(false);
  const start = () => {
    if (started.current) return;
    started.current = true;
    onStart();
    window.addEventListener("pointerup", () => (started.current = false), { once: true });
    setTimeout(() => (started.current = false), 1200);
  };
  const chip = useRef<HTMLCanvasElement | null>(null);
  return (
    <>
      <Group title="Picture">
        <div className="fillrow">
          <canvas
            className="chip"
            width={48}
            height={28}
            aria-hidden="true"
            ref={(el) => {
              chip.current = el;
              const ctx = el?.getContext("2d");
              if (!ctx || !el) return;
              ctx.clearRect(0, 0, el.width, el.height);
              const shown = picture ?? photo;
              if (shown) {
                const z = Math.max(el.width / shown.width, el.height / shown.height);
                ctx.drawImage(
                  shown,
                  (el.width - shown.width * z) / 2,
                  (el.height - shown.height * z) / 2,
                  shown.width * z,
                  shown.height * z,
                );
              } else {
                ctx.fillStyle = "#3a3a3a";
                ctx.fillRect(0, 0, el.width, el.height);
              }
            }}
          />
          <span>
            {song?.ownPicture ? "Song picture" : picture ? "Own picture" : "The photo, blurred"}
            <small>
              {song?.ownPicture
                ? song.title
                : song
                  ? picture
                    ? "Same as all songs"
                    : "Same as the photo card"
                  : picture
                    ? "Background only"
                    : "Same as the photo card"}
            </small>
          </span>
          <label className="button">
            <input
              id="bg-photo"
              type="file"
              accept="image/*"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) onPicture(file);
                event.target.value = "";
              }}
            />
            {song ? (song.ownPicture ? "Replace" : "Own picture") : picture ? "Replace" : "Upload"}
          </label>
          {(song ? song.ownPicture : picture) && (
            <button
              type="button"
              className="icon"
              aria-label="Use the photo again"
              title="Use the photo again"
              onClick={() => onPicture(null)}
            >
              ✕
            </button>
          )}
        </div>
      </Group>
      <section className="backpanel" aria-label="Transform">
        <header>
          <h3>Transform</h3>
          <button
            type="button"
            className="ap-reset"
            aria-label="Reset transform"
            disabled={!moved}
            onClick={() => {
              onStart();
              onChange(undefined);
            }}
            title={song ? "Back to the transform of all songs" : "Reset transform"}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4h4" />
            </svg>
          </button>
        </header>
        <SliderRow
          id="bg-scale"
          label={f.uniform ? "Scale" : "Scale width"}
          value={f.scale}
          min={10}
          max={400}
          unit="%"
          onStart={start}
          onChange={(scale) => set({ scale })}
        />
        {!f.uniform && (
          <SliderRow
            id="bg-scale-y"
            label="Scale height"
            value={f.scaleY}
            min={10}
            max={400}
            unit="%"
            onStart={start}
            onChange={(scaleY) => set({ scaleY })}
          />
        )}
        <label className="bp-toggle">
          <span>Uniform scale</span>
          <input
            type="checkbox"
            role="switch"
            checked={f.uniform}
            onChange={(event) => {
              onStart();
              set({ uniform: event.target.checked, scaleY: f.scale });
            }}
          />
        </label>
        <div className="bp-pair">
          <span className="bp-name">Position</span>
          <Num label="Position X" sign="X" value={f.x} onStart={start} onChange={(x) => set({ x })} />
          <Num label="Position Y" sign="Y" value={f.y} onStart={start} onChange={(y) => set({ y })} />
        </div>
        <div className="bp-pair">
          <span className="bp-name">Rotate</span>
          <Num
            label="Rotate"
            unit="°"
            value={f.rotate}
            step={0.5}
            min={-360}
            max={360}
            onStart={start}
            onChange={(rotate) => set({ rotate })}
          />
          <span
            className="bp-dial"
            role="slider"
            aria-label="Rotate by dragging"
            aria-valuenow={f.rotate}
            tabIndex={0}
            title="Drag round to turn"
            onPointerDown={(event) => {
              const el = event.currentTarget;
              el.setPointerCapture(event.pointerId);
              onStart();
              const box = el.getBoundingClientRect();
              const turn = (e: PointerEvent) => {
                const a =
                  (Math.atan2(e.clientY - (box.top + box.height / 2), e.clientX - (box.left + box.width / 2)) * 180) /
                  Math.PI;
                set({ rotate: Math.round(a + 90) });
              };
              const stop = () => {
                el.removeEventListener("pointermove", turn);
                el.removeEventListener("pointerup", stop);
              };
              el.addEventListener("pointermove", turn);
              el.addEventListener("pointerup", stop);
            }}
          >
            <i style={{ transform: `rotate(${f.rotate}deg)` }} />
          </span>
        </div>
        <div className="bp-align" role="group" aria-label="Align the background">
          {ALIGN.map(([id, name, to, d]) => (
            <button
              key={id}
              type="button"
              aria-label={name}
              title={name}
              onClick={() => {
                onStart();
                set(to(f));
              }}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d={d} />
              </svg>
            </button>
          ))}
        </div>
        <SliderRow
          id="bg-blur"
          label="Blur"
          value={blur}
          min={0}
          max={60}
          unit="px"
          onStart={start}
          onChange={(v) => set({ blur: v })}
        />
      </section>
    </>
  );
};
