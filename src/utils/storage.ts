import { DEFAULTS, type Template } from "../video/themes";
import { THUMB_DEFAULTS, type Thumb } from "../video/thumbnail";
import { SHORT_DEFAULTS, type Short } from "./short";
import type { Settings, Song } from "../types";

/** Work is kept in this browser only: settings in localStorage, songs and photo in IndexedDB. */

const SETTINGS = "playlist-video-settings";
const TEMPLATES = "playlist-video-templates";
const SHORT = "playlist-video-short";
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

export const loadSettings = (): Settings => {
  const saved = read<Settings>(SETTINGS);
  if (!saved) return DEFAULTS;
  return {
    layout: saved.layout ?? DEFAULTS.layout,
    look: { ...DEFAULTS.look, ...saved.look },
    words: { ...DEFAULTS.words, ...saved.words },
    photo: { ...DEFAULTS.photo, ...saved.photo },
  };
};
export const saveSettings = (settings: Settings) => write(SETTINGS, settings);
export const loadTemplates = () => read<Template[]>(TEMPLATES) ?? [];
export const saveTemplates = (templates: Template[]) => write(TEMPLATES, templates);

export const loadShort = (): Short => ({ ...SHORT_DEFAULTS, ...read<Short>(SHORT) });
export const saveShort = (short: Short) => write(SHORT, short);
export const loadThumb = (): Thumb => {
  const saved = read<Thumb>(THUMBNAIL);
  if (!saved) return THUMB_DEFAULTS;
  return { ...THUMB_DEFAULTS, ...saved, words: { ...THUMB_DEFAULTS.words, ...saved.words } };
};
export const saveThumb = (thumb: Thumb) => write(THUMBNAIL, thumb);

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

export const saveSong = (song: Song) => run("readwrite", (s) => s.put(song, `song:${song.id}`));
export const savePhoto = (blob: Blob) => run("readwrite", (s) => s.put(blob, "photo"));
export const loadPhoto = () => run<Blob | undefined>("readonly", (s) => s.get("photo"));
/** The photo and the logo of the thumbnail maker; null takes the picture away. */
type PictureKey = "thumb-photo" | "thumb-logo";
export const savePicture = async (key: PictureKey, blob: Blob | null) => {
  if (blob) await run("readwrite", (s) => s.put(blob, key));
  else await run("readwrite", (s) => s.delete(key));
};
export const loadPicture = (key: PictureKey) => run<Blob | undefined>("readonly", (s) => s.get(key));
export const saveOrder = (songs: Song[]) =>
  run("readwrite", (s) =>
    s.put(
      songs.map(({ id, title }) => ({ id, title })),
      "order",
    ),
  );
export const loadSongs = async (): Promise<Song[] | null> => {
  const order = await run<{ id: string; title: string }[] | undefined>("readonly", (s) => s.get("order"));
  if (!order) return null;
  const songs = await Promise.all(
    order.map(async ({ id, title }) => {
      const song = await run<Song | undefined>("readonly", (s) => s.get(`song:${id}`));
      return song ? { ...song, title } : null;
    }),
  );
  // Forget songs that were removed in an earlier visit.
  const keys = (await run("readonly", (s) => s.getAllKeys())) ?? [];
  const keep = new Set(order.map(({ id }) => `song:${id}`));
  for (const key of keys) {
    if (String(key).startsWith("song:") && !keep.has(String(key))) await run("readwrite", (s) => s.delete(key));
  }
  return songs.filter((song) => song !== null);
};
