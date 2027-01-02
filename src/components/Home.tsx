import { useState } from "react";

/** One template as a project on the home screen. */
export type Project = {
  id: string;
  name: string;
  /** Size of its songs and length of its video, as "133.5M | 41:59". */
  note: string;
  /** The one open in the editor. */
  here: boolean;
  /** It has songs of yours, not only the samples. */
  hasSongs: boolean;
  /** One of your saved styles, not a template with its own songs. */
  own: boolean;
  picture: React.ReactNode;
};

/** Heights of the music bars behind "Create project", 0–1: two hills, the same every time. */
const BARS = Array.from({ length: 64 }, (_, i) => {
  const hill = Math.exp(-(((i - 18) / 13) ** 2)) + 0.8 * Math.exp(-(((i - 47) / 11) ** 2));
  return 0.12 + 0.62 * hill * (0.55 + 0.45 * Math.abs(Math.sin(i * 2.4)));
});

/**
 * The first screen: every template as a project. A click opens it in the editor; a right click,
 * or the ⋯ button, offers the rest.
 */
export const Home = ({
  projects,
  renaming,
  onCreate,
  onOpen,
  onMenu,
  onRename,
  onDelete,
  onClose,
}: {
  projects: Project[];
  renaming: string | null;
  onCreate: () => void;
  onOpen: (id: string) => void;
  onMenu: (id: string, x: number, y: number) => void;
  /** The new name, or null to keep the old one. */
  onRename: (id: string, name: string | null) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}) => {
  const [query, setQuery] = useState("");
  const shown = projects.filter((p) => p.name.toLowerCase().includes(query.trim().toLowerCase()));
  const card = (p: Project) => (
    <li
      key={p.id}
      onContextMenu={(event) => {
        event.preventDefault();
        onMenu(p.id, event.clientX, event.clientY);
      }}
    >
      <button
        type="button"
        className="project"
        aria-current={p.here || undefined}
        onClick={() => onOpen(p.id)}
        onKeyDown={(event) => event.key === "Delete" && onDelete(p.id)}
      >
        <span className="frame">{p.picture}</span>
      </button>
      {p.here && <span className="herebadge">Open now</span>}
      <button
        type="button"
        className="icon more"
        aria-label={`More for ${p.name}`}
        aria-haspopup="menu"
        onClick={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          onMenu(p.id, box.left, box.bottom + 4);
        }}
      >
        ⋯
      </button>
      {renaming === p.id ? (
        <input
          className="rename"
          aria-label={`New name for ${p.name}`}
          defaultValue={p.name}
          autoFocus
          onFocus={(event) => event.currentTarget.select()}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
            if (event.key === "Escape") onRename(p.id, null);
          }}
          onBlur={(event) => onRename(p.id, event.currentTarget.value)}
        />
      ) : (
        <b>{p.name}</b>
      )}
      <small>
        {p.note.split(" | ").map((part) => (
          <span key={part}>{part}</span>
        ))}
      </small>
    </li>
  );
  const templates = shown.filter((p) => !p.own);
  const own = shown.filter((p) => p.own);
  const now = projects.find((p) => p.here);
  // The open project in front, then those with your own songs, then the others.
  const front = projects
    .filter((p) => !p.own)
    .sort((a, b) => Number(b.here) - Number(a.here) || Number(b.hasSongs) - Number(a.hasSongs))
    .slice(0, 3);
  return (
    <section className="home" aria-label="Home">
      <div className="homebar">
        <h1 className="brand">
          <img className="brand-mark" src="./logo-mark.png" alt="" width="26" height="26" />
          <span>
            S-Thea <b>Group</b>
          </span>
        </h1>
        <button type="button" onClick={onClose}>
          Back to editor
        </button>
      </div>
      <div className="homebody">
        <div className="hero">
          <div className="herobars" aria-hidden="true">
            {BARS.map((height, i) => (
              <i key={i} style={{ height: `${height * 100}%`, animationDelay: `${-((i * 0.37) % 2.6)}s` }} />
            ))}
          </div>
          <div className="herotext">
            <h2>Make a new playlist video</h2>
            <p>{now ? `Starts with the look of ${now.name}. Add your songs next.` : "Add your songs next."}</p>
            <div>
              <button type="button" className="create" onClick={onCreate}>
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M12 5v14M5 12h14" />
                </svg>
                Create project
              </button>
              {now && (
                <button type="button" className="continue" onClick={() => onOpen(now.id)}>
                  Continue {now.name}
                </button>
              )}
            </div>
          </div>
          <div className="herofan" aria-hidden="true">
            {front.map((p) => (
              <span key={p.id}>{p.picture}</span>
            ))}
          </div>
        </div>
        <div className="homehead">
          <h2>
            Projects <small>{templates.length}</small>
          </h2>
          <input
            type="search"
            aria-label="Search projects"
            placeholder="Search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <ul className="projects">{templates.map(card)}</ul>
        {own.length > 0 && (
          <>
            <div className="homehead">
              <h2>
                My templates <small>{own.length}</small>
              </h2>
            </div>
            <ul className="projects">{own.map(card)}</ul>
          </>
        )}
        {!shown.length && <p className="hint">Nothing is called “{query}”.</p>}
      </div>
    </section>
  );
};
