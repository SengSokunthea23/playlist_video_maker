import type { BlendMode, DesignElement, Gradient } from "../types";
import { GradientEditor } from "./GradientEditor";
import { EffectsPanel } from "./EffectsPanel";
import { Group, HexInput, NumberField, Options, Slider } from "./controls";

const KIND_NAMES: Record<DesignElement["kind"], string> = {
  rect: "Rectangle",
  ellipse: "Ellipse",
  line: "Line",
  polygon: "Polygon",
  star: "Star",
  text: "Text",
  image: "Image",
};

const BLENDS: [BlendMode | "", string][] = [
  ["", "Default"],
  ["lighten", "Brighten"],
  ["screen", "Screen"],
  ["darken", "Darken"],
  ["overlay", "Overlay"],
  ["hard-light", "Hard light"],
  ["soft-light", "Soft light"],
  ["color-burn", "Color burn"],
  ["color-dodge", "Color dodge"],
  ["multiply", "Multiply"],
];

/** The six align buttons: across (left, middle, right), then down (top, middle, bottom). */
const ALIGNS = [
  ["x", 0, "Align left", "M2 1v14M5 5h9M5 11h6"],
  ["x", 0.5, "Centre across", "M8 1v14M3 5h10M5 11h6"],
  ["x", 1, "Align right", "M14 1v14M2 5h9M5 11h6"],
  ["y", 0, "Align top", "M1 2h14M5 5v9M11 5v6"],
  ["y", 0.5, "Centre down", "M1 8h14M5 3v10M11 5v6"],
  ["y", 1, "Align bottom", "M1 14h14M5 2v9M11 5v6"],
] as const;

/**
 * Place, size and turn as a video editor's Transform: X and Y from the middle of the video, 100%
 * scale reaching its edges, and one click to align, fit or fill.
 */
const Transform = ({
  element: e,
  onChange,
}: {
  element: DesignElement;
  onChange: (change: Partial<DesignElement>) => void;
}) => {
  const [W, H] = e.layout === "portrait" ? [720, 1280] : [1280, 720];
  const round = (v: number) => Math.round(v * 10) / 10;
  const cx = e.x + e.w / 2;
  const cy = e.y + e.h / 2;
  const line = e.kind === "line";
  const scale = Math.max(e.w / W, line ? 0 : e.h / H) * 100;
  /** `k` times as big about its middle, which can move to (x, y). */
  const sized = (k: number, x = cx, y = cy, turn = e.rotation) => {
    const w = Math.max(1, e.w * k);
    const h = line ? e.h : Math.max(1, e.h * k);
    onChange({
      w,
      h,
      x: x - w / 2,
      y: y - h / 2,
      rotation: turn,
      ...(e.kind === "text" ? { size: (e.size ?? 48) * k } : {}),
    });
  };
  // The space it takes when turned, so aligning puts its corners on the edge.
  const a = (e.rotation * Math.PI) / 180;
  const bw = Math.abs(e.w * Math.cos(a)) + Math.abs(e.h * Math.sin(a));
  const bh = Math.abs(e.w * Math.sin(a)) + Math.abs(e.h * Math.cos(a));
  return (
    <Group title="Transform">
      <Slider
        id="el-scale"
        label="Scale"
        min={1}
        max={400}
        value={Math.min(400, Math.max(1, scale))}
        text={`${Math.round(scale)}%`}
        onChange={(v) => sized(v / scale)}
      />
      <div className="pair">
        <NumberField
          id="el-x"
          label="Position X, from the middle"
          icon="X"
          unit="px"
          value={round(cx - W / 2)}
          onChange={(v) => onChange({ x: W / 2 + v - e.w / 2 })}
        />
        <NumberField
          id="el-y"
          label="Position Y, from the middle"
          icon="Y"
          unit="px"
          value={round(cy - H / 2)}
          onChange={(v) => onChange({ y: H / 2 + v - e.h / 2 })}
        />
      </div>
      <Slider
        id="el-rotate"
        label="Rotate"
        min={-180}
        max={180}
        value={Math.min(180, Math.max(-180, e.rotation))}
        text={`${Math.round(e.rotation)}°`}
        onChange={(rotation) => onChange({ rotation: Math.round(rotation) })}
      />
      <div className="alignrow" role="group" aria-label="Align to the video">
        {ALIGNS.map(([axis, at, label, d]) => (
          <button
            key={label}
            type="button"
            className="icon"
            aria-label={label}
            title={label}
            onClick={() =>
              onChange(axis === "x" ? { x: bw / 2 + (W - bw) * at - e.w / 2 } : { y: bh / 2 + (H - bh) * at - e.h / 2 })
            }
          >
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
              <path d={d} fill="none" stroke="currentColor" strokeWidth="1.4" />
            </svg>
          </button>
        ))}
      </div>
      <div className="el-actions">
        <button
          type="button"
          title="As big as fits inside the video"
          onClick={() => sized(Math.min(W / e.w, H / e.h), W / 2, H / 2, 0)}
        >
          Fit
        </button>
        <button
          type="button"
          title="Covers the whole video"
          onClick={() => sized(Math.max(W / e.w, H / e.h), W / 2, H / 2, 0)}
        >
          Fill
        </button>
        <button
          type="button"
          title="Back to the middle"
          onClick={() => onChange({ x: W / 2 - e.w / 2, y: H / 2 - e.h / 2 })}
        >
          Centre
        </button>
        <button type="button" title="No turn" onClick={() => onChange({ rotation: 0 })}>
          Reset turn
        </button>
      </div>
    </Group>
  );
};

