import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FPS, analyse, clock } from "./video/audio";
import { ExportDialog } from "./components/ExportDialog";
import { ShortPanel } from "./components/ShortPanel";
import { ThumbnailDialog } from "./components/ThumbnailDialog";
import { Field, Options, Slider } from "./components/controls";
import { openPhoto } from "./utils/photo";
import { Renderer, type Scene, songAt, totalFrames } from "./video/renderer";
import { clipOf } from "./utils/short";
import * as storage from "./utils/storage";
import { DEFAULTS, TEMPLATES, THEMES, type Template, isCardRow, themeOf } from "./video/themes";
import type { Look, PhotoFrame, Settings, Song, ThemeId, Words } from "./types";
import { usePlayer } from "./hooks/usePlayer";

const DEMO_TITLES = ["យប់ស្ងាត់", "ផ្លូវឆ្ងាយ", "ភ្លៀងធ្លាក់", "ពន្លឺផ្កាយ", "ខ្យល់ទន្លេ", "រាត្រីសួស្តី"];
const TABS = ["Templates", "Songs", "Short", "Text", "Style"] as const;
type Tab = (typeof TABS)[number];

const FONTS = [
  ...[500, 700, 900].map((weight) => ["Inter UI", `inter-latin-${weight}-normal`, weight] as const),
  ...[500, 700].map((weight) => ["Kantumruy UI", `kantumruy-pro-khmer-${weight}-normal`, weight] as const),
  ...[500, 700].map((weight) => ["Noto Khmer UI", `noto-sans-khmer-khmer-${weight}-normal`, weight] as const),
];
const loadFonts = () =>
  Promise.all(
    FONTS.map(async ([family, file, weight]) => {
      const face = new FontFace(family, `url(./fonts/${file}.woff2)`, { weight: String(weight) });
      document.fonts.add(await face.load());
    }),
  );

const isAudio = (file: File) => file.type.startsWith("audio/") || /\.(mp3|wav|m4a|aac|flac|ogg|opus)$/i.test(file.name);
const titleFrom = (name: string) => name.replace(/\.[^.]+$/, "").replace(/^\d+[\s._-]+/, "") || name;
const ICONS = {
  play: "M7 4.5v15l12-7.5z",
  pause: "M7 5h3.5v14H7zM13.5 5H17v14h-3.5z",
  up: "M12 7l6 7-1.6 1.4L12 10.2l-4.4 5.2L6 14z",
  down: "M12 17l-6-7 1.6-1.4 4.4 5.2 4.4-5.2L18 10z",
  remove: "M6.4 5L12 10.6 17.6 5 19 6.4 13.4 12l5.6 5.6-1.4 1.4-5.6-5.6L6.4 19 5 17.6 10.6 12 5 6.4z",
};
const Icon = ({ name }: { name: keyof typeof ICONS }) => (
  <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true">
    <path d={ICONS[name]} />
  </svg>
);

/** A real frame of the video, small. */
const Thumb = ({ scene, look }: { scene: Scene; look: Look }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  const { settings, songs, photo, photos } = scene;
  useEffect(() => {
    const timer = setTimeout(() => {
      if (!ref.current) return;
      const landscape: Settings = { ...settings, layout: "landscape", look };
      const at = songs.length > 1 ? songs[0].frames + 90 : 90;
      new Renderer(ref.current, 0.25).draw(
        { settings: landscape, songs, photo, photos },
        Math.min(at, totalFrames(songs) - 1),
      );
    }, 250);
    return () => clearTimeout(timer);
  }, [settings, songs, photo, photos, look]);
  return <canvas ref={ref} width={480} height={270} />;
};

