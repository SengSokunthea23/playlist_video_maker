import type { CtaWhen, Look, OverlayVideo, WavePlace } from "../types";
import { OVERLAY_SECONDS } from "../video/overlay";
import { HUSTLE, cutoutOf, hustleOf, waveOf } from "../video/templates/Hustle";
import { Field, Group, HexInput, Options, Slider } from "./controls";

type Props = {
  look: Look;
  /** 9:16: the cut-out and the waveform have their own place there. */
  tall: boolean;
  onChange: (change: NonNullable<Look["hustle"]>) => void;
};

const percent = (v: number) => `${Math.round(v * 100)}%`;
const seconds = (v: number) => `${Number(v.toFixed(2))} s`;

const Switch = (props: { id: string; label: string; on: boolean; onChange: (on: boolean) => void }) => (
  <label className="switch" htmlFor={props.id}>
    <input
      id={props.id}
      type="checkbox"
      checked={props.on}
      onChange={(event) => props.onChange(event.target.checked)}
    />
    <span>{props.label}</span>
  </label>
);

/** The cut-out's picture, place and size, under the background's. */
export const HustleCutout = ({
  look,
  tall,
  onChange,
  chip,
  own,
  has,
  removable,
  onPicture,
  cutting,
  onCut,
}: Props & {
  /** A small picture of it. */
  chip: React.ReactNode;
  /** What it is: the song's, the template's, or none yet. */
  own: string;
  has: boolean;
  /** Whether it can be taken away here: one song can only lose a cut-out of its own. */
  removable: boolean;
  onPicture: (file: File | null) => void;
  /** The artist is being cut out of a photo now. */
  cutting: boolean;
  /** Cuts the artist out of an ordinary photo. */
  onCut: (file: File) => void;
}) => {
  const frame = cutoutOf(look, tall);
  const move = (change: Partial<typeof frame>) =>
    onChange(tall ? { cutTall: { ...frame, ...change } } : { cut: { ...frame, ...change } });
  return (
    <div id="hustle-cutout" className="beat">
      <div className="subhead">
        <span>Cutout</span>
      </div>
      <div className="fillrow">
        {chip}
        <span>
          {has ? "Artist" : "No cutout yet"}
          <small>{own}</small>
        </span>
        <label className="button">
          <input
            id="add-cutout"
            type="file"
            accept="image/*"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) onPicture(file);
            }}
          />
          {has ? "Replace" : "Add"}
        </label>
        {has && removable && (
          <button
            type="button"
            className="icon"
            aria-label="Take the cutout away"
            title="Take the cutout away"
            onClick={() => onPicture(null)}
          >
            ×
          </button>
        )}
      </div>
      {has ? (
        <>
          <Slider
            id="cutout-zoom"
            label="Zoom"
            min={0.3}
            max={3}
            value={frame.zoom}
            text={`${frame.zoom.toFixed(2)}×`}
            onChange={(zoom) => move({ zoom })}
          />
          <Slider id="cutout-x" label="X" value={frame.x} onChange={(x) => move({ x })} />
          <Slider id="cutout-y" label="Y" value={frame.y} onChange={(y) => move({ y })} />
          <p className="hint small">
            It never moves in the video. 50% and 50%: in the middle, on the bottom edge. {tall ? "16:9" : "9:16"} keeps
            its own place.
          </p>
        </>
      ) : (
        <p className="hint small">Add a transparent PNG of the artist, or cut one out of an ordinary photo.</p>
      )}
      <label className={`upload cutphoto${cutting ? " busy" : ""}`} aria-busy={cutting}>
        <input
          id="cut-artist"
          type="file"
          accept="image/*"
          disabled={cutting}
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) onCut(file);
          }}
        />
        {cutting ? "Cutting out the artist…" : "Cut out from a photo"}
      </label>
    </div>
  );
};