/** A gradient to start from: the fill colour, clear on the left to full on the right. */
const firstGradient = (colour: string): Gradient => ({
  type: "linear",
  angle: 0,
  stops: [
    { at: 0, color: colour, opacity: 0 },
    { at: 1, color: colour, opacity: 1 },
  ],
});

/** A colour with its opacity, as a design tool's fill and stroke rows. */
const Paint = ({
  id,
  label,
  colour,
  opacity,
  onColour,
  onOpacity,
}: {
  id: string;
  label: string;
  colour: string;
  opacity: number;
  onColour: (c: string) => void;
  onOpacity: (o: number) => void;
}) => (
  <div className="paintrow">
    <label className="swatch" style={{ background: colour }}>
      <input type="color" aria-label={label} value={colour} onChange={(event) => onColour(event.target.value)} />
    </label>
    <HexInput id={`${id}-hex`} label={`${label} code`} value={colour} onChange={onColour} />
    <NumberField
      id={`${id}-opacity`}
      label={`${label} opacity`}
      icon="◐"
      unit="%"
      min={0}
      max={100}
      value={Math.round(opacity * 100)}
      onChange={(v) => onOpacity(Math.min(1, Math.max(0, v / 100)))}
    />
  </div>
);

/**
 * The settings of an element you drew: its place and size, its fill and stroke, its text or
 * picture, opacity and effects, and buttons to put it in front or behind, copy it or delete it.
 */
