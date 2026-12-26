import type { PanelImage } from "../types";
import { NumberField, Slider } from "./controls";

const BLENDS: [NonNullable<PanelImage["blend"]>, string][] = [
  ["source-over", "Normal"],
  ["overlay", "Overlay"],
  ["soft-light", "Soft light"],
  ["screen", "Screen"],
  ["multiply", "Multiply"],
  ["color-dodge", "Colour dodge"],
  ["luminosity", "Luminosity"],
];

/** A row of icon buttons, one of them chosen, as a design tool's segmented control. */
const Segments = <T extends string>(props: {
  label: string;
  value: T;
  options: [T, string, string][];
  onChange: (v: T) => void;
}) => (
  <div className="pi-row">
    <span className="pi-name">{props.label}</span>
    <div className="pi-seg" role="radiogroup" aria-label={props.label}>
      {props.options.map(([value, name, d]) => (
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={props.value === value}
          aria-label={name}
          title={name}
          onClick={() => props.onChange(value)}
        >
          {d.startsWith("text:") ? (
            <span>{d.slice(5)}</span>
          ) : (
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d={d} />
            </svg>
          )}
        </button>
      ))}
    </div>
  </div>
);

/** Dots in a grid of three by three, as a design tool's tile icons. */
const dots = (brick: boolean, down: boolean) =>
  [0, 1, 2]
    .flatMap((r) =>
      [0, 1, 2].map((c) => {
        const x = 6 + c * 6 + (brick && !down && r === 1 ? 3 : 0);
        const y = 6 + r * 6 + (brick && down && c === 1 ? 3 : 0);
        return `M${x} ${y}h0.01`;
      }),
    )
    .join("");

/**
 * The panel's image fill, as in a design tool: a picture covering the panel, shown whole, or
 * repeated as a pattern, with its tile type, direction, size, spacing and alignment.
 */
export const PanelImagePanel = ({
  fill,
  picture,
  onChange,
  onPicture,
}: {
  fill?: PanelImage;
  picture: ImageBitmap | null;
  onChange: (fill: PanelImage | undefined) => void;
  onPicture: (file: File | null) => void;
}) => {
  const f: PanelImage = fill ?? { mode: "tile" };
  const set = (change: Partial<PanelImage>) => onChange({ ...f, ...change });
  const ax = f.alignX ?? 0.5;
  const ay = f.alignY ?? 0.5;
  return (
    <div className="panelimage">
      <div className="fillrow">
        <canvas
          className="chip"
          width={48}
          height={28}
          aria-hidden="true"
          ref={(el) => {
            const ctx = el?.getContext("2d");
            if (!ctx || !el) return;
            ctx.clearRect(0, 0, el.width, el.height);
            if (!picture) return;
            const z = Math.min(el.width / picture.width, el.height / picture.height);
            const w = picture.width * z;
            const h = picture.height * z;
            ctx.drawImage(picture, (el.width - w) / 2, (el.height - h) / 2, w, h);
          }}
        />
        <span>
          {picture ? "Image fill" : "No image"}
          <small>{picture ? "On the panel" : "A pattern or picture on the panel"}</small>
        </span>
        <label className="button">
          <input
            id="panel-image"
            type="file"
            accept="image/*"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) {
                onPicture(file);
                if (!fill) onChange({ mode: "tile", tile: "grid", scale: 10, spacingX: 0, spacingY: 0 });
              }
              event.target.value = "";
            }}
          />
          {picture ? "Replace" : "Select image"}
        </label>
        {picture && (
          <button
            type="button"
            className="icon"
            aria-label="Take the image away"
            title="Take the image away"
            onClick={() => {
              onPicture(null);
              onChange(undefined);
            }}
          >
            ✕
          </button>
        )}
      </div>
      {picture && (
        <>
          <Segments
            label="Fill type"
            value={f.mode}
            options={[
              ["fill", "Fill: covers the panel", "text:Fill"],
              ["fit", "Fit: the whole picture", "text:Fit"],
              ["tile", "Tile: repeated as a pattern", "text:Tile"],
            ]}
            onChange={(mode) => set({ mode })}
          />
          {f.mode === "tile" && (
            <>
              <Segments
                label="Tile type"
                value={f.tile ?? "grid"}
                options={[
                  ["grid", "Grid", dots(false, false)],
                  ["brick", "Brick: every other one moved by half", dots(true, f.direction === "v")],
                ]}
                onChange={(tile) => set({ tile })}
              />
              {f.tile === "brick" && (
                <Segments
                  label="Direction"
                  value={f.direction ?? "h"}
                  options={[
                    ["h", "Rows moved along", "M5 12h14M14 7l5 5-5 5"],
                    ["v", "Columns moved down", "M12 5v14M7 14l5 5 5-5"],
                  ]}
                  onChange={(direction) => set({ direction })}
                />
              )}
              <div className="pi-row">
                <span className="pi-name">Scale</span>
                <NumberField
                  id="pi-scale"
                  label="Tile size"
                  icon="⤢"
                  unit="%"
                  min={1}
                  max={100}
                  step={0.5}
                  value={f.scale ?? 10}
                  onChange={(scale) => set({ scale })}
                />
              </div>
              <div className="pi-row">
                <span className="pi-name">Spacing</span>
                <div className="pi-pair">
                  <NumberField
                    id="pi-space-x"
                    label="Spacing across"
                    icon="X"
                    unit="%"
                    min={0}
                    max={400}
                    value={f.spacingX ?? 0}
                    onChange={(spacingX) => set({ spacingX })}
                  />
                  <NumberField
                    id="pi-space-y"
                    label="Spacing down"
                    icon="Y"
                    unit="%"
                    min={0}
                    max={400}
                    value={f.spacingY ?? 0}
                    onChange={(spacingY) => set({ spacingY })}
                  />
                </div>
              </div>
            </>
          )}
          <div className="pi-row">
            <span className="pi-name">Alignment</span>
            <div className="pi-align" role="radiogroup" aria-label="Alignment">
              {[0, 0.5, 1].flatMap((y) =>
                [0, 0.5, 1].map((x) => (
                  <button
                    key={`${x}-${y}`}
                    type="button"
                    role="radio"
                    aria-checked={ax === x && ay === y}
                    aria-label={`${["Top", "Middle", "Bottom"][y * 2]} ${["left", "centre", "right"][x * 2]}`}
                    onClick={() => set({ alignX: x, alignY: y })}
                  >
                    <i />
                  </button>
                )),
              )}
            </div>
          </div>
          <Slider id="pi-opacity" label="Opacity" value={f.opacity ?? 1} onChange={(opacity) => set({ opacity })} />
          <label className="field pi-blend" htmlFor="pi-blend">
            <span>Blend</span>
            <select
              id="pi-blend"
              value={f.blend ?? "source-over"}
              onChange={(event) => set({ blend: event.target.value as PanelImage["blend"] })}
            >
              {BLENDS.map(([value, name]) => (
                <option key={value} value={value}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        </>
      )}
    </div>
  );
};
