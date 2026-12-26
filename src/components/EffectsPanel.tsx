import { useEffect, useRef, useState } from "react";
import type { Effect, EffectType } from "../types";
import { HexInput, NumberField } from "./controls";

/** Names of the effects, as a design tool shows them. The panel's blur is a background blur. */
const NAMES: Record<EffectType, string> = {
  drop: "Drop shadow",
  inner: "Inner shadow",
  blur: "Layer blur",
  noise: "Noise",
  glass: "Glass",
};

/** The order a design tool lists them in. */
const ORDER: EffectType[] = ["inner", "drop", "blur", "noise", "glass"];

const NEW: Record<EffectType, Effect> = {
  drop: { type: "drop", visible: true, x: 0, y: 4, blur: 12, color: "#000000", opacity: 0.35 },
  inner: { type: "inner", visible: true, x: 0, y: 2, blur: 6, color: "#000000", opacity: 0.35 },
  blur: { type: "blur", visible: true, x: 0, y: 0, blur: 8, color: "#000000", opacity: 1 },
  noise: { type: "noise", visible: true, x: 0, y: 0, blur: 0, color: "#000000", opacity: 0.12 },
  glass: {
    type: "glass",
    visible: true,
    x: 0,
    y: 0,
    blur: 4,
    color: "#ffffff",
    opacity: 0.8,
    angle: -45,
    refraction: 80,
    depth: 20,
    dispersion: 50,
    splay: 0,
  },
};

const Eye = ({ open }: { open: boolean }) => (
  <svg
    viewBox="0 0 24 24"
    width="16"
    height="16"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.6"
    aria-hidden="true"
  >
    {open ? (
      <>
        <path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6z" />
        <circle cx="12" cy="12" r="2.6" />
      </>
    ) : (
      <path d="M3 9.5c2 2.5 5 4 9 4s7-1.5 9-4M6.5 12.5 5 15M12 13.5V16.5M17.5 12.5 19 15" />
    )}
  </svg>
);

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/**
 * Where a glass effect's light comes from, as a unit vector on the screen. The angle is in
 * degrees, as in a design tool: −45 is from the top left, 45 from the bottom left.
 */
export const lightVector = (angle: number) => {
  const a = (angle * Math.PI) / 180;
  return { dx: -Math.cos(a), dy: Math.sin(a) };
};

/** A slider with its value in a box beside it, as in a design tool's effect settings. */
const SliderRow = (props: {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
}) => {
  const filled = `${((props.value - props.min) / (props.max - props.min)) * 100}%`;
  return (
    <div className="fx-slider">
      <label htmlFor={props.id}>{props.label}</label>
      <input
        id={props.id}
        type="range"
        min={props.min}
        max={props.max}
        step={1}
        value={props.value}
        style={{ "--filled": filled } as React.CSSProperties}
        onChange={(event) => props.onChange(Number(event.target.value))}
      />
      <input
        className="fx-value"
        type="number"
        aria-label={props.label}
        min={props.min}
        max={props.max}
        value={Math.round(props.value * 10) / 10}
        onChange={(event) => {
          const v = Number(event.target.value);
          if (event.target.value !== "" && Number.isFinite(v)) props.onChange(clamp(v, props.min, props.max));
        }}
      />
    </div>
  );
};

/** Where the light comes from, as a pad: drag the light round the piece of glass in the middle. */
const LightPad = ({
  angle,
  intensity,
  onChange,
}: {
  angle: number;
  intensity: number;
  onChange: (a: number) => void;
}) => {
  const pad = useRef<HTMLDivElement>(null);
  const { dx, dy } = lightVector(angle);
  const at = (event: React.PointerEvent) => {
    const r = pad.current!.getBoundingClientRect();
    const x = event.clientX - (r.left + r.width / 2);
    const y = event.clientY - (r.top + r.height / 2);
    if (x === 0 && y === 0) return;
    onChange(Math.round((Math.atan2(y, -x) * 180) / Math.PI));
  };
  const turn = (by: number) => onChange(((((angle + by + 180) % 360) + 360) % 360) - 180);
  const lx = 50 + dx * 36;
  const ly = 50 + dy * 36;
  return (
    <div
      ref={pad}
      className="lightpad"
      role="slider"
      tabIndex={0}
      aria-label="Light angle"
      aria-valuemin={-180}
      aria-valuemax={180}
      aria-valuenow={angle}
      style={{
        background: `radial-gradient(circle at ${lx}% ${ly}%, rgba(255,255,255,${0.12 + intensity * 0.4}), #262626 72%)`,
      }}
      onPointerDown={(event) => {
        try {
          event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
          // A pointer the browser no longer tracks cannot be captured; the drag still works inside.
        }
        at(event);
      }}
      onPointerMove={(event) => {
        if (event.buttons) at(event);
      }}
      onKeyDown={(event) => {
        const step = event.shiftKey ? 15 : 1;
        if (event.key === "ArrowLeft" || event.key === "ArrowDown") turn(-step);
        else if (event.key === "ArrowRight" || event.key === "ArrowUp") turn(step);
        else return;
        event.preventDefault();
      }}
    >
      <span className="lightpad-glass" />
      <span className="lightpad-sun" style={{ left: `${lx}%`, top: `${ly}%` }} />
    </div>
  );
};

