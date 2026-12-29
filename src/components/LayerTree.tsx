import { useState } from "react";

/** How a layer is drawn in the list: a frame, a group, an image, text or a shape. */
export type LayerKind = "frame" | "group" | "image" | "text" | "shape" | "spectrum";

export type LayerNode = {
  id: string;
  name: string;
  kind: LayerKind;
  /** The eye hides this part of the video; layers without it cannot be hidden. */
  hide?: string;
  /** Its text, when a double-click renames it in place (a song's name, the title…). */
  edit?: string;
  children?: LayerNode[];
};

/** Small line icons, as a design tool shows beside each layer. */
const ICONS: Record<LayerKind, string> = {
  frame: "M8 4v16M16 4v16M4 8h16M4 16h16",
  group: "M4 4h4M12 4h4M20 4v4M20 12v4M4 12v4M4 20h4M12 20h4M20 20h0M4 4v0",
  image: "M5 5h14v14H5zM5 15l4-4 4 4 2-2 4 4M14.5 9.5h.01",
  text: "M6 6h12M12 6v13M9.5 19h5",
  shape: "M5 7h14v10H5z",
  spectrum: "M5 14v-4M9 17V7M13 15V9M17 18V6",
};

const Lock = ({ shut }: { shut: boolean }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <rect x="6" y="11" width="12" height="9" rx="1.6" />
    <path d={shut ? "M8.5 11V8a3.5 3.5 0 0 1 7 0v3" : "M8.5 11V8a3.5 3.5 0 0 1 6.8-1.2"} />
  </svg>
);

const Eye = ({ open }: { open: boolean }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    {open ? (
      <>
        <path d="M2.5 12S6 6 12 6s9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6z" />
        <circle cx="12" cy="12" r="2.6" />
      </>
    ) : (
      <path d="M3 10c2 2.6 5 4 9 4s7-1.4 9-4M6 12.6l-1.6 2.2M10 13.8l-.6 2.6M14 13.8l.6 2.6M18 12.6l1.6 2.2" />
    )}
  </svg>
);

type Props = {
  nodes: LayerNode[];
  /** The selected layer's id. */
  active: string;
  hidden: string[];
  /** The ids of locked layers and groups. */
  locked?: string[];
  /** Locks or unlocks a layer or a group; every row but the frame has a lock when this is given. */
  onLock?: (node: LayerNode) => void;
  onSelect: (node: LayerNode) => void;
  /** Alt+click on a layer: a copy of it, as Alt+drag makes one in Figma. */
  onDuplicate?: (node: LayerNode) => void;
  onToggle: (layer: string) => void;
  onHover: (node: LayerNode | null) => void;
  /** A layer renamed in place: the new text. */
  onRename?: (node: LayerNode, text: string) => void;
  /** Whether a layer can be dragged up or down the list. */
  movable?: (node: LayerNode) => boolean;
  /** Whether a group takes a layer dropped on it. */
  holds?: (node: LayerNode) => boolean;
  /** A layer dropped above or below another, or into a group. */
  onMove?: (node: LayerNode, target: LayerNode, place: Place) => void;
};

export type Place = "above" | "below" | "in";

/**
 * Layers as a design tool lists them: a tree with an icon for each kind, children indented under
 * their frame with an arrow to fold them, and a lock and an eye on hover to lock or hide a layer. Hidden layers, and
 * everything inside them, are shown dimmed with a closed eye. As in Figma, a double-click on a
 * layer with text (or F2 / Enter on it) renames it in place: Enter or a click away keeps it, Esc not.
 */
