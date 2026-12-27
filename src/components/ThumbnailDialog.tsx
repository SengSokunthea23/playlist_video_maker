import { useEffect, useMemo, useRef, useState } from "react";
import { Field, Group, Options, Slider } from "./controls";
import { openPhoto } from "../utils/photo";
import { Renderer, type Scene, sizeOf, totalFrames } from "../video/renderer";
import { FPS, clock } from "../video/audio";
import * as storage from "../utils/storage";
import { family, fullTitle } from "../utils/draw";
import { FileRow, ThumbVideoPanel } from "./ThumbVideoPanel";
import {
  MOODS,
  type Series,
  TALL,
  TALL_GRID,
  THUMB,
  THUMB_DEFAULTS,
  EXPORT_SCALES,
  type Thumb,
  type ThumbExport,
  exportScale,
  type ThumbText,
  type ThumbVideo,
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
  /** The video as it is drawn now: the thumbnail can be its own design, with no song playing. */
  video: Scene | null;
  onClose: () => void;
};

/** Where the photo comes from: the main photo, one of the songs, or a photo only for the thumbnail. */
const MAIN = "main";
const OWN = "own";
const DEFAULT_EXPORTS: ThumbExport[] = [{ scale: "1x", format: "jpg", suffix: "" }];
const MIME: Record<ThumbExport["format"], string> = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" };
const SMALLEST = 88; // big words below this size cannot be read in a list on a phone