/** The settings of one effect, in a box beside the panel, as in a design tool. */
const Popover = ({
  id,
  effect: e,
  index: i,
  types,
  name,
  anchor,
  onPatch,
  onType,
  onClose,
}: {
  id: string;
  effect: Effect;
  index: number;
  types: EffectType[];
  name: (type: EffectType) => string;
  anchor: DOMRect;
  onPatch: (change: Partial<Effect>) => void;
  onType: (type: EffectType) => void;
  onClose: () => void;
}) => {
  const box = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(anchor.top - 8);
  // Kept on the screen: moved up when it would run past the bottom.
  useEffect(() => {
    const h = box.current?.offsetHeight ?? 0;
    setTop(clamp(anchor.top - 8, 8, window.innerHeight - h - 8));
  }, [anchor, e.type]);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") close.current();
    };
    const away = (event: PointerEvent) => {
      const target = event.target as Element;
      if (box.current?.contains(target) || target.closest?.(".effect-name")) return;
      close.current();
    };
    window.addEventListener("keydown", key);
    window.addEventListener("pointerdown", away);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("pointerdown", away);
    };
  }, []);
  const percent = (v: number) => Math.round(v * 100);
  const fraction = (v: number) => clamp(v / 100, 0, 1);
  const key = `${id}-${i}`;
  return (
    <div
      ref={box}
      className="fxpop"
      role="dialog"
      aria-label={`${name(e.type)} settings`}
      style={{ top, right: window.innerWidth - anchor.left + 12 }}
    >
      <div className="fxpop-head">
        <i className={`fx-icon ${e.type}`} aria-hidden="true" />
        <select aria-label="Effect type" value={e.type} onChange={(event) => onType(event.target.value as EffectType)}>
          {ORDER.filter((t) => types.includes(t)).map((t) => (
            <option key={t} value={t}>
              {name(t)}
            </option>
          ))}
        </select>
        <button type="button" className="icon" aria-label="Close" onClick={onClose}>
          <svg viewBox="0 0 16 16" width="14" height="14" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
            <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" />
          </svg>
        </button>
      </div>

      {e.type === "glass" && (
        <>
          <div className="fxpop-light">
            <span className="fxpop-label">Light</span>
            <LightPad angle={e.angle ?? -45} intensity={e.opacity} onChange={(angle) => onPatch({ angle })} />
            <div className="fxpop-stack">
              <NumberField
                id={`${key}-angle`}
                label="Light angle"
                icon="∠"
                unit="°"
                min={-180}
                max={180}
                value={e.angle ?? -45}
                onChange={(angle) => onPatch({ angle })}
              />
              <NumberField
                id={`${key}-light`}
                label="Light intensity"
                icon="☀"
                unit="%"
                min={0}
                max={100}
                value={percent(e.opacity)}
                onChange={(v) => onPatch({ opacity: fraction(v) })}
              />
            </div>
          </div>
          <div className="fxpop-body">
            <SliderRow
              id={`${key}-refraction`}
              label="Refraction"
              min={0}
              max={100}
              value={e.refraction ?? 80}
              onChange={(refraction) => onPatch({ refraction })}
            />
            <SliderRow
              id={`${key}-depth`}
              label="Depth"
              min={1}
              max={100}
              value={e.depth ?? 20}
              onChange={(depth) => onPatch({ depth })}
            />
            <SliderRow
              id={`${key}-dispersion`}
              label="Dispersion"
              min={0}
              max={100}
              value={e.dispersion ?? 50}
              onChange={(dispersion) => onPatch({ dispersion })}
            />
            <SliderRow
              id={`${key}-frost`}
              label="Frost"
              min={0}
              max={100}
              value={e.blur}
              onChange={(blur) => onPatch({ blur })}
            />
            <SliderRow
              id={`${key}-splay`}
              label="Splay"
              min={0}
              max={100}
              value={e.splay ?? 0}
              onChange={(splay) => onPatch({ splay })}
            />
          </div>
        </>
      )}

      {(e.type === "drop" || e.type === "inner") && (
        <div className="fxpop-body">
          <div className="pair">
            <NumberField
              id={`${key}-x`}
              label="X"
              icon="X"
              unit="px"
              step={0.5}
              value={e.x}
              onChange={(x) => onPatch({ x })}
            />
            <NumberField
              id={`${key}-y`}
              label="Y"
              icon="Y"
              unit="px"
              step={0.5}
              value={e.y}
              onChange={(y) => onPatch({ y })}
            />
          </div>
          <SliderRow
            id={`${key}-blur`}
            label="Blur"
            min={0}
            max={200}
            value={e.blur}
            onChange={(blur) => onPatch({ blur })}
          />
          <div className="fxpop-colour">
            <label className="swatch" style={{ background: e.color }}>
              <input
                type="color"
                aria-label="Shadow colour"
                value={e.color}
                onChange={(event) => onPatch({ color: event.target.value })}
              />
            </label>
            <HexInput
              id={`${key}-hex`}
              label="Shadow colour code"
              value={e.color}
              onChange={(color) => onPatch({ color })}
            />
            <NumberField
              id={`${key}-opacity`}
              label="Opacity"
              icon="◐"
              unit="%"
              min={0}
              max={100}
              value={percent(e.opacity)}
              onChange={(v) => onPatch({ opacity: fraction(v) })}
            />
          </div>
        </div>
      )}

      {e.type === "blur" && (
        <div className="fxpop-body">
          <SliderRow
            id={`${key}-blur`}
            label="Blur"
            min={0}
            max={200}
            value={e.blur}
            onChange={(blur) => onPatch({ blur })}
          />
        </div>
      )}

      {e.type === "noise" && (
        <div className="fxpop-body">
          <SliderRow
            id={`${key}-amount`}
            label="Amount"
            min={0}
            max={100}
            value={percent(e.opacity)}
            onChange={(v) => onPatch({ opacity: fraction(v) })}
          />
        </div>
      )}
    </div>
  );
};

