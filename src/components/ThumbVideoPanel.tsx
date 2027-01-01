import type { Look } from "../types";
import type { ThumbText, ThumbVideo } from "../video/thumbnail";
import { THEMES } from "../video/themes";
import { Group } from "./controls";

type Pic = ImageBitmap | null;

/** A small picture with its name, a button to choose a file, and ✕ to take it away. */
const FileRow = (props: {
  id: string;
  label: string;
  note: string;
  /** Shown in the chip; grey when there is none. */
  picture: Pic;
  button: string;
  onFile: (file: File) => void;
  /** With it, a ✕ button; its words are what it does. */
  remove?: string;
  onRemove?: () => void;
}) => (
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
        ctx.fillStyle = "#3a3a3a";
        ctx.fillRect(0, 0, el.width, el.height);
        const p = props.picture;
        if (!p) return;
        const z = Math.max(el.width / p.width, el.height / p.height);
        ctx.drawImage(p, (el.width - p.width * z) / 2, (el.height - p.height * z) / 2, p.width * z, p.height * z);
      }}
    />
    <span>
      {props.label}
      <small>{props.note}</small>
    </span>
    <label className="button">
      <input
        id={props.id}
        type="file"
        accept="image/*"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) props.onFile(file);
          event.target.value = "";
        }}
      />
      {props.button}
    </label>
    {props.onRemove && (
      <button
        type="button"
        className="icon"
        aria-label={`${props.label}: ${props.remove}`}
        title={props.remove}
        onClick={props.onRemove}
      >
        ✕
      </button>
    )}
  </div>
);

/** A picture of the thumbnail's own, or the video's, with buttons to choose and drop it. */
const PictureRow = (props: {
  id: string;
  label: string;
  own: boolean;
  picture: Pic;
  onFile: (file: File) => void;
  onVideo: () => void;
}) => (
  <FileRow
    id={props.id}
    label={props.label}
    note={props.own ? "Thumbnail only" : "As in the video"}
    picture={props.own ? props.picture : null}
    button={props.own ? "Replace" : "Own"}
    onFile={props.onFile}
    remove="As in the video"
    onRemove={props.own ? props.onVideo : undefined}
  />
);

export const newText = (n: number): ThumbText => ({
  id: `t${Date.now().toString(36)}`,
  text: n ? "NEW" : "VOL. 1",
  x: 0.5,
  y: 0.18 + (n % 4) * 0.16,
  size: 96,
  colour: "#ffffff",
  bold: true,
  stroke: 6,
  strokeColour: "#000000",
  shadow: true,
  rotate: 0,
});

/**
 * The thumbnail made from the video, designed on its own: other words, colour, photo and
 * background, the song list shown or not, and lines of text of your own to drag on it.
 * None of it changes the video.
 */
