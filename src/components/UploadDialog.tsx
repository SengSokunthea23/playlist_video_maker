import { useEffect, useRef, useState } from "react";
import type { Song } from "../types";
import { FPS, analyse, clock } from "../video/audio";
import { kindOf, readTags } from "../utils/tags";

/** A song waiting in the list: being read, ready to add, or not usable. */
type Item = {
  key: string;
  file: Blob;
  name: string;
  size: number;
  kind: "mp3" | "m4a" | null;
  title: string;
  artist?: string;
  state: "reading" | "ready" | "failed";
  problem?: string;
  read?: { frames: number; levels: Uint8Array };
};

const titleFrom = (name: string) => name.replace(/\.[^.]+$/, "").replace(/^\d+[\s._-]+/, "") || name;
/** Only MP3 and M4A, by name or by kind. */
const allowed = (file: File) =>
  /\.(mp3|m4a)$/i.test(file.name) ||
  ["audio/mpeg", "audio/mp3", "audio/mp4", "audio/x-m4a", "audio/m4a"].includes(file.type);
const sizeText = (bytes: number) =>
  bytes >= 1e6 ? `${(bytes / 1e6).toFixed(2)} MB` : `${Math.max(1, Math.round(bytes / 1e3))} KB`;

/**
 * A place to bring songs in, MP3 and M4A only: drop files, choose them, or paste a link to a
 * file. Each one is read first: its name and artist from the tags in it, its length and size.
 * You can rename or drop any of them, then add them all to the playlist of this template.
 */
