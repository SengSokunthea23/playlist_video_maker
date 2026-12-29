import { useEffect, useMemo, useRef, useState } from "react";
import { Options } from "./controls";
import { openPhoto } from "../utils/photo";
import { Renderer, type Scene, sizeOf, totalFrames } from "../video/renderer";
import { FPS, clock } from "../video/audio";
import * as storage from "../utils/storage";
import { family, fullTitle } from "../utils/draw";
import { ThumbVideoPanel } from "./ThumbVideoPanel";
import {
  TALL,
  TALL_GRID,
  THUMB,
  EXPORT_SCALES,
  type Thumb,
  type ThumbExport,
  exportScale,
  type ThumbText,
  type ThumbVideo,
} from "../video/thumbnail";

type Props = {
  /** The video as it is drawn now; the thumbnail is made from its design, with no song playing. */
  video: Scene;
  onClose: () => void;
};

const DEFAULT_EXPORTS: ThumbExport[] = [{ scale: "1x", format: "jpg", suffix: "" }];
const MIME: Record<ThumbExport["format"], string> = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" };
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

export const ThumbnailDialog = ({ video, onClose }: Props) => {
  const dialog = useRef<HTMLDialogElement>(null);
  const picture = useRef<HTMLCanvasElement>(null);
  const tiny = useRef<HTMLCanvasElement>(null);
  const [tall, setTall] = useState(video.settings.layout === "portrait");
  const [thumb, setThumb] = useState<Thumb>(storage.loadThumb);
  const [own, setOwn] = useState<ImageBitmap | null>(null);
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
      const saved = await Promise.all([storage.loadPicture("thumb-photo"), storage.loadPicture("thumb-back")]);
      const [a, b] = await Promise.all(saved.map((blob) => (blob ? openPhoto(blob).catch(() => null) : null)));
      if (!live) return;
      // A picture chosen while the saved ones were loading stays.
      if (a) setOwn((now) => now ?? a);
      if (b) setBack((now) => now ?? b);
    })();
    return () => {
      live = false;
    };
  }, []);

  // The design of the video itself, every song in its list and none playing, with every layer in
  // place (the timeline's comings and goings left out). It opens in the video's shape.
  const ownPhoto = tv.ownPhoto && own;
  const ownBack = tv.ownBack && back;
  const still = useMemo<Scene>(() => {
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
        layout: tall ? "portrait" : "landscape",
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
  }, [video, tall, ownPhoto, ownBack, tv.title, tv.subtitle, tv.theme, tv.hideList]);
  const font = family(video.settings.look.khmerFont);
  const length = clock(totalFrames(video.songs) / FPS);
  useEffect(() => {
    storage.saveThumb(thumb);
  }, [thumb]);
  useEffect(() => {
    if (!picture.current || !tiny.current) return;
    // Partway into the first song, so the music spectrum has a shape.
    const first = still.songs[0];
    const renderer = new Renderer(picture.current, (tall ? TALL.w : THUMB.w) / sizeOf(still.settings).w);
    renderer.draw(still, first ? Math.floor(first.frames * 0.4) : 0);
    setBoxes(drawTexts(picture.current, tv.texts ?? [], font));
    const ctx = tiny.current.getContext("2d")!;
    ctx.imageSmoothingQuality = "high";
    const { width, height } = tiny.current;
    ctx.clearRect(0, 0, width, height);
    if (tall) ctx.drawImage(picture.current, 0, TALL_GRID.y, TALL.w, TALL_GRID.h, 0, 0, width, height);
    else ctx.drawImage(picture.current, 0, 0, width, height);
  }, [tall, still, tv.texts, font]);

  const choose = async (file: File | undefined, kind: "thumb-photo" | "thumb-back") => {
    if (!file) return;
    try {
      const bitmap = await openPhoto(file);
      if (kind === "thumb-photo") {
        setOwn(bitmap);
        changeTv({ ownPhoto: true });
      } else {
        setBack(bitmap);
        changeTv({ ownBack: true });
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
  const base = tall ? TALL : THUMB;
  const pixels = (row: ThumbExport) => {
    const k = exportScale(row.scale, base.w, base.h);
    return { w: Math.round(base.w * k), h: Math.round(base.h * k), k };
  };
  const [saved, setSaved] = useState("");
  /** The picture drawn again at the size of an export, so a bigger file is sharp, not stretched. */
  const drawAt = (k: number) => {
    const out = document.createElement("canvas");
    out.width = Math.round(base.w * k);
    out.height = Math.round(base.h * k);
    const first = still.songs[0];
    new Renderer(out, out.width / sizeOf(still.settings).w).draw(still, first ? Math.floor(first.frames * 0.4) : 0);
    drawTexts(out, tv.texts ?? [], font);
    return out;
  };
  const save = async () => {
    const name =
      (tv.title ?? fullTitle(video.settings.words))
        .replace(/\s+/g, " ")
        .replace(/[^\p{L}\p{M}\p{N} _-]/gu, "")
        .trim() || "thumbnail";
    const stem = `${name}${tall ? " 9x16" : ""}`;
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
      if (!tall && blob.size > 2 * 1048576)
        setProblem(`${file} is over 2 MB, the most YouTube takes. Use JPG or a smaller size.`);
    }
    setSaved(done.length ? `Saved ${done.join(", ")}` : "");
  };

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
              aria-label="Preview of the thumbnail. Your own texts can be dragged."
              onPointerDown={(event) => {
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
              }}
              onPointerMove={(event) => {
                const moving = textDrag.current;
                if (!moving) return;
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
              }}
              onPointerUp={() => {
                textDrag.current = null;
              }}
              onPointerCancel={() => {
                textDrag.current = null;
              }}
            />
            {boxes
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
            {!tall && <span aria-hidden="true">{length}</span>}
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
              {!tall && <span aria-hidden="true">{length}</span>}
            </div>
            <p className="hint">
              {tall
                ? "This is how it looks on a TikTok profile, which shows only the middle part."
                : "This is how small it looks on YouTube. The time is added by YouTube and is not in the saved picture."}
            </p>
          </div>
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
          <ThumbVideoPanel
            tv={tv}
            design={video.settings.look.design}
            videoTitle={fullTitle(video.settings.words)}
            videoSubtitle={video.settings.words.subtitle}
            own={own}
            back={back}
            selected={selText}
            onChange={changeTv}
            onSelect={setSelText}
            onPhoto={(file) => void choose(file, "thumb-photo")}
            onBack={(file) => void choose(file, "thumb-back")}
          />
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
                {tall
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
