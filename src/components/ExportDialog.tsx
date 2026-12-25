import { useEffect, useRef, useState } from "react";
import type { Clip } from "../utils/short";
import { FPS, clock } from "../video/audio";
import { exportVideo } from "../video/exporter";
import { type Scene, songAt, totalFrames } from "../video/renderer";

type Downloads = { save: (request: { filename: string; data: Blob }) => Promise<unknown> };
type Host = { use?: (name: string) => Promise<Downloads | null> };
type Picker = (options: object) => Promise<FileSystemFileHandle>;

type State =
  | { step: "choose"; error?: string }
  | { step: "working"; done: number; total: number; startedAt: number }
  | { step: "ready"; blob: Blob | null; url: string; error?: string; saved?: boolean };

const TEST_SECONDS = 12;

export const ExportDialog = ({ scene, clip, onClose }: { scene: Scene; clip: Clip | null; onClose: () => void }) => {
  const dialog = useRef<HTMLDialogElement>(null);
  const abort = useRef<AbortController | null>(null);
  const [state, setState] = useState<State>({ step: "choose" });
  const [height, setHeight] = useState<1440 | 1080 | 720>(1080);
  const [range, setRange] = useState<"all" | "test" | "short">(clip ? "short" : "all");
  const [copied, setCopied] = useState(false);
  const total = totalFrames(scene.songs);
  const portrait = scene.settings.layout === "portrait";
  const short = range === "short" ? clip : null;
  const name = (short ? short.song.title : scene.settings.words.title).replace(/[^\p{L}\p{M}\p{N} _-]/gu, "").trim();
  const filename = `${name || "playlist"}${range === "all" ? "" : ` ${range}`}.mp4`;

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
    if (picker && window.self === window.top && range === "all") {
      try {
        file = await picker({
          suggestedName: filename,
          types: [{ description: "MP4 video", accept: { "video/mp4": [".mp4"] } }],
        });
      } catch (error) {
        if ((error as Error).name === "AbortError") return;
      }
    }
    // The test clip sits around the first song change.
    const change = scene.songs.length > 1 ? scene.songs[0].frames : 0;
    const length = range === "test" ? TEST_SECONDS * FPS : total;
    const from = short ? short.from : range === "test" ? Math.max(0, Math.min(change - length / 2, total - length)) : 0;
    const to = short ? short.to : Math.min(total, from + length);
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
      aria-labelledby="export-title"
      onCancel={(event) => working && event.preventDefault()}
      onClose={onClose}
    >
      <h2 id="export-title">
        {state.step === "choose" ? "Export video" : working ? "Making your video" : "Your video is ready"}
      </h2>

      {state.step === "choose" && (
        <>
          <fieldset className="choice">
            <legend>Length</legend>
            {clip && (
              <label className="wide">
                <input type="radio" name="range" checked={range === "short"} onChange={() => setRange("short")} />
                <span>
                  Short: {clip.song.title}{" "}
                  <small>
                    {clock(Math.floor(clip.start / FPS))} – {clock(Math.floor((clip.start + clip.length) / FPS))} (
                    {Math.round(clip.length / FPS)} seconds). Change it in the Short tab.
                  </small>
                </span>
              </label>
            )}
            <label>
              <input type="radio" name="range" checked={range === "all"} onChange={() => setRange("all")} />
              <span>
                Whole video <small>{clock(total / FPS)}</small>
              </span>
            </label>
            <label>
              <input type="radio" name="range" checked={range === "test"} onChange={() => setRange("test")} />
              <span>
                Test clip <small>{TEST_SECONDS} seconds</small>
              </span>
            </label>
          </fieldset>
          <fieldset className="choice">
            <legend>Size</legend>
            {([1440, 1080, 720] as const).map((value) => (
              <label key={value}>
                <input type="radio" name="size" checked={height === value} onChange={() => setHeight(value)} />
                <span>
                  {value}p{value === 1440 ? " (2K)" : ""}{" "}
                  <small>{portrait ? `${value} × ${(value * 16) / 9}` : `${(value * 16) / 9} × ${value}`}</small>
                </span>
              </label>
            ))}
          </fieldset>
          {state.error && (
            <p className="problem" role="alert">
              {state.error}
            </p>
          )}
          <div className="actions">
            <button type="button" onClick={copy}>
              {copied ? "Copied" : "Copy chapter tracklist"}
            </button>
            <button type="button" onClick={() => dialog.current?.close()}>
              Close
            </button>
            <button type="button" className="main" onClick={start}>
              Start export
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
