import { useEffect, useRef, useState } from "react";
import type { ElementKind } from "../types";

export type Tool = "move" | Exclude<ElementKind, "image">;
type Shape = Exclude<Tool, "move" | "text">;

/** Each shape's name, its key, and its icon. */
export const SHAPES: [Shape, string, string, string][] = [
  ["rect", "Rectangle", "R", "M5 5h14v14H5z"],
  ["line", "Line", "L", "M5 19 19 5"],
  ["ellipse", "Ellipse", "O", "M12 5a7 7 0 1 0 0 14 7 7 0 1 0 0-14z"],
  ["polygon", "Polygon", "", "M12 4.5 20 19H4z"],
  ["star", "Star", "", "m12 4 2.4 5.3 5.6.6-4.2 3.8 1.2 5.6L12 16.4l-5 2.9 1.2-5.6L4 9.9l5.6-.6z"],
];

const ICON = {
  move: "M6 3.5 18.5 12l-5.6 1.2 3 6.1-2.3 1.1-3-6.1L6 18.5z",
  text: "M5 6V4.5h14V6M12 4.5v15M9 19.5h6",
  image: "M4.5 5.5h15v13h-15zM4.5 15.5l4.5-4.5 4 4 2.5-2.5 4 4M15.5 9.2a1.2 1.2 0 1 0 0 .1",
};

const Svg = ({ d }: { d: string }) => (
  <svg
    viewBox="0 0 24 24"
    width="18"
    height="18"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d={d} />
  </svg>
);

/**
 * The tools over the preview, as in a design tool: move, the shapes (the last one used, with a
 * menu of the others), text, and a picture. A shape or text is drawn by dragging on the preview.
 */
export const Toolbar = ({
  tool,
  onTool,
  onImage,
}: {
  tool: Tool;
  onTool: (tool: Tool) => void;
  onImage: () => void;
}) => {
  const [shape, setShape] = useState<Shape>("rect");
  const [menu, setMenu] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  // The shape button shows the shape last chosen, also by its key.
  useEffect(() => {
    if (SHAPES.some(([id]) => id === tool)) setShape(tool as Shape);
  }, [tool]);
  useEffect(() => {
    if (!menu) return;
    const away = (event: PointerEvent) => {
      if (!box.current?.contains(event.target as Node)) setMenu(false);
    };
    window.addEventListener("pointerdown", away);
    return () => window.removeEventListener("pointerdown", away);
  }, [menu]);
  const [, shapeName, shapeKey, shapeIcon] = SHAPES.find(([id]) => id === shape)!;

  return (
    <div className="toolbar" role="toolbar" aria-label="Tools" ref={box}>
      <button
        type="button"
        className={`tool${tool === "move" ? " on" : ""}`}
        aria-pressed={tool === "move"}
        aria-label="Move"
        data-tip="Move"
        data-key="V"
        onClick={() => onTool("move")}
      >
        <Svg d={ICON.move} />
      </button>
      <div className="toolgroup">
        <button
          type="button"
          className={`tool${tool === shape ? " on" : ""}`}
          aria-pressed={tool === shape}
          aria-label={shapeName}
          data-tip={shapeName}
          data-key={shapeKey}
          onClick={() => onTool(shape)}
        >
          <Svg d={shapeIcon} />
        </button>
        <button
          type="button"
          className="toolcaret"
          aria-label="More shapes"
          aria-haspopup="menu"
          aria-expanded={menu}
          onClick={() => setMenu((m) => !m)}
        >
          <svg viewBox="0 0 10 10" width="8" height="8" aria-hidden="true">
            <path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" strokeWidth="1.3" />
          </svg>
        </button>
        {menu && (
          <div className="toolmenu" role="menu">
            {SHAPES.map(([id, name, key, icon]) => (
              <button
                key={id}
                type="button"
                role="menuitemradio"
                aria-checked={tool === id}
                onClick={() => {
                  onTool(id);
                  setMenu(false);
                }}
              >
                <Svg d={icon} />
                <span>{name}</span>
                <kbd>{key}</kbd>
              </button>
            ))}
            <hr />
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenu(false);
                onImage();
              }}
            >
              <Svg d={ICON.image} />
              <span>Image…</span>
              <kbd>Ctrl ⇧ K</kbd>
            </button>
          </div>
        )}
      </div>
      <button
        type="button"
        className={`tool${tool === "text" ? " on" : ""}`}
        aria-pressed={tool === "text"}
        aria-label="Text"
        data-tip="Text"
        data-key="T"
        onClick={() => onTool("text")}
      >
        <Svg d={ICON.text} />
      </button>
      <button
        type="button"
        className="tool"
        aria-label="Place image"
        data-tip="Place image"
        data-key="Ctrl ⇧ K"
        onClick={onImage}
      >
        <Svg d={ICON.image} />
      </button>
    </div>
  );
};