/** The colours of the flash, how dark the dark mood is, and the light on the cut-out. */
export const HustleColour = ({ look, onChange }: Props) => {
  const now = hustleOf(look);
  return (
    <Group title="Colour">
      <div id="hustle-colour" className="beat">
        {(
          [
            ["pink", "Bright tint", "Middle tones and the middle band"],
            ["yellow", "Highlights", "The light parts and the bottom band"],
          ] as const
        ).map(([key, name, hint]) => (
          <div className="fillrow colourrow" key={key}>
            <label className="chip picker" title={`Pick the colour: ${name}`} style={{ background: now[key] }}>
              <input
                type="color"
                aria-label={name}
                value={now[key]}
                onChange={(event) => onChange({ [key]: event.target.value })}
              />
            </label>
            <span>
              {name}
              <small>{hint}</small>
            </span>
            <HexInput id={`hustle-${key}`} label={name} value={now[key]} onChange={(hex) => onChange({ [key]: hex })} />
          </div>
        ))}
        <Slider id="hustle-dark" label="Dark strength" value={now.dark} onChange={(dark) => onChange({ dark })} />
        <Switch
          id="hustle-light"
          label="The cutout gets darker with the background"
          on={now.cutLight}
          onChange={(cutLight) => onChange({ cutLight })}
        />
        {(look.hustle?.pink || look.hustle?.yellow) && (
          <button type="button" onClick={() => onChange({ pink: undefined, yellow: undefined })}>
            Back to pink and yellow
          </button>
        )}
      </div>
    </Group>
  );
};

export const HustleLayout = ({ look, tall, onChange }: Props) => {
  const place = waveOf(look, tall);
  const key = tall ? "waveTall" : "wave";
  const move = (change: Partial<WavePlace>) => onChange({ [key]: { ...look.hustle?.[key], ...change } });
  return (
    <Group title="Layout">
      <div id="hustle-wave" className="beat">
        <div className="subhead">
          <span>Waveform</span>
        </div>
        <Slider id="wave-x" label="X" value={place.x} onChange={(x) => move({ x })} />
        <Slider id="wave-y" label="Y" value={place.y} onChange={(y) => move({ y })} />
        <Slider
          id="wave-size"
          label="Size"
          min={0.5}
          max={5}
          value={place.size}
          text={`${place.size.toFixed(2)}×`}
          onChange={(size) => move({ size })}
        />
        {look.hustle?.[key] && (
          <button type="button" onClick={() => onChange({ [key]: undefined })}>
            Back to its first place
          </button>
        )}
      </div>
    </Group>
  );
};

/** More than this would make the preview slow. */
export const MOST_OVERLAYS = 4;
const overlayWhen = (loop: number): [OverlayVideo["when"], string][] => [
  ["always", "All the time"],
  ["flash", `Every ${Math.round(loop)} s`],
  ["songs", "Song start"],
];

/** Videos on black laid over the picture: lightning, embers, dust. */
export const HustleOverlays = ({ look, onChange, onAdd }: Omit<Props, "tall"> & { onAdd: (files: File[]) => void }) => {
  const { overlays, loop } = hustleOf(look);
  const edit = (id: string, change: Partial<OverlayVideo>) =>
    onChange({ overlays: overlays.map((o) => (o.id === id ? { ...o, ...change } : o)) });
  return (
    <Group title="Overlay videos">
      <div id="hustle-overlays" className="beat">
        {overlays.map((over, i) => (
          <div key={over.id} className="beat overlay-video">
            <div className="fillrow">
              <span className="overlay-name" title={over.name}>
                {over.name}
              </span>
              <button
                type="button"
                className="icon"
                aria-label={`Take ${over.name} away`}
                title="Take it away"
                onClick={() => onChange({ overlays: overlays.filter((o) => o.id !== over.id) })}
              >
                ×
              </button>
            </div>
            <Options
              name={`overlay-when-${i}`}
              label="When it plays"
              value={over.when}
              options={overlayWhen(loop)}
              onChange={(when) => edit(over.id, { when })}
            />
            <Options
              name={`overlay-place-${i}`}
              label="Place"
              value={over.front ? "front" : "behind"}
              options={[
                ["behind", "Behind the artist"],
                ["front", "Over everything"],
              ]}
              onChange={(place) => edit(over.id, { front: place === "front" })}
            />
            <Slider
              id={`overlay-strength-${i}`}
              label="Strength"
              max={2}
              value={over.strength}
              text={percent(over.strength)}
              onChange={(strength) => edit(over.id, { strength })}
            />
          </div>
        ))}
        {overlays.length < MOST_OVERLAYS && (
          <div className="fillrow">
            <span>{overlays.length ? "Another overlay" : "No overlay yet"}</span>
            <label className="button">
              <input
                id="add-overlay"
                type="file"
                multiple
                accept="video/mp4,video/webm,video/quicktime"
                onChange={(event) => {
                  const files = [...(event.target.files ?? [])];
                  event.target.value = "";
                  if (files.length) onAdd(files);
                }}
              />
              Add
            </label>
          </div>
        )}
        <p className="hint small">
          Videos on a black or green background: only their light is seen. The first {OVERLAY_SECONDS} seconds are used,
          without the sound, and repeat by themselves. Up to {MOST_OVERLAYS}.
        </p>
      </div>
    </Group>
  );
};

