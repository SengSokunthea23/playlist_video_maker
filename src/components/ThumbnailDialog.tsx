import { useEffect, useMemo, useRef, useState } from "react";
import { Options } from "./controls";
import { openPhoto } from "../utils/photo";
import { drawWhole } from "../video/overlay";
import { Renderer, type Scene, sizeOf, totalFrames } from "../video/renderer";
import { THUMB_LIMIT, type TextBox, drawCover, loadCoverPictures } from "../video/cover";
import { FPS, clock } from "../video/audio";
import { keyOf } from "../video/themes";
import * as storage from "../utils/storage";
import { fullTitle } from "../utils/draw";
import { ThumbVideoPanel } from "./ThumbVideoPanel";
import {
  TALL,
  TALL_GRID,
  THUMB,
  EXPORT_SCALES,
  type Thumb,
  type ThumbExport,
  exportScale,
  type CoverSource,
  type ThumbVideo,
} from "../video/thumbnail";

type Props = {
  /** The video as it is drawn now; the thumbnail is made from its design, with no song playing. */
  video: Scene;
  onClose: () => void;
};

// 3x is 3840 × 2160, the size YouTube recommends.
const DEFAULT_EXPORTS: ThumbExport[] = [{ scale: "3x", format: "jpg", suffix: "" }];
const FRAMES = 10;
const MIME: Record<ThumbExport["format"], string> = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" };
export const ThumbnailDialog = ({ video, onClose }: Props) => {
  const dialog = useRef<HTMLDialogElement>(null);
  /** The template the cover belongs to. */
  const slot = keyOf(video.settings.look);
  const picture = useRef<HTMLCanvasElement>(null);
  const tiny = useRef<HTMLCanvasElement>(null);
  const [tall, setTall] = useState(video.settings.layout === "portrait");
  const [thumb, setThumb] = useState<Thumb>(() => storage.loadThumb(slot));
  // Earlier versions had one cover for every template: it can be taken into this one while it has none.
  const [old] = useState(storage.loadOldThumb);
  const plain = !thumb.cover && !Object.keys(thumb.video ?? {}).length;
  const [own, setOwn] = useState<ImageBitmap | null>(null);
  const [problem, setProblem] = useState("");
  const [back, setBack] = useState<ImageBitmap | null>(null);
  const [local, setLocal] = useState<ImageBitmap | null>(null);
  const strip = useRef<HTMLCanvasElement>(null);
  const [selText, setSelText] = useState<string | null>(null);
  const [boxes, setBoxes] = useState<TextBox[]>([]);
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
      const { own: a, back: b, local: c } = await loadCoverPictures(slot);
      if (!live) return;
      // A picture chosen while the saved ones were loading stays.
      if (a) setOwn((now) => now ?? a);
      if (b) setBack((now) => now ?? b);
      if (c) setLocal((now) => now ?? c);
    })();
    return () => {
      live = false;
    };
  }, []);

  const cover: CoverSource = thumb.cover ?? { from: "design" };
  const setCover = (part: Partial<CoverSource>) => change({ cover: { ...cover, ...part } });
  const pictures = useMemo(() => ({ own, back, local }), [own, back, local]);
  const length = clock(totalFrames(video.songs) / FPS);
  useEffect(() => {
    storage.saveThumb(slot, thumb);
  }, [slot, thumb]);
  useEffect(() => {
    if (!picture.current || !tiny.current) return;
    let live = true;
    void drawWhole(video, () => {
      if (!live || !picture.current || !tiny.current) return;
      setBoxes(drawCover(picture.current, video, thumb, pictures, tall));
      const ctx = tiny.current.getContext("2d")!;
      ctx.imageSmoothingQuality = "high";
      const { width, height } = tiny.current;
      ctx.clearRect(0, 0, width, height);
      if (tall) ctx.drawImage(picture.current, 0, TALL_GRID.y, TALL.w, TALL_GRID.h, 0, 0, width, height);
      else ctx.drawImage(picture.current, 0, 0, width, height);
    });
    return () => {
      live = false;
    };
  }, [tall, video, thumb, pictures]);
  // The moments of the video to pick from, side by side.
  useEffect(() => {
    const out = strip.current;
    const total = totalFrames(video.songs);
    if (!out || !total || cover.from !== "video") return;
    const small = document.createElement("canvas");
    // Small pictures, drawn at once: without the overlay videos, whose frames have to be read first.
    const scene: Scene = {
      ...video,
      overlays: undefined,
      settings: { ...video.settings, layout: tall ? "portrait" : "landscape" },
    };
    const renderer = new Renderer(small, 160 / sizeOf(scene.settings).w);
    const ctx = out.getContext("2d")!;
    const w = out.width / FRAMES;
    for (let i = 0; i < FRAMES; i++) {
      renderer.draw(scene, Math.floor(((i + 0.5) / FRAMES) * total));
      // The middle of the picture, cut to the width of its place in the strip.
      const cut = Math.min(small.width, (small.height * w) / out.height);
      ctx.drawImage(small, (small.width - cut) / 2, 0, cut, small.height, i * w, 0, w, out.height);
    }
  }, [video, tall, cover.from]);

  const choose = async (file: File | undefined, kind: "thumb-photo" | "thumb-back" | "thumb-local") => {
    if (!file) return;
    try {
      const bitmap = await openPhoto(file);
      if (kind === "thumb-photo") {
        setOwn(bitmap);
        changeTv({ ownPhoto: true });
      } else if (kind === "thumb-back") {
        setBack(bitmap);
        changeTv({ ownBack: true });
      } else {
        setLocal(bitmap);
        setCover({ from: "local" });
      }
      setProblem("");
      void storage.savePicture(`${kind}:${slot}`, file);
    } catch {
      setProblem(`Could not read ${file.name}`);
    }
  };

  const takeOld = async () => {
    if (!old) return;
    await storage.copyThumb(null, slot);
    const { own: a, back: b, local: c } = await loadCoverPictures(slot);
    setOwn(a ?? null);
    setBack(b ?? null);
    setLocal(c ?? null);
    change(old);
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
  const drawAt = async (k: number) => {
    const out = document.createElement("canvas");
    await drawWhole(video, () => drawCover(out, video, thumb, pictures, tall, k));
    return out;
  };
  const save = async () => {
    const name =
      (tv.title ?? fullTitle(video.settings.words, video.settings.look.design))
        .replace(/\s+/g, " ")
        .replace(/[^\p{L}\p{M}\p{N} _-]/gu, "")
        .trim() || "thumbnail";
    const stem = `${name}${tall ? " 9x16" : ""}`;
    const used = new Set<string>();
    const done: string[] = [];
    for (const row of exports) {
      const { k } = pixels(row);
      const out = await drawAt(k);
      const blob = await new Promise<Blob | null>((resolve) =>
        out.toBlob(resolve, MIME[row.format], row.format === "png" ? undefined : 0.93),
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
      if (!tall && blob.size > THUMB_LIMIT)
        setProblem(`${file} is over 50 MB, the most YouTube takes. Use JPG or a smaller size.`);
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
          cover.from === "local" ? "thumb-local" : "thumb-photo",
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
          <div className="coverfrom">
            <div className="exseg" role="radiogroup" aria-label="Cover picture">
              {(
                [
                  ["design", "Design"],
                  ["video", "Select from video"],
                  ["local", "Local"],
                ] as const
              ).map(([value, text]) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={cover.from === value}
                  onClick={() => setCover({ from: value })}
                >
                  {text}
                </button>
              ))}
            </div>
            {cover.from === "video" && (
              <div className="filmstrip">
                <canvas ref={strip} width={900} height={64} aria-hidden="true" />
                <input
                  type="range"
                  aria-label="Moment of the video"
                  min={0}
                  max={0.999}
                  step={0.001}
                  value={cover.at ?? 0}
                  onChange={(event) => setCover({ at: Number(event.target.value) })}
                />
                <small>
                  {clock(((cover.at ?? 0) * totalFrames(video.songs)) / FPS)} of {length}
                </small>
              </div>
            )}
            {cover.from === "local" && (
              <label className="localpick">
                <input
                  type="file"
                  accept="image/*"
                  onChange={(event) => {
                    void choose(event.target.files?.[0], "thumb-local");
                    event.target.value = "";
                  }}
                />
                {local ? "Choose another picture" : "Choose a picture from this computer"}
              </label>
            )}
            {cover.from !== "design" && (
              <p className="hint small">
                Words, colour and pictures on the right are for Design; text layers work on all.
              </p>
            )}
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
          {old && plain && (
            <button
              type="button"
              className="link"
              title="Each template has its own cover now. This brings the words, pictures and text layers of the cover you made before."
              onClick={() => void takeOld()}
            >
              Use the cover you made before
            </button>
          )}
          <ThumbVideoPanel
            tv={tv}
            design={video.settings.look.design}
            videoTitle={fullTitle(video.settings.words, video.settings.look.design)}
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
                          {!tall && sc === "3x" ? "3x · 4K" : sc}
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
                  : "YouTube recommends 3840 × 2160 (3x), JPG or PNG, under 50 MB. Every size is drawn sharp, not stretched."}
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
