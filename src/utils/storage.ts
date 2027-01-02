import { DEFAULTS, type Template } from "../video/themes";
import type { Thumb } from "../video/thumbnail";
import { SHORT_DEFAULTS, type Short } from "./short";
import type { Settings, Song } from "../types";

/** Work is kept in this browser only: settings in localStorage, songs and photo in IndexedDB. */

const SETTINGS = "playlist-video-settings";
const TEMPLATES = "playlist-video-templates";
const SHORT = "playlist-video-short";
const OWN_TAGS = "playlist-video-own-tags";
const THUMBNAIL = "playlist-video-thumbnail";

const read = <T>(key: string): T | null => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null") as T | null;
  } catch {
    return null;
  }
};
const write = (key: string, value: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Private browsing: everything still works, it is just not remembered.
  }
};

/**
 * Focus List used to start with a black gradient over the whole video. It has none now (add a
 * rectangle for that), so the old one is taken out of saved looks.
 */
const dropOldShade = <L extends { elements?: { id: string }[] }>(look: L): L =>
  look.elements?.some((e) => e.id === "focus-shade")
    ? { ...look, elements: look.elements.filter((e) => e.id !== "focus-shade") }
    : look;

export const loadSettings = (): Settings => {
  const saved = read<Settings>(SETTINGS);
  if (!saved) return DEFAULTS;
  const copies = saved.copies ?? [];
  // A copy of a template that is no longer there: its template is used instead.
  const slot = copies.some((c) => c.id === saved.look?.slot) ? saved.look?.slot : undefined;
  return {
    layout: saved.layout ?? DEFAULTS.layout,
    look: dropOldShade({ ...DEFAULTS.look, ...saved.look, slot }),
    words: { ...DEFAULTS.words, ...saved.words },
    photo: { ...DEFAULTS.photo, ...saved.photo },
    frames: saved.frames ?? {},
    looks: Object.fromEntries(
      Object.entries(saved.looks ?? {}).map(([key, look]) => [key, look && dropOldShade(look)]),
    ),
    texts: saved.texts ?? {},
    copies,
    names: saved.names ?? {},
  };
};
export const saveSettings = (settings: Settings) => write(SETTINGS, settings);
export const loadTemplates = () => read<Template[]>(TEMPLATES) ?? [];
export const saveTemplates = (templates: Template[]) => write(TEMPLATES, templates);

/** Tags put on every video, as typed. */
export const loadOwnTags = () => read<string>(OWN_TAGS) ?? "";
export const saveOwnTags = (tags: string) => write(OWN_TAGS, tags);

export const loadShort = (): Short => ({ ...SHORT_DEFAULTS, ...read<Short>(SHORT) });
export const saveShort = (short: Short) => write(SHORT, short);
/**
 * Each template has its own cover, under its key. The files a cover is saved as are the same for all
 * of them. They are in the record of earlier versions, which had one cover for every template; that
 * cover is still there too, to be taken into a template on request.
 */
const thumbKey = (slot: string) => `${THUMBNAIL}:${slot}`;
export const loadThumb = (slot: string): Thumb => {
  const saved = read<Thumb>(thumbKey(slot));
  return { cover: saved?.cover, video: saved?.video, exports: read<Thumb>(THUMBNAIL)?.exports };
};
export const saveThumb = (slot: string, { cover, video, exports }: Thumb) => {
  write(thumbKey(slot), { cover, video });
  write(THUMBNAIL, { ...read<Thumb>(THUMBNAIL), exports });
};
/** The one cover earlier versions had for every template, if it was changed. */
export const loadOldThumb = (): Thumb | null => {
  const old = read<Thumb>(THUMBNAIL);
  return old && (old.cover || Object.keys(old.video ?? {}).length) ? { cover: old.cover, video: old.video } : null;
};

let database: Promise<IDBDatabase> | undefined;
const open = () =>
  (database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open("playlist-video", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("files");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }));

