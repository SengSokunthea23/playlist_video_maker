import { useEffect, useRef, useState } from "react";

/** What the project is, as a video editor's Details panel. A row of null is a dividing line. */
export const DetailsDialog = ({
  rows,
  onClose,
}: {
  rows: (readonly [string, string] | null)[];
  onClose: () => void;
}) => {
  const dialog = useRef<HTMLDialogElement>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => dialog.current?.showModal(), []);
  const text = rows.map((row) => (row ? `${row[0]}: ${row[1]}` : "")).join("\n");
  return (
    <dialog ref={dialog} aria-labelledby="details-title" onClose={onClose}>
      <h2 id="details-title">Details</h2>
      <dl className="details">
        {rows.map((row, i) =>
          row ? (
            <div key={row[0]}>
              <dt>{row[0]}</dt>
              <dd>{row[1]}</dd>
            </div>
          ) : (
            <hr key={i} />
          ),
        )}
      </dl>
      <div className="actions">
        <button
          type="button"
          onClick={() =>
            void navigator.clipboard.writeText(text).then(
              () => setCopied(true),
              () => setCopied(false),
            )
          }
        >
          {copied ? "Copied ✓" : "Copy"}
        </button>
        <button type="button" className="main" onClick={() => dialog.current?.close()}>
          Close
        </button>
      </div>
    </dialog>
  );
};
