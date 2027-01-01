import { useEffect, useMemo, useRef, useState } from "react";
import { fullTitle } from "../utils/draw";
import type { Clip } from "../utils/short";
import { FPS, clock } from "../video/audio";
import {
  AUDIO_BITRATE,
  CODECS,
  CONTAINERS,
  type Codec,
  type Container,
  type Height,
  type SoundFormat,
  WAV_BITRATE,
  exportSound,
  exportVideo,
  fpsBits,
  longSide,
  videoBitrate,
} from "../video/exporter";
import { drawCover, loadCoverPictures } from "../video/cover";
import { drawWhole, ownOverlays } from "../video/overlay";
import { TALL, THUMB, exportScale } from "../video/thumbnail";
import { keyOf } from "../video/themes";
import * as storage from "../utils/storage";
import { YouTubeTags } from "./YouTubeTags";
import { Renderer, type Scene, totalFrames } from "../video/renderer";

type Downloads = { save: (request: { filename: string; data: Blob }) => Promise<unknown> };
type Host = { use?: (name: string) => Promise<Downloads | null> };
type Picker = (options: object) => Promise<FileSystemFileHandle>;
type FolderPicker = (options: object) => Promise<FileSystemDirectoryHandle>;
type Permitted = { requestPermission?: (options: object) => Promise<PermissionState> };

type State =
  | { step: "choose"; error?: string }
  | {
      step: "working";
      done: number;
      total: number;
      startedAt: number;
      /** Every frame is drawn: how much of finishing the file is done, 0–1, and when it began. */
      finishing?: { part: number; since: number };
    }
  | {
      step: "ready";
      blob: Blob | null;
      url: string;
      error?: string;
      saved?: boolean;
      onDisk?: boolean;
      files: string[];
    };

/** What the export is at, for the page around it: being made, made but not saved, or made and saved. */
export type ExportPhase = "choose" | "working" | "unsaved" | "done";

const TEST_SECONDS = 12;
const RATES = [24, 25, 30, 50, 60] as const;
const QUALITIES = [
  [0.6, "Lower", "Smaller file"],
  [1, "Recommended", "For YouTube"],
  [1.6, "Higher", "Bigger file"],
  [0, "Custom", "Your own bit rate"],
] as const;
const HEIGHTS: [Height, string][] = [
  [2160, "4K"],
  [1440, "2K"],
  [1080, "1080p"],
  [720, "720p"],
  [480, "480p"],
];

/** A name in the folder that no file has yet, so an export never writes over one. */
const freeName = async (folder: FileSystemDirectoryHandle, stem: string, ext: string) => {
  for (let n = 1; ; n++) {
    const name = `${stem}${n > 1 ? ` (${n})` : ""}.${ext}`;
    const there = await folder.getFileHandle(name).then(
      () => true,
      (error: Error) => error.name !== "NotFoundError",
    );
    if (!there) return name;
  }
};
const download = (blob: Blob, name: string) => {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
};

