import { useMemo, useState } from "react";
import * as storage from "../utils/storage";
import { TAG_LIMIT, fitTags, makeTags, parseTags, tagLength } from "../utils/youtubeTags";

/** Tags for YouTube, made from the video's words: change them, then copy them all at once. */
export const YouTubeTags = ({ title, lines, songs }: { title: string; lines: string[]; songs: string[] }) => {
  const [own, setOwn] = useState(storage.loadOwnTags);
  /** The tags as you changed them; null while they are the ones made from the video. */
  const [typed, setTyped] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  const made = useMemo(() => makeTags({ own, title, lines, songs }).join(", "), [own, title, lines, songs]);
  const all = parseTags(typed ?? made);
  const kept = fitTags(all);
  const over = all.length - kept.length;
  const changed = () => {
    setCopied(false);
    setFailed(false);
  };
  return (
    <details className="yttags" open>
      <summary>YouTube tags</summary>
      <textarea
        aria-label="YouTube tags, with commas between them"
        rows={4}
        value={typed ?? made}
        onChange={(event) => {
          setTyped(event.target.value);
          changed();
        }}
      />
      <p className={over ? "problem" : "hint small"} role="status">
        {tagLength(all)} / {TAG_LIMIT} characters · {all.length} tags
        {over > 0 && ` · ${over} did not fit and will not be copied`}
      </p>
      <label className="field" htmlFor="own-tags">
        <span>Always add (channel name, common misspellings)</span>
        <input
          id="own-tags"
          type="text"
          placeholder="s-thea, sthea, s thea"
          value={own}
          onChange={(event) => {
            setOwn(event.target.value);
            storage.saveOwnTags(event.target.value);
            // Made again with them, unless you changed the tags yourself: then they go in front.
            if (typed !== null)
              setTyped([event.target.value, ...all.filter((t) => !parseTags(own).includes(t))].join(", "));
            changed();
          }}
        />
      </label>
      <div className="yttagsrow">
        <button
          type="button"
          className="main"
          disabled={!kept.length}
          onClick={() =>
            void navigator.clipboard.writeText(kept.join(",")).then(
              () => setCopied(true),
              () => setFailed(true),
            )
          }
        >
          {copied ? "Tags copied ✓" : "Copy tags"}
        </button>
        {typed !== null && (
          <button
            type="button"
            onClick={() => {
              setTyped(null);
              changed();
            }}
          >
            Make again
          </button>
        )}
        {failed && <span className="hint">Could not copy: select the tags and press Ctrl+C.</span>}
      </div>
    </details>
  );
};