type Box = { id: string; x: number; y: number; w: number; h: number; rotate: number };
/** Draws your own lines of text on the picture; returns where each one is, in canvas pixels. */
const drawTexts = (canvas: HTMLCanvasElement, texts: ThumbText[], font: string): Box[] => {
  const ctx = canvas.getContext("2d")!;
  const k = canvas.width / 1280;
  return texts.map((t) => {
    const size = t.size * k;
    const lines = t.text.split("\n");
    const lineH = size * 1.2;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.translate(t.x * canvas.width, t.y * canvas.height);
    ctx.rotate((t.rotate * Math.PI) / 180);
    ctx.font = `${t.bold ? 800 : 500} ${size}px ${font}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    const w = Math.max(...lines.map((line) => ctx.measureText(line).width), size * 0.5);
    const h = lineH * lines.length;
    lines.forEach((line, i) => {
      const y = (i - (lines.length - 1) / 2) * lineH;
      if (t.shadow) {
        ctx.shadowColor = "rgba(0,0,0,0.55)";
        ctx.shadowBlur = size * 0.18;
        ctx.shadowOffsetY = size * 0.05;
      }
      if (t.stroke > 0) {
        ctx.strokeStyle = t.strokeColour;
        ctx.lineWidth = t.stroke * 2 * k;
        ctx.strokeText(line, 0, y);
        ctx.shadowColor = "transparent";
      }
      ctx.fillStyle = t.colour;
      ctx.fillText(line, 0, y);
      ctx.shadowColor = "transparent";
    });
    ctx.restore();
    const pad = t.stroke * k + size * 0.08;
    return { id: t.id, x: t.x * canvas.width, y: t.y * canvas.height, w: w + pad * 2, h: h + pad, rotate: t.rotate };
  });
};

export const ThumbnailDialog = ({ tall: startTall, photo, photos, songs, video, onClose }: Props) => {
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
  const [back, setBack] = useState<ImageBitmap | null>(null);
  const [selText, setSelText] = useState<string | null>(null);
  const [boxes, setBoxes] = useState<Box[]>([]);
  const textDrag = useRef<{ id: string; dx: number; dy: number } | null>(null);
  const change = (part: Partial<Thumb>) => setThumb((t) => ({ ...t, ...part }));
  const tv: ThumbVideo = thumb.video ?? {};
  const changeTv = (part: Partial<ThumbVideo>) =>
    setThumb((t) => {
      const next: ThumbVideo = { ...t.video, ...part };
      for (const key of Object.keys(next) as (keyof ThumbVideo)[]) if (next[key] === undefined) delete next[key];
      return { ...t, video: next };
    });

  useEffect(() => {
    dialog.current?.showModal();
    let live = true;
    void (async () => {
      const [savedPhoto, savedLogo, savedBack] = await Promise.all([
        storage.loadPicture("thumb-photo"),
        storage.loadPicture("thumb-logo"),
        storage.loadPicture("thumb-back"),
      ]);
      const [a, b, c] = await Promise.all(
        [savedPhoto, savedLogo, savedBack].map((blob) => (blob ? openPhoto(blob).catch(() => null) : null)),
      );
      if (!live) return;
      if (c) setBack((now) => now ?? c);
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
  // "From the video": the design of the video itself, every song in its list and none playing,
  // with every layer in place (the timeline's comings and goings left out). Its shape is the video's.
  const fromVideo = Boolean(video) && thumb.fromVideo !== false;
  const ownPhoto = tv.ownPhoto && own;
  const ownBack = tv.ownBack && back;
  const still = useMemo<Scene | null>(() => {
    if (!video) return null;
    const look = video.settings.look;
    return {
      ...video,
      still: true,
      // The thumbnail's own photo and background, in place of the video's and its songs'.
      photo: ownPhoto || video.photo,
      photos: ownPhoto ? {} : video.photos,
      backdrop: ownBack || video.backdrop,
      backdrops: ownBack ? {} : video.backdrops,
      settings: {
        ...video.settings,
        words: {
          ...video.settings.words,
          title: tv.title ?? fullTitle(video.settings.words),
          subtitle: tv.subtitle ?? video.settings.words.subtitle,
        },
        look: {
          ...look,
          timeline: undefined,
          theme: tv.theme ?? look.theme,
          hidden: tv.hideList ? [...(look.hidden ?? []), "list"] : look.hidden,
        },
      },
    };
  }, [video, ownPhoto, ownBack, tv.title, tv.subtitle, tv.theme, tv.hideList]);
  const font = family(video?.settings.look.khmerFont ?? "kantumruy");
  const shapeTall = fromVideo ? video?.settings.layout === "portrait" : tall;
  const length = clock(totalFrames(songs) / FPS);
  const scene = useMemo(() => ({ thumb, photo: shown, logo }), [thumb, shown, logo]);
  useEffect(() => {
    storage.saveThumb(thumb);
  }, [thumb]);
  useEffect(() => {
    if (!picture.current || !tiny.current) return;
    if (fromVideo && still) {
      // Partway into the first song, so the music spectrum has a shape.
      const first = still.songs[0];
      const renderer = new Renderer(picture.current, (shapeTall ? TALL.w : THUMB.w) / sizeOf(still.settings).w);
      renderer.draw(still, first ? Math.floor(first.frames * 0.4) : 0);
      setBoxes(drawTexts(picture.current, tv.texts ?? [], font));
      setSize(0);
    } else {
      setSize(tall ? drawTallThumbnail(picture.current, scene) : drawThumbnail(picture.current, scene));
      setBoxes([]);
    }
    const ctx = tiny.current.getContext("2d")!;
    ctx.imageSmoothingQuality = "high";
    const { width, height } = tiny.current;
    ctx.clearRect(0, 0, width, height);
    if (shapeTall) ctx.drawImage(picture.current, 0, TALL_GRID.y, TALL.w, TALL_GRID.h, 0, 0, width, height);
    else ctx.drawImage(picture.current, 0, 0, width, height);
  }, [scene, tall, fromVideo, still, shapeTall, tv.texts, font]);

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

  // Export, as in a design tool: each row is one file, with its size, format and name ending.
  const exports = thumb.exports?.length ? thumb.exports : DEFAULT_EXPORTS;
  const setExports = (next: ThumbExport[]) => change({ exports: next });
  const base = shapeTall ? TALL : THUMB;
  const pixels = (row: ThumbExport) => {
    const k = exportScale(row.scale, base.w, base.h);
    return { w: Math.round(base.w * k), h: Math.round(base.h * k), k };
  };
  const [saved, setSaved] = useState("");
  /** The picture drawn again at the size of an export, so a bigger file is sharp, not stretched. */
  const drawAt = (k: number) => {
    const out = document.createElement("canvas");
    if (fromVideo && still) {
      out.width = Math.round(base.w * k);
      out.height = Math.round(base.h * k);
      const first = still.songs[0];
      new Renderer(out, out.width / sizeOf(still.settings).w).draw(still, first ? Math.floor(first.frames * 0.4) : 0);
      drawTexts(out, tv.texts ?? [], font);
    } else if (tall) drawTallThumbnail(out, scene, k);
    else drawThumbnail(out, scene, k);
    return out;
  };
  const save = async () => {
    const name =
      (fromVideo ? (tv.title ?? (video ? fullTitle(video.settings.words) : "")) : words.big)
        .replace(/\s+/g, " ")
        .replace(/[^\p{L}\p{M}\p{N} _-]/gu, "")
        .trim() || "thumbnail";
    const stem = fromVideo
      ? `${name}${shapeTall ? " 9x16" : ""}`
      : `${name} - ${MOODS[thumb.series].name}${tall ? " 9x16" : ""}`;
    const used = new Set<string>();
    const done: string[] = [];
    for (const row of exports) {
      const { k } = pixels(row);
      const blob = await new Promise<Blob | null>((resolve) =>
        drawAt(k).toBlob(resolve, MIME[row.format], row.format === "png" ? undefined : 0.93),
      );
      if (!blob) {
        setProblem(`The ${row.scale} ${row.format.toUpperCase()} could not be made. A smaller size may work.`);
        continue;
      }
      // Two files with the same name: the second one gets its size in its name.
      let file = `${stem}${row.suffix}.${row.format}`;
      if (used.has(file)) file = `${stem}${row.suffix} @${row.scale}.${row.format}`;
      used.add(file);
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = file;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
      done.push(
        `${file} (${blob.size < 1e6 ? `${Math.round(blob.size / 1024)} KB` : `${(blob.size / 1048576).toFixed(1)} MB`})`,
      );
      if (!shapeTall && blob.size > 2 * 1048576)
        setProblem(`${file} is over 2 MB, the most YouTube takes. Use JPG or a smaller size.`);
    }
    setSaved(done.length ? `Saved ${done.join(", ")}` : "");
  };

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
      <div className={shapeTall ? "thumbgrid tall" : "thumbgrid"}>
        <div>
          <div className="thumbview">
            <canvas
              ref={picture}
              width={shapeTall ? TALL.w : THUMB.w}
              height={shapeTall ? TALL.h : THUMB.h}
              role="img"
              aria-label={fromVideo ? "Preview of the thumbnail" : "Preview of the thumbnail. Drag to move the photo."}
              style={fromVideo ? { cursor: "default" } : undefined}
              onPointerDown={(event) => {
                if (fromVideo) {
                  // A text of your own under the pointer is picked and dragged; elsewhere nothing is.
                  const el = event.currentTarget;
                  const rect = el.getBoundingClientRect();
                  const px = ((event.clientX - rect.left) / rect.width) * el.width;
                  const py = ((event.clientY - rect.top) / rect.height) * el.height;
                  const hit = [...boxes]
                    .reverse()
                    .find((b) => Math.abs(px - b.x) <= b.w / 2 && Math.abs(py - b.y) <= b.h / 2);
                  setSelText(hit?.id ?? null);
                  if (hit) {
                    el.setPointerCapture(event.pointerId);
                    textDrag.current = { id: hit.id, dx: px - hit.x, dy: py - hit.y };
                  }
                  return;
                }
                event.currentTarget.setPointerCapture(event.pointerId);
                drag.current = { x: event.clientX, y: event.clientY };
              }}
              onPointerMove={(event) => {
                const moving = textDrag.current;
                if (moving) {
                  const el = event.currentTarget;
                  const rect = el.getBoundingClientRect();
                  const x = ((event.clientX - rect.left) / rect.width) * el.width - moving.dx;
                  const y = ((event.clientY - rect.top) / rect.height) * el.height - moving.dy;
                  const clampTo = (v: number) => Math.min(1, Math.max(0, v));
                  changeTv({
                    texts: (tv.texts ?? []).map((t) =>
                      t.id === moving.id ? { ...t, x: clampTo(x / el.width), y: clampTo(y / el.height) } : t,
                    ),
                  });
                  return;
                }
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
              onPointerUp={() => {
                drag.current = null;
                textDrag.current = null;
              }}
              onPointerCancel={() => {
                drag.current = null;
                textDrag.current = null;
              }}
            />
            {fromVideo &&
              boxes
                .filter((b) => b.id === selText)
                .map((b) => (
                  <i
                    key={b.id}
                    className="thumbsel"
                    aria-hidden="true"
                    style={{
                      left: `${((b.x - b.w / 2) / (picture.current?.width ?? 1)) * 100}%`,
                      top: `${((b.y - b.h / 2) / (picture.current?.height ?? 1)) * 100}%`,
                      width: `${(b.w / (picture.current?.width ?? 1)) * 100}%`,
                      height: `${(b.h / (picture.current?.height ?? 1)) * 100}%`,
                      transform: `rotate(${b.rotate}deg)`,
                    }}
                  />
                ))}
            {!shapeTall && <span aria-hidden="true">{length}</span>}
          </div>
          <div className="thumbsmall">
            <div className="thumbview">
              <canvas
                ref={tiny}
                width={shapeTall ? 315 : 420}
                height={shapeTall ? 420 : 236}
                role="img"
                aria-label="The thumbnail at the size of a list"
              />
              {!shapeTall && <span aria-hidden="true">{length}</span>}
            </div>
            <p className="hint">
              {shapeTall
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
          {video && (
            <Options
              name="thumb-kind"
              label="Picture"
              value={fromVideo ? "video" : "design"}
              options={[
                ["video", "From the video"],
                ["design", "Designed cover"],
              ]}
              onChange={(kind) => change({ fromVideo: kind === "video" })}
            />
          )}
          {fromVideo && video && (
            <ThumbVideoPanel
              tv={tv}
              videoTitle={fullTitle(video.settings.words)}
              videoSubtitle={video.settings.words.subtitle}
              own={own}
              back={back}
              selected={selText}
              onChange={changeTv}
              onSelect={setSelText}
              onPhoto={(file) => void choose(file, "thumb-photo")}
              onBack={(file) => {
                void openPhoto(file)
                  .then((bitmap) => {
                    setBack(bitmap);
                    void storage.savePicture("thumb-back", file);
                  })
                  .catch(() => setProblem(`Could not read ${file.name}`));
              }}
            />
          )}
          {!fromVideo && (
            <div className="thumbvideo">
              <Group title="Shape and style">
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
              </Group>
              <Group title="Words">
                <label className="field" htmlFor="thumb-big">
                  <span>Big words (Enter starts a new line)</span>
                  <textarea
                    id="thumb-big"
                    rows={2}
                    value={words.big}
                    onChange={(event) => setWords({ big: event.target.value })}
                  />
                </label>
                <Field
                  id="thumb-small"
                  label="Small label"
                  value={words.small}
                  onChange={(small) => setWords({ small })}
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
              </Group>
              <Group title="Photo">
                <FileRow
                  id="thumb-photo"
                  label="Photo"
                  note="One large face works best"
                  picture={shown}
                  button={own ? "Replace" : "Choose"}
                  onFile={(file) => void choose(file, "thumb-photo")}
                />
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
                  label="Zoom"
                  min={1}
                  max={3}
                  value={thumb[crop].zoom}
                  onChange={(zoom) => change({ [crop]: { ...thumb[crop], zoom } })}
                />
                <p className="hint small">Drag the preview to move the photo.</p>
              </Group>
              <Group title="Channel">
                {!logo && (
                  <Field
                    id="thumb-brand"
                    label="Channel name"
                    value={thumb.brand}
                    onChange={(brand) => change({ brand })}
                  />
                )}
                <FileRow
                  id="thumb-logo"
                  label="Logo"
                  note={logo ? "Shown instead of the name" : "PNG without background looks best"}
                  picture={logo}
                  fit="contain"
                  button={logo ? "Replace" : "Choose"}
                  onFile={(file) => void choose(file, "thumb-logo")}
                  remove="Use the channel name"
                  onRemove={
                    logo
                      ? () => {
                          setLogo(null);
                          void storage.savePicture("thumb-logo", null);
                        }
                      : undefined
                  }
                />
              </Group>
            </div>
          )}
          <details className="group thumbexport" open>
            <summary>
              Export
              <button
                type="button"
                className="icon"
                aria-label="Add an export"
                title="Add an export"
                onClick={(event) => {
                  event.preventDefault();
                  const last = exports[exports.length - 1];
                  const next = EXPORT_SCALES[Math.min(EXPORT_SCALES.indexOf(last.scale as never) + 1, 6)] ?? "2x";
                  setExports([...exports, { scale: next, format: last.format, suffix: `@${next}` }]);
                }}
              >
                +
              </button>
            </summary>
            <div>
              {exports.map((row, i) => {
                const size = pixels(row);
                const set = (part: Partial<ThumbExport>) =>
                  setExports(
                    exports.map((r, j) => {
                      if (j !== i) return r;
                      // A suffix made from the size follows the size.
                      const follow = part.scale && r.suffix === `@${r.scale}`;
                      return { ...r, ...part, ...(follow ? { suffix: `@${part.scale}` } : {}) };
                    }),
                  );
                return (
                  <div className="exportrow" key={i}>
                    <select
                      aria-label="Size"
                      value={row.scale}
                      onChange={(event) => set({ scale: event.target.value })}
                    >
                      {EXPORT_SCALES.map((sc) => (
                        <option key={sc} value={sc}>
                          {sc}
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="Format"
                      value={row.format}
                      onChange={(event) => set({ format: event.target.value as ThumbExport["format"] })}
                    >
                      <option value="jpg">JPG</option>
                      <option value="png">PNG</option>
                      <option value="webp">WEBP</option>
                    </select>
                    <input
                      aria-label="Suffix: added to the end of the file name"
                      placeholder="Suffix"
                      value={row.suffix}
                      onChange={(event) => set({ suffix: event.target.value })}
                    />
                    <button
                      type="button"
                      className="icon"
                      aria-label="Remove this export"
                      title="Remove this export"
                      disabled={exports.length < 2}
                      onClick={() => setExports(exports.filter((_, j) => j !== i))}
                    >
                      −
                    </button>
                    <small>
                      {size.w} × {size.h} px
                    </small>
                  </div>
                );
              })}
              <p className="hint small">
                {shapeTall
                  ? "TikTok shows covers at 1080 × 1920: 1x is that size."
                  : "YouTube asks for 1280 × 720 (1x), JPG or PNG, under 2 MB. Bigger sizes are drawn sharp, not stretched."}
              </p>
            </div>
          </details>
        </div>
      </div>
      {saved && (
        <p className="thumbsaved" role="status">
          {saved}
        </p>
      )}
      <div className="actions">
        <button type="button" onClick={() => dialog.current?.close()}>
          Close
        </button>
        <button type="button" className="main" onClick={() => void save()}>
          {exports.length > 1
            ? `Save ${exports.length} files`
            : `Save ${exports[0].scale} ${exports[0].format.toUpperCase()}`}
        </button>
      </div>
    </dialog>
  );
};