export const ElementPanel = ({
  element: e,
  steps,
  onChange,
  onText,
  onOrder,
  onDuplicate,
  onDelete,
  onReplace,
  onClose,
}: {
  element: DesignElement;
  /** Whether it can go forward or back one place. */
  steps: { up: boolean; down: boolean };
  onChange: (change: Partial<DesignElement>) => void;
  /** Text and its size change its box, which the app measures. */
  onText: (change: Pick<DesignElement, "text" | "size" | "bold">) => void;
  onOrder: (by: number) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onReplace: () => void;
  onClose: () => void;
}) => {
  const round = (v: number) => Math.round(v * 10) / 10;
  const shape = e.kind !== "text" && e.kind !== "image";
  return (
    <>
      <div className="selhead">
        <div className="selrow">
          <span className="selicon" aria-hidden="true">
            {e.kind === "text" ? "T" : e.kind === "image" ? "▣" : "◇"}
          </span>
          <input
            className="selname elname"
            aria-label="Layer name"
            value={e.name}
            onChange={(event) => onChange({ name: event.target.value })}
          />
          <button type="button" className="link" onClick={onClose}>
            Back to page
          </button>
        </div>
        <p className="hint small">
          {KIND_NAMES[e.kind]} · drag it in the preview, or its handles to resize. Delete removes it.
        </p>
      </div>

      <Transform element={e} onChange={onChange} />

      <Group title="Blend">
        <label className="field" htmlFor="el-blend">
          <span>Mode</span>
          <select
            id="el-blend"
            value={e.blend ?? ""}
            onChange={(event) => onChange({ blend: (event.target.value || undefined) as BlendMode | undefined })}
          >
            {BLENDS.map(([value, text]) => (
              <option key={text} value={value}>
                {text}
              </option>
            ))}
          </select>
        </label>
        <Slider id="el-opacity" label="Opacity" value={e.opacity} onChange={(opacity) => onChange({ opacity })} />
      </Group>

      <Group title="Size and shape">
        {e.kind !== "text" && (
          <div className="pair">
            <NumberField
              id="el-w"
              label={e.kind === "line" ? "Length" : "Width"}
              icon="W"
              unit="px"
              min={1}
              value={round(e.w)}
              onChange={(w) => onChange({ w: Math.max(1, w) })}
            />
            {e.kind !== "line" && (
              <NumberField
                id="el-h"
                label="Height"
                icon="H"
                unit="px"
                min={1}
                value={round(e.h)}
                onChange={(h) => onChange({ h: Math.max(1, h) })}
              />
            )}
          </div>
        )}
        {(e.kind === "rect" || e.kind === "image") && (
          <NumberField
            id="el-radius"
            label="Corner radius"
            icon="◜"
            unit="px"
            min={0}
            value={e.radius}
            onChange={(radius) => onChange({ radius: Math.max(0, radius) })}
          />
        )}
        <label className="bp-toggle" title="Over the background, under the template's words and song list">
          <span>Behind the words</span>
          <input
            type="checkbox"
            role="switch"
            checked={!!e.behind}
            onChange={(event) => onChange({ behind: event.target.checked || undefined })}
          />
        </label>
      </Group>

      {e.kind === "text" && (
        <Group title="Text">
          <label className="field" htmlFor="el-text">
            <span>Words</span>
            <textarea
              id="el-text"
              rows={3}
              value={e.text ?? ""}
              onChange={(event) => onText({ text: event.target.value })}
            />
          </label>
          <div className="pair">
            <NumberField
              id="el-size"
              label="Size"
              icon="Aa"
              unit="px"
              min={6}
              max={400}
              value={e.size ?? 48}
              onChange={(size) => onText({ size: Math.max(6, size) })}
            />
            <button
              type="button"
              className={`toggle${e.bold ? " on" : ""}`}
              aria-pressed={Boolean(e.bold)}
              onClick={() => onText({ bold: !e.bold })}
            >
              <b>B</b> Bold
            </button>
          </div>
          <div className="segmented" role="radiogroup" aria-label="Alignment">
            {(["left", "center", "right"] as const).map((align) => (
              <button
                key={align}
                type="button"
                role="radio"
                aria-checked={(e.align ?? "left") === align}
                className={(e.align ?? "left") === align ? "on" : undefined}
                onClick={() => onChange({ align })}
              >
                {align === "left" ? "Left" : align === "center" ? "Centre" : "Right"}
              </button>
            ))}
          </div>
        </Group>
      )}

      {e.kind === "image" && (
        <Group title="Picture">
          <button type="button" onClick={onReplace}>
            Replace picture
          </button>
        </Group>
      )}

      {shape && e.kind !== "line" && (
        <Group title="Fill">
          <Options
            name="el-fill-kind"
            label="Fill"
            value={e.gradient ? "gradient" : "solid"}
            options={[
              ["solid", "Solid"],
              ["gradient", "Gradient"],
            ]}
            onChange={(kind) =>
              onChange({
                gradient: kind === "gradient" ? (e.gradient ?? firstGradient(e.fill)) : undefined,
              })
            }
          />
          {e.gradient ? (
            <>
              <GradientEditor id="el-gradient" value={e.gradient} onChange={(gradient) => onChange({ gradient })} />
              <NumberField
                id="el-fill-opacity"
                label="Fill opacity"
                icon="◐"
                unit="%"
                min={0}
                max={100}
                value={Math.round(e.fillOpacity * 100)}
                onChange={(v) => onChange({ fillOpacity: Math.min(1, Math.max(0, v / 100)) })}
              />
            </>
          ) : (
            <Paint
              id="el-fill"
              label="Fill"
              colour={e.fill}
              opacity={e.fillOpacity}
              onColour={(fill) => onChange({ fill })}
              onOpacity={(fillOpacity) => onChange({ fillOpacity })}
            />
          )}
        </Group>
      )}

      {e.kind === "text" && (
        <Group title="Fill">
          <Paint
            id="el-fill"
            label="Fill"
            colour={e.fill}
            opacity={e.fillOpacity}
            onColour={(fill) => onChange({ fill })}
            onOpacity={(fillOpacity) => onChange({ fillOpacity })}
          />
        </Group>
      )}

      <Group title="Stroke">
        <Paint
          id="el-stroke"
          label="Stroke"
          colour={e.stroke}
          opacity={e.strokeOpacity}
          onColour={(stroke) => onChange({ stroke })}
          onOpacity={(strokeOpacity) => onChange({ strokeOpacity })}
        />
        <NumberField
          id="el-stroke-width"
          label="Weight"
          icon="≡"
          unit="px"
          min={0}
          max={100}
          step={0.5}
          value={e.strokeWidth}
          onChange={(strokeWidth) => onChange({ strokeWidth: Math.max(0, strokeWidth) })}
        />
      </Group>

      <Group title="Layer">
        <div className="el-actions">
          <button type="button" disabled={!steps.up} onClick={() => onOrder(1)}>
            Bring forward
          </button>
          <button type="button" disabled={!steps.down} onClick={() => onOrder(-1)}>
            Send backward
          </button>
          <button type="button" onClick={onDuplicate}>
            Duplicate
          </button>
          <button type="button" className="danger" onClick={onDelete}>
            Delete
          </button>
        </div>
      </Group>

      <Group title="Effects">
        <EffectsPanel
          key={e.id}
          id={`el-fx-${e.id}`}
          effects={e.effects ?? []}
          types={["drop", "blur"]}
          onChange={(effects) => onChange({ effects })}
        />
      </Group>
    </>
  );
};
