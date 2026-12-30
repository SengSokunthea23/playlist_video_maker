/** The tags to paste into YouTube Studio with a video, kept inside YouTube's limit. */

/** The most characters all tags may take together. */
export const TAG_LIMIT = 500;
/** YouTube drops a longer tag without a word. */
const TAG_MAX = 100;

/** Characters the tags take, as YouTube counts: commas between them, and quotes round a tag with a space. */
export const tagLength = (tags: string[]) =>
  tags.reduce((sum, tag) => sum + tag.length + (/\s/.test(tag) ? 2 : 0), Math.max(0, tags.length - 1));

/** Tags as typed, with commas or new lines between them: tidied, and each one once. */
export const parseTags = (text: string) => {
  const seen = new Set<string>();
  return text
    .split(/[,\n]/)
    .map((tag) =>
      tag
        .replace(/[<>"#]/g, "")
        .replace(/\s+/g, " ")
        .trim(),
    )
    .filter((tag) => {
      const key = tag.toLowerCase();
      if (tag.length < 2 || tag.length > TAG_MAX || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
};

/** The tags that fit in the limit, in their order; one too long for the room left is passed over. */
export const fitTags = (tags: string[]) => {
  const kept: string[] = [];
  for (const tag of tags) if (tagLength([...kept, tag]) <= TAG_LIMIT) kept.push(tag);
  return kept;
};

/** Pieces of a line of words: split at its dots and dashes, without signs, hearts or a lone year. */
const pieces = (line: string) =>
  line
    .split(/[·•|,/\n:;()[\]]|\s[-–—]\s|[–—]/)
    .map((part) =>
      part
        .replace(/[^\p{L}\p{M}\p{N}\u200b\u200c\u200d '&.-]/gu, " ")
        .replace(/\s+/g, " ")
        .trim(),
    )
    .filter((part) => part && !/^\d+$/.test(part));

/**
 * Tags made from the video's own words: your own first, then its name, the name written as one word
 * (as people often type it), the lines round it, what it is, and its songs.
 */
export const makeTags = (video: { own: string; title: string; lines: string[]; songs: string[] }) => {
  const names = pieces(video.title);
  const joined = names.filter((name) => /^[\p{Script=Latin}\p{N} '&.-]+$/u.test(name) && name.includes(" "));
  return fitTags(
    parseTags(
      [
        video.own,
        ...names,
        ...joined.map((name) => name.replace(/[^\p{L}\p{N}]/gu, "").toLowerCase()),
        ...video.lines.flatMap(pieces),
        ...names.slice(0, 1).flatMap((name) => [`${name} songs`, `${name} playlist`]),
        ...(video.songs.length > 1 ? ["music playlist"] : []),
        ...video.songs.flatMap((song) => pieces(song).slice(0, 2)),
      ].join(","),
    ),
  );
};
