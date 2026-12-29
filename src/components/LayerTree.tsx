import { useEffect, useRef, useState } from "react";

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
  /** Where a layer dragged over the upper or lower half of a row would go; null: nowhere. */
  dropSpot?: (
    nodes: LayerNode[],
    node: LayerNode,
    over: LayerNode,
    upper: boolean,
  ) => { target: LayerNode; place: Place } | null;
  /** Whether a movable layer can go one place up or down, and the arrows that do it. */
  stepsOf?: (node: LayerNode) => { up: boolean; down: boolean };
  onStep?: (node: LayerNode, by: number) => void;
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
  dropSpot,
  stepsOf,
  onStep,
  onMove,
}: Props) => {
  // The layer being dragged, and where it would go.
  const [dragging, setDragging] = useState<LayerNode | null>(null);
  const [drop, setDrop] = useState<{ target: LayerNode; place: Place } | null>(null);
  const list = useRef<HTMLUListElement>(null);
  /** The latest layers and actions, for a drag that began before they changed. */
  const now = useRef({ nodes, dropSpot, onMove });
  now.current = { nodes, dropSpot, onMove };
  const stopDrag = useRef<(() => void) | null>(null);
  useEffect(() => () => stopDrag.current?.(), []);
  /**
   * Drags a row up or down with the mouse: a blue line shows where it will go, the list scrolls
   * near its ends, and Esc leaves it where it was.
   */
  const startDrag = (event: React.PointerEvent<HTMLElement>, node: LayerNode) => {
    const from = event.target as Element;
    // A finger scrolls the list; it has the arrows.
    if (event.button !== 0 || event.pointerType === "touch" || !onMove || !movable?.(node)) return;
    if (from.closest("input, .steps, .eye, .caret")) return;
    const startY = event.clientY;
    let spot: { target: LayerNode; place: Place } | null = null;
    let on = false;
    const find = (nodes: LayerNode[], id: string): LayerNode | undefined => {
      for (const n of nodes) {
        const hit = n.id === id ? n : find(n.children ?? [], id);
        if (hit) return hit;
      }
    };
    const move = (e: PointerEvent) => {
      if (!on && Math.abs(e.clientY - startY) < 4) return;
      if (!on) setDragging(node);
      on = true;
      e.preventDefault();
      let box = list.current?.parentElement ?? null;
      while (box && box.scrollHeight <= box.clientHeight + 1) box = box.parentElement;
      if (box && box !== document.documentElement) {
        const r = box.getBoundingClientRect();
        if (e.clientY < r.top + 28) box.scrollTop -= 10;
        else if (e.clientY > r.bottom - 28) box.scrollTop += 10;
      }
      const row = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>(".layerrow");
      const over = row && list.current?.contains(row) ? find(now.current.nodes, row.dataset.layer!) : undefined;
      spot = null;
      if (row && over && over.id !== node.id) {
        const r = row.getBoundingClientRect();
        spot = now.current.dropSpot?.(now.current.nodes, node, over, e.clientY < r.top + r.height / 2) ?? null;
        if (spot?.target.id === node.id) spot = null;
      }
      setDrop(spot);
    };
    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", stop);
      window.removeEventListener("keydown", key, true);
      stopDrag.current = null;
      setDragging(null);
      setDrop(null);
    };
    const end = () => {
      if (on && spot) now.current.onMove?.(node, spot.target, spot.place);
      stop();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !on) return;
      e.stopPropagation();
      stop();
    };
    stopDrag.current?.();
    stopDrag.current = stop;
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", stop);
    window.addEventListener("keydown", key, true);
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
      const steps = onStep && movable?.(node) ? stepsOf?.(node) : undefined;
      const row = (
        <li
          key={node.id}
          role="treeitem"
          aria-level={depth + 1}
          aria-selected={active === node.id}
          aria-expanded={parent ? open : undefined}
          className={`layerrow${active === node.id ? " on" : ""}${off || dimmed ? " off" : ""}${off ? " hidden" : ""}${shut ? " locked" : ""}${inLocked && !own ? " inherit" : ""}${drop?.target.id === node.id ? ` drop-${drop.place}` : ""}${dragging?.id === node.id ? " dragging" : ""}`}
          style={{ paddingLeft: 8 + depth * 16 }}
          onPointerEnter={() => onHover(node)}
          onPointerLeave={() => onHover(null)}
          data-layer={node.id}
          onPointerDown={(event) => startDrag(event, node)}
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
          {steps && editing?.id !== node.id && (
            <span className="steps">
              {([1, -1] as const).map((by) => (
                <button
                  key={by}
                  type="button"
                  disabled={by > 0 ? !steps.up : !steps.down}
                  aria-label={`Move ${node.name} ${by > 0 ? "up" : "down"}`}
                  title={by > 0 ? "Move up" : "Move down"}
                  onClick={() => onStep!(node, by)}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d={by > 0 ? "M5 16l7-8 7 8" : "M5 8l7 8 7-8"} />
                  </svg>
                </button>
              ))}
            </span>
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
    <ul ref={list} className={`layertree${dragging ? " sorting" : ""}`} role="tree" aria-label="Layers">
      {rows(nodes, 0, false)}
    </ul>
  );
};