/**
 * The effects of one layer, listed as in a design tool: "+" adds one from a menu, the eye hides
 * or shows it, "−" removes it, and clicking its name opens its settings in a box beside the panel,
 * where its type can also be changed.
 */
export const EffectsPanel = ({
  id,
  effects,
  types,
  blurName,
  onChange,
}: {
  id: string;
  effects: Effect[];
  types: EffectType[];
  /** What a blur is called on this layer, such as "Background blur" for a glass panel. */
  blurName?: string;
  onChange: (effects: Effect[]) => void;
}) => {
  const [menu, setMenu] = useState(false);
  const [open, setOpen] = useState<{ i: number; anchor: DOMRect } | null>(null);
  const rows = useRef<(HTMLButtonElement | null)[]>([]);
  const name = (type: EffectType) => (type === "blur" && blurName ? blurName : NAMES[type]);
  const patch = (i: number, change: Partial<Effect>) =>
    onChange(effects.map((e, k) => (k === i ? { ...e, ...change } : e)));
  const show = (i: number) => {
    const row = rows.current[i];
    if (row) setOpen({ i, anchor: row.getBoundingClientRect() });
  };
  // A new effect opens its settings once its row is on the page.
  const opening = useRef<number | null>(null);
  useEffect(() => {
    if (opening.current !== null && rows.current[opening.current]) {
      show(opening.current);
      opening.current = null;
    }
  });
  const current = open ? effects[open.i] : undefined;

  return (
    <div className="effects">
      <div className="effects-head">
        <span>{effects.length ? `${effects.length} on this layer` : "None on this layer"}</span>
        <button
          type="button"
          className="icon"
          aria-label="Add effect"
          aria-expanded={menu}
          onClick={() => setMenu((m) => !m)}
        >
          +
        </button>
        {menu && (
          <div className="menu" role="menu">
            {ORDER.filter((t) => types.includes(t)).map((type) => (
              <button
                key={type}
                type="button"
                role="menuitem"
                onClick={() => {
                  onChange([...effects, NEW[type]]);
                  opening.current = effects.length;
                  setMenu(false);
                }}
              >
                <i className={`fx-icon ${type}`} aria-hidden="true" />
                {name(type)}
              </button>
            ))}
          </div>
        )}
      </div>
      {effects.length === 0 && <p className="hint small">Press + to add an effect.</p>}
      {effects.map((e, i) => (
        <div key={i} className={`effect${e.visible ? "" : " off"}${open?.i === i ? " picked" : ""}`}>
          <div className="effect-row">
            <button
              ref={(el) => {
                rows.current[i] = el;
              }}
              type="button"
              className="effect-name"
              aria-expanded={open?.i === i}
              aria-haspopup="dialog"
              onClick={() => (open?.i === i ? setOpen(null) : show(i))}
            >
              <i className={`fx-icon ${e.type}`} aria-hidden="true" />
              {name(e.type)}
            </button>
            <button
              type="button"
              className="icon"
              aria-label={e.visible ? `Hide ${name(e.type)}` : `Show ${name(e.type)}`}
              aria-pressed={!e.visible}
              onClick={() => patch(i, { visible: !e.visible })}
            >
              <Eye open={e.visible} />
            </button>
            <button
              type="button"
              className="icon"
              aria-label={`Remove ${name(e.type)}`}
              onClick={() => {
                onChange(effects.filter((_, k) => k !== i));
                setOpen(null);
              }}
            >
              −
            </button>
          </div>
        </div>
      ))}
      {open && current && (
        <Popover
          id={id}
          effect={current}
          index={open.i}
          types={types}
          name={name}
          anchor={open.anchor}
          onPatch={(change) => patch(open.i, change)}
          onType={(type) => patch(open.i, { ...NEW[type], visible: current.visible })}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
};
