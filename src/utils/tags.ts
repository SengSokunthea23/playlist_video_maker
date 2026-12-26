/** What a song file says about itself: its kind, and the title and artist written in it. */
export type SongTags = { kind: "mp3" | "m4a" | null; title?: string; artist?: string };

const text = (bytes: Uint8Array, encoding: string) => {
  try {
    return new TextDecoder(encoding).decode(bytes).replace(/\0+/g, " ").trim();
  } catch {
    return "";
  }
};

/** The kind of file, from its first bytes: MP3 (ID3 tag or an MPEG frame) or M4A (an MP4 box). */
export const kindOf = (head: Uint8Array): SongTags["kind"] => {
  if (head[0] === 0x49 && head[1] === 0x44 && head[2] === 0x33) return "mp3"; // "ID3"
  if (head[0] === 0xff && (head[1] & 0xe0) === 0xe0) return "mp3"; // MPEG audio frame
  if (text(head.subarray(4, 8), "latin1") === "ftyp") return "m4a";
  return null;
};

/** Text of an ID3v2 text frame: its first byte says how the text is written. */
const id3Text = (body: Uint8Array) => {
  const encoding = ["latin1", "utf-16", "utf-16be", "utf-8"][body[0]] ?? "latin1";
  return text(body.subarray(1), encoding);
};

const mp3Tags = (bytes: Uint8Array): Omit<SongTags, "kind"> => {
  const out: Omit<SongTags, "kind"> = {};
  if (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) {
    const version = bytes[3];
    const syncsafe = (at: number) =>
      ((bytes[at] & 0x7f) << 21) |
      ((bytes[at + 1] & 0x7f) << 14) |
      ((bytes[at + 2] & 0x7f) << 7) |
      (bytes[at + 3] & 0x7f);
    const end = Math.min(bytes.length, 10 + syncsafe(6));
    let at = 10;
    // An extended header comes first when its flag is set.
    if (bytes[5] & 0x40)
      at += version === 4 ? syncsafe(10) : ((bytes[10] << 24) | (bytes[11] << 16) | (bytes[12] << 8) | bytes[13]) + 4;
    const idLength = version === 2 ? 3 : 4;
    const headLength = version === 2 ? 6 : 10;
    const names = version === 2 ? { title: "TT2", artist: "TP1" } : { title: "TIT2", artist: "TPE1" };
    while (at + headLength < end) {
      const id = text(bytes.subarray(at, at + idLength), "latin1");
      if (!/^[A-Z0-9]+$/.test(id)) break;
      const size =
        version === 2
          ? (bytes[at + 3] << 16) | (bytes[at + 4] << 8) | bytes[at + 5]
          : version === 4
            ? syncsafe(at + 4)
            : ((bytes[at + 4] << 24) | (bytes[at + 5] << 16) | (bytes[at + 6] << 8) | bytes[at + 7]) >>> 0;
      const body = bytes.subarray(at + headLength, at + headLength + size);
      if (id === names.title) out.title = id3Text(body);
      if (id === names.artist) out.artist = id3Text(body);
      at += headLength + size;
    }
  }
  // An old ID3v1 tag at the very end, when there is no newer one.
  const tail = bytes.subarray(bytes.length - 128);
  if (!out.title && text(tail.subarray(0, 3), "latin1") === "TAG") {
    out.title = text(tail.subarray(3, 33), "latin1") || undefined;
    out.artist = out.artist || text(tail.subarray(33, 63), "latin1") || undefined;
  }
  return out;
};

/** The boxes of an MP4 file inside `from`–`to`, by name. */
const boxes = (view: DataView, from: number, to: number) => {
  const found: { name: string; start: number; end: number }[] = [];
  let at = from;
  while (at + 8 <= to) {
    let size = view.getUint32(at);
    const name = String.fromCharCode(
      view.getUint8(at + 4),
      view.getUint8(at + 5),
      view.getUint8(at + 6),
      view.getUint8(at + 7),
    );
    let head = 8;
    if (size === 1) {
      size = Number(view.getBigUint64(at + 8));
      head = 16;
    } else if (size === 0) size = to - at;
    if (size < head || at + size > to) break;
    found.push({ name, start: at + head, end: at + size });
    at += size;
  }
  return found;
};

const m4aTags = (bytes: Uint8Array): Omit<SongTags, "kind"> => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const find = (list: ReturnType<typeof boxes>, name: string) => list.find((b) => b.name === name);
  const moov = find(boxes(view, 0, bytes.length), "moov");
  const udta = moov && find(boxes(view, moov.start, moov.end), "udta");
  const meta = udta && find(boxes(view, udta.start, udta.end), "meta");
  // "meta" has 4 bytes of version and flags before its own boxes.
  const ilst = meta && find(boxes(view, meta.start + 4, meta.end), "ilst");
  if (!ilst) return {};
  const value = (name: string) => {
    const item = find(boxes(view, ilst.start, ilst.end), name);
    const data = item && find(boxes(view, item.start, item.end), "data");
    // The text follows 8 bytes saying its type and language.
    return data ? text(bytes.subarray(data.start + 8, data.end), "utf-8") || undefined : undefined;
  };
  return { title: value("\u00a9nam"), artist: value("\u00a9ART") };
};

/** Reads the kind of a song file and the title and artist written in it, if any. */
export const readTags = async (blob: Blob): Promise<SongTags> => {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const kind = kindOf(bytes.subarray(0, 12));
  try {
    if (kind === "mp3") return { kind, ...mp3Tags(bytes) };
    if (kind === "m4a") return { kind, ...m4aTags(bytes) };
  } catch {
    // A tag that cannot be read leaves the name from the file.
  }
  return { kind };
};