const WHEN: [CtaWhen, string][] = [
  ["songs", "Every song"],
  ["start", "Start only"],
  ["ends", "Start, end"],
  ["off", "Off"],
];

/** What moves behind the cut-out, and the button. */
export const HustleMotion = ({ look, onChange }: Props) => {
  const now = hustleOf(look);
  return (
    <>
      <Group title="Background mood">
        <div id="hustle-mood" className="beat">
          <Switch
            id="mood-on"
            label="Mood loop: pink flash, then dark"
            on={now.mood}
            onChange={(mood) => onChange({ mood })}
          />
          {now.mood && (
            <Slider
              id="mood-strength"
              label="Strength"
              value={now.strength}
              onChange={(strength) => onChange({ strength })}
            />
          )}
          <Slider
            id="mood-loop"
            label="Loop length"
            min={2}
            max={8}
            value={now.loop}
            text={seconds(now.loop)}
            onChange={(loop) => onChange({ loop })}
          />
          <Slider
            id="mood-start"
            label="Starts at"
            max={60}
            value={now.start}
            text={seconds(now.start)}
            onChange={(start) => onChange({ start })}
          />
          <Switch id="hustle-ghosts" label="Ghost shapes" on={now.ghosts} onChange={(ghosts) => onChange({ ghosts })} />
          <Switch
            id="hustle-lightning"
            label="Lightning"
            on={now.lightning}
            onChange={(lightning) => onChange({ lightning })}
          />
          <Switch id="hustle-vhs" label="VHS texture" on={now.vhs} onChange={(vhs) => onChange({ vhs })} />
          {now.vhs && (
            <Slider
              id="vhs-start"
              label="VHS starts at"
              max={120}
              value={now.vhsStart}
              text={seconds(now.vhsStart)}
              onChange={(vhsStart) => onChange({ vhsStart })}
            />
          )}
          <p className="hint small">
            Off, the photo keeps its own colours. The loop length is also how often an overlay set to “Every{" "}
            {Math.round(now.loop)} s” plays.
          </p>
        </div>
      </Group>
      <Group title="CTA button">
        <div id="hustle-cta" className="beat">
          <Options
            name="cta-when"
            label="When it shows"
            value={now.cta}
            options={WHEN}
            onChange={(cta) => onChange({ cta })}
          />
          {now.cta !== "off" && (
            <>
              <div className="pair">
                {now.faces.map((text, i) => (
                  <Field
                    key={i}
                    id={`cta-face-${i + 1}`}
                    label={`Face ${i + 1}`}
                    value={text}
                    onChange={(value) => onChange({ faces: now.faces.map((f, n) => (n === i ? value : f)) })}
                  />
                ))}
              </div>
              {look.hustle?.faces && (
                <button type="button" onClick={() => onChange({ faces: undefined })}>
                  Back to {HUSTLE.faces.join(", ")}
                </button>
              )}
              <p className="hint small">
                {now.cta === "songs"
                  ? "For 3 seconds at the start of every song, and 5 seconds before the video ends."
                  : now.cta === "start"
                    ? "For 3 seconds at the start of the video."
                    : "For 3 seconds at the start of the video, and 5 seconds before it ends."}
              </p>
            </>
          )}
        </div>
      </Group>
    </>
  );
};
