import { useEffect, useLayoutEffect, useRef, useState } from "react";

export type MenuItem = {
  label: string;
  /** The key shown beside it, which also does it while the menu is open. */
  keyName?: string;
  disabled?: boolean;
  danger?: boolean;
  /** A line above it. */
  apart?: boolean;
  run: () => void;
};

/** A right-click menu at the pointer. It closes on a choice, Escape, or a click elsewhere. */
export const ContextMenu = ({
  x,
  y,
  items,
  onClose,
}: {
  x: number;
  y: number;
  items: MenuItem[];
  onClose: () => void;
}) => {
  const menu = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState({ x, y });
  // Kept inside the window.
  useLayoutEffect(() => {
    const box = menu.current!.getBoundingClientRect();
    setAt({ x: Math.min(x, window.innerWidth - box.width - 8), y: Math.min(y, window.innerHeight - box.height - 8) });
    menu.current!.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
  }, [x, y]);
  useEffect(() => {
    const away = (event: Event) => {
      if (!menu.current?.contains(event.target as Node)) onClose();
    };
    const key = (event: KeyboardEvent) => {
      // The keys are the menu's while it is open, not the editor's.
      event.stopPropagation();
      if (event.key === "Escape") return onClose();
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const list = [...menu.current!.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
        const now = list.indexOf(document.activeElement as HTMLButtonElement);
        const next = now + (event.key === "ArrowDown" ? 1 : -1);
        list[(next + list.length) % list.length]?.focus();
        return;
      }
      const item = items.find((i) => !i.disabled && i.keyName?.toLowerCase() === event.key.toLowerCase());
      if (item) {
        event.preventDefault();
        onClose();
        item.run();
      }
    };
    window.addEventListener("pointerdown", away, true);
    window.addEventListener("keydown", key, true);
    window.addEventListener("resize", onClose);
    return () => {
      window.removeEventListener("pointerdown", away, true);
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("resize", onClose);
    };
  }, [items, onClose]);
  return (
    <div
      ref={menu}
      className="contextmenu"
      role="menu"
      style={{ left: at.x, top: at.y }}
      onContextMenu={(event) => event.preventDefault()}
    >
      {items.map((item) => (
        <button
          key={item.label}
          type="button"
          role="menuitem"
          disabled={item.disabled}
          className={`${item.apart ? "apart" : ""}${item.danger ? " danger" : ""}`}
          onClick={() => {
            onClose();
            item.run();
          }}
        >
          <span>{item.label}</span>
          {item.keyName && <kbd>{item.keyName === "Delete" ? "Del" : item.keyName}</kbd>}
        </button>
      ))}
    </div>
  );
};