export const UploadDialog = ({
  template,
  onAdd,
  onClose,
}: {
  /** Name of the template the songs go to. */
  template: string;
  onAdd: (songs: Song[]) => void;
  onClose: () => void;
}) => {
  const dialog = useRef<HTMLDialogElement>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [link, setLink] = useState("");
  const [fetching, setFetching] = useState(false);
  const [problem, setProblem] = useState("");
  const [over, setOver] = useState(false);
  const [withArtist, setWithArtist] = useState(false);
  const queue = useRef(Promise.resolve());

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  const patch = (key: string, part: Partial<Item>) =>
    setItems((list) => list.map((item) => (item.key === key ? { ...item, ...part } : item)));

  /** Reads one file: its kind and tags, then its sound, one file at a time so the page stays quick. */
  const take = (file: Blob, name: string) => {
    const key = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    setItems((list) => [
      ...list,
      { key, file, name, size: file.size, kind: null, title: titleFrom(name), state: "reading" },
    ]);
    queue.current = queue.current.then(async () => {
      try {
        const tags = await readTags(file);
        if (!tags.kind) {
          patch(key, { state: "failed", problem: "Not an MP3 or M4A file" });
          return;
        }
        patch(key, {
          kind: tags.kind,
          artist: tags.artist,
          ...(tags.title ? { title: tags.title } : {}),
        });
        const read = await analyse(file);
        patch(key, { state: "ready", read });
      } catch {
        patch(key, { state: "failed", problem: "Could not be read" });
      }
    });
  };

  const takeFiles = (list: FileList | File[]) => {
    const files = [...list];
    const wrong = files.filter((file) => !allowed(file));
    files
      .filter(allowed)
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
      .forEach((file) => take(file, file.name));
    setProblem(wrong.length ? `Only MP3 and M4A: left out ${wrong.map((f) => f.name).join(", ")}` : "");
  };

  /** A file from a link: it must be the song file itself, and the site must let pages read it. */
  const fetchLink = async () => {
    const url = link.trim();
    if (!url) return;
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      setProblem("That is not a link. It should start with https://");
      return;
    }
    if (/(^|\.)(youtube\.com|youtu\.be|tiktok\.com|facebook\.com|spotify\.com)$/i.test(parsed.hostname)) {
      setProblem("Links to video or music sites cannot be used. Use a link to an MP3 or M4A file you may use.");
      return;
    }
    setFetching(true);
    setProblem("");
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`The site answered ${response.status}`);
      const blob = await response.blob();
      const kind = kindOf(new Uint8Array(await blob.slice(0, 12).arrayBuffer()));
      if (!kind) throw new Error("The link is not an MP3 or M4A file");
      const fromUrl = decodeURIComponent(parsed.pathname.split("/").pop() || "song");
      const name = /\.(mp3|m4a)$/i.test(fromUrl) ? fromUrl : `${fromUrl}.${kind}`;
      take(blob, name);
      setLink("");
    } catch (error) {
      setProblem(
        error instanceof TypeError
          ? "That site does not let other pages read its files. Download the file, then drop it here."
          : (error as Error).message,
      );
    } finally {
      setFetching(false);
    }
  };

  const ready = items.filter((item) => item.state === "ready");
  const reading = items.some((item) => item.state === "reading");
  const seconds = ready.reduce((sum, item) => sum + (item.read?.frames ?? 0) / FPS, 0);
  const add = () => {
    const stamp = Date.now();
    onAdd(
      ready.map((item, i) => ({
        id: `${stamp}-${i}`,
        title:
          (withArtist && item.artist ? `${item.artist} - ${item.title}` : item.title).trim() || titleFrom(item.name),
        blob: item.file,
        ...item.read!,
      })),
    );
    dialog.current?.close();
  };

  return (
    <dialog ref={dialog} className="uploaddialog" aria-labelledby="upload-title" onClose={onClose}>
      <h2 id="upload-title">Upload songs</h2>
      <p className="hint small up-lead">MP3 and M4A only. Use songs you own or have the right to use.</p>

      <form
        className="up-link"
        onSubmit={(event) => {
          event.preventDefault();
          void fetchLink();
        }}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
        </svg>
        <input
          aria-label="Link to an MP3 or M4A file"
          placeholder="Paste a link to an .mp3 or .m4a file"
          value={link}
          spellCheck={false}
          onChange={(event) => setLink(event.target.value)}
        />
        {link && (
          <button type="button" className="up-clear" aria-label="Clear the link" onClick={() => setLink("")}>
            ✕
          </button>
        )}
        <button type="submit" className="main" disabled={!link.trim() || fetching}>
          {fetching ? "Getting…" : "Add link"}
        </button>
      </form>

      <label
        className={`up-drop${over ? " over" : ""}`}
        onDragOver={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setOver(false);
          takeFiles(event.dataTransfer.files);
        }}
      >
        <input
          id="upload-files"
          type="file"
          accept=".mp3,.m4a,audio/mpeg,audio/mp4,audio/x-m4a"
          multiple
          onChange={(event) => {
            if (event.target.files) takeFiles(event.target.files);
            event.target.value = "";
          }}
        />
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 16V4M7 9l5-5 5 5M5 15v3a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-3" />
        </svg>
        <strong>Drop MP3 or M4A files here</strong>
        <span>
          or <u>choose files</u> · several at once
        </span>
      </label>

      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}

      {items.length > 0 && (
        <div className="up-table" role="table" aria-label="Songs to add">
          <div className="up-head" role="row">
            <span role="columnheader">Song</span>
            <span role="columnheader">Format</span>
            <span role="columnheader">Length</span>
            <span role="columnheader">Size</span>
            <span role="columnheader">
              <span className="hidden">Remove</span>
            </span>
          </div>
          {items.map((item) => (
            <div key={item.key} role="row" className={`up-row ${item.state}`}>
              <span role="cell" className="up-name">
                <input
                  aria-label={`Name of ${item.name}`}
                  value={item.title}
                  disabled={item.state === "failed"}
                  onChange={(event) => patch(item.key, { title: event.target.value })}
                />
                <small>
                  {item.state === "failed" ? item.problem : item.artist ? `${item.artist} · ${item.name}` : item.name}
                </small>
              </span>
              <span role="cell">
                {item.kind ? <b className={`up-kind ${item.kind}`}>{item.kind.toUpperCase()}</b> : "—"}
              </span>
              <span role="cell" className="up-num">
                {item.state === "reading" ? (
                  <i className="up-spin" aria-label="Reading" />
                ) : item.read ? (
                  clock(item.read.frames / FPS)
                ) : (
                  "—"
                )}
              </span>
              <span role="cell" className="up-num">
                {sizeText(item.size)}
              </span>
              <span role="cell">
                <button
                  type="button"
                  className="icon"
                  aria-label={`Remove ${item.title}`}
                  title="Remove"
                  onClick={() => setItems((list) => list.filter((i) => i.key !== item.key))}
                >
                  ✕
                </button>
              </span>
            </div>
          ))}
        </div>
      )}

      <div className="actions up-actions">
        {items.some((item) => item.artist) && (
          <label className="up-artist">
            <input type="checkbox" checked={withArtist} onChange={(event) => setWithArtist(event.target.checked)} />
            <span>Put the artist before the name</span>
          </label>
        )}
        <span className="up-total">
          {ready.length > 0 ? `${ready.length} song${ready.length === 1 ? "" : "s"} · ${clock(seconds)}` : ""}
          {reading && " · reading…"}
        </span>
        <button type="button" onClick={() => dialog.current?.close()}>
          Close
        </button>
        <button type="button" className="main" disabled={!ready.length || reading} onClick={add}>
          Add to {template}
        </button>
      </div>
    </dialog>
  );
};
