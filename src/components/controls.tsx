import { useEffect, useLayoutEffect, useRef, useState } from "react";

/** Form controls shared by the editor and the thumbnail maker. */

export const Field = ({
  id,
  label,
  value,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
}) => (
  <label className="field" htmlFor={id}>
    <span>{label}</span>
    <input id={id} type="text" value={value} onChange={(event) => onChange(event.target.value)} />
  </label>
);

export const Slider = (props: {
  id: string;
  label: string;
  value: number;
  min?: number;
  max?: number;
  /** Shows this instead of the automatic % or × readout. */
  text?: string;
  onChange: (v: number) => void;
}) => {
  const min = props.min ?? 0;
  const max = props.max ?? 1;
  // How far along the track is filled, for the blue part of the track.
  const filled = `${((props.value - min) / Math.max(0.0001, max - min)) * 100}%`;
  return (
    <label className="field slider" htmlFor={props.id}>
      <span className="name">{props.label}</span>
      <input
        id={props.id}
        type="range"
        min={min}
        max={max}
        step={0.01}
        value={props.value}
        style={{ "--filled": filled } as React.CSSProperties}
        onChange={(event) => props.onChange(Number(event.target.value))}
      />
      {/* 0–1 sliders read as a percentage, 1–3 as a zoom; others (seconds) say their value in the label. */}
      {props.text !== undefined && <output>{props.text}</output>}
      {props.text === undefined && max <= 1 && <output>{Math.round(props.value * 100)}%</output>}
      {props.text === undefined && min === 1 && <output>{props.value.toFixed(2)}×</output>}
    </label>
  );
};

export const Options = <T extends string>(props: {
  name: string;
  label: string;
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (v: T) => void;
}) => (
  <fieldset className="options">
    <legend>{props.label}</legend>
    <div>
      {props.options.map(([value, text]) => (
        <label key={value}>
          <input
            type="radio"
            name={props.name}
            checked={props.value === value}
            onChange={() => props.onChange(value)}
          />
          <span>{text}</span>
        </label>
      ))}
    </div>
  </fieldset>
);