const run = async <T>(
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T | null> => {
  try {
    const db = await open();
    return await new Promise<T>((resolve, reject) => {
      const request = action(db.transaction("files", mode).objectStore("files"));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } catch {
    return null;
  }
};

/** A song; the pieces of one long file keep that file once, under "audio:<source>", not in each piece. */
export const saveSong = async (song: Song) => {
  if (!song.source) return run("readwrite", (s) => s.put(song, `song:${song.id}`));
  const key = `audio:${song.source}`;
  const has = await run<IDBValidKey | undefined>("readonly", (s) => s.getKey(key));
  if (!has) await run("readwrite", (s) => s.put(song.blob, key));
  return run("readwrite", (s) => s.put({ ...song, blob: undefined }, `song:${song.id}`));
};
/** The shared files of cut songs, read once: the pieces of one file get the same Blob. */
const shared = new Map<string, Promise<Blob | undefined | null>>();
const sharedFile = (source: string) => {
  if (!shared.has(source))
    shared.set(
      source,
      run<Blob | undefined>("readonly", (s) => s.get(`audio:${source}`)),
    );
  return shared.get(source)!;
};
export const savePhoto = (blob: Blob) => run("readwrite", (s) => s.put(blob, "photo"));
export const loadPhoto = () => run<Blob | undefined>("readonly", (s) => s.get("photo"));
/** The cover's photo, its background and its whole picture: one of each for a template, "thumb-photo:<key>". */
const THUMB_PICTURES = ["thumb-photo", "thumb-back", "thumb-local"] as const;
type ThumbPicture = (typeof THUMB_PICTURES)[number];
/** "photo:<design>" is the own photo of one template design. */
type PictureKey =
  | ThumbPicture
  | `${ThumbPicture}:${string}`
  | "band-photo"
  | `photo:${string}`
  /** The whole photo that a cut-out figure was made from. */
  | `whole:${string}`
  | `el:${string}`
  /** A video laid over the picture, by its own id. */
  | `over:${string}`
  | `back:${string}`
  | `panel:${string}`
  | `band:${string}`;
export const savePicture = async (key: PictureKey, blob: Blob | null) => {
  if (blob) await run("readwrite", (s) => s.put(blob, key));
  else await run("readwrite", (s) => s.delete(key));
};
export const loadPicture = (key: PictureKey) => run<Blob | undefined>("readonly", (s) => s.get(key));
/** Gives a template's cover to another one; without `from`, the pictures of the one cover of earlier versions. */
export const copyThumb = async (from: string | null, to: string) => {
  if (from) {
    const { cover, video } = loadThumb(from);
    write(thumbKey(to), { cover, video });
  }
  for (const key of THUMB_PICTURES) {
    const blob = await loadPicture(from ? `${key}:${from}` : key);
    if (blob) await savePicture(`${key}:${to}`, blob);
  }
};
/** The files of your own fonts, by name in small letters. */
export const saveFontFile = (name: string, file: Blob) => run("readwrite", (s) => s.put(file, `font:${name}`));
export const loadFontFiles = async (): Promise<[string, Blob][]> => {
  const keys = ((await run<IDBValidKey[]>("readonly", (s) => s.getAllKeys())) ?? []).map(String);
  const files = await Promise.all(
    keys
      .filter((key) => key.startsWith("font:"))
      .map(async (key) => [key.slice(5), await run<Blob | undefined>("readonly", (s) => s.get(key))] as const),
  );
  return files.flatMap(([name, file]) => (file ? [[name, file]] : []));
};
/** The folder exports are saved in, when the browser can remember one. */
export const saveFolder = async (folder: FileSystemDirectoryHandle | null) => {
  if (folder) await run("readwrite", (s) => s.put(folder, "export-folder"));
  else await run("readwrite", (s) => s.delete("export-folder"));
};
export const loadFolder = () => run<FileSystemDirectoryHandle | undefined>("readonly", (s) => s.get("export-folder"));
/** Each template design has its own song list, in its own order. */
type Order = { id: string; title: string }[];
const orderKey = (design: string) => `order:${design}`;
/** The one song list of earlier versions becomes the list of the template that was in use. */
export const migrateOrder = async (design: string) => {
  const old = await run<Order | undefined>("readonly", (s) => s.get("order"));
  if (!old) return;
  const has = await run<Order | undefined>("readonly", (s) => s.get(orderKey(design)));
  if (!has) await run("readwrite", (s) => s.put(old, orderKey(design)));
  await run("readwrite", (s) => s.delete("order"));
};
export const saveOrder = (design: string, songs: Song[]) =>
  run("readwrite", (s) =>
    s.put(
      songs.map(({ id, title }) => ({ id, title })),
      orderKey(design),
    ),
  );
/** The songs of one template design, or null when it has never had songs of its own. */
export const loadSongs = async (design: string): Promise<Song[] | null> => {
  const order = await run<Order | undefined>("readonly", (s) => s.get(orderKey(design)));
  if (!order) return null;
  const songs = await Promise.all(
    order.map(async ({ id, title }) => {
      const song = await run<Song | undefined>("readonly", (s) => s.get(`song:${id}`));
      if (!song) return null;
      if (song.source && !song.blob) {
        const blob = await sharedFile(song.source);
        return blob ? { ...song, blob, title } : null;
      }
      return { ...song, title };
    }),
  );
  return songs.filter((song) => song !== null);
};
/** Forgets the song list and pictures of duplicated templates that were deleted. */
export const pruneCopies = async (keep: string[]) => {
  try {
    for (const key of Object.keys(localStorage)) {
      const slot = key.startsWith(thumbKey("copy-")) ? key.slice(thumbKey("").length) : "";
      if (slot && !keep.includes(slot)) localStorage.removeItem(key);
    }
  } catch {
    // Private browsing: nothing was remembered.
  }
  const keys = ((await run<IDBValidKey[]>("readonly", (s) => s.getAllKeys())) ?? []).map(String);
  for (const key of keys) {
    const m = /^(?:order|photo|whole|back|panel|thumb-photo|thumb-back|thumb-local):(copy-[\w-]+)$/.exec(key);
    if (m && !keep.includes(m[1])) await run("readwrite", (s) => s.delete(key));
  }
};
/** Forgets overlay videos that no template, saved template or song uses any more: removed in an earlier visit. */
export const pruneOverlays = async () => {
  const keys = ((await run<IDBValidKey[]>("readonly", (s) => s.getAllKeys())) ?? []).map(String);
  const files = keys.filter((key) => key.startsWith("over:"));
  if (!files.length) return;
  const looks: unknown[] = [read(SETTINGS), read(TEMPLATES)];
  for (const key of keys.filter((k) => k.startsWith("song:")))
    looks.push((await run<Song | undefined>("readonly", (s) => s.get(key)))?.look);
  const used = JSON.stringify(looks);
  for (const key of files) if (!used.includes(`"${key.slice(5)}"`)) await run("readwrite", (s) => s.delete(key));
};
/** Forgets songs that no template lists any more: removed in an earlier visit. */
export const pruneSongs = async () => {
  const keys = ((await run<IDBValidKey[]>("readonly", (s) => s.getAllKeys())) ?? []).map(String);
  const keep = new Set<string>();
  for (const key of keys.filter((k) => k.startsWith("order:"))) {
    const order = await run<Order | undefined>("readonly", (s) => s.get(key));
    for (const { id } of order ?? []) keep.add(`song:${id}`);
  }
  // The shared files of cut songs stay while a piece of them is kept.
  const sources = new Set<string>();
  for (const key of keep) {
    const song = await run<Song | undefined>("readonly", (s) => s.get(key));
    if (song?.source) sources.add(`audio:${song.source}`);
  }
  for (const key of keys) {
    if (key.startsWith("song:") && !keep.has(key)) await run("readwrite", (s) => s.delete(key));
    if (key.startsWith("audio:") && !sources.has(key)) await run("readwrite", (s) => s.delete(key));
  }
};
