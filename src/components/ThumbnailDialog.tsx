import { useEffect, useMemo, useRef, useState } from "react";
import { Field, Options, Slider } from "./controls";
import { openPhoto } from "../utils/photo";
import type { Scene } from "../video/renderer";
import * as storage from "../utils/storage";
import {
  MOODS,
  type Series,
  TALL,
  TALL_GRID,
  THUMB,
  THUMB_DEFAULTS,
  type Thumb,
  type ThumbWords,
  drawTallThumbnail,
  drawThumbnail,
  photoRoom,
} from "../video/thumbnail";

type Props = {
  /** Opens on the 9:16 cover instead of the 16:9 thumbnail. */
  tall: boolean;
  photo: ImageBitmap;
  photos: Record<string, ImageBitmap>;
  songs: Scene["songs"];
  onClose: () => void;
};

/** Where the photo comes from: the main photo, one of the songs, or a photo only for the thumbnail. */
const MAIN = "main";
const OWN = "own";
const SMALLEST = 88; // big words below this size cannot be read in a list on a phone

export const ThumbnailDialog = ({ tall: startTall, photo, photos, songs, onClose }: Props) => {
  const dialog = useRef<HTMLDialogElement>(null);
  const picture = useRef<HTMLCanvasElement>(null);
  const tiny = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const [tall, setTall] = useState(startTall);
  const [thumb, setThumb] = useState<Thumb>(storage.loadThumb);
  const [source, setSource] = useState(MAIN);
  const [own, setOwn] = useState<ImageBitmap | null>(null);
  const [logo, setLogo] = useState<ImageBitmap | null>(null);
  const [size, setSize] = useState(SMALLEST);
  const [problem, setProblem] = useState("");
  const change = (part: Partial<Thumb>) => setThumb((t) => ({ ...t, ...part }));

  useEffect(() => {
    dialog.current?.showModal();
    let live = true;
    void (async () => {
      const [savedPhoto, savedLogo] = await Promise.all([
        storage.loadPicture("thumb-photo"),
        storage.loadPicture("thumb-logo"),
      ]);
      const [a, b] = await Promise.all(
        [savedPhoto, savedLogo].map((blob) => (blob ? openPhoto(blob).catch(() => null) : null)),
      );
      if (!live) return;
      // A picture chosen while the saved ones were loading stays.
      if (a) {
        setOwn((now) => now ?? a);
        setSource((now) => (now === MAIN ? OWN : now));
      }
      if (b) setLogo((now) => now ?? b);
    })();
    return () => {
      live = false;
    };
  }, []);

  const shown = (source === OWN ? own : photos[source]) ?? photo;
  const scene = useMemo(() => ({ thumb, photo: shown, logo }), [thumb, shown, logo]);
  useEffect(() => {
    storage.saveThumb(thumb);
  }, [thumb]);
  useEffect(() => {
    if (!picture.current || !tiny.current) return;
    setSize(tall ? drawTallThumbnail(picture.current, scene) : drawThumbnail(picture.current, scene));
    const ctx = tiny.current.getContext("2d")!;
    ctx.imageSmoothingQuality = "high";
    const { width, height } = tiny.current;
    if (tall) ctx.drawImage(picture.current, 0, TALL_GRID.y, TALL.w, TALL_GRID.h, 0, 0, width, height);
    else ctx.drawImage(picture.current, 0, 0, width, height);
  }, [scene, tall]);

  const crop = tall ? "tallFrame" : "frame";
  const smallest = tall ? 110 : SMALLEST;

  const words = thumb.words[thumb.series];
  const setWords = (part: Partial<ThumbWords>) =>
    setThumb((t) => ({ ...t, words: { ...t.words, [t.series]: { ...t.words[t.series], ...part } } }));

  const choose = async (file: File | undefined, kind: "thumb-photo" | "thumb-logo") => {
    if (!file) return;
    try {
      const bitmap = await openPhoto(file);
      if (kind === "thumb-logo") setLogo(bitmap);
      else {
        setOwn(bitmap);
        setSource(OWN);
        change({ frame: THUMB_DEFAULTS.frame, tallFrame: THUMB_DEFAULTS.tallFrame });
      }
      setProblem("");
      void storage.savePicture(kind, file);
    } catch {
      setProblem(`Could not read ${file.name}`);
    }
  };

  const save = () =>
    picture.current?.toBlob(
      (blob) => {
        if (!blob) {
          setProblem("The picture could not be saved. Please try again.");
          return;
        }
        const link = document.createElement("a");
        const name = words.big
          .replace(/\s+/g, " ")
          .replace(/[^\p{L}\p{M}\p{N} _-]/gu, "")
          .trim();
        link.href = URL.createObjectURL(blob);
        link.download = `${name || "thumbnail"} - ${MOODS[thumb.series].name}${tall ? " 9x16" : ""}.jpg`;
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
      },
      "image/jpeg",
      0.93,
    );

  const withPhoto = songs.filter((song) => photos[song.id]);

  return (
    <dialog
      ref={dialog}
      className="thumbmaker"
      aria-labelledby="thumb-title"
      onClose={onClose}
      onDragOver={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
      onDrop={(event) => {
        event.preventDefault();
        event.stopPropagation();
        void choose(
          [...event.dataTransfer.files].find((file) => file.type.startsWith("image/")),
          "thumb-photo",
        );
      }}
    >
      <h2 id="thumb-title">Thumbnail maker</h2>
      <div className={tall ? "thumbgrid tall" : "thumbgrid"}>
        <div>
          <div className="thumbview">
            <canvas
              ref={picture}
              width={tall ? TALL.w : THUMB.w}
              height={tall ? TALL.h : THUMB.h}
              role="img"
              aria-label="Preview of the thumbnail. Drag to move the photo."
              onPointerDown={(event) => {
                event.currentTarget.setPointerCapture(event.pointerId);
                drag.current = { x: event.clientX, y: event.clientY };
              }}
              onPointerMove={(event) => {
                const last = drag.current;
                if (!last) return;
                const rect = event.currentTarget.getBoundingClientRect();
                const dx = (event.clientX - last.x) / rect.width;
                const dy = (event.clientY - last.y) / rect.height;
                drag.current = { x: event.clientX, y: event.clientY };
                setThumb((t) => {
                  const room = photoRoom(shown, t[crop].zoom, tall);
                  const step = (value: number, delta: number, space: number) =>
                    space > 0.001 ? Math.min(1, Math.max(0, value - delta / space)) : value;
                  return {
                    ...t,
                    [crop]: { ...t[crop], x: step(t[crop].x, dx, room.x), y: step(t[crop].y, dy, room.y) },
                  };
                });
              }}
              onPointerUp={() => (drag.current = null)}
              onPointerCancel={() => (drag.current = null)}
            />
            {!tall && <span aria-hidden="true">30:33</span>}
          </div>
          <div className="thumbsmall">
            <div className="thumbview">
              <canvas
                ref={tiny}
                width={tall ? 315 : 420}
                height={tall ? 420 : 236}
                role="img"
                aria-label="The thumbnail at the size of a list"
              />
              {!tall && <span aria-hidden="true">30:33</span>}
            </div>
            <p className="hint">
              {tall
                ? "This is how it looks on a TikTok profile, which shows only the middle part."
                : "This is how small it looks on YouTube. The time is added by YouTube and is not in the saved picture."}
            </p>
          </div>
          {size > 0 && size < smallest && (
            <p className="problem" role="status">
              The big words are getting small. Two to four short words work best.
            </p>
          )}
          {problem && (
            <p className="problem" role="alert">
              {problem}
            </p>
          )}
        </div>

        <div className="thumbsettings">
          <Options
            name="thumb-shape"
            label="Shape"
            value={tall ? "tall" : "wide"}
            options={[
              ["wide", "YouTube 16:9"],
              ["tall", "TikTok 9:16"],
            ]}
            onChange={(shape) => setTall(shape === "tall")}
          />
          <Options
            name="series"
            label="Series"
            value={thumb.series}
            options={(Object.keys(MOODS) as Series[]).map((id) => [id, MOODS[id].name] as const)}
            onChange={(series) => change({ series })}
          />
          <label className="field" htmlFor="thumb-big">
            <span>Big words (Enter starts a new line)</span>
            <textarea
              id="thumb-big"
              rows={2}
              value={words.big}
              onChange={(event) => setWords({ big: event.target.value })}
            />
          </label>
          <Field id="thumb-small" label="Small label" value={words.small} onChange={(small) => setWords({ small })} />
          <label className="upload">
            <input
              id="thumb-photo"
              type="file"
              accept="image/*"
              onChange={(event) => {
                void choose(event.target.files?.[0], "thumb-photo");
                event.target.value = "";
              }}
            />
            <strong>Choose photo</strong>
            <span>One large face works best</span>
          </label>
          {(own || withPhoto.length > 0) && (
            <label className="field" htmlFor="thumb-source">
              <span>Photo in use</span>
              <select id="thumb-source" value={source} onChange={(event) => setSource(event.target.value)}>
                {own && <option value={OWN}>Photo for the thumbnail</option>}
                <option value={MAIN}>Main photo of the video</option>
                {withPhoto.map((song) => (
                  <option key={song.id} value={song.id}>
                    {song.title}
                  </option>
                ))}
              </select>
            </label>
          )}
          <Slider
            id="thumb-zoom"
            label="Zoom (drag the preview to move the photo)"
            min={1}
            max={3}
            value={thumb[crop].zoom}
            onChange={(zoom) => change({ [crop]: { ...thumb[crop], zoom } })}
          />
          {!tall && (
            <Options
              name="thumb-side"
              label="Words on the"
              value={thumb.side}
              options={[
                ["left", "Left"],
                ["right", "Right"],
              ]}
              onChange={(side) => change({ side })}
            />
          )}
          {!logo && (
            <Field id="thumb-brand" label="Channel name" value={thumb.brand} onChange={(brand) => change({ brand })} />
          )}
          <div className="thumblogo">
            <label className="upload">
              <input
                id="thumb-logo"
                type="file"
                accept="image/*"
                onChange={(event) => {
                  void choose(event.target.files?.[0], "thumb-logo");
                  event.target.value = "";
                }}
              />
              <strong>{logo ? "Change logo" : "Use a logo instead"}</strong>
              <span>PNG without background looks best</span>
            </label>
            {logo && (
              <button
                type="button"
                onClick={() => {
                  setLogo(null);
                  void storage.savePicture("thumb-logo", null);
                }}
              >
                Remove logo
              </button>
            )}
          </div>
        </div>
      </div>
      <div className="actions">
        <button type="button" onClick={() => dialog.current?.close()}>
          Close
        </button>
        <button type="button" className="main" onClick={save}>
          Save thumbnail
        </button>
      </div>
    </dialog>
  );
};