export const App = () => {
  const [settings, setSettings] = useState(storage.loadSettings);
  const [songs, setSongs] = useState<Song[]>([]);
  const [photo, setPhoto] = useState<ImageBitmap | null>(null);
  const [scope, setScope] = useState<"all" | "song">("all");
  const [photos, setPhotos] = useState<Record<string, ImageBitmap>>({});
  const [mine, setMine] = useState<Template[]>(storage.loadTemplates);
  const [chosenTab, setTab] = useState<Tab>("Templates");
  const [short, setShort] = useState(storage.loadShort);
  const shortEnd = useRef<number | null>(null);
  const [ready, setReady] = useState(false);
  const [adding, setAdding] = useState("");
  const [notice, setNotice] = useState<{ text: string; undo?: () => void } | null>(null);
  const [dropping, setDropping] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [thumbnail, setThumbnail] = useState(false);
  const [templateName, setTemplateName] = useState("");
  const [position, setPosition] = useState(0);
  const canvas = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout>>();
  const songsNow = useRef<Song[]>([]);
  const player = usePlayer(songs);

  const { look, words, layout } = settings;
  const setLook = (change: Partial<Look>) => setSettings((s) => ({ ...s, look: { ...s.look, ...change } }));
  const setWords = (change: Partial<Words>) => setSettings((s) => ({ ...s, words: { ...s.words, ...change } }));
  const total = totalFrames(songs);
  // Shorts are 9:16 only.
  const portrait = layout === "portrait";
  const clip = useMemo(() => (portrait ? clipOf(songs, short) : null), [portrait, songs, short]);
  const tab: Tab = chosenTab === "Short" && !clip ? "Templates" : chosenTab;

  // First visit: open with the demo. Later visits: open the last work.
  useEffect(() => {
    let live = true;
    (async () => {
      const [saved, savedPhoto] = await Promise.all([storage.loadSongs(), storage.loadPhoto(), loadFonts()]);
      const picture = await openPhoto(savedPhoto ?? (await (await fetch("./demo/background.jpg")).blob()));
      if (!live) return;
      setPhoto(picture);
      if (saved) {
        const own: Record<string, ImageBitmap> = {};
        for (const song of saved) {
          const bitmap = song.photo ? await openPhoto(song.photo).catch(() => null) : null;
          if (bitmap) own[song.id] = bitmap;
        }
        if (!live) return;
        setPhotos(own);
        setSongs(saved);
      } else {
        const demo = await Promise.all(
          DEMO_TITLES.map(async (title, i): Promise<Song> => {
            const blob = await (await fetch(`./demo/song-${i + 1}.mp3`)).blob();
            return { id: `demo-${i}`, title, blob, ...(await analyse(blob)) };
          }),
        );
        if (!live) return;
        setSongs(demo);
        player.seek(0);
      }
      setReady(true);
    })().catch(() => live && setNotice({ text: "The demo could not be loaded. Reload the page to try again." }));
    return () => {
      live = false;
    };
    // Runs once, on opening the page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => storage.saveSettings(settings), [settings]);
  useEffect(() => storage.saveShort(short), [short]);
  useEffect(() => {
    if (ready && !songs.some((song) => song.id.startsWith("demo-"))) void storage.saveOrder(songs);
  }, [songs, ready]);

  songsNow.current = songs;
  const scene = useMemo(() => (photo ? { settings, songs, photo, photos } : null), [settings, songs, photo, photos]);
  const latest = useRef(scene);
  latest.current = scene;

  // One drawing loop for the life of the page; it stops while the export needs the computer.
  const { frame, pause, playing } = player;
  useEffect(() => {
    if (exporting || !canvas.current) return;
    const renderer = new Renderer(canvas.current, Math.min(1, window.innerWidth < 700 ? 0.5 : 1));
    let id = 0;
    let shown = -1;
    let drawn: unknown;
    const loop = () => {
      id = requestAnimationFrame(loop);
      const now = frame();
      if (!latest.current || (now === shown && drawn === latest.current)) return;
      renderer.draw(latest.current, now);
      if (now !== shown) setPosition(now);
      shown = now;
      drawn = latest.current;
    };
    loop();
    return () => cancelAnimationFrame(id);
  }, [exporting, frame]);

  // "Play this part" stops where the short ends. A timer also works while the tab is hidden.
  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => {
      if (shortEnd.current === null || frame() < shortEnd.current) return;
      shortEnd.current = null;
      pause();
    }, 40);
    return () => clearInterval(id);
  }, [playing, frame, pause]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (event.code !== "Space" || target.closest("input, button, dialog, summary")) return;
      event.preventDefault();
      player.toggle();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [player]);

  const addFiles = useCallback(async (list: FileList | File[]) => {
    const files = [...list];
    const image = files.find((file) => file.type.startsWith("image/"));
    const audio = files.filter(isAudio).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    const failed: string[] = files.filter((file) => file !== image && !isAudio(file)).map((file) => file.name);
    if (image) {
      try {
        setPhoto(await openPhoto(image));
        setSettings((s) => ({ ...s, photo: DEFAULTS.photo }));
        void storage.savePhoto(image);
      } catch {
        failed.push(image.name);
      }
    }
    for (const [i, file] of audio.entries()) {
      setAdding(`Reading song ${i + 1} of ${audio.length}: ${titleFrom(file.name)}`);
      try {
        const song: Song = {
          id: `${Date.now()}-${i}`,
          title: titleFrom(file.name),
          blob: file,
          ...(await analyse(file)),
        };
        void storage.saveSong(song);
        // Your first own song replaces the demo songs.
        setSongs((current) => [...current.filter((s) => !s.id.startsWith("demo-")), song]);
      } catch {
        failed.push(file.name);
      }
    }
    setAdding("");
    setNotice(failed.length ? { text: `Could not read: ${failed.join(", ")}` } : null);
  }, []);

  const move = (index: number, by: number) =>
    setSongs((list) => {
      const next = [...list];
      next.splice(index + by, 0, ...next.splice(index, 1));
      return next;
    });
  /** Gives one song its own background photo, or takes it away again when `file` is null. */
  const setSongPhoto = async (song: Song, file: File | null) => {
    try {
      const bitmap = file ? await openPhoto(file) : null;
      setPhotos((current) => {
        const next = { ...current };
        if (bitmap) next[song.id] = bitmap;
        else delete next[song.id];
        return next;
      });
      const updated: Song = { ...song, photo: file ?? undefined };
      setSongs((list) => list.map((s) => (s.id === song.id ? { ...s, photo: updated.photo } : s)));
      if (!song.id.startsWith("demo-")) void storage.saveSong(updated);
    } catch {
      setNotice({ text: `Could not read the photo for ${song.title}` });
    }
  };
  /** Changes one song's own settings; the file is saved once the changes stop. */
  const patchSong = (id: string, change: Partial<Pick<Song, "frame" | "dim" | "look" | "words">>) => {
    setSongs((list) => list.map((s) => (s.id === id ? { ...s, ...change } : s)));
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      const song = songsNow.current.find((s) => s.id === id);
      if (song && !id.startsWith("demo-")) void storage.saveSong(song);
    }, 500);
  };
  const remove = (song: Song, index: number) => {
    setSongs((list) => list.filter((s) => s.id !== song.id));
    setNotice({
      text: `Removed ${song.title}`,
      undo: () => {
        setSongs((list) => [...list.slice(0, index), song, ...list.slice(index)]);
        setNotice(null);
      },
    });
  };

  const saveTemplate = () => {
    const name = templateName.trim() || `My template ${mine.length + 1}`;
    const next = [...mine.filter((t) => t.name !== name), { name, look }];
    setMine(next);
    storage.saveTemplates(next);
    setTemplateName("");
  };
  const deleteTemplate = (template: Template) => {
    const next = mine.filter((t) => t !== template);
    setMine(next);
    storage.saveTemplates(next);
    setNotice({
      text: `Deleted ${template.name}`,
      undo: () => {
        setMine(mine);
        storage.saveTemplates(mine);
        setNotice(null);
      },
    });
  };

  const current = songs.length ? songAt(songs, position).index : -1;
  const demo = songs.some((song) => song.id.startsWith("demo-"));
  const theme = themeOf(look);

  // The Text and Style tabs edit either all songs or only the song that is playing now.
  const ownSong = scope === "song" ? songs[current] : undefined;
  const perSong = Boolean(ownSong);
  const vlook: Look = { ...look, ...ownSong?.look };
  const vwords: Words = { ...words, ...ownSong?.words };
  const vframe: PhotoFrame = ownSong?.frame ?? settings.photo;
  const editFrame = (change: Partial<PhotoFrame>) =>
    ownSong
      ? patchSong(ownSong.id, { frame: { ...vframe, ...change } })
      : setSettings((s) => ({ ...s, photo: { ...s.photo, ...change } }));
  const editLook = (change: Partial<Look>) =>
    ownSong ? patchSong(ownSong.id, { look: { ...ownSong.look, ...change } }) : setLook(change);
  const editWords = (change: Partial<Words>) =>
    ownSong ? patchSong(ownSong.id, { words: { ...ownSong.words, ...change } }) : setWords(change);
  const scopeBar = songs.length > 0 && (
    <fieldset className="options scope">
      <legend>Change</legend>
      <div>
        <label>
          <input type="radio" name="scope" checked={!perSong} onChange={() => setScope("all")} />
          <span>All songs</span>
        </label>
        <label>
          <input type="radio" name="scope" checked={perSong} onChange={() => setScope("song")} />
          <span>Only “{songs[current]?.title}”</span>
        </label>
      </div>
      {perSong && (
        <p className="hint">
          Only this song changes; the rest follow “All songs”. It shows the song playing now.
          {(ownSong?.look ||
            ownSong?.words ||
            ownSong?.frame ||
            ownSong?.dim !== undefined ||
            photos[ownSong?.id ?? ""]) && (
            <>
              {" "}
              <button
                type="button"
                onClick={() => {
                  patchSong(ownSong!.id, { look: undefined, words: undefined, frame: undefined, dim: undefined });
                  void setSongPhoto(ownSong!, null);
                }}
              >
                Reset to all songs
              </button>
            </>
          )}
        </p>
      )}
    </fieldset>
  );

  const templateCard = (template: Template, own: boolean) => (
    <li key={template.name}>
      <button
        type="button"
        className="template"
        aria-pressed={JSON.stringify(template.look) === JSON.stringify(look)}
        onClick={() => setSettings((s) => ({ ...s, look: template.look }))}
      >
        {scene && songs.length > 0 && <Thumb scene={scene} look={template.look} />}
        <span>{template.name}</span>
      </button>
      {own && (
        <button
          type="button"
          className="icon"
          aria-label={`Delete ${template.name}`}
          onClick={() => deleteTemplate(template)}
        >
          <Icon name="remove" />
        </button>
      )}
    </li>
  );

  return (
    <div
      className="app"
      onDragOver={(event) => {
        event.preventDefault();
        setDropping(true);
      }}
      onDragLeave={(event) => event.currentTarget === event.target && setDropping(false)}
      onDrop={(event) => {
        event.preventDefault();
        setDropping(false);
        void addFiles(event.dataTransfer.files);
      }}
    >
      <header>
        <h1>Playlist video maker</h1>
        <Options
          name="layout"
          label="Video shape"
          value={layout}
          options={[
            ["landscape", "YouTube 16:9"],
            ["portrait", "TikTok 9:16"],
          ]}
          onChange={(value) => setSettings((s) => ({ ...s, layout: value }))}
        />
        <button
          type="button"
          disabled={!photo}
          onClick={() => {
            player.pause();
            setThumbnail(true);
          }}
        >
          Thumbnail
        </button>
        <button
          type="button"
          className="main"
          disabled={!songs.length || !scene || Boolean(adding)}
          onClick={() => {
            player.pause();
            setExporting(true);
          }}
        >
          Export video
        </button>
      </header>

      <main>
        <section className={`stage ${layout}`} aria-label="Preview">
          <div className="screen">
            <canvas
              ref={canvas}
              width={1920}
              height={1080}
              role="img"
              aria-label="Preview of the video. Drag to move the photo."
              style={{ cursor: "grab", touchAction: "none" }}
              onPointerDown={(event) => {
                event.currentTarget.setPointerCapture(event.pointerId);
                drag.current = { x: event.clientX, y: event.clientY };
              }}
              onPointerMove={(event) => {
                const last = drag.current;
                if (!last || !photo) return;
                const rect = event.currentTarget.getBoundingClientRect();
                const dx = (event.clientX - last.x) / rect.width;
                const dy = (event.clientY - last.y) / rect.height;
                drag.current = { x: event.clientX, y: event.clientY };
                const aspect = layout === "portrait" ? 9 / 16 : 16 / 9;
                const own = songs[current];
                const shown = (own && photos[own.id]) || photo;
                const ratio = shown.width / shown.height;
                const move = (frame: PhotoFrame): PhotoFrame => {
                  const wide = Math.max(1, ratio / aspect) * frame.zoom - 1;
                  const tall = Math.max(1, aspect / ratio) * frame.zoom - 1;
                  const step = (value: number, delta: number, room: number) =>
                    room > 0.001 ? Math.min(1, Math.max(0, value - delta / room)) : value;
                  return { ...frame, x: step(frame.x, dx, wide), y: step(frame.y, dy, tall) };
                };
                // A song with its own settings is moved alone; otherwise all songs move together.
                if (own && (own.frame || scope === "song"))
                  patchSong(own.id, { frame: move(own.frame ?? settings.photo) });
                else setSettings((s) => ({ ...s, photo: move(s.photo) }));
              }}
              onPointerUp={() => (drag.current = null)}
              onPointerCancel={() => (drag.current = null)}
            />
            {!ready && <p className="loading">Loading the demo…</p>}
          </div>
          <div className="transport">
            <button
              type="button"
              className="play"
              disabled={!songs.length}
              aria-label={playing ? "Pause" : "Play"}
              onClick={player.toggle}
            >
              <Icon name={playing ? "pause" : "play"} />
            </button>
            <div className="timeline">
              <div className="blocks" aria-hidden="true">
                {songs.map((song, i) => (
                  <i
                    key={song.id}
                    style={{ flexGrow: song.frames, background: i === current ? theme.from : undefined }}
                  >
                    {song.title}
                  </i>
                ))}
                <b style={{ left: `${total > 1 ? (position / (total - 1)) * 100 : 0}%` }} />
              </div>
              <input
                id="seek"
                type="range"
                min={0}
                max={Math.max(1, total - 1)}
                value={position}
                aria-label="Position in the video"
                aria-valuetext={`${clock(position / FPS)} of ${clock(total / FPS)}`}
                onChange={(event) => {
                  shortEnd.current = null;
                  player.seek(Number(event.target.value));
                }}
              />
            </div>
            <output>
              {clock(Math.floor(position / FPS))} / {clock(total / FPS)}
            </output>
          </div>
        </section>

        <aside aria-label="Settings">
          <div className="tabs" role="tablist">
            {TABS.filter((name) => name !== "Short" || clip).map((name) => (
              <button
                key={name}
                type="button"
                role="tab"
                id={`tab-${name}`}
                aria-selected={tab === name}
                aria-controls="tab-panel"
                onClick={() => setTab(name)}
              >
                {name}
              </button>
            ))}
          </div>
          <div className="panel" id="tab-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
            {tab === "Templates" && (
              <>
                <ul className="templates">
                  {TEMPLATES.map((t) => templateCard(t, false))}
                  {mine.map((t) => templateCard(t, true))}
                </ul>
                <form
                  className="save"
                  onSubmit={(event) => {
                    event.preventDefault();
                    saveTemplate();
                  }}
                >
                  <Field
                    id="template-name"
                    label="Save this style as your own template"
                    value={templateName}
                    onChange={setTemplateName}
                  />
                  <button type="submit">Save template</button>
                </form>
              </>
            )}

            {tab === "Songs" && (
              <>
                <label className="upload">
                  <input
                    id="add-songs"
                    type="file"
                    accept="audio/*,.mp3,.wav,.m4a,.flac,.ogg"
                    multiple
                    disabled={Boolean(adding)}
                    onChange={(event) => {
                      if (event.target.files) void addFiles(event.target.files);
                      event.target.value = "";
                    }}
                  />
                  <strong>{adding || "Add songs"}</strong>
                  <span>
                    {adding
                      ? "Long songs take a few seconds"
                      : demo
                        ? "MP3, WAV or M4A. Your songs replace the demo music."
                        : "MP3, WAV or M4A. You can also drop files anywhere."}
                  </span>
                </label>
                <ol className="songs">
                  {songs.map((song, i) => (
                    <li key={song.id} className={i === current ? "on" : ""}>
                      <input
                        id={`song-${song.id}`}
                        type="text"
                        value={song.title}
                        aria-label={`Title of song ${i + 1}`}
                        onChange={(event) =>
                          setSongs((list) =>
                            list.map((s) => (s.id === song.id ? { ...s, title: event.target.value } : s)),
                          )
                        }
                      />
                      <time>{clock(song.frames / FPS)}</time>
                      <label
                        className={`songphoto${photos[song.id] ? " has" : ""}`}
                        title={photos[song.id] ? "Change this song's background" : "Own background for this song"}
                      >
                        <input
                          type="file"
                          accept="image/*"
                          aria-label={`Background photo for ${song.title}`}
                          onChange={(event) => {
                            const file = event.target.files?.[0];
                            if (file) void setSongPhoto(song, file);
                            event.target.value = "";
                          }}
                        />
                        {photos[song.id] ? "Photo ✓" : "Photo"}
                      </label>
                      {photos[song.id] && (
                        <button
                          type="button"
                          className="icon"
                          aria-label={`Use the main photo for ${song.title}`}
                          title="Use the main photo"
                          onClick={() => void setSongPhoto(song, null)}
                        >
                          <Icon name="remove" />
                        </button>
                      )}
                      <button
                        type="button"
                        className="icon"
                        aria-label={`Move ${song.title} up`}
                        disabled={i === 0}
                        onClick={() => move(i, -1)}
                      >
                        <Icon name="up" />
                      </button>
                      <button
                        type="button"
                        className="icon"
                        aria-label={`Move ${song.title} down`}
                        disabled={i === songs.length - 1}
                        onClick={() => move(i, 1)}
                      >
                        <Icon name="down" />
                      </button>
                      <button
                        type="button"
                        className="icon"
                        aria-label={`Remove ${song.title}`}
                        onClick={() => remove(song, i)}
                      >
                        <Icon name="remove" />
                      </button>
                    </li>
                  ))}
                </ol>
              </>
            )}

            {tab === "Short" && clip && (
              <ShortPanel
                songs={songs}
                short={short}
                clip={clip}
                colour={theme.glow}
                position={position}
                onChange={setShort}
                onPlay={() => {
                  player.seek(clip.from);
                  shortEnd.current = clip.to - 1;
                  if (!player.playing) player.toggle();
                }}
              />
            )}

            {tab === "Text" && (
              <>
                {scopeBar}
                <Field
                  id="title"
                  label="Artist or playlist name"
                  value={vwords.title}
                  onChange={(title) => editWords({ title })}
                />
                <Field
                  id="subtitle"
                  label="Line below the name"
                  value={vwords.subtitle}
                  onChange={(subtitle) => editWords({ subtitle })}
                />
                <Field
                  id="eyebrow"
                  label="Small line above the name"
                  value={vwords.eyebrow}
                  onChange={(eyebrow) => editWords({ eyebrow })}
                />
                <Field
                  id="now"
                  label="Label on the current song"
                  value={vwords.nowPlaying}
                  onChange={(nowPlaying) => editWords({ nowPlaying })}
                />
                <Field
                  id="list"
                  label="Heading of the song list"
                  value={vwords.listLabel}
                  onChange={(listLabel) => editWords({ listLabel })}
                />
                <Field
                  id="left"
                  label="Left text above the bars"
                  value={vwords.spectrumLabel}
                  onChange={(spectrumLabel) => editWords({ spectrumLabel })}
                />
                <Field
                  id="right"
                  label="Right text above the bars"
                  value={vwords.qualityLabel}
                  onChange={(qualityLabel) => editWords({ qualityLabel })}
                />
                <Options
                  name="khmer"
                  label="Khmer font"
                  value={vlook.khmerFont}
                  options={[
                    ["kantumruy", "Kantumruy Pro"],
                    ["noto", "Noto Sans Khmer"],
                  ]}
                  onChange={(khmerFont) => editLook({ khmerFont })}
                />
              </>
            )}

            {tab === "Style" && (
              <>
                {scopeBar}
                <label className="upload">
                  <input
                    id="add-photo"
                    type="file"
                    accept="image/*"
                    onChange={(event) => {
                      const files = event.target.files;
                      if (files?.length) {
                        if (ownSong && files[0].type.startsWith("image/")) void setSongPhoto(ownSong, files[0]);
                        else void addFiles(files);
                      }
                      event.target.value = "";
                    }}
                  />
                  <strong>Change photo</strong>
                  <span>1920 × 1080 or larger looks best</span>
                </label>
                <Slider
                  id="photo-zoom"
                  label="Crop: zoom (or drag the preview)"
                  min={1}
                  max={3}
                  value={vframe.zoom}
                  onChange={(zoom) => editFrame({ zoom })}
                />
                <Slider id="photo-x" label="Photo left / right" value={vframe.x} onChange={(x) => editFrame({ x })} />
                <Slider id="photo-y" label="Photo up / down" value={vframe.y} onChange={(y) => editFrame({ y })} />
                <Slider
                  id="dim"
                  label="Darken photo"
                  max={0.8}
                  value={ownSong?.dim ?? vlook.dim}
                  onChange={(dim) => (ownSong ? patchSong(ownSong.id, { dim }) : editLook({ dim }))}
                />

                <fieldset className="swatches">
                  <legend>Colour</legend>
                  <div>
                    {(Object.keys(THEMES) as Exclude<ThemeId, "custom">[]).map((id) => (
                      <label
                        key={id}
                        style={{ background: `linear-gradient(90deg, ${THEMES[id].from}, ${THEMES[id].to})` }}
                      >
                        <input
                          type="radio"
                          name="theme"
                          checked={vlook.theme === id}
                          aria-label={id}
                          onChange={() => editLook({ theme: id })}
                        />
                      </label>
                    ))}
                    <label className="custom" style={{ background: vlook.accent }}>
                      <input
                        id="accent"
                        type="color"
                        value={vlook.accent}
                        aria-label="Your own colour"
                        data-on={vlook.theme === "custom"}
                        onClick={() => editLook({ theme: "custom" })}
                        onChange={(event) => editLook({ theme: "custom", accent: event.target.value })}
                      />
                      <span>Own</span>
                    </label>
                  </div>
                </fieldset>
                <Options
                  name="panel"
                  label="Song list background"
                  value={vlook.panel}
                  options={[
                    ["glass", "Glass"],
                    ["solid", "Solid"],
                    ["clear", "None"],
                  ]}
                  onChange={(panel) => editLook({ panel })}
                />
                {/* Templates with a row of cards have their own small sound bars and are always centred. */}
                {!isCardRow(vlook) && (
                  <Options
                    name="spectrum"
                    label="Music spectrum"
                    value={vlook.spectrum}
                    options={[
                      ["bars", "Bars"],
                      ["wave", "Wave"],
                      ["dots", "Dots"],
                    ]}
                    onChange={(spectrum) => editLook({ spectrum })}
                  />
                )}
                {layout === "landscape" && !isCardRow(vlook) && (
                  <Options
                    name="side"
                    label="Song list position"
                    value={vlook.side}
                    options={[
                      ["left", "Left"],
                      ["right", "Right"],
                    ]}
                    onChange={(side) => editLook({ side })}
                  />
                )}
                {isCardRow(vlook) && (
                  <Options
                    name="lights"
                    label="Background moves with the music"
                    value={vlook.lights ?? "strong"}
                    options={[
                      ["off", "Off"],
                      ["soft", "Soft"],
                      ["strong", "Strong"],
                    ]}
                    onChange={(lights) => editLook({ lights })}
                  />
                )}
                <Options
                  name="dust"
                  label="Floating lights"
                  value={vlook.dust ? "on" : "off"}
                  options={[
                    ["on", "On"],
                    ["off", "Off"],
                  ]}
                  onChange={(value) => editLook({ dust: value === "on" })}
                />
              </>
            )}
          </div>
        </aside>
      </main>

      <footer>
        Your songs and photos stay in this browser. Nothing is uploaded.
        {demo && " The demo picture, titles and music are samples."}
      </footer>

      {notice && (
        <div className="notice" role="status">
          <span>{notice.text}</span>
          {notice.undo && (
            <button type="button" onClick={notice.undo}>
              Undo
            </button>
          )}
          <button type="button" className="icon" aria-label="Close message" onClick={() => setNotice(null)}>
            <Icon name="remove" />
          </button>
        </div>
      )}
      {dropping && <div className="drop">Drop songs or a photo</div>}
      {thumbnail && photo && (
        <ThumbnailDialog
          tall={portrait}
          photo={photo}
          photos={photos}
          songs={songs}
          onClose={() => setThumbnail(false)}
        />
      )}
      {exporting && scene && <ExportDialog scene={scene} clip={clip} onClose={() => setExporting(false)} />}
    </div>
  );
};
