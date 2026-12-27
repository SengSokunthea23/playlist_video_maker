import { useEffect, useRef, useState } from "react";
import { fullTitle } from "../utils/draw";
import type { Clip } from "../utils/short";
import { FPS, clock } from "../video/audio";
import { AUDIO_BITRATE, FORMATS, type VideoFormat, exportVideo, fpsBits, videoBitrate } from "../video/exporter";
import { Renderer, type Scene, totalFrames } from "../video/renderer";

type Downloads = { save: (request: { filename: string; data: Blob }) => Promise<unknown> };
type Host = { use?: (name: string) => Promise<Downloads | null> };
type Picker = (options: object) => Promise<FileSystemFileHandle>;

type State =
  | { step: "choose"; error?: string }
  | { step: "working"; done: number; total: number; startedAt: number }
  | { step: "ready"; blob: Blob | null; url: string; error?: string; saved?: boolean };

const TEST_SECONDS = 12;
const RATES = [24, 25, 30, 50, 60] as const;
const QUALITIES = [
  [0.6, "Lower", "Smaller file"],
  [1, "Recommended", "For YouTube"],
  [1.6, "Higher", "Bigger file"],
] as const;

/** mm:ss, h:mm:ss or seconds, as typed; null when it cannot be read. */
const parseTime = (text: string) => {
  const parts = text.trim().split(":").map(Number);
  if (!parts.length || parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  return parts.reduce((sum, n) => sum * 60 + n, 0);
};
/** A file size in MB or GB. */
const sizeText = (bytes: number) =>
  bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1e6))} MB`;

export const ExportDialog = ({ scene, clip, onClose }: { scene: Scene; clip: Clip | null; onClose: () => void }) => {
  const dialog = useRef<HTMLDialogElement>(null);
  const abort = useRef<AbortController | null>(null);
  const [state, setState] = useState<State>({ step: "choose" });
  const [height, setHeight] = useState<1440 | 1080 | 720>(1080);
  const [range, setRange] = useState<"all" | "test" | "short" | "part">(clip ? "short" : "all");
  const [quality, setQuality] = useState<number>(1);
  const [fps, setFps] = useState<number>(FPS);
  const [format, setFormat] = useState<VideoFormat>("mp4-avc");
  const kind = FORMATS[format];
  const [copied, setCopied] = useState(false);
  const total = totalFrames(scene.songs);
  const portrait = scene.settings.layout === "portrait";
  const short = range === "short" ? clip : null;
  const clean = (text: string) => text.replace(/[^\p{L}\p{M}\p{N} _-]/gu, "").trim();
  const suggested = clean(short ? short.song.title : fullTitle(scene.settings.words)) || "playlist";
  const [typedName, setTypedName] = useState<string | null>(null);
  const name = clean(typedName ?? suggested) || "playlist";
  const filename = `${name}${typedName === null && range !== "all" ? ` ${range}` : ""}.${kind.ext}`;
  // A part of the video, from one time to another, typed as mm:ss.
  const [partText, setPartText] = useState({ from: "0:00", to: clock(total / FPS) });
  const partFrom = parseTime(partText.from);
  const partTo = parseTime(partText.to);
  const partOk = partFrom !== null && partTo !== null && partTo - partFrom >= 1 && partFrom * FPS < total;
  // The frames each length makes; the test clip sits around the first song change.
  const span = (() => {
    if (short) return { from: short.from, to: short.to };
    if (range === "part" && partOk) {
      const from = Math.round(partFrom! * FPS);
      return { from, to: Math.min(total, Math.round(partTo! * FPS)) };
    }
    if (range === "test") {
      const change = scene.songs.length > 1 ? scene.songs[0].frames : 0;
      const length = TEST_SECONDS * FPS;
      const from = Math.max(0, Math.min(change - length / 2, total - length));
      return { from, to: Math.min(total, from + length) };
    }
    return { from: 0, to: total };
  })();
  const seconds = Math.max(0, (span.to - span.from) / FPS);
  const bytes = ((videoBitrate(height) * quality * kind.thrift * fpsBits(fps) + AUDIO_BITRATE) * seconds) / 8;
  const wide = (value: number) => (portrait ? `${value} × ${(value * 16) / 9}` : `${(value * 16) / 9} × ${value}`);

  // A still of the video, as it looks a little into its first song.
  const preview = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!preview.current || !total) return;
    const at = Math.min(total - 1, Math.round((scene.songs[0]?.frames ?? 0) * 0.4));
    new Renderer(preview.current, 0.25).draw(scene, at);
  }, [scene, total]);

  useEffect(() => {
    dialog.current?.showModal();
    return () => abort.current?.abort();
  }, []);
  const url = state.step === "ready" ? state.url : "";
  useEffect(() => () => URL.revokeObjectURL(url), [url]);

  const start = async () => {
    // Ask for the save place first when possible: long videos then go straight to disk.
    let file: FileSystemFileHandle | undefined;
    const picker = (window as unknown as { showSaveFilePicker?: Picker }).showSaveFilePicker;
    if (picker && window.self === window.top && (range === "all" || range === "part")) {
      try {
        file = await picker({
          suggestedName: filename,
          types: [{ description: `${kind.ext.toUpperCase()} video`, accept: { [kind.mime]: [`.${kind.ext}`] } }],
        });
      } catch (error) {
        if ((error as Error).name === "AbortError") return;
      }
    }
    const { from, to } = span;
    abort.current = new AbortController();
    const startedAt = performance.now();
    setState({ step: "working", done: 0, total: to - from, startedAt });
    try {
      const blob = await exportVideo({
        scene: short ? { ...scene, opening: from } : scene,
        height,
        from,
        to,
        fade: Boolean(short),
        quality,
        fps,
        format,
        file,
        signal: abort.current.signal,
        onProgress: (done, all) => setState({ step: "working", done, total: all, startedAt }),
      });
      setState({ step: "ready", blob, url: blob ? URL.createObjectURL(blob) : "", saved: !blob });
    } catch (error) {
      const stopped = abort.current?.signal.aborted;
      setState({ step: "choose", error: stopped ? undefined : (error as Error).message });
    }
  };

  const save = async () => {
    if (state.step !== "ready" || !state.blob) return;
    const host = (window as unknown as { claude?: Host }).claude;
    if (host?.use) {
      const downloads = await host.use("downloads").catch(() => null);
      if (!downloads) {
        setState({ ...state, error: "Saving is not available in this view. Right-click the video to save it." });
        return;
      }
      try {
        await downloads.save({ filename, data: state.blob });
        setState({ ...state, saved: true, error: undefined });
      } catch (error) {
        const code = (error as { code?: string }).code;
        setState({
          ...state,
          error: code === "declined" ? undefined : `The file was not saved (${code ?? "unknown"}).`,
        });
      }
      return;
    }
    const link = document.createElement("a");
    link.href = state.url;
    link.download = filename;
    link.click();
    setState({ ...state, saved: true });
  };

  const chapters = scene.songs
    .map((song, i) => `${clock(totalFrames(scene.songs.slice(0, i)) / FPS)} ${song.title}`)
    .join("\n");
  const copy = () =>
    navigator.clipboard
      .writeText(chapters)
      .then(() => setCopied(true))
      .catch(() => setCopied(false));

  const working = state.step === "working";
  const progress = working ? state.done / Math.max(1, state.total) : 0;
  const elapsed = working ? (performance.now() - state.startedAt) / 1000 : 0;

  return (
    <dialog
      ref={dialog}
      className={state.step === "choose" ? "exportdialog" : undefined}
      aria-labelledby="export-title"
      onCancel={(event) => working && event.preventDefault()}
      onClose={onClose}
    >
      <h2 id="export-title">
        {state.step === "choose" ? "Export video" : working ? "Making your video" : "Your video is ready"}
      </h2>

      {state.step === "choose" && (
        <>
          <div className="exportgrid">
            <figure className="exportpreview">
              <div className={portrait ? "frame tall" : "frame"}>
                <canvas ref={preview} width={portrait ? 270 : 480} height={portrait ? 480 : 270} />
                <span className="badge">{clock(seconds)}</span>
              </div>
              <figcaption>
                <b>{filename}</b>
                <span>
                  {wide(height)} · {fps} fps · about {sizeText(bytes)}
                </span>
              </figcaption>
            </figure>
            <div className="exportform">
              <label className="exrow" htmlFor="export-name">
                <span>Name</span>
                <span className="exname">
                  <input
                    id="export-name"
                    value={typedName ?? suggested}
                    spellCheck={false}
                    onChange={(event) => setTypedName(event.target.value)}
                  />
                  <i>.{kind.ext}</i>
                </span>
              </label>
              <div className="exrow">
                <span>Length</span>
                <div className="exseg" role="radiogroup" aria-label="Length">
                  {(
                    [
                      ...(clip ? ([["short", "Short"]] as const) : []),
                      ["all", "Whole"],
                      ["part", "Part"],
                      ["test", "Test"],
                    ] as const
                  ).map(([value, text]) => (
                    <button
                      key={value}
                      type="button"
                      role="radio"
                      aria-checked={range === value}
                      onClick={() => setRange(value)}
                    >
                      {text}
                    </button>
                  ))}
                </div>
              </div>
              <p className="exnote">
                {range === "short" && clip
                  ? `${clip.song.title}: ${clock(Math.floor(clip.start / FPS))} – ${clock(Math.floor((clip.start + clip.length) / FPS))}. Change it in the Short tab.`
                  : range === "all"
                    ? `The whole video, ${clock(total / FPS)}, with every song.`
                    : range === "test"
                      ? `${TEST_SECONDS} seconds around the first song change, to check the look and sound quickly.`
                      : "Only the part between these times."}
              </p>
              {range === "part" && (
                <div className="exrow">
                  <span>From – to</span>
                  <div className="expart">
                    <input
                      aria-label="From"
                      className={partFrom === null ? "wrong" : undefined}
                      value={partText.from}
                      onChange={(event) => setPartText((p) => ({ ...p, from: event.target.value }))}
                    />
                    <i>–</i>
                    <input
                      aria-label="To"
                      className={partTo === null ? "wrong" : undefined}
                      value={partText.to}
                      onChange={(event) => setPartText((p) => ({ ...p, to: event.target.value }))}
                    />
                  </div>
                </div>
              )}
              <label className="exrow" htmlFor="export-size">
                <span>Resolution</span>
                <select
                  id="export-size"
                  value={height}
                  onChange={(event) => setHeight(Number(event.target.value) as 1440 | 1080 | 720)}
                >
                  {([1440, 1080, 720] as const).map((value) => (
                    <option key={value} value={value}>
                      {value}p{value === 1440 ? " 2K" : value === 1080 ? " Full HD" : " HD"} · {wide(value)}
                    </option>
                  ))}
                </select>
              </label>
              <div className="exrow">
                <span>Quality</span>
                <div className="exseg" role="radiogroup" aria-label="Quality">
                  {QUALITIES.map(([value, text, note]) => (
                    <button
                      key={text}
                      type="button"
                      role="radio"
                      title={note}
                      aria-checked={quality === value}
                      onClick={() => setQuality(value)}
                    >
                      {text}
                    </button>
                  ))}
                </div>
              </div>
              <div className="exrow">
                <span>Frame rate</span>
                <div className="exseg" role="radiogroup" aria-label="Frame rate">
                  {RATES.map((value) => (
                    <button
                      key={value}
                      type="button"
                      role="radio"
                      aria-checked={fps === value}
                      title={value === FPS ? "The video's own pace" : `${value} frames a second`}
                      onClick={() => setFps(value)}
                    >
                      {value}
                    </button>
                  ))}
                </div>
              </div>
              <p className="exnote">
                {fps === FPS
                  ? "24 fps is the video's own pace: the smallest file and the quickest export."
                  : fps > 30
                    ? `${fps} fps: the smoothest movement, but the export takes about ${Math.round((fps / FPS) * 10) / 10}× as long and the file is bigger.`
                    : `${fps} fps: a little smoother movement; the export takes a little longer.`}
              </p>
              <label className="exrow" htmlFor="export-format">
                <span>Format</span>
                <select
                  id="export-format"
                  value={format}
                  onChange={(event) => setFormat(event.target.value as VideoFormat)}
                >
                  {(Object.keys(FORMATS) as VideoFormat[]).map((id) => (
                    <option key={id} value={id}>
                      {FORMATS[id].name}
                    </option>
                  ))}
                </select>
              </label>
              <p className="exnote">
                {kind.note}. Sound: {kind.ext === "webm" ? "Opus" : "AAC"}.
              </p>
            </div>
          </div>
          {state.error && (
            <p className="problem" role="alert">
              {state.error}
            </p>
          )}
          <div className="actions exactions">
            <button type="button" className="exchapters" onClick={copy} title={chapters}>
              {copied ? "Chapters copied ✓" : "Copy YouTube chapters"}
            </button>
            <span className="exsize">About {sizeText(bytes)}</span>
            <button type="button" onClick={() => dialog.current?.close()}>
              Close
            </button>
            <button type="button" className="main" onClick={start} disabled={range === "part" && !partOk}>
              Export
            </button>
          </div>
        </>
      )}

      {working && (
        <>
          <progress value={progress} aria-label="Export progress" />
          <p>
            {progress >= 1 ? "Finishing the file…" : `${Math.floor(progress * 100)}%`}
            {progress > 0.02 && progress < 1 && ` · about ${clock((elapsed / progress) * (1 - progress))} left`}
          </p>
          <p className="hint">Keep this page open. Nothing is uploaded; your computer makes the video.</p>
          <div className="actions">
            <button type="button" onClick={() => abort.current?.abort()}>
              Stop
            </button>
          </div>
        </>
      )}

      {state.step === "ready" && (
        <>
          {state.blob ? (
            <video src={state.url} controls playsInline className={portrait ? "tall" : ""} />
          ) : (
            <p>The MP4 is saved in the folder you chose.</p>
          )}
          {state.error && (
            <p className="problem" role="alert">
              {state.error}
            </p>
          )}
          {range === "all" && (
            <details>
              <summary>YouTube chapters</summary>
              <pre>{chapters}</pre>
              <button type="button" onClick={copy}>
                {copied ? "Copied" : "Copy chapters"}
              </button>
            </details>
          )}
          <div className="actions">
            <button type="button" onClick={() => dialog.current?.close()}>
              Close
            </button>
            {state.blob && (
              <button type="button" className="main" onClick={save}>
                {state.saved ? "Save again" : "Save video"}
              </button>
            )}
          </div>
        </>
      )}
    </dialog>
  );
};
