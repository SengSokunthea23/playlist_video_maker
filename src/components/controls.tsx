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
  onChange: (v: number) => void;
}) => (
  <label className="field" htmlFor={props.id}>
    <span>{props.label}</span>
    <input
      id={props.id}
      type="range"
      min={props.min ?? 0}
      max={props.max ?? 1}
      step={0.01}
      value={props.value}
      onChange={(event) => props.onChange(Number(event.target.value))}
    />
  </label>
);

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