export const ThumbVideoPanel = ({
  tv,
  design,
  videoTitle,
  videoSubtitle,
  own,
  back,
  selected,
  onChange,
  onSelect,
  onPhoto,
  onBack,
}: {
  tv: ThumbVideo;
  /** The template the video uses. */
  design: Look["design"];
  videoTitle: string;
  videoSubtitle: string;
  own: Pic;
  back: Pic;
  selected: string | null;
  onChange: (part: Partial<ThumbVideo>) => void;
  onSelect: (id: string | null) => void;
  onPhoto: (file: File) => void;
  onBack: (file: File) => void;
}) => {
  const texts = tv.texts ?? [];
  const sel = texts.find((t) => t.id === selected);
  const setText = (id: string, part: Partial<ThumbText>) =>
    onChange({ texts: texts.map((t) => (t.id === id ? { ...t, ...part } : t)) });
  const changed = Object.keys(tv).length > 0;
  return (
    <div className="thumbvideo">
      <p className="hint small">
        Changes here are for the thumbnail only; the video stays as it is.
        {changed && (
          <>
            {" "}
            <button
              type="button"
              className="link"
              onClick={() =>
                onChange({
                  title: undefined,
                  subtitle: undefined,
                  theme: undefined,
                  ownPhoto: undefined,
                  ownBack: undefined,
                  hideList: undefined,
                  texts: undefined,
                })
              }
            >
              Start again from the video
            </button>
          </>
        )}
      </p>
      <Group title="Words">
        <label className="field" htmlFor="tv-title">
          <span>Name of the playlist</span>
          <textarea
            id="tv-title"
            rows={1}
            value={tv.title ?? videoTitle}
            onChange={(event) =>
              onChange({ title: event.target.value === videoTitle ? undefined : event.target.value })
            }
          />
        </label>
        <label className="field" htmlFor="tv-subtitle">
          <span>Line below the name</span>
          <input
            id="tv-subtitle"
            value={tv.subtitle ?? videoSubtitle}
            onChange={(event) =>
              onChange({ subtitle: event.target.value === videoSubtitle ? undefined : event.target.value })
            }
          />
        </label>
        <label className="tv-check">
          <input
            type="checkbox"
            checked={!tv.hideList}
            onChange={(event) => onChange({ hideList: !event.target.checked || undefined })}
          />
          <span>
            {design === "phonk" || design === "beast" || design === "hustle"
              ? "Show the song name"
              : "Show the song list"}
          </span>
        </label>
      </Group>
      <Group title="Colour">
        <div className="tv-swatches" role="radiogroup" aria-label="Colour">
          <button
            type="button"
            role="radio"
            aria-checked={!tv.theme}
            className="tv-same"
            title="As in the video"
            onClick={() => onChange({ theme: undefined })}
          >
            Video
          </button>
          {(Object.keys(THEMES) as (keyof typeof THEMES)[]).map((id) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={tv.theme === id}
              aria-label={id}
              title={id}
              style={{ background: `linear-gradient(135deg, ${THEMES[id].from}, ${THEMES[id].to})` }}
              onClick={() => onChange({ theme: id })}
            />
          ))}
        </div>
      </Group>
      <Group title="Pictures">
        <PictureRow
          id="tv-photo"
          label="Photo"
          own={Boolean(tv.ownPhoto && own)}
          picture={own}
          onFile={(file) => {
            onPhoto(file);
          }}
          onVideo={() => onChange({ ownPhoto: undefined })}
        />
        {/* Only Play Card has a background picture apart from its photo. */}
        {design === "play" && (
          <PictureRow
            id="tv-back"
            label="Background"
            own={Boolean(tv.ownBack && back)}
            picture={back}
            onFile={(file) => {
              onBack(file);
            }}
            onVideo={() => onChange({ ownBack: undefined })}
          />
        )}
      </Group>
      <Group title="Text layers">
        <div className="tv-texts">
          {texts.map((t) => (
            <button
              key={t.id}
              type="button"
              className={t.id === selected ? "on" : undefined}
              onClick={() => onSelect(t.id === selected ? null : t.id)}
            >
              <b>T</b>
              <span>{t.text.split("\n")[0] || "Text"}</span>
            </button>
          ))}
          <button
            type="button"
            className="tv-add"
            onClick={() => {
              const t = newText(texts.length);
              onChange({ texts: [...texts, t] });
              onSelect(t.id);
            }}
          >
            + Add text
          </button>
        </div>
        {sel ? (
          <div className="tv-edit">
            <textarea
              aria-label="Text"
              rows={2}
              value={sel.text}
              onChange={(event) => setText(sel.id, { text: event.target.value })}
            />
            <label className="tv-range">
              <span>Size</span>
              <input
                type="range"
                min={20}
                max={320}
                value={sel.size}
                style={{ "--filled": `${((sel.size - 20) / 300) * 100}%` } as React.CSSProperties}
                onChange={(event) => setText(sel.id, { size: Number(event.target.value) })}
              />
              <output>{sel.size}</output>
            </label>
            <label className="tv-range">
              <span>Rotate</span>
              <input
                type="range"
                min={-45}
                max={45}
                value={sel.rotate}
                style={{ "--filled": `${((sel.rotate + 45) / 90) * 100}%` } as React.CSSProperties}
                onChange={(event) => setText(sel.id, { rotate: Number(event.target.value) })}
              />
              <output>{sel.rotate}°</output>
            </label>
            <div className="tv-paint">
              <label title="Text colour">
                <input
                  type="color"
                  value={sel.colour}
                  onChange={(event) => setText(sel.id, { colour: event.target.value })}
                />
                <span>Colour</span>
              </label>
              <label title="Outline colour">
                <input
                  type="color"
                  value={sel.strokeColour}
                  onChange={(event) => setText(sel.id, { strokeColour: event.target.value })}
                />
                <span>Outline</span>
              </label>
              <label className="tv-num" title="Outline width">
                <input
                  type="number"
                  min={0}
                  max={30}
                  value={sel.stroke}
                  onChange={(event) => setText(sel.id, { stroke: Math.max(0, Number(event.target.value) || 0) })}
                />
                <i>px</i>
              </label>
            </div>
            <div className="tv-flags">
              <label className="tv-check">
                <input
                  type="checkbox"
                  checked={sel.bold}
                  onChange={(event) => setText(sel.id, { bold: event.target.checked })}
                />
                <span>Bold</span>
              </label>
              <label className="tv-check">
                <input
                  type="checkbox"
                  checked={sel.shadow}
                  onChange={(event) => setText(sel.id, { shadow: event.target.checked })}
                />
                <span>Shadow</span>
              </label>
              <button
                type="button"
                className="link danger"
                onClick={() => {
                  onChange({ texts: texts.filter((t) => t.id !== sel.id) });
                  onSelect(null);
                }}
              >
                Delete
              </button>
            </div>
            <p className="hint small">Drag the text on the picture to move it.</p>
          </div>
        ) : (
          texts.length > 0 && <p className="hint small">Click a text on the picture or in the list to change it.</p>
        )}
      </Group>
    </div>
  );
};