export const LayerTree = ({
  nodes,
  active,
  hidden,
  locked = [],
  onLock,
  onSelect,
  onDuplicate,
  onToggle,
  onHover,
  onRename,
  movable,
  holds,
  onMove,
}: Props) => {
  // The layer being dragged, and where it would go.
  const [dragging, setDragging] = useState<LayerNode | null>(null);
  const [drop, setDrop] = useState<{ id: string; place: Place } | null>(null);
  const placeAt = (node: LayerNode, event: React.DragEvent<HTMLElement>): Place | null => {
    if (!dragging || node.id === dragging.id) return null;
    if (movable?.(node)) {
      const box = event.currentTarget.getBoundingClientRect();
      return event.clientY < box.top + box.height / 2 ? "above" : "below";
    }
    return holds?.(node) ? "in" : null;
  };
  const [folded, setFolded] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const startEdit = (node: LayerNode) => {
    if (node.edit === undefined || !onRename) return;
    onSelect(node);
    setEditing({ id: node.id, text: node.edit });
  };
  const finish = (node: LayerNode, keep: boolean) => {
    if (keep && editing && editing.text !== node.edit) onRename?.(node, editing.text);
    setEditing(null);
  };
  const fold = (id: string) =>
    setFolded((set) => {
      const next = new Set(set);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const rows = (list: LayerNode[], depth: number, dimmed: boolean, inLocked = false): React.ReactNode[] =>
    list.flatMap((node) => {
      const off = node.hide ? hidden.includes(node.hide) : false;
      const own = locked.includes(node.id);
      // Inside a locked group a layer is locked too: its lock shows faintly, as in Figma.
      const shut = own || inLocked;
      const canLock = Boolean(onLock) && node.kind !== "frame";
      const open = !folded.has(node.id);
      const parent = Boolean(node.children?.length);
      const row = (
        <li
          key={node.id}
          role="treeitem"
          aria-level={depth + 1}
          aria-selected={active === node.id}
          aria-expanded={parent ? open : undefined}
          className={`layerrow${active === node.id ? " on" : ""}${off || dimmed ? " off" : ""}${off ? " hidden" : ""}${shut ? " locked" : ""}${inLocked && !own ? " inherit" : ""}${drop?.id === node.id ? ` drop-${drop.place}` : ""}${dragging?.id === node.id ? " dragging" : ""}`}
          style={{ paddingLeft: 8 + depth * 16 }}
          onPointerEnter={() => onHover(node)}
          onPointerLeave={() => onHover(null)}
          draggable={Boolean(onMove && movable?.(node) && editing?.id !== node.id)}
          onDragStart={(event) => {
            event.dataTransfer.effectAllowed = "move";
            event.dataTransfer.setData("text/plain", node.name);
            setDragging(node);
          }}
          onDragOver={(event) => {
            const place = placeAt(node, event);
            if (!place) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = "move";
            if (drop?.id !== node.id || drop.place !== place) setDrop({ id: node.id, place });
          }}
          onDragLeave={() => setDrop((d) => (d?.id === node.id ? null : d))}
          onDrop={(event) => {
            const place = placeAt(node, event);
            event.preventDefault();
            if (place && dragging) onMove?.(dragging, node, place);
            setDrop(null);
            setDragging(null);
          }}
          onDragEnd={() => {
            setDrop(null);
            setDragging(null);
          }}
        >
          {parent ? (
            <button
              type="button"
              className="caret"
              aria-label={open ? `Fold ${node.name}` : `Open ${node.name}`}
              onClick={() => fold(node.id)}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true" style={{ transform: open ? "rotate(90deg)" : undefined }}>
                <path d="M9 6l6 6-6 6" />
              </svg>
            </button>
          ) : (
            <span className="caret" />
          )}
          {editing?.id === node.id ? (
            <span className="name renaming">
              <svg viewBox="0 0 24 24" aria-hidden="true" className={`kind ${node.kind}`}>
                <path d={ICONS[node.kind]} />
              </svg>
              <input
                type="text"
                aria-label={`Rename ${node.name}`}
                value={editing.text}
                autoFocus
                onFocus={(event) => event.currentTarget.select()}
                onChange={(event) => setEditing({ id: node.id, text: event.target.value })}
                onBlur={() => finish(node, true)}
                onKeyDown={(event) => {
                  event.stopPropagation();
                  if (event.key === "Enter") finish(node, true);
                  else if (event.key === "Escape") finish(node, false);
                }}
              />
            </span>
          ) : (
            <button
              type="button"
              className="name"
              title={node.edit !== undefined && onRename ? "Double-click to rename" : undefined}
              onClick={(event) => (event.altKey && onDuplicate ? onDuplicate(node) : onSelect(node))}
              onDoubleClick={() => startEdit(node)}
              onKeyDown={(event) => {
                if (event.key === "F2") {
                  event.preventDefault();
                  startEdit(node);
                }
              }}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true" className={`kind ${node.kind}`}>
                <path d={ICONS[node.kind]} />
              </svg>
              <span>{node.name}</span>
            </button>
          )}
          {canLock && (
            <button
              type="button"
              className="eye lock"
              aria-pressed={own}
              disabled={inLocked && !own}
              aria-label={own ? `Unlock ${node.name}` : `Lock ${node.name}`}
              title={inLocked && !own ? "Locked with its group" : own ? "Unlock" : "Lock"}
              onClick={() => onLock!(node)}
            >
              <Lock shut={shut} />
            </button>
          )}
          {node.hide && (
            <button
              type="button"
              className="eye"
              aria-pressed={off}
              aria-label={off ? `Show ${node.name}` : `Hide ${node.name}`}
              title={off ? "Show" : "Hide"}
              onClick={() => onToggle(node.hide!)}
            >
              <Eye open={!off} />
            </button>
          )}
        </li>
      );
      return parent && open ? [row, ...rows(node.children!, depth + 1, dimmed || off, shut)] : [row];
    });

  return (
    <ul className="layertree" role="tree" aria-label="Layers">
      {rows(nodes, 0, false)}
    </ul>
  );
};