/** A titled block of settings that folds away, like the sections of a design tool's side panel. */
const FOLDED_GROUPS = "playlist-video-folded-groups";
const foldedGroups = (): string[] => {
  try {
    const saved = JSON.parse(localStorage.getItem(FOLDED_GROUPS) ?? "[]");
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
};

/** A section that folds. In the settings panel, the ones you folded stay folded the next time. */
export const Group = ({ title, children }: { title: string; children: React.ReactNode }) => {
  const box = useRef<HTMLDetailsElement>(null);
  const remembered = () => Boolean(box.current?.closest("#tab-panel"));
  useLayoutEffect(() => {
    if (box.current && remembered()) box.current.open = !foldedGroups().includes(title);
  }, [title]);
  return (
    <details
      ref={box}
      className="group"
      open
      onToggle={(event) => {
        if (event.target !== event.currentTarget || !remembered()) return;
        const rest = foldedGroups().filter((name) => name !== title);
        try {
          localStorage.setItem(FOLDED_GROUPS, JSON.stringify(event.currentTarget.open ? rest : [...rest, title]));
        } catch {
          // Not remembered in private browsing; still works.
        }
      }}
    >
      <summary>{title}</summary>
      <div>{children}</div>
    </details>
  );
};

/** A small number box with its unit, like the size and spacing boxes of a design tool. */
export const NumberField = (props: {
  id: string;
  label: string;
  unit: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  /** A short sign shown inside the box; the label then becomes its tooltip and spoken name. */
  icon?: string;
  onChange: (v: number) => void;
}) => {
  const step = props.step ?? 1;
  const fit = (v: number) => {
    const snapped = Math.round(v / step) * step;
    return Math.min(props.max ?? Infinity, Math.max(props.min ?? -Infinity, Number(snapped.toFixed(4))));
  };
  /** Dragging the sign, as in a design tool: one step for every 2 px, ten with Shift. */
  const scrub = useRef<{ x: number; value: number } | null>(null);
  return (
    <label
      className={`field number${props.icon ? " iconic" : ""}`}
      htmlFor={props.id}
      title={props.icon ? props.label : undefined}
    >
      <span className={props.icon ? "hidden" : undefined}>{props.label}</span>
      <span className="box">
        {props.icon && (
          <b
            className="lead"
            aria-hidden="true"
            title={`${props.label}: drag left or right`}
            onPointerDown={(event) => {
              event.preventDefault();
              try {
                event.currentTarget.setPointerCapture(event.pointerId);
              } catch {
                // Nothing to keep.
              }
              scrub.current = { x: event.clientX, value: props.value };
              document.body.classList.add("scrubbing");
            }}
            onPointerMove={(event) => {
              const start = scrub.current;
              if (!start) return;
              const steps = Math.round((event.clientX - start.x) / 2) * (event.shiftKey ? 10 : 1);
              const next = fit(start.value + steps * step);
              if (next !== props.value) props.onChange(next);
            }}
            onPointerUp={() => {
              scrub.current = null;
              document.body.classList.remove("scrubbing");
            }}
            onPointerCancel={() => {
              scrub.current = null;
              document.body.classList.remove("scrubbing");
            }}
          >
            {props.icon}
          </b>
        )}
        <input
          id={props.id}
          type="number"
          min={props.min}
          max={props.max}
          step={step}
          value={props.value}
          onKeyDown={(event) => {
            // Up and down change by one step, ten with Shift, as in a design tool.
            if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
            event.preventDefault();
            const by = (event.key === "ArrowUp" ? 1 : -1) * (event.shiftKey ? 10 : 1) * step;
            props.onChange(fit(props.value + by));
          }}
          onChange={(event) => {
            const value = Number(event.target.value);
            if (event.target.value !== "" && Number.isFinite(value)) props.onChange(value);
          }}
        />
        <i>{props.unit}</i>
      </span>
    </label>
  );
};

/** A text box shown as a row, like a text layer: a small sign, a grey name, and the text itself. */
export const TextRow = (props: {
  id: string;
  label: string;
  icon: string;
  value: string;
  placeholder?: string;
  /** Colour of the letter in the chip, when the text has a colour of its own. */
  color?: string;
  /** Ready texts to pick from a list at the end of the row; any other text can still be typed. */
  picks?: readonly string[];
  onChange: (v: string) => void;
}) => (
  <label className="textrow" htmlFor={props.id} title={props.label}>
    <span className="chip" aria-hidden="true" style={props.color ? { color: props.color } : undefined}>
      {props.icon}
    </span>
    <span className="stack">
      <small>{props.label}</small>
      <input
        id={props.id}
        type="text"
        aria-label={props.label}
        placeholder={props.placeholder}
        value={props.value}
        onChange={(event) => props.onChange(event.target.value)}
      />
    </span>
    {props.picks && (
      <span className="picks">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="m6 9 6 6 6-6" />
        </svg>
        <select
          id={`${props.id}-picks`}
          aria-label={`${props.label}: pick from the list`}
          title="Pick from the list"
          value={props.picks.includes(props.value) ? props.value : ""}
          onChange={(event) => props.onChange(event.target.value)}
        >
          <option value="" disabled hidden>
            Your own text
          </option>
          {props.picks.map((text) => (
            <option key={text}>{text}</option>
          ))}
        </select>
      </span>
    )}
  </label>
);

/**
 * A colour code to type, as in a design tool: six hex digits without "#" (three also work).
 * It changes the colour on Enter or when you leave the box; anything else goes back to the colour.
 */
export const HexInput = (props: { id: string; label: string; value: string; onChange: (hex: string) => void }) => {
  const shown = props.value.replace(/^#/, "").toUpperCase();
  const [draft, setDraft] = useState(shown);
  useEffect(() => setDraft(shown), [shown]);
  const commit = () => {
    const v = draft.replace(/^#/, "").trim();
    if (/^[0-9a-f]{6}$/i.test(v)) props.onChange(`#${v.toLowerCase()}`);
    else if (/^[0-9a-f]{3}$/i.test(v))
      props.onChange(
        `#${[...v]
          .map((c) => c + c)
          .join("")
          .toLowerCase()}`,
      );
    else setDraft(shown);
  };
  return (
    <label className="hexinput" htmlFor={props.id}>
      <span aria-hidden="true">#</span>
      <input
        id={props.id}
        type="text"
        aria-label={props.label}
        spellCheck={false}
        maxLength={7}
        value={draft}
        onChange={(event) => setDraft(event.target.value.toUpperCase())}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") commit();
          if (event.key === "Escape") setDraft(shown);
        }}
      />
    </label>
  );
};