/** mm:ss, h:mm:ss or seconds, as typed; null when it cannot be read. */
const parseTime = (text: string) => {
  const parts = text.trim().split(":").map(Number);
  if (!parts.length || parts.some((n) => !Number.isFinite(n) || n < 0)) return null;
  return parts.reduce((sum, n) => sum * 60 + n, 0);
};
/** A file size in MB or GB. */
const sizeText = (bytes: number) =>
  bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1e6))} MB`;

type Props = {
  scene: Scene;
  clip: Clip | null;
  /** Opens the cover (thumbnail) maker over this window. */
  onCover: () => void;
  /** The cover maker is open; when it closes, the cover here is drawn again. */
  covering: boolean;
  /** Out of the way: a small card in the corner shows how far it is, and says when the file is ready. */
  background: boolean;
  /** No card while the file is being made: the page shows the percentage itself. */
  quiet: boolean;
  onBackground: () => void;
  /** Brings the window back from the background. */
  onShow: () => void;
  /** What it is at, and while it is being made, the text of how far. */
  onPhase: (phase: ExportPhase, far: string) => void;
  onClose: () => void;
};

export const ExportDialog = (props: Props) => {
  const { onCover, covering, background, quiet, onBackground, onShow, onPhase, onClose } = props;
  // From the start of an export it keeps the project it began with, whatever is opened or changed meanwhile.
  const [begun, setBegun] = useState<Pick<Props, "scene" | "clip"> | null>(null);
  const { scene, clip } = begun ?? props;
  const dialog = useRef<HTMLDialogElement>(null);
  const sharing = useRef(background);
  sharing.current = background;
  const abort = useRef<AbortController | null>(null);
  const [state, setState] = useState<State>({ step: "choose" });
  const [height, setHeight] = useState<Height>(1080);
  const [range, setRange] = useState<"all" | "test" | "short" | "part">(clip ? "short" : "all");
  const [quality, setQuality] = useState<number>(1);
  const [fps, setFps] = useState<number>(FPS);
  const [codec, setCodec] = useState<Codec>("avc");
  const [chosenContainer, setContainer] = useState<Container>("mp4");
  // A kind of file that cannot hold the codec gives way to the first one that can.
  const containers = (Object.keys(CONTAINERS) as Container[]).filter((c) => CONTAINERS[c].codecs.includes(codec));
  const container = containers.includes(chosenContainer) ? chosenContainer : containers[0];
  const [mbps, setMbps] = useState(20);
  const [withVideo, setWithVideo] = useState(true);
  const [withSound, setWithSound] = useState(false);
  const [sound, setSound] = useState<SoundFormat>("m4a");
  const [withCover, setWithCover] = useState(false);
  const ext = withVideo ? container : sound;
  const [folder, setFolder] = useState<FileSystemDirectoryHandle | null>(null);
  const folderPicker = (window as unknown as { showDirectoryPicker?: FolderPicker }).showDirectoryPicker;
  const canFolder = Boolean(folderPicker) && window.self === window.top;
  useEffect(() => {
    void storage.loadFolder().then((saved) => saved && setFolder((now) => now ?? saved));
  }, []);
  const chooseFolder = () =>
    folderPicker!({ id: "export", mode: "readwrite" })
      .then((chosen) => {
        setFolder(chosen);
        void storage.saveFolder(chosen);
      })
      .catch(() => undefined);
  const [copied, setCopied] = useState(false);
  const total = totalFrames(scene.songs);
  const portrait = scene.settings.layout === "portrait";
  const short = range === "short" ? clip : null;
  const clean = (text: string) => text.replace(/[^\p{L}\p{M}\p{N} _-]/gu, "").trim();
  const suggested =
    clean(short ? short.song.title : fullTitle(scene.settings.words, scene.settings.look.design)) || "playlist";
  const [typedName, setTypedName] = useState<string | null>(null);
  const name = clean(typedName ?? suggested) || "playlist";
  const stem = `${name}${typedName === null && range !== "all" ? ` ${range}` : ""}`;
  const filename = `${stem}.${ext}`;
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
  const bitrate = quality ? videoBitrate(height) * quality * CODECS[codec].thrift * fpsBits(fps) : mbps * 1_000_000;
  const soundBits = sound === "wav" ? WAV_BITRATE : AUDIO_BITRATE;
  const bytes = (((withVideo ? bitrate + AUDIO_BITRATE : 0) + (withSound ? soundBits : 0)) * seconds) / 8;
  const wide = (value: Height) => (portrait ? `${value} × ${longSide(value)}` : `${longSide(value)} × ${value}`);

  // The cover, as the thumbnail maker has it for this template.
  const slot = keyOf(scene.settings.look);
  const preview = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (covering) return;
    let live = true;
    void loadCoverPictures(slot).then((pictures) => {
      void drawWhole(scene, () => {
        if (live && preview.current)
          drawCover(preview.current, scene, storage.loadThumb(slot), pictures, portrait, portrait ? 0.25 : 0.375);
      });
    });
    return () => {
      live = false;
    };
  }, [scene, slot, portrait, covering, state.step]);

  /** The cover as a JPG: 3840 × 2160 for YouTube, 1080 × 1920 for TikTok. */
  const coverFile = async () => {
    const out = document.createElement("canvas");
    const k = portrait ? 1 : exportScale("3x", THUMB.w, THUMB.h);
    const pictures = await loadCoverPictures(slot);
    const own = await ownOverlays(scene);
    await drawWhole(own.scene, () => drawCover(out, own.scene, storage.loadThumb(slot), pictures, portrait, k));
    own.close();
    return new Promise<Blob | null>((resolve) => out.toBlob(resolve, "image/jpeg", 0.93));
  };

  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => {
    if (background) dialog.current?.close();
    else if (!dialog.current?.open) dialog.current?.showModal();
  }, [background]);
  const url = state.step === "ready" ? state.url : "";
  useEffect(() => () => URL.revokeObjectURL(url), [url]);

  const start = async () => {
    // Ask for the save place first when possible: long videos then go straight to disk.
    let into = canFolder ? folder : null;
    let file: FileSystemFileHandle | undefined;
    const picker = (window as unknown as { showSaveFilePicker?: Picker }).showSaveFilePicker;
    if (into) {
      const allowed = await (into as unknown as Permitted).requestPermission?.({ mode: "readwrite" });
      if (allowed && allowed !== "granted") {
        setState({ step: "choose", error: `Saving into ${into.name} was not allowed. Choose the folder again.` });
        return;
      }
    } else if (picker && window.self === window.top && (range === "all" || range === "part")) {
      try {
        file = await picker({
          suggestedName: filename,
          types: [
            {
              description: `${ext.toUpperCase()} file`,
              accept: {
                [withVideo ? CONTAINERS[container].mime : `audio/${sound === "wav" ? "wav" : "mp4"}`]: [`.${ext}`],
              },
            },
          ],
        });
      } catch (error) {
        if ((error as Error).name === "AbortError") return;
      }
    }
    const { from, to } = span;
    setBegun({ scene, clip });
    abort.current = new AbortController();
    const startedAt = performance.now();
    const length = to - from;
    // The sound of its own file is made first, quickly; then the video.
    const jobs = (withVideo ? 1 : 0) + (withSound ? 0.05 : 0);
    setState({ step: "working", done: 0, total: length * jobs, startedAt });
    const made: string[] = [];
    let done = 0;
    let finishingSince: number | undefined;
    /** `made` frames of the job at hand are done, in all; the jobs before it count for `before`. */
    const onProgress = (made: number, share: number, before = 0) => {
      done = before + made * share;
      setState({ step: "working", done, total: length * jobs, startedAt });
    };
    /** A new file in the chosen folder; it is taken away again if making it fails. */
    let unfinished = "";
    /** The main file, when it is written straight to disk, to show it afterwards. */
    let written = file;
    const inFolder = async (kind: string) => {
      unfinished = await freeName(into!, stem, kind);
      const handle = await into!.getFileHandle(unfinished, { create: true });
      if (kind === ext) written = handle;
      return handle;
    };
    const common = {
      scene: short ? { ...scene, opening: from } : scene,
      from,
      to,
      fade: Boolean(short),
      signal: abort.current.signal,
      sharing: () => sharing.current,
    };
    try {
      let blob: Blob | null = null;
      let shown: Blob | null = null;
      if (withSound) {
        // Beside a video, the sound only has a file of its own place in a folder; else it is downloaded.
        const target = into ? await inFolder(sound) : withVideo ? undefined : file;
        const made2 = await exportSound({
          ...common,
          format: sound,
          file: target,
          onProgress: (n) => onProgress(n, withVideo ? 0.05 : 1),
        });
        if (into) made.push(unfinished);
        unfinished = "";
        if (made2 && withVideo) {
          download(made2, `${stem}.${sound}`);
          made.push(`${stem}.${sound}`);
        } else if (!withVideo) shown = made2;
      }
      if (withVideo) {
        blob = await exportVideo({
          ...common,
          height,
          bitrate,
          fps,
          codec,
          container,
          file: into ? await inFolder(container) : file,
          onProgress: (n) => onProgress(n, 1, withSound ? length * 0.05 : 0),
          onFinishing: (part) => {
            finishingSince ??= performance.now();
            const finishing = { part, since: finishingSince };
            setState({ step: "working", done, total: length * jobs, startedAt, finishing });
          },
        });
        shown = blob;
        if (into) made.push(unfinished);
        unfinished = "";
      }
      if (withCover) {
        const cover = await coverFile();
        if (cover && into) {
          const handle = await inFolder("jpg");
          const writer = await handle.createWritable();
          await writer.write(cover);
          await writer.close();
          made.push(unfinished);
          unfinished = "";
        } else if (cover) {
          download(cover, `${stem}.jpg`);
          made.push(`${stem}.jpg`);
        }
      }
      const onDisk = !shown;
      shown ??= (await written?.getFile().catch(() => null)) ?? null;
      setState({
        step: "ready",
        blob: shown,
        url: shown ? URL.createObjectURL(shown) : "",
        saved: onDisk,
        onDisk,
        files: made.length || !onDisk || !written ? made : [written.name],
      });
    } catch (error) {
      if (unfinished && into) void into.removeEntry(unfinished).catch(() => undefined);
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
  // Tags for YouTube, from the words seen on the video and the songs in what was exported.
  const { words, look } = scene.settings;
  const tagLines = useMemo(
    () => [words.subtitle, ...(look.design === "focus" ? [words.eyebrow] : [])],
    [words.subtitle, words.eyebrow, look.design],
  );
  const tagSongs = useMemo(() => {
    let at = 0;
    return scene.songs
      .filter((song) => {
        const from = at;
        at += song.frames;
        return at > span.from && from < span.to;
      })
      .map((song) => song.title);
  }, [scene.songs, span.from, span.to]);
  const copy = () =>
    navigator.clipboard
      .writeText(chapters)
      .then(() => setCopied(true))
      .catch(() => setCopied(false));

  const working = state.step === "working";
  // Finishing the file is counted on its own, from 0 % again.
  const finishing = working ? state.finishing : undefined;
  const progress = finishing ? finishing.part : working ? state.done / Math.max(1, state.total) : 0;
  const phase: ExportPhase = state.step === "ready" ? (state.saved ? "done" : "unsaved") : state.step;
  const far = !working ? "" : finishing ? "Finishing…" : `Exporting ${Math.floor(progress * 100)}%`;
  useEffect(() => onPhase(phase, far), [phase, far, onPhase]);
  // Leaving the page would lose a video that is being made, or is not saved yet: the browser asks first.
  useEffect(() => {
    if (phase !== "working" && phase !== "unsaved") return;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [phase]);
  const elapsed = working ? (performance.now() - (finishing?.since ?? state.startedAt)) / 1000 : 0;

  const howFar = `${finishing || progress >= 1 ? "Finishing the file… " : ""}${progress >= 1 ? "" : `${Math.floor(progress * 100)}%`}${
    progress > 0.02 && progress < (finishing ? 0.95 : 1)
      ? ` · about ${clock((elapsed / progress) * (1 - progress))} left`
      : ""
  }`;
  // The browser's tab says it too, for when another tab is open.
  const tabText = !background
    ? ""
    : working
      ? `${finishing ? "Finishing" : `${Math.floor(progress * 100)}%`} · ${name}`
      : state.step === "ready"
        ? `✓ Completed · ${name}`
        : "";
  useEffect(() => {
    if (!tabText) return;
    const usual = document.title;
    document.title = tabText;
    return () => {
      document.title = usual;
    };
  }, [tabText]);

  const card = background && !(quiet && working) && (
    <aside className={`exportcard ${phase}`} aria-label="Export">
      <div className="exportcard-text">
        <b role="status">
          {working ? "Exporting" : state.step === "ready" ? "✓ Export completed" : "The export did not finish"}
        </b>
        <span title={filename}>{filename}</span>
        <small>
          {working
            ? howFar
            : state.step === "ready"
              ? (state.error ??
                (state.onDisk ? "Saved in the place you chose" : state.saved ? "Saved" : "Not saved yet"))
              : state.error}
        </small>
      </div>
      {(phase === "done" || phase === "choose") && (
        <button type="button" className="icon" aria-label="Close message" onClick={onClose}>
          ✕
        </button>
      )}
      {working && <progress value={progress} aria-label="Export progress" />}
      <div className="exportcard-actions">
        {phase === "unsaved" && (
          <button type="button" onClick={save}>
            Save file
          </button>
        )}
        <button type="button" className={working ? undefined : "main"} onClick={onShow}>
          {state.step === "ready" ? "View file" : "Show"}
        </button>
      </div>
    </aside>
  );

  return (
    <>
      {card}
      <dialog
        ref={dialog}
        className={state.step === "choose" ? "exportdialog" : undefined}
        aria-labelledby="export-title"
        onCancel={(event) => working && event.preventDefault()}
        onClose={() => {
          // Going to the background closes the window too, but the export goes on.
          if (background) return;
          if (working) onBackground();
          else onClose();
        }}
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
                  <button type="button" className="editcover" onClick={onCover}>
                    Edit cover
                  </button>
                  <span className="badge">{clock(seconds)}</span>
                </div>
                <figcaption>
                  <b>{filename}</b>
                  <span>
                    {withVideo ? `${wide(height)} · ${fps} fps · ` : ""}about {sizeText(bytes)}
                  </span>
                </figcaption>
                <label className="excheck">
                  <input type="checkbox" checked={withCover} onChange={(event) => setWithCover(event.target.checked)} />
                  <span>Save the cover too ({portrait ? "1080 × 1920" : "3840 × 2160"} JPG)</span>
                </label>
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
                    <i>.{ext}</i>
                  </span>
                </label>
                <div className="exrow">
                  <span>Export to</span>
                  {canFolder ? (
                    <span className="exfolder">
                      <button type="button" onClick={chooseFolder} title="Choose the folder exports are saved in">
                        {folder ? `📁 ${folder.name}` : "📁 Choose a folder…"}
                      </button>
                      {folder && (
                        <button
                          type="button"
                          className="icon"
                          aria-label="Forget this folder"
                          title="Forget this folder"
                          onClick={() => {
                            setFolder(null);
                            void storage.saveFolder(null);
                          }}
                        >
                          ✕
                        </button>
                      )}
                    </span>
                  ) : (
                    <span>Your browser's Downloads</span>
                  )}
                </div>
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
                <label className="excheck exhead">
                  <input
                    type="checkbox"
                    checked={withVideo}
                    onChange={(event) => {
                      setWithVideo(event.target.checked);
                      if (!event.target.checked) setWithSound(true);
                    }}
                  />
                  <b>Video</b>
                </label>
                {withVideo && (
                  <>
                    <label className="exrow" htmlFor="export-size">
                      <span>Resolution</span>
                      <select
                        id="export-size"
                        value={height}
                        onChange={(event) => setHeight(Number(event.target.value) as Height)}
                      >
                        {HEIGHTS.map(([value, text]) => (
                          <option key={value} value={value}>
                            {text} · {wide(value)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div className="exrow">
                      <span>Bit rate</span>
                      <div className="exseg" role="radiogroup" aria-label="Bit rate">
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
                    {quality === 0 && (
                      <label className="exrow" htmlFor="export-mbps">
                        <span>Mbps</span>
                        <input
                          id="export-mbps"
                          type="number"
                          min={1}
                          max={100}
                          value={mbps}
                          onChange={(event) => setMbps(Math.min(100, Math.max(1, Number(event.target.value) || 1)))}
                        />
                      </label>
                    )}
                    <label className="exrow" htmlFor="export-codec">
                      <span>Codec</span>
                      <select
                        id="export-codec"
                        value={codec}
                        onChange={(event) => setCodec(event.target.value as Codec)}
                      >
                        {(Object.keys(CODECS) as Codec[]).map((id) => (
                          <option key={id} value={id}>
                            {CODECS[id].name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="exrow" htmlFor="export-format">
                      <span>Format</span>
                      <select
                        id="export-format"
                        value={container}
                        onChange={(event) => setContainer(event.target.value as Container)}
                      >
                        {containers.map((id) => (
                          <option key={id} value={id}>
                            {id}
                          </option>
                        ))}
                      </select>
                    </label>
                    <p className="exnote">{CODECS[codec].note}.</p>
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
                    <div className="exrow">
                      <span>Color space</span>
                      <span>Rec. 709 SDR</span>
                    </div>
                  </>
                )}
                <label className="excheck exhead">
                  <input
                    type="checkbox"
                    checked={withSound}
                    // Something is always exported.
                    disabled={!withVideo}
                    onChange={(event) => setWithSound(event.target.checked)}
                  />
                  <b>Audio</b>
                  <small>the sound as its own file</small>
                </label>
                {withSound && (
                  <label className="exrow" htmlFor="export-sound">
                    <span>Format</span>
                    <select
                      id="export-sound"
                      value={sound}
                      onChange={(event) => setSound(event.target.value as SoundFormat)}
                    >
                      <option value="m4a">M4A (AAC)</option>
                      <option value="wav">WAV (full quality)</option>
                    </select>
                  </label>
                )}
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
              <span className="exsize">
                Duration {clock(seconds)} · Size about {sizeText(bytes)}
              </span>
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
            <p className="hint">{filename}</p>
            <progress value={progress} aria-label="Export progress" />
            <p>{howFar}</p>
            <p className="hint">
              Keep this page open. Nothing is uploaded; your computer makes the video. You can go on with other projects
              meanwhile; the next export can start when this one is done.
            </p>
            <div className="actions">
              <button type="button" onClick={() => abort.current?.abort()}>
                Stop
              </button>
              <button type="button" className="main" onClick={onBackground}>
                Continue in background
              </button>
            </div>
          </>
        )}

        {state.step === "ready" && (
          <>
            {!state.blob ? (
              <p>Saved in the place you chose.</p>
            ) : !withVideo ? (
              <audio src={state.url} controls />
            ) : (
              <video src={state.url} controls playsInline className={portrait ? "tall" : ""} />
            )}
            {state.files.length > 0 && <p className="hint">Saved: {state.files.join(", ")}</p>}
            {state.error && (
              <p className="problem" role="alert">
                {state.error}
              </p>
            )}
            {withVideo && <YouTubeTags title={fullTitle(words, look.design)} lines={tagLines} songs={tagSongs} />}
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
              {state.blob && !state.onDisk && (
                <button type="button" className="main" onClick={save}>
                  {state.saved ? "Save again" : "Save file"}
                </button>
              )}
            </div>
          </>
        )}
      </dialog>
    </>
  );
};
