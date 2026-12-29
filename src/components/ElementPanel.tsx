import type { DesignElement, Gradient } from "../types";
import { GradientEditor } from "./GradientEditor";
import { EffectsPanel } from "./EffectsPanel";
import { Group, HexInput, NumberField, Options } from "./controls";

const KIND_NAMES: Record<DesignElement["kind"], string> = {
  rect: "Rectangle",
  ellipse: "Ellipse",
  line: "Line",
  polygon: "Polygon",
  star: "Star",
  text: "Text",
  image: "Image",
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

      <Group title="Position">
        <div className="pair">
          <NumberField id="el-x" label="X" icon="X" unit="px" value={round(e.x)} onChange={(x) => onChange({ x })} />
          <NumberField id="el-y" label="Y" icon="Y" unit="px" value={round(e.y)} onChange={(y) => onChange({ y })} />
        </div>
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
        <div className="pair">
          <NumberField
            id="el-rotation"
            label="Rotation"
            icon="↻"
            unit="°"
            min={-360}
            max={360}
            value={round(e.rotation)}
            onChange={(rotation) => onChange({ rotation })}
          />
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
        </div>
      </Group>

      <Group title="Appearance">
        <label className="bp-toggle" title="Over the background, under the template's words and song list">
          <span>Behind the words</span>
          <input
            type="checkbox"
            role="switch"
            checked={!!e.behind}
            onChange={(event) => onChange({ behind: event.target.checked || undefined })}
          />
        </label>
        <NumberField
          id="el-opacity"
          label="Opacity"
          icon="◐"
          unit="%"
          min={0}
          max={100}
          value={Math.round(e.opacity * 100)}
          onChange={(v) => onChange({ opacity: Math.min(1, Math.max(0, v / 100)) })}
        />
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
